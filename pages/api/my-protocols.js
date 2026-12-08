import { authorizeSession } from '../../lib/fsm/session-auth';

// /api/my-protocols.js
// Per-user custom protocol storage in Upstash KV.
// Key: my_protocols:{email}
//
// GET  → returns { protocols: [...] } for the authenticated user
// POST → { protocols: [...] } — replaces the user's full protocol list

// ── KV helpers ────────────────────────────────────────────────────────────────
async function kvGet(key) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('KV not configured');
  const res = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) throw new Error('KV read failed');
  const response = await res.json();
  if (!response || response.error || !Object.prototype.hasOwnProperty.call(response, 'result')) throw new Error('Invalid KV response');
  if (response.result === null) return null;
  if (typeof response.result !== 'string' || Buffer.byteLength(response.result) > 2_000_000) throw new Error('Invalid stored protocols');
  const parsed = JSON.parse(response.result);
  const value = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
  if (!Array.isArray(value) || value.length > 500 || Buffer.byteLength(JSON.stringify(value)) > 1_000_000) throw new Error('Invalid stored protocols');
  return value;
}

async function kvSet(key, value) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('KV not configured');
  const res = await fetch(`${url}/set/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(JSON.stringify(value)),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) throw new Error('KV set failed: ' + res.status);
  const result = await res.json();
  if (!result || result.error || result.result !== 'OK') throw new Error('KV write was not acknowledged');
}

// ── Main handler ──────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(200).end();

  // Auth check
  const payload = await authorizeSession(req, res);
  if (!payload) return;

  const kvKey = `my_protocols:${payload.email}`;

  // ── GET ───────────────────────────────────────────────────────────────────
  if (req.method === 'GET') {
    try {
      const protocols = await kvGet(kvKey) ?? [];
      return res.status(200).json({ protocols });
    } catch {
      console.error('my-protocols GET failed');
      return res.status(503).json({ error: 'Failed to load protocols', code: 'protocol_storage_unavailable' });
    }
  }

  // ── POST ──────────────────────────────────────────────────────────────────
  if (req.method === 'POST') {
    const { protocols } = req.body || {};
    if (!Array.isArray(protocols)) return res.status(400).json({ error: 'protocols must be an array' });
    // Basic safety: limit size
    if (protocols.length > 500) return res.status(400).json({ error: 'Too many protocols (max 500)' });
    if (Buffer.byteLength(JSON.stringify(protocols)) > 1_000_000) return res.status(413).json({ error: 'Protocol payload is too large (max 1 MB)' });
    if (!protocols.every(protocol => protocol && typeof protocol === 'object' && !Array.isArray(protocol) &&
        typeof protocol.id === 'string' && protocol.id.trim() && protocol.id.length <= 120 &&
        Array.isArray(protocol.steps) && protocol.steps.length <= 1000)) {
      return res.status(400).json({ error: 'Invalid protocol entries' });
    }
    try {
      await kvSet(kvKey, protocols);
      return res.status(200).json({ ok: true, count: protocols.length });
    } catch {
      console.error('my-protocols POST failed');
      return res.status(503).json({ error: 'Failed to save protocols', code: 'protocol_storage_unavailable' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
