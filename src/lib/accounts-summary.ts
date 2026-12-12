import { prisma } from '@/lib/prisma'
import { billBalance, splitGst } from '@/lib/gst'
import { getDayBook } from '@/lib/daybook'
import { getBanquetStats } from '@/lib/banquet-service'

const r2 = (n: number) => Math.round(n * 100) / 100

export type GstSource = 'ROOM' | 'FOOD' | 'BANQUET' | 'EXTRA'

export interface GstInvoice {
  date: string
  source: GstSource
  number: string
  party: string
  taxable: number
  cgst: number
  sgst: number
  gst: number
  total: number
}

/**
 * GST charged on bills made in the period, from the bills themselves: room checkout bills, food
 * bills (restaurant and room service), banquet invoices and extra bills. Bills without GST
 * (estimates) are not included. This is the GST to be paid to the government for the period.
 */
export async function getGstSummary(from: Date, to: Date) {
  const range = { gte: from, lte: to }
  const [bills, orders, banquet, extra] = await Promise.all([
    prisma.bill.findMany({ where: { createdAt: range, actualGst: { gt: 0 } }, include: { booking: { include: { guest: true } } } }),
    prisma.foodOrder.findMany({ where: { createdAt: range, taxAmount: { gt: 0 }, status: { not: 'CANCELLED' } }, include: { booking: { include: { guest: true } }, room: true } }),
    prisma.banquetBill.findMany({ where: { createdAt: range, gstAmount: { gt: 0 } } }),
    prisma.extraBill.findMany({ where: { createdAt: range, gstAmount: { gt: 0 }, status: 'ACTIVE' } }),
  ])
  const invoices: GstInvoice[] = []
  const push = (source: GstSource, date: Date, number: string, party: string, taxable: number, g: { cgst: number; sgst: number; total: number }) =>
    invoices.push({ date: date.toISOString(), source, number, party, taxable: r2(taxable), cgst: g.cgst, sgst: g.sgst, gst: r2(g.total), total: r2(taxable + g.total) })

  for (const b of bills) {
    const taxable = Math.max(0, b.billedRoomTotal + (b.foodTotal || 0) + b.extraCharges - b.discount)
    push('ROOM', b.createdAt, b.billNumber, b.corporateName || b.booking?.guest?.name || '', taxable, splitGst(b))
  }
  for (const o of orders) {
    const taxable = o.subtotal > 0 ? o.subtotal : o.total - o.taxAmount
    const label = o.room ? `Room ${o.room.number}${o.booking?.guest ? ` - ${o.booking.guest.name}` : ''}` : o.tableNo ? `Table ${o.tableNo}` : 'Restaurant'
    push('FOOD', o.createdAt, `Food #${o.id.slice(-5)}`, label, taxable, splitGst({ gstPercent: o.cgstPercent + o.sgstPercent, cgstPercent: o.cgstPercent, sgstPercent: o.sgstPercent, actualGst: o.taxAmount }))
  }
  for (const b of banquet) {
    push('BANQUET', b.createdAt, b.billNumber, b.companyName || b.customerName, b.taxableAmount, splitGst({ gstPercent: b.gstPercent, cgstPercent: b.cgstPercent, sgstPercent: b.sgstPercent, actualGst: b.gstAmount }))
  }
  for (const b of extra) {
    push('EXTRA', b.createdAt, b.billNumber, b.company || b.customerName, b.subtotal - b.discount, splitGst({ gstPercent: b.cgstPercent + b.sgstPercent, cgstPercent: b.cgstPercent, sgstPercent: b.sgstPercent, actualGst: b.gstAmount }))
  }
  invoices.sort((a, b) => a.date.localeCompare(b.date))

  const label: Record<GstSource, string> = { ROOM: 'Room bills', FOOD: 'Food bills', BANQUET: 'Banquet invoices', EXTRA: 'Extra bills' }
  const rows = (Object.keys(label) as GstSource[]).map((source) => {
    const list = invoices.filter((i) => i.source === source)
    return {
      source,
      label: label[source],
      count: list.length,
      taxable: r2(list.reduce((s, i) => s + i.taxable, 0)),
      cgst: r2(list.reduce((s, i) => s + i.cgst, 0)),
      sgst: r2(list.reduce((s, i) => s + i.sgst, 0)),
      gst: r2(list.reduce((s, i) => s + i.gst, 0)),
    }
  })
  const totals = rows.reduce(
    (t, r) => ({ count: t.count + r.count, taxable: r2(t.taxable + r.taxable), cgst: r2(t.cgst + r.cgst), sgst: r2(t.sgst + r.sgst), gst: r2(t.gst + r.gst) }),
    { count: 0, taxable: 0, cgst: 0, sgst: 0, gst: 0 }
  )
  return { rows, totals, invoices }
}

/** Money still to be collected right now, from every kind of bill, and staff advances to recover */
export async function getOutstanding() {
  const [bills, extra, banquet, staffPays] = await Promise.all([
    prisma.bill.findMany({ select: { grandTotal: true, advanceApplied: true, payCash: true, payUpi: true, payCard: true, carriedForward: true } }),
    prisma.extraBill.findMany({ where: { status: 'ACTIVE' }, select: { grandTotal: true, paid: true } }),
    getBanquetStats().catch(() => null),
    prisma.staffPayment.findMany({ select: { type: true, amount: true, recovered: true } }),
  ])
  const rooms = r2(bills.reduce((s, b) => s + billBalance(b), 0))
  const extraDue = r2(extra.reduce((s, b) => s + Math.max(0, b.grandTotal - b.paid), 0))
  const banquetDue = r2(Number(banquet?.invoiceOutstanding || 0) + Number(banquet?.bookingsOutstanding || 0))
  const given = staffPays.filter((p) => p.type === 'ADVANCE').reduce((s, p) => s + p.amount, 0)
  const recovered = staffPays.filter((p) => p.type === 'SALARY').reduce((s, p) => s + (p.recovered || 0), 0)
  const returned = staffPays.filter((p) => p.type === 'ADVANCE_RETURN').reduce((s, p) => s + p.amount, 0)
  const staffAdvance = r2(Math.max(0, given - recovered - returned))
  return { rooms, banquet: banquetDue, extra: extraDue, total: r2(rooms + banquetDue + extraDue), staffAdvance }
}

// ============ Cash in hand and shift handover ============

const startOfTodayIST = () => {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
  return new Date(`${ist}T00:00:00+05:30`)
}

/** Cash in hand now = cash counted at the last handover + cash received − cash paid out since then */
export async function getCashPosition() {
  const last = await prisma.cashHandover.findFirst({ orderBy: { periodEnd: 'desc' } })
  const since = last ? last.periodEnd : startOfTodayIST()
  const now = new Date()
  const book = await getDayBook(since, now)
  // Entries exactly at the handover moment belong to the earlier shift
  const entries = book.entries.filter((e) => new Date(e.date).getTime() > since.getTime() || !last)
  const cashIn = r2(entries.filter((e) => e.direction === 'IN').reduce((s, e) => s + e.cash, 0))
  const cashOut = r2(entries.filter((e) => e.direction === 'OUT').reduce((s, e) => s + e.cash, 0))
  const openingCash = last ? last.countedCash : 0
  return {
    since: since.toISOString(),
    now: now.toISOString(),
    firstHandover: !last,
    holder: last?.toUser || null,
    lastHandover: last,
    openingCash,
    cashIn,
    cashOut,
    expectedCash: r2(openingCash + cashIn - cashOut),
    entries: entries.filter((e) => e.cash !== 0),
  }
}

export class HandoverError extends Error {}

export async function createHandover(data: Record<string, unknown>, fromUser: string) {
  const toUser = String(data.toUser || '').trim()
  const toPin = String(data.toPin || '').trim()
  const counted = r2(Number(data.countedCash))
  if (!fromUser) throw new HandoverError('Sign in first: the person handing over must be signed in')
  if (!toUser) throw new HandoverError('Choose who is taking over')
  if (toUser.toLowerCase() === fromUser.toLowerCase()) throw new HandoverError('Hand over to a different person')
  if (!Number.isFinite(counted) || counted < 0) throw new HandoverError('Enter the cash counted in hand')
  // The person taking over confirms with their own PIN that they received this cash
  const receiver = await prisma.user.findFirst({ where: { name: toUser, active: true } })
  if (!receiver) throw new HandoverError(`${toUser} is not an active user`)
  if (!toPin || receiver.pin !== toPin) throw new HandoverError(`Wrong PIN for ${toUser}. The person taking over must enter their own PIN.`)

  const pos = await getCashPosition()
  const openingCash = pos.firstHandover && data.openingCash !== undefined && data.openingCash !== '' ? r2(Math.max(0, Number(data.openingCash) || 0)) : pos.openingCash
  const expected = r2(openingCash + pos.cashIn - pos.cashOut)
  const difference = r2(counted - expected)
  const note = String(data.note || '').trim() || null
  if (Math.abs(difference) > 0.009 && !note) throw new HandoverError(`Cash is ${difference > 0 ? 'more' : 'less'} than expected by ₹${Math.abs(difference).toFixed(2)}. Write a note explaining it.`)
  return prisma.cashHandover.create({
    data: {
      fromUser,
      toUser: receiver.name,
      periodStart: new Date(pos.since),
      periodEnd: new Date(),
      openingCash,
      cashIn: pos.cashIn,
      cashOut: pos.cashOut,
      expectedCash: expected,
      countedCash: counted,
      difference,
      note,
    },
  })
}
