import { Redis } from '@upstash/redis';
import crypto from 'crypto';

export const FAST_MODEL = 'claude-haiku-4-5-20251001';
export const REPORT_MODEL = 'claude-sonnet-4-6';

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

export async function askClaude({ model, prompt, maxTokens }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('AI service returned ' + res.status + ': ' + (data.error?.message || 'no detail'));
  if (data.stop_reason === 'max_tokens') throw new Error('AI response was cut off');
  return (data.content || []).map(b => b.text || '').join('').trim();
}
