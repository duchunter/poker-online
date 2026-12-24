'use client'

// The board at the levels that stage a deal: five places, and the stage that
// deals onto them (./timeline). Wibu has illustrated faces of its own; dramatic
// has the same plain cards as everywhere else.
//
// React draws the cards where they end up, hidden until they land, and the
// timeline shows each one at the moment its stand-in hits the cloth. Keyed by
// the hand, so a new deal takes everything still in the air down with it.

import { memo, useEffectEvent, useLayoutEffect, useMemo, useRef } from 'react'
import { PlayingCard, SIZES } from '@/components/PlayingCard'
import { planDeal, type StagedLevel } from '@/lib/boardAnimation'
import type { Card } from '@/lib/poker/cards'
import { cn } from '@/lib/utils'
import { useProfile } from '@/store/profile'
import { BoardSlot } from '../surface'
import { cardFace, cardName, defsFor } from './faces'
import { SummonStage } from './timeline'
import css from './stage.module.css'

export interface StagedBoardProps {
  level: StagedLevel
  cards: readonly Card[]
  /** How many cards were already down when the table opened: those just lie there. */
  start: number
  /** Reduced motion: the faces, and nothing moving. */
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
  start,
  calm,
  over,
  budgetMs,
  onLanded,
  faceClass,
  className,
  style,
}: StagedBoardProps) {
  const fourColour = useProfile((s) => s.deckFace === 'face-fourcolor')
  const cloth = useRef<HTMLDivElement>(null)
  const nodes = useRef<(HTMLDivElement | null)[]>([])
  const stage = useRef<SummonStage | null>(null)
  const dealt = useRef(start)
  const count = cards.length
  const illustrated = level === 'wibu'
  const defs = useMemo(() => (illustrated ? defsFor(cards) : null), [illustrated, cards])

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
      illustrated,
      fourColour,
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
      {defs && (
        <svg
          aria-hidden
          className="pointer-events-none absolute size-0"
          // Our own drawings (./figures), never anything a player typed.
          // biome-ignore lint/security/noDangerouslySetInnerHtml: static artwork, built from constants
          dangerouslySetInnerHTML={{ __html: defs }}
        />
      )}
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
                  {illustrated ? (
                    <WibuFace card={card} fourColour={fourColour} className={faceClass(card)} />
                  ) : (
                    <PlayingCard card={card} size="felt" className={faceClass(card)} />
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

const WibuFace = memo(function WibuFace({
  card,
  fourColour,
  className,
}: {
  card: Card
  fourColour: boolean
  className?: string
}) {
  const face = useMemo(() => cardFace(card, fourColour), [card, fourColour])
  const { w, h, r } = SIZES.felt
  return (
    <div
      role="img"
      aria-label={cardName(card)}
      className={cn(css.face, w, h, r, 'shadow-lg shadow-table-shade/60', className)}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static artwork, built from constants
      dangerouslySetInnerHTML={{ __html: face }}
    />
  )
})
