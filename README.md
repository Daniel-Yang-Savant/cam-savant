# CAM Savant

> 運動醫學・功能醫學・FSM — 整合醫學知識部落格

## 技術棧

| 項目 | 技術 |
|------|------|
| Framework | Next.js 14 (App Router) |
| Styling | Tailwind CSS + @tailwindcss/typography |
| Content | MDX（next-mdx-remote）|
| Language | TypeScript |
| Deployment | Vercel |

---

## 快速開始

```bash
# 安裝依賴
npm install

# 本地開發
npm run dev
```

開啟 [http://localhost:3000](http://localhost:3000) 即可預覽。

---

## 撰寫新文章

### 步驟 1：新增 MDX 檔案

在 `content/posts/` 目錄建立新的 `.mdx` 檔案，檔名即為文章的 URL slug：

```
content/posts/my-new-article.mdx
→ 網址：/posts/my-new-article
```

### 步驟 2：填寫 frontmatter

```mdx
---
title: "文章標題"
date: "2024-03-15"
category: "sports-medicine"
excerpt: "文章摘要，顯示於卡片、列表與 SEO description（建議 80–120 字）"
coverImage: "/images/posts/your-image.jpg"
---

## 文章內容

在這裡以標準 Markdown 撰寫文章...
```

### 分類（`category`）對照

| 值 | 導覽列顯示名稱 | 對應頁面 |
|----|-------------|---------|
| `sports-medicine` | 運動醫學 | `/sports-medicine` |
| `functional-medicine` | 功能醫學 | `/functional-medicine` |
| `fsm` | FSM | `/fsm` |

### 步驟 3：上傳封面圖片

1. 將圖片（建議 1200×800px，JPG/WebP）放入 `public/images/posts/`
2. 在 frontmatter 的 `coverImage` 填入路徑：

```yaml
coverImage: "/images/posts/your-image.jpg"
```

> `coverImage` 為選填欄位。若未填寫，卡片與文章頁將顯示帶有分類名稱的佔位框。

---

## 專案結構

```
cam-savant/
├── app/                         # Next.js App Router
│   ├── globals.css
│   ├── layout.tsx               # 根佈局（Navbar + Footer）
│   ├── page.tsx                 # 首頁（Hero + 最新文章）
│   ├── about/page.tsx           # 關於頁面
│   ├── posts/
│   │   ├── page.tsx             # 全部文章列表
│   │   └── [slug]/page.tsx      # 文章內頁
│   ├── fsm/page.tsx             # FSM 分類頁
│   ├── sports-medicine/         # 運動醫學分類頁
│   └── functional-medicine/     # 功能醫學分類頁
│
├── components/
│   ├── Navbar.tsx
│   ├── Footer.tsx
│   ├── Hero.tsx                 # 首頁大圖 Hero 區
│   ├── ArticleCard.tsx          # 文章卡片
│   └── PostList.tsx             # 文章列表 + 分類篩選
│
├── content/posts/               # ✏️  在此新增 .mdx 文章
│
├── lib/
│   └── posts.ts                 # 文章讀取工具函式
│
└── public/
    └── images/posts/            # 🖼️  在此放置封面圖片
```

---

## 圖解元件預覽

執行 `npm run storybook` 後，開啟 `http://127.0.0.1:6006`，從「圖解」選擇多張圖解、單張圖解或圖片載入失敗。可用工具列的手機尺寸檢查窄螢幕排版。

執行 `npm run build-storybook` 可將預覽建置到 `out/storybook`。

---

## 圖解瀏覽器測試

首次安裝依賴後，執行 `npx playwright install chromium --only-shell` 安裝測試瀏覽器。之後可用 `npm run test:e2e` 重跑。

測試會自行建置並在 `localhost:3199` 啟動網站，檢查桌面鍵盤換圖與焦點還原、手機滑動與放大拖曳，以及術後圖解的存取驗證與圖說切換。術後測試使用合成憑證。

---

## 部署到 Vercel

1. 將專案推送到 GitHub（公開或私有倉庫均可）
2. 前往 [vercel.com](https://vercel.com) 點擊 **Add New Project**
3. 匯入 GitHub 倉庫，框架會**自動偵測**為 Next.js
4. 點擊 **Deploy**，約 1–2 分鐘完成

每次 push 到 `main` 分支都會自動觸發重新部署。

---

## 更新文章內容後的注意事項

Vercel 採用靜態生成（SSG）。新增或修改文章後需重新部署：

```bash
npm run check:publish-links
git add content/posts/your-article.mdx
git commit -m "add: new article"
git push
```

Vercel 會自動建置，並在正式部署前再次執行連結檢查。

## 公開頁面探索與前後比較

2026-12-15 導入：參考 [advertools](https://github.com/eliasdabbas/advertools) 的 sitemap 清冊、robots 批次測試、連結關聯資料及 crawl comparison 方法，以現有 TypeScript、HTML parser 與建置產物讀取器實作。未新增 Python、Scrapy、付費 API 或瀏覽器端套件。

`npm run build` 的 `postbuild` 現在會依序執行既有公開文章稽核、此探索稽核、發布前連結檢查。探索工具只讀本機公開建置；不發送網路請求，不掃描會員、患者、管理員、API 或帶 query 的網址。

```bash
# 只讀取最近一次 build，輸出 .seo-audit/discovery/ 下的報告
npm run audit:discovery

# 建立技術基準；若有錯誤或同名檔案已存在，拒絕建立／覆寫
npm run audit:discovery -- --write-baseline .seo-audit/discovery-baseline-2026-12-15.json

# 重新 build 後比較；不會覆寫基準
npm run audit:discovery -- --baseline .seo-audit/discovery-baseline-2026-12-15.json

# 純離線規則、連結圖及建置整合測試
npm run test:seo-discovery
```

輸出 `report.md`、完整 `report.json` 和可由 Excel 開啟的 `pages.csv`；用 `--output-dir DIR` 改變目錄。JSON 保留 sitemap 原網址／lastmod、各頁連入來源、正文連入來源、從中／英文首頁出發的最短連結距離、重複標題／摘要，以及 Googlebot、Bingbot、`*` 的 robots 規則結果。指定基準後另列 sitemap 增減、靜態 HTML 範圍增減、標題／摘要／canonical／robots／連結變化及 robots.txt 檔案變更。

**判讀方式**：`0` 表示沒有本工具確認的錯誤；`1` 表示 sitemap 頁的 canonical／索引阻擋／建置清單等錯誤；`2` 表示工具未完成。提醒不阻擋建置，也不自動改寫醫療文章。已知的 6 個動態文章列表／分類頁會明列為未讀取；其他預期靜態頁缺失仍算錯誤。缺少動態列表、query 分頁、JavaScript 連結及範圍外頁面，可能造成「無入口候選」或「首頁不可達」；報告不把它們當成已證實的孤立頁。連結深度包含 HTML 中的 nofollow 連結，只描述結構，不能保證爬蟲會跟隨。Bingbot 列使用同一套 Google／REP 比對語意，不模擬各爬蟲的全部行為。

**效益與限制**：目標是在部署前發現公開頁入口、canonical 或 robots 的退步，並留下可比較的技術基準。報告附 build ID 與建置時間；舊 build 不代表目前原始碼或正式站。此工具未量測正式 HTTP／CDN／X-Robots-Tag、Google 收錄、排名或患者轉換。未取得本次 GSC／GA4 的 28／56 天資料，不能聲稱流量改善。需要衡量網站改版效果時，仍依既有流程在實際發布後 28／56／84 天比較；本工具本身不建立排程。

參考來源（2026-12-15 查閱）：[sitemap_to_df](https://advertools.readthedocs.io/en/master/advertools.sitemaps.html)、[robotstxt_test](https://advertools.readthedocs.io/en/master/advertools.robotstxt.html)、[crawlytics.links／compare](https://advertools.readthedocs.io/en/master/advertools.crawlytics.html)、[Google robots.txt 規格](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec)。本次採用概念並自行實作，未複製上游程式碼。

## 發布前連結檢查

`npm run check:publish-links` 預設與上游分支比較，可用 `--base <Git 提交>` 指定基準。只檢查這次新增或修改、會出現在網站的中英文文章。站內網址與錨點依本次建置產物檢查，含術後專區。外站只做匿名 HTTP 檢查。正式 Vercel 建置會以上次成功部署的提交為基準。Vercel 未提供基準時，會核對 GitHub 上這個專案的正式部署紀錄。無法確認基準或取得完整差異時，建置會中止並說明原因。

404、410、轉址迴圈或找不到站內 HTML 錨點會阻擋發布。外站 403、429、逾時及其他無法確認的回應列為待人工複查，發布檢查仍可通過。報告包含來源文章及轉址，寫入 `.seo-audit/publish-links.json`。Vercel 建置紀錄也會列出問題及來源頁。`npm run publish`、`npm run publish-post` 及 Wix 匯入指令在推送前會執行檢查。

---

## 公開文章檢查、隱私分析與段落導覽

2026-10-25 補強，本次新增範圍：

- 借鏡 [claude-seo](https://github.com/AgriciDaniel/claude-seo) 的分項稽核：`scripts/seo-audit/articles.ts` 檢查每篇已發布公開文章的建置 HTML、canonical、索引設定、H1、Article 網址／標題／日期與 sitemap。正式發布流程以 `npm run audit:articles` 獨立執行，報告寫入 `.seo-audit/public-articles.json`，避免連帶發布先前尚未上線的院區／schema 修改。原本本機 local-care 基準工具保持獨立，不將文章混入舊基準。
- 借鏡 [Plausible 的資料最小化](https://plausible.io/data-policy)與[自訂事件](https://plausible.io/docs/custom-event-goals)：沿用 GA4／Vercel Analytics，新增瀏覽器 DNT／GPC 停送與延後載入。事件名稱及六個屬性欄位由共用清單驗證，屬性只接受最多 120 字元的英數識別碼（必須以英文字母起首）及限定語系；拒絕自由文字、網址、email、純數字電話與編碼字串。這是格式防護，呼叫端仍只能傳公開內容識別碼，不能傳個資。未新增 Plausible 服務或設定。
- 借鏡 [Clarify 的文件閱讀與穩定連結](https://github.com/taicode-labs/clarify)：中英文文章使用共用的安全 MDX 標題處理，支援格式化標題與重複標題的唯一段落網址，每段提供原生 `#` 連結。目錄只收文章正文，支援分段載入、切換文章後更新、鍵盤焦點與減少動畫偏好；長目錄可獨立捲動，列印隱藏段落連結符號。保留 `SafeMdx`、`blockJS: true` 與 HTML 過濾。

**患者問題與假設**：讀者需要準確跳到、分享衛教段落，並在尊重隱私偏好的前提下完成看診資訊操作。這批屬 P2 結構補強，以發布檢查降低回歸風險，以手動閱讀驗證評估導覽可用性；未改醫療正文、日期、醫師資格或門診資訊，未新增臨床宣稱，亦未安裝三個上游專案。

**資料與量測**：已有 `output/seo-links-2026-10-20/gsc-baseline.json` 的 2026-09-20 至 10-17 搜尋背景資料（98 次點擊、2,942 次曝光，非本次修改後的成效）。尚未取得本次部署前最新 GA4／Vercel 資料。部署時保存最近 28／56 天搜尋與既有看診行動資料，於實際部署後 28／56／84 天比較；尊重退出追蹤後事件數可能降低，不將此變化直接解讀為就醫需求下降。未建立排程，未宣稱排名、流量或轉換改善。

**驗證紀錄**：`output/project-learning-2026-10-25/verification.json` 記錄本次檔案、測試、建置、來源與限制。上游來源查閱日期：2026-10-25。


---

*本站內容僅供醫療專業人員參考，不構成個別診療建議。*
