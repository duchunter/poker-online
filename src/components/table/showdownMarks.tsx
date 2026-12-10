'use client'

// The showdown highlight: which face-up cards made the winning hand.
//
// Worked out once per hand by the table (single-player or a room) and handed
// down through context, so the board, the seats and your own cards all read the
// same answer without each re-solving the showdown. The default is no marks,
// which is what the review and the lessons get: they draw the same parts and
// never provide one.

import { createContext, useContext, useMemo } from 'react'
import type { Card } from '@/lib/poker/cards'
import type { HandState } from '@/lib/poker/engine'
import { markFor, showdownCards, type ShowdownCards } from '@/lib/poker/showdown'
import { useProfile } from '@/store/profile'

export const ShowdownMarksContext = createContext<ShowdownCards | null>(null)

/** The marks for this hand, or null when the setting is off or there was no showdown. */
export function useShowdownMarks(hand: HandState | null): ShowdownCards | null {
  const on = useProfile((s) => s.showdownHighlight)
  return useMemo(() => (on && hand ? showdownCards(hand) : null), [on, hand])
}

/** The class for one card's face: lifted and ringed if it won, stepped back if it lost. */
export function useShowdownClass(): (card: Card) => string | undefined {
  const marks = useContext(ShowdownMarksContext)
  return (card) => {
    const mark = markFor(marks, card)
    return mark === 'win' ? 'showdown-win' : mark === 'lose' ? 'showdown-lose' : undefined
  }
}
