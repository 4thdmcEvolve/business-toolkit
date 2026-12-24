// Pure logic for the Evolve results tracker: cleaning input and doing the math.
export const LEAKS = [
  ['lead_acquisition', 'Lead Acquisition'],
  ['conversion', 'Conversion'],
  ['retention', 'Retention'],
  ['pricing_margin', 'Pricing and Margin'],
  ['expansion_revenue', 'Expansion Revenue'],
  ['trust_visibility', 'Trust and Visibility']
];
const UNITS = ['number', 'money', 'hours', 'percent', 'days'];
const BASIS = ['none', 'estimated', 'measured'];
const NOTE_FIELDS = ['work', 'changes', 'waiting', 'compliance', 'systems', 'next'];

export const isMonth = m => /^20\d\d-(0[1-9]|1[0-2])$/.test(String(m));
export const isId = s => /^[A-Za-z0-9_-]{6,40}$/.test(String(s));

const str = (v, max) => String(v ?? '').trim().slice(0, max);
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function cleanClient(c) {
  const seen = new Set();
  const metrics = (Array.isArray(c.metrics) ? c.metrics : []).slice(0, 20).map((m, i) => {
    let id = /^[a-z0-9_]{1,40}$/.test(m.id || '') ? m.id : 'm' + (i + 1);
    while (seen.has(id)) id += 'x';
    seen.add(id);
    return {
      id,
      label: str(m.label, 80),
      unit: UNITS.includes(m.unit) ? m.unit : 'number',
      better: m.better === 'down' ? 'down' : 'up',
      baseline: num(m.baseline),
      target: num(m.target)
    };
  }).filter(m => m.label);
  const leaks = {};
  for (const [key] of LEAKS) {
    const l = (c.leaks || {})[key] || {};
    leaks[key] = { active: !!l.active, low: num(l.low), high: num(l.high) };
  }
  return {
    business: str(c.business, 120),
    contact: str(c.contact, 120),
    tier: str(c.tier, 60),
    start: isMonth(c.start) ? c.start : '',
    end: isMonth(c.end) ? c.end : '',
    setupFee: num(c.setupFee),
    monthlyFee: num(c.monthlyFee),
    regulated: !!c.regulated,
    baselineNote: str(c.baselineNote, 1000),
    metrics,
    leaks
  };
}

export function cleanValues(values, client) {
  const out = {};
  for (const m of client.metrics) {
    const n = num((values || {})[m.id]);
    if (n !== null) out[m.id] = n;
  }
  return out;
}

export function cleanMonth(m, client) {
  const out = { values: cleanValues(m.values, client), leaks: {} };
  for (const [key] of LEAKS) {
    const l = (m.leaks || {})[key] || {};
    const basis = BASIS.includes(l.basis) ? l.basis : 'none';
    out.leaks[key] = {
      basis,
      amount: basis === 'none' ? null : num(l.amount),
      note: str(l.note, 500)
    };
  }
  for (const f of NOTE_FIELDS) out[f] = str(m[f], 4000);
  // Which numbers the client sent in themselves.
  out.reported = Object.keys(out.values).filter(id => Array.isArray(m.reported) && m.reported.includes(id));
  return out;
}

const idx = m => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;

// Everything shown on screen or given to the report writer comes from here.
export function summarize(client, months, upTo) {
  const keys = Object.keys(months).filter(k => isMonth(k) && k <= upTo).sort();
  const metrics = client.metrics.map(m => {
    const points = keys.filter(k => months[k].values && months[k].values[m.id] !== undefined)
      .map(k => ({ month: k, value: months[k].values[m.id], reported: (months[k].reported || []).includes(m.id) }));
    const latest = points[points.length - 1] || null;
    const previous = points[points.length - 2] || null;
    let change = null, pct = null, direction = 'unknown';
    if (latest && m.baseline !== null) {
      change = Math.round((latest.value - m.baseline) * 100) / 100;
      pct = m.baseline !== 0 ? Math.round((change / Math.abs(m.baseline)) * 1000) / 10 : null;
      direction = change === 0 ? 'same' : ((change > 0) === (m.better === 'up') ? 'better' : 'worse');
    }
    return { ...m, points, latest, previous, change, pct, direction };
  });
  let measured = 0, estimated = 0;
  const leaks = LEAKS.map(([key, label]) => {
    const base = client.leaks[key];
    let me = 0, es = 0;
    for (const k of keys) {
      const l = months[k].leaks && months[k].leaks[key];
      if (!l || l.amount === null || l.amount === undefined) continue;
      if (l.basis === 'measured') me += l.amount;
      if (l.basis === 'estimated') es += l.amount;
    }
    measured += me; estimated += es;
    return { key, label, active: base.active, low: base.low, high: base.high, measured: me, estimated: es };
  });
  let monthsBilled = 0;
  if (client.start && upTo >= client.start) {
    const last = client.end && client.end < upTo ? client.end : upTo;
    monthsBilled = idx(last) - idx(client.start) + 1;
  }
  const feesKnown = client.monthlyFee !== null || client.setupFee !== null;
  const fees = feesKnown ? (monthsBilled > 0 ? (client.setupFee || 0) + (client.monthlyFee || 0) * monthsBilled : 0) : null;
  return {
    upTo, metrics, leaks, measured, estimated, fees, monthsBilled,
    missingBaselines: client.metrics.filter(m => m.baseline === null).map(m => m.label)
  };
}

// A number stays "reported by the client" only while it matches what the client sent.
export function markReported(values, submission, previous) {
  return Object.keys(values).filter(id =>
    (submission && submission.values && submission.values[id] === values[id]) ||
    (previous && (previous.reported || []).includes(id) && previous.values[id] === values[id]));
}

export function reportFacts(client, months, month) {
  const m = months[month];
  const s = summarize(client, months, month);
  return {
    business: client.business, contact: client.contact, engagement: client.tier, month,
    engagement_start: client.start, engagement_end: client.end,
    completed_work: m.work, what_changed: m.changes, waiting_on_client: m.waiting,
    compliance_and_approvals: m.compliance, system_status: m.systems, next_month_priorities: m.next,
    // Only numbers recorded this month reach the writer, so there is nothing to pad out.
    metrics: s.metrics.filter(x => x.latest && x.latest.month === month).map(x => ({
      name: x.label, unit: x.unit, better_when: x.better === 'up' ? 'higher' : 'lower', starting_point: x.baseline, target: x.target,
      this_month: x.latest.value, change_from_start: x.change, percent_change: x.pct, direction: x.direction,
      source: x.latest.reported ? 'reported by the client' : 'recorded by Brandon'
    })),
    revenue_impact_this_month: LEAKS.map(([k, label]) => ({ category: label, ...(m.leaks[k] || {}) })).filter(l => l.basis !== 'none' || l.note),
    revenue_impact_to_date: { measured: s.measured, estimated: s.estimated }
  };
}

// Every number written in the report that does not appear in the saved record.
export function numbersNotOnRecord(text, facts) {
  const find = v => (String(v).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n => n.replace(/,/g, '').replace(/^0+(?=\d)/, '').replace(/\.0+$/, ''));
  const known = new Set(find(JSON.stringify(facts)));
  return [...new Set(find(text).filter(n => !known.has(n)))].slice(0, 30);
}
