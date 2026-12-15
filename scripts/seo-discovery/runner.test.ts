import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { BASE_URL } from '../../lib/locales'
import { collect } from './runner'

const article = '/posts/rehab'
const doctor = '/doctors/yu-kai-yang'
const url = (route: string) => `${BASE_URL}${route === '/' ? '' : route}`

function fixture(t: { after: (cleanup: () => void) => void }) {
  const root = mkdtempSync(path.join(tmpdir(), 'cam-savant-discovery-'))
  const dist = path.join(root, '.next')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file: string, value: string) => {
    const target = path.join(dist, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, value)
  }
  const json = (file: string, value: unknown) => write(file, JSON.stringify(value))
  const sitemap = (urls: string[]) => write('server/app/sitemap.xml.body',
    `<urlset>${urls.map((value) => `<url><loc>${value}</loc><lastmod>2026-12-01</lastmod></url>`).join('')}</urlset>`)
  const htmlFile = (route: string) => `server/app/${route === '/' ? 'index' : decodeURIComponent(route.slice(1))}.html`
  const html = (route: string, links: string[] = [], canonical = url(route)) => write(htmlFile(route),
    `<html><head><title>Title ${route}</title><meta name="description" content="Description ${route}">
      <link rel="canonical" href="${canonical}"><meta name="robots" content="index, follow"></head>
      <body><nav><a href="/">Home</a></nav><main><h1>${route}</h1>
      ${links.map((href) => `<a href="${href}">Link</a>`).join('')}</main></body></html>`)
  const poison = (route: string) => {
    const outside = path.join(root, 'outside-build.html')
    writeFileSync(outside, 'This fixture must never be read as a public build page.')
    const target = path.join(dist, htmlFile(route))
    mkdirSync(path.dirname(target), { recursive: true })
    rmSync(target, { force: true })
    symlinkSync(outside, target)
  }
  const owners: Record<string, string> = {
    '/(zh)/page': '/', '/(zh)/posts/page': '/posts',
    '/(zh)/posts/[slug]/page': '/posts/[slug]',
    '/(zh)/doctors/[slug]/page': '/doctors/[slug]',
  }
  const routes: Record<string, { srcRoute: string | null }> = {
    '/': { srcRoute: null }, [article]: { srcRoute: '/posts/[slug]' },
    [doctor]: { srcRoute: '/doctors/[slug]' },
  }
  const manifests = () => {
    json('app-path-routes-manifest.json', owners)
    json('prerender-manifest.json', { routes })
  }
  manifests()
  write('BUILD_ID', 'discovery-fixture-build')
  write('server/app/robots.txt.body', `User-agent: *\nAllow: /\nSitemap: ${BASE_URL}/sitemap.xml\n`)
  const expectedUrls = ['/', doctor, article].map(url)
  sitemap(expectedUrls)
  html('/', [doctor])
  html(doctor, [article])
  html(article, [doctor, '/posts/other?email=fixture@example.test', '/admin', 'https://members.camsavant.com/login'])
  return { root, dist, write, sitemap, html, htmlFile, poison, owners, routes, manifests, expectedUrls }
}

test('collect joins public sitemap, rendered links, metadata and robots without persisting excluded URLs', (t) => {
  const f = fixture(t)
  const report = collect({ dist: f.dist, expectedUrls: f.expectedUrls })
  assert.deepEqual(report.summary, { pages: 3, sitemapUrls: 3, errors: 0, warnings: 0 })
  assert.equal(report.buildId, 'discovery-fixture-build')
  assert.match(report.robotsSha256, /^[a-f0-9]{64}$/u)
  assert.ok(!Number.isNaN(Date.parse(report.builtAt)))
  assert.deepEqual(report.skippedDynamicPaths, [])
  assert.equal(report.robots.length, 9)
  assert.ok(report.robots.every((row) => row.allowed))
  assert.ok(report.entries.every((entry) => entry.lastModified === '2026-12-01'))
  assert.deepEqual(report.graph.pages.find((page) => page.path === doctor), {
    path: doctor, incomingCount: 2, contentIncomingCount: 2,
    sources: ['/', article], contentSources: ['/', article], depth: 1,
  })
  assert.equal(report.graph.pages.find((page) => page.path === article)?.depth, 2)
  assert.deepEqual(report.pages.find((page) => page.path === article)?.links, ['/', doctor])
  assert.doesNotMatch(JSON.stringify(report), /fixture@example\.test|members\.camsavant\.com\/login|\/posts\/other/u)
})

test('private and out-of-scope sitemap URLs stop collection before any HTML read', (t) => {
  const f = fixture(t)
  f.poison('/')
  for (const excluded of [`${BASE_URL}/admin/editor`, `${BASE_URL}/unreviewed-route`, 'https://members.camsavant.com/posts/rehab']) {
    f.sitemap([url('/'), excluded])
    assert.throws(() => collect({ dist: f.dist, expectedUrls: [url('/')] }), /sitemap 含非公開.*停止讀取 HTML/u)
  }
})

test('a formerly public article absent from the current catalog is reported without reading its HTML', (t) => {
  const f = fixture(t)
  const withdrawn = '/posts/withdrawn'
  f.routes[withdrawn] = { srcRoute: '/posts/[slug]' }
  f.manifests()
  f.sitemap([url('/'), url(withdrawn)])
  f.poison(withdrawn)
  const report = collect({ dist: f.dist, expectedUrls: [url('/')] })
  assert.deepEqual(report.pages.map((page) => page.path), ['/'])
  assert.equal(report.summary.errors, 1)
  assert.deepEqual(report.findings.map(({ code, path }) => ({ code, path })), [{ code: 'inventory.stale', path: withdrawn }])
})

test('a dynamic listing can be skipped only with a known owner and no prerender entry', (t) => {
  const f = fixture(t)
  const expectedUrls = [url('/'), url('/posts')]
  f.sitemap(expectedUrls)
  f.poison('/posts')
  const dynamic = collect({ dist: f.dist, expectedUrls })
  assert.deepEqual(dynamic.skippedDynamicPaths, ['/posts'])
  assert.equal(dynamic.summary.errors, 0)
  delete f.owners['/(zh)/posts/page']
  f.manifests()
  const noOwner = collect({ dist: f.dist, expectedUrls })
  assert.deepEqual(noOwner.skippedDynamicPaths, [])
  assert.ok(noOwner.findings.some((finding) => finding.code === 'inventory.html-missing' && finding.path === '/posts'))
  f.owners['/(zh)/posts/page'] = '/posts'
  f.routes['/posts'] = { srcRoute: null }
  f.manifests()
  rmSync(path.join(f.dist, f.htmlFile('/posts')))
  const missingStatic = collect({ dist: f.dist, expectedUrls })
  assert.deepEqual(missingStatic.skippedDynamicPaths, [])
  assert.ok(missingStatic.findings.some((finding) => finding.code === 'inventory.html-missing' && finding.path === '/posts'))
})

test('missing static HTML and missing sitemap inventory remain errors instead of silently reducing coverage', (t) => {
  const f = fixture(t)
  rmSync(path.join(f.dist, f.htmlFile(article)))
  const missingHtml = collect({ dist: f.dist, expectedUrls: f.expectedUrls })
  assert.equal(missingHtml.pages.length, 2)
  assert.deepEqual(missingHtml.findings.filter((finding) => finding.severity === 'error').map(({ code, path }) => ({ code, path })), [
    { code: 'inventory.html-missing', path: article },
  ])
  f.sitemap([url('/'), url(doctor)])
  const missingInventory = collect({ dist: f.dist, expectedUrls: f.expectedUrls })
  assert.deepEqual(missingInventory.findings.filter((finding) => finding.severity === 'error').map(({ code, path }) => ({ code, path })), [
    { code: 'inventory.missing', path: article },
  ])
})

test('robots blocking and a wrong canonical remain distinct actionable findings', (t) => {
  const f = fixture(t)
  f.write('server/app/robots.txt.body', `User-agent: *\nAllow: /\nUser-agent: Googlebot\nDisallow: ${article}\nSitemap: ${BASE_URL}/sitemap.xml\n`)
  f.html(article, [doctor], `${BASE_URL}/admin?token=fixture-sensitive-value`)
  const report = collect({ dist: f.dist, expectedUrls: f.expectedUrls })
  assert.equal(report.summary.errors, 2)
  assert.deepEqual(report.findings.filter((finding) => finding.severity === 'error').map(({ code, path }) => ({ code, path })), [
    { code: 'canonical.invalid', path: article }, { code: 'robots.blocked', path: article },
  ])
  assert.deepEqual(report.robots.filter((row) => !row.allowed).map(({ path, userAgent }) => ({ path, userAgent })), [
    { path: article, userAgent: 'Googlebot' },
  ])
  assert.deepEqual(report.pages.find((page) => page.path === article)?.canonicals, ['[outside-public-scope]'])
  assert.doesNotMatch(JSON.stringify(report), /fixture-sensitive-value/u)
})

test('invalid, duplicate and empty current catalogs fail before HTML access', (t) => {
  const f = fixture(t)
  f.poison('/')
  for (const expectedUrls of [[], [url('/'), url('/')], [url('/'), `${BASE_URL}/unknown`], [url('/'), 'https://elsewhere.test/posts/rehab']]) {
    assert.throws(() => collect({ dist: f.dist, expectedUrls }), /目前 sitemap 來源清單含重複、無效或未核准/u)
  }
})

test('encoded Chinese sitemap paths resolve decoded prerender entries and their dynamic owner', (t) => {
  const f = fixture(t)
  const tag = `/tags/${encodeURIComponent('復健')}`
  f.owners['/(zh)/tags/[tag]/page'] = '/tags/[tag]'
  f.routes['/tags/復健'] = { srcRoute: '/tags/[tag]' }
  f.manifests()
  f.html(tag, [article])
  f.html('/', [doctor, tag])
  const expectedUrls = [...f.expectedUrls, url(tag)]
  f.sitemap(expectedUrls)
  const report = collect({ dist: f.dist, expectedUrls })
  assert.equal(report.summary.errors, 0)
  assert.equal(report.pages.length, 4)
  assert.deepEqual(report.pages.find((page) => page.path === tag)?.canonicals, [url(tag)])
  assert.equal(report.graph.pages.find((page) => page.path === tag)?.depth, 1)
})
