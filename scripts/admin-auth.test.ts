import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { installRateLimitFixture } from './rate-limit-fixture'
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_MAX_AGE_SECONDS,
  createAdminSession,
  verifyAdminSession,
} from '../lib/admin-auth'

const SECRET = 'synthetic-admin-security-private-secret'
const FIXED_NOW = 1_800_000_000_000
const ORIGIN = 'https://admin-security.example.test'

describe('administrator sessions', { concurrency: false }, () => {
  let login: typeof import('../app/api/admin-login/route').POST
  let proxy: typeof import('../proxy').proxy
  const originalSecret = process.env.ADMIN_SECRET
  const originalNodeEnv = process.env.NODE_ENV
  let requestCounter = 0
  let restoreRateLimit = () => {}

  before(async () => {
    process.env.ADMIN_SECRET = SECRET
    Object.assign(process.env, { NODE_ENV: 'production' })
    restoreRateLimit = installRateLimitFixture()
    ;({ POST: login } = await import('../app/api/admin-login/route'))
    ;({ proxy } = await import('../proxy'))
  })

  after(() => {
    restoreRateLimit()
    if (originalSecret === undefined) delete process.env.ADMIN_SECRET
    else process.env.ADMIN_SECRET = originalSecret
    if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV')
    else Object.assign(process.env, { NODE_ENV: originalNodeEnv })
  })

  function loginRequest(body: unknown) {
    return new NextRequest(`${ORIGIN}/api/admin-login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': `synthetic-login-${++requestCounter}`,
      },
      body: JSON.stringify(body),
    })
  }

  function authenticatedRequest(url: string, cookie: string) {
    return new NextRequest(`${ORIGIN}${url}`, {
      headers: { cookie: `${ADMIN_COOKIE_NAME}=${cookie}` },
    })
  }

  test('successful login issues a scoped session rather than the reusable password', async () => {
    const response = await login(loginRequest({ password: SECRET }))
    assert.equal(response.status, 200)
    const cookie = response.cookies.get(ADMIN_COOKIE_NAME)
    assert.ok(cookie)
    assert.notEqual(cookie.value, SECRET)
    assert.equal(cookie.value.includes(SECRET), false)
    assert.equal(cookie.maxAge, ADMIN_SESSION_MAX_AGE_SECONDS)
    assert.equal(cookie.httpOnly, true)
    assert.equal(cookie.secure, true)
    assert.equal(cookie.sameSite, 'strict')
    assert.match(response.headers.get('cache-control') ?? '', /no-store/)
    assert.equal(await verifyAdminSession(cookie.value, SECRET), true)
    for (const url of ['/admin/editor', '/api/admin/session']) {
      const allowed = await proxy(authenticatedRequest(url, cookie.value))
      assert.equal(allowed.headers.get('x-middleware-next'), '1')
    }
  })

  test('server enforces the six-hour boundary even when a client keeps the cookie', async () => {
    const issuedAt = Date.now()
    const cookie = await createAdminSession(SECRET, issuedAt)
    assert.equal(await verifyAdminSession(cookie, SECRET, issuedAt + ADMIN_SESSION_MAX_AGE_SECONDS * 1000 - 1000), true)
    assert.equal(await verifyAdminSession(cookie, SECRET, issuedAt + ADMIN_SESSION_MAX_AGE_SECONDS * 1000), false)
    const originalNow = Date.now
    Date.now = () => issuedAt + ADMIN_SESSION_MAX_AGE_SECONDS * 1000
    try {
      assert.equal((await proxy(authenticatedRequest('/admin/editor', cookie))).status, 404)
      assert.equal((await proxy(authenticatedRequest('/api/admin/session', cookie))).status, 401)
    } finally {
      Date.now = originalNow
    }
  })

  test('forged, malformed, overlong, differently signed and raw-password cookies fail closed', async () => {
    const valid = await createAdminSession(SECRET, FIXED_NOW)
    const parts = valid.split('.')
    parts[3] = (parts[3][0] === 'A' ? 'B' : 'A') + parts[3].slice(1)
    for (const cookie of [undefined, '', SECRET, 'v1.1.a.b', valid + '.extra', parts.join('.'), 'x'.repeat(1000)]) {
      assert.equal(await verifyAdminSession(cookie, SECRET, FIXED_NOW), false)
    }
    assert.equal(await verifyAdminSession(valid, undefined, FIXED_NOW), false)
    assert.equal(await verifyAdminSession(valid, 'rotated-private-secret', FIXED_NOW), false)
    const tooFarInFuture = await createAdminSession(SECRET, FIXED_NOW + 1000)
    assert.equal(await verifyAdminSession(tooFarInFuture, SECRET, FIXED_NOW), false)
    assert.equal((await proxy(authenticatedRequest('/api/admin/session', SECRET))).status, 401)
    assert.notEqual(await createAdminSession(SECRET, FIXED_NOW), valid, 'Sessions need independently random nonces')
  })

  test('invalid bodies and bad passwords do not issue sessions; missing configuration fails closed', async () => {
    for (const body of [null, [], { password: 'incorrect' }]) {
      const response = await login(loginRequest(body))
      assert.ok(response.status === 400 || response.status === 401)
      assert.equal(response.cookies.get(ADMIN_COOKIE_NAME), undefined)
    }
    delete process.env.ADMIN_SECRET
    try {
      const response = await login(loginRequest({ password: SECRET }))
      assert.equal(response.status, 503)
      assert.equal(response.cookies.get(ADMIN_COOKIE_NAME), undefined)
      const previouslyIssued = await createAdminSession(SECRET)
      assert.equal((await proxy(authenticatedRequest('/api/admin/session', previouslyIssued))).status, 401)
    } finally {
      process.env.ADMIN_SECRET = SECRET
    }
  })
})

describe('admin API authorization and article file boundaries', { concurrency: false }, () => {
  let getArticle: typeof import('../app/api/admin/articles/[slug]/route').GET
  let putArticle: typeof import('../app/api/admin/articles/[slug]/route').PUT
  let getArticles: typeof import('../app/api/admin/articles/route').GET
  let getSession: typeof import('../app/api/admin/session/route').GET
  let generateQr: typeof import('../app/api/admin/periop-qr/route').POST
  let adminSession: string
  let fixtureDirectory: string
  let postsDirectory: string
  let restoreRateLimit = () => {}
  const originalSecret = process.env.ADMIN_SECRET

  before(async () => {
    process.env.ADMIN_SECRET = SECRET
    adminSession = await createAdminSession(SECRET)
    restoreRateLimit = installRateLimitFixture()
    fixtureDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-savant-admin-security-'))
    postsDirectory = path.join(fixtureDirectory, 'content', 'posts')
    fs.mkdirSync(postsDirectory, { recursive: true })
    fs.mkdirSync(path.join(fixtureDirectory, 'content', 'posts-backup'))
    fs.writeFileSync(path.join(fixtureDirectory, 'AGENTS.md'), 'private fixture')
    fs.writeFileSync(path.join(fixtureDirectory, 'content', 'posts-backup', 'private.md'), 'sibling fixture')
    fs.writeFileSync(path.join(postsDirectory, 'existing.mdx'), '# Existing article')
    const originalDirectory = process.cwd()
    try {
      process.chdir(fixtureDirectory)
      ;({ GET: getArticle, PUT: putArticle } = await import('../app/api/admin/articles/[slug]/route'))
      ;({ GET: getArticles } = await import('../app/api/admin/articles/route'))
      ;({ GET: getSession } = await import('../app/api/admin/session/route'))
      ;({ POST: generateQr } = await import('../app/api/admin/periop-qr/route'))
    } finally {
      process.chdir(originalDirectory)
    }
  })

  after(() => {
    restoreRateLimit()
    if (originalSecret === undefined) delete process.env.ADMIN_SECRET
    else process.env.ADMIN_SECRET = originalSecret
    fs.rmSync(fixtureDirectory, { recursive: true, force: true })
  })

  function params(slug: string) {
    return { params: Promise.resolve({ slug }) }
  }

  function getRequest(slug = 'fixture') {
    return new NextRequest(`${ORIGIN}/api/admin/articles/${slug}`, {
      headers: { cookie: `${ADMIN_COOKIE_NAME}=${adminSession}` },
    })
  }

  function putRequest(body: unknown) {
    return new NextRequest(`${ORIGIN}/api/admin/articles/fixture`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', cookie: `${ADMIN_COOKIE_NAME}=${adminSession}` }, body: JSON.stringify(body),
    })
  }

  test('admin APIs reject absent, unsigned, forged and expired sessions without the proxy', async () => {
    const expired = await createAdminSession(SECRET, Date.now() - (ADMIN_SESSION_MAX_AGE_SECONDS + 1) * 1000)
    const forged = await createAdminSession('different-synthetic-private-key')
    const original = fs.readFileSync(path.join(postsDirectory, 'existing.mdx'), 'utf8')
    for (const cookie of [undefined, SECRET, forged, expired]) {
      const headers: Record<string, string> = cookie ? { cookie: `${ADMIN_COOKIE_NAME}=${cookie}` } : {}
      for (const [route, method, invoke] of [
        ['/api/admin/session', 'GET', getSession],
        ['/api/admin/articles', 'GET', getArticles],
        ['/api/admin/articles/existing', 'GET', (request: NextRequest) => getArticle(request, params('existing'))],
        ['/api/admin/articles/existing', 'PUT', (request: NextRequest) => putArticle(request, params('existing'))],
        ['/api/admin/periop-qr', 'POST', generateQr],
      ] as const) {
        const response = await invoke(new NextRequest(`${ORIGIN}${route}`, {
          method, headers,
          ...(method === 'PUT' ? { body: JSON.stringify({ content: '# Unauthorized replacement' }) } : {}),
        }))
        assert.equal(response.status, 401, `${method} ${route}`)
        assert.deepEqual(await response.json(), { error: 'Unauthorized' })
        assert.match(response.headers.get('cache-control') ?? '', /private.*no-store/)
      }
      assert.equal(fs.readFileSync(path.join(postsDirectory, 'existing.mdx'), 'utf8'), original)
    }
  })

  test('direct session checks accept a signed admin and reject missing or rotated configuration', async () => {
    assert.deepEqual(await (await getSession(getRequest())).json(), { authenticated: true })
    try {
      delete process.env.ADMIN_SECRET
      assert.equal((await getSession(getRequest())).status, 401)
      process.env.ADMIN_SECRET = 'rotated-synthetic-private-key'
      assert.equal((await getSession(getRequest())).status, 401)
    } finally {
      process.env.ADMIN_SECRET = SECRET
    }
  })

  test('valid article reads, updates and .md creation still work', async () => {
    const listing = await getArticles(getRequest())
    assert.equal(listing.status, 200)
    assert.deepEqual((await listing.json()).map((article: { slug: string }) => article.slug), ['existing'])
    assert.match(listing.headers.get('cache-control') ?? '', /private.*no-store/)
    const read = await getArticle(getRequest('existing'), params('existing'))
    assert.equal(read.status, 200)
    assert.equal((await read.json()).content, '# Existing article')
    const update = await putArticle(putRequest({ content: '# Updated article' }), params('existing'))
    assert.equal(update.status, 200)
    assert.equal(fs.readFileSync(path.join(postsDirectory, 'existing.mdx'), 'utf8'), '# Updated article')
    const create = await putArticle(putRequest({ content: '# New article', ext: '.md' }), params('new-article'))
    assert.equal(create.status, 200)
    assert.equal(fs.readFileSync(path.join(postsDirectory, 'new-article.md'), 'utf8'), '# New article')
  })

  test('traversal and encoded traversal are rejected for both reads and writes', async () => {
    for (const slug of ['../../AGENTS', '../posts-backup/private', '..%2F..%2FAGENTS', 'x/../../AGENTS', '..\\..\\AGENTS', 'test\0']) {
      const read = await getArticle(getRequest(), params(slug))
      assert.equal(read.status, 400)
      assert.equal((await putArticle(putRequest({ content: 'malicious replacement' }), params(slug))).status, 400)
    }
    assert.equal(fs.readFileSync(path.join(fixtureDirectory, 'AGENTS.md'), 'utf8'), 'private fixture')
    assert.equal(fs.readFileSync(path.join(fixtureDirectory, 'content', 'posts-backup', 'private.md'), 'utf8'), 'sibling fixture')
  })

  test('only article extensions are accepted and symlinks cannot expose or overwrite other files', async () => {
    fs.symlinkSync(path.join(fixtureDirectory, 'AGENTS.md'), path.join(postsDirectory, 'linked.md'))
    fs.symlinkSync(path.join(fixtureDirectory, 'missing.md'), path.join(postsDirectory, 'broken.md'))
    for (const ext of ['.ts', '.js', '.md/../../escape', null, 123]) {
      assert.equal((await putArticle(putRequest({ content: 'malicious', ext }), params('new'))).status, 400)
    }
    for (const slug of ['linked', 'broken']) {
      assert.equal((await getArticle(getRequest(slug), params(slug))).status, 403)
      assert.equal((await putArticle(putRequest({ content: 'malicious' }), params(slug))).status, 403)
    }
    assert.equal(fs.readFileSync(path.join(fixtureDirectory, 'AGENTS.md'), 'utf8'), 'private fixture')
    assert.equal(fs.existsSync(path.join(fixtureDirectory, 'missing.md')), false)
    assert.equal((await putArticle(putRequest(null), params('new'))).status, 400)
  })

  test('unsafe or malformed metadata is rejected before replacing or creating article files', async () => {
    const marker = '__camAdminFrontmatterSecurityMarker'
    const existingPath = path.join(postsDirectory, 'existing.mdx')
    const original = fs.readFileSync(existingPath, 'utf8')
    assert.equal(Reflect.has(globalThis, marker), false)
    try {
      for (const content of [
        `---js\n({ title: "Unsafe", marker: (globalThis.${marker} = true) })\n---\nBody`,
        `\uFEFF--- JavaScript \r\n({ marker: (globalThis.${marker} = true) })\r\n---\r\nBody`,
        `\uFEFF\uFEFF---js\n({ marker: (globalThis.${marker} = true) })\n---\nBody`,
        '\uFEFF\uFEFF---constructor\n{"title":"Unsafe engine"}\n---\nBody',
        '---\ntitle: [unfinished\n---\nBody',
        '---json\n[]\n---\nBody',
      ]) {
        assert.equal((await putArticle(putRequest({ content }), params('existing'))).status, 400)
        assert.equal((await putArticle(putRequest({ content }), params('unsafe-new'))).status, 400)
        assert.equal(fs.readFileSync(existingPath, 'utf8'), original)
        assert.equal(fs.existsSync(path.join(postsDirectory, 'unsafe-new.mdx')), false)
        assert.equal(Reflect.has(globalThis, marker), false)
      }
      const valid = '---json\n{"title":"Valid JSON metadata"}\n---\nSafe body'
      assert.equal((await putArticle(putRequest({ content: valid }), params('safe-json'))).status, 200)
      assert.equal(fs.readFileSync(path.join(postsDirectory, 'safe-json.mdx'), 'utf8'), valid)
    } finally {
      Reflect.deleteProperty(globalThis, marker)
    }
  })
})
