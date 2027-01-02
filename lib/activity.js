import { parse } from './shared.js';

// What a client has opened: one entry per thing, with first time, last time and count.
// No names, locations or device details are kept. It shows that someone with the link opened it, not who.
export const vKey = id => 'evolve:views:' + id;
const QUIET = 30 * 60 * 1000; // opening the same thing again within 30 minutes is one visit
const DAY = 20 * 60 * 60 * 1000;

// Recording must never stop the client page from working, so every failure is swallowed and logged.
export async function recordView(redis, id, client, what) {
  try {
    const now = new Date().toISOString(), old = parse(await redis.hget(vKey(id), what));
    if (!old || Date.now() - Date.parse(old.last) > QUIET || (what === 'open' && client.checkinAt > old.last)) {
      await redis.hset(vKey(id), { [what]: JSON.stringify({ n: (old?.n || 0) + 1, first: old?.first || now, last: now }) });
    }
    if (what === 'open') await alertBrandon(redis, id, client, now);
  } catch (err) { console.error('Could not record a view:', err.message); }
}

// Emails Brandon only, never the client. Off until BREVO_API_KEY is set for this project.
// At most one a day per client, plus the first time a new link is opened.
async function alertBrandon(redis, id, client, now) {
  if (!process.env.BREVO_API_KEY) return;
  const sent = parse(await redis.hget(vKey(id), 'alert'));
  if (sent && Date.now() - Date.parse(sent.last) < DAY && !(client.checkinAt > sent.last)) return;
  await redis.hset(vKey(id), { alert: JSON.stringify({ last: now }) });
  const when = new Date(now).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', signal: AbortSignal.timeout(4000),
    headers: { 'Content-Type': 'application/json', 'api-key': process.env.BREVO_API_KEY },
    body: JSON.stringify({
      sender: { name: 'Evolve Results Tracker', email: 'brandon@4thdmc.com' },
      to: [{ email: process.env.ALERT_EMAIL || 'brandon@4thdmc.com' }],
      subject: client.business + ' opened their client page',
      textContent: client.business + ' opened their client page on ' + when + ' Eastern.\n\nSee what they opened: https://evolvetracker.4thdmc.space/tracker (Client activity tab)\n\nYou get at most one of these a day for each client.'
    })
  });
  if (!r.ok) console.error('The open alert was not sent. Brevo returned', r.status);
}
