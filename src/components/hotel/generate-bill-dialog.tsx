'use client'

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { api, apiAs, formatINR, formatDate, toLocalInput } from '@/lib/hotel-utils'
import { computeGst, gstPairFromSettings } from '@/lib/gst'
import { GstPicker } from './gst-picker'
import { CompanyInput } from './company-input'
import { combineFoodOrders, triggerPrintFoodBill } from '@/lib/print-invoice'
import { toast } from '@/hooks/use-toast'
import { getCachedUser } from './user-context'
import { Loader2, Info, ShieldCheck, Utensils, Printer, Receipt, ShoppingBag } from 'lucide-react'

interface Guest {
  id: string
  name: string
  phone: string
  company?: string | null
  gst?: string | null
}

interface Room {
  id: string
  number: string
  type?: string
}

interface OrderItem {
  id: string
  name: string
  price: number
  quantity: number
}

interface FoodOrder {
  id: string
  bookingId?: string | null
  subtotal?: number
  taxAmount?: number
  cgstPercent?: number
  sgstPercent?: number
  total: number
  status: string
  notes?: string
  items: OrderItem[]
  room?: { id: string; number: string } | null
  createdAt: string
}

interface Booking {
  id: string
  checkIn: string
  days: number
  autoExtendedDays?: number
  originalCheckOut?: string | null
  ratePerDay: number
  advance: number
  isCorporate?: boolean
  guest: Guest
  room: Room
  foodOrders?: { id: string; total: number }[]
}

export interface Bill {
  id: string
  billNumber: string
  days: number
  actualRoomTotal: number
  billedRoomTotal: number
  roomNumber?: string | null
  roomDescription?: string | null
  gstPercent: number
  cgstPercent?: number
  sgstPercent?: number
  previousDue?: number
  carriedForward?: number
  carriedToBillNumber?: string | null
  actualGst: number
  internalGst?: number
  internalTotal?: number
  foodTotal: number
  extraCharges: number
  discount: number
  grandTotal: number
  payCash: number
  payUpi: number
  payCard: number
  advanceApplied: number
  isCorporate: boolean
  corporateName?: string | null
  gstNumber?: string | null
  createdBy?: string | null
  approvedBy?: string | null
  notes?: string | null
  createdAt: string
  booking: Booking
}

interface GenerateBillDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  booking: Booking | null
  defaultGstPercent?: string
  onSuccess: (bill: Bill) => void
}

export function GenerateBillDialog({
  open,
  onOpenChange,
  booking,
  defaultGstPercent = '5',
  onSuccess,
}: GenerateBillDialogProps) {
  const [days, setDays] = useState('1')
  const [customMode, setCustomMode] = useState(false)
  const [customTotal, setCustomTotal] = useState('')
  const [roomNumber, setRoomNumber] = useState('')
  // Check-in / check-out time printed on a custom invoice (sent only when changed)
  const [invIn, setInvIn] = useState('')
  const [invOut, setInvOut] = useState('')
  const [invInTouched, setInvInTouched] = useState(false)
  const [invOutTouched, setInvOutTouched] = useState(false)
  const [roomDescription, setRoomDescription] = useState('')
  // GST is CGST + SGST, each 0% or 2.5% (defaults from Settings)
  const [cgst, setCgst] = useState(Number(defaultGstPercent) === 0 ? 0 : 2.5)
  const [sgst, setSgst] = useState(Number(defaultGstPercent) === 0 ? 0 : 2.5)
  // Unpaid balance of the guest's earlier bills — added to this bill
  const [previousDue, setPreviousDue] = useState(0)
  const [previousDueBills, setPreviousDueBills] = useState<{ billNumber: string; balance: number }[]>([])
  const [extraCharges, setExtraCharges] = useState('0')
  const [discount, setDiscount] = useState('0')
  const [includeFood, setIncludeFood] = useState(true)
  const [foodGstBusy, setFoodGstBusy] = useState(false)
  const [foodOrdersList, setFoodOrdersList] = useState<FoodOrder[]>([])
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [payCash, setPayCash] = useState('0')
  const [payUpi, setPayUpi] = useState('0')
  const [payCard, setPayCard] = useState('0')
  const [corporateName, setCorporateName] = useState('')
  const [gstNumber, setGstNumber] = useState('')
  const [managerPin, setManagerPin] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open && booking) {
      const initDays = booking.days || 1
      const initRoom = booking.ratePerDay * initDays
      
      setDays(String(initDays))
      setCustomMode(false)
      setCustomTotal('')
      setRoomNumber(booking.room?.number || '')
      setRoomDescription(booking.room?.type || 'Non-AC')
      setInvIn(toLocalInput(booking.checkIn))
      setInvOut(toLocalInput(new Date()))
      setInvInTouched(false)
      setInvOutTouched(false)
      const half = Number(defaultGstPercent) === 0 ? 0 : 2.5
      setCgst(half)
      setSgst(half)
      setPreviousDue(0)
      setPreviousDueBills([])
      setExtraCharges('0')
      setDiscount('0')
      // Fooding bill toggle is default ON
      setIncludeFood(true)
      setCorporateName(booking.guest?.company || '')
      setGstNumber(booking.guest?.gst || '')
      setManagerPin('')
      setError('')

      // Fetch food orders and settings to provide rich fooding bill details
      Promise.all([
        api<FoodOrder[]>('/api/orders').catch(() => []),
        api<Record<string, string>>('/api/settings').catch(() => ({}) as Record<string, string>),
        booking.guest?.phone
          ? api<{ outstanding?: number; outstandingBills?: { billNumber: string; balance: number }[] } | null>(
              `/api/guests?phone=${encodeURIComponent(booking.guest.phone)}`
            ).catch(() => null)
          : Promise.resolve(null),
      ]).then(([allOrders, sets, guestInfo]) => {
        setSettings(sets)
        // Lodging CGST / SGST from Settings (0/0 when lodging GST is switched off)
        const off = sets.lodgingGstEnabled === 'false'
        const pair = gstPairFromSettings(sets, 'lodging', half)
        const c = off ? 0 : pair.cgst
        const sg = off ? 0 : pair.sgst
        setCgst(c)
        setSgst(sg)
        const due = Math.max(0, Number(guestInfo?.outstanding || 0))
        setPreviousDue(due)
        setPreviousDueBills(guestInfo?.outstandingBills || [])
        const relevant = (allOrders || []).filter(
          (o) =>
            o.status !== 'PAID' &&
            o.status !== 'ADDED_TO_BILL' &&
            o.status !== 'CANCELLED' &&
            (o.bookingId === booking.id ||
              (o.room && (o.room.id === booking.room?.id || o.room.number === booking.room?.number)))
        )
        setFoodOrdersList(relevant)

        // Compute initial payable including lodging + food bill
        const initTaxable = initRoom
        const initGst = computeGst(initTaxable, c, sg).total
        const initFood = relevant.reduce((s, o) => s + o.total, 0)
        const initGrand = Math.round((initTaxable + initGst + initFood + due) * 100) / 100
        const initAdv = Math.min(booking.advance || 0, initGrand)
        const initPayable = Math.max(0, Math.round((initGrand - initAdv) * 100) / 100)

        setPayCash(String(initPayable))
        setPayUpi('0')
        setPayCard('0')
      })
    }
  }, [open, booking, defaultGstPercent])

  const num = (v: string) => parseFloat(v) || 0
  const foodGstTotal = Math.round(foodOrdersList.reduce((s, o) => s + (o.taxAmount || 0), 0) * 100) / 100

  const calc = useMemo(() => {
    if (!booking) return null
    const billDays = num(days) || 1
    const actualRoomTotal = booking.ratePerDay * billDays
    const billedRoom = customMode && num(customTotal) > 0 ? num(customTotal) : actualRoomTotal

    const ordersSum = foodOrdersList.length > 0
      ? foodOrdersList.reduce((s, o) => s + o.total, 0)
      : (booking.foodOrders || []).reduce((s, o) => s + o.total, 0)

    const foodTotal = includeFood ? ordersSum : 0
    const extra = num(extraCharges)
    const disc = num(discount)

    // Customer-facing full total: Lodging + GST on Lodging + Fooding Bill
    const taxable = Math.max(0, billedRoom + extra - disc)
    const tax = computeGst(taxable, cgst, sgst)
    const gstAmount = tax.total
    // Earlier unpaid bills are added on top (already taxed, so no GST on them)
    const grandTotal = Math.max(0, Math.round((taxable + gstAmount + foodTotal + previousDue) * 100) / 100)
    const advanceApplied = Math.min(booking.advance || 0, grandTotal)
    const payable = Math.max(0, Math.round((grandTotal - advanceApplied) * 100) / 100)

    // Hotel internal accounting lodging + food total
    const internalTaxable = Math.max(0, actualRoomTotal + extra - disc)
    const internalGst = gstAmount
    const internalTotal = Math.max(0, Math.round((internalTaxable + internalGst + foodTotal) * 100) / 100)

    const paid = num(payCash) + num(payUpi) + num(payCard)
    const balance = Math.max(0, Math.round((payable - paid) * 100) / 100)
    const adjustment = billedRoom - actualRoomTotal

    return {
      billDays,
      actualRoomTotal,
      billedRoom,
      ordersSum,
      foodTotal,
      taxable,
      gstAmount,
      cgstAmount: tax.cgst,
      sgstAmount: tax.sgst,
      grandTotal,
      advanceApplied,
      payable,
      internalTaxable,
      internalGst,
      internalTotal,
      paid,
      balance,
      adjustment,
    }
  }, [booking, days, customMode, customTotal, includeFood, foodOrdersList, extraCharges, discount, cgst, sgst, previousDue, payCash, payUpi, payCard])

  // Payment values are maintained directly from user input or 1-click autoBalance actions
  // (Removed reactive useEffect that was forcefully overriding payCash on every calculation change)

  // Food GST on / off for this guest's unsettled orders; the amount to collect moves by the GST difference
  async function setFoodGst(on: boolean) {
    if (foodOrdersList.length === 0) return
    setFoodGstBusy(true)
    try {
      const updated = await apiAs<FoodOrder[]>('/api/orders', getCachedUser(), {
        method: 'PATCH',
        body: JSON.stringify({ action: 'gst', ids: foodOrdersList.map((o) => o.id), gstEnabled: on }),
      })
      const before = foodOrdersList.reduce((s, o) => s + o.total, 0)
      const byId = new Map(updated.map((o) => [o.id, o]))
      const next = foodOrdersList.map((o) => ({ ...o, ...(byId.get(o.id) || {}) }))
      const after = next.reduce((s, o) => s + o.total, 0)
      setFoodOrdersList(next)
      if (includeFood && num(payUpi) === 0 && num(payCard) === 0) {
        setPayCash((v) => String(Math.max(0, Math.round((num(v) + after - before) * 100) / 100)))
      }
    } catch (e) {
      toast({ variant: 'destructive', title: 'Food GST not changed', description: e instanceof Error ? e.message : 'Try again' })
    } finally {
      setFoodGstBusy(false)
    }
  }

  function handlePrintFoodBill() {
    if (!booking) return
    const ordersToPrint = foodOrdersList.length > 0 ? foodOrdersList : []
    const totalAmount = calc?.foodTotal || ordersToPrint.reduce((s, o) => s + o.total, 0)
    
    if (ordersToPrint.length === 0 && totalAmount <= 0) {
      toast({
        title: 'No Food Orders',
        description: `Room ${booking.room?.number || ''} has no room service food orders recorded.`,
      })
      return
    }

    const aggregatedOrder = combineFoodOrders(ordersToPrint, {
      roomId: booking.room?.id,
      roomNumber: booking.room?.number,
      guestName: booking.guest?.name,
    })
    triggerPrintFoodBill(aggregatedOrder, settings)
  }

  function autoBalance(method: 'CASH' | 'UPI' | 'CARD') {
    if (!calc) return
    const zero = '0'
    setPayCash(zero)
    setPayUpi(zero)
    setPayCard(zero)
    const v = String(calc.payable)
    if (method === 'CASH') setPayCash(v)
    if (method === 'UPI') setPayUpi(v)
    if (method === 'CARD') setPayCard(v)
  }

  async function generateBill() {
    if (!booking || !calc) return
    if (num(days) < 1) {
      setError('Billable Days must be at least 1')
      return
    }
    const realRoomNo = booking.room?.number || ''
    const realType = booking.room?.type || 'Non-AC'
    const descChanged = roomDescription.trim() !== '' && roomDescription.trim() !== realType
    const roomNoChanged = roomNumber.trim() !== '' && roomNumber.trim() !== realRoomNo
    const autoDays = booking.autoExtendedDays || 0
    const isWaivingOverstay = autoDays > 0 && num(days) < booking.days
    if (isWaivingOverstay && (!managerPin || managerPin.trim().length < 3)) {
      setError('Manager or Admin PIN is required to reduce/waive auto-extended overstay days')
      return
    }
    if (customMode) {
      if (num(customTotal) <= 0 && !descChanged && !roomNoChanged) {
        setError('Billed Amount (Custom), a custom Room No., or a custom Room Description is required for custom billing')
        return
      }
      if (!managerPin || managerPin.trim().length < 3) {
        setError('Manager or Admin PIN (approval) is mandatory for custom billing')
        return
      }
    }
    if (booking.isCorporate && !corporateName.trim()) {
      setError('Company Name is required for Corporate Guest bill')
      return
    }
    if (calc.paid > calc.payable + 0.01) {
      setError(`Payment split (₹${calc.paid}) cannot exceed payable amount (₹${calc.payable})`)
      return
    }
    setSaving(true)
    setError('')
    try {
      const user = getCachedUser()
      const bill = await apiAs<Bill>('/api/bills', user, {
        method: 'POST',
        body: JSON.stringify({
          bookingId: booking.id,
          days: num(days),
          billedRoomTotal: customMode && num(customTotal) > 0 ? num(customTotal) : undefined,
          roomNumber: customMode && roomNumber.trim() ? roomNumber.trim() : undefined,
          roomDescription: customMode && roomDescription.trim() ? roomDescription.trim() : undefined,
          invoiceCheckIn: customMode && invInTouched && invIn ? new Date(invIn).toISOString() : undefined,
          invoiceCheckOut: customMode && invOutTouched && invOut ? new Date(invOut).toISOString() : undefined,
          cgstPercent: cgst,
          sgstPercent: sgst,
          extraCharges: num(extraCharges),
          discount: num(discount),
          payCash: num(payCash),
          payUpi: num(payUpi),
          payCard: num(payCard),
          includeFood,
          foodOrderIds: foodOrdersList.map((o) => o.id),
          corporateName: corporateName || undefined,
          gstNumber: gstNumber || undefined,
          managerPin: (customMode || isWaivingOverstay) ? managerPin.trim() : undefined,
          checkout: true,
        }),
      })
      onSuccess(bill)
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Billing failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Lodging Bill &amp; Checkout — Room {booking?.room?.number}</DialogTitle>
          <DialogDescription>
            {booking?.guest?.name} • {booking?.guest?.phone} • In: {formatDate(booking?.checkIn)}
          </DialogDescription>
        </DialogHeader>

        {booking && calc && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Corporate Custom Billing</p>
                <p className="text-xs text-muted-foreground">Bill a custom tariff, room number, or description (actual rate credited internally)</p>
              </div>
              <Switch checked={customMode} onCheckedChange={setCustomMode} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Room Charge (Actual)</Label>
                <div className="h-9 rounded-md bg-muted px-3 flex items-center text-xs font-semibold">
                  {formatINR(calc.actualRoomTotal)}{' '}
                  <span className="text-[11px] font-normal text-muted-foreground ml-1">({num(days)}n × {formatINR(booking.ratePerDay)})</span>
                </div>
              </div>
              {customMode ? (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-violet-700 dark:text-violet-300">Billed Amount (Custom) *</Label>
                  <Input type="number" value={customTotal} onChange={(e) => setCustomTotal(e.target.value)} placeholder="e.g. 1500" className="h-9 text-xs" />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Billed Amount</Label>
                  <div className="h-9 rounded-md bg-emerald-50 px-3 flex items-center text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    {formatINR(calc.billedRoom)}
                  </div>
                </div>
              )}
            </div>

            {customMode && (
              <div className="space-y-3 rounded-lg border border-violet-300 bg-violet-50/50 p-3 dark:border-violet-800 dark:bg-violet-950/30">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-violet-800 dark:text-violet-200">
                      Room No. (shown on invoice)
                    </Label>
                    <Input
                      value={roomNumber}
                      onChange={(e) => setRoomNumber(e.target.value)}
                      placeholder={booking.room?.number || 'e.g. 101'}
                      className="h-9 text-xs bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-violet-800 dark:text-violet-200">
                      Room description (shown on invoice)
                    </Label>
                    <Input
                      value={roomDescription}
                      onChange={(e) => setRoomDescription(e.target.value)}
                      placeholder={booking.room?.type || 'e.g. Deluxe AC Room'}
                      className="h-9 text-xs bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="inv-in" className="text-xs font-semibold text-violet-800 dark:text-violet-200">
                      Check-in time (on invoice)
                    </Label>
                    <Input
                      id="inv-in"
                      type="datetime-local"
                      value={invIn}
                      onChange={(e) => {
                        setInvIn(e.target.value)
                        setInvInTouched(true)
                      }}
                      className="h-9 text-xs bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="inv-out" className="text-xs font-semibold text-violet-800 dark:text-violet-200">
                      Check-out time (on invoice)
                    </Label>
                    <Input
                      id="inv-out"
                      type="datetime-local"
                      value={invOut}
                      onChange={(e) => {
                        setInvOut(e.target.value)
                        setInvOutTouched(true)
                      }}
                      className="h-9 text-xs bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Internal revenue: <b>{formatINR(calc.internalTotal)}</b> (actual tariff + invoice GST). Times are only changed on the invoice, not on the stay.
                </p>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-violet-700 dark:text-violet-300" />
                    <Label htmlFor="mgr-pin" className="text-xs font-semibold text-violet-800 dark:text-violet-200">
                      Manager / Admin PIN (approval) *
                    </Label>
                  </div>
                  <Input
                    id="mgr-pin"
                    type="password"
                    inputMode="numeric"
                    placeholder="Enter your PIN to approve custom billing"
                    value={managerPin}
                    onChange={(e) => setManagerPin(e.target.value)}
                    autoComplete="off"
                    className="h-9 text-xs bg-white dark:bg-slate-900"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Login name: {getCachedUser()?.name || 'not signed in'} — must be ADMIN or MANAGER role.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-foreground">
                    Fooding Bill {calc.ordersSum > 0 ? `(${formatINR(calc.ordersSum)})` : ''}
                  </Label>
                  <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                    {includeFood ? 'ON' : 'OFF'}
                  </span>
                </div>
                <div className="flex h-9 items-center justify-between rounded-md border px-2.5 bg-card">
                  <span className="text-xs text-muted-foreground font-medium">
                    {includeFood ? 'Show Details' : 'Hidden'}
                  </span>
                  <Switch
                    checked={includeFood}
                    onCheckedChange={(checked) => {
                      setIncludeFood(checked)
                      const currentOrdersSum = foodOrdersList.length > 0
                        ? foodOrdersList.reduce((s, o) => s + o.total, 0)
                        : (booking.foodOrders || []).reduce((s, o) => s + o.total, 0)
                      const diff = checked ? currentOrdersSum : -currentOrdersSum
                      if (num(payUpi) === 0 && num(payCard) === 0 && calc) {
                        const newPayable = Math.max(0, Math.round((calc.payable + diff) * 100) / 100)
                        setPayCash(String(newPayable))
                      }
                    }}
                    className="scale-75"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Discount (₹)</Label>
                <Input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} className="h-9 text-xs" />
              </div>
            </div>

            {/* Stay breakdown: planned nights + auto-extended days */}
            {(() => {
              const autoDays = booking.autoExtendedDays || 0
              const plannedNights = Math.max(1, booking.days - autoDays)
              return autoDays > 0 ? (
                <div className="rounded-md border border-amber-300 bg-amber-50/80 p-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <span className="font-semibold">Stay Breakdown:</span> Planned {plannedNights} night{plannedNights > 1 ? 's' : ''} + {autoDays} auto-extended day{autoDays > 1 ? 's' : ''} = {booking.days} days total.
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">
                  Planned Stay: <b>{booking.days} night{booking.days > 1 ? 's' : ''}</b>
                </div>
              )
            })()}

            {/* GST rate: CGST and SGST are always equal halves */}
            <GstPicker
              cgst={cgst}
              sgst={sgst}
              onChange={(n) => {
                setCgst(n.cgst)
                setSgst(n.sgst)
              }}
            />
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Billable Days *</Label>
              <Input type="number" min="1" value={days} onChange={(e) => setDays(e.target.value)} className="h-9 text-xs" />
            </div>

            {/* Overstay waiver Manager/Admin PIN requirement */}
            {(() => {
              const autoDays = booking.autoExtendedDays || 0
              const isWaiving = autoDays > 0 && num(days) < booking.days
              if (!isWaiving || customMode) return null
              return (
                <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/80 p-3 dark:border-amber-800 dark:bg-amber-950/40">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <ShieldCheck className="h-4 w-4 text-amber-700 dark:text-amber-300" />
                    <span>Manager / Admin PIN (Waive Overstay) *</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Reducing billable days from {booking.days} to {num(days)} waives auto-extended stay charges and requires Manager/Admin authorization.
                  </p>
                  <Input
                    type="password"
                    inputMode="numeric"
                    placeholder="Enter Manager/Admin PIN"
                    value={managerPin}
                    onChange={(e) => setManagerPin(e.target.value)}
                    className="h-9 text-xs bg-white dark:bg-slate-900"
                  />
                </div>
              )
            })()}

            {(corporateName || gstNumber || cgst + sgst > 0 || booking.isCorporate) && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">
                    Bill To (Company) {booking.isCorporate ? <span className="text-red-500">*</span> : ''}
                  </Label>
                  <CompanyInput
                    value={corporateName}
                    onChange={setCorporateName}
                    onPick={(c) => c.gst && setGstNumber(c.gst)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">GSTIN</Label>
                  <Input value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} placeholder="GST number" className="h-9 text-xs uppercase" />
                </div>
              </div>
            )}

            <Separator />

            {/* Breakdown summary */}
            <div className="space-y-2 rounded-lg bg-muted/50 p-3 text-xs">
              {/* Lodging details */}
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">
                  Room ({customMode ? 'custom billed' : 'actual'} · {num(days)}n × {formatINR(booking.ratePerDay)})
                </span>
                <span className="font-semibold text-foreground">{formatINR(calc.billedRoom)}</span>
              </div>

              {/* Fooding Bill Details - Shows when toggle is ON, Hides when toggle is OFF */}
              {includeFood && (
                <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground flex items-center gap-1.5">
                      <Utensils className="h-3.5 w-3.5 text-amber-600" />
                      Fooding Bill ({calc.ordersSum > 0 ? 'Room Dining' : 'No Orders'})
                    </span>
                    <span className="font-bold text-amber-800 dark:text-amber-300">
                      {formatINR(calc.ordersSum)}
                    </span>
                  </div>

                  {/* Food order item breakdown */}
                  {foodOrdersList.length > 0 ? (
                    <div className="space-y-1 pt-1 border-t border-amber-500/20 text-[11px] text-muted-foreground">
                      {foodOrdersList.map((order, idx) => (
                        <div key={order.id || idx} className="flex justify-between items-start">
                          <div className="flex-1">
                            <span className="font-medium text-foreground">Order #{order.id?.slice(-4) || idx + 1}:</span>{' '}
                            {order.items && order.items.length > 0
                              ? order.items.map((it) => `${it.name} x${it.quantity}`).join(', ')
                              : `${order.items?.length || 1} item(s)`}
                          </div>
                          <span className="font-mono font-medium ml-2">
                            {formatINR(order.total)}
                            {(order.taxAmount || 0) > 0 && <span className="block text-[9px] text-muted-foreground">incl. GST {formatINR(order.taxAmount || 0)}</span>}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between border-t border-amber-500/20 pt-1">
                        <span className="font-medium text-foreground">
                          GST on food bill
                          {foodGstTotal > 0 && <span className="font-normal text-muted-foreground"> · CGST + SGST {formatINR(foodGstTotal)}</span>}
                        </span>
                        <span className="flex items-center gap-1">
                          {foodGstBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                          <Switch
                            checked={foodGstTotal > 0}
                            disabled={foodGstBusy}
                            onCheckedChange={(v) => setFoodGst(v)}
                            className="scale-75"
                            aria-label="GST on food bill"
                          />
                        </span>
                      </div>
                      <p className="text-[10px] text-amber-700/80 dark:text-amber-400/80 italic pt-0.5">
                        * Food bill ({formatINR(calc.ordersSum)}) is settled at checkout. The final lodging bill invoice will show room stay charges only.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground italic">
                      No active room dining orders recorded
                    </p>
                  )}
                </div>
              )}

              {num(extraCharges) > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Extra charges</span>
                  <span className="font-medium">{formatINR(num(extraCharges))}</span>
                </div>
              )}
              {num(discount) > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Discount</span>
                  <span className="font-medium">-{formatINR(num(discount))}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">CGST ({cgst}%)</span>
                <span className="font-medium">{formatINR(calc.cgstAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">SGST ({sgst}%)</span>
                <span className="font-medium">{formatINR(calc.sgstAmount)}</span>
              </div>
              {calc.foodTotal > 0 && (
                <div className="flex justify-between text-amber-800 dark:text-amber-300">
                  <span>Fooding Bill</span>
                  <span className="font-medium">+{formatINR(calc.foodTotal)}</span>
                </div>
              )}
              {previousDue > 0 && (
                <div className="flex justify-between text-red-700 dark:text-red-400">
                  <span>
                    Previous outstanding
                    {previousDueBills.length > 0 && (
                      <span className="text-[10px] font-normal"> ({previousDueBills.map((b) => b.billNumber).join(', ')})</span>
                    )}
                  </span>
                  <span className="font-medium">+{formatINR(previousDue)}</span>
                </div>
              )}
              <Separator />
              <div className="flex justify-between font-bold text-sm">
                <span>Grand Total</span>
                <span className="text-slate-900 dark:text-white">{formatINR(calc.grandTotal)}</span>
              </div>
              {calc.advanceApplied > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Less: Advance / part payments received</span>
                  <span className="font-medium">-{formatINR(calc.advanceApplied)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-emerald-700 dark:text-emerald-400 pt-1 border-t">
                <span>Payable now</span>
                <span>{formatINR(calc.payable)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">Payment Split</p>
                <span className="text-[10px] text-muted-foreground">Split across Cash, UPI, Card</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px] font-medium">Cash</Label>
                  <Input type="number" value={payCash} onChange={(e) => setPayCash(e.target.value)} className="h-9 text-xs" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-medium">UPI</Label>
                  <Input type="number" value={payUpi} onChange={(e) => setPayUpi(e.target.value)} className="h-9 text-xs" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-medium">Card</Label>
                  <Input type="number" value={payCard} onChange={(e) => setPayCard(e.target.value)} className="h-9 text-xs" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px] font-semibold" onClick={() => autoBalance('CASH')}>
                    All Cash
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px] font-semibold" onClick={() => autoBalance('UPI')}>
                    All UPI
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px] font-semibold" onClick={() => autoBalance('CARD')}>
                    All Card
                  </Button>
                  {calc.balance > 0.01 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2 text-[11px] font-semibold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-200"
                      onClick={() => setPayCash(String(Math.round((num(payCash) + calc.balance) * 100) / 100))}
                    >
                      + Settle in Cash
                    </Button>
                  )}
                </div>
                <span className={calc.balance > 0.01 ? 'font-bold text-amber-600 text-xs' : 'font-bold text-emerald-700 dark:text-emerald-400 text-xs'}>
                  {calc.balance > 0.01 ? `Outstanding: ${formatINR(calc.balance)}` : '✓ Fully paid'}
                </span>
              </div>
            </div>

            {error && <p className="text-xs font-medium text-destructive">{error}</p>}

            {calc.balance > 0.01 && (
              <div className="rounded-md border border-amber-400 bg-amber-50/90 p-2.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200 space-y-1">
                <div className="font-bold flex items-center justify-between">
                  <span>⚠️ Balance Due: {formatINR(calc.balance)}</span>
                  <span className="text-[10px] font-normal uppercase tracking-wide bg-amber-200/70 dark:bg-amber-900/60 px-1.5 py-0.5 rounded">Credit / Due</span>
                </div>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  This checkout will record an outstanding due of <strong>{formatINR(calc.balance)}</strong> on {booking.guest?.name}&apos;s profile, and will automatically alert staff on future check-ins.
                </p>
              </div>
            )}

            {/* Bottom Action Buttons: Dual buttons when Fooding is ON, Single button when Fooding is OFF */}
            {includeFood ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 border-amber-500/60 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 font-semibold text-xs gap-1.5"
                  onClick={handlePrintFoodBill}
                >
                  <Utensils className="h-3.5 w-3.5 text-amber-600" />
                  Fooding Bill Generate
                </Button>
                <Button
                  className="h-9 bg-emerald-600 hover:bg-emerald-700 font-semibold text-white text-xs gap-1.5"
                  onClick={generateBill}
                  disabled={saving}
                >
                  {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  {calc.balance > 0.01 ? `Check Out (Due: ${formatINR(calc.balance)})` : 'Generate Bill & Check Out'}
                </Button>
              </div>
            ) : (
              <Button
                className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 font-semibold text-white text-xs"
                onClick={generateBill}
                disabled={saving}
              >
                {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {calc.balance > 0.01 ? `Check Out (Due: ${formatINR(calc.balance)})` : 'Generate Bill & Check Out'}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
