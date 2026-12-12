'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, apiAs, formatDateTime } from '@/lib/hotel-utils'
import { getCachedUser } from './user-context'
import { Camera, ImagePlus, Loader2, X } from 'lucide-react'

export interface IdImage {
  label: string
  data: string // JPEG data URL
}

/** Shrink a photo of an ID card to a sharp but small JPEG (longest side 1400px) */
export function compressImage(file: File, maxSide = 1400, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Choose a photo (JPG or PNG)'))
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('Could not read the photo'))
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', quality))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read the photo'))
    }
    img.src = url
  })
}

/** Save scanned ID photos against a booking (and its guest) */
export async function uploadIdImages(bookingId: string, guestId: string | null | undefined, images: IdImage[]) {
  for (const im of images) {
    await apiAs('/api/guest-documents', getCachedUser(), {
      method: 'POST',
      body: JSON.stringify({ bookingId, guestId: guestId || undefined, label: im.label, data: im.data }),
    })
  }
}

const MAX = 3

/** Optional ID scan: take a photo with the camera (phone / tablet) or upload one; up to 3 photos */
export function IdScanPicker({ images, onChange, compact = false }: { images: IdImage[]; onChange: (v: IdImage[]) => void; compact?: boolean }) {
  const camRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function add(files: FileList | null) {
    if (!files || files.length === 0) return
    setBusy(true)
    setError('')
    try {
      const next = [...images]
      for (const f of Array.from(files)) {
        if (next.length >= MAX) break
        next.push({ label: next.length === 0 ? 'ID front' : next.length === 1 ? 'ID back' : `ID photo ${next.length + 1}`, data: await compressImage(f) })
      }
      onChange(next)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the photo')
    } finally {
      setBusy(false)
      if (camRef.current) camRef.current.value = ''
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => add(e.target.files)} aria-label="Take ID photo" />
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => add(e.target.files)} aria-label="Upload ID photo" />
        <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy || images.length >= MAX} onClick={() => camRef.current?.click()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />} Scan ID
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy || images.length >= MAX} onClick={() => fileRef.current?.click()}>
          <ImagePlus className="h-3.5 w-3.5" /> Upload
        </Button>
        {!compact && <span className="text-[10px] text-muted-foreground">Optional · front and back · up to {MAX} photos</span>}
      </div>
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((im, i) => (
            <div key={i} className="relative">
              <img src={im.data} alt={im.label} className="h-16 w-24 rounded border object-cover" />
              <button
                type="button"
                aria-label={`Remove ${im.label}`}
                className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 p-0.5 text-white"
                onClick={() => onChange(images.filter((_, j) => j !== i))}
              >
                <X className="h-3 w-3" />
              </button>
              <p className="text-center text-[9px] text-muted-foreground">{im.label}</p>
            </div>
          ))}
        </div>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}

interface Doc {
  id: string
  label: string
  data: string
  createdAt: string
  createdBy?: string | null
}

/** ID photos saved for a stay, with a full-size view */
export function IdPhotos({ bookingId }: { bookingId: string }) {
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [open, setOpen] = useState<Doc | null>(null)

  useEffect(() => {
    let alive = true
    api<Doc[]>(`/api/guest-documents?bookingId=${encodeURIComponent(bookingId)}`)
      .then((d) => alive && setDocs(Array.isArray(d) ? d : []))
      .catch(() => alive && setDocs([]))
    return () => {
      alive = false
    }
  }, [bookingId])

  if (!docs || docs.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2">
      {docs.map((d) => (
        <button key={d.id} type="button" onClick={() => setOpen(d)} className="text-left" aria-label={`View ${d.label}`}>
          <img src={d.data} alt={d.label} className="h-14 w-20 rounded border object-cover" />
          <p className="text-[9px] text-muted-foreground">{d.label}</p>
        </button>
      ))}
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{open.label}</DialogTitle>
              <DialogDescription>
                Scanned {formatDateTime(open.createdAt)}
                {open.createdBy ? ` by ${open.createdBy}` : ''}
              </DialogDescription>
            </DialogHeader>
              <img src={open.data} alt={open.label} className="max-h-[70dvh] w-full rounded object-contain" />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
