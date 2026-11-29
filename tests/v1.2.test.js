import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { fixture, staffIds } from './fixture.js';
import { privacyVersion } from '../assets/inquiry-options.js';

let env;
let challenge;
let form;
let saved;
const adminUrl = '/api/admin/inquiries';
before(async () => {
  env = await fixture();
  challenge = (await (await fetch(env.origin + '/api/inquiry')).json()).challenge;
  assert.ok(challenge);
  form = {
    challenge, submissionKey: randomUUID(), privacyVersion, consent: true, company: '=1+1',
    contact: 'Synthetic Contact', email: 'client@example.invalid', project: 'uav', services: ['prototype'],
    quantity: 'sample', timeline: 'month', requirements: 'Synthetic fixture', website: ''
  };
  await sleep(1300);
});
after(() => env?.close());

test('requires valid consent, payload size and bot challenge', async () => {
  for (const bad of [{ consent: false }, { project: 'invalid' }, { challenge: 'invalid' }, { website: 'spam' }]) {
    assert.equal((await env.post('/api/inquiry', { ...form, ...bad })).status, 400);
  }
  assert.equal((await env.post('/api/inquiry', { ...form, requirements: 'a'.repeat(17000) })).status, 413);
  assert.equal((await fetch(env.origin + '/api/inquiry', {
    method: 'POST', headers: { Origin: 'https://unrelated.example.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify(form)
  })).status, 403);
});

test('concurrent identical submissions save one case and send two messages once', async () => {
  const responses = await Promise.all([env.post('/api/inquiry', form), env.post('/api/inquiry', form)]);
  assert.deepEqual(responses.map(res => res.status).sort(), [200, 201]);
  const bodies = await Promise.all(responses.map(res => res.json()));
  assert.equal(bodies[0].inquiryNo, bodies[1].inquiryNo);
  assert.match(bodies[0].inquiryNo, /^AX-\d{6}-\d{4}$/);
  assert.equal(env.provider.mails.size, 2);
  saved = (await env.pool.query('select * from public.inquiries where inquiry_no=$1', [bodies[0].inquiryNo])).rows[0];
  assert.equal(saved.notification_status, 'sent');
  assert.equal((await env.post('/api/inquiry', { ...form, submissionKey: randomUUID() })).status, 409);
});

test('concurrent different submissions produce distinct case numbers', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => env.post('/api/inquiry', {
    ...form, submissionKey: randomUUID(), email: `parallel-${i}@example.invalid`
  })));
  assert.ok(results.every(res => res.status === 201));
  const ids = await Promise.all(results.map(async res => (await res.json()).inquiryNo));
  assert.equal(new Set(ids).size, 8);
});

test('database failure does not display success, mail failure keeps row and can retry only the failed recipient', async () => {
  const message = { ...form, submissionKey: randomUUID(), email: 'failure@example.invalid' };
  env.provider.databaseDown = true;
  const unavailable = await env.post('/api/inquiry', message);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).inquiryNo, undefined);
  env.provider.databaseDown = false;
  env.provider.failedRecipients.add(message.email);
  const result = await env.post('/api/inquiry', message);
  assert.equal(result.status, 201);
  const { inquiryNo } = await result.json();
  const { id, notification_status, admin_mail } = (await env.pool.query(
    'select id, notification_status, admin_mail from inquiries where inquiry_no=$1', [inquiryNo])).rows[0];
  assert.equal(notification_status, 'failed');
  assert.equal(admin_mail, 'sent');
  env.provider.failedRecipients.clear();
  const count = env.provider.mails.size;
  const retry = await env.post(adminUrl, { action: 'retry', id }, 'fixture-admin');
  assert.deepEqual(await retry.json(), { result: 'sent' });
  assert.equal(env.provider.mails.size, count + 1);
});

test('RLS denies public reads, nonstaff reads and direct writes', async () => {
  for (const table of ['inquiries', 'inquiry_staff', 'inquiry_activities']) {
    await assert.rejects(env.queryAs('anon', null, 'select * from public.' + table), { code: '42501' });
    assert.deepEqual(await env.queryAs('authenticated', staffIds.stranger, 'select * from public.' + table), []);
  }
  await assert.rejects(env.queryAs('authenticated', staffIds.admin,
    'update public.inquiries set status=\'won\''), { code: '42501' });
  await assert.rejects(env.queryAs('authenticated', staffIds.stranger,
    'select public.aurix_edit($1,null,\'note\',null)', [saved.id]), { code: '42501' });
});

test('staff login, protected API, approval audit, contact and CSV permissions', async () => {
  assert.equal((await env.post(adminUrl, { action: 'list' })).status, 401);
  assert.equal((await env.post(adminUrl, { action: 'list' }, 'fixture-stranger')).status, 403);
  const login = await env.post(adminUrl, { action: 'login', email: 'admin@example.invalid', password: 'fixture-password' });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Strict/);
  const fields = { status: 'won', quotation_amount: '123.45', assigned_to: staffIds.staff, expected_close_date: '2027-01-01' };
  const edit = { action: 'edit', id: saved.id, version: saved.updated_at.toISOString(), fields };
  const detail = await env.post(adminUrl, { action: 'detail', id: saved.id }, 'fixture-admin');
  edit.version = (await detail.json()).row.updated_at;
  assert.equal((await env.post(adminUrl, edit, 'fixture-admin')).status, 200);
  assert.equal((await env.post(adminUrl, edit, 'fixture-admin')).status, 409);
  assert.equal((await env.post(adminUrl, { action: 'contact', id: saved.id, note: 'Synthetic follow-up' }, 'fixture-staff')).status, 200);
  const { activities } = await (await env.post(adminUrl, { action: 'detail', id: saved.id }, 'fixture-admin')).json();
  assert.ok(activities.some(a => a.kind === 'updated' && a.actor_id === staffIds.admin && a.details.status.to === 'won'));
  assert.ok(activities.some(a => a.kind === 'contact' && a.actor_id === staffIds.staff));
  const exportData = { action: 'export', filters: { search: 'client@example.invalid', status: 'won' } };
  assert.equal((await env.post(adminUrl, exportData, 'fixture-staff')).status, 403);
  const csv = await env.post(adminUrl, exportData, 'fixture-admin');
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /"'=1\+1"/);
});

test('persistent rate limit survives requests and blocks the sixth email submission', async () => {
  await env.pool.query("delete from inquiry_limits where bucket like 'ip:%'");
  for (let i = 0; i < 6; i++) {
    const result = await env.post('/api/inquiry', {
      ...form, email: 'limited@example.invalid', submissionKey: randomUUID(), requirements: 'Synthetic round ' + i
    });
    assert.equal(result.status, i === 5 ? 429 : 201);
  }
});

test('V2.0.2 product types save and can be filtered in the CRM', async () => {
  for (const [project, landing] of [['pelican', '/pelican'], ['cnc-foam', '/custom-foam'], ['rack', '/rack-case']]) {
    const res = await env.post('/api/inquiry', {
      ...form, project, landing, submissionKey: randomUUID(), email: project + '@example.invalid'
    });
    assert.equal(res.status, 201);
    const { inquiryNo } = await res.json();
    const result = await env.post(adminUrl, { action: 'list', filters: { project } }, 'fixture-admin');
    assert.equal(result.status, 200);
    const { rows } = await result.json();
    assert.ok(rows.some(row => row.inquiry_no === inquiryNo && row.project_type === project));
    const stored = (await env.pool.query('select landing_page from inquiries where inquiry_no = $1', [inquiryNo])).rows[0];
    assert.equal(stored.landing_page, landing);
  }
});

test('preview sends to both configured mailboxes, never the submitted address', async () => {
  const overrides = { INQUIRY_MODE: 'preview', INQUIRY_PREVIEW_EMAIL: 'preview-admin@example.invalid',
    INQUIRY_PREVIEW_CUSTOMER_EMAIL: 'preview-customer@example.invalid' };
  const original = Object.fromEntries(Object.keys(overrides).map(name => [name, process.env[name]]));
  Object.assign(process.env, overrides);
  try {
    const submittedEmail = 'preview-input@example.invalid';
    const res = await env.post('/api/inquiry', { ...form, email: submittedEmail, submissionKey: randomUUID() });
    assert.equal(res.status, 201);
    const { inquiryNo } = await res.json();
    const mails = [...env.provider.mails.values()].filter(mail => mail.text.includes(inquiryNo));
    assert.deepEqual(mails.map(mail => mail.to), [[overrides.INQUIRY_PREVIEW_EMAIL], [overrides.INQUIRY_PREVIEW_CUSTOMER_EMAIL]]);
    assert.notEqual(mails[1].to[0], submittedEmail);
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
