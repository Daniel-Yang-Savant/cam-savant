import { Parser } from 'htmlparser2'

export type SitemapEntry = { path: string; url: string; lastModified?: string }

// Deliberately limited to the main site's public editorial routes. Unknown routes
// must be reviewed before their HTML can be read, even if they enter the sitemap.
const publicRoute = /^(?:\/(?:en)?|\/(?:en\/)?(?:about|locations|contact\/wen-wei-lai)|\/(?:en\/)?(?:doctors|locations)\/[^/]+|\/(?:posts|tags|exercise-guides|rehab-resources)(?:\/[^/]+)?|\/(?:sports-medicine|rehabilitation-medicine|weekly-picks|fsm|functional-medicine)|\/functional-medicine\/supplement-recommender)$/u

export function publicPath(value: string, origin: string, base = origin, allowFragment = false): string | undefined {
  try {
    // Reject ambiguous escaped paths before URL normalization removes traversal.
    if (value !== value.trim() || /[\p{Cc}\\]/u.test(value) || /(?:^|\/)\.{1,2}(?:\/|$)/u.test(value)) return
    const url = new URL(value, base)
    if (url.origin !== origin || url.username || url.password || url.search || (!allowFragment && url.hash)) return
    const segments = url.pathname.split('/').map((segment) => decodeURIComponent(segment))
    if (segments.some((part) => /[\p{Cc}\p{Zl}\p{Zp}\\/%?#]/u.test(part) || part === '.' || part === '..')) return
    const decoded = segments.join('/')
    if (!publicRoute.test(decoded)) return
    return segments.map((segment) => encodeURIComponent(segment)).join('/')
  } catch { return undefined }
}

/** Read URL entries only, never image:loc or alternate links; do not fetch indexes. */
export function parseSitemap(xml: string, origin: string): SitemapEntry[] {
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error('sitemap 不接受 DTD 或自訂 entity。')
  const stack: string[] = [], entries: SitemapEntry[] = []
  let root = '', closed = false, loc = '', lastModified = '', locCount = 0
  const parser = new Parser({
    onopentag(name) {
      if (!stack.length) {
        if (root) throw new Error('sitemap 含多個根節點。')
        root = name
      }
      stack.push(name)
      if (stack.join('/') === 'urlset/url') { loc = ''; lastModified = ''; locCount = 0 }
      if (stack.join('/') === 'urlset/url/loc') locCount++
    },
    ontext(text) {
      if (!stack.length && text.trim()) throw new Error('sitemap 根節點外含非空白文字。')
      if (stack.join('/') === 'urlset/url/loc') loc += text
      if (stack.join('/') === 'urlset/url/lastmod') lastModified += text
    },
    onclosetag(name, isImplied) {
      const selfClosing = xml.slice(parser.startIndex, parser.endIndex + 1).endsWith('/>')
      if ((isImplied && !selfClosing) || stack.at(-1) !== name) throw new Error('sitemap XML 截斷或標籤未正確閉合。')
      if (stack.join('/') === 'urlset/url') {
        const url = loc.trim()
        const route = publicPath(url, origin)
        if (locCount !== 1 || !/^https:\/\//u.test(url) || !route) throw new Error('sitemap 含非公開、跨站、帶參數或無效 URL；停止讀取 HTML。')
        if (entries.length >= 5000) throw new Error('sitemap 超過此工具的 5,000 頁上限。')
        entries.push({ path: route, url, ...(lastModified.trim() ? { lastModified: lastModified.trim() } : {}) })
      }
      if (name === 'urlset') closed = true
      stack.pop()
    },
  }, { xmlMode: true, decodeEntities: true })
  parser.end(xml)
  if (root !== 'urlset' || !closed || !entries.length) throw new Error('需要非空白的 URL sitemap；目前不支援 sitemap index。')
  if (new Set(entries.map((entry) => entry.path)).size !== entries.length) throw new Error('sitemap 含重複或編碼等價 URL。')
  return entries.sort((a, b) => a.path.localeCompare(b.path))
}

export function normalizeLinks(hrefs: string[], source: string, origin: string, baseHref?: string): string[] {
  let base = new URL(source, origin).href
  if (baseHref !== undefined) {
    try { base = new URL(baseHref, base).href } catch { /* Browser ignores invalid base URLs. */ }
  }
  return [...new Set(hrefs.map((href) => publicPath(href, origin, base, true)).filter((value): value is string => value !== undefined))].sort()
}

/** Spreadsheet-safe cell escaping, including formula-triggering whitespace. */
export function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value)
  if (/^[\s]*[=+@-]/u.test(text)) text = `'${text}`
  return `"${text.replace(/"/gu, '""')}"`
}
