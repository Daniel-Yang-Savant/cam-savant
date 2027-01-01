'use client'

import { QRCodeSVG } from 'qrcode.react'
import { useRef, useState } from 'react'

export default function ShareCard({ url, title }: { url: string; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [feedback, setFeedback] = useState('')
  const [canShare, setCanShare] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('已複製名片網址')
    } catch {
      setFeedback('請長按上方網址來複製')
    }
  }

  async function share() {
    try {
      await navigator.share({ title, url })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
      setFeedback('無法開啟分享選單，請複製網址')
    }
  }

  return (
    <>
      <button className="share" aria-haspopup="dialog" onClick={() => {
        setFeedback('')
        setCanShare(typeof navigator.share === 'function')
        dialog.current?.showModal()
      }}>
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
          <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4M14 18v3h3M21 14h.1M21 21h.1" />
        </svg>
        分享名片
      </button>
      <dialog ref={dialog} aria-labelledby="share-title" onClick={event => {
        if (event.target === dialog.current) dialog.current?.close()
      }}>
        <div className="sheet">
          <button className="close" aria-label="關閉" onClick={() => dialog.current?.close()}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6" /></svg>
          </button>
          <h2 id="share-title">分享名片</h2>
          <p>請對方用手機相機掃描</p>
          <QRCodeSVG value={url} title={`${title} QR Code`} size={222} level="M" marginSize={4} fgColor="#103d3b" />
          <p className="url">{url}</p>
          <div className="share-buttons">
            <button className="button primary" onClick={copy}>複製網址</button>
            {canShare && <button className="button" onClick={share}>更多分享</button>}
          </div>
          <p role="status">{feedback}</p>
        </div>
      </dialog>
    </>
  )
}
