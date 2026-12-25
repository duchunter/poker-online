'use client'

// The board at the levels that stage a deal: five places, and the stage that
// deals onto them (./timeline). The cards are the player's own deck at every
// level, in the air as on the cloth.
//
// React draws the cards where they end up, hidden until they land, and the
// timeline shows each one at the moment its stand-in hits the cloth. Keyed by
// the hand, so a new deal takes everything still in the air down with it.

import { useEffectEvent, useLayoutEffect, useRef } from 'react'
import { CardBack } from '@/components/CardBack'
import { PlayingCard } from '@/components/PlayingCard'
import type { CardBackDesign } from '@/config/cardBacks'
import { planDeal, type StagedLevel } from '@/lib/boardAnimation'
import type { Card } from '@/lib/poker/cards'
import { BoardSlot } from '../surface'
import { SummonStage } from './timeline'

export interface StagedBoardProps {
  level: StagedLevel
  cards: readonly Card[]
  /** What a summoned card shows the camera before it turns over. */
  back: CardBackDesign
  /** How many cards were already down when the table opened: those just lie there. */
  start: number
  /** Reduced motion: the cards, and nothing moving. */
  calm: boolean
  /** The hand is over. Anything still in the air for it lands at once. */
  over: boolean
  /** How long a deal may take, asked as it starts. Null: as long as it likes. */
  budgetMs: () => number | null
  /** This many cards are down. */
  onLanded: (count: number) => void
  faceClass: (card: Card) => string | undefined
  className: string
  style: React.CSSProperties
}

export function StagedBoard({
  level,
  cards,
  back,
  start,
  calm,
  over,
  budgetMs,
  onLanded,
  faceClass,
  className,
  style,
}: StagedBoardProps) {
  const cloth = useRef<HTMLDivElement>(null)
  const backNode = useRef<HTMLDivElement>(null)
  const nodes = useRef<(HTMLDivElement | null)[]>([])
  const stage = useRef<SummonStage | null>(null)
  const dealt = useRef(start)
  const count = cards.length

  useLayoutEffect(() => {
    const ground = cloth.current
    const table = ground?.parentElement
    const felt = ground?.closest<HTMLElement>('[data-felt]')
    if (calm || !ground || !table || !felt) return
    const made = new SummonStage(felt, table, ground)
    stage.current = made
    return () => {
      made.destroy()
      stage.current = null
      // The effect below deals again if this one is only being re-run.
      dealt.current = start
    }
  }, [calm, start])

  const deal = useEffectEvent((from: number) => {
    const arriving = cards.slice(from)
    const entrances = planDeal(arriving, level, budgetMs())
    stage.current?.play({
      cards: arriving.map((card, i) => ({
        card,
        node: nodes.current[from + i]!,
        entrance: entrances[i],
      })),
      down: nodes.current.slice(0, from).filter((node) => node !== null),
      back: backNode.current!,
      onLanded: () => onLanded(count),
    })
  })

  useLayoutEffect(() => {
    if (!stage.current) return
    if (count > dealt.current) {
      const from = dealt.current
      dealt.current = count
      deal(from)
    } else if (over) stage.current.finish()
  }, [count, over])

  return (
    <>
      <div ref={cloth} aria-hidden className="pointer-events-none absolute z-[5]" />
      {/* Never seen itself: the stage copies it onto the cards it summons. Clipped
          rather than hidden, because every back of this design may draw its
          pattern from this one's, and a hidden pattern paints nothing. */}
      <div ref={backNode} aria-hidden className="absolute size-0 overflow-hidden">
        <CardBack design={back} size="felt" />
      </div>
      <div className={className} style={style}>
        {Array.from({ length: 5 }, (_, i) => {
          const card = cards[i]
          const waiting = !calm && i >= start
          return (
            <div key={i} className="relative">
              <BoardSlot />
              {card && (
                <div
                  ref={(node) => {
                    nodes.current[i] = node
                  }}
                  data-board-slot
                  data-landed={waiting ? undefined : 'true'}
                  className="absolute inset-0"
                  style={{ visibility: waiting ? 'hidden' : undefined }}
                >
                  <PlayingCard card={card} size="felt" className={faceClass(card)} />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
