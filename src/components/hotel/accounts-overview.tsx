'use client'

import { useEffect, useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api, apiAs, exportCSV, formatDate, formatDateTime, formatINR, printTableReport } from '@/lib/hotel-utils'
import { getCachedUser } from './user-context'
import { toast } from '@/hooks/use-toast'
import { ArrowRightLeft, Download, History, Loader2, Printer } from 'lucide-react'

const r2 = (n: number) => Math.round(n * 100) / 100
const money = (n: number) => `${n < 0 ? '−' : ''}${formatINR(Math.abs(n))}`

interface Entry {
  direction: 'IN' | 'OUT'
  source: string
  amount: number
}

interface Summary {
  gst: {
    rows: { source: string; label: string; count: number; taxable: number; cgst: number; sgst: number; gst: number }[]
    totals: { count: number; taxable: number; cgst: number; sgst: number; gst: number }
    invoices: { date: string; source: string; number: string; party: string; taxable: number; cgst: number; sgst: number; gst: number; total: number }[]
  }
  outstanding: { rooms: number; banquet: number; extra: number; total: number; staffAdvance: number }
}

// Day Book sources grouped into account heads
const IN_HEADS: [string, string[]][] = [
  ['Rooms (bills, advances, dues)', ['ROOM_BILL', 'DUE_COLLECTED', 'BILL_CORRECTION', 'ROOM_ADVANCE', 'PART_PAYMENT']],
  ['Restaurant & room food', ['RESTAURANT', 'ROOM_FOOD']],
  ['Banquet', ['BANQUET_ADVANCE', 'BANQUET_PAYMENT']],
  ['Extra bills', ['EXTRA_BILL']],
  ['Other income', ['OTHER_INCOME']],
]
const OUT_HEADS: [string, string[]][] = [
  ['Expenses', ['EXPENSE']],
  ['Salaries', ['SALARY']],
  ['Staff advances', ['STAFF_ADVANCE']],
  ['Inventory purchases', ['INVENTORY']],
  ['Refunds', ['REFUND']],
]

/** Account totals by head, GST for the period, money still to collect, and cash in hand with shift handover */
export function AccountsOverview({ from, to, entries, refreshKey = 0 }: { from: string; to: string; entries: Entry[]; refreshKey?: number }) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [gstOpen, setGstOpen] = useState(false)

  useEffect(() => {
    let alive = true
    api<Summary>(`/api/accounts-summary?from=${from}&to=${to || from}`)
      .then((d) => alive && setSummary(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [from, to, refreshKey])

  const heads = useMemo(() => {
    const sum = (dir: 'IN' | 'OUT', sources: string[]) =>
      r2(entries.filter((e) => e.direction === dir && sources.includes(e.source)).reduce((s, e) => (dir === 'IN' ? s + e.amount : s + e.amount), 0))
    const ins = IN_HEADS.map(([label, src]) => ({ label, amount: sum('IN', src) }))
    const outs = OUT_HEADS.map(([label, src]) => ({ label, amount: sum('OUT', src) }))
    const totalIn = r2(ins.reduce((s, h) => s + h.amount, 0))
    const totalOut = r2(outs.reduce((s, h) => s + h.amount, 0))
    return { ins, outs, totalIn, totalOut, net: r2(totalIn - totalOut) }
  }, [entries])

  const period = from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`

  function printAccounts() {
    const rows: (string | number)[][] = [
      ...heads.ins.map((h) => ['Money in', h.label, formatINR(h.amount)]),
      ['Money in', 'TOTAL IN', formatINR(heads.totalIn)],
      ...heads.outs.map((h) => ['Money out', h.label, formatINR(h.amount)]),
      ['Money out', 'TOTAL OUT', formatINR(heads.totalOut)],
      ['', 'NET (in − out)', money(heads.net)],
    ]
    if (summary) {
      rows.push(['GST', `GST on bills (${summary.gst.totals.count})`, formatINR(summary.gst.totals.gst)])
      rows.push(['GST', 'CGST', formatINR(summary.gst.totals.cgst)])
      rows.push(['GST', 'SGST', formatINR(summary.gst.totals.sgst)])
      rows.push(['To collect (today)', 'Rooms', formatINR(summary.outstanding.rooms)])
      rows.push(['To collect (today)', 'Banquet', formatINR(summary.outstanding.banquet)])
      rows.push(['To collect (today)', 'Extra bills', formatINR(summary.outstanding.extra)])
      rows.push(['To collect (today)', 'Staff advances to recover', formatINR(summary.outstanding.staffAdvance)])
    }
    printTableReport('Total Accounts', ['Group', 'Head', 'Amount'], rows, period)
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardContent className="space-y-1.5 p-4 text-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Total accounts · {period}</p>
              <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={printAccounts}>
                <Printer className="h-3.5 w-3.5" /> Print
              </Button>
            </div>
            {heads.ins.map((h) => (
              <Row key={h.label} label={h.label} value={formatINR(h.amount)} />
            ))}
            <Row label="Total money in" value={formatINR(heads.totalIn)} bold tone="green" />
            <div className="border-t pt-1.5" />
            {heads.outs.map((h) => (
              <Row key={h.label} label={h.label} value={formatINR(h.amount)} />
            ))}
            <Row label="Total money out" value={formatINR(heads.totalOut)} bold tone="red" />
            <div className="border-t pt-1.5">
              <Row label={heads.net < 0 ? 'Net (loss)' : 'Net (profit)'} value={money(heads.net)} bold tone={heads.net < 0 ? 'red' : 'green'} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1.5 p-4 text-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">GST on bills · {period}</p>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={!summary?.gst.invoices.length} onClick={() => setGstOpen(true)}>
                Details
              </Button>
            </div>
            {!summary ? (
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
            ) : (
              <>
                {summary.gst.rows.map((r) => (
                  <Row key={r.source} label={`${r.label} (${r.count})`} value={formatINR(r.gst)} />
                ))}
                <div className="border-t pt-1.5" />
                <Row label="CGST" value={formatINR(summary.gst.totals.cgst)} />
                <Row label="SGST" value={formatINR(summary.gst.totals.sgst)} />
                <Row label="Total GST" value={formatINR(summary.gst.totals.gst)} bold tone="green" />
                <p className="text-[10px] text-muted-foreground">On {formatINR(summary.gst.totals.taxable)} taxable value. Estimates (no GST) are not counted.</p>
              </>
            )}
          </CardContent>
        </Card>

        <div className="space-y-3">
          <Card>
            <CardContent className="space-y-1.5 p-4 text-sm">
              <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Still to collect (today)</p>
              {!summary ? (
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              ) : (
                <>
                  <Row label="Room bills due" value={formatINR(summary.outstanding.rooms)} />
                  <Row label="Banquet due" value={formatINR(summary.outstanding.banquet)} />
                  <Row label="Extra bills due" value={formatINR(summary.outstanding.extra)} />
                  <Row label="Total due" value={formatINR(summary.outstanding.total)} bold tone={summary.outstanding.total > 0 ? 'red' : undefined} />
                  <Row label="Staff advances to recover" value={formatINR(summary.outstanding.staffAdvance)} />
                </>
              )}
            </CardContent>
          </Card>
          <CashInHand refreshKey={refreshKey} />
        </div>
      </div>

      {gstOpen && summary && (
        <Dialog open onOpenChange={(o) => !o && setGstOpen(false)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>GST bills · {period}</DialogTitle>
              <DialogDescription>
                {summary.gst.totals.count} bill(s) · CGST {formatINR(summary.gst.totals.cgst)} · SGST {formatINR(summary.gst.totals.sgst)} · total {formatINR(summary.gst.totals.gst)}
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              {(['print', 'csv'] as const).map((k) => (
                <Button
                  key={k}
                  size="sm"
                  variant="outline"
                  className="gap-1"
                  onClick={() => {
                    const headers = ['Date', 'Type', 'Bill', 'Party', 'Taxable', 'CGST', 'SGST', 'GST', 'Total']
                    const rows = summary.gst.invoices.map((i) => [formatDate(i.date), i.source, i.number, i.party, i.taxable, i.cgst, i.sgst, i.gst, i.total])
                    if (k === 'csv') exportCSV(`gst-${from}-to-${to}`, headers, rows)
                    else printTableReport('GST Bills', headers, rows.map((r) => r.map((v, j) => (j >= 4 ? formatINR(Number(v)) : v))), period)
                  }}
                >
                  {k === 'csv' ? <Download className="h-3.5 w-3.5" /> : <Printer className="h-3.5 w-3.5" />} {k === 'csv' ? 'CSV' : 'Print'}
                </Button>
              ))}
            </div>
            <div className="space-y-1 text-xs">
              {summary.gst.invoices.map((i, n) => (
                <div key={n} className="flex justify-between gap-2 border-b py-1">
                  <span>
                    {formatDate(i.date)} · <b>{i.number}</b> · {i.party}
                  </span>
                  <span className="whitespace-nowrap">
                    {formatINR(i.taxable)} + <b>{formatINR(i.gst)}</b>
                  </span>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function Row({ label, value, bold, tone }: { label: string; value: string; bold?: boolean; tone?: 'green' | 'red' }) {
  const color = tone === 'green' ? 'text-emerald-700 dark:text-emerald-400' : tone === 'red' ? 'text-red-600' : ''
  return (
    <div className={`flex justify-between gap-2 ${bold ? 'font-bold' : ''} ${color}`}>
      <span className={bold || tone ? '' : 'text-muted-foreground'}>{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  )
}

interface Handover {
  id: string
  fromUser: string
  toUser: string
  periodStart: string
  periodEnd: string
  openingCash: number
  cashIn: number
  cashOut: number
  expectedCash: number
  countedCash: number
  difference: number
  note?: string | null
}

interface CashData {
  position: {
    since: string
    firstHandover: boolean
    holder: string | null
    openingCash: number
    cashIn: number
    cashOut: number
    expectedCash: number
  }
  history: Handover[]
}

/** Cash in hand since the last handover, and the handover to the next person */
function CashInHand({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<CashData | null>(null)
  const [reload, setReload] = useState(0)
  const [handing, setHanding] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    let alive = true
    api<CashData>('/api/cash-handover')
      .then((d) => alive && setData(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [refreshKey, reload])

  if (!data) {
    return (
      <Card>
        <CardContent className="p-4">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
        </CardContent>
      </Card>
    )
  }
  const p = data.position
  return (
    <Card className="border-amber-200 dark:border-amber-900">
      <CardContent className="space-y-1.5 p-4 text-sm">
        <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">Cash in hand now</p>
        <p className="text-2xl font-extrabold">{money(p.expectedCash)}</p>
        <p className="text-[11px] text-muted-foreground">
          {p.holder ? `With ${p.holder} since ${formatDateTime(p.since)}` : `Since ${formatDateTime(p.since)} (no handover yet)`}
        </p>
        <Row label={p.firstHandover ? 'Opening cash' : 'Cash taken over'} value={formatINR(p.openingCash)} />
        <Row label="+ Cash received" value={formatINR(p.cashIn)} />
        <Row label="− Cash paid out" value={formatINR(p.cashOut)} />
        <div className="flex gap-2 pt-1">
          <Button size="sm" className="flex-1 gap-1 bg-amber-600 text-white hover:bg-amber-700" onClick={() => setHanding(true)}>
            <ArrowRightLeft className="h-3.5 w-3.5" /> Hand over cash
          </Button>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => setHistoryOpen(true)} disabled={data.history.length === 0}>
            <History className="h-3.5 w-3.5" /> History
          </Button>
        </div>
      </CardContent>
      {handing && (
        <HandoverDialog
          position={p}
          onClose={() => setHanding(false)}
          onSaved={() => {
            setHanding(false)
            setReload((n) => n + 1)
          }}
        />
      )}
      {historyOpen && (
        <Dialog open onOpenChange={(o) => !o && setHistoryOpen(false)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Cash handovers</DialogTitle>
              <DialogDescription>Every shift change with the cash counted and the expected amount.</DialogDescription>
            </DialogHeader>
            <Button
              size="sm"
              variant="outline"
              className="w-fit gap-1"
              onClick={() =>
                printTableReport(
                  'Cash Handovers',
                  ['When', 'From', 'To', 'Taken over', 'Cash in', 'Cash out', 'Expected', 'Counted', 'Difference', 'Note'],
                  data.history.map((h) => [formatDateTime(h.periodEnd), h.fromUser, h.toUser, formatINR(h.openingCash), formatINR(h.cashIn), formatINR(h.cashOut), formatINR(h.expectedCash), formatINR(h.countedCash), money(h.difference), h.note || ''])
                )
              }
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
            <div className="space-y-2">
              {data.history.map((h) => (
                <div key={h.id} className="rounded-lg border p-3 text-xs">
                  <div className="flex flex-wrap justify-between gap-2">
                    <b>
                      {h.fromUser} → {h.toUser}
                    </b>
                    <span className="text-muted-foreground">{formatDateTime(h.periodEnd)}</span>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    Taken over {formatINR(h.openingCash)} + in {formatINR(h.cashIn)} − out {formatINR(h.cashOut)} = expected {formatINR(h.expectedCash)}
                  </p>
                  <p>
                    Counted <b>{formatINR(h.countedCash)}</b>
                    {Math.abs(h.difference) > 0.009 && (
                      <span className={h.difference < 0 ? 'text-red-600' : 'text-amber-700'}> · {h.difference < 0 ? 'short' : 'extra'} {formatINR(Math.abs(h.difference))}</span>
                    )}
                    {h.note ? ` · ${h.note}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  )
}

function HandoverDialog({ position, onClose, onSaved }: { position: CashData['position']; onClose: () => void; onSaved: () => void }) {
  const me = getCachedUser()
  const [users, setUsers] = useState<{ name: string; active: boolean }[]>([])
  const [toUser, setToUser] = useState('')
  const [toPin, setToPin] = useState('')
  const [opening, setOpening] = useState('')
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ name: string; active: boolean }[]>('/api/users')
      .then((u) => setUsers((Array.isArray(u) ? u : []).filter((x) => x.active && x.name !== me?.name)))
      .catch(() => {})
  }, [me?.name])

  const openingCash = position.firstHandover && opening !== '' ? Math.max(0, parseFloat(opening) || 0) : position.openingCash
  const expected = r2(openingCash + position.cashIn - position.cashOut)
  const c = parseFloat(counted)
  const diff = Number.isFinite(c) ? r2(c - expected) : 0

  async function save() {
    if (!me?.name) return setError('Sign in first: the person handing over must be signed in')
    if (!toUser) return setError('Choose who is taking over')
    if (!Number.isFinite(c) || c < 0) return setError('Count the cash and enter it')
    if (Math.abs(diff) > 0.009 && !note.trim()) return setError('Cash does not match: write a note explaining the difference')
    if (!toPin.trim()) return setError(`${toUser} must enter their PIN to confirm`)
    setSaving(true)
    setError('')
    try {
      await apiAs('/api/cash-handover', me, {
        method: 'POST',
        body: JSON.stringify({ toUser, toPin: toPin.trim(), countedCash: c, note: note.trim(), openingCash: position.firstHandover ? opening : undefined }),
      })
      toast({ variant: 'success', title: 'Cash handed over', description: `${formatINR(c)} to ${toUser}` })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Hand over cash</DialogTitle>
          <DialogDescription>
            {me?.name ? `${me.name} hands over the cash box.` : 'Sign in first.'} The person taking over checks the count and confirms with their PIN.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
          {position.firstHandover ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Opening cash today</span>
              <Input type="number" min="0" className="h-8 w-28" aria-label="Opening cash" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" />
            </div>
          ) : (
            <Row label="Cash taken over" value={formatINR(position.openingCash)} />
          )}
          <Row label="+ Cash received" value={formatINR(position.cashIn)} />
          <Row label="− Cash paid out" value={formatINR(position.cashOut)} />
          <Row label="Cash that should be in hand" value={money(expected)} bold />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ho-count">Cash counted (₹)</Label>
            <Input id="ho-count" type="number" min="0" value={counted} onChange={(e) => setCounted(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Hand over to</Label>
            <Select value={toUser} onValueChange={setToUser}>
              <SelectTrigger className="w-full" aria-label="Hand over to">
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                {users.map((u) => (
                  <SelectItem key={u.name} value={u.name}>
                    {u.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {Number.isFinite(c) && (
          <p className={`rounded p-2 text-xs ${Math.abs(diff) < 0.01 ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-950/40'}`}>
            {Math.abs(diff) < 0.01 ? 'Cash matches.' : `Cash is ${diff < 0 ? 'short' : 'extra'} by ${formatINR(Math.abs(diff))}. Write a note.`}
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="ho-note">Note</Label>
          <Input id="ho-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={Math.abs(diff) > 0.009 ? 'Why is it different? (required)' : 'Optional'} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ho-pin">{toUser ? `${toUser}'s PIN` : 'PIN of the person taking over'}</Label>
          <Input id="ho-pin" type="password" inputMode="numeric" autoComplete="off" value={toPin} onChange={(e) => setToPin(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button className="w-full bg-amber-600 text-white hover:bg-amber-700" disabled={saving} onClick={save}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Confirm handover
        </Button>
      </DialogContent>
    </Dialog>
  )
}
