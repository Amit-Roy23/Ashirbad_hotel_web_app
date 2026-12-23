import { prisma } from '@/lib/prisma'
import { takeBillNumber } from '@/lib/bill-number'
import { computeGst, gstPairError } from '@/lib/gst'

/**
 * Extra bills: a bill for anything outside the checkout bill (laundry, damage, extra bed, transport,
 * a walk-in service...). Line items, optional CGST/SGST, payments now or later, cancel with refund.
 *
 * Money: every payment is an ExtraBillPayment row plus a ledger INCOME row (category EXTRA_BILL) on
 * the day it is received, so it shows in Accounts on that day. A refund on cancel is a ledger REFUND.
 */

export class ExtraBillError extends Error {}

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : 0
}
const text = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v).trim()
  return s || null
}
const MODES = ['CASH', 'UPI', 'CARD', 'BANK']

export interface ExtraBillItem {
  description: string
  qty: number
  rate: number
  amount: number
  /** Set on a charge added after the bill was made */
  addedAt?: string
  addedBy?: string | null
}

type User = { name?: string | null }

async function settingsMap() {
  const rows = await prisma.setting.findMany()
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, string>
}

function parseItems(raw: unknown): ExtraBillItem[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new ExtraBillError('Add at least one item')
  if (raw.length > 40) throw new ExtraBillError('At most 40 items on one bill')
  return raw.map((it, i) => {
    const o = (it || {}) as Record<string, unknown>
    const description = text(o.description)
    const qty = r2(num(o.qty) || 1)
    const rate = r2(num(o.rate))
    if (!description) throw new ExtraBillError(`Item ${i + 1}: enter what it is for`)
    if (qty <= 0) throw new ExtraBillError(`Item ${i + 1}: quantity must be more than 0`)
    if (rate < 0) throw new ExtraBillError(`Item ${i + 1}: rate cannot be negative`)
    return { description, qty, rate, amount: r2(qty * rate) }
  })
}

/** Works out the bill from items, discount and GST rates (the same maths the screen shows) */
export function extraBillTotals(items: ExtraBillItem[], discount: number, cgst: number, sgst: number) {
  const subtotal = r2(items.reduce((s, it) => s + it.amount, 0))
  const disc = r2(Math.max(0, discount))
  if (disc > subtotal + 0.001) throw new ExtraBillError('Discount cannot be more than the items total')
  const taxable = r2(subtotal - disc)
  const gst = computeGst(taxable, cgst, sgst)
  return { subtotal, discount: disc, taxable, cgst: gst.cgst, sgst: gst.sgst, gstAmount: gst.total, grandTotal: r2(taxable + gst.total) }
}

function payments(data: Record<string, unknown>) {
  return MODES.map((m) => ({ method: m, amount: r2(Math.max(0, num(data[`pay${m[0]}${m.slice(1).toLowerCase()}`]))) })).filter((p) => p.amount > 0)
}

export async function createExtraBill(data: Record<string, unknown>, user: User) {
  const customerName = text(data.customerName)
  if (!customerName) throw new ExtraBillError('Enter the customer name')
  const items = parseItems(data.items)
  const withGst = data.withGst === true
  const cgst = withGst ? num(data.cgstPercent) : 0
  const sgst = withGst ? num(data.sgstPercent) : 0
  const gstErr = gstPairError(cgst, sgst)
  if (gstErr) throw new ExtraBillError(gstErr)
  if (withGst && cgst + sgst === 0) throw new ExtraBillError('GST is on but CGST and SGST are 0%')
  const t = extraBillTotals(items, num(data.discount), cgst, sgst)
  if (t.grandTotal <= 0) throw new ExtraBillError('The bill total must be more than 0')
  const pays = payments(data)
  const paid = r2(pays.reduce((s, p) => s + p.amount, 0))
  if (paid > t.grandTotal + 0.01) throw new ExtraBillError(`Payment ${paid} is more than the bill total ${t.grandTotal}`)
  const settings = await settingsMap()
  const gstin = text(data.gstin)?.toUpperCase() || null

  return prisma.$transaction(async (tx) => {
    const billNumber = await takeBillNumber(tx, t.gstAmount > 0, settings)
    const bill = await tx.extraBill.create({
      data: {
        billNumber,
        withGst: t.gstAmount > 0,
        customerName,
        phone: text(data.phone),
        address: text(data.address),
        company: text(data.company),
        gstin,
        roomNumber: text(data.roomNumber),
        bookingId: text(data.bookingId),
        items: JSON.stringify(items),
        subtotal: t.subtotal,
        discount: t.discount,
        cgstPercent: t.gstAmount > 0 ? cgst : 0,
        sgstPercent: t.gstAmount > 0 ? sgst : 0,
        gstAmount: t.gstAmount,
        grandTotal: t.grandTotal,
        paid,
        notes: text(data.notes),
        createdBy: user.name || null,
      },
    })
    for (const p of pays) await recordPayment(tx, bill, p.method, p.amount, 'PAYMENT', null, user)
    return bill
  })
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

async function recordPayment(
  tx: Tx,
  bill: { id: string; billNumber: string; withGst: boolean; customerName: string },
  method: string,
  amount: number,
  kind: 'PAYMENT' | 'REFUND',
  note: string | null,
  user: User
) {
  const payment = await tx.extraBillPayment.create({
    data: { extraBillId: bill.id, kind, method, amount: kind === 'REFUND' ? -amount : amount, note, createdBy: user.name || null },
  })
  const ref = bill.withGst ? bill.billNumber : 'estimate'
  await tx.ledgerEntry.create({
    data: {
      date: payment.date,
      type: kind === 'REFUND' ? 'EXPENSE' : 'INCOME',
      category: kind === 'REFUND' ? 'REFUND' : 'EXTRA_BILL',
      description: kind === 'REFUND' ? `Refund on cancelled extra bill (${ref}) - ${bill.customerName}` : `Extra bill (${ref}) - ${bill.customerName}`,
      amount,
      method,
      source: 'AUTO',
      vendor: bill.customerName,
      refId: payment.id,
    },
  })
  return payment
}

export async function addExtraBillPayment(data: Record<string, unknown>, user: User) {
  const id = text(data.id)
  if (!id) throw new ExtraBillError('Bill id required')
  const amount = r2(num(data.amount))
  const method = MODES.includes(String(data.method)) ? String(data.method) : 'CASH'
  if (amount <= 0) throw new ExtraBillError('Enter the amount received')
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ExtraBill" WHERE "id" = ${id} FOR UPDATE`
    const bill = await tx.extraBill.findUnique({ where: { id } })
    if (!bill) throw new ExtraBillError('Extra bill not found')
    if (bill.status === 'CANCELLED') throw new ExtraBillError('This bill is cancelled')
    const balance = r2(bill.grandTotal - bill.paid)
    if (amount > balance + 0.01) throw new ExtraBillError(`Only ₹${balance.toFixed(2)} is due on this bill`)
    await recordPayment(tx, bill, method, amount, 'PAYMENT', text(data.note), user)
    return tx.extraBill.update({ where: { id }, data: { paid: r2(bill.paid + amount) } })
  })
}

/**
 * Add more charges to a bill already made (e.g. more laundry the next day). The bill total is worked
 * out again with the bill's own discount and GST rates. Money taken with it is recorded as a payment
 * now (ledger INCOME on today, so it shows in Accounts); the rest stays due on the bill.
 */
export async function addExtraBillCharge(data: Record<string, unknown>, user: User) {
  const id = text(data.id)
  if (!id) throw new ExtraBillError('Bill id required')
  const added = parseItems(data.items).map((it) => ({ ...it, addedAt: new Date().toISOString(), addedBy: user.name || null }))
  const pays = payments(data)
  const payNow = r2(pays.reduce((s, p) => s + p.amount, 0))
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ExtraBill" WHERE "id" = ${id} FOR UPDATE`
    const bill = await tx.extraBill.findUnique({ where: { id } })
    if (!bill) throw new ExtraBillError('Extra bill not found')
    if (bill.status === 'CANCELLED') throw new ExtraBillError('This bill is cancelled')
    let old: ExtraBillItem[] = []
    try {
      old = JSON.parse(bill.items)
    } catch {
      old = []
    }
    const items = [...old, ...added]
    if (items.length > 40) throw new ExtraBillError('At most 40 items on one bill')
    const t = extraBillTotals(items, bill.discount, bill.cgstPercent, bill.sgstPercent)
    const balance = r2(t.grandTotal - bill.paid)
    if (payNow > balance + 0.01) throw new ExtraBillError(`Payment ${payNow} is more than the new balance ${balance}`)
    const updated = await tx.extraBill.update({
      where: { id },
      data: { items: JSON.stringify(items), subtotal: t.subtotal, gstAmount: t.gstAmount, grandTotal: t.grandTotal, paid: r2(bill.paid + payNow) },
    })
    for (const p of pays) await recordPayment(tx, bill, p.method, p.amount, 'PAYMENT', 'With added charge', user)
    return { bill: updated, addedTotal: r2(t.grandTotal - bill.grandTotal), paidNow: payNow }
  })
}

/** Cancel (Admin PIN checked by the route). Money already received is refunded on the cancel date. */
export async function cancelExtraBill(data: Record<string, unknown>, user: User) {
  const id = text(data.id)
  const reason = text(data.reason)
  if (!id) throw new ExtraBillError('Bill id required')
  if (!reason) throw new ExtraBillError('Give a reason for cancelling')
  const method = MODES.includes(String(data.refundMethod)) ? String(data.refundMethod) : 'CASH'
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ExtraBill" WHERE "id" = ${id} FOR UPDATE`
    const bill = await tx.extraBill.findUnique({ where: { id } })
    if (!bill) throw new ExtraBillError('Extra bill not found')
    if (bill.status === 'CANCELLED') throw new ExtraBillError('Already cancelled')
    if (bill.paid > 0.005) await recordPayment(tx, bill, method, bill.paid, 'REFUND', reason, user)
    return tx.extraBill.update({
      where: { id },
      data: { status: 'CANCELLED', paid: 0, cancelledBy: user.name || null, cancelReason: reason },
    })
  })
}

export function serializeExtraBill<T extends { items: string; grandTotal: number; paid: number; status: string }>(b: T) {
  let items: ExtraBillItem[] = []
  try {
    items = JSON.parse(b.items)
  } catch {
    items = []
  }
  return { ...b, items, balance: b.status === 'CANCELLED' ? 0 : r2(Math.max(0, b.grandTotal - b.paid)) }
}

export async function listExtraBills(opts: { from?: Date; to?: Date; id?: string | null }) {
  const rows = await prisma.extraBill.findMany({
    where: {
      ...(opts.id ? { id: opts.id } : {}),
      ...(opts.from || opts.to ? { createdAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {}),
    },
    include: { payments: { orderBy: { date: 'asc' } } },
    orderBy: { createdAt: 'desc' },
    take: 500,
  })
  return rows.map(serializeExtraBill)
}
