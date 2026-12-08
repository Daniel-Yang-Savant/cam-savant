import { clearSessionCookie, requireSameOriginWrite, sessionCookieName, verifySessionToken, revokeSessionToken, isSessionConfigured } from '../../lib/fsm/session-auth';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requireSameOriginWrite(req, res)) return;
  const token = req.cookies?.[sessionCookieName()];
  if (token && !isSessionConfigured()) {
    // A temporary signing outage must not turn logout into cookie-only deletion:
    // an otherwise valid copied session could work again when config returns.
    return res.status(503).json({ error: 'Server sign-out is temporarily unavailable. Please retry.', code: 'session_configuration_unavailable' });
  }
  const payload = await verifySessionToken(token);
  if (payload) {
    const expectedAccount = req.headers['x-fsm-account'];
    if (expectedAccount !== undefined && expectedAccount !== payload.email) {
      return res.status(409).json({ error: 'The signed-in account changed. Reload before signing out.', code: 'session_account_changed' });
    }
    try {
      // Do not depend on current membership: revoked members must still be
      // able to invalidate their previously issued sessions.
      await revokeSessionToken(token, payload);
    } catch {
      // Retain this HttpOnly cookie so a retry can revoke the same session.
      // The client has already locked its decrypted records and session state.
      return res.status(503).json({ error: 'Server sign-out is temporarily unavailable. Please retry.', code: 'session_revocation_unavailable' });
    }
  }
  // Missing, invalid and expired cookies cannot authenticate. Clearing an
  // absent cookie still works while signing configuration is down.
  clearSessionCookie(res);
  return res.status(200).json({ ok: true });
}
