import { getAuthor } from '@/lib/authors'
import { LINE_ADD_URL, LINE_READY } from '@/lib/site'

// Explicit opt-in. Keep each published slug stable for printed and NFC cards.
export const publishedCards = [
  getAuthor('楊育愷醫師'),
]

export function cardUrl(slug: string) {
  return `https://camsavant.com/card/${slug}`
}

// Each physician opts in separately. Use the same URLs on the page and in Contacts.
export function cardLinks(slug: string) {
  if (slug !== 'yu-kai-yang') return []
  return ([
    { icon: 'website', label: '個人網站', href: 'https://camsavant.com/' },
    { icon: 'line', label: '官方 LINE', href: LINE_READY ? LINE_ADD_URL : '' },
    { icon: 'instagram', label: 'Instagram', href: 'https://www.instagram.com/camsavant/' },
    { icon: 'threads', label: 'Threads', href: 'https://www.threads.com/@camsavant' },
    { icon: 'x', label: 'X', href: 'https://x.com/camsavant' },
  ] as const).filter(({ href }) => /^https:\/\/[^\s]+$/.test(href))
}
