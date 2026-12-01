export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({});
  const id = process.env.GA4_MEASUREMENT_ID || '';
  return res.status(200).json({
    measurementId: process.env.VERCEL_ENV !== 'preview' && /^G-[A-Z0-9]{4,20}$/.test(id) ? id : null
  });
}
