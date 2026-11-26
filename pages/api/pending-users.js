import { authorizeSession, membershipStateKey, readMembershipRecord, parseMembershipState } from '../../lib/fsm/session-auth';

// /api/pending-users.js
// Admin-only endpoint for managing the user approval queue.
// GET  → returns current pending_list from Upstash
// POST → approve or reject a pending user
//   { action: 'approve', email: '...' } → adds to approved_emails, removes from pending_list
//   { action: 'reject',  email: '...' } → removes from pending_list only

const ADMIN_EMAIL = 'hermiterudite@gmail.com';

function membershipEmail(value) {
  return typeof value === 'string' && value.length <= 254 && value === value.toLowerCase().trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function membershipListRecord(key) {
  const record = await readMembershipRecord(key);
  const value = record.raw === null ? [] : record.value;
  if (!Array.isArray(value) || !value.every(item => key === 'approved_emails' ? membershipEmail(item) : item && typeof item === 'object' && membershipEmail(item.email))) {
    throw new Error('Invalid membership list');
  }
  return { ...record, value };
}

// Compare raw snapshots before writing anything. A concurrent approval/revocation
// retries instead of replacing another administrator's list with an old copy.
const membershipUpdateScript = `
for i, key in ipairs(KEYS) do
  local current = redis.call('GET', key)
  local expected = ARGV[i]
  if (expected == '0' and current ~= false) or
     (expected ~= '0' and current ~= string.sub(expected, 2)) then
    return 0
  end
end
local updates = {}
for i, key in ipairs(KEYS) do
  table.insert(updates, key)
  table.insert(updates, ARGV[#KEYS + i])
end
redis.call('MSET', unpack(updates))
return 1
`;

async function updateMembership(action, email) {
  const stateKey = membershipStateKey(email);
  for (let attempt = 0; attempt < 4; attempt++) {
    const keys = action === 'reject' ? ['pending_list'] : ['approved_emails', 'pending_list', stateKey];
    const records = await Promise.all(keys.map(key => key === stateKey ? readMembershipRecord(key) : membershipListRecord(key)));
    let values;
    if (action === 'reject') {
      values = [records[0].value.filter(item => item.email !== email)];
    } else {
      const state = parseMembershipState(records[2]);
      const approved = records[0].value.filter(value => value !== email);
      if (action === 'approve') approved.push(email);
      values = [approved, records[1].value.filter(item => item.email !== email), {
        v: 1,
        revoked: action === 'revoke',
        revokedAt: action === 'revoke' ? Math.max(Date.now(), state.revokedAt) : state.revokedAt,
      }];
    }
    const command = ['EVAL', membershipUpdateScript, String(keys.length), ...keys,
      ...records.map(record => record.raw === null ? '0' : `1${record.raw}`),
      ...values.map(value => JSON.stringify(value))];
    const response = await fetch(process.env.KV_REST_API_URL, {
      method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new Error('Membership update failed');
    const result = await response.json();
    if (!result || result.error || ![0, 1].includes(result.result)) throw new Error('Membership update not acknowledged');
    if (result.result === 1) return;
  }
  throw new Error('Membership changed concurrently; retry');
}

async function currentMemberLists() {
  const [pending, approved] = await Promise.all([
    membershipListRecord('pending_list'), membershipListRecord('approved_emails'),
  ]);
  const environmentEmails = (process.env.AUTHORIZED_EMAILS || '').split(',').map(value => value.toLowerCase().trim()).filter(membershipEmail);
  const candidates = [...new Set([...approved.value, ...environmentEmails])];
  const states = await Promise.all(candidates.map(async email => {
    const state = parseMembershipState(await readMembershipRecord(membershipStateKey(email)));
    return { email, revoked: state.revoked };
  }));
  return {
    pending: pending.value,
    approved: states.filter(state => !state.revoked).map(state => state.email),
    environment_memberships: states.filter(state => environmentEmails.includes(state.email)),
  };
}
// ── Main handler ──────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(200).end();

  // Auth check — must be admin
  const payload = await authorizeSession(req, res);
  if (!payload) return;
  if (payload.email !== ADMIN_EMAIL) return res.status(403).json({ error: 'Admin only' });

  // ── GET: return pending list + approved list ──────────────────────────
  if (req.method === 'GET') {
    try {
      return res.status(200).json(await currentMemberLists());
    } catch {
      return res.status(503).json({ error: 'Membership storage is temporarily unavailable. Please retry.', code: 'membership_storage_unavailable' });
    }
  }

  // ── POST: approve / reject / revoke ──────────────────────────────────
  if (req.method === 'POST') {
    const { action, email } = req.body || {};
    if (!action || !email) return res.status(400).json({ error: 'Missing action or email' });
    if (!['approve', 'reject', 'revoke'].includes(action)) return res.status(400).json({ error: 'action must be approve, reject, or revoke' });
    if (!membershipEmail(email)) return res.status(400).json({ error: 'Invalid email' });
    if (action === 'revoke' && email === ADMIN_EMAIL) {
      return res.status(400).json({ error: 'The sole administrator cannot revoke their own access.', code: 'administrator_self_revocation' });
    }

    try {
      await updateMembership(action, email);
      return res.status(200).json({ ok: true, action: { approve: 'approved', reject: 'rejected', revoke: 'revoked' }[action], email });
    } catch {
      return res.status(503).json({ error: 'Membership update could not be confirmed. Please reload and retry.', code: 'membership_storage_unavailable' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
