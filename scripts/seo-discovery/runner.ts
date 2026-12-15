import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import currentSitemap from '../../app/sitemap'
import { BASE_URL } from '../../lib/locales'
import { auditPage, parsePage, parsePageLinks, type Finding } from '../seo-audit/core'
import { readBuiltPageArtifact, readPublicBuildArtifact } from '../seo-audit/build-artifacts'
import { analyzeGraph, compareDiscovery, type PublicPage } from './graph'
import { csvCell, normalizeLinks, parseSitemap, publicPath } from './inventory'
import { evaluateRobots, parseRobots } from './robots'

const scope = 'public-sitemap-discovery'
const agents = ['Googlebot', 'Bingbot', '*'] as const
// Reviewed public listing routes render searchParams on request. Their absence
// from prerender.routes is expected, not a broken static page.
const dynamicListings = new Set(['/posts', '/fsm', '/functional-medicine', '/rehabilitation-medicine', '/sports-medicine', '/weekly-picks'])
const pageSchema = z.object({
  path: z.string(), title: z.string(), description: z.string(),
  canonicals: z.array(z.string()), robots: z.array(z.string()), links: z.array(z.string()), contentLinks: z.array(z.string()),
})
const baselineSchema = z.object({
  version: z.literal(1), origin: z.literal(BASE_URL), scope: z.literal(scope),
  generatedAt: z.string().datetime(), buildId: z.string(), robotsSha256: z.string(),
  pages: z.array(pageSchema).min(1),
  sitemapPaths: z.array(z.string()).min(1),
})

const identity = (file: string): string => {
  if (existsSync(file)) return realpathSync(file)
  const parent = path.dirname(file)
  return parent === file ? file : path.join(identity(parent), path.basename(file))
}

function markdown(report: ReturnType<typeof collect>, comparison?: ReturnType<typeof compareDiscovery>, robotsChanged?: boolean) {
  const escape = (value: string) => value.replace(/[\r\n|]/gu, ' ').replace(/[<>]/gu, '').replace(/([\\`*_[\]])/gu, '\\$1')
  const lines = ['# CamSavant 公開頁面探索報告', '',
    `產生時間：${report.generatedAt}；建置時間：${report.builtAt}；build ID：${report.buildId}`, '',
    `盤點 ${report.summary.sitemapUrls} 個 sitemap 網址，讀取 ${report.summary.pages} 頁靜態 HTML，另有 ${report.skippedDynamicPaths.length} 個動態列表未讀取；${report.summary.errors} 個錯誤、${report.summary.warnings} 個提醒。`, '',
    `無其他受檢頁面連入：${report.graph.orphanCandidates.length} 頁；在受檢連結圖中無法從中／英文首頁抵達：${report.graph.unreachableFromRoots.length} 頁。`, '',
    '這是本機建置的結構檢查，不是 Google 收錄或排名報告。', '',
    '## 優先處理', '',
    ...report.findings.map((item) => `- **${item.severity} / ${item.code}** ${escape(item.path)}：${escape(item.evidence)} ${escape(item.action)}`),
  ]
  if (!report.findings.length) lines.push('未發現本工具涵蓋的技術問題。')
  lines.push('', '## robots.txt', '', '| 機器人 | 允許頁數 | 阻擋頁數 |', '| --- | ---: | ---: |')
  for (const agent of agents) {
    const rows = report.robots.filter((row) => row.userAgent === agent)
    lines.push(`| ${agent} | ${rows.filter((row) => row.allowed).length} | ${rows.filter((row) => !row.allowed).length} |`)
  }
  lines.push('', '## 醫師介紹頁', '', '| 路徑 | 連入頁數 | 正文連入頁數 | 首頁距離 |', '| --- | ---: | ---: | ---: |')
  for (const row of report.graph.pages.filter((row) => row.path.includes('/doctors/'))) {
    lines.push(`| ${escape(row.path)} | ${row.incomingCount} | ${row.contentIncomingCount} | ${row.depth ?? '未抵達'} |`)
  }
  if (comparison) {
    lines.push('', '## 與基準比較', '', `靜態 HTML 範圍新增 ${comparison.added.length} 頁；移出 ${comparison.removed.length} 頁；${comparison.changed.length} 頁欄位改變；robots.txt ${robotsChanged ? '已變更' : '未變更'}。完整 sitemap 增減另列於 JSON inventoryChanges。`, '',
      ...comparison.added.map((route) => `- 靜態 HTML 範圍新增：${escape(route)}`),
      ...comparison.removed.map((route) => `- 靜態 HTML 範圍移出：${escape(route)}`),
      ...comparison.changed.map((item) => `- ${escape(item.path)}：${item.fields.map((field) => field.field).join('、')}`))
  }
  lines.push('', '## 範圍與限制', '', ...report.limitations.map((item) => `- ${item}`), '')
  return lines.join('\n')
}

export function collect(options: { dist?: string; expectedUrls?: string[] } = {}) {
  const dist = path.resolve(options.dist ?? '.next'), buildRoot = path.join(dist, 'server')
  const read = (file: string) => JSON.parse(readFileSync(path.join(dist, file), 'utf8'))
  const owners = new Map(Object.entries(z.record(z.string(), z.string()).parse(read('app-path-routes-manifest.json')))
    .filter(([owner]) => owner.endsWith('/page')).map(([owner, route]) => [route, owner]))
  const prerender = z.object({ routes: z.record(z.string(), z.object({ srcRoute: z.string().nullable() })) }).parse(read('prerender-manifest.json'))
  const buildId = readFileSync(path.join(dist, 'BUILD_ID'), 'utf8').trim()
  const entries = parseSitemap(readPublicBuildArtifact(buildRoot, '/sitemap.xml') ?? '', BASE_URL)
  const robotsText = readPublicBuildArtifact(buildRoot, '/robots.txt')
  if (robotsText === undefined || !robotsText.trim()) throw new Error('找不到非空白 robots.txt 建置產物，請重新 build。')
  const rules = parseRobots(robotsText)
  if (!rules.groups.length) throw new Error('robots.txt 沒有可辨識的 User-agent 規則，請人工核對。')
  // Compare with the current public catalog before reading any page. A stale build
  // must not expose a now-private/draft article merely because it used to be public.
  const expectedPaths = (options.expectedUrls ?? currentSitemap().map((entry) => entry.url)).map((url) => publicPath(url, BASE_URL))
  if (!expectedPaths.length || expectedPaths.some((route) => route === undefined) || new Set(expectedPaths).size !== expectedPaths.length) throw new Error('目前 sitemap 來源清單含重複、無效或未核准的路徑；請先核對公開範圍。')
  const expected = new Set(expectedPaths)
  const actual = new Set(entries.map((entry) => entry.path))
  const pages: PublicPage[] = [], findings: Finding[] = [], skippedDynamicPaths: string[] = []
  const add = (severity: Finding['severity'], code: string, route: string, evidence: string, action: string) => findings.push({ severity, code, path: route, evidence, action })
  for (const route of expected) if (route && !actual.has(route)) add('error', 'inventory.missing', route, '目前公開清單未出現在建置 sitemap。', '重新建置並核對 sitemap。')
  for (const entry of entries) {
    if (!expected.has(entry.path)) {
      add('error', 'inventory.stale', entry.path, '此建置頁已不在目前公開清單；未讀取 HTML。', '確認公開範圍並重新建置。')
      continue
    }
    const route = decodeURIComponent(entry.path)
    const output = Object.hasOwn(prerender.routes, route) ? prerender.routes[route] : undefined
    if (!output && dynamicListings.has(route) && owners.has(route)) {
      skippedDynamicPaths.push(entry.path)
      continue
    }
    const owner = output && owners.get(output.srcRoute ?? route)
    const html = owner && readBuiltPageArtifact(buildRoot, entry.path, owner)
    if (html === undefined || html === '') {
      add('error', 'inventory.html-missing', entry.path, '找不到公開頁面的靜態 HTML。', '重新建置；若刻意改為動態頁，須另行驗證後調整稽核範圍。')
      continue
    }
    const parsed = parsePage(entry.path, html), content = parsePageLinks(html)
    // Schema validation already belongs to audit:seo; here gate indexability only.
    findings.push(...auditPage(parsed, entry.url).filter((finding) => ['canonical.invalid', 'indexability.blocked', 'title.missing', 'description.missing'].includes(finding.code))
      .map((finding) => finding.code === 'canonical.invalid' ? { ...finding, evidence: 'canonical 與 sitemap URL 不一致；請在本機頁面核對。' } : finding))
    pages.push({ path: entry.path, title: parsed.title, description: parsed.description,
      canonicals: parsed.canonicals.map((url) => publicPath(url, BASE_URL) ? url : '[outside-public-scope]'),
      robots: parsed.robots,
      links: normalizeLinks(parsed.links, entry.path, BASE_URL, content.baseHref),
      contentLinks: normalizeLinks(content.hrefs, entry.path, BASE_URL, content.baseHref),
    })
  }
  const robots = entries.flatMap((entry) => agents.map((userAgent) => ({ path: entry.path, userAgent, ...evaluateRobots(rules, userAgent, entry.path) })))
  for (const row of robots.filter((row) => !row.allowed)) add('error', 'robots.blocked', row.path, `${row.userAgent}：${row.matchedRule}`, '核對頁面應否公開；不要為 SEO 放行受保護頁。')
  if (!rules.sitemaps.includes(`${BASE_URL}/sitemap.xml`)) add('warning', 'robots.sitemap', '/robots.txt', '未宣告本站 sitemap。', '核對 sitemap 宣告。')
  const graph = analyzeGraph(pages)
  for (const route of graph.orphanCandidates) add('warning', 'links.orphan-candidate', route, '沒有其他受檢頁面的 HTML 連結指向此頁。', '核對分類、相關文章或作者入口；可能仍有範圍外入口。')
  for (const route of graph.unreachableFromRoots.filter((route) => !graph.orphanCandidates.includes(route))) add('warning', 'links.unreachable', route, '在受檢連結圖中無法從中／英文首頁抵達。', '確認是否經分頁、範圍外頁面或動態連結抵達。')
  for (const group of graph.duplicateTitles) add('warning', 'title.duplicate', group.paths[0], `${group.paths.length} 頁共用標題：${group.value}`, '在 JSON 查看完整清單，依實際頁面意圖人工評估。')
  for (const group of graph.duplicateDescriptions) add('info', 'description.duplicate', group.paths[0], `${group.paths.length} 頁共用摘要。`, '評估是否需要依原內容區分，不自動重寫醫療文字。')
  return {
    version: 1 as const, origin: BASE_URL, scope, generatedAt: new Date().toISOString(),
    builtAt: statSync(path.join(dist, 'BUILD_ID')).mtime.toISOString(), buildId,
    robotsSha256: createHash('sha256').update(robotsText).digest('hex'),
    summary: { pages: pages.length, sitemapUrls: entries.length,
      errors: findings.filter((finding) => finding.severity === 'error').length,
      warnings: findings.filter((finding) => finding.severity === 'warning').length },
    entries, pages, robots, graph, findings, skippedDynamicPaths,
    limitations: [
      '只讀上次本機 build；修改後需重新 build。未發出網路請求、存取會員／管理員／患者頁面或讀取憑證。',
      '連結圖僅包含 sitemap 內且仍在目前公開清單的靜態頁面；文章列表與分類頁依 searchParams 動態生成，不讀取。排除帶 query 的分頁與範圍外頁面，未抵達僅為候選，並非證實的孤立頁。',
      '距離代表 HTML 連結的結構最短路徑（中／英文首頁均為起點），包括 nofollow 連結；不模擬搜尋引擎是否跟隨，也不執行前端 JavaScript。',
      'robots 矩陣採 Google 文件所述的規則比對語意；Bingbot 列只表示相同語意下的規則結果，不保證各機器人實際行為。未驗證正式 HTTP、CDN、X-Robots-Tag、robots 快取或外站。',
      '未取得本次 GSC／GA4 或 28／56 天成效資料；無法判斷收錄、曝光、排名或患者轉換。沒有新增醫療宣稱、修改文章或傳送分析事件。',
    ],
  }
}

export function main() {
  const { values } = parseArgs({ options: {
    'output-dir': { type: 'string', default: '.seo-audit/discovery' }, baseline: { type: 'string' },
    'write-baseline': { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    console.log('npm run audit:discovery -- [--output-dir DIR] [--baseline FILE] [--write-baseline NEW_FILE]\n先 build；只讀本機公開建置。輸出 report.json、report.md、pages.csv；0=無 error，1=有 error，2=未完成。')
    return
  }
  const directory = path.resolve(values['output-dir']!)
  const outputs = ['report.json', 'report.md', 'pages.csv'].map((name) => path.join(directory, name))
  const baselineOutput = values['write-baseline'] && path.resolve(values['write-baseline'])
  const input = values.baseline && path.resolve(values.baseline)
  const names = [...outputs, ...(baselineOutput ? [baselineOutput] : []), ...(input ? [input] : [])].map(identity)
  if (new Set(names).size !== names.length) throw new Error('報告、輸入基準與新基準必須使用不同檔案。')
  if (baselineOutput && existsSync(baselineOutput)) throw new Error('基準已存在；拒絕覆寫。請使用新的檔名。')
  const previous = input ? baselineSchema.parse(JSON.parse(readFileSync(input, 'utf8'))) : undefined
  if (previous && (new Set(previous.pages.map((page) => page.path)).size !== previous.pages.length || previous.pages.some((page) => publicPath(page.path, BASE_URL) !== page.path)
    || new Set(previous.sitemapPaths).size !== previous.sitemapPaths.length || previous.sitemapPaths.some((route) => publicPath(route, BASE_URL) !== route)
    || previous.pages.some((page) => !previous.sitemapPaths.includes(page.path)))) throw new Error('基準包含重複、非公開或不在 sitemap 的路徑。')
  const report = collect()
  const comparison = previous ? compareDiscovery(previous.pages, report.pages) : undefined
  const robotsChanged = previous ? previous.robotsSha256 !== report.robotsSha256 : undefined
  const sitemapPaths = report.entries.map((entry) => entry.path)
  const inventoryChanges = previous ? {
    added: sitemapPaths.filter((route) => !previous.sitemapPaths.includes(route)),
    removed: previous.sitemapPaths.filter((route) => !sitemapPaths.includes(route)),
  } : undefined
  // Incomplete snapshots must not be presented as valid page-removal comparisons.
  if (comparison && (report.pages.length + report.skippedDynamicPaths.length !== report.entries.length
    || report.findings.some((finding) => finding.severity === 'error' && finding.code.startsWith('inventory.')))) throw new Error('公開頁面讀取不完整；拒絕產生誤導性的基準差異。請先單獨稽核。')
  mkdirSync(directory, { recursive: true })
  writeFileSync(outputs[0], JSON.stringify({ ...report, ...(comparison ? { comparison, robotsChanged, inventoryChanges, baselineGeneratedAt: previous!.generatedAt } : {}) }, null, 2) + '\n')
  writeFileSync(outputs[1], markdown(report, comparison, robotsChanged))
  const graph = new Map(report.graph.pages.map((page) => [page.path, page]))
  const rows = [['path', 'title', 'description', 'incoming_pages', 'content_incoming_pages', 'depth_from_roots'],
    ...report.pages.map((page) => { const node = graph.get(page.path)!; return [page.path, page.title, page.description, node.incomingCount, node.contentIncomingCount, node.depth] })]
  writeFileSync(outputs[2], '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n')
  if (baselineOutput && !report.summary.errors) {
    mkdirSync(path.dirname(baselineOutput), { recursive: true })
    writeFileSync(baselineOutput, JSON.stringify({ version: 1, origin: BASE_URL, scope, generatedAt: report.generatedAt,
      buildId: report.buildId, robotsSha256: report.robotsSha256, pages: report.pages, sitemapPaths }, null, 2) + '\n', { flag: 'wx' })
  }
  console.log(`公開頁面探索：${report.summary.sitemapUrls} 個 sitemap 網址，${report.summary.pages} 頁靜態 HTML，${report.skippedDynamicPaths.length} 個動態列表未讀取；${report.summary.errors} errors，${report.summary.warnings} warnings。\n報告：${outputs[1]}\n${baselineOutput && report.summary.errors ? '有錯誤，未建立基準。' : ''}`)
  process.exitCode = report.summary.errors ? 1 : 0
}
