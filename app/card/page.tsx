import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { publishedCards } from './cards'

export const metadata: Metadata = {
  title: '醫師電子名片 | CAM Savant',
  robots: { index: false, follow: true },
}

export default function CardDirectory() {
  // A temporary redirect lets the same entry point become a directory later.
  if (publishedCards.length === 1) redirect(`/card/${publishedCards[0].slug}`)
  return (
    <main className="directory">
      <Link href="/" className="wordmark">CAM SAVANT</Link>
      <h1>醫師電子名片</h1>
      {publishedCards.map(doctor => (
        <Link key={doctor.slug} href={`/card/${doctor.slug}`} className="entry">
          <Image src={doctor.photo} width={60} height={75} alt="" />
          <span><strong>{doctor.name}醫師</strong>{doctor.title}</span>
          <span aria-hidden="true">→</span>
        </Link>
      ))}
    </main>
  )
}
