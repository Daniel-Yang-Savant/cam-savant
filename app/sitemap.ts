import {
  getPublicPosts,
  getIndexableTags,
  getPostsByTag,
  getPostsByCategory,
} from '@/lib/posts'
import { TEAM } from '@/lib/authors'
import { DOCTOR_CLINICS, getClinicDoctors, getDoctorClinics, type DoctorClinic } from '@/lib/doctor-clinics'
import {
  EXERCISE_GUIDE_MODULES,
  getExerciseGuideCollectionModifiedDate,
  getExerciseGuideDates,
  isExerciseGuideIndexable,
} from '@/lib/exercise-guides'
import { CLINIC_LOCATIONS } from '@/lib/locations'
import { RESOURCE_UPDATED_AT } from '@/lib/rehab-resources'
import { COUNTY_RESOURCE_PAGES } from '@/lib/rehab-resources/counties'
import { MetadataRoute } from 'next'

const BASE_URL = 'https://camsavant.com'

/** 內容幾乎不變的頁面用固定日期（避免每次部署都宣稱有更新，Google 會不信任 lastmod） */
const STATIC_PAGE_DATE = new Date('2026-07-18')
// Base revision for the team information, including profiles without clinic cards.
const TEAM_PAGE_DATE = new Date('2026-09-07')
const ENGLISH_SITE_DATE = new Date('2026-08-01')

function clinicPageDate(records: DoctorClinic[]): Date {
  const checks = records.flatMap(({ checkedAt }) => checkedAt ? [Date.parse(checkedAt)] : [])
  return new Date(Math.max(TEAM_PAGE_DATE.getTime(), ...checks))
}

function languageAlternates(zhPath: string, enPath = `/en${zhPath === '/' ? '' : zhPath}`) {
  return {
    languages: {
      'zh-TW': `${BASE_URL}${zhPath === '/' ? '' : zhPath}`,
      en: `${BASE_URL}${enPath}`,
      'x-default': `${BASE_URL}${zhPath === '/' ? '' : zhPath}`,
    },
  }
}

/** 取一組文章中最新的日期（lastModified 優先，其次 date） */
function latestDate(posts: { frontmatter: { date: string; lastModified?: string } }[]): Date {
  const times = posts.map((p) =>
    new Date(p.frontmatter.lastModified ?? p.frontmatter.date).getTime()
  )
  return times.length > 0 ? new Date(Math.max(...times)) : STATIC_PAGE_DATE
}

export default function sitemap(): MetadataRoute.Sitemap {
  const posts = getPublicPosts()
  const tags = getIndexableTags()
  const homepagePosts = posts.filter((post) =>
    ['rehabilitation-medicine', 'sports-medicine'].includes(post.frontmatter.category)
  )

  const postEntries: MetadataRoute.Sitemap = posts.map((post) => ({
    url: `${BASE_URL}/posts/${post.slug}`,
    lastModified: new Date(post.frontmatter.lastModified ?? post.frontmatter.date),
    changeFrequency: 'monthly' as const,
    priority: 0.8,
  }))

  const exerciseGuideEntries: MetadataRoute.Sitemap = EXERCISE_GUIDE_MODULES.filter(isExerciseGuideIndexable).map((guide) => ({
    url: `${BASE_URL}/exercise-guides/${guide.id}`,
    lastModified: new Date(getExerciseGuideDates(guide).modifiedDate),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }))

  // 標籤頁：以該標籤下最新文章的日期為準
  const tagEntries: MetadataRoute.Sitemap = tags.map(({ tag }) => ({
    url: `${BASE_URL}/tags/${encodeURIComponent(tag)}`,
    lastModified: latestDate(getPostsByTag(tag)),
    changeFrequency: 'weekly' as const,
    priority: 0.5,
  }))

  // 分類頁：以該分類下最新文章的日期為準
  const categoryPage = (path: string, category: string): MetadataRoute.Sitemap[number] => ({
    url: `${BASE_URL}/${path}`,
    lastModified: latestDate(getPostsByCategory(category)),
    changeFrequency: 'weekly' as const,
    priority: 0.9,
  })

  const doctorEntries: MetadataRoute.Sitemap = TEAM.flatMap((doctor) => {
    const zhPath = `/doctors/${doctor.slug}`
    const enPath = `/en/doctors/${doctor.slug}`
    const alternates = languageAlternates(zhPath, enPath)
    const lastModified = clinicPageDate(getDoctorClinics(doctor.slug))
    return [
      { url: `${BASE_URL}${zhPath}`, lastModified, changeFrequency: 'monthly' as const, priority: 0.7, alternates },
      { url: `${BASE_URL}${enPath}`, lastModified, changeFrequency: 'monthly' as const, priority: 0.7, alternates },
    ]
  })

  const locationEntries: MetadataRoute.Sitemap = CLINIC_LOCATIONS.flatMap((location) => {
    const zhPath = `/locations/${location.slug}`
    const enPath = `/en/locations/${location.slug}`
    const alternates = languageAlternates(zhPath, enPath)
    const lastModified = clinicPageDate(getClinicDoctors(location.slug))
    return [
      { url: `${BASE_URL}${zhPath}`, lastModified, changeFrequency: 'monthly' as const, priority: 0.8, alternates },
      { url: `${BASE_URL}${enPath}`, lastModified, changeFrequency: 'monthly' as const, priority: 0.8, alternates },
    ]
  })

  const staticPages: MetadataRoute.Sitemap = [
    {
      url: BASE_URL,
      lastModified: latestDate(homepagePosts), // 首頁隨復健與運動傷害最新文章更新
      changeFrequency: 'weekly' as const,
      priority: 1.0,
      alternates: languageAlternates('/'),
    },
    {
      url: `${BASE_URL}/en`,
      lastModified: ENGLISH_SITE_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.9,
      alternates: languageAlternates('/'),
    },
    {
      url: `${BASE_URL}/about`,
      lastModified: TEAM_PAGE_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
      alternates: languageAlternates('/about'),
    },
    {
      url: `${BASE_URL}/en/about`,
      lastModified: TEAM_PAGE_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
      alternates: languageAlternates('/about'),
    },
    {
      url: `${BASE_URL}/locations`,
      lastModified: clinicPageDate(DOCTOR_CLINICS),
      changeFrequency: 'monthly' as const,
      priority: 0.8,
      alternates: languageAlternates('/locations'),
    },
    {
      url: `${BASE_URL}/en/locations`,
      lastModified: clinicPageDate(DOCTOR_CLINICS),
      changeFrequency: 'monthly' as const,
      priority: 0.8,
      alternates: languageAlternates('/locations'),
    },
    {
      url: `${BASE_URL}/contact/wen-wei-lai`,
      lastModified: clinicPageDate(getDoctorClinics('wen-wei-lai')),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
      alternates: languageAlternates('/contact/wen-wei-lai'),
    },
    {
      url: `${BASE_URL}/en/contact/wen-wei-lai`,
      lastModified: clinicPageDate(getDoctorClinics('wen-wei-lai')),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
      alternates: languageAlternates('/contact/wen-wei-lai'),
    },
    {
      url: `${BASE_URL}/posts`,
      lastModified: latestDate(posts),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/exercise-guides`,
      lastModified: new Date(getExerciseGuideCollectionModifiedDate(EXERCISE_GUIDE_MODULES)),
      changeFrequency: 'monthly' as const,
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/rehab-resources`,
      lastModified: new Date(RESOURCE_UPDATED_AT),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    },
    ...COUNTY_RESOURCE_PAGES.map((county) => ({
      url: `${BASE_URL}/rehab-resources/${county.slug}`,
      lastModified: new Date(RESOURCE_UPDATED_AT),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
    categoryPage('sports-medicine', 'sports-medicine'),
    categoryPage('weekly-picks', 'weekly-picks'),
    categoryPage('rehabilitation-medicine', 'rehabilitation-medicine'),
    categoryPage('functional-medicine', 'functional-medicine'),
    {
      url: `${BASE_URL}/functional-medicine/supplement-recommender`,
      lastModified: STATIC_PAGE_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    },
    categoryPage('fsm', 'fsm'),
    // /perioperative-rehab 為存取保護頁（middleware 會 redirect），不列入 sitemap
  ]

  return [
    ...staticPages,
    ...exerciseGuideEntries,
    ...locationEntries,
    ...doctorEntries,
    ...postEntries,
    ...tagEntries,
  ]
}
