'use client'

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, apiAs, formatINR } from '@/lib/hotel-utils'
import { computeGst } from '@/lib/gst'
import { askAdminPin } from '@/lib/admin-pin'
import { printSplitInvoice } from '@/lib/print-extra'
import { getCachedUser } from './user-context'
import { toast } from '@/hooks/use-toast'
import { Loader2, Plus, Printer, Trash2, Users } from 'lucide-react'

interface Split {
  id: string
  part: number
  billNumber: string
  name: string
  phone?: string | null
  company?: string | null
  gstin?: string | null
  description: string
  taxable: number
  cgstPercent: number
  sgstPercent: number
  gstAmount: number
  total: number
  createdAt: string
}

interface BillWithSplits {
  id: string
  billNumber: string
  roomNumber?: string | null
  days: number
  billedRoomTotal: number
  foodTotal: number
  extraCharges: number
  discount: number
  cgstPercent: number
  sgstPercent: number
  actualGst: number
  corporateName?: string | null
  gstNumber?: string | null
  splits: Split[]
  booking?: { checkIn: string; checkOut?: string | null; actualCheckOut?: string | null; room?: { number: string }; guest?: { name: string; phone?: string; address?: string | null } }
}

const r2 = (n: number) => Math.round(n * 100) / 100
const blank = { name: '', phone: '', address: '', company: '', gstin: '', description: '', taxable: '' }

/**
 * Shared room: divide one room bill into separate bills (2 to 4), each with its own guest details
 * and share. The shares must add up to the bill exactly; GST is shared at the bill's rates.
 */
export function SplitBillDialog({ billId, settings, onClose }: { billId: string; settings: Record<string, string>; onClose: () => void }) {
  const [bill, setBill] = useState<BillWithSplits | null>(null)
  const [parts, setParts] = useState([{ ...blank }, { ...blank }])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let alive = true
    api<BillWithSplits>(`/api/bill-splits?billId=${billId}`)
      .then((b) => {
        if (!alive) return
        setBill(b)
        const t = r2(Math.max(0, b.billedRoomTotal + (b.foodTotal || 0) + b.extraCharges - b.discount))
        const half = r2(t / 2)
        const room = b.roomNumber || b.booking?.room?.number || ''
        const desc = `Room ${room} rent, ${b.days} night${b.days === 1 ? '' : 's'} — shared room`
        setParts([
          { ...blank, name: b.booking?.guest?.name || '', phone: b.booking?.guest?.phone || '', address: b.booking?.guest?.address || '', company: b.corporateName || '', gstin: b.gstNumber || '', description: desc, taxable: String(half) },
          { ...blank, description: desc, taxable: String(r2(t - half)) },
        ])
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Could not load the bill'))
    return () => {
      alive = false
    }
  }, [billId, reload])

  if (!bill) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Split Bill</DialogTitle>
            <DialogDescription>{error || 'Loading…'}</DialogDescription>
          </DialogHeader>
          {!error && <Loader2 className="mx-auto h-6 w-6 animate-spin text-emerald-600" />}
        </DialogContent>
      </Dialog>
    )
  }

  const taxable = r2(Math.max(0, bill.billedRoomTotal + (bill.foodTotal || 0) + bill.extraCharges - bill.discount))
  const shares = parts.map((p) => r2(parseFloat(p.taxable) || 0))
  const sum = r2(shares.reduce((s, v) => s + v, 0))
  const diff = r2(taxable - sum)
  // Preview the GST each part gets; the last part takes the rounding so it adds up to the bill's GST
  const gsts = shares.reduce<{ list: number[]; left: number }>(
    (acc, v, i) => {
      const g = i === shares.length - 1 ? acc.left : Math.min(acc.left, computeGst(v, bill.cgstPercent, bill.sgstPercent).total)
      return { list: [...acc.list, g], left: r2(acc.left - g) }
    },
    { list: [], left: r2(bill.actualGst || 0) }
  ).list
  const set = (i: number, k: keyof typeof blank, v: string) => setParts(parts.map((p, j) => (j === i ? { ...p, [k]: v } : p)))

  function equal() {
    const each = r2(taxable / parts.length)
    setParts(parts.map((p, i) => ({ ...p, taxable: String(i === parts.length - 1 ? r2(taxable - each * (parts.length - 1)) : each) })))
  }

  async function save() {
    if (parts.some((p) => !p.name.trim())) return setError('Enter the guest name on every part')
    if (shares.some((v) => v <= 0)) return setError('Every part needs an amount')
    if (Math.abs(diff) > 0.01) return setError(`The parts must add up to ${formatINR(taxable)} (difference ${formatINR(diff)})`)
    setSaving(true)
    setError('')
    try {
      await apiAs('/api/bill-splits', getCachedUser(), {
        method: 'POST',
        body: JSON.stringify({ billId, parts: parts.map((p, i) => ({ ...p, taxable: shares[i] })) }),
      })
      toast({ variant: 'success', title: 'Bill split', description: `${parts.length} separate bills made` })
      setReload((n) => n + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not split')
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    const pin = await askAdminPin(`Remove the split of bill ${bill?.billNumber}? The separate bills will no longer be valid. Enter the Admin PIN.`)
    if (!pin) return
    try {
      await apiAs(`/api/bill-splits?billId=${billId}`, getCachedUser(), { method: 'DELETE', adminPin: pin })
      toast({ title: 'Split removed' })
      setReload((n) => n + 1)
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not removed', description: e instanceof Error ? e.message : '' })
    }
  }

  const isGst = (bill.actualGst || 0) > 0

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-600" /> Split Bill — Shared Room {bill.roomNumber || bill.booking?.room?.number}
          </DialogTitle>
          <DialogDescription>
            {isGst ? `Invoice ${bill.billNumber}` : 'Estimate'} · {formatINR(taxable)} before GST{isGst ? ` + GST ${formatINR(bill.actualGst)}` : ''}. Payments and dues stay on the room bill.
          </DialogDescription>
        </DialogHeader>

        {bill.splits.length > 0 ? (
          <div className="space-y-3">
            {bill.splits.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    Part {s.part}: {s.name} {isGst && <span className="text-xs font-normal text-muted-foreground">· {s.billNumber}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatINR(s.taxable)}
                    {s.gstAmount > 0 ? ` + GST ${formatINR(s.gstAmount)}` : ''} = <b>{formatINR(s.total)}</b>
                    {s.company ? ` · ${s.company}` : ''}
                    {s.gstin ? ` · GSTIN ${s.gstin}` : ''}
                  </p>
                </div>
                <Button size="sm" className="gap-1 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => printSplitInvoice(s, bill, settings)}>
                  <Printer className="h-3.5 w-3.5" /> Print
                </Button>
              </div>
            ))}
            <Button variant="outline" className="w-full gap-1 text-red-600" onClick={remove}>
              <Trash2 className="h-4 w-4" /> Remove split (Admin PIN)
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {parts.map((p, i) => (
              <div key={i} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Bill {i + 1}</p>
                  {parts.length > 2 && (
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" aria-label="Remove part" onClick={() => setParts(parts.filter((_, j) => j !== i))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Input aria-label={`Guest name ${i + 1}`} placeholder="Guest name *" value={p.name} onChange={(e) => set(i, 'name', e.target.value)} />
                  <Input aria-label={`Phone ${i + 1}`} placeholder="Phone" value={p.phone} onChange={(e) => set(i, 'phone', e.target.value)} />
                  <Input aria-label={`Amount ${i + 1}`} type="number" min="0" placeholder="Amount before GST" value={p.taxable} onChange={(e) => set(i, 'taxable', e.target.value)} />
                  <Input aria-label={`Company ${i + 1}`} placeholder="Company" value={p.company} onChange={(e) => set(i, 'company', e.target.value)} />
                  <Input aria-label={`GSTIN ${i + 1}`} placeholder="GSTIN" value={p.gstin} onChange={(e) => set(i, 'gstin', e.target.value.toUpperCase())} />
                  <Input aria-label={`Address ${i + 1}`} placeholder="Address" value={p.address} onChange={(e) => set(i, 'address', e.target.value)} />
                  <Input aria-label={`Description ${i + 1}`} className="sm:col-span-3" placeholder="Line on the bill" value={p.description} onChange={(e) => set(i, 'description', e.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatINR(shares[i])}
                  {isGst ? ` + GST ${formatINR(gsts[i])}` : ''} = <b>{formatINR(r2(shares[i] + gsts[i]))}</b>
                </p>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={equal}>
                Split equally
              </Button>
              {parts.length < 4 && (
                <Button variant="outline" size="sm" className="gap-1" onClick={() => setParts([...parts, { ...blank, description: parts[0].description, taxable: '0' }])}>
                  <Plus className="h-3.5 w-3.5" /> Add guest
                </Button>
              )}
            </div>
            <div className={`rounded-lg p-2 text-xs ${Math.abs(diff) > 0.01 ? 'bg-red-50 text-red-700 dark:bg-red-950/40' : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>
              Parts total {formatINR(sum)} of {formatINR(taxable)}
              {Math.abs(diff) > 0.01 ? ` · ${diff > 0 ? `${formatINR(diff)} still to share` : `${formatINR(-diff)} too much`}` : ' · adds up'}
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving} onClick={save}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Make {parts.length} separate bills
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
