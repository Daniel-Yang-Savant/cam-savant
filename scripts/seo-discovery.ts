import { main } from './seo-discovery/runner'

try { main() } catch (error) {
  console.error(`公開頁面探索未完成：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 2
}
