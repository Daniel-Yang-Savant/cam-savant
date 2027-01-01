import type { ReactNode } from 'react'
import './card.css'

// A dedicated root keeps the NFC entry point free of site menus and floating tools.
export default function CardLayout({ children }: { children: ReactNode }) {
  return <html lang="zh-TW"><body>{children}</body></html>
}
