import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeGraph, compareDiscovery, type PublicPage } from './graph'

const page = (path: string, fields: Partial<PublicPage> = {}): PublicPage => ({
  path, title: `Title ${path}`, description: `Description ${path}`,
  canonicals: [`https://camsavant.com${path}`], robots: ['index, follow'],
  links: [], contentLinks: [], ...fields,
})

test('depth is the shortest visible-link route from either existing homepage', () => {
  const result = analyzeGraph([
    page('/leaf'), page('/b', { links: ['/leaf'] }),
    page('/a', { links: ['/b'] }), page('/english'),
    page('/en', { links: ['/english'] }), page('/', { links: ['/a', '/b'] }),
  ])
  assert.deepEqual(result.pages.map(({ path, depth }) => ({ path, depth })), [
    { path: '/', depth: 0 }, { path: '/a', depth: 1 }, { path: '/b', depth: 1 },
    { path: '/en', depth: 0 }, { path: '/english', depth: 1 }, { path: '/leaf', depth: 2 },
  ])
  assert.deepEqual(result.orphanCandidates, [])
  assert.deepEqual(result.unreachableFromRoots, [])
  assert.ok(!result.navigationOnlyCandidates.includes('/'))
  assert.ok(!result.navigationOnlyCandidates.includes('/en'))
})

test('a disconnected reciprocal component is unreachable without being an orphan', () => {
  const result = analyzeGraph([
    page('/', { links: ['/live'] }), page('/live'),
    page('/cycle-b', { links: ['/cycle-a'] }),
    page('/cycle-a', { links: ['/cycle-b'] }),
    page('/isolated', { links: ['/isolated'], contentLinks: ['/isolated'] }),
  ])
  assert.deepEqual(result.orphanCandidates, ['/isolated'])
  assert.deepEqual(result.unreachableFromRoots, ['/cycle-a', '/cycle-b', '/isolated'])
  assert.equal(result.pages.find(({ path }) => path === '/cycle-a')?.incomingCount, 1)
  assert.equal(result.pages.find(({ path }) => path === '/isolated')?.incomingCount, 0)
})

test('incoming counts use unique nonself source pages and distinguish main content', () => {
  const result = analyzeGraph([
    page('/', { links: ['/article', '/article', '/menu-only', '/missing'], contentLinks: ['/article', '/article'] }),
    page('/author', { links: ['/article', '/menu-only'], contentLinks: ['/not-in-all-links'] }),
    page('/article', { links: ['/article'], contentLinks: ['/article'] }),
    page('/menu-only'), page('/not-in-all-links'),
  ])
  assert.deepEqual(result.pages.find(({ path }) => path === '/article'), {
    path: '/article', incomingCount: 2, contentIncomingCount: 1,
    sources: ['/', '/author'], contentSources: ['/'], depth: 1,
  })
  assert.deepEqual(result.pages.find(({ path }) => path === '/menu-only'), {
    path: '/menu-only', incomingCount: 2, contentIncomingCount: 0,
    sources: ['/', '/author'], contentSources: [], depth: 1,
  })
  assert.deepEqual(result.navigationOnlyCandidates, ['/menu-only'])
  assert.deepEqual(result.orphanCandidates, ['/author', '/not-in-all-links'])
  assert.equal(result.pages.find(({ path }) => path === '/not-in-all-links')?.contentIncomingCount, 0)
  assert.ok(!result.pages.some(({ path }) => path === '/missing'))
})

test('duplicate metadata groups normalize whitespace and exclude empty values', () => {
  const result = analyzeGraph([
    page('/c', { title: '復健', description: 'same\n description' }),
    page('/b', { title: ' 肩膀\n復健 ', description: 'Same description' }),
    page('/a', { title: '肩膀  復健', description: 'same description' }),
    page('/empty-b', { title: '\n ', description: ' ' }),
    page('/empty-a', { title: '', description: '' }),
  ])
  assert.deepEqual(result.duplicateTitles, [{ value: '肩膀 復健', paths: ['/a', '/b'] }])
  assert.deepEqual(result.duplicateDescriptions, [{ value: 'same description', paths: ['/a', '/c'] }])
})

test('graph reports have deterministic ordering and do not mutate caller snapshots', () => {
  const pages = [
    page('/z', { links: ['/a'], contentLinks: ['/a'] }),
    page('/', { links: ['/z', '/a'], contentLinks: ['/a', '/z'] }),
    page('/a', { links: ['/z'] }),
  ]
  const before = JSON.stringify(pages)
  const result = analyzeGraph(pages)
  const shuffled = pages.slice().reverse().map((item) => ({
    ...item, links: item.links.slice().reverse(), contentLinks: item.contentLinks.slice().reverse(),
  }))
  assert.deepEqual(analyzeGraph(shuffled), result)
  assert.equal(JSON.stringify(pages), before)
  assert.deepEqual(result.pages.map(({ path }) => path), ['/', '/a', '/z'])
  assert.deepEqual(result.pages.find(({ path }) => path === '/a')?.sources, ['/', '/z'])
})

test('comparison ignores array ordering while retaining duplicate canonical changes', () => {
  const original = page('/a', {
    canonicals: ['https://camsavant.com/a', 'https://camsavant.com/b'],
    robots: ['follow', 'index'], links: ['/z', '/b'], contentLinks: ['/z', '/b'],
  })
  const reordered = {
    ...original, canonicals: original.canonicals.slice().reverse(),
    robots: original.robots.slice().reverse(), links: original.links.slice().reverse(),
    contentLinks: original.contentLinks.slice().reverse(),
  }
  const before = JSON.stringify([original, reordered])
  assert.deepEqual(compareDiscovery([original], [reordered]), { added: [], removed: [], changed: [] })
  assert.equal(JSON.stringify([original, reordered]), before)
  const duplicate = { ...original, canonicals: [...original.canonicals, original.canonicals[0]] }
  assert.deepEqual(compareDiscovery([original], [duplicate]).changed.map(({ path, fields }) => ({
    path, fields: fields.map(({ field }) => field),
  })), [{ path: '/a', fields: ['canonicals'] }])
})

test('comparison lists added, removed and all changed fields with stable evidence', () => {
  const previous = [page('/removed-z'), page('/edited'), page('/removed-a'), page('/same')]
  const edited = page('/edited', {
    title: 'New title', description: 'New description', canonicals: ['https://camsavant.com/new'],
    robots: ['noindex'], links: ['/z', '/a'], contentLinks: ['/a'],
  })
  const current = [page('/added-z'), page('/same'), edited, page('/added-a')]
  assert.deepEqual(compareDiscovery(previous, current), {
    added: ['/added-a', '/added-z'], removed: ['/removed-a', '/removed-z'],
    changed: [{ path: '/edited', fields: [
      { field: 'title', before: 'Title /edited', after: 'New title' },
      { field: 'description', before: 'Description /edited', after: 'New description' },
      { field: 'canonicals', before: ['https://camsavant.com/edited'], after: ['https://camsavant.com/new'] },
      { field: 'robots', before: ['index, follow'], after: ['noindex'] },
      { field: 'links', before: [], after: ['/a', '/z'] },
      { field: 'contentLinks', before: [], after: ['/a'] },
    ] }],
  })
})

test('only supplied roots participate, and a missing root creates no synthetic page', () => {
  const pages = [page('/start', { links: ['/leaf'] }), page('/leaf'), page('/')]
  const result = analyzeGraph(pages, ['/start', '/missing'])
  assert.deepEqual(result.pages.map(({ path, depth }) => ({ path, depth })), [
    { path: '/', depth: null }, { path: '/leaf', depth: 1 }, { path: '/start', depth: 0 },
  ])
  assert.deepEqual(result.orphanCandidates, ['/'])
  assert.deepEqual(result.unreachableFromRoots, ['/'])
  assert.deepEqual(analyzeGraph([]), {
    pages: [], duplicateTitles: [], duplicateDescriptions: [],
    orphanCandidates: [], unreachableFromRoots: [], navigationOnlyCandidates: [],
  })
})
