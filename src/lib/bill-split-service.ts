import { prisma } from '@/lib/prisma'
import { takeBillNumber } from '@/lib/bill-number'
import { computeGst } from '@/lib/gst'

/**
 * Split bill for a shared room: one room bill becomes 2–4 separate invoices, each with its own
 * guest name, company / GSTIN and share of the charges. The shares always add up exactly to the
 * room bill (taxable value and GST), so nothing is lost or double counted. Payments, dues and the
 * accounts stay on the room bill; the split invoices are the copies handed to each guest.
 */

export class BillSplitError extends Error {}

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : 0
}
const text = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v).trim()
  return s || null
}

/** Taxable value printed on the room bill (room + food on the bill + extra − discount) */
export function billTaxable(b: { billedRoomTotal: number; foodTotal: number; extraCharges: number; discount: number }) {
  return r2(Math.max(0, b.billedRoomTotal + (b.foodTotal || 0) + b.extraCharges - b.discount))
}

export async function createBillSplit(data: Record<string, unknown>, user: { name?: string | null }) {
  const billId = text(data.billId)
  if (!billId) throw new BillSplitError('Bill id required')
  const raw = Array.isArray(data.parts) ? (data.parts as Record<string, unknown>[]) : []
  if (raw.length < 2 || raw.length > 4) throw new BillSplitError('Split the bill into 2 to 4 parts')
  const rows = await prisma.setting.findMany()
  const settings = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, string>

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${billId} FOR UPDATE`
    const bill = await tx.bill.findUnique({ where: { id: billId }, include: { splits: true } })
    if (!bill) throw new BillSplitError('Bill not found')
    if (bill.splits.length) throw new BillSplitError('This bill is already split. Remove the split first to change it.')
    const taxable = billTaxable(bill)
    if (taxable <= 0) throw new BillSplitError('This bill has nothing to split')

    const parts = raw.map((p, i) => {
      const name = text(p.name)
      if (!name) throw new BillSplitError(`Part ${i + 1}: enter the guest name`)
      const share = r2(num(p.taxable))
      if (share <= 0) throw new BillSplitError(`Part ${i + 1}: amount must be more than 0`)
      return {
        name,
        phone: text(p.phone),
        address: text(p.address),
        company: text(p.company),
        gstin: text(p.gstin)?.toUpperCase() || null,
        description: text(p.description) || `Room ${bill.roomNumber || ''} rent — shared room, part ${i + 1}`.replace('  ', ' '),
        taxable: share,
      }
    })
    const sum = r2(parts.reduce((s, p) => s + p.taxable, 0))
    if (Math.abs(sum - taxable) > 0.01) {
      throw new BillSplitError(`The parts add up to ₹${sum.toFixed(2)} but the bill is ₹${taxable.toFixed(2)} before GST`)
    }

    // GST of each part at the bill's rates; the last part takes the rounding so the GST adds up exactly
    const c = bill.cgstPercent || 0
    const s = bill.sgstPercent || 0
    let gstLeft = r2(bill.actualGst || 0)
    const withGst = gstLeft > 0
    const created: Awaited<ReturnType<typeof tx.billSplit.create>>[] = []
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      const gst = i === parts.length - 1 ? gstLeft : Math.min(gstLeft, computeGst(p.taxable, c, s).total)
      gstLeft = r2(gstLeft - gst)
      const billNumber = await takeBillNumber(tx, withGst, settings)
      created.push(
        await tx.billSplit.create({
          data: {
            billId,
            part: i + 1,
            billNumber,
            ...p,
            cgstPercent: withGst ? c : 0,
            sgstPercent: withGst ? s : 0,
            gstAmount: gst,
            total: r2(p.taxable + gst),
            createdBy: user.name || null,
          },
        })
      )
    }
    return { bill, splits: created }
  })
}

/** Remove a split (Admin PIN checked by the route) so it can be made again */
export async function removeBillSplit(billId: string) {
  const bill = await prisma.bill.findUnique({ where: { id: billId }, include: { splits: true } })
  if (!bill) throw new BillSplitError('Bill not found')
  if (!bill.splits.length) throw new BillSplitError('This bill is not split')
  await prisma.billSplit.deleteMany({ where: { billId } })
  return bill
}
