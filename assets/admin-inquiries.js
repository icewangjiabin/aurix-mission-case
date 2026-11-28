import { projects, statuses, services, quantities, timelines, lossReasons } from './inquiry-options.js';

const $ = id => document.getElementById(id);
const endpoint = '/api/admin/inquiries';
const login = $('staff-login');
const invite = $('staff-invite');
const list = $('admin-list');
const detail = $('admin-detail');
const filters = $('admin-filter');
const editor = $('case-editor');
const contact = $('case-contact');
const message = $('admin-status');
const fmtTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short'
});
const fmtMoney = new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 2 });
const time = value => value ? fmtTime.format(new Date(value)) : '—';
const money = value => value == null ? '—' : fmtMoney.format(value);
const labels = {
  status: '狀態', assigned_to: '負責人', loss_reason: '未成交原因',
  quotation_amount: '報價金額', expected_close_date: '預計成交日', next_follow_up_at: '下次追蹤'
};
const mail = { pending: '待寄送', sent: '寄信服務已接受', failed: '寄送失敗' };
let current;
let page = 1;
let activeFilters = {};
let requestNumber = 0;

const invitation = new URLSearchParams(location.hash.slice(1));
let inviteToken = invitation.get('type') === 'invite' ? invitation.get('access_token') : null;
if (invitation.has('access_token') || invitation.has('error')) history.replaceState(null, '', location.pathname);

function report(text) {
  message.textContent = text;
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  return element;
}

function options(select, items, empty, value = '') {
  select.replaceChildren(...(empty ? [new Option(empty, '')] : []));
  for (const [key, label] of Object.entries(items)) select.add(new Option(label, key));
  if (value || empty) select.value = value;
}

function visible(screen, role) {
  for (const section of [login, invite, list, detail]) section.hidden = section !== screen;
  $('logout').hidden = !role;
  $('export').hidden = role !== 'admin';
}

async function api({ body, csv = false } = {}) {
  const response = await fetch(endpoint,
    body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (response.ok) return csv ? response.blob() : response.json();
  if (response.status === 401 || response.status === 403) {
    current = null;
    $('admin-rows').replaceChildren();
    $('case-data').replaceChildren();
    $('case-activity').replaceChildren();
    $('admin-summary').replaceChildren();
    editor.reset();
    contact.reset();
    visible(login);
  }
  const error = await response.json().catch(() => ({}));
  throw new Error(error.error || '操作失敗，請稍後重試。');
}

function peopleOptions(people, retain) {
  return Object.fromEntries(people.filter(person => person.active || person.user_id === retain)
    .map(person => [person.user_id, person.display_name]));
}

function renderList(data) {
  const cards = [
    ['本月詢價', data.summary.this_month], ['待聯繫', data.summary.new], ['到期需追蹤', data.summary.follow_up],
    ['報價中', data.summary.quoted], ['已成交', data.summary.won], ['報價金額合計', money(data.summary.quoted_amount)],
    ['已成交金額合計', money(data.summary.won_amount)]
  ];
  $('admin-summary').replaceChildren(...cards.map(([title, value]) => {
    const card = node('div');
    card.className = 'card';
    card.append(node('div', title), node('strong', value));
    return card;
  }));
  const staff = Object.fromEntries(data.people.map(person => [person.user_id, person.display_name]));
  options(filters.elements.assigned, staff, '全部', filters.elements.assigned.value);
  const rows = data.rows.map(row => {
    const tr = node('tr');
    const link = node('a', row.inquiry_no);
    link.href = '#' + row.id;
    const first = node('td');
    first.append(link, node('small', time(row.created_at)));
    tr.append(first, ...[row.company_name, projects[row.project_type], statuses[row.status],
      staff[row.assigned_to] || '—', time(row.next_follow_up_at)].map(value => node('td', value)));
    return tr;
  });
  if (!rows.length) {
    const tr = node('tr');
    const td = node('td', '目前沒有符合條件的案件。');
    td.colSpan = 6;
    tr.append(td);
    rows.push(tr);
  }
  $('admin-rows').replaceChildren(...rows);
  page = data.page;
  $('page-number').textContent = `第 ${page} 頁`;
  $('page-back').disabled = page <= 1;
  $('page-next').disabled = !data.more;
  visible(list, data.role);
}

function activityText(activity, people) {
  if (activity.kind === 'created') return '建立詢價';
  if (activity.kind === 'contact') return activity.details.note;
  if (activity.kind === 'notification') return `寄信狀態 · 管理員 ${mail[activity.details.admin]}／客戶 ${mail[activity.details.customer]}`;
  const format = (key, value) => {
    if (value == null) return '—';
    if (key === 'status') return statuses[value];
    if (key === 'loss_reason') return lossReasons[value];
    if (key === 'assigned_to') return people[value] || '員工';
    if (key === 'quotation_amount') return money(value);
    if (key === 'next_follow_up_at') return time(value);
    return value;
  };
  return Object.entries(activity.details).filter(([key]) => Object.hasOwn(labels, key)).map(([key, change]) =>
    `${labels[key]}：${format(key, change.from)} → ${format(key, change.to)}`).join('\n');
}

function renderDetail(data) {
  const { row, activities, people, role } = data;
  current = row;
  $('case-heading').textContent = row.inquiry_no;
  const values = [
    ['建立時間', time(row.created_at)], ['公司／機構', row.company_name], ['聯絡人', row.contact_name],
    ['職稱', row.job_title], ['Email', row.email], ['電話', row.phone], ['專案類型', projects[row.project_type]],
    ['服務', row.requested_services.map(key => services[key]).join('、')], ['數量', quantities[row.quantity_range]],
    ['採購時間', timelines[row.expected_timeline]], ['需求說明', row.requirements],
    ['來源', ({ campaign: '行銷活動', internal: '站內連結', direct: '直接或其他來源' })[row.lead_source]],
    ['到達頁', row.landing_page], ['UTM', [row.utm_source, row.utm_medium, row.utm_campaign].filter(Boolean).join('／')],
    ['同意時間', time(row.consent_at)], ['政策版本', row.privacy_policy_version], ['通知', mail[row.notification_status]]
  ];
  $('case-data').replaceChildren(...values.flatMap(([key, value]) => [node('dt', key), node('dd', value || '—')]));
  const allPeople = Object.fromEntries(people.map(person => [person.user_id, person.display_name]));
  $('case-activity').replaceChildren(...activities.map(activity => {
    const li = node('li');
    li.append(node('small', `${time(activity.created_at)} · ${allPeople[activity.actor_id] || '系統'}`),
      node('p', activityText(activity, allPeople)));
    return li;
  }));
  const fields = editor.elements;
  options(fields.status, statuses, null, row.status);
  options(fields.loss_reason, lossReasons, '未填寫', row.loss_reason || '');
  options(fields.assigned_to, peopleOptions(people, row.assigned_to), '未指派', row.assigned_to || '');
  fields.quotation_amount.value = row.quotation_amount ?? '';
  fields.expected_close_date.value = row.expected_close_date || '';
  fields.next_follow_up_at.value = row.next_follow_up_at
    ? new Date(Date.parse(row.next_follow_up_at) + 28800000).toISOString().slice(0, 16) : '';
  fields.loss_reason.disabled = row.status !== 'lost';
  $('resend').hidden = row.notification_status === 'sent';
  visible(detail, role);
}

async function load() {
  const request = ++requestNumber;
  const id = location.hash.slice(1);
  const showCase = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  try {
    const body = showCase ? { action: 'detail', id } : { action: 'list', filters: activeFilters, page };
    const data = await api({ body });
    if (request !== requestNumber) return;
    if (showCase) renderDetail(data);
    else renderList(data);
  } catch (error) {
    if (request === requestNumber) report(error.message);
  }
}

function action(element, event, run) {
  element.addEventListener(event, async e => {
    e.preventDefault();
    const control = element.matches('button') ? element : element.querySelector('button');
    if (control.disabled) return;
    control.disabled = true;
    report('');
    try { await run(); } catch (error) { report(error.message); }
    finally { control.disabled = false; }
  });
}

options(filters.elements.status, statuses, '全部');
options(filters.elements.project, projects, '全部');
action(login, 'submit', async () => {
  const body = Object.fromEntries(new FormData(login));
  login.elements.password.value = '';
  await api({ body: { action: 'login', ...body } });
  await load();
});
action(invite, 'submit', async () => {
  const password = invite.elements.password.value;
  invite.reset();
  await api({ body: { action: 'invite', token: inviteToken, password } });
  inviteToken = null;
  visible(login);
  report('密碼已設定，請登入。');
});
$('logout').addEventListener('click', async () => {
  try {
    await api({ body: { action: 'logout' } });
    location.replace('/admin/inquiries');
  } catch (error) { report(error.message); }
});
filters.addEventListener('submit', event => {
  event.preventDefault();
  activeFilters = Object.fromEntries(new FormData(filters));
  page = 1;
  report('');
  load();
});
$('page-back').addEventListener('click', () => { page--; load(); });
$('page-next').addEventListener('click', () => { page++; load(); });
action($('export'), 'click', async () => {
  const url = URL.createObjectURL(await api({ body: { action: 'export', filters: activeFilters }, csv: true }));
  const link = node('a');
  link.href = url;
  link.download = 'aurix-inquiries.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
editor.elements.status.addEventListener('change', () => {
  editor.elements.loss_reason.disabled = editor.elements.status.value !== 'lost';
});
action(editor, 'submit', async () => {
  const fields = Object.fromEntries(new FormData(editor));
  fields.quotation_amount ||= null;
  await api({ body: { action: 'edit', id: current.id, version: current.updated_at, fields } });
  await load();
  report('案件已儲存。');
});
action(contact, 'submit', async () => {
  await api({ body: { action: 'contact', id: current.id, note: contact.elements.note.value } });
  contact.reset();
  await load();
  report('已新增聯繫紀錄。');
});
action($('resend'), 'click', async () => {
  const { result } = await api({ body: { action: 'retry', id: current.id } });
  await load();
  report(result === 'sent' ? '寄信服務已接受通知。' : result === 'failed' ? '部分通知仍寄送失敗。' : '通知處理中或已寄送。');
});
window.addEventListener('hashchange', () => { if (!inviteToken) load(); });
if (inviteToken) visible(invite);
else {
  visible(login);
  load();
}
