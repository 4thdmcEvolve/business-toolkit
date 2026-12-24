import { Redis } from '@upstash/redis';
import crypto from 'crypto';

export const FAST_MODEL = 'claude-haiku-5-5';
export const REPORT_MODEL = 'claude-sonnet-5-6';
const OLDER_MODEL = { [FAST_MODEL]: 'claude-haiku-4-5-20251001', [REPORT_MODEL]: 'claude-sonnet-4-6' };

export function getRedis() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

export function getIP(req) {
  return (
    req.headers['x-real-ip'] ||
    req.headers['x-forwarded-for']?.split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown'
  );
}

export function parse(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

// Counts hits in Redis so the limit holds across server instances.
export async function hit(redis, key, windowSeconds) {
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, windowSeconds);
  return n;
}

// Access codes. A code with no "tools" list is an original Review Request code.
export function sessionKey(code) {
  return 'session:' + String(code).trim().toLowerCase();
}
export function codeAllows(session, tool) {
  const tools = Array.isArray(session.tools) ? session.tools : ['review'];
  return tools.includes(tool);
}

// Constant-time check of the owner key. Fails closed when the key is not configured.
export function ownerKeyOk(given) {
  const expected = process.env.TRACKER_ADMIN_KEY;
  if (!expected || !given) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function newId(bytes) {
  return crypto.randomBytes(bytes).toString('base64url');
}

// oldMaxTokens is the limit for the older model, which only runs if the newer one turns the request down.
export async function askClaude({ model, prompt, maxTokens, oldMaxTokens }) {
  const tries = [{ model, max_tokens: maxTokens }];
  if (OLDER_MODEL[model]) tries.push({ model: OLDER_MODEL[model], max_tokens: oldMaxTokens || maxTokens });
  for (const [i, m] of tries.entries()) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ ...m, messages: [{ role: 'user', content: prompt }] })
    });
    const data = await r.json().catch(() => ({}));
    const turnedDown = [400, 403, 404].includes(r.status) || (r.ok && data.stop_reason === 'refusal');
    if (turnedDown && i < tries.length - 1) {
      console.error(m.model + ' turned the request down, using the older model:', data.error?.message || data.stop_reason || r.status);
      continue;
    }
    if (!r.ok) throw new Error('AI service returned ' + r.status + ': ' + (data.error?.message || 'no detail'));
    if (data.stop_reason === 'refusal') throw new Error('AI declined the request');
    if (data.stop_reason === 'max_tokens') throw new Error('AI response was cut off');
    // Replies can start with a thinking block, so pick out the text by type.
    return (data.content || []).filter(b => b.type === 'text').map(b => b.text || '').join('').trim();
  }
}
