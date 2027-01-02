import { getRedis, getIP, parse, hit } from '../lib/shared.js';
import { cleanValues, isMonth, isId, clientVersion, checkinMonths, cleanFindings } from '../lib/evolve.js';
import { recordView } from '../lib/activity.js';

// Client-facing. The private link opens one client's Final reports, shared documents and invoice links,
// and lets them send in their own monthly numbers. Everything sent back is built field by field below.
// Drafts, notes, fees, revenue and entries waiting for review are never put in a reply.
// Begin findings go only when Brandon has pressed Share, and only the copy he shared.
async function readHash(redis, key) {
  const raw = (await redis.hgetall(key)) || {};
  return Object.fromEntries(Object.keys(raw).map(k => [k, parse(raw[k])]));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const redis = getRedis();
  if (!redis) return res.status(500).json({ success: false, error: 'Server configuration error. Contact brandon@4thdmc.com.' });
  const b = req.body || {};
  const gone = () => res.status(404).json({ success: false, error: 'This link is not active. Contact brandon@4thdmc.com for a new one.' });
  try {
    if (await hit(redis, 'rate:checkin:' + getIP(req), 3600) > 200) return res.status(429).json({ success: false, error: 'Too many tries. Please wait an hour.' });
    if (!/^[A-Za-z0-9_-]{32}$/.test(String(b.token || ''))) return gone();
    const id = await redis.get('evolve:checkin:' + b.token);
    const client = id ? parse(await redis.get('evolve:client:' + id)) : null;
    if (!client || client.checkinToken !== b.token) return gone();
    // Brandon's own browser says so, and his visits are not counted.
    const saw = what => b.own ? null : recordView(redis, id, client, what);
    if (b.seen) {
      const [kind, key] = [String(b.seen), String(b.key || '')];
      if (kind === 'findings' && client.findings) await saw('findings');
      if (kind === 'report' && isMonth(key) && client.stage !== 'begin' && clientVersion(parse(await redis.hget('evolve:reports:' + id, key)))) await saw('report:' + key);
      if (kind === 'invoice' && isId(key) && parse(await redis.hget('evolve:shared:' + id, key))?.url) await saw('invoice:' + key);
      return res.status(200).json({ success: true });
    }
    if (b.file) {
      const x = isId(b.file) ? parse(await redis.hget('evolve:shared:' + id, b.file)) : null;
      const data = x && x.type ? await redis.get('evolve:file:' + id + ':' + b.file) : null;
      if (!data) return res.status(404).json({ success: false, error: 'That document is no longer here. Contact brandon@4thdmc.com.' });
      await saw('file:' + b.file);
      return res.status(200).json({ success: true, name: x.name + x.ext, type: x.type, data: String(data).slice(4) });
    }
    const begin = client.stage === 'begin', open = begin ? { months: [], pick: null } : checkinMonths(client);
    if (!b.values) {
      const [saved, shared] = await Promise.all([readHash(redis, 'evolve:reports:' + id), readHash(redis, 'evolve:shared:' + id)]);
      const reports = begin ? [] : Object.keys(saved).filter(isMonth).sort().reverse().map(month => ({ month, v: clientVersion(saved[month]) })).filter(x => x.v).map(x => ({ month: x.month, text: x.v.text, finalized: x.v.at }));
      const items = Object.values(shared).filter(Boolean).sort((x, y) => y.added.localeCompare(x.added));
      await saw('open');
      return res.status(200).json({
        success: true, business: client.business, stage: begin ? 'begin' : 'evolve', findings: cleanFindings(client.findings), term: { signed: client.signed || '', start: client.start || '', end: client.end || '' },
        metrics: begin ? [] : client.metrics.map(({ id, label, unit }) => ({ id, label, unit })), months: open.months, month: open.pick, reports,
        documents: items.filter(x => x.type).map(({ id, kind, name, added }) => ({ id, kind, name, added })),
        invoices: items.filter(x => x.url).map(({ id, name, url, paid, added }) => ({ id, name, url, paid: !!paid, added }))
      });
    }
    if (!isMonth(b.month) || !open.months.includes(b.month)) return res.status(400).json({ success: false, error: 'Please pick a month.' });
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
