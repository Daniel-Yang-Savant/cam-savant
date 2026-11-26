import matter from 'gray-matter'

function rejectExecutableFrontmatter(): never {
  throw new Error('Article frontmatter must use YAML or JSON.')
}

/** Parse article metadata as data, never as a gray-matter executable engine. */
export function parseArticleFrontmatter(source: string): { data: Record<string, unknown>; content: string } {
  if (typeof source !== 'string') throw new TypeError('Article content must be a string.')
  // Remove every leading BOM before checking the delimiter. Otherwise the
  // dependency could remove another BOM and discover a language we did not vet.
  let normalized = source.replace(/^\uFEFF+/, '')
  if (normalized.startsWith('---') && normalized[3] !== '-') {
    const opening = /^---([^\r\n]*)(\r?\n|$)/.exec(normalized)
    if (!opening) rejectExecutableFrontmatter()
    const language = opening[1].trim().toLowerCase()
    if (!['', 'yaml', 'yml', 'json'].includes(language)) rejectExecutableFrontmatter()
    // Canonicalize the language we just validated; gray-matter otherwise lets
    // the opening delimiter override its options.language default.
    normalized = `---${language === 'json' ? 'json' : 'yaml'}${opening[2] || '\n'}${normalized.slice(opening[0].length)}`
  }

  const { data, content } = matter(normalized, {
    language: 'yaml',
    // Supplying options also bypasses gray-matter's shared mutable cache.
    // Keep its JavaScript engine disabled as defense in depth.
    engines: { javascript: rejectExecutableFrontmatter, js: rejectExecutableFrontmatter },
  })
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(data))) {
    throw new Error('Article frontmatter must be a YAML or JSON object.')
  }
  return { data, content }
}
