'use client'

// How this hand's board is being dealt, and whether it is down yet.
//
// Both tables ask the same questions of it. A summon takes seconds, and the
// engine (or the server) already knows how the hand ended while the river is
// still in the air, so everything that would give it away is drawn from `seen`:
// the hand with only the cards that have landed in it.

import { useMemo, useState } from 'react'
import type { BoardAnimation } from '@/lib/boardAnimation'
import type { HandState } from '@/lib/poker/engine'
import { asLanded } from '@/lib/poker/showdown'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useProfile } from '@/store/profile'
import { useStagedBoard } from './useStagedBoard'
import type { StagedBoard } from './board/StagedBoard'

export interface BoardDeal {
  /**
   * Null while the board that was asked for is still being fetched. Given before
   * the flop too, so a staged board is set up by the time there is one to deal.
   */
  level: BoardAnimation | null
  Board: typeof StagedBoard | null
  calm: boolean
  /** Cards already down when the table opened. */
  start: number
  onLanded: (count: number) => void
}

export function useBoardDeal(
  hand: HandState | null,
  handIndex: number,
  /** Moves are being replayed at their own pace: no time for a summon. */
  replaying = false,
): { deal: BoardDeal; busy: boolean; seen: HandState | null } {
  const setting = useProfile((s) => s.boardAnimation)
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)')
  // Reduced motion has nothing to stage.
  const staged = setting !== 'normal' && !calm
  const board = useStagedBoard(staged)
  const count = hand?.community.length ?? 0

  // Decided as a hand's first board card arrives and kept to its end, so a
  // change of setting never leaves half a board in each style.
  const [state, setState] = useState<{
    handIndex: number
    level: BoardAnimation | null
    start: number
    landed: number
  }>({ handIndex, level: null, start: count, landed: count })
  let now = state
  if (now.handIndex !== handIndex) now = { handIndex, level: null, start: 0, landed: 0 }
  const next =
    !staged || board === 'failed'
      ? 'normal'
      : board === null
        ? null
        : replaying
          ? 'dramatic'
          : setting
  if (now.level === null && count > 0 && next) now = { ...now, level: next }
  if (now !== state) setState(now)

  const { start, landed } = now
  const level = now.level ?? (count === 0 ? next : null)
  const busy = level !== 'normal' && !calm && count > landed
  const seen = useMemo(() => (busy && hand ? asLanded(hand, landed) : hand), [busy, hand, landed])

  return {
    deal: {
      level,
      Board: board && board !== 'failed' ? board.Board : null,
      calm,
      start,
      onLanded: (down) => setState((s) => (s.handIndex === handIndex ? { ...s, landed: down } : s)),
    },
    busy,
    seen,
  }
}
