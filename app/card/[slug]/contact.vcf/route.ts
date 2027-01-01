import { getDoctorClinics } from '@/lib/doctor-clinics'
import { getClinicLocation } from '@/lib/locations'
import { cardLinks, cardUrl, publishedCards } from '../../cards'

export const dynamic = 'force-static'
export const dynamicParams = false

export function generateStaticParams() {
  return publishedCards.map(({ slug }) => ({ slug }))
}

function escapeText(value: string) {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')
}

// Count UTF-8 bytes, including the leading space on each continuation line.
function foldLine(line: string) {
  let result = ''
  let bytes = 0
  for (const char of line) {
    const size = Buffer.byteLength(char)
    if (bytes + size > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += size
  }
  return result
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const doctor = publishedCards.find((card) => card.slug === slug)
  if (!doctor) return new Response(null, { status: 404 })

  const phones: string[] = []
  const notes = [doctor.nameEn]
  const clinics = getDoctorClinics(doctor.slug)
  clinics.forEach(({ clinicSlug }, index) => {
    const clinic = getClinicLocation(clinicSlug)
    if (!clinic?.phoneHref) return
    if (phones.length === 0) notes.push('以下電話均為醫院總機。')
    const group = `item${index + 1}`
    const phone = clinic.phoneHref.replace(/^tel:/, '')
    phones.push(
      `${group}.TEL;TYPE=WORK,VOICE:${escapeText(phone)}`,
      `${group}.X-ABLabel:${escapeText(clinic.hospital)}總機`
    )
    // Preserve the mapping for contacts apps that drop custom labels.
    notes.push(`${clinic.hospital} ${clinic.phone}`)
  })

  const links = cardLinks(doctor.slug).flatMap(({ label, href }, index) => {
    const group = `item${clinics.length + index + 1}`
    return [`${group}.URL:${href}`, `${group}.X-ABLabel:${escapeText(label)}`]
  })
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${escapeText(doctor.name.slice(0, 1))};${escapeText(doctor.name.slice(1))};;;醫師`,
    `FN:${escapeText(doctor.name)}醫師`,
    'ORG:CAM Savant',
    `TITLE:${escapeText(doctor.title)}`,
    `URL:${cardUrl(doctor.slug)}`,
    `URL:https://camsavant.com/doctors/${doctor.slug}`,
    ...links,
    ...phones,
    `NOTE:${escapeText(notes.join('\n'))}`,
    'END:VCARD',
  ]
  return new Response(lines.map(foldLine).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/vcard; charset=utf-8',
      'Content-Disposition': `attachment; filename="${doctor.slug}.vcf"`,
      'X-Robots-Tag': 'noindex',
    },
  })
}
