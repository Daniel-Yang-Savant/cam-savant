import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { parseDocument, DomUtils } from 'htmlparser2'
import { safeJsonLd } from '../lib/safe-json'
import { parseArticleFrontmatter } from '../lib/safe-frontmatter'
import matter from 'gray-matter'

const originalDirectory = process.cwd()
const fixtureDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-content-security-'))
let posts: typeof import('../lib/posts')
let englishPosts: typeof import('../lib/english-posts')

before(async () => {
  for (const locale of ['posts', 'posts-en']) {
    const directory = path.join(fixtureDirectory, 'content', locale)
    fs.mkdirSync(directory, { recursive: true })
    for (const draft of [true, false]) {
      fs.writeFileSync(path.join(directory, `${draft ? 'private-draft' : 'published'}.mdx`), `---
title: Security fixture
date: '2026-10-24'
category: ${locale === 'posts-en' ? 'perioperative-rehab' : 'sports-medicine'}
excerpt: This is a synthetic article used only for security tests.
author: 楊育愷醫師
translationOf: published
draft: ${draft}
---
Synthetic article body.
`)
    }
  }
  process.chdir(fixtureDirectory)
  posts = await import('../lib/posts')
  englishPosts = await import('../lib/english-posts')
})

after(() => {
  process.chdir(originalDirectory)
  fs.rmSync(fixtureDirectory, { recursive: true, force: true })
})

test('JSON-LD remains a single inert script and preserves the original data', () => {
  const data = { title: '</script><script>void 0</script>', body: '中文 < & > \u2028\u2029', list: [1, true, null] }
  const html = `<script type="application/ld+json">${safeJsonLd(data)}</script>`
  const document = parseDocument(html)
  const scripts = DomUtils.getElementsByTagName('script', document.children)
  assert.equal(scripts.length, 1)
  assert.deepEqual(JSON.parse(DomUtils.textContent(scripts[0])), data)
  assert.doesNotMatch(safeJsonLd(data), /[<>&\u2028\u2029]/)
})

test('published Chinese and English articles remain accessible', () => {
  assert.equal(posts.getPostBySlug('published')?.frontmatter.title, 'Security fixture')
  assert.equal(englishPosts.getEnglishPostBySlug('published')?.frontmatter.title, 'Security fixture')
})

test('drafts cannot be read by direct slug or returned by published listings', () => {
  assert.equal(posts.getPostBySlug('private-draft'), null)
  assert.equal(englishPosts.getEnglishPostBySlug('private-draft'), null)
  assert.deepEqual(posts.getAllPosts().map(post => post.slug), ['published'])
  assert.deepEqual(englishPosts.getAllEnglishPosts().map(post => post.slug), ['published'])
})

test('public article lookups reject directory separators and encoded traversal', () => {
  for (const slug of ['../published', '..\\published', 'a/published', '%2e%2e%2fpublished', '.', '', 'published.mdx']) {
    assert.equal(posts.getPostBySlug(slug), null)
    assert.equal(englishPosts.getEnglishPostBySlug(slug), null)
  }
})

test('the retired OAuth callback is inert and only links to the current sign-in entry', () => {
  const source = fs.readFileSync(path.join(originalDirectory, 'public/fsm/studio/auth-callback.html'), 'utf8')
  const document = parseDocument(source)
  for (const tag of ['script', 'iframe', 'form']) {
    assert.equal(DomUtils.getElementsByTagName(tag, document.children).length, 0)
  }
  const links = DomUtils.getElementsByTagName('a', document.children)
  assert.deepEqual(links.map(link => link.attribs.href), ['/fsm/studio'])
  assert.doesNotMatch(source, /postMessage|sessionStorage|localStorage|location\.(?:hash|replace)|http-equiv/i)
})

test('article metadata accepts ordinary YAML, JSON, BOM and CRLF without changing the body', () => {
  const expected = { title: 'Synthetic article', tags: ['ACL', '復健'], draft: false }
  for (const source of [
    '---\ntitle: Synthetic article\ntags: [ACL, 復健]\ndraft: false\n---\nBody **text**.',
    '\uFEFF--- YML \r\ntitle: Synthetic article\r\ntags: [ACL, 復健]\r\ndraft: false\r\n---\r\nBody **text**.',
    '\uFEFF\uFEFF---yaml\ntitle: Synthetic article\ntags: [ACL, 復健]\ndraft: false\n---\nBody **text**.',
    `---json\n${JSON.stringify(expected)}\n---\nBody **text**.`,
  ]) {
    assert.deepEqual(parseArticleFrontmatter(source), { data: expected, content: 'Body **text**.' })
  }
  assert.deepEqual(parseArticleFrontmatter('# Plain article'), { data: {}, content: '# Plain article' })
  assert.deepEqual(parseArticleFrontmatter('---'), { data: {}, content: '' })
  assert.deepEqual(parseArticleFrontmatter('---json\nnull\n---\nBody'), { data: {}, content: 'Body' })
})

test('executable frontmatter aliases are rejected before any JavaScript can run', () => {
  const marker = '__camFrontmatterSecurityMarker'
  assert.equal(Reflect.has(globalThis, marker), false)
  try {
    for (const prefix of [
      '---js', '---javascript', '--- JavaScript ', '\uFEFF---JS', '---coffee', '---constructor', '---__proto__',
      '\uFEFF\uFEFF---js', '\uFEFF\uFEFF---javascript', '\uFEFF\uFEFF---constructor', '\uFEFF\uFEFF\uFEFF---unknown',
    ]) {
      const source = `${prefix}\r\n({ title: "Unsafe", marker: (globalThis.${marker} = true) })\r\n---\r\nBody`
      assert.throws(() => parseArticleFrontmatter(source), /must use YAML or JSON/)
      assert.equal(Reflect.has(globalThis, marker), false)
    }
    assert.throws(() => parseArticleFrontmatter('---\nvalue: !!js/function "function () { return 1; }"\n---\nBody'))
    assert.throws(() => parseArticleFrontmatter('---yaml\n2026-11-26\n---\nBody'), /must be a YAML or JSON object/)
    for (const metadata of ['[]', 'true', '"text"']) {
      assert.throws(() => parseArticleFrontmatter(`---json\n${metadata}\n---\nBody`), /must be a YAML or JSON object/)
    }
  } finally {
    Reflect.deleteProperty(globalThis, marker)
  }
})

test('safe parsing never reuses gray-matter cached or previously returned metadata', () => {
  const source = '---yaml\ntitle: Original cache fixture\n---\nBody'
  // Populate the dependency cache with inert input, then simulate a mutation
  // by another caller. The article parser must independently parse the source.
  const cached = matter(source)
  cached.data.title = 'Untrusted cached value'
  const first = parseArticleFrontmatter(source)
  assert.equal(first.data.title, 'Original cache fixture')
  first.data.title = 'Changed by consumer'
  assert.equal(parseArticleFrontmatter(source).data.title, 'Original cache fixture')
})

test('Chinese and English loaders reject executable metadata before schema validation', () => {
  const marker = '__camArticleLoaderSecurityMarker'
  const source = `---js\n({ title: "Unsafe", marker: (globalThis.${marker} = true) })\n---\nBody`
  assert.equal(Reflect.has(globalThis, marker), false)
  try {
    for (const [directory, getBySlug, getAll] of [
      ['posts', posts.getPostBySlug, posts.getAllPosts],
      ['posts-en', englishPosts.getEnglishPostBySlug, englishPosts.getAllEnglishPosts],
    ] as const) {
      const file = path.join(fixtureDirectory, 'content', directory, 'unsafe-metadata.mdx')
      fs.writeFileSync(file, source)
      try {
        assert.throws(() => getBySlug('unsafe-metadata'), /must use YAML or JSON/)
        assert.throws(() => getAll(), /must use YAML or JSON/)
        assert.equal(Reflect.has(globalThis, marker), false)
      } finally {
        fs.unlinkSync(file)
      }
    }
  } finally {
    Reflect.deleteProperty(globalThis, marker)
  }
})

test('all existing Chinese and English articles retain their parsed metadata and bodies', () => {
  let checked = 0
  for (const locale of ['posts', 'posts-en']) {
    const directory = path.join(originalDirectory, 'content', locale)
    for (const filename of fs.readdirSync(directory).filter(filename => /\.mdx?$/.test(filename))) {
      const source = fs.readFileSync(path.join(directory, filename), 'utf8')
      const parsed = parseArticleFrontmatter(source)
      // The safe parser runs first, so the compatibility comparison below
      // never feeds an executable language to the dependency's default parser.
      const previous = matter(source, { language: 'yaml' })
      assert.deepEqual(parsed.data, previous.data, filename)
      assert.equal(parsed.content, previous.content, filename)
      checked++
    }
  }
  assert.ok(checked > 0)
})
