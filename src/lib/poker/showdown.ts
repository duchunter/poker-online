// Which cards on the table made the winning hand, once a showdown has turned
// everyone's cards over. Drives the table's showdown highlight: the winning
// five stand out and every other face-up card steps back.

import { type Card, cardToString } from './cards'
import type { HandState } from './engine'
import { determineWinners } from './handEval'

export interface ShowdownCards {
  /** The winning hand's five cards, as `cardToString` keys. A split pot unions every winner's five. */
  winning: ReadonlySet<string>
  /** Every card that took part in the showdown: the board and each live player's hole cards. */
  inPlay: ReadonlySet<string>
}

/**
 * The cards to mark at the end of a hand, or null when there is nothing to
 * mark (no showdown, or not enough cards seen to say).
 *
 * **The main pot only.** Every player still in at a showdown is eligible for
 * it, so its winner is simply the best hand among them; a side pot's winner is
 * a second story the table does not try to tell in one picture. At Omaha Hi-Lo
 * this is the high hand, the half every pot has.
 *
 * Reads only what is on the state, so it works as well on a multiplayer view
 * (where folded players' cards have been taken out) as on the full hand.
 */
export function showdownCards(hand: HandState): ShowdownCards | null {
  if (!hand.result?.showdown) return null
  const live = hand.players.filter(
    (p) => p.status !== 'folded' && p.status !== 'out' && p.hole.length > 0,
  )
  if (live.length < 2) return null
  // A hand needs five cards to name its best five.
  if (live.some((p) => p.hole.length + hand.community.length < 5)) return null

  const { winners, evaluations } = determineWinners(
    live.map((p) => ({ id: p.id, hole: p.hole })),
    hand.community,
    hand.variant,
  )
  const key = (c: Card) => cardToString(c)
  const winning = new Set<string>()
  for (const id of winners) for (const c of evaluations.get(id)?.best ?? []) winning.add(key(c))
  const inPlay = new Set<string>(hand.community.map(key))
  for (const p of live) for (const c of p.hole) inPlay.add(key(c))
  return { winning, inPlay }
}

/**
 * A hand as somebody watching the board knows it: only its first `landed`
 * cards are down, and nobody has been paid for the ones still in the air.
 */
export function asLanded(hand: HandState, landed: number): HandState {
  const payouts = hand.result?.payouts
  return {
    ...hand,
    community: hand.community.slice(0, landed),
    result: null,
    players: payouts
      ? hand.players.map((p) => ({ ...p, stack: p.stack - (payouts[p.id] ?? 0) }))
      : hand.players,
  }
}

/** How one face-up card should look at a showdown: part of the win, out of it, or untouched. */
export type ShowdownMark = 'win' | 'lose' | null

export function markFor(marks: ShowdownCards | null, card: Card): ShowdownMark {
  if (!marks) return null
  const k = cardToString(card)
  if (marks.winning.has(k)) return 'win'
  return marks.inPlay.has(k) ? 'lose' : null
}
