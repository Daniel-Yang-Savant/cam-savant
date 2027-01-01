import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Author } from '@/lib/authors'
import { publishedCards, cardUrl } from '../cards'
import { getDoctorClinics } from '@/lib/doctor-clinics'
import { getClinicLocation } from '@/lib/locations'
import ShareCard from '../ShareCard'

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false
export function generateStaticParams() {
  return publishedCards.map(({ slug }) => ({ slug }))
}

async function cardData({ params }: Props) {
  const { slug } = await params
  const doctor = publishedCards.find(entry => entry.slug === slug)
  if (!doctor) notFound()
  const title = `${doctor.name}醫師｜電子名片 · ${doctor.nameEn}`
  return { doctor, title, url: cardUrl(slug) }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { doctor, title, url } = await cardData(props)
  const description = `${doctor.title}。儲存${doctor.name}醫師的聯絡資訊，查看醫師介紹${getDoctorClinics(doctor.slug).length ? '、門診時段與掛號連結' : ''}。`
  return {
    title: `${title} | CAM Savant`, description,
    metadataBase: new URL('/', url),
    alternates: { canonical: url },
    // Direct sharing only. The full physician profile remains the search landing page.
    robots: { index: false, follow: true },
    openGraph: {
      type: 'profile', title, description, url, siteName: 'CAM Savant', locale: 'zh_TW',
      images: [{ url: doctor.photo, width: doctor.photoWidth, height: doctor.photoHeight, alt: doctor.name }],
    },
    twitter: { card: 'summary', title, description, images: [doctor.photo] },
  }
}

const icons = {
  person: 'M14 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1 M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M19 8v6m-3-3h6',
  next: 'M4 12h16m-6-6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  open: 'M6 18 18 6M7 6h11v11',
  pin: 'M20 10c0 5.5-8 12-8 12S4 15.5 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  phone: 'M7 3H4a2 2 0 0 0-2 2c.8 9 8 16.2 17 17a2 2 0 0 0 2-2v-3.4a1 1 0 0 0-.7-1l-4-1.3a1 1 0 0 0-1 .2L13.5 16A14 14 0 0 1 8 10.5l1.6-1.8a1 1 0 0 0 .2-1L8 3.6A1 1 0 0 0 7 3Z',
}
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} /></svg>
}

function Identity({ doctor }: { doctor: Author }) {
  const focus = doctor.slug === 'yu-kai-yang'
    ? ['運動醫學', '術後復健', '超音波導引注射'].filter(s => doctor.specialties.includes(s))
    : doctor.specialties.slice(0, 2)
  return (
    <section aria-label="醫師名片">
      <div className="identity">
        <svg className="contours" viewBox="0 0 420 248" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({length: 17}, (_, i) => (
            <path key={i} d={`M${118+i*8} 285 C${250+i*6} ${215+i*3} ${212+i*6} ${62+i*3} 455 ${-18+i*5}`} />
          ))}
        </svg>
        <div className="portrait">
          <Image src={doctor.photo} alt={`${doctor.name}醫師`} width={doctor.photoWidth} height={doctor.photoHeight}
            sizes="(max-width: 550px) 34vw, 165px" priority />
        </div>
        <p className="credential">{doctor.title.split('／')[0]}</p>
        <h1>{doctor.name}<span>醫師</span></h1>
        <p className="latin" lang="en">{doctor.nameEn}</p>
        <p className="focus">
          <span>{focus.slice(0, 2).join(' ・ ')}</span>
          {focus[2] && <span>{focus[2]}</span>}
        </p>
      </div>
      <div className="actions">
        <a className="button primary" href={`/card/${doctor.slug}/contact.vcf`}><Icon name="person" />儲存聯絡人</a>
        <Link prefetch={false} href={`/doctors/${doctor.slug}`} className="button">醫師介紹<Icon name="next" /></Link>
      </div>
    </section>
  )
}

function Clinics({ doctor }: { doctor: Author }) {
  const clinics = getDoctorClinics(doctor.slug)
  if (!clinics.length) return null
  return (
    <section aria-labelledby="clinic-title" className="clinics">
      <h2 id="clinic-title">門診與掛號</h2>
      {clinics.map(record => {
        const place = getClinicLocation(record.clinicSlug)
        if (!place) return null
        const times = record.verificationStatus === 'verified' ? record.schedule : []
        return (
          <details key={place.slug}>
            <summary>
              <span>
                <strong>{place.hospital}</strong>
                <span className="times">{times.length ? times.map(t => <span key={t}>{t.replace(/\s/g, '')}</span>) : '請洽院方確認時段'}</span>
              </span>
              <Icon name="down" />
            </summary>
            <div className="visit">
              <a href={place.mapUrl} target="_blank" rel="noopener noreferrer" aria-label={`開啟${place.hospital}地圖`}>
                <Icon name="pin" />{place.address}<Icon name="open" />
              </a>
              <a href={place.phoneHref}><Icon name="phone" />院區總機 {place.phone}</a>
              <a className="button primary" href={record.bookingUrl} target="_blank" rel="noopener noreferrer" aria-label={`${place.hospital}官方掛號`}>
                {place.shortName}掛號<Icon name="open" />
              </a>
              <p>進入院方門診表後，請選擇「{doctor.name}」。</p>
            </div>
          </details>
        )
      })}
      <p className="notice">實際看診時段與名額以各院公告為準。</p>
    </section>
  )
}

export default async function CardPage(props: Props) {
  const { doctor, title, url } = await cardData(props)
  return (
    <main>
      <header>
        <Link href="/" className="wordmark" prefetch={false} aria-label="CAM Savant 首頁">
          <svg width="29" height="30" viewBox="0 0 30 30" aria-hidden="true">
            <path d="M26 6a14 14 0 1 0 0 18M23 9.5a9.5 9.5 0 1 0 0 11M19 12a5 5 0 1 0 0 6" />
            <circle cx="24.5" cy="15" r="2.6" fill="#b38245" stroke="none" />
          </svg>
          CAM SAVANT
        </Link>
        <ShareCard url={url} title={title} />
      </header>
      <div className="columns">
        <Identity doctor={doctor} />
        <Clinics doctor={doctor} />
      </div>
      <footer>
        <Link href="/" prefetch={false}>CAM Savant 首頁</Link>
        <Link prefetch={false} href={`/en/doctors/${doctor.slug}`} lang="en" hrefLang="en">English profile <Icon name="open" /></Link>
      </footer>
    </main>
  )
}
