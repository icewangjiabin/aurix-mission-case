import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import inquiry from '../api/inquiry.js';
import siteConfig from '../api/site-config.js';

const origin = 'http://127.0.0.1:3000';
const form = { company: 'Synthetic Enterprise', contact: 'Synthetic QA', phone: '02 0000 0000',
  email: 'fixture@example.invalid', projectType: 'Pelican 專業防護箱', quantity: '',
  requirements: 'Synthetic validation\nSecond line.', consent: true, website: '' };

function call(method, { body, ip = '192.0.2.1', headers = {} } = {}, handler = inquiry) {
  const result = { headers:{} };
  return Promise.resolve(handler({ method, body, socket: { remoteAddress: ip }, headers: {
    host: '127.0.0.1:3000', origin, 'content-type': 'application/json', ...headers
  } }, {
    setHeader(k, v) { result.headers[k] = v; },
    status(v) { result.status = v; return this; },
    json(v) { result.body = v; }
  })).then(() => result);
}

test('single-page inquiry validates, protects and distinguishes the two email outcomes', async t => {
  const originalFetch = globalThis.fetch;
  const originals = {
    RESEND_API_KEY: 'synthetic-test-secret', INQUIRY_FROM_EMAIL: 'AURIX <fixture@example.invalid>',
    INQUIRY_PREVIEW_CUSTOMER_EMAIL: 'preview@example.invalid', VERCEL_ENV: 'preview',
    GA4_MEASUREMENT_ID: 'G-FIXTURE'
  };
  const previous = Object.fromEntries(Object.keys(originals).map(key => [key, process.env[key]]));
  Object.assign(process.env, originals);
  let notifications = [];
  let providerFailure = '';
  globalThis.fetch = async (url, opts) => {
    assert.equal(String(url), 'https://api.resend.com/emails');
    const kind = opts.headers['Idempotency-Key'].split('/')[2];
    notifications.push({ kind, key: opts.headers['Idempotency-Key'], message: JSON.parse(opts.body) });
    return kind === providerFailure ? new Response('', { status: 503 }) : Response.json({ id: 'synthetic' });
  };
  try {
    const ips = ['192.0.2.1','192.0.2.2','192.0.2.3','192.0.2.4','192.0.2.5'];
    const challenges = Object.fromEntries(await Promise.all(ips.map(async ip => [ip, (await call('GET', { ip })).body.challenge])));
    await sleep(1050);
    const submit = (data, ip = ips[0], headers = {}) => call('POST', {
      body: { ...form, challenge: challenges[ip], ...data }, ip, headers
    });
    await t.test('required fields, consent, JSON size, origin and challenge validation', async () => {
      for (const fields of [{ consent: false }, { phone: '' }, { email: 'invalid' }, { website: 'honeypot' }, { challenge: 'invalid' }]) {
        assert.equal((await submit(fields)).status, 400);
      }
      assert.equal((await submit({}, ips[0], { origin: 'https://unrelated.example.invalid' })).status, 403);
      assert.equal((await submit({ requirements: 'a'.repeat(17000) })).status, 413);
      assert.equal(notifications.length, 0);
    });
    await t.test('actual production recipient and Reply-To, stable retry keys, no preview or customer data in GA', async () => {
      process.env.VERCEL_ENV = 'production';
      const first = await submit({}, ips[1]);
      const duplicate = await submit({}, ips[1]);
      assert.equal(first.status, 200);
      assert.deepEqual(duplicate.body, first.body);
      assert.match(first.body.reference, /^AQ-[A-F0-9]{12}$/);
      assert.equal(first.body.confirmationSent, true);
      assert.deepEqual(notifications[0].message.to, ['aurix.cases@gmail.com']);
      assert.equal(notifications[0].message.reply_to, form.email);
      assert.match(notifications[0].message.text, /Synthetic validation\nSecond line/);
      assert.deepEqual(notifications[1].message.to, [form.email]);
      assert.equal(notifications[0].key, notifications[2].key);
      assert.equal(notifications[1].key, notifications[3].key);
      assert.equal((await call('GET', {}, siteConfig)).body.measurementId, 'G-FIXTURE');
      process.env.VERCEL_ENV = 'preview';
      assert.equal((await call('GET', {}, siteConfig)).body.measurementId, null);
      notifications = [];
    });
    await t.test('manager rejection is a failure and customer confirmation is not attempted', async () => {
      providerFailure = 'admin';
      const rejected = await submit({ email: 'admin-failure@example.invalid' }, ips[2]);
      assert.equal(rejected.status, 502);
      assert.equal(rejected.body.ok, undefined);
      assert.equal(notifications.length, 1);
      assert.match(rejected.body.error, /直接來信/);
      notifications = [];
    });
    await t.test('customer rejection preserves success and preview never mails form-supplied address', async () => {
      providerFailure = 'customer';
      const accepted = await submit({ email: 'customer-failure@example.invalid' }, ips[3]);
      assert.equal(accepted.status, 200);
      assert.equal(accepted.body.ok, true);
      assert.equal(accepted.body.confirmationSent, false);
      assert.deepEqual(notifications.map(record => record.message.to[0]), ['aurix.cases@gmail.com','preview@example.invalid']);
      assert.match(notifications[0].message.subject, /^\[Preview 測試\]/);
      providerFailure = '';
    });
    await t.test('rate limit blocks the sixth send to the same address within a warm instance', async () => {
      for (let i = 1; i <= 6; i++) {
        const value = await submit({ email: 'rate@example.invalid', requirements: 'Synthetic test ' + i }, ips[4]);
        assert.equal(value.status, i <= 5 ? 200 : 429);
        if (i === 6) assert.ok(Number(value.headers['Retry-After']) > 0);
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
