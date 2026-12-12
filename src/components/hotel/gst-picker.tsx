'use client'

import { useState } from 'react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { GST_RATE_PRESETS, MAX_GST_RATE } from '@/lib/gst'

const fmt = (n: number) => String(Math.round(n * 100) / 100)

/**
 * GST rate for a bill. CGST and SGST are always equal halves of the chosen rate
 * (5% = CGST 2.5% + SGST 2.5%), so a GST bill never shows one of them as 0.
 * Keeps the { cgst, sgst } shape so callers store the two halves as before.
 */
export function GstPicker({
  cgst,
  sgst,
  onChange,
  disabled,
  allowNone = true,
  presets,
  label = 'GST rate',
}: {
  cgst: number
  sgst: number
  onChange: (next: { cgst: number; sgst: number }) => void
  disabled?: boolean
  /** Offer "No GST" (estimate). Off where GST is switched on/off elsewhere */
  allowNone?: boolean
  /** Combined rates offered as buttons (default 5, 12, 18) */
  presets?: readonly number[]
  label?: string
}) {
  const total = Math.round((Number(cgst || 0) + Number(sgst || 0)) * 100) / 100
  const base = presets && presets.length ? presets : GST_RATE_PRESETS
  const options = Array.from(new Set([...(allowNone ? [0] : []), ...base, ...(total > 0 ? [total] : [])])).sort((a, b) => a - b)
  const [custom, setCustom] = useState('')
  const pick = (rate: number) => {
    const half = Math.round((rate / 2) * 100) / 100
    onChange({ cgst: half, sgst: half })
  }

  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-foreground">{label}</Label>
      <div className="flex flex-wrap gap-1">
        {options.map((r) => (
          <button
            key={r}
            type="button"
            disabled={disabled}
            onClick={() => pick(r)}
            aria-pressed={total === r}
            className={`h-9 min-w-14 rounded border px-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
              total === r ? 'border-emerald-600 bg-emerald-600 text-white' : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            {r === 0 ? 'No GST' : `${fmt(r)}%`}
          </button>
        ))}
        <Input
          type="number"
          inputMode="decimal"
          min="0"
          max={MAX_GST_RATE}
          step="0.5"
          placeholder="Other %"
          aria-label="Other GST rate"
          disabled={disabled}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onBlur={() => {
            const n = Number(custom)
            if (custom !== '' && !isNaN(n) && n >= 0 && n <= MAX_GST_RATE) pick(n)
            setCustom('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          className="h-9 w-24 text-xs"
        />
      </div>
      <p className="text-[11px] text-muted-foreground">
        {total > 0 ? `CGST ${fmt(total / 2)}% + SGST ${fmt(total / 2)}% = ${fmt(total)}%` : 'No GST (estimate)'}
      </p>
    </div>
  )
}
