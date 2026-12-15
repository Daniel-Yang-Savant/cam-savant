import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateRobots, parseRobots } from './robots'

const check = (text: string, path: string, agent = 'Googlebot') => evaluateRobots(parseRobots(text), agent, path)

test('BOM, comments, mixed line endings and case do not change rules; sitemap is global', () => {
  const robots = parseRobots('\uFEFFUSER-AGENT: Googlebot\r\nDisallow: /private # note\rAllow: /private/public\nSitemap: https://camsavant.com/sitemap.xml\n')
  assert.equal(evaluateRobots(robots, 'googlebot', '/private').allowed, false)
  assert.deepEqual(evaluateRobots(robots, 'GOOGLEBOT', '/private/public'), { allowed: true, matchedRule: 'Allow: /private/public' })
  assert.deepEqual(robots.sitemaps, ['https://camsavant.com/sitemap.xml'])
})

test('most specific crawler group wins; repeated groups merge without wildcard fallback', () => {
  const text = `User-agent: *
Disallow: /
User-agent: Googlebot
Disallow: /general
User-agent: Googlebot-News
Disallow: /news
User-agent: googlebot-news
Disallow: /repeat
User-agent: Bingbot
Disallow:
User-agent: EmptyBot`
  assert.equal(check(text, '/general', 'Googlebot-News').allowed, true)
  assert.equal(check(text, '/news', 'Googlebot-News').allowed, false)
  assert.equal(check(text, '/repeat', 'Googlebot-News').allowed, false)
  assert.equal(check(text, '/general', 'Googlebot').allowed, false)
  assert.equal(check(text, '/other', 'Googlebot').allowed, true)
  assert.equal(check(text, '/other', 'Bingbot').allowed, true)
  assert.equal(check(text, '/other', 'EmptyBot').allowed, true)
  assert.equal(check(text, '/other', 'Otherbot').allowed, false)
})

test('multiple agents share a group across comments, blank lines and ignored directives', () => {
  const text = `Disallow: /ignored
User-agent: Googlebot
Sitemap: https://camsavant.com/sitemap.xml
# comment
User-agent: Bingbot
Crawl-delay: 10
Disallow: /shared`
  assert.equal(check(text, '/shared').allowed, false)
  assert.equal(check(text, '/shared', 'Bingbot').allowed, false)
  assert.equal(check(text, '/ignored').allowed, true)
  assert.equal(check(text, '/shared', 'Otherbot').allowed, true)
})

test('specific user-agent suffixes do not prevent token recognition', () => {
  assert.equal(check('User-agent: Googlebot/1.2\nDisallow: /x', '/x').allowed, false)
  assert.equal(check('User-agent: Googlebot*\nDisallow: /x', '/x').allowed, false)
  assert.equal(check('User-agent: OAI-SearchBot\nDisallow: /x', '/x', 'OAI-SearchBot').allowed, false)
})

test('longest path wins, equivalent Allow wins independently of ordering', () => {
  for (const rules of ['Allow: /same\nDisallow: /same', 'Disallow: /same\nAllow: /same']) {
    assert.equal(check(`User-agent: *\n${rules}`, '/same/child').allowed, true)
  }
  const text = 'User-agent: *\nAllow: /\nDisallow: /admin\nAllow: /admin/public'
  assert.equal(check(text, '/admin-login').allowed, false)
  assert.equal(check(text, '/Admin').allowed, true)
  assert.equal(check(text, '/admin/public/file').allowed, true)
})

test('wildcards and terminal anchors follow Google examples including rule specificity', () => {
  const text = 'User-agent: *\nDisallow: /*.php$\nDisallow: /fish*end\nAllow: /fish/public'
  assert.equal(check(text, '/folder/index.php').allowed, false)
  assert.equal(check(text, '/folder/index.php?q=1').allowed, true)
  assert.equal(check(text, '/fish/a/b/end-more').allowed, false)
  assert.equal(check(text, '/fish/public/end').allowed, true)
  assert.equal(check('User-agent: *\nAllow: /page\nDisallow: /*.htm', '/page.htm').allowed, false)
  assert.equal(check('User-agent: *\nAllow: /page\nDisallow: /*.ph', '/page.php5').allowed, true)
  assert.equal(check('User-agent: *\nAllow: /$\nDisallow: /', '/').allowed, true)
  assert.equal(check('User-agent: *\nDisallow: /*\nAllow: /', '/anything').allowed, true)
})

test('regex punctuation is literal and multi-wildcard mismatches terminate', () => {
  assert.equal(check('User-agent: *\nDisallow: /a.b+[c](d)?q=1$', '/axbcccd?q=1').allowed, true)
  assert.equal(check('User-agent: *\nDisallow: /a.b+[c](d)?q=1$', '/a.b+[c](d)?q=1').allowed, false)
  assert.equal(check(`User-agent: *\nDisallow: /${'*a'.repeat(30)}b$`, `/${'a'.repeat(500)}c`).allowed, true)
})

test('UTF-8 and percent escapes compare identically, without decoding reserved slash', () => {
  for (const pattern of ['/tags/復健', '/tags/%E5%BE%A9%E5%81%A5', '/tags/%e5%be%a9%e5%81%a5']) {
    assert.equal(check(`User-agent: *\nDisallow: ${pattern}`, '/tags/復健').allowed, false)
    assert.equal(check(`User-agent: *\nDisallow: ${pattern}`, '/tags/%E5%BE%A9%E5%81%A5').allowed, false)
  }
  assert.equal(check('User-agent: *\nDisallow: /private', '/%70rivate').allowed, false)
  assert.equal(check('User-agent: *\nDisallow: /%70rivate', '/private').allowed, false)
  assert.equal(check('User-agent: *\nDisallow: /a%2Fb', '/a/b').allowed, true)
  assert.equal(check('User-agent: *\nDisallow: /a%2Fb', '/a%2fb').allowed, false)
  assert.equal(check('User-agent: *\nDisallow: /a%2A$', '/a*').allowed, false)
  assert.equal(check('User-agent: *\nDisallow: /a%2A$', '/abc').allowed, true)
  assert.equal(check('User-agent: *\nDisallow: /price%24$', '/price$').allowed, false)
  assert.equal(check('User-agent: *\nDisallow: /price$value$', '/price$value').allowed, false)
})

test('empty or invalid rules do not block; fragments are not sent; robots itself is allowed', () => {
  assert.equal(check('', '/').allowed, true)
  assert.equal(check('User-agent: *\nDisallow:\nAllow:\nDisallow: relative\nDisallow: /bad path', '/anything').allowed, true)
  assert.equal(check('User-agent: *\nDisallow: /exact$', '/exact#anchor').allowed, false)
  assert.equal(check('User-agent: *\nDisallow: /', '/robots.txt').allowed, true)
  assert.throws(() => check('', 'https://camsavant.com/'), /absolute URL path/u)
  assert.throws(() => check('', '/', ''), /product token/u)
  assert.throws(() => parseRobots('a'.repeat(500 * 1024 + 1)), /500 KiB/u)
})
