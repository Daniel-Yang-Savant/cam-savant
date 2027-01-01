import { getAuthor } from '@/lib/authors'

// Explicit opt-in. Keep each published slug stable for printed and NFC cards.
export const publishedCards = [
  getAuthor('楊育愷醫師'),
]

export function cardUrl(slug: string) {
  return `https://camsavant.com/card/${slug}`
}
