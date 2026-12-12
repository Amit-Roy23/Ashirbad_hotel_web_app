/**
 * Welcome screen shown after a guest checks in (walk-in or arriving advance booking).
 * Any screen calls showWelcome(); the WelcomeHost on the page displays it.
 */
export interface WelcomeInfo {
  bookingId: string
  guestId?: string | null
  guestName: string
  phone?: string | null
  roomNumber: string
  checkOut?: string | Date | null
  guestCount?: number
  /** ID photos already attached at check-in; when 0 the welcome screen offers to scan the ID */
  idPhotos?: number
}

type Listener = (w: WelcomeInfo) => void
const listeners = new Set<Listener>()

export function showWelcome(info: WelcomeInfo) {
  listeners.forEach((l) => l(info))
}

export function onWelcome(l: Listener) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const DEFAULT_WELCOME =
  'Welcome to {hotel}, {name}! Your room is {room}. Check-out: {checkout}. For anything you need, call reception at {phone}. We wish you a pleasant stay.'

/** Fill the welcome template from Settings with this guest's details */
export function welcomeText(template: string | undefined, values: Record<string, string>) {
  return (template && template.trim() ? template : DEFAULT_WELCOME).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
}

interface CheckedInBooking {
  id?: string
  guestId?: string | null
  checkOut?: string | Date | null
  guestCount?: number | null
  guest?: { id?: string; name?: string | null; phone?: string | null } | null
  room?: { number?: string | number | null } | null
}

/** Show the welcome screen from the booking the server returned after a check-in */
export function welcomeFromBooking(b: unknown, fallbackRoom?: string | number) {
  const x = (b || {}) as CheckedInBooking
  if (!x.id) return
  showWelcome({
    bookingId: x.id,
    guestId: x.guestId || x.guest?.id,
    guestName: x.guest?.name || 'Guest',
    phone: x.guest?.phone,
    roomNumber: String(x.room?.number ?? fallbackRoom ?? ''),
    checkOut: x.checkOut,
    guestCount: x.guestCount || undefined,
  })
}
