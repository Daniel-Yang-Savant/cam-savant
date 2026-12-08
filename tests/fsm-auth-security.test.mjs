import assert from 'node:assert/strict'
import { createHash, createHmac, webcrypto } from 'node:crypto'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const now = 1_800_000_000_000
const secret = 'synthetic-fsm-security-secret-only'
const member = 'member@example.invalid'
const admin = 'hermiterudite@gmail.com'
const credential = 'syntheticHeader.syntheticPayload.syntheticSignature'
const maxAge = 7 * 24 * 60 * 60 * 1000
const helperSource = fs.readFileSync(new URL('../lib/fsm/session-auth.js', import.meta.url), 'utf8').replace(/^import .+;\r?$/gm, '').replace(/^export /gm, '')
const referenceSource = fs.readFileSync(new URL('../lib/fsm/reference-library.js', import.meta.url), 'utf8').replace(/^import .+;\r?$/gm, '').replace(/^export /gm, '')
const protectedRoutes = ['protected-data', 'protocols', 'my-protocols', 'reference-protocols', 'pending-users']
const protocol = { id: 'synthetic-reference', name: 'Synthetic reference', steps: [{ freq_a: 40, freq_b: 116, duration: 4 }] }

function token(payload = { email: member, exp: now + 60_000 }, signingSecret = secret) {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) payload = { v: 2, iat: now, ...payload }
  const encoded = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)).toString('base64url')
  return encoded + '.' + createHmac('sha256', signingSecret).update('fsm-cookie-session:v2:' + encoded).digest('base64url')
}

function harness(route, { env: overrides = {}, approved = [], google = {}, membershipUnavailable = false, sharedStore, clock = { now } } = {}) {
  const env = { NODE_ENV: 'production', SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'synthetic-client', AUTHORIZED_EMAILS: `${member},${admin}`, KV_REST_API_URL: 'https://synthetic-kv.invalid', KV_REST_API_TOKEN: 'synthetic-kv-token', ...overrides }
  const store = sharedStore || new Map([['approved_emails', approved], ['pending_list', []], ['reference_protocols_v3', [protocol]]])
  const calls = []
  const faults = new Map()
  let beforeEval
  const rawValue = key => store.has(key) ? JSON.stringify(store.get(key)) : null
  const context = vm.createContext({
    applyPagesRateLimit: async () => true, Buffer, TextEncoder, URL, AbortSignal, createHash, crypto: webcrypto, console: { error() {} },
    Date: class extends Date { static now() { return clock.now } }, process: { env },
    MB_REFERENCE: [protocol], COURSE_REFERENCE: [], FREQUENCY_GROUPS: [], STUDIO_GUIDE: { zh: { title: '說明' }, en: { title: 'Guide' } },
    fetch: async (url, options = {}) => {
      calls.push({ url, method: options.method || 'GET', body: options.body, signal: options.signal })
      const parsed = new URL(url)
      if (parsed.hostname === 'oauth2.googleapis.com') return { ok: true, json: async () => ({ aud: env.GOOGLE_CLIENT_ID, iss: 'https://accounts.google.com', exp: String(now / 1000 + 3600), email: member, email_verified: 'true', name: 'Synthetic member', ...google }) }
      assert.equal(parsed.hostname, 'synthetic-kv.invalid', 'never contact a real service')
      const key = decodeURIComponent(parsed.pathname.split('/').at(-1))
      if ((key === 'approved_emails' || key.startsWith('fsm_membership_state:')) && membershipUnavailable) throw new Error('Synthetic membership outage')
      const fault = faults.get(key)
      if (fault instanceof Error) throw fault
      if (fault) return fault
      if (parsed.pathname === '/' && options.method === 'POST') {
        const command = JSON.parse(options.body)
        if (command[0] === 'SET') {
          assert.match(command[1], /^fsm_session_revoked:v1:[A-Za-z0-9_-]{43}$/)
          assert.equal(command[2], '1')
          assert.equal(command[3], 'PXAT')
          assert.ok(Number(command[4]) > clock.now)
          store.set(command[1], 1)
          return { ok: true, json: async () => ({ result: 'OK' }) }
        }
        assert.equal(command[0], 'EVAL')
        assert.match(command[1], /redis.call\('MSET', unpack\(updates\)\)/)
        const count = Number(command[2])
        assert.equal(command.length, 3 + count * 3)
        const keys = command.slice(3, 3 + count)
        const expected = command.slice(3 + count, 3 + count * 2)
        const updates = command.slice(3 + count * 2)
        if (beforeEval) beforeEval()
        const matches = keys.every((key, index) => expected[index] === (rawValue(key) === null ? '0' : `1${rawValue(key)}`))
        if (!matches) return { ok: true, json: async () => ({ result: 0 }) }
        const values = updates.map(value => JSON.parse(value))
        keys.forEach((key, index) => store.set(key, values[index]))
        return { ok: true, json: async () => ({ result: 1 }) }
      }
      if (options.method === 'POST') {
        store.set(key, JSON.parse(JSON.parse(options.body)))
        return { ok: true, json: async () => ({ result: 'OK' }) }
      }
      return { ok: true, json: async () => ({ result: store.has(key) ? JSON.stringify(store.get(key)) : null }) }
    },
  })
  vm.runInContext(helperSource, context)
  vm.runInContext(referenceSource, context)
  const source = fs.readFileSync(new URL(`../pages/api/${route}.js`, import.meta.url), 'utf8')
    .replace(/^import .+;\r?$/gm, '').replace('export default async function handler', 'async function handler').replace('export default function handler', 'function handler')
  vm.runInContext(source, context)
  return {
    env, store, calls, context, faults, clock,
    beforeEval(callback) { beforeEval = callback },
    async request({ method = route === 'protected-data' || route === 'auth' || route === 'fsm-auth-callback' ? 'POST' : 'GET', bearer = token(), body = route === 'auth' ? { credential } : {}, cookies = {}, headers: overrides = {} } = {}) {
      const response = { status: 200, headers: {}, body: undefined }
      let account
      try { account = JSON.parse(Buffer.from(bearer.split('.')[0], 'base64url').toString()).email } catch {}
      const headers = { host: 'synthetic-studio.invalid', origin: 'https://synthetic-studio.invalid', 'x-fsm-csrf': '1', ...(account ? { 'x-fsm-account': account } : {}), ...overrides }
      const sessionCookies = bearer === null ? cookies : { '__Host-fsm_session': bearer, ...cookies }
      const res = {
        setHeader(key, value) { response.headers[key.toLowerCase()] = value },
        status(value) { response.status = value; return this },
        json(value) { response.body = JSON.parse(JSON.stringify(value)); return this },
        send(value) { response.body = value; return this },
        redirect(status, location) { response.status = status; response.headers.location = location; return this },
        end() { return this },
      }
      await context.handler({ method, headers, body, cookies: sessionCookies }, res)
      return response
    },
  }
}

test('every protected FSM API fails closed without a configured secret, including the former public fallback', async () => {
  for (const route of [...protectedRoutes, 'auth']) {
    for (const value of [undefined, '', '   ', 'CHANGE_ME_IN_PRODUCTION']) {
      const h = harness(route, { env: { SESSION_SECRET: value } })
      const response = await h.request({ bearer: token({ email: admin, exp: now + 60_000 }, 'CHANGE_ME_IN_PRODUCTION') })
      assert.equal(response.status, 503, route)
      assert.equal(response.body.code, 'session_configuration_unavailable')
      assert.equal(h.calls.length, 0)
      assert.match(response.headers['cache-control'], /no-store/)
    }
  }
})

test('all protected routes strictly reject malformed, expired, overlong, or invalid-claim sessions before storage', async () => {
  const invalid = [null, 'garbage', token() + '.extra', token({}, secret), token({ email: member, exp: '1800000060000' }), token({ email: member, exp: null }), token({ email: member, exp: now }), token({ email: member, exp: now + maxAge + 1 }), token({ email: member, exp: now + 60_000, iat: now + 1 }), token({ email: member, exp: now + 60_000, iat: now - maxAge }), token({ email: 'not-an-email', exp: now + 60_000 }), token({ email: member.toUpperCase(), exp: now + 60_000 }), token({ email: member, exp: now + 60_000 }, 'wrong-synthetic-secret'), 'a'.repeat(4097) + '.b']
  for (const route of protectedRoutes) for (const bearer of invalid) {
    const h = harness(route)
    const response = await h.request({ bearer })
    assert.equal(response.status, 401, route)
    assert.equal(h.calls.length, 0)
  }
})

test('fresh seven-day cookie sessions retain normal authorized read behavior', async () => {
  for (const route of protectedRoutes) {
    const h = harness(route)
    const email = route === 'pending-users' ? admin : member
    const legacy = await h.request({ bearer: token({ email, exp: now + maxAge }), body: { resource: 'guide' } })
    assert.equal(legacy.status, 200, route)
    const freshToken = await h.context.createSessionToken(email)
    const fresh = await h.request({ bearer: freshToken, body: { resource: 'guide' } })
    assert.equal(fresh.status, 200, route)
    const payload = JSON.parse(Buffer.from(freshToken.split('.')[0], 'base64url').toString())
    assert.equal(payload.exp - payload.iat, maxAge)
  }
})

test('revoking approved membership immediately blocks existing sessions on every route and prevents writes', async () => {
  for (const route of protectedRoutes) {
    const h = harness(route, { env: { AUTHORIZED_EMAILS: '' }, approved: [admin] })
    const bearer = token({ email: admin, exp: now + 60_000 })
    assert.equal((await h.request({ bearer, body: { resource: 'guide' } })).status, 200, route)
    h.store.set('approved_emails', [])
    const revoked = await h.request({ bearer, body: { resource: 'guide' } })
    assert.equal(revoked.status, 403, route)
    const write = await h.request({ bearer, method: 'POST', body: { protocols: [protocol], action: 'approve', email: member } })
    assert.equal(write.status, 403, route)
    assert.equal(h.calls.some(call => call.method === 'POST'), false)
  }
})

test('revocation overrides environment grants on every protected API and remains effective after reapproval for old cookies', async () => {
  const other = 'unrelated@example.invalid'
  const approvals = harness('pending-users', { approved: [member, other] })
  const adminToken = token({ email: admin, exp: now + maxAge })
  const oldMemberToken = token({ email: member, exp: now + maxAge })
  const update = action => approvals.request({ method: 'POST', bearer: adminToken, body: { action, email: member } })
  const listing = await approvals.request({ bearer: adminToken })
  assert.ok(listing.body.approved.includes(admin), 'environment-only members are visible to the administrator')
  assert.ok(listing.body.approved.includes(member))

  assert.equal((await update('revoke')).body.action, 'revoked')
  assert.deepEqual(approvals.store.get('approved_emails'), [other])
  const stateKey = `fsm_membership_state:v1:${member}`
  assert.deepEqual(approvals.store.get(stateKey), { v: 1, revoked: true, revokedAt: now })
  const revokedListing = await approvals.request({ bearer: adminToken })
  assert.equal(revokedListing.body.approved.includes(member), false)
  assert.deepEqual(revokedListing.body.environment_memberships.find(entry => entry.email === member), { email: member, revoked: true })

  for (const route of [...protectedRoutes, 'fsm-session']) {
    const h = harness(route, { sharedStore: approvals.store, clock: approvals.clock })
    const response = await h.request({ bearer: oldMemberToken, body: { resource: 'guide' } })
    assert.equal(response.status, 403, route)
    assert.equal(h.calls.some(call => call.method === 'POST'), false, 'revoked identities cannot write application data')
  }
  const deniedLogin = harness('auth', { sharedStore: approvals.store, clock: approvals.clock })
  assert.equal((await deniedLogin.request()).status, 403)
  assert.equal(deniedLogin.calls.some(call => call.url.includes('/set/') && call.url.includes('approved')), false)
  await new Promise(resolve => setImmediate(resolve))

  approvals.clock.now += 1000
  assert.equal((await update('approve')).body.action, 'approved')
  assert.deepEqual(approvals.store.get('approved_emails'), [other, member])
  assert.deepEqual(approvals.store.get(stateKey), { v: 1, revoked: false, revokedAt: now })
  for (const route of [...protectedRoutes, 'fsm-session']) {
    const h = harness(route, { sharedStore: approvals.store, clock: approvals.clock })
    const old = await h.request({ bearer: oldMemberToken, body: { resource: 'guide' } })
    assert.equal(old.status, 401, route)
    assert.equal(old.body.code, 'session_revoked')
  }
  const login = harness('auth', { sharedStore: approvals.store, clock: approvals.clock })
  const signedIn = await login.request()
  assert.equal(signedIn.status, 200)
  const newCookie = signedIn.headers['set-cookie'].split(';')[0].split('=')[1]
  const restore = harness('fsm-session', { sharedStore: approvals.store, clock: approvals.clock })
  assert.equal((await restore.request({ bearer: newCookie })).status, 200, 'a new sign-in is permitted after explicit reapproval')
})

test('environment members also fail closed on unavailable or corrupt revocation state', async () => {
  const stateKey = `fsm_membership_state:v1:${member}`
  for (const fault of [
    new Error('Synthetic outage'),
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({ error: 'Synthetic KV error', result: null }) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ result: 'not-json' }) },
    { ok: true, json: async () => ({ result: 'null' }) },
    { ok: true, json: async () => ({ result: JSON.stringify({ v: 1, revoked: false, revokedAt: '0' }) }) },
  ]) {
    const h = harness('fsm-session')
    h.faults.set(stateKey, fault)
    assert.equal((await h.request()).status, 503)
  }
  for (const env of [{ KV_REST_API_URL: undefined }, { KV_REST_API_TOKEN: undefined }]) {
    assert.equal((await harness('fsm-session', { env }).request()).status, 503)
  }
})

test('admin storage failures never masquerade as empty lists or overwrite unrelated membership', async () => {
  const adminToken = token({ email: admin, exp: now + maxAge })
  for (const key of ['approved_emails', 'pending_list', `fsm_membership_state:v1:${member}`]) {
    for (const fault of [
      new Error('Synthetic unavailable read'),
      { ok: false, json: async () => ({}) },
      { ok: true, json: async () => ({}) },
      { ok: true, json: async () => ({ error: 'Storage error', result: null }) },
      { ok: true, json: async () => ({ result: 'not-json' }) },
      { ok: true, json: async () => ({ result: '{}' }) },
    ]) {
      const h = harness('pending-users', { approved: [member, 'other@example.invalid'] })
      const before = JSON.stringify([...h.store])
      h.faults.set(key, fault)
      assert.equal((await h.request({ bearer: adminToken })).status, 503, key)
      for (const action of ['revoke', 'approve']) {
        assert.equal((await h.request({ method: 'POST', bearer: adminToken, body: { action, email: member } })).status, 503, `${key} ${action}`)
      }
      assert.equal(JSON.stringify([...h.store]), before)
      assert.equal(h.calls.some(call => call.method === 'POST'), false)
    }
  }
})

test('atomic membership changes require acknowledgement and retry conflicts without dropping another update', async () => {
  const adminToken = token({ email: admin, exp: now + maxAge })
  for (const fault of [
    new Error('Synthetic write unavailable'),
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({ error: 'Synthetic write error', result: 1 }) },
    { ok: true, json: async () => ({ result: 'OK' }) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ result: 0 }) },
  ]) {
    const h = harness('pending-users', { approved: [member] })
    const before = JSON.stringify([...h.store])
    h.faults.set('', fault)
    const response = await h.request({ method: 'POST', bearer: adminToken, body: { action: 'revoke', email: member } })
    assert.equal(response.status, 503)
    assert.equal(JSON.stringify([...h.store]), before)
  }
  const h = harness('pending-users', { approved: [member] })
  h.beforeEval(() => {
    h.store.set('approved_emails', [member, 'concurrent@example.invalid'])
    h.beforeEval(undefined)
  })
  assert.equal((await h.request({ method: 'POST', bearer: adminToken, body: { action: 'revoke', email: member } })).status, 200)
  assert.deepEqual(h.store.get('approved_emails'), ['concurrent@example.invalid'])
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 2, 'stale snapshot rejected, then retried')
})

test('rejecting a pending request does not reenable membership and the sole administrator cannot self-revoke', async () => {
  const h = harness('pending-users', { approved: [member] })
  const adminToken = token({ email: admin, exp: now + maxAge })
  const stateKey = `fsm_membership_state:v1:${member}`
  h.store.set(stateKey, { v: 1, revoked: true, revokedAt: now })
  h.store.set('pending_list', [{ email: member }, { email: 'other@example.invalid' }])
  assert.equal((await h.request({ method: 'POST', bearer: adminToken, body: { action: 'reject', email: member } })).status, 200)
  assert.deepEqual(h.store.get('pending_list'), [{ email: 'other@example.invalid' }])
  assert.deepEqual(h.store.get(stateKey), { v: 1, revoked: true, revokedAt: now })
  const before = JSON.stringify([...h.store])
  const response = await h.request({ method: 'POST', bearer: adminToken, body: { action: 'revoke', email: admin } })
  assert.equal(response.status, 400)
  assert.equal(response.body.code, 'administrator_self_revocation')
  assert.equal(JSON.stringify([...h.store]), before)
})

test('membership outages and missing membership configuration return 503 without exposing data', async () => {
  for (const route of protectedRoutes) for (const settings of [{ membershipUnavailable: true }, { env: { KV_REST_API_URL: undefined } }]) {
    const h = harness(route, { ...settings, env: { AUTHORIZED_EMAILS: '', ...settings.env } })
    const response = await h.request()
    assert.equal(response.status, 503, route)
    assert.equal(response.body.code, settings.membershipUnavailable ? 'membership_verification_unavailable' : 'session_verification_unavailable')
    assert.equal(Object.hasOwn(response.body, 'protocols'), false)
    assert.equal(Object.hasOwn(response.body, 'data'), false)
    assert.equal(h.calls.some(call => call.method === 'POST'), false)
  }
})

test('ordinary users cannot manage approvals or overwrite shared reference protocols', async () => {
  for (const route of ['pending-users', 'reference-protocols']) {
    const h = harness(route)
    const response = await h.request({ method: 'POST', body: { protocols: [protocol], action: 'approve', email: member } })
    assert.equal(response.status, 403)
    assert.deepEqual(h.calls.map(call => decodeURIComponent(new URL(call.url).pathname.split('/').at(-1))), [await h.context.sessionRevocationKey(token()), `fsm_membership_state:v1:${member}`])
  }
})

test('authorized personal saves and admin approval/reference saves still work with synthetic storage', async () => {
  for (const route of ['protocols', 'my-protocols']) {
    const h = harness(route)
    const response = await h.request({ method: 'POST', body: { protocols: [protocol] } })
    assert.equal(response.status, 200, route)
    assert.deepEqual(h.store.get(`${route === 'protocols' ? 'protocols' : 'my_protocols'}:${member}`), [protocol])
  }
  const approvals = harness('pending-users')
  assert.equal((await approvals.request({ bearer: token({ email: admin, exp: now + 60_000 }), method: 'POST', body: { action: 'approve', email: member } })).status, 200)
  assert.deepEqual(approvals.store.get('approved_emails'), [member])
  const references = harness('reference-protocols')
  assert.equal((await references.request({ bearer: token({ email: admin, exp: now + 60_000 }), method: 'POST', body: { protocols: [protocol] } })).status, 200)
  assert.deepEqual(references.store.get('reference_protocols_v3'), {
    version: 4,
    protocols: [{ ...protocol, source: 'Reference', category: '全身調節與恢復', _ref: true }],
    applied_additions: ['course-2026-10-25'],
  })
})

test('Google sign-in verifies issuer, audience, expiration and verified email before issuing sessions', async () => {
  const h = harness('auth')
  const response = await h.request()
  assert.equal(response.status, 200)
  assert.equal(response.body.authorized, true)
  assert.equal(Object.hasOwn(response.body, 'token'), false)
  const cookie = response.headers['set-cookie']
  assert.match(cookie, /^__Host-fsm_session=/)
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.includes(attribute))
  const session = await h.context.verifySessionToken(cookie.split(';')[0].split('=')[1])
  assert.equal(session.email, member)
  assert.equal(session.exp - session.iat, maxAge)
  for (const google of [{ iss: 'https://attacker.invalid' }, { aud: 'wrong-client' }, { exp: String(now / 1000) }, { exp: 'not-a-date' }, { email_verified: false }, { email: null }]) {
    const rejected = await harness('auth', { google }).request()
    assert.equal(rejected.status, 401)
    assert.equal(Object.hasOwn(rejected.body, 'token'), false)
  }
  assert.equal((await harness('auth', { env: { GOOGLE_CLIENT_ID: undefined } }).request()).status, 503)
})

test('valid unapproved Google users retain the approval queue flow without receiving a session', async () => {
  const h = harness('auth', { env: { AUTHORIZED_EMAILS: '' } })
  const response = await h.request()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(response.status, 403)
  assert.equal(response.body.error, 'pending_approval')
  assert.equal(Object.hasOwn(response.body, 'token'), false)
  assert.equal(h.store.get('pending_list')[0].email, member)
})

test('Google redirect callback rejects missing/mismatched CSRF and malicious or oversized credentials', async () => {
  const cases = [
    { body: { credential } },
    { body: { credential, g_csrf_token: 'body' }, cookies: { g_csrf_token: 'cookie' } },
    ...['</script><script>window.__auditMarker=1</script>', 'a.b', {}, 'a'.repeat(16_385) + '.b.c'].map(value => ({ body: { credential: value, g_csrf_token: 'synthetic-csrf' }, cookies: { g_csrf_token: 'synthetic-csrf' } })),
  ]
  for (const input of cases) {
    const h = harness('fsm-auth-callback')
    const response = await h.request(input)
    assert.equal(response.status, 400)
    assert.equal(typeof response.body, 'object')
    assert.equal(JSON.stringify(response.body).includes('__auditMarker'), false)
    assert.equal(h.calls.length, 0)
  }
})

test('a valid Google redirect stores the credential in one safe script and returns to Studio', async () => {
  const h = harness('fsm-auth-callback')
  const response = await h.request({ body: { credential, g_csrf_token: 'synthetic-csrf' }, cookies: { g_csrf_token: 'synthetic-csrf' } })
  assert.equal(response.status, 200)
  assert.equal(response.headers['content-type'], 'text/html; charset=utf-8')
  const scripts = [...response.body.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 1)
  const hash = createHash('sha256').update(scripts[0][1]).digest('base64')
  assert.ok(response.headers['content-security-policy'].includes(`script-src 'sha256-${hash}'`))
  assert.equal(response.headers['content-security-policy'].split(';').find(value => value.trim().startsWith('script-src')).includes('unsafe-inline'), false)
  assert.equal(response.headers['referrer-policy'], 'no-referrer')
  const stored = new Map()
  let redirect
  vm.runInNewContext(scripts[0][1], { sessionStorage: { setItem: (key, value) => stored.set(key, value) }, window: { location: { replace: value => { redirect = value } } } })
  assert.equal(stored.get('fsm_pending_credential'), credential)
  assert.equal(redirect, '/fsm/studio/')
  assert.equal((await h.request({ method: 'GET' })).headers.location, '/fsm/studio/')
})

test('all cookie-authenticated writes require a matching origin and non-simple CSRF header', async () => {
  for (const route of [...protectedRoutes, 'auth', 'fsm-logout']) {
    for (const headers of [{ origin: 'https://attacker.invalid' }, { origin: undefined }, { origin: 'null' }, { 'x-fsm-csrf': undefined }, { 'sec-fetch-site': 'cross-site' }, { host: 'attacker.invalid' }]) {
      const h = harness(route)
      const response = await h.request({ method: 'POST', headers, body: route === 'auth' ? { credential } : { protocols: [protocol] } })
      assert.equal(response.status, 403, `${route} ${JSON.stringify(headers)}`)
      assert.equal(h.calls.length, 0)
      assert.equal(response.headers['set-cookie'], undefined)
      assert.equal(response.headers['access-control-allow-origin'], undefined)
    }
  }
})

test('session restore returns only a verified profile; bearer-only and legacy sessions cannot authenticate', async () => {
  const h = harness('fsm-session')
  const response = await h.request()
  assert.equal(response.status, 200)
  assert.equal(response.body.authorized, true)
  assert.equal(response.body.email, member)
  assert.equal(Object.hasOwn(response.body, 'token'), false)
  assert.equal(response.headers['set-cookie'], undefined, 'a read must never race with a newer login by changing its cookie')
  assert.equal((await h.request({ bearer: null, headers: { authorization: 'Bearer ' + token() } })).status, 401)
  const legacyPayload = Buffer.from(JSON.stringify({ email: member, exp: now + 60_000 })).toString('base64url')
  const legacy = legacyPayload + '.' + createHmac('sha256', secret).update(legacyPayload).digest('base64url')
  assert.equal((await h.request({ bearer: legacy })).status, 401)
  assert.equal((await h.request({ headers: { origin: 'https://attacker.invalid' } })).status, 403)
  assert.equal((await h.request({ headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  const revoked = harness('fsm-session', { env: { AUTHORIZED_EMAILS: '' } })
  assert.equal((await revoked.request()).status, 403)
})

test('same-origin logout clears an absent cookie even when signing configuration is unavailable', async () => {
  const h = harness('fsm-logout', { env: { SESSION_SECRET: undefined } })
  const response = await h.request({ method: 'POST', bearer: null })
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { ok: true })
  assert.match(response.headers['set-cookie'], /^__Host-fsm_session=;/)
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=0']) assert.ok(response.headers['set-cookie'].includes(attribute))
  assert.equal(h.calls.length, 0)
  assert.equal((await h.request({ method: 'GET' })).status, 405)
  const retryable = await h.request({ method: 'POST', bearer: token() })
  assert.equal(retryable.status, 503)
  assert.equal(retryable.body.code, 'session_configuration_unavailable')
  assert.equal(retryable.headers['set-cookie'], undefined)
})

test('a cookie account change cannot read or overwrite the old tab profile data', async () => {
  for (const route of protectedRoutes) {
    const h = harness(route)
    for (const method of route === 'protected-data' ? ['POST'] : ['GET', 'POST']) {
      const response = await h.request({ method, headers: { 'x-fsm-account': 'old-tab@example.invalid' }, body: { protocols: [protocol] } })
      assert.equal(response.status, 409, route)
      assert.equal(response.body.code, 'session_account_changed')
      assert.equal(h.calls.length, 0)
    }
  }
})

test('pre-migration bearer tabs cannot use another account cookie or write without an explicit account binding', async () => {
  for (const route of protectedRoutes) {
    const h = harness(route)
    const cookieB = token({ email: admin, exp: now + 60_000 })
    for (const method of route === 'protected-data' ? ['POST'] : ['GET', 'POST']) {
      const legacy = await h.request({ method, bearer: cookieB, headers: { authorization: 'Bearer ' + token(), 'x-fsm-account': undefined }, body: { protocols: [protocol] } })
      assert.equal(legacy.status, 401, route)
      assert.equal(legacy.body.code, 'legacy_session_expired')
      assert.equal(h.calls.length, 0, 'neither membership nor application storage is accessed')
    }
    const missingBinding = await h.request({ method: 'POST', bearer: cookieB, headers: { 'x-fsm-account': undefined }, body: { protocols: [protocol] } })
    assert.equal(missingBinding.status, 409, route)
    assert.equal(h.calls.length, 0)
  }
  const restore = harness('fsm-session')
  assert.equal((await restore.request({ headers: { 'x-fsm-account': undefined } })).status, 200, 'cookie session restoration does not require a previously known profile')
})

test('shared request-protection denial prevents Google verification or protected storage access', async () => {
  for (const route of ['auth', ...protectedRoutes]) {
    const h = harness(route)
    h.context.applyPagesRateLimit = async (_req, res) => { res.status(503).json({ error: 'Synthetic protection outage', code: 'request_protection_unavailable' }); return false }
    const response = await h.request()
    assert.equal(response.status, 503, route)
    assert.equal(h.calls.length, 0)
    assert.equal(response.headers['set-cookie'], undefined)
  }
})

test('verified members have separate account-and-IP rate scopes while sign-in and callbacks retain their IP scopes', async () => {
  const scopes = []
  const capture = async (_req, _res, scope, limit, windowMs) => { scopes.push({ scope, limit, windowMs }); return true }
  const h = harness('protected-data')
  h.context.applyPagesRateLimit = capture
  for (const email of [member, admin]) {
    const response = await h.request({ bearer: token({ email, exp: now + 60_000 }), body: { resource: 'guide' } })
    assert.equal(response.status, 200)
  }
  assert.deepEqual(scopes, [member, admin].map(email => ({ scope: `fsm-member:${email}`, limit: 300, windowMs: 15 * 60 * 1000 })))
  const invalid = await h.request({ bearer: 'invalid' })
  assert.equal(invalid.status, 401)
  assert.equal(scopes.length, 2, 'unverified identities cannot choose a member rate scope')
  const signIn = harness('auth')
  signIn.context.applyPagesRateLimit = capture
  assert.equal((await signIn.request()).status, 200)
  const callback = harness('fsm-auth-callback')
  callback.context.applyPagesRateLimit = capture
  assert.equal((await callback.request({ body: { credential, g_csrf_token: 'synthetic-csrf' }, cookies: { g_csrf_token: 'synthetic-csrf' } })).status, 200)
  assert.deepEqual(scopes.slice(2).map(value => value.scope), ['fsm-sign-in', 'fsm-google-callback'])
})


test('logout revokes an opaque per-cookie marker until the original expiry, including legacy v2 cookies', async () => {
  const h = harness('fsm-logout')
  const legacy = token()
  const first = await h.context.createSessionToken(member)
  const second = await h.context.createSessionToken(member)
  assert.notEqual(first, second, 'same-millisecond sign-ins need independent revocation identities')
  for (const bearer of [legacy, first]) {
    const marker = await h.context.sessionRevocationKey(bearer)
    assert.match(marker, /^fsm_session_revoked:v1:[A-Za-z0-9_-]{43}$/)
    assert.ok(!marker.includes(member) && !marker.includes(bearer))
    const result = await h.request({ method: 'POST', bearer })
    assert.equal(result.status, 200)
    assert.match(result.headers['set-cookie'], /Max-Age=0/)
    const command = JSON.parse(h.calls.at(-1).body)
    const payload = JSON.parse(Buffer.from(bearer.split('.')[0], 'base64url'))
    assert.deepEqual(command, ['SET', marker, '1', 'PXAT', String(payload.exp)])
    assert.equal(h.store.get(marker), 1)
    assert.ok(h.calls.at(-1).signal instanceof AbortSignal)
    for (const route of [...protectedRoutes, 'fsm-session']) {
      const api = harness(route, { sharedStore: h.store })
      const replay = await api.request({ bearer, body: { resource: 'guide' } })
      assert.equal(replay.status, 401, route)
      assert.equal(replay.body.code, 'session_revoked')
      assert.equal(api.calls.length, 1, 'no membership or protected data is read after revocation')
      assert.equal(api.calls[0].method, 'GET')
    }
  }
  const other = harness('fsm-session', { sharedStore: h.store })
  assert.equal((await other.request({ bearer: second })).status, 200, 'another session remains valid')
  assert.equal(h.calls.every(call => call.method === 'POST'), true, 'sign-out does not depend on membership reads')
})

test('session revocation lookup fails closed on outage or malformed markers', async () => {
  for (const fault of [
    new Error('Synthetic storage outage'),
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ error: 'Unavailable', result: null }) },
    ...['0', 'null', 1, {}, false].map(result => ({ ok: true, json: async () => ({ result }) })),
  ]) {
    const h = harness('fsm-session')
    h.faults.set(await h.context.sessionRevocationKey(token()), fault)
    const response = await h.request()
    assert.equal(response.status, 503)
    assert.equal(response.body.code, 'session_verification_unavailable')
    assert.equal(h.calls.length, 1)
    assert.equal(Object.hasOwn(response.body, 'email'), false)
  }
})

test('logout requires acknowledgement and retains its cookie on outage so the same session can be retried', async () => {
  for (const fault of [
    new Error('Synthetic write outage'),
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ result: null }) },
    { ok: true, json: async () => ({ error: 'Read only', result: 'OK' }) },
  ]) {
    const h = harness('fsm-logout')
    h.faults.set('', fault)
    const failed = await h.request({ method: 'POST' })
    assert.equal(failed.status, 503)
    assert.equal(failed.body.code, 'session_revocation_unavailable')
    assert.equal(failed.headers['set-cookie'], undefined)
    h.faults.delete('')
    const retry = await h.request({ method: 'POST' })
    assert.equal(retry.status, 200)
    assert.match(retry.headers['set-cookie'], /Max-Age=0/)
    assert.equal(h.store.get(await h.context.sessionRevocationKey(token())), 1)
  }
  const h = harness('fsm-logout')
  assert.equal((await h.request({ method: 'POST', headers: { 'x-fsm-account': 'different@example.invalid' } })).status, 409)
  assert.equal(h.calls.length, 0)
})

test('legacy personal protocol reads distinguish missing/empty data from storage failure or corruption', async () => {
  const key = `my_protocols:${member}`
  for (const fault of [
    new Error('Synthetic read failure'),
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ error: 'Read failure', result: null }) },
    ...['not-json', '{}', 'null', 'false', JSON.stringify(Array(501).fill(protocol))].map(result => ({ ok: true, json: async () => ({ result }) })),
  ]) {
    const h = harness('my-protocols')
    h.faults.set(key, fault)
    const response = await h.request()
    assert.equal(response.status, 503)
    assert.equal(Object.hasOwn(response.body, 'protocols'), false)
    assert.equal(h.calls.some(call => call.method === 'POST'), false)
  }
  for (const saved of [undefined, [], [protocol], JSON.stringify([protocol])]) {
    const h = harness('my-protocols')
    if (saved !== undefined) h.store.set(key, saved)
    const response = await h.request()
    assert.equal(response.status, 200)
    assert.deepEqual(response.body.protocols, saved === undefined || Array.isArray(saved) && !saved.length ? [] : [protocol])
    assert.equal(h.calls.some(call => call.method === 'POST'), false)
  }
})

test('legacy personal protocol writes validate bounds and report unacknowledged saves as failures', async () => {
  for (const fault of [
    new Error('Synthetic write failure'),
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ result: null }) },
    { ok: true, json: async () => ({ error: 'No write permission', result: 'OK' }) },
  ]) {
    const h = harness('my-protocols')
    h.faults.set(`my_protocols:${member}`, fault)
    const response = await h.request({ method: 'POST', body: { protocols: [protocol] } })
    assert.equal(response.status, 503)
    assert.notEqual(response.body.ok, true)
  }
  for (const protocols of [[null], [{}], [[protocol]], [{ ...protocol, id: ' ' }], [{ ...protocol, steps: {} }], Array(501).fill(protocol)]) {
    const h = harness('my-protocols')
    assert.equal((await h.request({ method: 'POST', body: { protocols } })).status, 400)
    assert.equal(h.calls.some(call => call.method === 'POST'), false)
  }
  const h = harness('my-protocols')
  assert.equal((await h.request({ method: 'POST', body: { protocols: [{ ...protocol, notes: 'a'.repeat(1_000_000) }] } })).status, 413)
  assert.equal(h.calls.some(call => call.method === 'POST'), false)
  assert.equal((await h.request({ method: 'POST', body: { protocols: [] } })).status, 200)
})
