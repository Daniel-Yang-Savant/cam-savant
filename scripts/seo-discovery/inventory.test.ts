import assert from 'node:assert/strict'
import test from 'node:test'
import { csvCell, normalizeLinks, parseSitemap, publicPath } from './inventory'

const origin = 'https://camsavant.com'
const xml = (loc: string) => `<urlset><url><loc>${loc}</loc></url></urlset>`

test('sitemap inventory preserves lastmod and excludes image locations', () => {
  const entries = parseSitemap(`<urlset xmlns:image="urn:image"><url><loc>${origin}/tags/復健</loc><lastmod>2026-12-01</lastmod><xhtml:link rel="alternate"/><image:image><image:loc>https://elsewhere.test/a.jpg</image:loc></image:image></url></urlset>`, origin)
  assert.deepEqual(entries, [{ path: '/tags/%E5%BE%A9%E5%81%A5', url: `${origin}/tags/復健`, lastModified: '2026-12-01' }])
})

test('sitemap fails closed before reading protected, ambiguous, or foreign HTML', () => {
  for (const route of ['/admin', '/api/search', '/perioperative-rehab', '/en/perioperative-rehab', '/fsm/studio', '/workspace/art', '/posts/a?token=secret', '/posts/%2Fadmin', '/posts/%252e%252e', '/%61dmin', '/posts/../admin']) {
    assert.equal(publicPath(origin + route, origin), undefined, route)
    assert.throws(() => parseSitemap(xml(origin + route), origin), { name: 'Error' }, route)
  }
  for (const url of ['https://members.camsavant.com/posts/a', 'https://camsavant.com.attacker.test/posts/a', 'https://user:secret@camsavant.com/posts/a', 'http://camsavant.com/posts/a']) {
    assert.throws(() => parseSitemap(xml(url), origin))
  }
  assert.throws(() => parseSitemap('<sitemapindex><sitemap><loc>https://elsewhere.test/map.xml</loc></sitemap></sitemapindex>', origin))
  assert.throws(() => parseSitemap('<urlset></urlset>', origin))
  assert.throws(() => parseSitemap(xml(`${origin}/posts/a`).replace('</urlset>', `<url><loc>${origin}/posts/%61</loc></url></urlset>`), origin))
})

test('graph links normalize Chinese and fragments, respect base and omit query values', () => {
  assert.deepEqual(normalizeLinks(['/tags/復健#one', '/tags/%E5%BE%A9%E5%81%A5#two', '/posts/a?email=private', '/posts/a', '/admin', 'mailto:private@example.test'], '/posts/b', origin), ['/posts/a', '/tags/%E5%BE%A9%E5%81%A5'])
  assert.deepEqual(normalizeLinks(['a'], '/posts/b', origin, '/posts/'), ['/posts/a'])
  assert.deepEqual(normalizeLinks(['/posts/a', `${origin}/posts/b`], '/', origin, 'https://elsewhere.test/'), ['/posts/b'])
})

test('truncated, mismatched and contaminated XML cannot become a baseline', () => {
  for (const value of [`<urlset><url><loc>${origin}/posts/a`,
    `<urlset><url><loc>${origin}/posts/a</url></urlset>`,
    xml(`${origin}/posts/a`) + 'junk', `junk${xml(`${origin}/posts/a`)}`]) {
    assert.throws(() => parseSitemap(value, origin))
  }
})

test('CSV export escapes quotes, newlines and spreadsheet formulas', () => {
  assert.equal(csvCell('a"b\nc'), '"a""b\nc"')
  assert.equal(csvCell(' =HYPERLINK("x")'), '"\' =HYPERLINK(""x"")"')
  assert.equal(csvCell(null), '""')
})
