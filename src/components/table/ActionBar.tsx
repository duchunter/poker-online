'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { legalActions, potSize, type Action, type HandState } from '@/lib/poker/engine'
import { useGame } from '@/store/game'
import { sound } from '@/lib/sound'
import { useMoney } from '@/lib/useMoney'
import { cn } from '@/lib/utils'

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** "1,200" / "1200" → 1200. Anything without a digit → null (still typing). */
const parseChips = (text: string): number | null => {
  const digits = text.replace(/\D/g, '')
  return digits ? Number(digits) : null
}

export function ActionBar({
  hand,
  marked = [],
  onDrawn,
  viewerId = 'hero',
  onAct,
  locked = false,
}: {
  hand: HandState
  /** Five-Card Draw: the cards the hero has marked to throw away. */
  marked?: readonly number[]
  /** Called once the discard has been sent, so the selection can be cleared. */
  onDrawn?: () => void
  /** Whose buttons these are. The single-player table's hero unless told otherwise. */
  viewerId?: string
  /** Where a move goes. The game store unless told otherwise (a multiplayer room). */
  onAct?: (action: Action) => void
  /** A move has gone and the table hasn't answered yet: nothing can be pressed. */
  locked?: boolean
}) {
  const localAct = useGame((s) => s.act)
  const act = onAct ?? localAct
  const money = useMoney()
  const [sizerOpen, setSizerOpen] = useState(false)
  const [raiseTo, setRaiseTo] = useState(0)
  /** The amount field's text while the player is typing in it; null mirrors `raiseTo`. */
  const [draft, setDraft] = useState<string | null>(null)

  const legal = legalActions(hand)
  const hero = hand.players[hand.toActIndex]
  const isHeroTurn = hero?.id === viewerId && !!legal

  if (!isHeroTurn || !legal || locked) return <IdleActions hand={hand} viewerId={viewerId} />

  const pot = potSize(hand)
  const isAllIn = raiseTo >= legal.maxRaiseTo

  const openSizer = () => {
    setRaiseTo(clamp(legal.minRaiseTo, legal.minRaiseTo, legal.maxRaiseTo))
    setDraft(null)
    setSizerOpen(true)
  }
  const preset = (fraction: number) => {
    sound.play('tap')
    setRaiseTo(
      clamp(hand.currentBet + Math.round(pot * fraction), legal.minRaiseTo, legal.maxRaiseTo),
    )
  }
  const confirmRaise = () => {
    act({ type: legal.canBet ? 'bet' : 'raise', amount: raiseTo })
    setSizerOpen(false)
  }

  // The draw round: one button, and what it says depends on what you picked.
  // Standing pat is a real decision rather than a no-op, so the button is never
  // disabled — "Stand pat" is the answer when nothing is marked.
  if (legal.canDraw) {
    const count = marked.length
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex gap-2"
      >
        <Pill
          tone="primary"
          onClick={() => {
            act({ type: 'draw', discard: [...marked] })
            onDrawn?.()
          }}
        >
          {count === 0 ? 'Stand pat' : `Draw ${count}`}
        </Pill>
      </motion.div>
    )
  }

  return (
    <>
      {/* Always three, each in its own third. One that can't be used is
          disabled, never dropped: the others must not move under a thumb. */}
      <div className={ROW}>
        <Pill onClick={() => act({ type: 'fold' })} tone="ghost">
          Fold
        </Pill>
        {legal.canCheck ? (
          <Pill onClick={() => act({ type: 'check' })}>Check</Pill>
        ) : (
          <Pill onClick={() => act({ type: 'call' })}>Call {money(legal.callAmount)}</Pill>
        )}
        <Pill onClick={openSizer} tone="primary" disabled={!legal.canBet && !legal.canRaise}>
          {legal.canBet ? 'Bet' : 'Raise'}
        </Pill>
      </div>

      <Dialog open={sizerOpen} onOpenChange={setSizerOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>{legal.canBet ? 'Bet' : 'Raise'}</DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-4 pt-1">
            <div className="text-center text-4xl font-semibold tabular-nums">
              {isAllIn ? 'All in' : money(raiseTo)}
            </div>

            <div className="flex items-center gap-3">
              <input
                type="range"
                min={legal.minRaiseTo}
                max={legal.maxRaiseTo}
                value={raiseTo}
                onChange={(e) => {
                  setDraft(null)
                  setRaiseTo(Number(e.target.value))
                }}
                aria-label={legal.canBet ? 'Bet size' : 'Raise size'}
                // Without this the slider reads out a bare chip count. Say what
                // the big number above it says.
                aria-valuetext={isAllIn ? 'All in' : money(raiseTo)}
                className="min-w-0 flex-1 accent-foreground"
              />
              <input
                type="text"
                inputMode="numeric"
                // While typing, show exactly what was typed; otherwise mirror
                // the slider. The amount itself is always clamped to the legal
                // range, so the confirm button never sends an illegal size.
                value={draft ?? money(raiseTo)}
                onChange={(e) => {
                  setDraft(e.target.value)
                  const typed = parseChips(e.target.value)
                  if (typed !== null) {
                    setRaiseTo(clamp(typed, legal.minRaiseTo, legal.maxRaiseTo))
                  }
                }}
                onFocus={(e) => e.target.select()}
                onBlur={() => setDraft(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
                aria-label={legal.canBet ? 'Bet amount' : 'Raise to amount'}
                className="w-24 rounded-lg bg-foreground/[0.06] px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-foreground/20"
              />
            </div>

            <div className="flex gap-2">
              {(['½', '¾', 'Pot'] as const).map((label, i) => (
                <button
                  key={label}
                  onClick={() => preset([0.5, 0.75, 1][i])}
                  className="flex-1 rounded-xl bg-foreground/5 py-2 text-sm font-medium transition hover:bg-foreground/10"
                >
                  {label}
                </button>
              ))}
              <button
                onClick={() => {
                  sound.play('tap')
                  setRaiseTo(legal.maxRaiseTo)
                }}
                className="flex-1 rounded-xl bg-foreground/5 py-2 text-sm font-medium transition hover:bg-foreground/10"
              >
                Max
              </button>
            </div>

            <button
              onClick={confirmRaise}
              className="w-full rounded-2xl bg-primary py-3.5 font-semibold text-primary-foreground transition hover:bg-primary/90 active:scale-[0.98]"
            >
              {legal.canBet ? 'Bet' : 'Raise'} {isAllIn ? 'all in' : money(raiseTo)}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Three equal columns, whatever the labels say. Shared with a room's `PreActions`. */
export const ROW = 'grid grid-cols-3 gap-2'

/**
 * The three buttons while none of them can be used: somebody else is to act,
 * you are out of the hand, or it is over. Same places and height as the live
 * ones, so your turn only lights them up.
 */
export function IdleActions({ hand, viewerId }: { hand: HandState; viewerId: string }) {
  const money = useMoney()
  // A discard has one button of its own, so the three would be the wrong ones.
  // Same height as the row, so the felt above never resizes.
  if (hand.street === 'draw') return <div className="h-[56px]" aria-hidden />
  const me = hand.players.find((p) => p.id === viewerId)
  const live = me?.status === 'active' && !hand.result
  const owed = live ? Math.min(me.stack, Math.max(0, hand.currentBet - me.committedThisStreet)) : 0
  return (
    <div className={ROW}>
      <Pill disabled>Fold</Pill>
      <Pill disabled>{owed > 0 ? `Call ${money(owed)}` : 'Check'}</Pill>
      <Pill disabled>{live && hand.currentBet > 0 ? 'Raise' : 'Bet'}</Pill>
    </div>
  )
}

function Pill({
  children,
  onClick,
  tone = 'default',
  disabled = false,
}: {
  children: React.ReactNode
  onClick?: () => void
  tone?: 'default' | 'primary' | 'ghost'
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex-1 rounded-2xl py-4 text-base font-semibold whitespace-nowrap transition',
        !disabled && 'active:scale-[0.97]',
        tone === 'primary' && 'bg-primary text-primary-foreground hover:bg-primary/90',
        tone === 'default' && 'bg-foreground/[0.08] text-foreground hover:bg-foreground/[0.14]',
        tone === 'ghost' && 'bg-foreground/[0.03] text-muted-foreground hover:bg-foreground/[0.08]',
        disabled &&
          'bg-foreground/[0.03] text-muted-foreground/40 hover:bg-foreground/[0.03] cursor-default',
      )}
    >
      {children}
    </button>
  )
}
