// How the board's cards land, and how long that takes.
//
// Three levels, one setting. `normal` is a staggered flip. The other two drop
// each card onto the cloth and make an entrance of every jack, queen, king and
// ace: `dramatic` slams it down, and `wibu` summons its figure across the whole
// screen first. Those take time, so the rest of this file is about which cards
// get theirs in the time there is.
//
// A ladder table waits for the cards (store/game), so there every one plays. A
// room does not: the server's clock runs whatever this screen is showing, and
// the setting is one player's own. So a room's deal is fitted to the time the
// server has left, and the lowest entrances become plain drops until it fits.
//
// Pure, so the arithmetic is tested (tests/boardAnimation.test.ts).

import { RANKS, type Card } from '@/lib/poker/cards'

export const BOARD_ANIMATIONS = ['normal', 'dramatic', 'wibu'] as const
export type BoardAnimation = (typeof BOARD_ANIMATIONS)[number]

/** The levels that stage the deal, and that a table therefore waits for. */
export type StagedLevel = Exclude<BoardAnimation, 'normal'>

/** How a card arrives. `quick` is a drop with no time to hang. */
export type Entrance = 'summon' | 'slam' | 'drop' | 'quick'

/** What a jack or better does at each level. */
const BIG = { dramatic: 'slam', wibu: 'summon' } as const satisfies Record<StagedLevel, Entrance>

/** The timeline is written at the pace it was drawn at, and played this much faster. */
export const SUMMON_SPEED = 1.5

/**
 * The beats of each entrance, in timeline seconds from the moment the card
 * leaves the corner. `hit` is contact with the cloth, and `next` is when the
 * card after it may leave.
 */
export const BEATS = {
  quick: { hover: 0.18, slam: 0.24, hit: 0.3, next: 0.36 },
  drop: { hover: 0.4, slam: 0.5, hit: 0.58, next: 0.62 },
  /** Hangs higher and longer, and its shockwave has the table for a moment after. */
  slam: { hover: 0.45, slam: 0.75, hit: 0.83, next: 1.35 },
  summon: {
    /** Face down in front of the camera, for a short wind-up. */
    show: 0.45,
    flip: 0.6,
    /** Whites out. */
    flash: 1,
    /** The figure bursts out. */
    cut: 1.08,
    /** The cut-in fades. */
    back: 2.5,
    travel: 2.75,
    hover: 3.05,
    slam: 3.35,
    hit: 3.43,
    next: 4.25,
  },
} as const

/** After the last card touches down, before the table carries on. */
export const LANDED_AFTER = 0.2

const isBig = (card: Card) => RANKS.indexOf(card.rank) >= RANKS.indexOf('J')

/** Milliseconds on screen from the first card leaving to the last one down. */
export function dealMs(entrances: readonly Entrance[]): number {
  if (entrances.length === 0) return 0
  const last = entrances.length - 1
  const seconds = entrances.reduce(
    (sum, e, i) => sum + (i === last ? BEATS[e].hit + LANDED_AFTER : BEATS[e].next),
    0,
  )
  return (seconds / SUMMON_SPEED) * 1000
}

/**
 * How each new board card arrives. With no budget every jack or better makes
 * its entrance. With one, the lowest go first until the deal fits, and the
 * plain drops are hurried before an entrance is given up.
 */
export function planDeal(
  cards: readonly Card[],
  level: StagedLevel,
  budgetMs: number | null = null,
): Entrance[] {
  const big = cards
    .map((card, i) => ({ i, rank: RANKS.indexOf(card.rank) }))
    .filter(({ i }) => isBig(cards[i]))
    // Highest first. Of two alike the later one stays: it ends the deal.
    .sort((a, b) => b.rank - a.rank || b.i - a.i)
    .map(({ i }) => i)
  const plan = (keep: number, rest: Entrance): Entrance[] => {
    const kept = new Set(big.slice(0, keep))
    return cards.map((_, i) => (kept.has(i) ? BIG[level] : rest))
  }
  if (budgetMs === null) return plan(big.length, 'drop')
  for (let keep = big.length; keep >= 0; keep--) {
    for (const rest of ['drop', 'quick'] as const) {
      const entrances = plan(keep, rest)
      if (dealMs(entrances) <= budgetMs) return entrances
    }
  }
  return plan(0, 'quick')
}

/** Left on a finished board before a room deals over it, so it can be read. */
const READ_MS = 800

/**
 * How long a room's deal may take on this screen.
 *
 * With betting to come, a third of the turn clock, so the player it lands on
 * keeps the rest. After an all-in, whatever the server's pause has left less a
 * moment to read the board. Null is no limit: a slow game's clock is in hours,
 * and a finished game has no next deal.
 */
export function roomDealBudgetMs({
  settled,
  untilNextHandMs,
  turnMs,
}: {
  settled: boolean
  /** Time until the next hand is dealt, or null if none is due. */
  untilNextHandMs: number | null
  turnMs: number
}): number | null {
  if (!settled) return turnMs / 3
  return untilNextHandMs === null ? null : Math.max(0, untilNextHandMs - READ_MS)
}
