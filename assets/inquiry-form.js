import { projects, services, quantities, timelines, privacyVersion } from './inquiry-options.js';
import { attribution, track, trackLead } from './analytics.js';

const form = document.querySelector('#inquiry-form');
const fields = form.elements;
const steps = [...form.querySelectorAll('.inquiry-step')];
const progress = [...form.querySelectorAll('.inquiry-progress li')];
const back = document.querySelector('#inquiry-back');
const submit = form.querySelector('button[type="submit"]');
const message = form.querySelector('.form-status');
const query = new URLSearchParams(location.search);
const completed = new Set();
const submissionKey = crypto.randomUUID();
let step = 0;
let started = false;
let submitting = false;
let challengePromise;

function options(select, dict, empty) {
  select.add(new Option('請選擇', '', true, true));
  select.options[0].disabled = true;
  for (const [key, label] of Object.entries(dict)) select.add(new Option(label, key));
  if (Object.hasOwn(dict, empty)) select.value = empty;
}

options(fields.project, projects, query.get('project'));
options(fields.quantity, quantities, query.get('service') === 'prototype' ? 'sample' : '');
options(fields.timeline, timelines, '');
for (const [key, text] of Object.entries(services)) {
  const label = document.createElement('label');
  label.className = 'check-option';
  const checkbox = Object.assign(document.createElement('input'), {
    type: 'checkbox', name: 'services', value: key, defaultChecked: query.get('service') === key
  });
  label.append(checkbox, document.createTextNode(text));
  document.querySelector('#service-options').append(label);
}

function prepare() {
  const startedAt = Date.now();
  challengePromise = fetch('/api/inquiry', { cache: 'no-store' }).then(async response => {
    if (!response.ok) return null;
    const { challenge } = await response.json();
    return { challenge, startedAt };
  }).catch(() => null);
  return challengePromise;
}

function start() {
  if (started) return;
  started = true;
  track('inquiry_start');
  prepare();
}

function show(next) {
  step = next;
  steps.forEach((fieldset, index) => {
    fieldset.hidden = fieldset.disabled = index !== step;
    if (index === step) progress[index].setAttribute('aria-current', 'step');
    else progress[index].removeAttribute('aria-current');
  });
  back.hidden = step === 0;
  submit.textContent = step === steps.length - 1 ? '送出詢價' : '下一步';
  message.textContent = '';
  steps[step].querySelector('legend').focus();
}

function complete(index) {
  if (completed.has(index)) return;
  completed.add(index);
  track('inquiry_step_complete', { step: index + 1 });
}

form.hidden = false;
form.addEventListener('focusin', start);
form.addEventListener('input', event => event.target.setCustomValidity?.(''));
back.addEventListener('click', () => { if (!submitting) show(step - 1); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  start();
  for (const field of steps[step].querySelectorAll('input[required]:not([type="checkbox"])')) {
    field.setCustomValidity(field.value.trim() ? '' : '請填寫此欄位。');
  }
  if (!form.reportValidity()) return;
  if (step < steps.length - 1) {
    complete(step);
    show(step + 1);
    return;
  }

  const data = { ...attribution, submissionKey, privacyVersion,
    project: fields.project.value, quantity: fields.quantity.value, timeline: fields.timeline.value,
    services: [...form.querySelectorAll('input[name="services"]:checked')].map(option => option.value),
    requirements: fields.requirements.value, company: fields.company.value, contact: fields.contact.value,
    title: fields.title.value, email: fields.email.value, phone: fields.phone.value,
    consent: fields.consent.checked, website: fields.website.value };
  submitting = submit.disabled = back.disabled = steps[step].disabled = true;
  form.setAttribute('aria-busy', 'true');
  message.textContent = '正在儲存詢價…';
  try {
    let token = await challengePromise;
    if (!token || Date.now() - token.startedAt > 7000000) token = await prepare();
    if (!token?.challenge) throw new Error('系統暫時無法接收詢價，請稍後重試或直接來信。');
    const issued = Number(token.challenge.split('.')[0]);
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 1400 - (Date.now() - issued))));
    const response = await fetch('/api/inquiry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000), body: JSON.stringify({ ...data, challenge: token.challenge })
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 400) prepare();
      throw new Error(result.error || '送出失敗，請稍後重試。');
    }
    if (!/^AX-\d{6}-\d{4}$/.test(result.inquiryNo) || !Object.hasOwn(projects, result.project)) {
      throw new Error('無法確認案件編號，請再次送出以確認。');
    }
    complete(step);
    trackLead(result.inquiryNo);
    form.reset();
    form.hidden = true;
    document.querySelector('#inquiry-number').textContent = result.inquiryNo;
    document.querySelector('#inquiry-project').textContent = projects[result.project];
    const success = document.querySelector('#inquiry-success');
    success.hidden = false;
    success.querySelector('h2').focus();
  } catch (error) {
    message.textContent = error instanceof SyntaxError || error instanceof TypeError || error.name === 'TimeoutError'
      ? '無法確認送出結果，請重試或直接來信。' : error.message;
  } finally {
    submitting = submit.disabled = back.disabled = steps[step].disabled = false;
    form.removeAttribute('aria-busy');
  }
});
