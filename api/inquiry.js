import { challenge, clientKey, deploymentMode, digest, fail, HttpError, isUuid, json, normalize, notify,
  readJson, rpc, verifyChallenge } from '../lib/inquiry-server.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') return json(res, 200, { challenge: challenge(req) });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return json(res, 405, { error: '此方法不受支援。' });
    }
    const body = await readJson(req);
    deploymentMode();
    const data = normalize(body);
    if (body.website || !verifyChallenge(req, body.challenge)) {
      throw new HttpError(400, '表單驗證已失效，請稍候再送出。');
    }
    if (!isUuid(body.submissionKey)) throw new HttpError(400, '表單識別碼無效，請重新整理後重試。');
    const { lead_source, landing_page, utm_source, utm_medium, utm_campaign, ...contact } = data;
    const saved = await rpc('aurix_submit', {
      p_key: body.submissionKey, p_hash: digest(JSON.stringify(contact)),
      p_ip: clientKey(req), p_email: digest(`email:${data.email}`), p_data: data
    });
    if (saved?.result === 'limited') {
      res.setHeader('Retry-After', '3600');
      throw new HttpError(429, '送出次數過多，請稍後再試。');
    }
    if (['duplicate', 'conflict'].includes(saved?.result)) {
      throw new HttpError(409, '這筆資料可能已經送出。如需確認，請聯絡 AURIX。');
    }
    if (!['created', 'replay'].includes(saved?.result) || !isUuid(saved.id) ||
        !/^AX-\d{6}-\d{4}$/.test(saved.inquiry_no)) throw new Error('Invalid persistence result');
    if (saved.result === 'created') {
      try { await notify(saved.id); } catch { console.error('AURIX inquiry: notification remains pending'); }
    }
    return json(res, saved.result === 'created' ? 201 : 200, {
      inquiryNo: saved.inquiry_no, project: saved.project_type
    });
  } catch (error) {
    return fail(res, error);
  }
}
