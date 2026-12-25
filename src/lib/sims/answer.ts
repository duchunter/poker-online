// The simulations worth taking off the main thread, and what answers each.
//
// Shared by the worker and by the fallback for a browser that has none, so both
// give the same answer. Nothing here may touch the page: a worker has none.

import { type Scored, scoreDecisions } from '@/lib/coach'
import type { HandState } from '@/lib/poker/engine'
import { heroEquity } from '@/lib/poker/heroEquity'
import type { HandRecord } from '@/store/game'

export type Question =
  /** A player's chance to win from here. */
  | { kind: 'odds'; hand: HandState; playerId: string }
  /** What a finished hand's decisions were worth. */
  | { kind: 'scores'; record: HandRecord; max: number }

export interface Answers {
  odds: number | null
  scores: Scored[]
}

export function answer(question: Question): Answers[Question['kind']] {
  return question.kind === 'odds'
    ? heroEquity(question.hand, question.playerId)
    : scoreDecisions(question.record, { max: question.max })
}
