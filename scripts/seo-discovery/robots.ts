/**
 * Offline Google-style robots.txt rule evaluation, not HTTP/cache or index status.
 * Sources: developers.google.com/search/docs/crawling-indexing/robots/robots_txt
 * and RFC 9309 §2.2. No scripts, requests, or crawler-specific nonstandard directives.
 */
export type RobotsRule = { directive: 'allow' | 'disallow'; path: string }
export type RobotsGroup = { userAgents: string[]; rules: RobotsRule[] }
export type ParsedRobots = { groups: RobotsGroup[]; sitemaps: string[] }

// Product tokens, rather than full HTTP User-Agent headers. Google ignores suffixes
// such as /1.2 or * in a user-agent directive.
const productToken = (value: string) => value === '*' ? '*' : value.match(/^[a-z_-]+/iu)?.[0].toLowerCase()

export function parseRobots(text: string): ParsedRobots {
  // A local audit must flag unsupported input instead of claiming that rules beyond
  // Google's published 500 KiB limit apply to Googlebot.
  if (Buffer.byteLength(text, 'utf8') > 500 * 1024) throw new Error('robots.txt exceeds the supported 500 KiB limit.')
  const result: ParsedRobots = { groups: [], sitemaps: [] }
  let group: RobotsGroup | undefined
  let hasRule = false
  for (const raw of text.replace(/^\uFEFF/u, '').split(/\r\n|\r|\n/u)) {
    const line = raw.split('#', 1)[0].trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const field = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (field === 'sitemap' && value) result.sitemaps.push(value)
    if (field === 'user-agent') {
      const token = productToken(value)
      if (!token) continue
      if (!group || hasRule) {
        group = { userAgents: [], rules: [] }
        result.groups.push(group)
        hasRule = false
      }
      group.userAgents.push(token)
    } else if (group && (field === 'allow' || field === 'disallow')) {
      // Empty rules still separate groups, although they never match a path.
      hasRule = true
      if (value.startsWith('/') && !/[\u0000-\u0020\u007F]/u.test(value)) {
        group.rules.push({ directive: field, path: value })
      }
    }
  }
  result.sitemaps = [...new Set(result.sitemaps)]
  return result
}

// Normalize UTF-8 and escaped unreserved ASCII identically on both sides. Keep
// encoded reserved characters distinct from delimiters (e.g. %2F versus /).
function normalizePath(value: string, pattern: boolean): string {
  const chars = [...value]
  let normalized = ''
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i]
    const hex = `${chars[i + 1] ?? ''}${chars[i + 2] ?? ''}`
    if (char === '%' && /^[\da-f]{2}$/iu.test(hex)) {
      const decoded = String.fromCharCode(Number.parseInt(hex, 16))
      normalized += /^[a-z\d._~-]$/iu.test(decoded) ? decoded : `%${hex.toUpperCase()}`
      i += 2
    } else if (char.codePointAt(0)! > 127 || /[\u0000-\u0020\u007F%]/u.test(char)
      || (!pattern && char === '*') || (char === '$' && (!pattern || i !== chars.length - 1))) {
      normalized += [...Buffer.from(char)].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join('')
    } else normalized += char
  }
  return normalized
}

/** Glob matching without building a potentially backtracking regular expression. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$')
  const body = anchored ? pattern.slice(0, -1) : `${pattern}*`
  let p = 0, u = 0, star = -1, retry = 0
  while (u < path.length) {
    if (body[p] === '*') { star = p++; retry = u }
    else if (body[p] === path[u]) { p++; u++ }
    else if (star !== -1) { p = star + 1; u = ++retry }
    else return false
  }
  while (body[p] === '*') p++
  return p === body.length
}

export function evaluateRobots(parsed: ParsedRobots, userAgent: string, path: string): { allowed: boolean; matchedRule?: string } {
  const agent = productToken(userAgent)
  if (!agent) throw new Error('A crawler product token is required.')
  if (!path.startsWith('/')) throw new Error('robots evaluation requires an absolute URL path, not a full URL.')
  const normalized = normalizePath(path.split('#', 1)[0], false)
  // The protocol always allows the robots file itself.
  if (normalized === '/robots.txt') return { allowed: true }
  const groups = parsed.groups.map((group) => ({
    group,
    specificity: Math.max(-1, ...group.userAgents.map((token) => token === '*' ? 0 : agent.startsWith(token) ? token.length : -1)),
  }))
  const specificity = Math.max(-1, ...groups.map((item) => item.specificity))
  let winner: { rule: RobotsRule; length: number } | undefined
  for (const { group, specificity: score } of groups) {
    if (score !== specificity || score < 0) continue
    for (const rule of group.rules) {
      const pattern = normalizePath(rule.path, true).replace(/\*+$/u, '')
      if (!matches(pattern, normalized)) continue
      // Include internal wildcard and end markers when ranking, as in Google's
      // documented /page versus /*.htm and /$ versus / examples.
      const length = pattern.length
      if (!winner || length > winner.length || (length === winner.length && rule.directive === 'allow')) winner = { rule, length }
    }
  }
  return winner ? {
    allowed: winner.rule.directive === 'allow',
    matchedRule: `${winner.rule.directive === 'allow' ? 'Allow' : 'Disallow'}: ${winner.rule.path}`,
  } : { allowed: true }
}
