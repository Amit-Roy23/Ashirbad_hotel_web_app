import { apiAs } from '@/lib/hotel-utils'
import { runWithAdminPin } from '@/lib/admin-pin'

/**
 * Asks for a guest's Government ID when an advance booking (made without one) is checked in.
 * The app mounts <IdPromptHost />, which shows the dialog and resolves with the formatted ID
 * (e.g. "AADHAAR: 1234 5678 9012"), or null when cancelled.
 */
export interface IdPromptRequest {
  message: string
  resolve: (idProof: string | null) => void
}

let idHost: ((req: IdPromptRequest) => void) | null = null

export function registerIdPromptHost(host: (req: IdPromptRequest) => void): () => void {
  idHost = host
  return () => {
    if (idHost === host) idHost = null
  }
}

export function askGuestId(message: string): Promise<string | null> {
  const host = idHost
  if (!host) return Promise.resolve(null)
  return new Promise((resolve) => host({ message, resolve }))
}

const ID_NEEDED = /needed to check in/i

/**
 * Checks in a booked reservation. Asks for the Admin PIN when the guest has old dues and for the
 * guest's ID when the booking was made without one, then retries. Returns null if either is cancelled.
 */
export async function checkInBooking<T = unknown>(bookingId: string, user: { id: string; name: string; role: string } | null): Promise<T | null> {
  let idProof: string | undefined
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await runWithAdminPin((adminPin) =>
        apiAs<T>('/api/bookings', user, {
          method: 'PATCH',
          body: JSON.stringify({ id: bookingId, action: 'checkin', ...(adminPin ? { adminPin } : {}), ...(idProof ? { idProof } : {}) }),
        })
      )
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      if (!ID_NEEDED.test(msg)) throw e
      const entered = await askGuestId(msg)
      if (!entered) return null
      idProof = entered
    }
  }
  return null
}
