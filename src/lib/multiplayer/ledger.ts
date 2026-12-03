// What a multiplayer game has taken from the Roll and what it owes back.
//
// **Rooms pay into the Roll** (Will, 2026-10-06), and the Roll lives on this
// device, so the device keeps the books: the buy-in comes out the first time it
// sees you dealt in, and the prize goes in the first time it sees you finish
// first. Each buy-in after a bust comes out the first time it is seen. Keyed by the game rather than the visit, so a refresh, a reconnect or
// a second look at the end card never charges or pays twice.
//
// Nobody else can see this number or be shown it. Editing it gets you chips no
// other player will ever know about, which is the ruling's whole point: "you're
// only cheating yourself".

import type { RoomView } from './view'

export interface LedgerEntry {
  /** Everything taken for this game: the buy-in, and one more for each buy-in after a bust. */
  paid: number
  /** The prize has been paid, or the game ended without one. */
  settled: boolean
  /** When the entry was written, for pruning. */
  at: number
}

export type Ledger = Record<string, LedgerEntry>

/** Old games are forgotten after a week: long past any reconnect. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000
/**
 * A game still being played is kept far longer: a slow game can run for
 * weeks, and forgetting its buy-in would charge it again on the next look.
 */
const KEEP_OPEN_MS = 120 * 24 * 60 * 60 * 1000

export function gameKey(view: RoomView): string | null {
  return view.startedAt === null ? null : `${view.code}:${view.startedAt}`
}

/**
 * The Roll movement this view calls for, and the books after it.
 *
 * `delta` is negative on the deal (the buy-in) and on each buy-in after a bust,
 * and positive at the end for the winner (the prize). Zero for everybody else,
 * and on every later call.
 */
export function settle(
  ledger: Ledger,
  view: RoomView,
  now: number,
): { ledger: Ledger; delta: number; won: boolean } {
  const key = gameKey(view)
  const me = view.players.find((p) => p.id === view.you)
  // A game for fun never touches the Roll.
  if (!view.settings.forRoll) return { ledger, delta: 0, won: false }
  if (!key || !me || (view.phase !== 'playing' && view.phase !== 'finished')) {
    return { ledger, delta: 0, won: false }
  }
  const kept: Ledger = {}
  for (const [k, e] of Object.entries(ledger)) {
    if (now - e.at < (e.settled ? KEEP_MS : KEEP_OPEN_MS)) kept[k] = e
  }
  let delta = 0
  let entry = kept[key]
  // What this game has cost you by now: the buy-in, and every buy-in since.
  const owed = view.buyIn * (1 + (me.rebuys ?? 0))
  if (!entry) {
    entry = { paid: owed, settled: false, at: now }
    delta -= owed
  } else if (entry.paid < owed && !entry.settled) {
    delta -= owed - entry.paid
    entry = { ...entry, paid: owed }
  }
  let won = false
  if (view.phase === 'finished' && !entry.settled) {
    won = me.place === 1
    // A slow game ending on the chips can leave level stacks sharing first: they split it.
    const firsts = view.players.filter((p) => p.place === 1).length
    if (won) delta += Math.floor(view.prize / Math.max(1, firsts))
    entry = { ...entry, settled: true }
  }
  return { ledger: { ...kept, [key]: entry }, delta, won }
}
