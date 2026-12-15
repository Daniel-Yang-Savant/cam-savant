/** A public sitemap page. The caller normalizes links to same-origin paths. */
export type PublicPage = {
  path: string
  title: string
  description: string
  canonicals: string[]
  robots: string[]
  links: string[]
  contentLinks: string[]
}

export type PageDiscovery = {
  path: string
  incomingCount: number
  contentIncomingCount: number
  sources: string[]
  contentSources: string[]
  depth: number | null
}

export type DuplicateMetadata = { value: string; paths: string[] }

function duplicateMetadata(pages: PublicPage[], field: 'title' | 'description'): DuplicateMetadata[] {
  const groups = new Map<string, string[]>()
  for (const page of pages) {
    const value = page[field].replace(/\s+/gu, ' ').trim()
    if (!value) continue
    const paths = groups.get(value) ?? []
    paths.push(page.path)
    groups.set(value, paths)
  }
  return [...groups.keys()].sort()
    .filter((value) => groups.get(value)!.length > 1)
    .map((value) => ({ value, paths: groups.get(value)!.sort() }))
}

/**
 * Analyze only the supplied public inventory, without fetching links. Depth is
 * the shortest path from either supplied root, not a Google crawl measurement.
 * Orphans are candidates: inbound links outside this inventory are unknown.
 */
export function analyzeGraph(pages: PublicPage[], roots: string[] = ['/', '/en']) {
  const inventory = new Map(pages.map((page) => [page.path, page]))
  const paths = [...inventory.keys()].sort()
  const rootSet = new Set(roots.filter((root) => inventory.has(root)))
  const incoming = new Map(paths.map((path) => [path, new Set<string>()]))
  const contentIncoming = new Map(paths.map((path) => [path, new Set<string>()]))
  const outgoing = new Map<string, Set<string>>()

  for (const page of pages) {
    const targets = new Set(page.links.filter((target) => target !== page.path && inventory.has(target)))
    outgoing.set(page.path, targets)
    for (const target of targets) incoming.get(target)!.add(page.path)
    for (const target of page.contentLinks) {
      if (targets.has(target)) contentIncoming.get(target)!.add(page.path)
    }
  }

  const depth = new Map([...rootSet].map((root) => [root, 0]))
  const queue = [...rootSet].sort()
  for (let index = 0; index < queue.length; index++) {
    const source = queue[index]
    for (const target of outgoing.get(source) ?? []) {
      if (depth.has(target)) continue
      depth.set(target, depth.get(source)! + 1)
      queue.push(target)
    }
  }

  const discovered: PageDiscovery[] = paths.map((path) => {
    const sources = [...incoming.get(path)!].sort()
    const contentSources = [...contentIncoming.get(path)!].sort()
    return {
      path, incomingCount: sources.length, contentIncomingCount: contentSources.length,
      sources, contentSources, depth: depth.get(path) ?? null,
    }
  })
  return {
    pages: discovered,
    duplicateTitles: duplicateMetadata(pages, 'title'),
    duplicateDescriptions: duplicateMetadata(pages, 'description'),
    orphanCandidates: discovered.filter((page) => !rootSet.has(page.path) && !page.incomingCount).map((page) => page.path),
    unreachableFromRoots: discovered.filter((page) => page.depth === null).map((page) => page.path),
    navigationOnlyCandidates: discovered.filter((page) => !rootSet.has(page.path) && page.incomingCount > 0 && !page.contentIncomingCount).map((page) => page.path),
  }
}

const comparisonFields = ['title', 'description', 'canonicals', 'robots', 'links', 'contentLinks'] as const
type ComparisonField = typeof comparisonFields[number]
export type DiscoveryChange = {
  path: string
  fields: { field: ComparisonField; before: string | string[]; after: string | string[] }[]
}

/** Compare comparable, validated snapshots. Array order is not meaningful. */
export function compareDiscovery(previous: PublicPage[], current: PublicPage[]) {
  const before = new Map(previous.map((page) => [page.path, page]))
  const after = new Map(current.map((page) => [page.path, page]))
  const added = [...after.keys()].filter((path) => !before.has(path)).sort()
  const removed = [...before.keys()].filter((path) => !after.has(path)).sort()
  const changed: DiscoveryChange[] = []
  for (const path of [...after.keys()].sort()) {
    const oldPage = before.get(path)
    if (!oldPage) continue
    const newPage = after.get(path)!
    const fields: DiscoveryChange['fields'] = []
    for (const field of comparisonFields) {
      const oldValue = oldPage[field]
      const newValue = newPage[field]
      // Keep duplicate values: e.g. two canonical tags are a real regression.
      const beforeValue = Array.isArray(oldValue) ? [...oldValue].sort() : oldValue
      const afterValue = Array.isArray(newValue) ? [...newValue].sort() : newValue
      if (JSON.stringify(beforeValue) !== JSON.stringify(afterValue)) {
        fields.push({ field, before: beforeValue, after: afterValue })
      }
    }
    if (fields.length) changed.push({ path, fields })
  }
  return { added, removed, changed }
}
