import { formatDate, formatDateTime, formatINR } from '@/lib/hotel-utils'
import { splitGst } from '@/lib/gst'

/**
 * Print layouts for extra bills and split (shared room) invoices.
 * With GST: "TAX INVOICE (GST COPY)" with the invoice number and lodge GSTIN.
 * Without GST: "ESTIMATE" with no bill number and no GSTIN.
 */

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

export function printHtml(html: string) {
  const iframe = document.createElement('iframe')
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow?.document
  if (!doc) return
  doc.open()
  doc.write(html)
  doc.close()
  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()
    setTimeout(() => iframe.remove(), 1000)
  }, 300)
}

interface Party {
  name: string
  phone?: string | null
  address?: string | null
  company?: string | null
  gstin?: string | null
}

interface Doc {
  title: string
  isGst: boolean
  number?: string
  date: string | Date
  party: Party
  meta: [string, string][]
  lines: { description: string; qty?: number; rate?: number; amount: number }[]
  subtotal: number
  discount?: number
  cgstPercent: number
  sgstPercent: number
  gstAmount: number
  total: number
  footer?: [string, string, string?][]
  note?: string
}

function invoiceHtml(d: Doc, settings: Record<string, string>) {
  const hotelName = settings.hotelName || 'Ashirbad Lodge'
  const gstin = settings.hotelGstin || ''
  const gst = splitGst({ gstPercent: d.cgstPercent + d.sgstPercent, cgstPercent: d.cgstPercent, sgstPercent: d.sgstPercent, actualGst: d.gstAmount })
  const taxable = Math.round((d.subtotal - (d.discount || 0)) * 100) / 100
  const rows = d.lines
    .map(
      (l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td class="r">${l.qty ?? ''}</td><td class="r">${l.rate !== undefined ? formatINR(l.rate) : ''}</td><td class="r">${formatINR(l.amount)}</td></tr>`
    )
    .join('')
  const tot = (label: string, value: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${value}</td></tr>`
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.isGst ? `Invoice ${d.number || ''}` : 'Estimate')} - ${esc(hotelName)}</title>
<style>
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: Arial, sans-serif; font-size: 12px; color: #111827; }
.wrap { max-width: 720px; margin: 0 auto; }
.head { text-align: center; border-bottom: 2px solid #047857; padding-bottom: 8px; }
.head h1 { font-size: 20px; color: #065f46; }
.sub { font-size: 11px; color: #4b5563; margin-top: 2px; }
.badge { display: inline-block; margin-top: 6px; padding: 3px 10px; border: 1px solid #047857; border-radius: 4px; color: #047857; font-weight: 700; letter-spacing: .5px; }
.grid { display: flex; justify-content: space-between; gap: 16px; margin: 12px 0; }
.grid div p { margin: 2px 0; }
.label { color: #6b7280; }
table { width: 100%; border-collapse: collapse; }
.items th { background: #ecfdf5; text-align: left; padding: 6px; border-bottom: 1px solid #a7f3d0; font-size: 11px; }
.items td { padding: 6px; border-bottom: 1px solid #e5e7eb; }
.r { text-align: right; }
.totals { width: 280px; margin-left: auto; margin-top: 10px; }
.totals td { padding: 4px 6px; }
.grand td { font-size: 14px; font-weight: 700; border-top: 2px solid #111827; }
.muted { color: #6b7280; font-size: 11px; }
.foot { margin-top: 28px; display: flex; justify-content: space-between; font-size: 11px; color: #4b5563; }
</style></head><body><div class="wrap">
<div class="head">
  <h1>${esc(hotelName)}</h1>
  ${settings.hotelAddress ? `<div class="sub">${esc(settings.hotelAddress)}</div>` : ''}
  ${settings.hotelPhone ? `<div class="sub">Phone: ${esc(settings.hotelPhone)}</div>` : ''}
  ${d.isGst && gstin ? `<div class="sub"><b>GSTIN: ${esc(gstin)}</b></div>` : ''}
  <div class="badge">${d.isGst ? `${esc(d.title)} — TAX INVOICE (GST COPY)` : `${esc(d.title)} — ESTIMATE`}</div>
</div>
<div class="grid">
  <div>
    <p class="label">Bill to</p>
    <p><b>${esc(d.party.name)}</b></p>
    ${d.party.company ? `<p>${esc(d.party.company)}</p>` : ''}
    ${d.party.address ? `<p>${esc(d.party.address)}</p>` : ''}
    ${d.party.phone ? `<p>Phone: ${esc(d.party.phone)}</p>` : ''}
    ${d.isGst && d.party.gstin ? `<p>GSTIN: <b>${esc(d.party.gstin)}</b></p>` : ''}
  </div>
  <div style="text-align:right">
    ${d.isGst && d.number ? `<p>Invoice No: <b>${esc(d.number)}</b></p>` : ''}
    <p>Date: <b>${formatDateTime(d.date)}</b></p>
    ${d.meta.map(([k, v]) => `<p>${esc(k)}: <b>${esc(v)}</b></p>`).join('')}
  </div>
</div>
<table class="items"><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table class="totals">
  ${tot('Subtotal', formatINR(d.subtotal))}
  ${d.discount ? tot('Discount', `−${formatINR(d.discount)}`) : ''}
  ${d.isGst ? tot('Taxable value', formatINR(taxable)) : ''}
  ${d.isGst ? tot(`CGST (${gst.cgstPercent}%)`, formatINR(gst.cgst)) : ''}
  ${d.isGst ? tot(`SGST (${gst.sgstPercent}%)`, formatINR(gst.sgst)) : ''}
  ${tot('Total', formatINR(d.total), 'grand')}
  ${(d.footer || []).map(([k, v, cls]) => tot(k, v, cls || '')).join('')}
</table>
${d.note ? `<p class="muted" style="margin-top:10px">${esc(d.note)}</p>` : ''}
<div class="foot"><span>Thank you. Please visit again.</span><span>Authorised signatory</span></div>
</div></body></html>`
}

export function printExtraBill(bill: any, settings: Record<string, string> = {}) {
  const isGst = Number(bill.gstAmount || 0) > 0
  printHtml(
    invoiceHtml(
      {
        title: 'BILL',
        isGst,
        number: bill.billNumber,
        date: bill.createdAt,
        party: { name: bill.customerName, phone: bill.phone, address: bill.address, company: bill.company, gstin: bill.gstin },
        meta: bill.roomNumber ? [['Room No', String(bill.roomNumber)]] : [],
        lines: (bill.items || []).map((it: any) => ({ description: it.description, qty: it.qty, rate: it.rate, amount: it.amount })),
        subtotal: bill.subtotal,
        discount: bill.discount,
        cgstPercent: bill.cgstPercent,
        sgstPercent: bill.sgstPercent,
        gstAmount: bill.gstAmount,
        total: bill.grandTotal,
        // Estimates double as a receipt; GST invoices show no paid amounts
        footer: isGst
          ? []
          : [
              ['Paid', formatINR(bill.paid || 0)],
              ['Balance', formatINR(Math.max(0, bill.grandTotal - (bill.paid || 0)))],
            ],
        note: bill.status === 'CANCELLED' ? `CANCELLED${bill.cancelReason ? `: ${bill.cancelReason}` : ''}` : bill.notes || undefined,
      },
      settings
    )
  )
}

/** One part of a shared-room bill, printed as that guest's own invoice */
export function printSplitInvoice(split: any, parent: any, settings: Record<string, string> = {}) {
  const isGst = Number(split.gstAmount || 0) > 0
  const booking = parent.booking || {}
  printHtml(
    invoiceHtml(
      {
        title: 'ROOM BILL',
        isGst,
        number: split.billNumber,
        date: split.createdAt,
        party: { name: split.name, phone: split.phone, address: split.address, company: split.company, gstin: split.gstin },
        meta: [
          ['Room No', String(parent.roomNumber || booking.room?.number || '')],
          ['Stay', `${formatDate(parent.invoiceCheckIn || booking.checkIn)} to ${formatDate(parent.invoiceCheckOut || booking.actualCheckOut || booking.checkOut)} (${parent.days || 1} night${parent.days === 1 ? '' : 's'})`],
          ['Shared room', `part ${split.part}`],
        ],
        lines: [{ description: split.description, qty: 1, rate: split.taxable, amount: split.taxable }],
        subtotal: split.taxable,
        cgstPercent: split.cgstPercent,
        sgstPercent: split.sgstPercent,
        gstAmount: split.gstAmount,
        total: split.total,
      },
      settings
    )
  )
}
