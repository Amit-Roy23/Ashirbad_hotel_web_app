import { api, formatINR, formatDate, formatDateTime, formatGovIdDisplay } from '@/lib/hotel-utils'
import { BanquetBill, BanquetBooking } from '@/types/banquet'
import { addDaysStr, slotLabel } from '@/lib/banquet-time'
import { splitGst } from '@/lib/gst'

export function triggerPrintBanquetInvoice(bill: BanquetBill | any, settings: Record<string, string> = {}) {
  if (!bill) return

  const hotelName = settings.hotelName || 'Ashirbad Lodge & Banquets'
  const hotelAddress = settings.hotelAddress || 'Station Road, Kolkata'
  const hotelPhone = settings.hotelPhone || '+91 90000 00000'
  const hotelGstin = settings.hotelGstin || ''

  // GST on: tax invoice copy; GST off: estimate copy
  const isGstCopy = Number(bill.gstAmount || 0) > 0
  const paidAfterAdvance = (bill.payCash || 0) + (bill.payUpi || 0) + (bill.payCard || 0) + (bill.payBank || 0)
  const totalPaid = (bill.advanceApplied || 0) + paidAfterAdvance
  const balance = Math.max(0, Math.round(((bill.grandTotal || 0) - totalPaid) * 100) / 100)

  const paymentModes: string[] = []
  if (bill.advanceApplied > 0) paymentModes.push(`Advance: ${formatINR(bill.advanceApplied)}`)
  if (bill.payCash > 0) paymentModes.push(`Cash: ${formatINR(bill.payCash)}`)
  if (bill.payUpi > 0) paymentModes.push(`UPI: ${formatINR(bill.payUpi)}`)
  if (bill.payCard > 0) paymentModes.push(`Card: ${formatINR(bill.payCard)}`)
  if (bill.payBank > 0) paymentModes.push(`Bank: ${formatINR(bill.payBank)}`)

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${isGstCopy ? `Banquet Invoice ${bill.billNumber}` : 'Banquet Estimate'} - ${hotelName}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background: #ffffff;
      padding: 10mm;
      font-size: 13px;
      line-height: 1.5;
    }
    .invoice-card {
      max-width: 720px;
      margin: 0 auto;
      border: 1.5px solid #065f46;
      border-radius: 10px;
      padding: 24px;
      background: #ffffff;
    }
    .header-banner {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #065f46;
      padding-bottom: 14px;
      margin-bottom: 16px;
    }
    .hotel-name { font-size: 24px; font-weight: 800; color: #065f46; margin-bottom: 2px; }
    .hotel-sub { font-size: 12px; color: #4b5563; margin-bottom: 2px; }
    .invoice-title {
      text-align: right;
    }
    .invoice-badge {
      display: inline-block;
      padding: 4px 12px;
      font-size: 13px;
      font-weight: 800;
      border-radius: 6px;
      background: #065f46;
      color: #ffffff;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-bottom: 16px;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 14px;
      font-size: 12px;
    }
    .meta-row { margin-bottom: 4px; color: #4b5563; }
    .meta-row span.val { color: #111827; font-weight: 600; }
    .table-section {
      width: 100%;
      border-collapse: collapse;
      margin-top: 14px;
      margin-bottom: 16px;
    }
    .table-section th {
      background: #065f46;
      color: #ffffff;
      text-align: left;
      padding: 8px 10px;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .table-section td {
      padding: 8px 10px;
      border-bottom: 1px solid #e5e7eb;
      font-size: 12px;
    }
    .table-section tr:nth-child(even) {
      background: #f9fafb;
    }
    .text-right { text-align: right; }
    .totals-area {
      display: flex;
      justify-content: flex-end;
      margin-top: 12px;
    }
    .totals-box {
      width: 320px;
      font-size: 12px;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      padding: 4px 0;
      color: #374151;
    }
    .tot-row.grand {
      font-size: 15px;
      font-weight: 800;
      color: #065f46;
      border-top: 2px solid #065f46;
      padding-top: 8px;
      margin-top: 4px;
    }
    .tot-row.balance {
      font-size: 13px;
      font-weight: 700;
      color: ${balance > 0.01 ? '#dc2626' : '#059669'};
      border-top: 1px dashed #9ca3af;
      padding-top: 6px;
      margin-top: 4px;
    }
    .terms-box {
      margin-top: 18px;
      padding: 10px;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      font-size: 10px;
      color: #6b7280;
    }
    .signatures {
      display: flex;
      justify-content: space-between;
      margin-top: 36px;
      padding-top: 12px;
    }
    .sig-line {
      width: 180px;
      border-top: 1px solid #9ca3af;
      text-align: center;
      font-size: 11px;
      font-weight: 600;
      color: #374151;
      padding-top: 4px;
    }
    @media print {
      body { padding: 0; }
      .invoice-card { border: none; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="invoice-card">
    <div class="header-banner">
      <div>
        <div class="hotel-name">${hotelName}</div>
        <div class="hotel-sub">Premium Banquets, Luxury Events &amp; Conventions</div>
        <div class="hotel-sub">${hotelAddress}</div>
        <div class="hotel-sub">Phone: ${hotelPhone} ${isGstCopy && hotelGstin ? ` · GSTIN: <b>${hotelGstin}</b>` : ''}</div>
      </div>
      <div class="invoice-title">
        <div class="invoice-badge">${isGstCopy ? 'BANQUET TAX INVOICE (GST COPY)' : 'BANQUET ESTIMATE'}</div>
        ${isGstCopy ? `<div style="font-size: 14px; font-weight: 800; color: #111827;">${bill.billNumber}</div>` : ''}
        <div style="font-size: 11px; color: #6b7280;">Date: ${formatDateTime(bill.createdAt || bill.eventDate)}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div>
        <div style="font-weight: 700; color: #065f46; margin-bottom: 6px; text-transform: uppercase;">Customer &amp; Host Details</div>
        <div class="meta-row">Client / Host: <span class="val">${bill.customerName}</span></div>
        <div class="meta-row">Contact: <span class="val">${bill.customerPhone}</span></div>
        ${bill.companyName ? `<div class="meta-row">Company / Org: <span class="val">${bill.companyName}</span></div>` : ''}
        ${bill.gstNumber ? `<div class="meta-row">Client GSTIN: <span class="val">${bill.gstNumber}</span></div>` : ''}
        ${bill.customerAddress ? `<div class="meta-row">Address: <span class="val">${bill.customerAddress}</span></div>` : ''}
      </div>
      <div>
        <div style="font-weight: 700; color: #065f46; margin-bottom: 6px; text-transform: uppercase;">Function &amp; Venue Details</div>
        <div class="meta-row">Event / Occasion: <span class="val">${bill.eventName}</span></div>
        <div class="meta-row">Banquet Venue: <span class="val">${bill.hallName}</span></div>
        <div class="meta-row">Event Date: <span class="val">${formatDate(bill.eventDate)}</span></div>
        <div class="meta-row">Time Slot: <span class="val">${bill.slot}</span></div>
        <div class="meta-row">Expected Gathering: <span class="val">${bill.guestCount} Guests</span></div>
      </div>
    </div>

    <table class="table-section">
      <thead>
        <tr>
          <th>Description</th>
          <th style="text-align: center;">Details</th>
          <th class="text-right">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><b>Venue / Hall Rental</b> (${bill.hallName})</td>
          <td style="text-align: center;">${/^(MORNING|EVENING|FULL_DAY|CUSTOM)$/.test(bill.slot) ? `${bill.slot} slot` : bill.slot}</td>
          <td class="text-right">${formatINR(bill.hallRent)}</td>
        </tr>
        ${
          bill.foodCharges > 0
            ? `<tr>
          <td><b>Catering &amp; Dining Services</b></td>
          <td style="text-align: center;">${bill.guestCount} Guests</td>
          <td class="text-right">${formatINR(bill.foodCharges)}</td>
        </tr>`
            : ''
        }
        ${
          bill.decorCharges > 0
            ? `<tr>
          <td><b>Stage &amp; Theme Decoration</b></td>
          <td style="text-align: center;">Theme Setup</td>
          <td class="text-right">${formatINR(bill.decorCharges)}</td>
        </tr>`
            : ''
        }
        ${
          bill.soundAvCharges > 0
            ? `<tr>
          <td><b>DJ, Sound System &amp; Audio-Visuals</b></td>
          <td style="text-align: center;">Standard AV</td>
          <td class="text-right">${formatINR(bill.soundAvCharges)}</td>
        </tr>`
            : ''
        }
        ${
          bill.extraCharges > 0
            ? `<tr>
          <td><b>Extra Services / Amenities</b></td>
          <td style="text-align: center;">Add-ons</td>
          <td class="text-right">${formatINR(bill.extraCharges)}</td>
        </tr>`
            : ''
        }
        ${
          bill.discount > 0
            ? `<tr>
          <td style="color: #059669;"><b>Special Event Discount</b></td>
          <td style="text-align: center; color: #059669;">Promotional</td>
          <td class="text-right" style="color: #059669;">-${formatINR(bill.discount)}</td>
        </tr>`
            : ''
        }
      </tbody>
    </table>

    <div class="totals-area">
      <div class="totals-box">
        <div class="tot-row">
          <span>Taxable Subtotal:</span>
          <b>${formatINR(bill.taxableAmount)}</b>
        </div>
        ${isGstCopy ? `
        <div class="tot-row">
          <span>CGST (${splitGst({ ...bill, actualGst: bill.gstAmount }).cgstPercent}%):</span>
          <b>${formatINR(splitGst({ ...bill, actualGst: bill.gstAmount }).cgst)}</b>
        </div>
        <div class="tot-row">
          <span>SGST (${splitGst({ ...bill, actualGst: bill.gstAmount }).sgstPercent}%):</span>
          <b>${formatINR(splitGst({ ...bill, actualGst: bill.gstAmount }).sgst)}</b>
        </div>` : ''}
        <div class="tot-row grand">
          <span>Grand Total:</span>
          <span>${formatINR(bill.grandTotal)}</span>
        </div>
        ${
          bill.advanceApplied > 0
            ? `<div class="tot-row">
          <span>Advance Paid:</span>
          <span style="color: #059669; font-weight: 600;">-${formatINR(bill.advanceApplied)}</span>
        </div>`
            : ''
        }
        <div class="tot-row">
          <span>Settled at Completion:</span>
          <b>${formatINR(paidAfterAdvance)}</b>
        </div>
        <div class="tot-row balance">
          <span>${balance <= 0.01 ? 'Status:' : 'Balance Due:'}</span>
          <span>${balance <= 0.01 ? 'PAID IN FULL' : formatINR(balance)}</span>
        </div>
        ${paymentModes.length > 0 ? `<div style="font-size: 10px; color: #6b7280; margin-top: 4px; text-align: right;">Paid via: ${paymentModes.join(' · ')}</div>` : ''}
      </div>
    </div>

    <div class="terms-box">
      <b>Terms &amp; Conditions:</b><br/>
      ${(bill.terms || '1. 100% payment required upon conclusion of the event.\n2. Incase of any property or sound equipment damage, assessment charges will apply.\n3. Outside catering and liquor permitted only with prior approval.').replace(/\n/g, '<br/>')}
    </div>

    <div class="signatures">
      <div class="sig-line">Guest / Host Signature</div>
      <div class="sig-line">Authorized Signatory / Manager</div>
    </div>
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 300);
    };
  </script>
</body>
</html>
`

  const w = window.open('', '_blank', 'width=840,height=960')
  if (w) {
    w.document.open()
    w.document.write(html)
    w.document.close()
  }
}

interface AdvancePayment {
  date: string
  amount: number
  method: string
  description: string
}

function esc(v: unknown) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Advance receipt for a banquet booking: event details, the estimate and every advance
 * payment received so far (date and mode). Given right after booking; the final GST invoice
 * is made after the event.
 */
export async function triggerPrintBanquetAdvanceReceipt(booking: BanquetBooking) {
  if (!booking) return
  let settings: Record<string, string> = {}
  let payments: AdvancePayment[] = []
  try {
    const [s, p] = await Promise.all([
      api<Record<string, string>>('/api/settings'),
      api<AdvancePayment[]>(`/api/banquet-bookings?advancesFor=${encodeURIComponent(booking.id)}`),
    ])
    settings = s || {}
    payments = Array.isArray(p) ? p : []
  } catch {
    // print with what we have
  }

  const hotelName = settings.hotelName || 'Ashirbad Lodge & Banquets'
  const hotelAddress = settings.hotelAddress || ''
  const hotelPhone = settings.hotelPhone || ''
  const hotelGstin = settings.hotelGstin || ''
  const days = Math.max(1, Number(booking.days) || 1)
  const lastDay = addDaysStr(booking.eventDate.slice(0, 10), days - 1)
  const ratePerDay = Number(booking.hallRatePerDay) || Number(booking.hallRent) / days
  const balance = Math.max(0, Math.round((booking.totalEstimated - booking.advancePaid) * 100) / 100)
  const rows: [string, string, number][] = []
  if (booking.hallRent > 0) rows.push([`Hall rent — ${booking.hall?.name || 'Banquet hall'}`, `${formatINR(ratePerDay)} × ${days} day${days > 1 ? 's' : ''}`, booking.hallRent])
  if (booking.foodTotal > 0)
    rows.push([
      `Catering${booking.foodPackageName ? ` — ${booking.foodPackageName}` : ''}`,
      `${booking.guestCount} guests × ${formatINR(booking.foodRatePerPlate)}${days > 1 ? ` × ${days} days` : ''}`,
      booking.foodTotal,
    ])
  if (booking.decorCharges > 0) rows.push(['Stage & decor', '', booking.decorCharges])
  if (booking.extraCharges > 0) rows.push(['Sound, DJ & extra AV', '', booking.extraCharges])
  if (booking.discount > 0) rows.push(['Discount', '', -booking.discount])

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Advance Receipt ${esc(booking.bookingNumber)} - ${esc(hotelName)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111827; padding: 8mm; font-size: 12.5px; line-height: 1.5; }
    .card { max-width: 720px; margin: 0 auto; border: 1.5px solid #065f46; border-radius: 10px; padding: 22px; }
    .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #065f46; padding-bottom: 12px; }
    .hotel { font-size: 20px; font-weight: 800; color: #065f46; }
    .muted { color: #6b7280; font-size: 11.5px; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #ecfdf5; color: #065f46; font-weight: 700; font-size: 11px; letter-spacing: .5px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 14px; }
    .box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; }
    .box h4 { font-size: 11px; text-transform: uppercase; letter-spacing: .5px; color: #065f46; margin-bottom: 6px; }
    .row { display: flex; justify-content: space-between; gap: 10px; }
    .row span:first-child { color: #6b7280; }
    .row span:last-child { font-weight: 600; text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border-bottom: 1px solid #e5e7eb; padding: 6px 4px; text-align: left; }
    th { background: #f9fafb; font-size: 11.5px; }
    .r { text-align: right; white-space: nowrap; }
    .total td { font-weight: 800; border-top: 2px solid #111827; border-bottom: 0; font-size: 13.5px; }
    .section { margin-top: 16px; font-weight: 700; }
    .sign { display: flex; justify-content: space-between; margin-top: 40px; font-size: 11.5px; color: #374151; }
    .sign div { border-top: 1px solid #9ca3af; padding-top: 4px; width: 200px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div>
        <div class="hotel">${esc(hotelName)}</div>
        ${hotelAddress ? `<div class="muted">${esc(hotelAddress)}</div>` : ''}
        ${hotelPhone ? `<div class="muted">Ph: ${esc(hotelPhone)}</div>` : ''}
        ${hotelGstin ? `<div class="muted">GSTIN: ${esc(hotelGstin)}</div>` : ''}
      </div>
      <div style="text-align:right">
        <div class="badge">BANQUET ADVANCE RECEIPT</div>
        <div style="margin-top:6px; font-weight:700">${esc(booking.bookingNumber)}</div>
        <div class="muted">Booked on ${formatDateTime(booking.createdAt)}</div>
        <div class="muted">Status: ${esc(booking.status)}</div>
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <h4>Host / Client</h4>
        <div class="row"><span>Name</span><span>${esc(booking.customerName)}</span></div>
        <div class="row"><span>Phone</span><span>${esc(booking.customerPhone)}</span></div>
        ${booking.customerAddress ? `<div class="row"><span>Address</span><span>${esc(booking.customerAddress)}</span></div>` : ''}
        ${booking.companyName ? `<div class="row"><span>Company</span><span>${esc(booking.companyName)}</span></div>` : ''}
        ${booking.gstNumber ? `<div class="row"><span>GSTIN</span><span>${esc(booking.gstNumber)}</span></div>` : ''}
        ${booking.idProof ? `<div class="row"><span>ID Proof</span><span>${esc(formatGovIdDisplay(booking.idProof))}</span></div>` : ''}
      </div>
      <div class="box">
        <h4>Event</h4>
        <div class="row"><span>Occasion</span><span>${esc(booking.eventName)}</span></div>
        <div class="row"><span>Hall</span><span>${esc(booking.hall?.name || '')}</span></div>
        <div class="row"><span>Date</span><span>${formatDate(booking.eventDate)}${days > 1 ? ` to ${formatDate(lastDay)} (${days} days)` : ''}</span></div>
        <div class="row"><span>Time</span><span>${esc(slotLabel(booking.slot, booking.startTime, booking.endTime))}</span></div>
        <div class="row"><span>Guests</span><span>${booking.guestCount}</span></div>
      </div>
    </div>

    <div class="section">Booking Estimate</div>
    <table>
      <thead><tr><th>Item</th><th>Details</th><th class="r">Amount</th></tr></thead>
      <tbody>
        ${rows.map(([item, detail, amt]) => `<tr><td>${esc(item)}</td><td class="muted">${esc(detail)}</td><td class="r">${amt < 0 ? '-' : ''}${formatINR(Math.abs(amt))}</td></tr>`).join('')}
        <tr class="total"><td colspan="2">Estimated Total (before GST)</td><td class="r">${formatINR(booking.totalEstimated)}</td></tr>
      </tbody>
    </table>

    <div class="section">Advance Received</div>
    <table>
      <thead><tr><th>#</th><th>Date</th><th>Mode</th><th class="r">Amount</th></tr></thead>
      <tbody>
        ${
          payments.length
            ? payments.map((p, i) => `<tr><td>${i + 1}</td><td>${formatDateTime(p.date)}</td><td>${esc(p.method)}</td><td class="r">${formatINR(p.amount)}</td></tr>`).join('')
            : `<tr><td colspan="4" class="muted" style="text-align:center">${booking.advancePaid > 0 ? 'Advance recorded' : 'No advance received yet'}</td></tr>`
        }
        <tr class="total"><td colspan="3">Total Advance</td><td class="r" style="color:#047857">${formatINR(booking.advancePaid)}</td></tr>
        <tr><td colspan="3" style="font-weight:700">Balance (estimate − advance)</td><td class="r" style="font-weight:700; color:${balance > 0 ? '#dc2626' : '#047857'}">${formatINR(balance)}</td></tr>
      </tbody>
    </table>
    <p class="muted" style="margin-top:10px">The advance is adjusted in the final banquet invoice. GST (CGST + SGST) is added on the final invoice.</p>

    <div class="sign"><div>Customer Signature</div><div>For ${esc(hotelName)}</div></div>
  </div>
</body>
</html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow?.document
  if (!doc) return
  doc.open()
  doc.write(html)
  doc.close()
  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()
    setTimeout(() => document.body.removeChild(iframe), 1000)
  }, 300)
}

export interface BanquetCancelInfo {
  cancelledAt: string
  by: string
  reason: string
  refund: number
  refundMethod: string
  note: string
}

/** Reads the cancellation line the server appends to a cancelled booking's notes. */
export function parseBanquetCancel(notes?: string | null): BanquetCancelInfo | null {
  if (!notes) return null
  const matches = [...notes.matchAll(/\[CANCELLED on ([^\]]*)\]/g)]
  const last = matches[matches.length - 1]
  if (!last) return null
  const parts = last[1].split(' | ')
  const head = parts.shift() || ''
  const byIdx = head.indexOf(' by ')
  const info: BanquetCancelInfo = {
    cancelledAt: byIdx >= 0 ? head.slice(0, byIdx) : head,
    by: byIdx >= 0 ? head.slice(byIdx + 4) : '',
    reason: '',
    refund: 0,
    refundMethod: '',
    note: '',
  }
  for (const p of parts) {
    if (p.startsWith('Reason: ')) info.reason = p.slice(8)
    else if (p.startsWith('Note: ')) info.note = p.slice(6)
    else if (p.startsWith('Refund: ')) {
      const m = p.match(/Refund: ₹([\d.]+)(?: via (.+))?/)
      if (m) {
        info.refund = Number(m[1]) || 0
        info.refundMethod = m[2] || ''
      }
    }
  }
  return info
}

/**
 * Cancellation receipt for a cancelled banquet booking: the event that was booked, the advance
 * taken, what was refunded (and how) and what the hotel kept.
 */
export async function triggerPrintBanquetCancellationReceipt(booking: BanquetBooking) {
  if (!booking) return
  let settings: Record<string, string> = {}
  try {
    settings = (await api<Record<string, string>>('/api/settings')) || {}
  } catch {
    // print with what we have
  }
  const hotelName = settings.hotelName || 'Ashirbad Lodge & Banquets'
  const hotelAddress = settings.hotelAddress || ''
  const hotelPhone = settings.hotelPhone || ''
  const hotelGstin = settings.hotelGstin || ''
  const info = parseBanquetCancel(booking.notes)
  const advance = Number(booking.advancePaid) || 0
  const refund = Math.min(advance, info?.refund || 0)
  const retained = Math.max(0, Math.round((advance - refund) * 100) / 100)
  const days = Math.max(1, Number(booking.days) || 1)
  const lastDay = addDaysStr(booking.eventDate.slice(0, 10), days - 1)

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Cancellation Receipt ${esc(booking.bookingNumber)} - ${esc(hotelName)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111827; padding: 8mm; font-size: 12.5px; line-height: 1.5; }
    .card { max-width: 720px; margin: 0 auto; border: 1.5px solid #991b1b; border-radius: 10px; padding: 22px; }
    .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #991b1b; padding-bottom: 12px; }
    .hotel { font-size: 20px; font-weight: 800; color: #991b1b; }
    .muted { color: #6b7280; font-size: 11.5px; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #fef2f2; color: #991b1b; font-weight: 700; font-size: 11px; letter-spacing: .5px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 14px; }
    .box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; }
    .box h4 { font-size: 11px; text-transform: uppercase; letter-spacing: .5px; color: #991b1b; margin-bottom: 6px; }
    .row { display: flex; justify-content: space-between; gap: 10px; }
    .row span:first-child { color: #6b7280; }
    .row span:last-child { font-weight: 600; text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    td { border-bottom: 1px solid #e5e7eb; padding: 6px 4px; }
    .r { text-align: right; white-space: nowrap; }
    .total td { font-weight: 800; border-top: 2px solid #111827; border-bottom: 0; font-size: 13.5px; }
    .section { margin-top: 16px; font-weight: 700; }
    .sign { display: flex; justify-content: space-between; margin-top: 40px; font-size: 11.5px; color: #374151; }
    .sign div { border-top: 1px solid #9ca3af; padding-top: 4px; width: 200px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div>
        <div class="hotel">${esc(hotelName)}</div>
        ${hotelAddress ? `<div class="muted">${esc(hotelAddress)}</div>` : ''}
        ${hotelPhone ? `<div class="muted">Ph: ${esc(hotelPhone)}</div>` : ''}
        ${hotelGstin ? `<div class="muted">GSTIN: ${esc(hotelGstin)}</div>` : ''}
      </div>
      <div style="text-align:right">
        <div class="badge">BANQUET CANCELLATION RECEIPT</div>
        <div style="margin-top:6px; font-weight:700">${esc(booking.bookingNumber)}</div>
        <div class="muted">Booked on ${formatDateTime(booking.createdAt)}</div>
        ${info?.cancelledAt ? `<div class="muted">Cancelled on ${esc(info.cancelledAt)}</div>` : ''}
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <h4>Host / Client</h4>
        <div class="row"><span>Name</span><span>${esc(booking.customerName)}</span></div>
        <div class="row"><span>Phone</span><span>${esc(booking.customerPhone)}</span></div>
        ${booking.companyName ? `<div class="row"><span>Company</span><span>${esc(booking.companyName)}</span></div>` : ''}
        ${booking.gstNumber ? `<div class="row"><span>GSTIN</span><span>${esc(booking.gstNumber)}</span></div>` : ''}
      </div>
      <div class="box">
        <h4>Cancelled Event</h4>
        <div class="row"><span>Occasion</span><span>${esc(booking.eventName)}</span></div>
        <div class="row"><span>Hall</span><span>${esc(booking.hall?.name || '')}</span></div>
        <div class="row"><span>Date</span><span>${formatDate(booking.eventDate)}${days > 1 ? ` to ${formatDate(lastDay)} (${days} days)` : ''}</span></div>
        <div class="row"><span>Time</span><span>${esc(slotLabel(booking.slot, booking.startTime, booking.endTime))}</span></div>
        <div class="row"><span>Estimate</span><span>${formatINR(booking.totalEstimated)}</span></div>
      </div>
    </div>

    <div class="section">Settlement</div>
    <table>
      <tbody>
        <tr><td>Advance received</td><td class="r">${formatINR(advance)}</td></tr>
        <tr><td>Refunded to customer${info?.refundMethod && refund > 0 ? ` (${esc(info.refundMethod)})` : ''}</td><td class="r">${refund > 0 ? '- ' : ''}${formatINR(refund)}</td></tr>
        <tr class="total"><td>Cancellation charge retained</td><td class="r">${formatINR(retained)}</td></tr>
      </tbody>
    </table>
    ${info?.reason ? `<p style="margin-top:12px"><b>Reason:</b> ${esc(info.reason)}</p>` : ''}
    ${info?.note ? `<p class="muted">Note: ${esc(info.note)}</p>` : ''}
    ${info?.by ? `<p class="muted">Cancelled by ${esc(info.by)}</p>` : ''}
    <p class="muted" style="margin-top:10px">This booking is cancelled and the hall date has been released.</p>

    <div class="sign"><div>Customer Signature</div><div>For ${esc(hotelName)}</div></div>
  </div>
</body>
</html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow?.document
  if (!doc) return
  doc.open()
  doc.write(html)
  doc.close()
  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()
    setTimeout(() => document.body.removeChild(iframe), 1000)
  }, 300)
}
