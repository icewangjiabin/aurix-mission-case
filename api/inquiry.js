import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

const brandEmail = 'aurix.cases@gmail.com';
const maxBodyBytes = 16 * 1024;
const formNotice = '暫時無法確認詢價已送達。請直接來信聯繫奧銳。';
const types = new Set(['Pelican 專業防護箱', '無人機設備箱', 'CNC 客製泡棉', '企業批量專案',
  '台灣客製瑞克箱', '其他設備防護需求']);
const limits = new Map();
const windowMs = 10 * 60 * 1000;
let nextPrune = 0;

class FormError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function reply(res, status, body) {
  return res.status(status).json(body);
}

function serviceKey() {
  const source = process.env.INQUIRY_SECURITY_SECRET || process.env.RESEND_API_KEY;
  if (!source) throw new FormError(503, formNotice);
  // Domain-separated key; provider credentials themselves never leave the server.
  return createHmac('sha256', source).update('aurix-simple-inquiry-signing-v1').digest();
}

const mac = (key, purpose, value) =>
  createHmac('sha256', key).update(purpose).update('\0').update(value).digest('hex');

function client(req, key) {
  const header = process.env.VERCEL ? req.headers['x-vercel-forwarded-for'] : req.socket?.remoteAddress;
  const value = typeof header === 'string' ? header.split(',')[0].trim() : '';
  return mac(key, 'ip', isIP(value) ? value : 'unknown');
}

function challenge(key, ip) {
  const stamp = `${Date.now()}.${randomBytes(12).toString('hex')}`;
  return `${stamp}.${mac(key, 'challenge', stamp + '.' + ip)}`;
}

function verifyChallenge(key, ip, token) {
  if (typeof token !== 'string' || !/^\d{13}\.[a-f0-9]{24}\.[a-f0-9]{64}$/.test(token)) return false;
  const [time, nonce, signature] = token.split('.');
  const age = Date.now() - Number(time);
  return age >= 1000 && age <= 30 * 60 * 1000 && timingSafeEqual(
    Buffer.from(signature, 'hex'), Buffer.from(mac(key, 'challenge', `${time}.${nonce}.${ip}`), 'hex'));
}

// Basic abuse limit only: counters are per warm instance, not a shared database.
function limit(key, max, res) {
  const now = Date.now();
  if (now >= nextPrune || limits.size >= 2048) {
    for (const [bucket, counter] of limits) if (counter.until <= now) limits.delete(bucket);
    nextPrune = now + 60000;
  }
  const counter = limits.get(key) || { count: 0, until: now + windowMs };
  if (counter.until <= now) { counter.count = 0; counter.until = now + windowMs; }
  if (counter.count >= max || (!limits.has(key) && limits.size >= 2048)) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((counter.until - now) / 1000))));
    throw new FormError(429, '短時間內送出次數較多，請稍候再試，或直接來信聯繫奧銳。');
  }
  counter.count++;
  limits.set(key, counter);
}

async function readBody(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    throw new FormError(415, '請從網站表單送出詢價。');
  }
  const tooLarge = () => new FormError(413, '內容超過字數限制，請縮短後重新送出。');
  if (Number(req.headers['content-length']) > maxBodyBytes) throw tooLarge();
  let body = req.body;
  try {
    if (body === undefined) {
      const parts = [];
      let length = 0;
      for await (const part of req) {
        const chunk = Buffer.from(part);
        length += chunk.length;
        if (length > maxBodyBytes) throw tooLarge();
        parts.push(chunk);
      }
      body = Buffer.concat(parts).toString('utf8');
    }
    if (Buffer.isBuffer(body)) body = body.toString('utf8');
    if (typeof body === 'string') {
      if (Buffer.byteLength(body) > maxBodyBytes) throw tooLarge();
      body = JSON.parse(body);
    }
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error();
    if (Buffer.byteLength(JSON.stringify(body)) > maxBodyBytes) throw tooLarge();
    return body;
  } catch (error) {
    if (error instanceof FormError) throw error;
    throw new FormError(400, '表單資料格式不正確，請檢查後重新送出。');
  }
}

function field(value, max, required = true, multiline = false) {
  if (!required && (value == null || value === '')) return '';
  const text = typeof value === 'string' ? value.trim().replace(/\r\n/g, '\n') : '';
  const controls = multiline ? /[\x00-\x08\x0b-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
  if (typeof value !== 'string' || (required && !text) || text.length > max || controls.test(text)) {
    throw new FormError(400, '請填妥必填欄位並確認字數限制。');
  }
  return text;
}

const emailOK = value => typeof value === 'string' && value.length <= 254 &&
  /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);

function normalize(body) {
  if (body.consent !== true || !types.has(body.projectType)) {
    throw new FormError(400, '請選擇需求類型並同意個人資料蒐集及聯繫。');
  }
  const data = {
    company: field(body.company, 160), contact: field(body.contact, 100), phone: field(body.phone, 60),
    email: field(body.email, 254).toLowerCase(), projectType: body.projectType,
    quantity: field(body.quantity, 100, false), requirements: field(body.requirements, 2500, true, true)
  };
  if (!emailOK(data.email)) throw new FormError(400, '請輸入有效的 Email。');
  if (!/^[\d+().#*\s\-分機extEXT]{5,60}$/.test(data.phone) || (data.phone.match(/\d/g) || []).length < 5) {
    throw new FormError(400, '請輸入有效的聯絡電話，可含區碼或分機。');
  }
  return data;
}

async function send(message, key) {
  try {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(6500), redirect: 'error',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json',
        'Idempotency-Key': key },
      body: JSON.stringify({ from: process.env.INQUIRY_FROM_EMAIL, ...message })
    });
    if (!result.ok) return { ok: false, status: result.status };
    const record = await result.json();
    return { ok: typeof record?.id === 'string' && record.id.length > 0, status: result.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return reply(res, 405, { error: '不支援此方法。' });
    }
    const key = serviceKey();
    const ip = client(req, key);
    if (req.method === 'GET') return reply(res, 200, { challenge: challenge(key, ip) });
    const protocol = !process.env.VERCEL && /^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host || '') ? 'http' : 'https';
    if (req.headers.origin !== `${protocol}://${req.headers.host}` ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
      throw new FormError(403, '請從奧銳詢價頁送出表單。');
    }
    limit('post:' + ip, 12, res);
    const body = await readBody(req);
    if (body.website || !verifyChallenge(key, ip, body.challenge)) {
      throw new FormError(400, '表單驗證失效，請稍候再送出。');
    }
    const data = normalize(body);
    limit('email:' + mac(key, 'email-limit', data.email), 5, res);

    const preview = (process.env.VERCEL_ENV ?? 'development') !== 'production';
    const toCustomer = preview ? process.env.INQUIRY_PREVIEW_CUSTOMER_EMAIL : data.email;
    if (!process.env.RESEND_API_KEY || !process.env.INQUIRY_FROM_EMAIL || !emailOK(toCustomer)) {
      throw new FormError(503, formNotice);
    }
    // Resend deduplicates identical administrator/customer messages across instances for 24 hours.
    const submission = mac(key, 'inquiry-id', JSON.stringify([preview, data]));
    const reference = 'AQ-' + submission.slice(0, 12).toUpperCase();
    const admin = await send({
      to: [brandEmail], reply_to: data.email,
      subject: `${preview ? '[Preview 測試] ' : ''}【AURIX 新詢價】${reference}｜${data.company}`,
      text: [`詢價識別碼：${reference}`, `公司名稱：${data.company}`, `聯絡人：${data.contact}`,
        `聯絡電話：${data.phone}`, `Email：${data.email}`, `需求類型：${data.projectType}`,
        `預估數量：${data.quantity || '未填寫'}`, '', '需求說明：', data.requirements,
        '', '客戶已勾選個人資料蒐集及聯繫同意。'].join('\n')
    }, `aurix/simple/admin/${submission}`);
    if (!admin.ok) {
      console.error('AURIX inquiry: administrator notification failed', admin.status);
      throw new FormError(502, formNotice);
    }
    const customer = await send({
      to: [toCustomer], reply_to: brandEmail,
      subject: `${preview ? '[Preview 測試] ' : ''}AURIX 奧銳｜您的企業詢價已收到`,
      text: [`感謝您聯繫 AURIX 奧銳。詢價識別碼：${reference}。`,
        `需求類型：${data.projectType}。`, '我們已收到詢價，將由專人聯繫。',
        `如需補充，請直接回覆此信或聯繫 ${brandEmail}，不需再次送出相同的詢價。`].join('\n')
    }, `aurix/simple/customer/${submission}`);
    if (!customer.ok) console.warn('AURIX inquiry: customer confirmation failed', customer.status);
    return reply(res, 200, { ok: true, reference, confirmationSent: customer.ok });
  } catch (error) {
    if (!(error instanceof FormError)) console.error('AURIX inquiry: request failed');
    return reply(res, error instanceof FormError ? error.status : 503, {
      error: error instanceof FormError ? error.message : formNotice
    });
  }
}
