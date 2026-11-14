import { safeJsonLd } from '@/lib/safe-json'
import type { Metadata } from 'next'
import Link from 'next/link'
import Breadcrumbs from '@/components/Breadcrumbs'
import { generateCollectionPageSchema } from '@/lib/schema'
import { bilingualAlternates } from '@/lib/locales'
import { getPostBySlug } from '@/lib/posts'

const BASE_URL = 'https://camsavant.com'
const DESCRIPTION =
  '骨科、癌症與心血管手術的術前準備及術後復健衛教，協助患者了解復健科評估、物理治療訓練與返家活動。'

export const metadata: Metadata = {
  title: '手術復健',
  description: DESCRIPTION,
  alternates: bilingualAlternates('/perioperative-rehab'),
  robots: { index: false, follow: false },
}

const preoperativeSlugs = [
  'joint-replacement-preop-eras',
  'lung-cancer-preop-eras',
  'colorectal-cancer-eras-prehab',
  'cabg-eras-prehab',
]

// ── Condition data ──────────────────────────────────────────────────────────

type Condition = {
  slug: string
  name: string
  nameEn: string
  summary: string
  coming?: boolean   // true = article not yet published
}

type Category = {
  id: string
  label: string
  labelEn: string
  conditions: Condition[]
}

const categories: Category[] = [
  {
    id: 'oncology',
    label: '腫瘤科',
    labelEn: 'Oncology',
    conditions: [
      {
        slug: 'oral-neck-cancer-rehab',
        name: '頭頸癌手術復健',
        nameEn: 'Head & Neck Cancer Rehab',
        summary: '術後吞嚥、頸肩活動度與淋巴水腫管理',
      },
      {
        slug: 'lung-cancer-rehab',
        name: '肺癌手術復健',
        nameEn: 'Lung Cancer Surgery Rehab',
        summary: '胸廓活動訓練、呼吸肌強化與體能恢復',
      },
      {
        slug: 'esophageal-cancer-rehab',
        name: '食道癌手術復健',
        nameEn: 'Esophageal Cancer Surgery Rehab',
        summary: '術後體能重建、姿勢訓練與營養管理協作',
      },
      {
        slug: 'breast-cancer-rehab',
        name: '乳癌手術復健',
        nameEn: 'Breast Cancer Surgery Rehab',
        summary: '肩關節活動度、淋巴水腫預防與體能恢復',
      },
      {
        slug: 'gynecologic-cancer-rehab',
        name: '婦癌手術復健',
        nameEn: 'Gynecologic Cancer Surgery Rehab',
        summary: '下肢淋巴水腫、骨盆底功能與癌因性疲憊管理',
      },
      {
        slug: 'prostate-cancer-rehab',
        name: '攝護腺癌手術復健',
        nameEn: 'Prostate Cancer Surgery Rehab',
        summary: '尿失禁改善、骨盆底肌訓練與體能恢復',
      },
    ],
  },
  {
    id: 'orthopedics',
    label: '骨科',
    labelEn: 'Orthopedics',
    conditions: [
      {
        slug: 'acl-reconstruction-rehab',
        name: 'ACL 重建術後復健',
        nameEn: 'ACL Reconstruction Rehab',
        summary: '分階段肌力訓練、本體感覺恢復與重返運動',
      },
      {
        slug: 'acl-meniscus-repair-rehab',
        name: 'ACL + 半月板修復術後',
        nameEn: 'ACL + Meniscus Repair Rehab',
        summary: '合併修復的延遲負重保護策略與分期進展',
      },
      {
        slug: 'pcl-reconstruction',
        name: 'PCL 重建術後復健',
        nameEn: 'PCL Reconstruction Rehab',
        summary: '後十字韌帶重建後的股四頭肌強化與步態訓練',
      },
      {
        slug: 'rotator-cuff-slap-rehab',
        name: '旋轉肌袖 / SLAP 修復術後',
        nameEn: 'Rotator Cuff & SLAP Repair Rehab',
        summary: '保護期至強化期漸進式肩關節活動與肌力恢復',
      },
      {
        slug: 'tkr-rehab',
        name: '全膝關節置換術後復健',
        nameEn: 'Total Knee Replacement Rehab',
        summary: '從急性期到重返生活的四個月完整計畫',
      },
      {
        slug: 'thr-rehab',
        name: '全髖關節置換術後復健',
        nameEn: 'Total Hip Replacement Rehab',
        summary: '髖關節保護原則、步態訓練與長期臀肌強化',
      },
      {
        slug: 'hip-fracture-rehab',
        name: '髖部骨折術後復健',
        nameEn: 'Hip Fracture Surgery Rehab',
        summary: '早期下床、肌力訓練與跌倒預防',
      },
      {
        slug: 'ankle-fracture-rehab',
        name: '踝關節骨折術後復健',
        nameEn: 'Ankle Fracture Surgery Rehab',
        summary: '負重時程、上下樓梯與恢復步態',
      },
      {
        slug: 'distal-radius-fracture-rehab',
        name: '遠端橈骨骨折術後復健',
        nameEn: 'Distal Radius Fracture Rehab',
        summary: '手腕活動、握力訓練與日常功能恢復',
      },
      {
        slug: 'achilles-repair-rehab',
        name: '阿基里斯腱修補術後復健',
        nameEn: 'Achilles Tendon Repair Rehab',
        summary: '負重時程、踝關節活動與跑步回場',
      },
      {
        slug: 'lumbar-discectomy-rehab',
        name: '椎間盤手術後復健',
        nameEn: 'Lumbar Discectomy Rehab',
        summary: '坐骨神經痛改善後的活動與工作回復時程',
      },
      {
        slug: 'lumbar-fusion-rehab',
        name: '腰椎融合術後復健',
        nameEn: 'Lumbar Fusion Rehab',
        summary: '走路、護腰使用與核心訓練完整計畫',
      },
    ],
  },
  {
    id: 'cardiovascular',
    label: '心血管科',
    labelEn: 'Cardiovascular',
    conditions: [
      {
        slug: 'cabg-ami-rehab',
        name: 'CABG / 心肌梗塞術後復健',
        nameEn: 'CABG & AMI Cardiac Rehab',
        summary: '冠狀動脈繞道術後有氧訓練、胸骨保護與風險管控',
      },
      {
        slug: 'cardiovascular-surgery',
        name: '瓣膜手術／TAVI／TAVR 術後復健',
        nameEn: 'Valve Surgery & TAVI/TAVR Rehab',
        summary: '高齡患者體力恢復、跌倒預防與運動安全',
      },
    ],
  },
]

// ── Category accent colors ──────────────────────────────────────────────────

const ACCENT: Record<string, string> = {
  oncology:       'bg-rose-50 text-rose-700 border-rose-200',
  orthopedics:    'bg-sky-50 text-sky-700 border-sky-200',
  cardiovascular: 'bg-emerald-50 text-emerald-700 border-emerald-200',
}

// ── Page ───────────────────────────────────────────────────────────────────

export default function PerioperativeRehabPage() {
  const preoperativeGuides = preoperativeSlugs.flatMap((slug) => {
    const post = getPostBySlug(slug)
    return post?.frontmatter.category === 'perioperative-rehab' ? [post] : []
  })

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(
            generateCollectionPageSchema({
              name: '手術復健',
              description: DESCRIPTION,
              url: `${BASE_URL}/perioperative-rehab`,
              specialty: 'PhysicalMedicineAndRehabilitation',
            })
          ),
        }}
      />
    <div className="min-h-screen bg-[#f5f0e8]">

      {/* ── Breadcrumbs ── */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <Breadcrumbs
          items={[
            { label: '首頁', href: '/' },
            { label: '手術復健' },
          ]}
        />
      </div>

      {/* ── Hero ── */}
      <section className="bg-neutral-950 text-white mt-4">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-20 md:py-28 text-center">
          <span className="text-xs font-semibold tracking-[0.2em] uppercase text-neutral-500">
            Perioperative Rehabilitation
          </span>
          <h1 className="mt-3 text-4xl md:text-5xl font-bold tracking-tight">
            手術復健
          </h1>
          <p className="mt-5 max-w-2xl mx-auto text-base md:text-lg text-neutral-500 leading-relaxed">
            從術前的體能與日常動作準備，到術後下床活動與功能恢復，
            依手術類型查閱復健科與物理治療衛教。
          </p>
          <div className="mt-8 h-px w-12 bg-neutral-700 mx-auto" />
        </div>
      </section>

      {/* ── Categories ── */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-20 space-y-16">
        {preoperativeGuides.length > 0 && (
          <section aria-labelledby="preoperative-guides">
            <h2 id="preoperative-guides" className="text-2xl font-bold text-neutral-950">術前 ERAS 復健</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              從預定的手術找出門診可以評估的項目、適合先練的動作，以及術後活動要交接的事項。
            </p>
            <div className="h-px bg-neutral-200 my-6" />
            <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {preoperativeGuides.map(({ slug, frontmatter }) => (
                <li key={slug} className="bg-white rounded-2xl shadow-sm p-6">
                  <h3 className="text-lg font-bold leading-snug text-neutral-900">
                    <Link
                      href={`/perioperative-rehab/${slug}`}
                      className="underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900"
                    >
                      {frontmatter.title}
                    </Link>
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-neutral-600">{frontmatter.excerpt}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {categories.map((cat) => (
          <section key={cat.id}>

            {/* Category header */}
            <div className="flex items-baseline gap-3 mb-6">
              <h2 className="text-2xl font-bold text-neutral-950">{cat.label}</h2>
              <span
                className={`text-xs font-semibold tracking-widest uppercase px-2.5 py-1 rounded-full border ${ACCENT[cat.id]}`}
              >
                {cat.labelEn}
              </span>
            </div>
            <div className="h-px bg-neutral-200 mb-8" />

            {/* Condition cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {cat.conditions.map((cond) => (
                <div
                  key={cond.slug}
                  className="bg-white rounded-2xl shadow-sm hover:shadow-md transition-shadow duration-200 p-6 flex flex-col"
                >
                  <div className="flex-1">
                    <h3 className="text-lg font-bold text-neutral-900 leading-snug">
                      {cond.name}
                    </h3>
                    <p className="mt-1 text-xs text-neutral-500 tracking-widest uppercase">
                      {cond.nameEn}
                    </p>
                    <p className="mt-3 text-sm text-neutral-600 leading-relaxed">
                      {cond.summary}
                    </p>
                  </div>

                  {cond.coming ? (
                    /* Coming-soon badge — no navigation */
                    <div className="mt-5 inline-flex items-center justify-center w-full rounded-xl bg-neutral-100 text-neutral-500 text-xs font-medium tracking-wide py-2.5 cursor-default select-none">
                      內容籌備中
                    </div>
                  ) : (
                    <Link
                      href={`/perioperative-rehab/${cond.slug}`}
                      className="mt-5 inline-flex items-center justify-center gap-1.5 w-full rounded-xl bg-neutral-950 text-white text-xs font-medium tracking-wide py-2.5 hover:bg-neutral-700 transition-colors"
                    >
                      查看復健計畫
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M5 12h14M12 5l7 7-7 7" />
                      </svg>
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* ── Disclaimer ── */}
      <div className="max-w-2xl mx-auto px-4 pb-16 text-center">
        <p className="text-xs text-neutral-500 leading-relaxed">
          本專區供就診患者與家屬參考。請與手術及復健團隊確認適合自己的活動與訓練方式。
        </p>
      </div>

    </div>
    </>
  )
}
