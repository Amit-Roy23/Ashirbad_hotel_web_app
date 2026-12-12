/**
 * GST is always shown and charged as two equal halves: CGST and SGST (intra-state supply).
 * The combined rate is set in Settings (e.g. 5% = CGST 2.5% + SGST 2.5%, 12%, 18%) and can be
 * changed per bill; the two halves are always the same, so neither is ever 0 when GST is on.
 */
/** Common combined GST rates offered as one-tap choices */
export const GST_RATE_PRESETS = [5, 12, 18] as const
/** Highest combined GST rate allowed (CGST + SGST) */
export const MAX_GST_RATE = 40
/** @deprecated kept for older callers; any half up to MAX_GST_RATE / 2 is allowed now */
export const GST_HALF_RATES = [0, 2.5] as const

/** One half (CGST or SGST): a number from 0 to 20 with at most 2 decimals */
export function isValidHalfRate(v: unknown): boolean {
  if (v === '' || v === null || v === undefined) return false
  const n = Number(v)
  return !isNaN(n) && n >= 0 && n <= MAX_GST_RATE / 2 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6
}

/** Why a CGST / SGST pair is not allowed (null when it is fine): both valid and always equal */
export function gstPairError(c: unknown, s: unknown): string | null {
  if (!isValidHalfRate(c) || !isValidHalfRate(s)) return `CGST and SGST must each be between 0% and ${MAX_GST_RATE / 2}%`
  if (Math.abs(Number(c) - Number(s)) > 1e-9) return 'CGST and SGST must be the same rate (e.g. 2.5% + 2.5%)'
  return null
}

/** Settings value → allowed half rate (legacy/unknown values fall back to 2.5) */
export function normalizeHalfRate(v: unknown, fallback = 2.5): number {
  return isValidHalfRate(v) ? Number(v) : fallback
}

/**
 * CGST / SGST from Settings (`lodgingCgst`/`lodgingSgst`, `foodCgst`/`foodSgst`) as an equal pair.
 * Older settings saved with unequal halves (e.g. 2.5 + 0) are evened out keeping the same total.
 */
export function gstPairFromSettings(settings: Record<string, string | undefined>, prefix: 'lodging' | 'food' | 'banquet', fallbackHalf = 2.5) {
  const c = normalizeHalfRate(settings[`${prefix}Cgst`], fallbackHalf)
  const s = normalizeHalfRate(settings[`${prefix}Sgst`], fallbackHalf)
  const half = Math.round(((c + s) / 2) * 100) / 100
  return { cgst: half, sgst: half }
}

export interface GstSplitInput {
  gstPercent?: number | null
  actualGst?: number | null
  gstAmount?: number | null
  cgstPercent?: number | null
  sgstPercent?: number | null
}

export interface GstSplit {
  cgstPercent: number
  sgstPercent: number
  cgst: number
  sgst: number
  total: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * CGST / SGST rates and amounts of a bill. Bills saved before the split existed only have the
 * combined rate; those are shown as two equal halves.
 */
export function splitGst(b: GstSplitInput): GstSplit {
  const total = Number(b.actualGst ?? b.gstAmount ?? 0)
  const combined = Number(b.gstPercent || 0)
  let c = Number(b.cgstPercent || 0)
  let s = Number(b.sgstPercent || 0)
  if (Math.abs(c + s - combined) > 0.001) {
    c = combined / 2
    s = combined / 2
  }
  if (c + s <= 0 || total <= 0) return { cgstPercent: 0, sgstPercent: 0, cgst: 0, sgst: 0, total }
  // CGST and SGST are always equal halves (older bills saved as e.g. 2.5% + 0% print as 1.25% + 1.25%)
  const half = (c + s) / 2
  const cgst = r2(total / 2)
  return { cgstPercent: half, sgstPercent: half, cgst, sgst: r2(total - cgst), total }
}

/** Tax amounts for a taxable value at the given CGST / SGST rates */
export function computeGst(taxable: number, cgstPercent: number, sgstPercent: number) {
  const cgst = r2((Math.max(0, taxable) * cgstPercent) / 100)
  const sgst = r2((Math.max(0, taxable) * sgstPercent) / 100)
  return { cgst, sgst, total: r2(cgst + sgst) }
}

export interface BillMoney {
  grandTotal?: number | null
  advanceApplied?: number | null
  payCash?: number | null
  payUpi?: number | null
  payCard?: number | null
  carriedForward?: number | null
}

/** Money received on a bill (advance / part payments applied + payments at or after checkout) */
export function billReceived(b: BillMoney): number {
  return r2(Number(b.advanceApplied || 0) + Number(b.payCash || 0) + Number(b.payUpi || 0) + Number(b.payCard || 0))
}

/** Amount still owed on a bill; dues moved into a later bill (carriedForward) are no longer owed here */
export function billBalance(b: BillMoney): number {
  return Math.max(0, r2(Number(b.grandTotal || 0) - billReceived(b) - Number(b.carriedForward || 0)))
}
