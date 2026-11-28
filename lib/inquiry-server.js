import { createHmac, timingSafeEqual, randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { projects, services, quantities, timelines, privacyVersion } from '../assets/inquiry-options.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(res, code, data) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return res.status(code).json(data);
}

export function fail(res, error) {
  if (error instanceof HttpError) return json(res, error.status, { error: error.message });
  console.error('AURIX inquiry service: operation failed');
  return json(res, 503, { error: '系統暫時無法處理，請稍後重試。' });
}

export function sameOrigin(req) {
  const host = req.headers.host;
  const scheme = !process.env.VERCEL && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host || '') ? 'http' : 'https';
  if (!host || req.headers.origin !== `${scheme}://${host}` ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    throw new HttpError(403, '請從本站操作。');
  }
}

export async function readJson(req) {
  sameOrigin(req);
  const max = 16384;
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    throw new HttpError(415, '請使用 JSON 格式。');
  }
  if (Number(req.headers['content-length']) > max) throw new HttpError(413, '資料過長。');
  let body = req.body;
  if (body === undefined && req[Symbol.asyncIterator]) {
    let size = 0;
    const parts = [];
    for await (const part of req) {
      size += Buffer.byteLength(part);
      if (size > max) throw new HttpError(413, '資料過長。');
      parts.push(Buffer.from(part));
    }
    body = Buffer.concat(parts).toString();
  }
  if (Buffer.isBuffer(body)) body = body.toString();
  if (Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body ?? null)) > max) {
    throw new HttpError(413, '資料過長。');
  }
  try {
    if (typeof body === 'string') body = JSON.parse(body);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* malformed JSON */ }
  throw new HttpError(400, '資料格式有誤。');
}

export function text(value, max, required = false) {
  if ((value == null || value === '') && !required) return null;
  if (typeof value !== 'string') throw new HttpError(400, '請確認欄位格式。');
  const result = value.trim();
  if ((required && !result) || result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result)) {
    throw new HttpError(400, '請確認必填欄位與字數限制。');
  }
  return result || null;
}

export const isEmail = value => typeof value === 'string' && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);
export const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const contains = (options, value) => typeof value === 'string' && Object.hasOwn(options, value);
export const pagePaths = new Set(['/', '/about', '/uav-case', '/gcs-case', '/mission-set', '/oem-program',
  '/non-red-supply-chain', '/articles', '/articles/uav-mission-case-design',
  '/articles/non-red-supply-chain-documents', '/inquiry', '/privacy']);
const campaign = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value) ? value : null;

export function normalize(body) {
  const email = text(body.email, 254, true).toLowerCase();
  if (!isEmail(email)) throw new HttpError(400, '請輸入有效的 Email。');
  if (body.consent !== true || body.privacyVersion !== privacyVersion) {
    throw new HttpError(400, '請閱讀並同意隱私權政策。');
  }
  if (!contains(projects, body.project) || !contains(quantities, body.quantity) ||
      !contains(timelines, body.timeline) || !Array.isArray(body.services) ||
      body.services.length > 6 || !body.services.every(value => contains(services, value))) {
    throw new HttpError(400, '請確認專案、採購時間及數量選項。');
  }
  return {
    company_name: text(body.company, 160, true), contact_name: text(body.contact, 100, true),
    job_title: text(body.title, 100), email, phone: text(body.phone, 60),
    project_type: body.project, requested_services: [...new Set(body.services)].sort(),
    quantity_range: body.quantity, expected_timeline: body.timeline,
    requirements: text(body.requirements, 2000), privacy_policy_version: privacyVersion,
    landing_page: pagePaths.has(body.landing) ? body.landing : '/inquiry',
    lead_source: campaign(body.utm_source) ? 'campaign' : body.source === 'internal' ? 'internal' : 'direct',
    utm_source: campaign(body.utm_source), utm_medium: campaign(body.utm_medium), utm_campaign: campaign(body.utm_campaign)
  };
}

export function digest(value) {
  const secret = process.env.INQUIRY_SECURITY_SECRET;
  if (!secret || secret.length < 32) throw new Error('Missing inquiry security configuration');
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function clientKey(req) {
  const ip = process.env.VERCEL ? req.headers['x-vercel-forwarded-for'] : req.socket?.remoteAddress;
  const address = typeof ip === 'string' ? ip.split(',')[0].trim() : '';
  return digest(`ip:${isIP(address) ? address : 'unknown'}`);
}

export function challenge(req) {
  const value = `${Date.now()}.${randomBytes(16).toString('hex')}`;
  return `${value}.${digest(value + clientKey(req))}`;
}

export function verifyChallenge(req, token) {
  if (typeof token !== 'string' || !/^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token)) return false;
  const [time, nonce, signature] = token.split('.');
  const age = Date.now() - Number(time);
  return age >= 1200 && age <= 7200000 && timingSafeEqual(Buffer.from(signature),
    Buffer.from(digest(`${time}.${nonce}${clientKey(req)}`)));
}

export async function supabase(path, { body, method = body === undefined ? 'GET' : 'POST', token, publicAuth = false } = {}) {
  const url = process.env.SUPABASE_URL;
  const apiKey = token || publicAuth ? process.env.SUPABASE_PUBLISHABLE_KEY : process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !apiKey) throw new Error('Supabase configuration unavailable');
  const isModernKey = apiKey.startsWith('sb_');
  const headers = { apikey: apiKey, 'Content-Type': 'application/json' };
  if (token || !isModernKey) headers.Authorization = `Bearer ${token || apiKey}`;
  const response = await fetch(new URL(path, url), {
    method, headers, signal: AbortSignal.timeout(8000), redirect: 'error',
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) {
    const error = new Error('Data service request failed');
    error.providerStatus = response.status;
    throw error;
  }
  const result = await response.text();
  return result ? JSON.parse(result) : null;
}

export const rpc = (name, body = {}, token) => supabase(`/rest/v1/rpc/${name}`, { body, token });

export function deploymentMode() {
  const mode = process.env.INQUIRY_MODE;
  if (!['preview', 'production'].includes(mode) ||
      (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== mode)) {
    throw new Error('Inquiry environment not enabled');
  }
  return mode;
}

async function mail(message, idempotency) {
  if (!process.env.RESEND_API_KEY || !process.env.INQUIRY_FROM_EMAIL) return 'failed';
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(7500), redirect: 'error',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json',
        'Idempotency-Key': idempotency },
      body: JSON.stringify({ from: process.env.INQUIRY_FROM_EMAIL, ...message })
    });
    return response.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function notify(id, actor = null) {
  const preview = deploymentMode() === 'preview';
  const lease = randomUUID();
  const pending = await rpc('aurix_mail_claim', { p_id: id, p_lease: lease });
  if (!pending) return 'busy_or_sent';
  const row = pending;
  const previewMailbox = process.env.INQUIRY_PREVIEW_EMAIL;
  const host = preview && process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://aurix.com.tw';
  const caseUrl = `${host}/admin/inquiries#${id}`;
  const subjectCompany = row.company_name.replace(/[\r\n]+/g, ' ');
  const summary = [`案件編號：${row.inquiry_no}`, `專案類型：${projects[row.project_type]}`,
    `數量：${quantities[row.quantity_range]}`, `採購時間：${timelines[row.expected_timeline]}`,
    `服務：${row.requested_services.map(item => services[item]).join('、') || '待確認'}`].join('\n');
  const send = (kind, recipient, message) => recipient ?
    mail({ to: [recipient], ...message }, `aurix/${id}/${kind}`) : 'failed';
  const admin = row.admin_mail === 'sent' ? 'sent' : await send('admin',
    preview ? previewMailbox : (process.env.INQUIRY_TO_EMAIL || 'aurix.cases@gmail.com'), {
      subject: `【AURIX 新專案詢價】${row.inquiry_no}｜${subjectCompany}`,
      text: `${summary}\n公司：${row.company_name}\n聯絡人：${row.contact_name}\nEmail：${row.email}\n電話：${row.phone || '未提供'}\n後台：${caseUrl}`
    });
  const customer = row.customer_mail === 'sent' ? 'sent' : await send('customer',
    preview ? previewMailbox : row.email, {
      subject: 'AURIX 奧銳｜您的專案詢價已收到',
      text: `感謝您提出設備防護與客製內襯需求。\n\n${summary}\n\n後續將由專人聯繫，確認設備與採購需求。`
    });
  await rpc('aurix_mail_result', { p_id: id, p_lease: lease, p_admin: admin, p_customer: customer, p_actor: actor });
  return admin === 'sent' && customer === 'sent' ? 'sent' : 'failed';
}
