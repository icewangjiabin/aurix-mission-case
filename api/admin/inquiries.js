import { clientKey, fail, HttpError, isEmail, isUuid, json, notify, readJson, rpc,
  supabase, text } from '../../lib/inquiry-server.js';
import { projects, statuses, lossReasons } from '../../assets/inquiry-options.js';

const sessionCookie = '__Host-aurix_staff';
const taipeiDate = value => new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
const publicFields = 'id,inquiry_no,created_at,updated_at,company_name,contact_name,job_title,email,phone,project_type,requested_services,quantity_range,expected_timeline,requirements,lead_source,landing_page,utm_source,utm_medium,utm_campaign,status,assigned_to,quotation_amount,expected_close_date,next_follow_up_at,loss_reason,consent_at,privacy_policy_version,notification_status';

function setSession(res, token = '', age = 0) {
  res.setHeader('Set-Cookie', `${sessionCookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`);
}

function accessToken(req) {
  const cookie = /(?:^|;\s*)__Host-aurix_staff=([\w.-]+)(?:;|$)/.exec(req.headers.cookie || '');
  if (!cookie) throw new HttpError(401, '請登入員工帳號。');
  return cookie[1];
}

async function staff(token) {
  try {
    const role = await rpc('aurix_staff_role', {}, token);
    if (!['admin', 'staff'].includes(role)) throw new HttpError(403, '此帳號尚未獲得員工授權。');
    return role;
  } catch (error) {
    if (error.providerStatus === 401) throw new HttpError(401, '登入已失效，請重新登入。');
    throw error;
  }
}

function date(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) throw new HttpError(400, '日期格式有誤。');
  const parsed = new Date(`${value}T00:00:00+08:00`);
  if (!Number.isFinite(+parsed) || taipeiDate(parsed) !== value || !/^[12]/.test(value)) {
    throw new HttpError(400, '日期無效。');
  }
  return value;
}

function fields(body) {
  const status = body.status;
  if (typeof status !== 'string' || !Object.hasOwn(statuses, status)) throw new HttpError(400, '狀態無效。');
  const amount = body.quotation_amount;
  if (amount != null && (typeof amount !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount))) {
    throw new HttpError(400, '報價金額無效。');
  }
  const assignee = body.assigned_to || null;
  if (assignee && !isUuid(assignee)) throw new HttpError(400, '負責人無效。');
  const reason = status === 'lost' ? body.loss_reason || null : null;
  if (reason && !Object.hasOwn(lossReasons, reason)) throw new HttpError(400, '未成交原因無效。');
  const follow = body.next_follow_up_at || null;
  if (follow && (typeof follow !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(follow))) {
    throw new HttpError(400, '追蹤時間無效。');
  }
  if (follow) date(follow.slice(0, 10));
  return {
    status, assigned_to: assignee, loss_reason: reason, quotation_amount: amount ?? null,
    expected_close_date: date(body.expected_close_date),
    next_follow_up_at: follow ? `${follow}:00+08:00` : null
  };
}

export function csvCell(value) {
  let cell = String(value ?? '');
  if (/^[\s\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}

function filters(query) {
  return {
    p_search: text(query.search, 100),
    p_from: date(query.from), p_to: date(query.to),
    p_status: Object.hasOwn(statuses, query.status) ? query.status : null,
    p_type: Object.hasOwn(projects, query.project) ? query.project : null,
    p_assignee: isUuid(query.assigned) ? query.assigned : null,
    p_follow: date(query.follow)
  };
}

async function login(req, res, body) {
  if (!await rpc('aurix_limit', { p_bucket: 'login:' + clientKey(req), p_limit: 30 })) {
    throw new HttpError(429, '登入嘗試過多，請稍後再試。');
  }
  const email = text(body.email, 254, true);
  text(body.password, 256, true);
  if (!isEmail(email)) throw new HttpError(400, '請確認帳號格式。');
  let auth;
  try {
    auth = await supabase('/auth/v1/token?grant_type=password', { body: { email, password: body.password }, publicAuth: true });
  } catch (error) {
    if (error.providerStatus === 429) throw new HttpError(429, '登入嘗試過多，請稍後再試。');
    if ([400, 401, 403].includes(error.providerStatus)) throw new HttpError(401, '帳號或密碼有誤。');
    throw error;
  }
  const role = await staff(auth.access_token);
  setSession(res, auth.access_token, Math.min(3600, auth.expires_in || 3600));
  return json(res, 200, { role });
}

async function invite(res, body) {
  const token = body.token;
  const password = body.password;
  if (typeof token !== 'string' || !/^[\w.-]{40,4096}$/.test(token) ||
      typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new HttpError(400, '請使用有效邀請連結及至少 12 字元的密碼。');
  }
  await staff(token);
  await supabase('/auth/v1/user', { method: 'PUT', body: { password }, token });
  return json(res, 200, { ok: true });
}

export default async function handler(req, res) {
  try {
    if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: '此方法不受支援。' });
    const body = req.method === 'POST' ? await readJson(req) : null;
    if (body?.action === 'login') return await login(req, res, body);
    if (body?.action === 'invite') return await invite(res, body);
    if (body?.action === 'logout') {
      setSession(res);
      return json(res, 200, { ok: true });
    }
    const token = accessToken(req);
    const role = await staff(token);

    if (body && !['list', 'detail', 'export'].includes(body.action)) {
      if (!isUuid(body.id)) throw new HttpError(400, '案件識別碼無效。');
      if (body.action === 'retry') return json(res, 200, { result: await notify(body.id, (await supabase('/auth/v1/user', { token })).id) });
      if (body.action === 'edit' || body.action === 'contact') {
        const version = body.action === 'edit' ? text(body.version, 48, true) : null;
        if (version && !Number.isFinite(Date.parse(version))) throw new HttpError(400, '案件版本無效。');
        const note = body.action === 'contact' ? text(body.note, 2000, true) : null;
        try {
          const updated = await rpc('aurix_edit', { p_id: body.id,
            p_fields: body.action === 'edit' ? fields(body.fields || {}) : null, p_note: note, p_version: version }, token);
          if (!updated) throw new HttpError(409, '案件已更新，請重新載入後再編輯。');
        } catch (error) {
          if (error.providerStatus === 400) throw new HttpError(400, '案件資料無效，請確認負責人與欄位。');
          throw error;
        }
        return json(res, 200, { ok: true });
      }
      throw new HttpError(400, '操作無效。');
    }

    if (body?.action === 'detail') {
      if (!isUuid(body.id)) throw new HttpError(400, '案件識別碼無效。');
      const [rows, activities, people] = await Promise.all([
        supabase(`/rest/v1/inquiries?id=eq.${body.id}&select=${publicFields}`, { token }),
        supabase(`/rest/v1/inquiry_activities?inquiry_id=eq.${body.id}&order=created_at.desc&limit=100`, { token }),
        supabase('/rest/v1/inquiry_staff?select=user_id,display_name,active&order=display_name', { token })
      ]);
      if (!rows.length) throw new HttpError(404, '找不到案件。');
      return json(res, 200, { row: rows[0], activities, people, role });
    }
    const filter = filters(body?.filters || {});
    if (body?.action === 'export') {
      if (role !== 'admin') throw new HttpError(403, '僅管理員可匯出。');
      const rows = await rpc('aurix_list', { ...filter, p_offset: 0, p_limit: 501 }, token);
      if (rows.length > 500) throw new HttpError(400, '請縮小篩選範圍至 500 筆以下。');
      const columns = ['inquiry_no','created_at','company_name','contact_name','email','phone',
        'project_type','status','assigned_to','quotation_amount','next_follow_up_at'];
      const csv = [columns.map(csvCell).join(','), ...rows.map(row => columns.map(key => csvCell(row[key])).join(','))].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Content-Disposition', 'attachment; filename="aurix-inquiries.csv"');
      return res.status(200).send('\uFEFF' + csv);
    }
    const page = Number.isInteger(body?.page) && body.page > 0 && body.page <= 9999 ? body.page : 1;
    const [rows, summary, people] = await Promise.all([
      rpc('aurix_list', { ...filter, p_offset: (page - 1) * 25, p_limit: 26 }, token),
      rpc('aurix_summary', {}, token),
      supabase('/rest/v1/inquiry_staff?select=user_id,display_name,active&order=display_name', { token })
    ]);
    return json(res, 200, { rows: rows.slice(0, 25), more: rows.length > 25, page, summary, people, role });
  } catch (error) {
    return fail(res, error);
  }
}
