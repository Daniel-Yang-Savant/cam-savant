import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Author } from '@/lib/authors'
import { publishedCards, cardLinks, cardUrl } from '../cards'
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

// Brand paths from Simple Icons, served inline without third-party scripts.
const socialIcons = {
  line: 'M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314',
  instagram: 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077',
  threads: 'M18.263 11.097c-.03-3.486-1.92-5.586-5.111-5.586-2.13 0-3.922.963-4.863 2.499l2.062 1.438c.535-.843 1.272-1.543 2.628-1.543 1.528 0 2.318.85 2.544 2.431a15 15 0 0 0-2.236-.173c-4.125 0-6.068 1.867-6.068 4.336s1.943 3.99 4.804 3.99c3.139 0 5.013-2.115 5.781-4.735.798.361 1.348 1.204 1.348 2.47 0 3.387-3.907 5.232-7.22 5.232-4.885 0-8.077-3.207-8.077-8.424 0-6.392 4.223-10.487 9.9-10.487 3.808 0 5.69 1.671 6.97 3.914l2.108-1.475C21.44 2.078 18.331 0 13.663 0 6.227 0 1.168 5.277 1.168 12.934c0 7 4.953 11.066 10.856 11.066 4.878 0 9.809-2.846 9.809-7.716 0-2.545-1.46-4.231-3.569-5.187m-6.33 4.855c-1.077 0-2.026-.512-2.026-1.453 0-1.483 1.822-1.934 3.606-1.934.678 0 1.34.045 1.927.173-.422 1.927-1.671 3.215-3.508 3.214Z',
  x: 'M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z',
  website: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2a16 16 0 0 1 0 20 16 16 0 0 1 0-20Z',
}

function SocialLinks({ slug }: { slug: string }) {
  const links = cardLinks(slug)
  if (!links.length) return null
  return (
    <nav className="social" aria-label="個人網站與社群">
      {links.map(({ icon, label, href }) => (
        <a key={icon} href={href} target="_blank" rel="noopener noreferrer">
          <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
            <path className={icon === 'website' ? undefined : 'brand'} d={socialIcons[icon]} />
          </svg>
          {label}
        </a>
      ))}
    </nav>
  )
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
      <SocialLinks slug={doctor.slug} />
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
