import crypto from 'crypto';
import { getRedis, getIP, parse, hit } from '../lib/shared.js';
import { LEAKS, cleanMonth, isMonth, num } from '../lib/evolve.js';

// Claude connector for the Evolve tracker (MCP over Streamable HTTP, stateless).
// The private link can see client names and what is tracked, and can leave a month for Brandon to review.
// It cannot read results, fees or reports, and cannot change anything already saved.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const NOTES = {
  work: 'What we completed. Include session dates.',
  changes: 'What changed in the business. Only changes the client made or reported.',
  waiting: 'Waiting on the client. Each item with who owes it and by when, if a date is on file.',
  compliance: 'Compliance and approvals. What is approved in writing with the date, and what is still waiting.',
  systems: 'Status of what we built. Each item with its exact status, including anything broken.',
  next: 'Priorities for next month. Only what is already planned in the files, with dates.'
};
const RULES = 'Use only facts from this client\'s files that are dated inside the month. Never guess: leave a field out if it is not on file. Tested is not live, and a spoken yes is not written approval. The client reads a report built from this, so leave out internal comments, upsell ideas, and the names of the client\'s own customers.';
const text = { type: 'string', maxLength: 4000 };

const TOOLS = [
  {
    name: 'list_clients',
    title: 'List tracker clients',
    description: 'Lists the clients in the Evolve Results Tracker, the numbers tracked for each one, their active leak categories, and which months are saved or waiting for review. Call this first to get the exact client name and number ids.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  {
    name: 'submit_month',
    title: 'Send a month for review',
    description: 'Fills in one month for one client and leaves it for Brandon to review. Nothing is saved to the client\'s record until he approves it in the tracker, and nothing goes to the client. Sending the same month again replaces the version waiting for review. ' + RULES,
    inputSchema: {
      type: 'object',
      properties: {
        client: { type: 'string', description: 'Business name exactly as list_clients returns it.' },
        month: { type: 'string', pattern: '^20\\d\\d-(0[1-9]|1[0-2])$', description: 'The month the work happened, as YYYY-MM.' },
        numbers: { type: 'object', additionalProperties: { type: 'number' }, description: 'Number ids from list_clients mapped to this month\'s value. Leave out any that are not on file.' },
        revenue: {
          type: 'array',
          description: 'Only when revenue impact is on file. "measured" needs a specific deal or payment.',
          items: {
            type: 'object',
            properties: {
              category: { type: 'string', enum: LEAKS.map(l => l[0]) },
              basis: { type: 'string', enum: ['estimated', 'measured'] },
              amount: { type: 'number' },
              how_we_know: { type: 'string', maxLength: 500 }
            },
            required: ['category', 'basis', 'amount', 'how_we_know'], additionalProperties: false
          }
        },
        ...Object.fromEntries(Object.entries(NOTES).map(([k, d]) => [k, { ...text, description: d }])),
        check_these: { ...text, description: 'Private note to Brandon: sources used, conflicts between files, and anything he should confirm. Never goes in the report.' }
      },
      required: ['client', 'month', 'check_these'], additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }
];

const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());

async function allClients(redis) {
  const out = [];
  for (const id of await redis.smembers('evolve:clients')) {
    const c = parse(await redis.get('evolve:client:' + id));
    if (c) out.push({ id, ...c });
  }
  return out;
}

async function callTool(redis, name, a) {
  const clients = await allClients(redis);
  if (name === 'list_clients') {
    const rows = [];
    for (const c of clients) {
      const [saved, waiting] = await Promise.all([redis.hkeys('evolve:months:' + c.id), redis.hkeys('evolve:drafted:' + c.id)]);
      rows.push({
        client: c.business, stage: c.stage || 'evolve', engagement: c.tier, first_month: c.start, last_month: c.end, regulated: c.regulated,
        numbers: c.metrics.map(m => ({ id: m.id, label: m.label, unit: m.unit })),
        active_categories: LEAKS.filter(([k]) => c.leaks[k].active).map(([k]) => k),
        months_saved: (saved || []).sort(), months_waiting_for_review: (waiting || []).sort()
      });
    }
    return { clients: rows };
  }
  const c = clients.find(x => x.business.toLowerCase() === String(a.client || '').trim().toLowerCase());
  if (!c) throw new Error('No client named "' + a.client + '". Use the exact name from list_clients.');
  if (c.stage === 'begin') throw new Error('This client is still in Begin. Months start when they move to Evolve.');
  if (!isMonth(a.month)) throw new Error('Month must look like 2026-12.');
  if (c.start && a.month < c.start || c.end && a.month > c.end) throw new Error('That month is outside this engagement (' + c.start + ' to ' + (c.end || 'open') + ').');
  const ids = c.metrics.map(m => m.id);
  const values = a.numbers && typeof a.numbers === 'object' ? a.numbers : {};
  for (const k of Object.keys(values)) {
    if (!ids.includes(k)) throw new Error('Unknown number id "' + k + '". Valid ids: ' + ids.join(', '));
    if (num(values[k]) === null) throw new Error('"' + k + '" must be a number. Leave it out if it is not on file.');
  }
  const leaks = {};
  for (const r of Array.isArray(a.revenue) ? a.revenue : []) {
    if (!r || !c.leaks[r.category] || !c.leaks[r.category].active) throw new Error('"' + (r && r.category) + '" is not an active category for this client.');
    if (num(r.amount) === null || !String(r.how_we_know || '').trim()) throw new Error('Revenue for ' + r.category + ' needs an amount and how we know.');
    leaks[r.category] = { basis: r.basis, amount: r.amount, note: r.how_we_know };
  }
  const month = cleanMonth({ ...a, values, leaks }, c);
  if (!Object.keys(month.values).length && !Object.keys(leaks).length && !Object.keys(NOTES).some(k => month[k])) throw new Error('Nothing to send. Fill in at least one number or section.');
  month.check = String(a.check_these || '').trim().slice(0, 4000);
  month.at = new Date().toISOString();
  await redis.hset('evolve:drafted:' + c.id, { [a.month]: JSON.stringify(month) });
  return {
    status: 'waiting_for_review', client: c.business, month: a.month,
    numbers_left_blank: c.metrics.filter(m => month.values[m.id] === undefined).map(m => m.label),
    next_step: 'Brandon opens this client in the tracker, goes to Record a month, checks it and saves.'
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const redis = getRedis();
  if (!redis) return res.status(500).json({ error: 'Not configured' });
  try {
    const ip = getIP(req);
    const given = String(new URL(req.url, 'http://x').searchParams.get('token') || '');
    const token = await redis.get('evolve:connector');
    if (!token || !given || !same(given, String(token))) {
      if (await hit(redis, 'rate:mcpfail:' + ip, 900) > 30) return res.status(429).json({ error: 'Too many tries' });
      return res.status(404).json({ error: 'Not found' });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Use POST' }); }
    if (await hit(redis, 'rate:mcp', 3600) > 600) return res.status(429).json({ error: 'Too many requests' });

    const m = req.body;
    if (!m || typeof m !== 'object' || Array.isArray(m) || m.jsonrpc !== '2.0') return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
    if (m.id === undefined || m.id === null) return res.status(202).end();
    const ok = result => res.status(200).json({ jsonrpc: '2.0', id: m.id, result });
    const bad = (code, message) => res.status(200).json({ jsonrpc: '2.0', id: m.id, error: { code, message } });
    const p = m.params || {};
    if (m.method === 'initialize') {
      return ok({
        protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'evolve-results-tracker', title: 'Evolve Results Tracker', version: '1.0.0' },
        instructions: 'Records monthly client results for Brandon Russell, 4THDMC | EVOLVE LLC. Call list_clients, read the client\'s files for the month, then submit_month. Everything waits for his review. ' + RULES
      });
    }
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: TOOLS });
    if (m.method === 'tools/call') {
      if (!TOOLS.some(t => t.name === p.name)) return bad(-32602, 'Unknown tool');
      try {
        const out = await callTool(redis, p.name, p.arguments || {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(out) }] });
      } catch (e) {
        return ok({ isError: true, content: [{ type: 'text', text: e.message }] });
      }
    }
    return bad(-32601, 'Method not found');
  } catch (err) {
    console.error('Connector error:', err.message);
    return res.status(500).json({ error: 'Something went wrong' });
  }
}
