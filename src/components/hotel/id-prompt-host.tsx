'use client'

import { useEffect, useRef, useState } from 'react'
import { IdCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { GOV_ID_TYPES, GovIdType, validateGovId } from '@/lib/hotel-utils'
import { registerIdPromptHost, type IdPromptRequest } from '@/lib/id-prompt'

/** Shows the "ID needed to check in" prompt requested through askGuestId */
export function IdPromptHost() {
  const [request, setRequest] = useState<IdPromptRequest | null>(null)
  const [idType, setIdType] = useState<GovIdType>('AADHAAR')
  const [idNumber, setIdNumber] = useState('')
  const [error, setError] = useState('')
  const requestRef = useRef<IdPromptRequest | null>(null)

  useEffect(
    () =>
      registerIdPromptHost((req) => {
        requestRef.current?.resolve(null)
        requestRef.current = req
        setRequest(req)
        setIdType('AADHAAR')
        setIdNumber('')
        setError('')
      }),
    []
  )

  function finish(result: string | null) {
    const req = requestRef.current
    requestRef.current = null
    setRequest(null)
    req?.resolve(result)
  }

  function submit() {
    const check = validateGovId(idType, idNumber)
    if (!check.valid) return setError(check.error || 'Enter a valid ID number')
    finish(check.formatted)
  }

  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && finish(null)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <IdCard className="h-4 w-4 text-emerald-600" /> Guest ID needed
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">{request?.message}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <div className="grid grid-cols-3 gap-2">
            <Select
              value={idType}
              onValueChange={(v: GovIdType) => {
                setIdType(v)
                setError('')
              }}
            >
              <SelectTrigger className="h-9 text-xs" aria-label="ID type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GOV_ID_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value} className="text-xs">
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              autoFocus
              className="col-span-2 h-9 font-mono text-xs uppercase"
              placeholder={GOV_ID_TYPES.find((t) => t.value === idType)?.placeholder || 'ID number'}
              value={idNumber}
              onChange={(e) => {
                const raw = e.target.value
                setIdNumber(idType === 'AADHAAR' ? raw.replace(/\D/g, '').slice(0, 12) : raw.toUpperCase())
                if (error) setError('')
              }}
              aria-invalid={!!error}
            />
          </div>
          <p className="min-h-[18px] text-xs text-red-600">{error}</p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => finish(null)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-emerald-600 text-white hover:bg-emerald-700">
              Save ID &amp; Check In
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
