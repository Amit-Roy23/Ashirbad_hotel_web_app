'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, formatDate } from '@/lib/hotel-utils'
import { onWelcome, welcomeText, type WelcomeInfo } from '@/lib/welcome'
import { printHtml } from '@/lib/print-extra'
import { IdScanPicker, uploadIdImages, type IdImage } from './id-scan'
import { toast } from 'sonner'
import { Copy, MessageCircle, Printer, PartyPopper, Loader2 } from 'lucide-react'

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
}

/** Shows the welcome message after every check-in (mounted once on the page) */
export function WelcomeHost() {
  const [info, setInfo] = useState<WelcomeInfo | null>(null)
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [images, setImages] = useState<IdImage[]>([])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(0)

  useEffect(
    () =>
      onWelcome((w) => {
        setInfo(w)
        setImages([])
        setSaved(0)
        if (w.idPhotos === undefined) {
          api<unknown[]>(`/api/guest-documents?bookingId=${encodeURIComponent(w.bookingId)}`)
            .then((d) => setInfo((cur) => (cur && cur.bookingId === w.bookingId ? { ...cur, idPhotos: Array.isArray(d) ? d.length : 0 } : cur)))
            .catch(() => {})
        }
        api<Record<string, string>>('/api/settings')
          .then((s) => setSettings(s || {}))
          .catch(() => {})
      }),
    []
  )

  if (!info) return null
  const hotel = settings.hotelName || 'our hotel'
  const text = welcomeText(settings.welcomeMessage, {
    hotel,
    name: info.guestName,
    room: info.roomNumber,
    checkout: info.checkOut ? formatDate(info.checkOut) : '-',
    phone: settings.hotelPhone || '',
  })
  const digits = String(info.phone || '').replace(/\D/g, '')
  const waPhone = digits.length === 10 ? `91${digits}` : digits
  const needsId = (info.idPhotos || 0) === 0 && saved === 0

  async function saveIds() {
    if (!info || images.length === 0) return
    setSaving(true)
    try {
      await uploadIdImages(info.bookingId, info.guestId, images)
      setSaved(images.length)
      setImages([])
      toast.success('ID photo saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the ID photo')
    } finally {
      setSaving(false)
    }
  }

  function print() {
    printHtml(
      `<!doctype html><html><head><meta charset="utf-8"><title>Welcome - Room ${esc(info!.roomNumber)}</title></head><body><div style="max-width:420px;margin:40px auto;text-align:center;font-family:Georgia,serif">
        <h1 style="margin:0 0 4px">${esc(hotel)}</h1>
        <p style="margin:0 0 24px;color:#666">${esc(settings.hotelAddress || '')}</p>
        <h2 style="margin:0 0 16px">Welcome, ${esc(info!.guestName)}</h2>
        <p style="font-size:15px;line-height:1.6">${esc(text)}</p>
        <p style="font-size:28px;margin:24px 0 0"><b>Room ${esc(info!.roomNumber)}</b></p>
      </div></body></html>`
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && setInfo(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PartyPopper className="h-5 w-5 text-amber-600" /> Checked in - Room {info.roomNumber}
          </DialogTitle>
          <DialogDescription>Share this welcome message with the guest.</DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border bg-amber-50 p-4 text-sm leading-relaxed text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" data-testid="welcome-text">
          {text}
        </div>
        {needsId && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-xs font-medium">Scan guest ID (optional)</p>
            <IdScanPicker images={images} onChange={setImages} compact />
            {images.length > 0 && (
              <Button size="sm" onClick={saveIds} disabled={saving} className="h-8 text-xs">
                {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Save ID photo{images.length > 1 ? 's' : ''}
              </Button>
            )}
          </div>
        )}
        {saved > 0 && <p className="text-xs text-emerald-700">{saved} ID photo{saved > 1 ? 's' : ''} saved with this stay.</p>}
        <DialogFooter className="flex-wrap gap-2 sm:justify-start">
          {waPhone && (
            <Button asChild size="sm" className="bg-emerald-600 hover:bg-emerald-700">
              <a href={`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
                <MessageCircle className="mr-1 h-4 w-4" /> WhatsApp
              </a>
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              navigator.clipboard
                ?.writeText(text)
                .then(() => toast.success('Copied'))
                .catch(() => toast.error('Could not copy'))
            }
          >
            <Copy className="mr-1 h-4 w-4" /> Copy
          </Button>
          <Button size="sm" variant="outline" onClick={print}>
            <Printer className="mr-1 h-4 w-4" /> Print
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setInfo(null)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
