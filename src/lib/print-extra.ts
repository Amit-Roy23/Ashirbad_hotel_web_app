import { formatDate, formatDateTime, formatINR } from '@/lib/hotel-utils'
import { splitGst } from '@/lib/gst'
import { BILL_CSS } from '@/lib/print-invoice'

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

/**
 * Extra bill, printed in the same layout as the main room bill: lodge header, invoice details on the
 * left and customer on the right, the charges, subtotal, CGST / SGST, grand total and the payment history.
 */
export function printExtraBill(bill: any, settings: Record<string, string> = {}) {
  const hotelName = settings.hotelName || 'Ashirbad Lodge'
  const hotelAddress = settings.hotelAddress || ''
  const hotelPhone = settings.hotelPhone || ''
  const hotelGstin = settings.hotelGstin || ''
  const isGstCopy = Number(bill.gstAmount || 0) > 0
  const gst = splitGst({ gstPercent: Number(bill.cgstPercent || 0) + Number(bill.sgstPercent || 0), cgstPercent: bill.cgstPercent, sgstPercent: bill.sgstPercent, actualGst: bill.gstAmount })
  const discount = Number(bill.discount || 0)
  const subtotal = Math.round((Number(bill.subtotal || 0) - discount) * 100) / 100
  const cancelled = bill.status === 'CANCELLED'
  const pays: any[] = (bill.payments || []).filter((p: any) => p.kind !== 'REFUND')
  const refunds: any[] = (bill.payments || []).filter((p: any) => p.kind === 'REFUND')
  const totalPaid = Math.round(pays.reduce((t, p) => t + Number(p.amount || 0), 0) * 100) / 100
  const balance = cancelled ? 0 : Math.max(0, Math.round((Number(bill.grandTotal || 0) - Number(bill.paid || 0)) * 100) / 100)
  const modeName: Record<string, string> = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank' }

  const itemRows = (bill.items || [])
    .map(
      (it: any) => `
      <div class="row">
        <span>${esc(it.description)}${Number(it.qty) !== 1 ? ` — ${it.qty} × ${formatINR(it.rate)}` : ''}${it.addedAt ? ` <span style="color:#6b7280;font-size:11px">(added ${formatDate(it.addedAt)})</span>` : ''}</span>
        <span class="semi-bold">${formatINR(it.amount)}</span>
      </div>`
    )
    .join('')
  const histRows = [...pays, ...refunds]
    .map(
      (p: any, i: number) => `
        <tr>
          <td>${i + 1}</td>
          <td>${formatDateTime(p.date)}</td>
          <td>${p.kind === 'REFUND' ? 'Refund' : esc(p.note || 'Payment')}</td>
          <td>${esc(modeName[p.method] || p.method)}</td>
          <td class="num ${p.kind === 'REFUND' ? 'red' : ''}">${p.kind === 'REFUND' ? '−' : ''}${formatINR(Math.abs(Number(p.amount || 0)))}</td>
        </tr>`
    )
    .join('')

  printHtml(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${isGstCopy ? `Invoice ${esc(bill.billNumber)}` : 'Estimate'} - ${esc(hotelName)}</title>
  <style>
${BILL_CSS}  </style>
</head>
<body>
  <div class="invoice-card">
    <div class="text-center">
      <div class="hotel-name">${esc(hotelName)}</div>
      ${hotelAddress ? `<div class="hotel-sub">${esc(hotelAddress)}</div>` : ''}
      ${hotelPhone ? `<div class="hotel-sub">Ph: ${esc(hotelPhone)}</div>` : ''}
      ${isGstCopy && hotelGstin ? `<div class="hotel-sub semi-bold">GSTIN: ${esc(hotelGstin)}</div>` : ''}
      <div class="badge">${isGstCopy ? 'TAX INVOICE (GST COPY)' : 'ESTIMATE'}</div>
      ${cancelled ? `<div class="badge" style="background:#fef2f2;color:#b91c1c;margin-left:6px">CANCELLED</div>` : ''}
    </div>

    <div class="divider"></div>

    <div class="meta-grid">
      <div class="meta-col">
        ${isGstCopy ? `<div class="meta-row">Invoice No: <span class="val">${esc(bill.billNumber)}</span></div>` : ''}
        <div class="meta-row">Date: <span class="val">${formatDateTime(bill.createdAt)}</span></div>
        ${bill.roomNumber ? `<div class="meta-row">Room No: <span class="val">${esc(bill.roomNumber)}</span></div>` : ''}
        <div class="meta-row">Bill Type: <span class="val">Extra Bill</span></div>
      </div>
      <div class="meta-col text-right">
        <div class="meta-row">Guest: <span class="val">${esc(bill.customerName || 'Guest')}</span></div>
        <div class="meta-row">Phone: <span class="val">${esc(bill.phone || 'N/A')}</span></div>
        ${bill.address ? `<div class="meta-row">Address: <span class="val">${esc(bill.address)}</span></div>` : ''}
        ${bill.company ? `<div class="meta-row">Company: <span class="val">${esc(bill.company)}</span></div>` : ''}
        ${bill.gstin ? `<div class="meta-row">Company GSTIN: <span class="val">${esc(bill.gstin)}</span></div>` : ''}
      </div>
    </div>

    <div class="divider"></div>

    <div class="table-section">
      ${itemRows}
      ${discount > 0 ? `
      <div class="row green">
        <span>Discount</span>
        <span class="semi-bold">-${formatINR(discount)}</span>
      </div>` : ''}
      <div class="row semi-bold">
        <span>Subtotal</span>
        <span>${formatINR(subtotal)}</span>
      </div>
      ${isGstCopy ? `
      <div class="row">
        <span>CGST (${gst.cgstPercent}%)</span>
        <span class="semi-bold">${formatINR(gst.cgst)}</span>
      </div>
      <div class="row">
        <span>SGST (${gst.sgstPercent}%)</span>
        <span class="semi-bold">${formatINR(gst.sgst)}</span>
      </div>` : ''}
      <div class="row total">
        <span>Grand Total</span>
        <span class="green">${formatINR(bill.grandTotal)}</span>
      </div>
    </div>

    <div class="hist-title">Payment History</div>
    <table class="hist">
      <thead><tr><th>#</th><th>Date</th><th>Payment</th><th>Mode</th><th class="num">Amount</th></tr></thead>
      <tbody>${histRows || '<tr><td colspan="5" style="text-align:center;color:#6b7280">No payments recorded yet</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="4">Total Paid</td><td class="num green">${formatINR(totalPaid)}</td></tr>
        <tr><td colspan="4">${cancelled ? 'Status' : balance > 0.01 ? 'Balance Due' : 'Status'}</td><td class="num ${!cancelled && balance > 0.01 ? 'red' : 'green'}">${cancelled ? 'Cancelled' : balance > 0.01 ? formatINR(balance) : 'Fully Paid'}</td></tr>
      </tfoot>
    </table>
    ${cancelled && bill.cancelReason ? `<p style="margin-top:10px;font-size:12px;color:#b91c1c">Cancelled: ${esc(bill.cancelReason)}</p>` : ''}
    ${!cancelled && bill.notes ? `<p style="margin-top:10px;font-size:12px;color:#4b5563">${esc(bill.notes)}</p>` : ''}

    <div class="footer-note">
      ${isGstCopy ? '' : 'This is an estimate (no GST charged), not a tax invoice.<br>'}
      Thank you for staying with us! Please visit again.
    </div>
  </div>
</body>
</html>`)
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
