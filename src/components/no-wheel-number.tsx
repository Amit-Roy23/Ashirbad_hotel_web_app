'use client'

import { useEffect } from 'react'

/**
 * A focused number box changes its value when the mouse wheel scrolls over it. App-wide, drop focus
 * from the number box first, so the page scrolls instead and amounts never change by accident.
 * Covers every number input, including ones not built with the shared <Input>.
 */
export function NoWheelNumber() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const el = document.activeElement
      if (el instanceof HTMLInputElement && el.type === 'number' && e.target instanceof Node && el.contains(e.target)) {
        el.blur()
      }
    }
    // Capture phase, before the browser applies the wheel step to the focused input
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    return () => document.removeEventListener('wheel', onWheel, { capture: true })
  }, [])
  return null
}
