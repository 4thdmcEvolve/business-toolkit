import { getRedis, getIP, parse, hit } from '../lib/shared.js';
import { cleanValues, isMonth } from '../lib/evolve.js';

// Client-facing. The private link only lets a client send in their own monthly numbers.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const redis = getRedis();
  if (!redis) return res.status(500).json({ success: false, error: 'Server configuration error. Contact brandon@4thdmc.com.' });
  const b = req.body || {};
  const gone = () => res.status(404).json({ success: false, error: 'This link is not active. Contact brandon@4thdmc.com for a new one.' });
  try {
    if (await hit(redis, 'rate:checkin:' + getIP(req), 3600) > 60) return res.status(429).json({ success: false, error: 'Too many tries. Please wait an hour.' });
    if (!/^[A-Za-z0-9_-]{32}$/.test(String(b.token || ''))) return gone();
    const id = await redis.get('evolve:checkin:' + b.token);
    const client = id ? parse(await redis.get('evolve:client:' + id)) : null;
    if (!client || client.checkinToken !== b.token) return gone();
    if (!b.values) {
      return res.status(200).json({ success: true, business: client.business, metrics: client.metrics.map(({ id, label, unit }) => ({ id, label, unit })) });
    }
    if (!isMonth(b.month)) return res.status(400).json({ success: false, error: 'Please pick a month.' });
    const values = cleanValues(b.values, client);
    const note = String(b.note || '').trim().slice(0, 2000);
    if (!Object.keys(values).length && !note) return res.status(400).json({ success: false, error: 'Please fill in at least one number.' });
    await redis.hset('evolve:submitted:' + id, { [b.month]: JSON.stringify({ values, note, at: new Date().toISOString() }) });
    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Check-in error:', err.message);
    return res.status(500).json({ success: false, error: 'That did not save. Please try again.' });
  }
}
