// Server-only FSM authentication. Never import this module from the Studio client.
import { applyPagesRateLimit } from '../security/request-protection';
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_NAME = '__Host-fsm_session';

export function sessionCookieName() {
  return process.env.NODE_ENV === 'production' ? SESSION_COOKIE_NAME : 'fsm_session';
}

export function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `${sessionCookieName()}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_MS / 1000}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${sessionCookieName()}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
}

function requestOrigin(req) {
  const host = req.headers.host;
  if (typeof host !== 'string' || !/^[A-Za-z0-9.:[\]-]+$/.test(host)) return null;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
  try { return new URL(`${process.env.NODE_ENV === 'production' && !local ? 'https' : 'http'}://${host}`).origin; }
  catch { return null; }
}

export function requireSameOriginWrite(req, res) {
  const expected = requestOrigin(req);
  if (!expected || req.headers.origin !== expected || req.headers['x-fsm-csrf'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site') {
    res.status(403).json({ error: 'Please submit this request from the FSM Studio page.', code: 'invalid_request_origin' });
    return false;
  }
  return true;
}

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  return typeof secret === 'string' && secret.trim() && secret !== 'CHANGE_ME_IN_PRODUCTION'
    ? secret : null;
}

export function isSessionConfigured() {
  return sessionSecret() !== null;
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 &&
    email === email.toLowerCase().trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isGoogleCredential(credential) {
  return typeof credential === 'string' && credential.length <= 16_384 &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential);
}

export async function createSessionToken(email) {
  const secret = sessionSecret();
  if (!secret || !validEmail(email)) throw new Error('Session configuration unavailable');
  const issuedAt = Date.now();
  // Independently issued sessions must not share a logout revocation marker,
  // even when the same account signs in twice in the same millisecond.
  const sid = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify({ v: 2, email, sid, iat: issuedAt, exp: issuedAt + SESSION_MAX_AGE_MS })).toString('base64url');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode('fsm-cookie-session:v2:' + payloadB64));
  return `${payloadB64}.${Buffer.from(sig).toString('base64url')}`;
}

export async function verifySessionToken(token) {
  try {
    const secret = sessionSecret();
    if (!secret || typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.');
    if (parts.length !== 2 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
    const [payloadB64, sigB64] = parts;
    const payloadBytes = Buffer.from(payloadB64, 'base64url');
    const signature = Buffer.from(sigB64, 'base64url');
    if (payloadBytes.toString('base64url') !== payloadB64 || signature.length !== 32 || signature.toString('base64url') !== sigB64) return null;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('HMAC', key, signature, enc.encode('fsm-cookie-session:v2:' + payloadB64))) return null;
    const payload = JSON.parse(payloadBytes.toString('utf8'));
    const now = Date.now();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 2 || !validEmail(payload.email)) return null;
    // Existing v2 cookies remain valid until their original expiration.
    if (payload.sid !== undefined && (typeof payload.sid !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(payload.sid))) return null;
    if (!Number.isSafeInteger(payload.exp) || payload.exp <= now || payload.exp > now + SESSION_MAX_AGE_MS) return null;
    // A separate signing purpose invalidates the former JavaScript-readable
    // bearer sessions. Every cookie session has a bounded issuance time.
    if (!Number.isSafeInteger(payload.iat) || payload.iat > now || payload.iat < now - SESSION_MAX_AGE_MS || payload.exp <= payload.iat || payload.exp - payload.iat > SESSION_MAX_AGE_MS) return null;
    return payload;
  } catch { return null; }
}

// Opaque, purpose-separated markers contain neither a usable cookie nor PII.
export async function sessionRevocationKey(token) {
  const secret = sessionSecret();
  if (!secret) throw new Error('Session configuration unavailable');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, enc.encode('fsm-session-revocation:v1:' + token));
  return `fsm_session_revoked:v1:${Buffer.from(digest).toString('base64url')}`;
}

async function sessionStorageRequest(path, options = {}) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Session storage unavailable');
  const response = await fetch(`${url.replace(/\/$/, '')}${path}`, {
    ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) throw new Error('Session storage request failed');
  const data = await response.json();
  if (!data || data.error || !Object.prototype.hasOwnProperty.call(data, 'result')) throw new Error('Invalid session storage response');
  return data.result;
}

export async function isSessionRevoked(token) {
  const key = await sessionRevocationKey(token);
  const value = await sessionStorageRequest(`/get/${encodeURIComponent(key)}`);
  if (value !== null && value !== '1') throw new Error('Invalid session revocation state');
  return value === '1';
}

export async function revokeSessionToken(token, payload) {
  const key = await sessionRevocationKey(token);
  // Repeated logout cannot extend this marker beyond the signed cookie expiry.
  const result = await sessionStorageRequest('', {
    method: 'POST', body: JSON.stringify(['SET', key, '1', 'PXAT', String(payload.exp)]),
  });
  if (result !== 'OK') throw new Error('Session revocation was not acknowledged');
}

export function membershipStateKey(email) {
  if (!validEmail(email)) throw new Error('Invalid membership identity');
  return `fsm_membership_state:v1:${email}`;
}

/** Keep raw bytes for atomic administrative updates; missing and failed reads differ. */
export async function readMembershipRecord(key) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Membership storage unavailable');
  const response = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error',
  });
  if (!response.ok) throw new Error('Membership lookup failed');
  const data = await response.json();
  if (!data || data.error || !Object.prototype.hasOwnProperty.call(data, 'result') ||
      (data.result !== null && typeof data.result !== 'string')) throw new Error('Invalid membership response');
  let value = data.result === null ? null : JSON.parse(data.result);
  // Existing lists may have been JSON-encoded twice by the legacy REST writer.
  if (typeof value === 'string') value = JSON.parse(value);
  return { raw: data.result, value };
}

export function parseMembershipState(record) {
  if (record.raw === null) return { v: 1, revoked: false, revokedAt: 0 };
  const state = record.value;
  if (!state || typeof state !== 'object' || Array.isArray(state) || state.v !== 1 ||
      typeof state.revoked !== 'boolean' || !Number.isSafeInteger(state.revokedAt) ||
      state.revokedAt < 0 || (state.revoked && state.revokedAt === 0)) throw new Error('Invalid membership state');
  return state;
}

export async function getCurrentMembership(email) {
  if (!validEmail(email)) return { authorized: false };
  try {
    // Revocation overrides every grant source, including the environment list.
    // Reapproval keeps revokedAt so a copied pre-revocation cookie cannot revive.
    const state = parseMembershipState(await readMembershipRecord(membershipStateKey(email)));
    if (state.revoked) return { authorized: false, revokedAt: state.revokedAt };
    const envList = (process.env.AUTHORIZED_EMAILS || '').split(',').map(value => value.toLowerCase().trim()).filter(Boolean);
    if (envList.includes(email)) return { authorized: true, revokedAt: state.revokedAt };
    const record = await readMembershipRecord('approved_emails');
    const approved = record.raw === null ? [] : record.value;
    if (!Array.isArray(approved) || !approved.every(validEmail)) throw new Error('Invalid membership list');
    return { authorized: approved.includes(email), revokedAt: state.revokedAt };
  } catch { return { authorized: false, unavailable: true }; }
}

export async function authorizeSession(req, res) {
  if (!isSessionConfigured()) {
    res.status(503).json({ error: 'Membership sign-in is temporarily unavailable. Contact the administrator.', code: 'session_configuration_unavailable' });
    return null;
  }
  // A pre-migration tab can send its old bearer while the browser attaches a
  // newer tab's cookie. Never reinterpret that legacy request as cookie login.
  if (req.headers.authorization !== undefined) {
    res.status(401).json({ error: 'This sign-in method expired. Please reload FSM Studio.', code: 'legacy_session_expired' });
    return null;
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !requireSameOriginWrite(req, res)) return null;
  const origin = req.headers.origin;
  if (req.headers['sec-fetch-site'] === 'cross-site' || (origin && origin !== requestOrigin(req))) {
    res.status(403).json({ error: 'Cross-origin session requests are not allowed' });
    return null;
  }
  const payload = await verifySessionToken(req.cookies?.[sessionCookieName()]);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return null;
  }
  // Cookie sessions are shared by tabs. Bind requests to the profile the page
  // actually displayed, so a simultaneous account switch cannot save A's data
  // into B's account before the cross-tab notification arrives.
  const expectedAccount = req.headers['x-fsm-account'];
  if ((!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && typeof expectedAccount !== 'string') ||
      (expectedAccount !== undefined && expectedAccount !== payload.email)) {
    res.status(409).json({ error: 'The signed-in account changed. Please reload your session.', code: 'session_account_changed' });
    return null;
  }
  if (!await applyPagesRateLimit(req, res, `fsm-member:${payload.email}`, 300, 15 * 60 * 1000)) return null;
  try {
    if (await isSessionRevoked(req.cookies[sessionCookieName()])) {
      res.status(401).json({ error: 'This session was signed out. Please sign in again.', code: 'session_revoked' });
      return null;
    }
  } catch {
    res.status(503).json({ error: 'Session verification is temporarily unavailable. Please retry later.', code: 'session_verification_unavailable' });
    return null;
  }
  const membership = await getCurrentMembership(payload.email);
  if (membership.unavailable) {
    res.status(503).json({ error: 'Membership verification is temporarily unavailable. Please retry later.', code: 'membership_verification_unavailable' });
    return null;
  }
  if (!membership.authorized) {
    res.status(403).json({ error: 'Email no longer authorized' });
    return null;
  }
  if (membership.revokedAt && payload.iat <= membership.revokedAt) {
    res.status(401).json({ error: 'This session was revoked. Please sign in again.', code: 'session_revoked' });
    return null;
  }
  return payload;
}
