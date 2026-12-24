import { getRedis, getIP, parse, hit, sessionKey, codeAllows } from '../lib/shared.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const { password, tool = 'review' } = req.body || {};
  if (!password || typeof password !== 'string') return res.status(400).json({ success: false, error: 'No access code provided.' });
  const redis = getRedis();
  if (!redis) return res.status(500).json({ success: false, error: 'Server configuration error. Contact brandon@4thdmc.com.' });

  try {
    // Wrong codes are counted per visitor, so codes cannot be guessed in bulk.
    const failKey = 'rate:authfail:' + getIP(req);
    if (Number(await redis.get(failKey)) >= 20) {
      return res.status(429).json({ success: false, error: 'Too many wrong codes. Please try again in 15 minutes.' });
    }
    const raw = await redis.get(sessionKey(password));
    if (raw === null || raw === undefined) {
      await hit(redis, failKey, 900);
      return res.status(401).json({ success: false, error: 'Invalid access code. Please check your code or contact brandon@4thdmc.com.' });
    }
    const session = parse(raw);
    if (!session || typeof session.limit === 'undefined') {
      console.error('An access code holds data that cannot be read');
      return res.status(500).json({ success: false, error: 'There is a problem with this code. Contact brandon@4thdmc.com.' });
    }
    if (!codeAllows(session, tool)) {
      return res.status(403).json({ success: false, error: 'This code does not include this tool. Contact brandon@4thdmc.com to add it.' });
    }
    const used = session.used || 0;
    return res.status(200).json({ success: true, remaining: Math.max(0, session.limit - used), limit: session.limit, used });
  } catch (err) {
    console.error('Auth error:', err.message);
    return res.status(500).json({ success: false, error: 'Server error. Please try again.' });
  }
}
