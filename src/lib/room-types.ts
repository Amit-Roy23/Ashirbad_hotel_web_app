/** Room types offered when adding or editing a room, with the beds each one usually has */
export const ROOM_TYPES: { type: string; beds: number }[] = [
  { type: 'S.Bed', beds: 1 },
  { type: 'S.Bed (AC)', beds: 1 },
  { type: 'D.Bed', beds: 2 },
  { type: 'D.Bed (AC)', beds: 2 },
  { type: 'T.Bed', beds: 3 },
  { type: 'T.Bed (AC)', beds: 3 },
  { type: 'S.Bed (Non-Attached)', beds: 1 },
  { type: 'D.Bed (Non-Attached)', beds: 2 },
  { type: '5 Bed', beds: 5 },
]

export const ROOM_TYPE_NAMES = ROOM_TYPES.map((t) => t.type)

/** Usual beds for a room type (null when the type is not in the list) */
export function bedsForType(type: string): number | null {
  return ROOM_TYPES.find((t) => t.type === type)?.beds ?? null
}
