import { json } from '../lib/inquiry-server.js';

export default function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, {});
  const id = process.env.GA4_MEASUREMENT_ID || '';
  return json(res, 200, {
    measurementId: process.env.INQUIRY_MODE === 'production' && process.env.VERCEL_ENV !== 'preview' &&
      /^G-[A-Z0-9]{4,20}$/.test(id) ? id : null
  });
}
