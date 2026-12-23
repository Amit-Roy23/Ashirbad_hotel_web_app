'use client'

import { useEffect, useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, apiAs, formatDate, formatDateTime, formatINR, matchesSearch, sanitizePhone } from '@/lib/hotel-utils'
import { computeGst, gstPairFromSettings } from '@/lib/gst'
import { askAdminPin } from '@/lib/admin-pin'
import { printExtraBill } from '@/lib/print-extra'
import { GstPicker } from './gst-picker'
import { getCachedUser } from './user-context'
import { toast } from '@/hooks/use-toast'
import { Ban, Loader2, Plus, Printer, Search, Trash2, Wallet } from 'lucide-react'

interface Item {
  description: string
  qty: number
  rate: number
  amount: number
  addedAt?: string
}

export interface ExtraBill {
  id: string
  billNumber: string
  withGst: boolean
  customerName: string
  phone?: string | null
  address?: string | null
  company?: string | null
  gstin?: string | null
  roomNumber?: string | null
  items: Item[]
  subtotal: number
  discount: number
  cgstPercent: number
  sgstPercent: number
  gstAmount: number
  grandTotal: number
  paid: number
  balance: number
  status: 'ACTIVE' | 'CANCELLED'
  notes?: string | null
  cancelReason?: string | null
  createdBy?: string | null
  createdAt: string
  payments: { id: string; date: string; kind: string; method: string; amount: number; note?: string | null; createdBy?: string | null }[]
}

const MODES: [string, string][] = [
  ['CASH', 'Cash'],
  ['UPI', 'UPI'],
  ['CARD', 'Card'],
  ['BANK', 'Bank'],
]
const r2 = (n: number) => Math.round(n * 100) / 100

/** Bills outside the checkout bill: laundry, damage, extra bed, transport, walk-in services */
export function ExtraBillsPanel({ refreshKey = 0, onDataChanged }: { refreshKey?: number; onDataChanged?: () => void }) {
  const [bills, setBills] = useState<ExtraBill[] | null>(null)
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [paying, setPaying] = useState<ExtraBill | null>(null)
  const [viewing, setViewing] = useState<ExtraBill | null>(null)
  const [charging, setCharging] = useState<ExtraBill | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([api<ExtraBill[]>('/api/extra-bills'), api<Record<string, string>>('/api/settings')])
      .then(([b, s]) => {
        if (!alive) return
        setBills(b)
        setSettings(s)
      })
      .catch(() => alive && setBills([]))
    return () => {
      alive = false
    }
  }, [refreshKey, reload])

  const shown = useMemo(
    () => (bills || []).filter((b) => matchesSearch(search, [b.customerName, b.company, b.roomNumber, b.withGst ? b.billNumber : '', ...b.items.map((i) => i.description)], [b.phone])),
    [bills, search]
  )
  const active = (bills || []).filter((b) => b.status === 'ACTIVE')
  const totals = {
    billed: r2(active.reduce((s, b) => s + b.grandTotal, 0)),
    received: r2(active.reduce((s, b) => s + b.paid, 0)),
    due: r2(active.reduce((s, b) => s + b.balance, 0)),
    gst: r2(active.reduce((s, b) => s + b.gstAmount, 0)),
  }

  function changed() {
    setReload((n) => n + 1)
    onDataChanged?.()
  }

  async function cancel(b: ExtraBill) {
    const reason = window.prompt(`Why cancel the bill for ${b.customerName} (${formatINR(b.grandTotal)})?`)
    if (!reason || !reason.trim()) return
    const pin = await askAdminPin(
      `Cancel bill for ${b.customerName} · ${formatINR(b.grandTotal)}${b.paid > 0 ? `. ${formatINR(b.paid)} received will be recorded as refunded (cash).` : ''} Enter the Admin PIN.`
    )
    if (!pin) return
    try {
      await apiAs('/api/extra-bills', getCachedUser(), { method: 'POST', adminPin: pin, body: JSON.stringify({ action: 'cancel', id: b.id, reason: reason.trim(), refundMethod: 'CASH' }) })
      toast({ variant: 'success', title: 'Bill cancelled' })
      setViewing(null)
      changed()
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not cancelled', description: e instanceof Error ? e.message : '' })
    }
  }

  if (!bills) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Extra bills total', formatINR(totals.billed), `${active.length} bill(s)`],
          ['Received', formatINR(totals.received), 'in Accounts on the day paid'],
          ['Due', formatINR(totals.due), 'still to collect'],
          ['GST on extra bills', formatINR(totals.gst), 'CGST + SGST'],
        ].map(([l, v, sub], i) => (
          <Card key={l}>
            <CardContent className="p-3">
              <p className="text-[11px] text-muted-foreground">{l}</p>
              <p className={`text-lg font-bold ${i === 2 && totals.due > 0 ? 'text-red-600' : ''}`}>{v}</p>
              <p className="text-[10px] text-muted-foreground">{sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Name, phone (5+ digits), room, item…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Button className="gap-1 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> New Extra Bill
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Bill</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Items</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Due</TableHead>
                  <TableHead className="w-32" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                      No extra bills yet.
                    </TableCell>
                  </TableRow>
                )}
                {shown.map((b) => (
                  <TableRow key={b.id} className={b.status === 'CANCELLED' ? 'opacity-60' : ''}>
                    <TableCell className="whitespace-nowrap text-xs">{formatDate(b.createdAt)}</TableCell>
                    <TableCell className="text-xs">
                      {b.withGst ? <b>{b.billNumber}</b> : <span className="text-muted-foreground">Estimate</span>}
                      <div className="flex gap-1 pt-0.5">
                        <Badge variant="outline" className="text-[10px]">
                          {b.withGst ? 'GST' : 'No GST'}
                        </Badge>
                        {b.status === 'CANCELLED' && <Badge variant="destructive" className="text-[10px]">Cancelled</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-semibold">{b.customerName}</div>
                      <div className="text-muted-foreground">
                        {[b.phone, b.roomNumber ? `Room ${b.roomNumber}` : '', b.company].filter(Boolean).join(' · ')}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground">{b.items.map((i) => i.description).join(', ')}</TableCell>
                    <TableCell className="text-right text-sm font-semibold">{formatINR(b.grandTotal)}</TableCell>
                    <TableCell className={`text-right text-sm font-semibold ${b.balance > 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {b.status === 'CANCELLED' ? '—' : b.balance > 0 ? formatINR(b.balance) : 'Paid'}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {b.status === 'ACTIVE' && b.balance > 0 && (
                          <Button size="sm" className="h-7 gap-1 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700" onClick={() => setPaying(b)}>
                            <Wallet className="h-3 w-3" /> Collect
                          </Button>
                        )}
                        {b.status === 'ACTIVE' && (
                          <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" title="Add more charges to this bill" onClick={() => setCharging(b)}>
                            <Plus className="h-3 w-3" /> Add
                          </Button>
                        )}
                        <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Details and print" title="Details / print" onClick={() => setViewing(b)}>
                          <Printer className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {creating && (
        <ExtraBillDialog
          settings={settings}
          onClose={() => setCreating(false)}
          onSaved={(b) => {
            setCreating(false)
            changed()
            setViewing(b)
          }}
        />
      )}
      {paying && (
        <ExtraPaymentDialog
          bill={paying}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null)
            changed()
          }}
        />
      )}
      {charging && (
        <ExtraChargeDialog
          bill={charging}
          onClose={() => setCharging(null)}
          onSaved={(b) => {
            setCharging(null)
            changed()
            setViewing(b)
          }}
        />
      )}
      {viewing && (
        <Dialog open onOpenChange={(o) => !o && setViewing(null)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{viewing.withGst ? `Invoice ${viewing.billNumber}` : 'Estimate'}</DialogTitle>
              <DialogDescription>
                {viewing.customerName} · {formatDateTime(viewing.createdAt)}
                {viewing.status === 'CANCELLED' ? ` · Cancelled: ${viewing.cancelReason || ''}` : ''}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
              {viewing.items.map((it, i) => (
                <div key={i} className="flex justify-between gap-2">
                  <span>
                    {it.description} <span className="text-xs text-muted-foreground">× {it.qty} @ {formatINR(it.rate)}</span>
                    {it.addedAt && <span className="ml-1 text-[10px] text-amber-700 dark:text-amber-400">added {formatDate(it.addedAt)}</span>}
                  </span>
                  <span>{formatINR(it.amount)}</span>
                </div>
              ))}
              {viewing.discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span>−{formatINR(viewing.discount)}</span>
                </div>
              )}
              {viewing.gstAmount > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    CGST {viewing.cgstPercent}% + SGST {viewing.sgstPercent}%
                  </span>
                  <span>{formatINR(viewing.gstAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t pt-1 font-bold">
                <span>Total</span>
                <span>{formatINR(viewing.grandTotal)}</span>
              </div>
            </div>
            <div className="rounded-lg border p-3 text-xs">
              <p className="mb-1 font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Payment history</p>
              {viewing.payments.length === 0 ? (
                <p className="text-muted-foreground">Nothing received yet.</p>
              ) : (
                viewing.payments.map((p) => (
                  <div key={p.id} className="flex justify-between">
                    <span className="text-muted-foreground">
                      {formatDateTime(p.date)} · {p.kind === 'REFUND' ? 'Refund' : 'Payment'} · {p.method}
                    </span>
                    <span className={p.amount < 0 ? 'text-red-600' : 'font-semibold'}>{p.amount < 0 ? `−${formatINR(-p.amount)}` : formatINR(p.amount)}</span>
                  </div>
                ))
              )}
              <div className="mt-1 flex justify-between border-t pt-1 font-semibold">
                <span>Balance</span>
                <span className={viewing.balance > 0 ? 'text-red-600' : 'text-emerald-700'}>{formatINR(viewing.balance)}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button className="flex-1 gap-1 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => printExtraBill(viewing, settings)}>
                <Printer className="h-4 w-4" /> Print {viewing.withGst ? 'GST copy' : 'estimate'}
              </Button>
              {viewing.status === 'ACTIVE' && (
                <Button variant="outline" className="gap-1" onClick={() => setCharging(viewing)}>
                  <Plus className="h-4 w-4" /> Add Charge
                </Button>
              )}
              {viewing.status === 'ACTIVE' && viewing.balance > 0 && (
                <Button variant="outline" className="gap-1" onClick={() => setPaying(viewing)}>
                  <Wallet className="h-4 w-4" /> Collect
                </Button>
              )}
              {viewing.status === 'ACTIVE' && (
                <Button variant="outline" className="gap-1 text-red-600" onClick={() => cancel(viewing)}>
                  <Ban className="h-4 w-4" /> Cancel bill
                </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

interface ActiveStay {
  id: string
  room: { number: string }
  guest: { name: string; phone: string; address?: string | null; company?: string | null; gst?: string | null }
}

function ExtraBillDialog({ settings, onClose, onSaved }: { settings: Record<string, string>; onClose: () => void; onSaved: (b: ExtraBill) => void }) {
  const lodgingOn = settings.lodgingGstEnabled !== 'false'
  const [stays, setStays] = useState<ActiveStay[]>([])
  const [stayId, setStayId] = useState('NONE')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [company, setCompany] = useState('')
  const [gstin, setGstin] = useState('')
  const [roomNumber, setRoomNumber] = useState('')
  const [items, setItems] = useState([{ description: '', qty: '1', rate: '' }])
  const [discount, setDiscount] = useState('')
  const [withGst, setWithGst] = useState(lodgingOn)
  const [cgst, setCgst] = useState(lodgingOn ? gstPairFromSettings(settings, 'lodging').cgst : 2.5)
  const [sgst, setSgst] = useState(lodgingOn ? gstPairFromSettings(settings, 'lodging').sgst : 2.5)
  const [pay, setPay] = useState({ CASH: '', UPI: '', CARD: '', BANK: '' } as Record<string, string>)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api<ActiveStay[]>('/api/bookings?status=ACTIVE')
      .then((d) => setStays(Array.isArray(d) ? d : []))
      .catch(() => {})
  }, [])

  function pickStay(id: string) {
    setStayId(id)
    const s = stays.find((x) => x.id === id)
    if (!s) return
    setName(s.guest.name || '')
    setPhone(s.guest.phone || '')
    setAddress(s.guest.address || '')
    setCompany(s.guest.company || '')
    setGstin(s.guest.gst || '')
    setRoomNumber(s.room.number)
  }

  async function lookupPhone(v: string) {
    const p = sanitizePhone(v)
    setPhone(p)
    if (p.length !== 10 || name) return
    try {
      const g = await api<{ name?: string; address?: string; company?: string; gst?: string } | null>(`/api/guests?phone=${p}`)
      if (g?.name) {
        setName(g.name)
        setAddress(g.address || '')
        setCompany(g.company || '')
        setGstin(g.gst || '')
      }
    } catch {
      /* no match */
    }
  }

  const lines: Item[] = items.map((it) => {
    const qty = parseFloat(it.qty) || 0
    const rate = parseFloat(it.rate) || 0
    return { description: it.description.trim(), qty, rate, amount: r2(qty * rate) }
  })
  const subtotal = r2(lines.reduce((s, l) => s + l.amount, 0))
  const disc = Math.max(0, parseFloat(discount) || 0)
  const taxable = r2(Math.max(0, subtotal - disc))
  const tax = withGst ? computeGst(taxable, cgst, sgst) : { cgst: 0, sgst: 0, total: 0 }
  const total = r2(taxable + tax.total)
  const paid = r2(Object.values(pay).reduce((s, v) => s + (parseFloat(v) || 0), 0))

  async function save() {
    if (!name.trim()) return setError('Enter the customer name')
    if (lines.some((l) => !l.description)) return setError('Every item needs a description')
    if (lines.some((l) => l.qty <= 0)) return setError('Quantity must be more than 0')
    if (disc > subtotal) return setError('Discount cannot be more than the items total')
    if (total <= 0) return setError('The bill total must be more than 0')
    if (withGst && cgst + sgst === 0) return setError('GST is on but CGST and SGST are 0%')
    if (paid > total + 0.01) return setError(`Payment ${formatINR(paid)} is more than the bill ${formatINR(total)}`)
    setSaving(true)
    setError('')
    try {
      const b = await apiAs<ExtraBill>('/api/extra-bills', getCachedUser(), {
        method: 'POST',
        body: JSON.stringify({
          customerName: name.trim(),
          phone,
          address,
          company,
          gstin,
          roomNumber,
          bookingId: stayId !== 'NONE' ? stayId : undefined,
          items: lines,
          discount: disc,
          withGst,
          cgstPercent: cgst,
          sgstPercent: sgst,
          payCash: pay.CASH,
          payUpi: pay.UPI,
          payCard: pay.CARD,
          payBank: pay.BANK,
          notes,
        }),
      })
      toast({ variant: 'success', title: 'Extra bill saved', description: `${name} · ${formatINR(total)}` })
      const full = (await api<ExtraBill[]>(`/api/extra-bills?id=${b.id}`))[0]
      onSaved(full)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New Extra Bill</DialogTitle>
          <DialogDescription>Laundry, damage, extra bed, transport or any service outside the checkout bill.</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>In-house guest (optional)</Label>
            <Select value={stayId} onValueChange={pickStay}>
              <SelectTrigger className="w-full" aria-label="In-house guest">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">Not an in-house guest</SelectItem>
                {stays.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    Room {s.room.number} · {s.guest.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xb-phone">Phone</Label>
            <Input id="xb-phone" inputMode="numeric" value={phone} onChange={(e) => lookupPhone(e.target.value)} placeholder="10 digits (fills details)" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xb-name">Customer name *</Label>
            <Input id="xb-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xb-room">Room no.</Label>
            <Input id="xb-room" value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xb-addr">Address</Label>
            <Input id="xb-addr" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xb-co">Company</Label>
            <Input id="xb-co" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xb-gstin">Customer GSTIN</Label>
            <Input id="xb-gstin" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="Optional" />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Items</Label>
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_64px_96px_32px] items-center gap-2">
              <Input aria-label={`Item ${i + 1}`} value={it.description} placeholder="e.g. Laundry" onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
              <Input aria-label={`Quantity ${i + 1}`} type="number" min="0" value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
              <Input aria-label={`Rate ${i + 1}`} type="number" min="0" value={it.rate} placeholder="Rate ₹" onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
              <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500" aria-label="Remove item" disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm" className="gap-1" onClick={() => setItems([...items, { description: '', qty: '1', rate: '' }])}>
            <Plus className="h-3.5 w-3.5" /> Add item
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="xb-disc">Discount (₹)</Label>
            <Input id="xb-disc" type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-1.5">
            <Label>GST</Label>
            <div className="flex h-9 items-center justify-between rounded-md border px-3 text-sm">
              <span>{withGst ? 'GST bill (tax invoice)' : 'No GST (estimate)'}</span>
              <Switch checked={withGst} onCheckedChange={setWithGst} aria-label="GST on this bill" />
            </div>
          </div>
          {withGst && (
            <div className="sm:col-span-2">
              <GstPicker
                allowNone={false}
                cgst={cgst}
                sgst={sgst}
                onChange={(n) => {
                  setCgst(n.cgst)
                  setSgst(n.sgst)
                }}
              />
            </div>
          )}
        </div>

        <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
          <div className="flex justify-between">
            <span>Items total</span>
            <span>{formatINR(subtotal)}</span>
          </div>
          {disc > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span>−{formatINR(disc)}</span>
            </div>
          )}
          {withGst && (
            <>
              <div className="flex justify-between text-muted-foreground">
                <span>CGST ({cgst}%)</span>
                <span>{formatINR(tax.cgst)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>SGST ({sgst}%)</span>
                <span>{formatINR(tax.sgst)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between border-t pt-1 text-base font-bold">
            <span>Total</span>
            <span>{formatINR(total)}</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Received now (optional — can be collected later)</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {MODES.map(([k, l]) => (
              <Input key={k} type="number" min="0" aria-label={`${l} received`} placeholder={l} value={pay[k]} onChange={(e) => setPay({ ...pay, [k]: e.target.value })} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Received {formatINR(paid)} · balance {formatINR(Math.max(0, total - paid))}
            <button type="button" className="ml-2 font-semibold text-emerald-700 underline" onClick={() => setPay({ CASH: String(total), UPI: '', CARD: '', BANK: '' })}>
              Full in cash
            </button>
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="xb-notes">Note</Label>
          <Input id="xb-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving} onClick={save}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save Bill ({formatINR(total)})
        </Button>
      </DialogContent>
    </Dialog>
  )
}

function ExtraPaymentDialog({ bill, onClose, onSaved }: { bill: ExtraBill; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(bill.balance))
  const [method, setMethod] = useState('CASH')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const amt = parseFloat(amount) || 0

  async function save() {
    if (amt <= 0) return setError('Enter the amount received')
    if (amt > bill.balance + 0.01) return setError(`Only ${formatINR(bill.balance)} is due`)
    setSaving(true)
    setError('')
    try {
      await apiAs('/api/extra-bills', getCachedUser(), { method: 'POST', body: JSON.stringify({ action: 'payment', id: bill.id, amount: amt, method }) })
      toast({ variant: 'success', title: 'Payment recorded', description: `${formatINR(amt)} from ${bill.customerName}` })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Collect Payment</DialogTitle>
          <DialogDescription>
            {bill.customerName} · due {formatINR(bill.balance)}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="xp-amt">Amount (₹)</Label>
            <Input id="xp-amt" type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Mode</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger className="w-full" aria-label="Payment mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODES.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving} onClick={save}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save Payment
        </Button>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Add more charges to a bill already made. The new total uses the bill's own discount and GST rates;
 * money taken now goes to Accounts today, the rest stays due on the bill.
 */
function ExtraChargeDialog({ bill, onClose, onSaved }: { bill: ExtraBill; onClose: () => void; onSaved: (b: ExtraBill) => void }) {
  const [items, setItems] = useState([{ description: '', qty: '1', rate: '' }])
  const [payNow, setPayNow] = useState('')
  const [method, setMethod] = useState('CASH')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const added = r2(items.reduce((s, it) => s + (parseFloat(it.qty) || 0) * (parseFloat(it.rate) || 0), 0))
  const subtotal = r2(bill.subtotal + added)
  const taxable = r2(subtotal - bill.discount)
  const gst = computeGst(taxable, bill.cgstPercent, bill.sgstPercent)
  const newTotal = r2(taxable + gst.total)
  const increase = r2(newTotal - bill.grandTotal)
  const newBalance = r2(newTotal - bill.paid)
  const pay = r2(Math.max(0, parseFloat(payNow) || 0))

  async function save() {
    const clean = items.filter((it) => it.description.trim() || parseFloat(it.rate) > 0)
    if (clean.length === 0) return setError('Add at least one charge')
    for (const [i, it] of clean.entries()) {
      if (!it.description.trim()) return setError(`Charge ${i + 1}: enter what it is for`)
      if (!(parseFloat(it.qty) > 0)) return setError(`Charge ${i + 1}: quantity must be more than 0`)
      if (!(parseFloat(it.rate) > 0)) return setError(`Charge ${i + 1}: enter the amount`)
    }
    if (pay > newBalance + 0.01) return setError(`Only ${formatINR(newBalance)} will be due`)
    setSaving(true)
    setError('')
    try {
      const saved = await apiAs<ExtraBill>('/api/extra-bills', getCachedUser(), {
        method: 'POST',
        body: JSON.stringify({
          action: 'add-charge',
          id: bill.id,
          items: clean.map((it) => ({ description: it.description.trim(), qty: parseFloat(it.qty), rate: parseFloat(it.rate) })),
          [`pay${method[0]}${method.slice(1).toLowerCase()}`]: pay,
        }),
      })
      const fresh = (await api<ExtraBill[]>(`/api/extra-bills?id=${encodeURIComponent(bill.id)}`))?.[0]
      toast({
        variant: 'success',
        title: 'Charge added',
        description: `${formatINR(increase)} added for ${bill.customerName}${pay > 0 ? `, ${formatINR(pay)} received (in Accounts today)` : ''}`,
      })
      onSaved(fresh || (saved as ExtraBill))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Charge</DialogTitle>
          <DialogDescription>
            {bill.customerName} · {bill.withGst ? `Invoice ${bill.billNumber}` : 'Estimate'} · now {formatINR(bill.grandTotal)}
            {bill.gstAmount > 0 ? ` · GST ${bill.cgstPercent + bill.sgstPercent}% added on the new charges` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_64px_96px_32px] items-end gap-2">
              <div className="space-y-1">
                {i === 0 && <Label className="text-xs">What for</Label>}
                <Input placeholder="e.g. Extra laundry" value={it.description} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
              </div>
              <div className="space-y-1">
                {i === 0 && <Label className="text-xs">Qty</Label>}
                <Input type="number" min="0" value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
              </div>
              <div className="space-y-1">
                {i === 0 && <Label className="text-xs">Rate (₹)</Label>}
                <Input type="number" min="0" value={it.rate} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
              </div>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500" aria-label="Remove charge" disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm" className="gap-1" onClick={() => setItems([...items, { description: '', qty: '1', rate: '' }])}>
            <Plus className="h-3.5 w-3.5" /> Another charge
          </Button>
        </div>
        <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
          <div className="flex justify-between">
            <span>Bill total now</span>
            <span>{formatINR(bill.grandTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Added{gst.total > 0 ? ' (with GST)' : ''}</span>
            <span>+ {formatINR(increase)}</span>
          </div>
          <div className="flex justify-between border-t pt-1 font-bold">
            <span>New bill total</span>
            <span>{formatINR(newTotal)}</span>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <span>Already paid</span>
            <span>{formatINR(bill.paid)}</span>
          </div>
          <div className={`flex justify-between font-semibold ${newBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            <span>Due after this</span>
            <span>{formatINR(Math.max(0, r2(newBalance - pay)))}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="xc-pay">Received now (₹)</Label>
            <Input id="xc-pay" type="number" min="0" placeholder="0" value={payNow} onChange={(e) => setPayNow(e.target.value)} />
            {newBalance > 0 && (
              <button type="button" className="text-xs font-semibold text-emerald-700 underline" onClick={() => setPayNow(String(newBalance))}>
                Full {formatINR(newBalance)}
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Mode</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger className="w-full" aria-label="Payment mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODES.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Money received now shows in Accounts today. Anything not received stays due on this bill.</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving || added <= 0} onClick={save}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Add {added > 0 ? formatINR(increase) : 'Charge'}
        </Button>
      </DialogContent>
    </Dialog>
  )
}
