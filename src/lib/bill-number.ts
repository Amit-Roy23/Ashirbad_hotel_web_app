import type { Prisma } from '@prisma/client'

/**
 * Next bill number, taken atomically from the Settings counter. GST bills use the invoice series
 * (INV-0001...), bills without GST the estimate series (EST-0001...). Room bills, extra bills and
 * split invoices share these series, so a number is never used twice.
 */
export async function takeBillNumber(tx: Prisma.TransactionClient, withGst: boolean, settings: Record<string, string>) {
  const key = withGst ? 'invoiceCounter' : 'estimateCounter'
  const prefix = (withGst ? settings.invoicePrefix || 'INV' : settings.estimatePrefix || 'EST').trim() || (withGst ? 'INV' : 'EST')
  const start = parseInt(settings[key]) || 1
  await tx.setting.upsert({ where: { key }, update: {}, create: { key, value: String(start) } })
  for (let guard = 0; guard < 1000; guard++) {
    const rows = await tx.$queryRaw<{ value: string }[]>`
      UPDATE "Setting" SET "value" = (COALESCE(NULLIF(regexp_replace("value", '[^0-9]', '', 'g'), '')::int, 1) + 1)::text
      WHERE "key" = ${key} RETURNING "value"`
    const n = (parseInt(rows[0]?.value) || 2) - 1
    const number = `${prefix}-${String(n).padStart(4, '0')}`
    // Skip numbers already used (e.g. after the counter was set back in Settings)
    const used =
      (await tx.bill.findUnique({ where: { billNumber: number } })) ||
      (await tx.extraBill.findUnique({ where: { billNumber: number } })) ||
      (await tx.billSplit.findUnique({ where: { billNumber: number } }))
    if (!used) return number
  }
  throw new Error('Could not allocate a bill number')
}
