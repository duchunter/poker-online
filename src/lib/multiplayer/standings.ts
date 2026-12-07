// The table's standings: who is ahead in this sit-and-go, as everybody at it
// can already see from the stacks on the felt. Nothing here is new to anybody
// (no Roll, no rank outside this table), it is the felt read as a list.
//
// Still in: biggest stack first, level stacks sharing a rank (1, 1, 3). At a
// room with buy-ins, by net result instead: chips less every chip bought after
// the first buy-in, so 3,000 after two buy-ins is behind 2,500 after none.
// Somebody busted and deciding on a buy-in is still in, on 0 chips.
// Out: below everybody still in, by the place the room gave them. Somebody
// removed, or who left under the `out` rule, keeps their place but shows the
// chips they had when they went.

import type { SeatView } from './view'

export interface Standing {
  id: string
  /** 1 is leading. Shared by level stacks while in, and by a split finish. */
  rank: number
  /** Another player holds the same rank. */
  tied: boolean
  /** Chips now; 0 once out. */
  chips: number
  /** Buy-ins taken after the first. */
  rebuys: number
  /** Chips less the chips the buy-ins after the first bought: what ranks them. 0 once out. */
  net: number
  /** Share of every chip still in play, 0–1. 0 once out. */
  share: number
  /** Knocked out (or finished): `rank` is their place. */
  out: boolean
  /** Out with chips (removed, or left under the `out` rule): how many. Null otherwise. */
  leftWith: number | null
}

type Seat = Pick<SeatView, 'id' | 'stack' | 'place'> &
  Partial<Pick<SeatView, 'rebuys' | 'leftWith'>>

/**
 * Rank the seats. `live` overrides a seat's chips, for a hand that has just
 * settled and not yet been written back to the seats. `buyInChips` is what one
 * buy-in gets, for netting out the buy-ins after the first.
 */
export function standings(
  players: readonly Seat[],
  live: Readonly<Record<string, number>> = {},
  buyInChips = 0,
): Standing[] {
  const chipsOf = (p: Seat) => live[p.id] ?? p.stack
  const inPlay = players
    .map((p, seat) => ({ p, seat }))
    .filter(({ p }) => p.place === null)
    .map(({ p, seat }) => {
      const chips = chipsOf(p)
      const rebuys = p.rebuys ?? 0
      return { id: p.id, chips, rebuys, net: chips - rebuys * buyInChips, seat }
    })
    // Seat order breaks a tie, so the list doesn't shuffle between renders.
    .sort((a, b) => b.net - a.net || a.seat - b.seat)
  const total = inPlay.reduce((sum, p) => sum + p.chips, 0)

  const rows: Standing[] = []
  inPlay.forEach((p, i) => {
    const rank = i > 0 && inPlay[i - 1].net === p.net ? rows[i - 1].rank : i + 1
    rows.push({
      id: p.id,
      rank,
      tied: false,
      chips: p.chips,
      rebuys: p.rebuys,
      net: p.net,
      share: total > 0 ? p.chips / total : 0,
      out: false,
      leftWith: null,
    })
  })

  const finished = players
    .map((p, seat) => ({ p, seat }))
    .filter(({ p }) => p.place !== null)
    .sort((a, b) => a.p.place! - b.p.place! || a.seat - b.seat)
  for (const { p } of finished) {
    rows.push({
      id: p.id,
      rank: p.place!,
      tied: false,
      chips: 0,
      rebuys: p.rebuys ?? 0,
      net: 0,
      share: 0,
      out: true,
      leftWith: p.leftWith ?? null,
    })
  }

  const count = new Map<string, number>()
  for (const r of rows) count.set(`${r.out}:${r.rank}`, (count.get(`${r.out}:${r.rank}`) ?? 0) + 1)
  return rows.map((r) => ({ ...r, tied: (count.get(`${r.out}:${r.rank}`) ?? 0) > 1 }))
}
