'use client'

// The standings at a multiplayer table: everybody ranked by chips (by net
// result, at a room with buy-ins), the players knocked out below in the place
// they finished. Opened from the trophy in the
// table's bar or by holding Tab, and shown again under the end card.
//
// It is the felt read as a list, so it shows nothing the table can't already
// see: no Roll, no rank outside this game (docs/multiplayer.md).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Trophy } from 'lucide-react'
import { AppBarAction } from '@/components/AppBar'
import { PlayerAvatar } from '@/components/PlayerAvatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { standings } from '@/lib/multiplayer/standings'
import type { RoomView } from '@/lib/multiplayer/view'
import { ordinal } from '@/lib/recap'
import { sound } from '@/lib/sound'
import { cn } from '@/lib/utils'

/**
 * The chips each player holds right now. A settled hand's stacks are already
 * paid out but not yet written back to the seats, so they win; mid-hand the
 * seats' own count (behind plus in the pot) is what each player owns.
 */
function liveChips(hand: RoomView['hand']): Record<string, number> {
  if (!hand?.result) return {}
  return Object.fromEntries(hand.players.map((p) => [p.id, p.stack]))
}

export function StandingsList({
  view,
  hand = view.hand,
  className,
}: {
  view: RoomView
  /** The hand on the felt, which at a slow game may be one being caught up on. */
  hand?: RoomView['hand']
  className?: string
}) {
  const rows = useMemo(
    () => standings(view.players, liveChips(hand), view.buyInChips),
    [view.players, hand, view.buyInChips],
  )
  const seats = new Map(view.players.map((p) => [p.id, p]))
  const finished = view.phase === 'finished'
  // Every row says how many buy-ins it has taken once the room allows more than one.
  const buyIns = (view.settings.rebuys ?? 0) !== 0

  return (
    <ol className={cn('flex flex-col gap-1', className)}>
      {rows.map((r) => {
        const seat = seats.get(r.id)
        if (!seat) return null
        const you = r.id === view.you
        return (
          <li
            key={r.id}
            className={cn(
              'flex items-center gap-3 rounded-2xl px-3 py-2',
              you ? 'bg-primary/10 ring-1 ring-primary/30' : 'bg-foreground/[0.03]',
              r.out && !finished && 'opacity-60',
            )}
          >
            <span
              className={cn(
                'w-7 shrink-0 text-center text-sm font-semibold tabular-nums',
                r.rank === 1 && (!r.out || finished) ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {r.tied ? `=${r.rank}` : r.rank}
            </span>
            <PlayerAvatar spec={seat.avatar} size={32} dimmed={r.out && !finished} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium">{you ? 'You' : seat.name}</span>
                {seat.bot && !seat.characterId && (
                  <span className="shrink-0 rounded bg-foreground/[0.08] px-1 text-3xs font-semibold text-muted-foreground">
                    AI
                  </span>
                )}
                {!r.out && !seat.bot && seat.left && (
                  <span className="shrink-0 text-3xs text-muted-foreground">Left</span>
                )}
                {buyIns && (
                  <span
                    className={cn(
                      'shrink-0 rounded px-1 text-3xs font-semibold tabular-nums',
                      r.rebuys > 0
                        ? 'bg-primary/15 text-primary'
                        : 'bg-foreground/[0.08] text-muted-foreground',
                    )}
                  >
                    {r.rebuys + 1} buy-in{r.rebuys > 0 ? 's' : ''}
                  </span>
                )}
              </div>
              {!r.out && (
                // Share of the chips in play: who is running the table at a glance.
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-foreground/[0.06]">
                  <div
                    className={cn('h-full rounded-full', you ? 'bg-primary' : 'bg-foreground/30')}
                    style={{ width: `${Math.max(2, Math.round(r.share * 100))}%` }}
                  />
                </div>
              )}
              {r.out && r.leftWith !== null && (
                // Removed, or left under the `out` rule: what they walked away with.
                <div className="mt-0.5 text-3xs tabular-nums text-muted-foreground">
                  Left with {r.leftWith.toLocaleString()} chips
                </div>
              )}
            </div>
            <span className="shrink-0 text-right text-sm tabular-nums text-muted-foreground">
              {!r.out
                ? seat.rebuyUntil !== null
                  ? 'Deciding'
                  : r.chips.toLocaleString()
                : !finished
                  ? `Out ${ordinal(r.rank)}`
                  : r.rank === 1
                    ? 'Winner'
                    : ordinal(r.rank)}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** Somewhere Tab is for moving between fields, like the raise amount. */
function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

export function StandingsButton({ view, hand }: { view: RoomView; hand?: RoomView['hand'] }) {
  const [open, setOpen] = useState(false)
  const left = view.players.filter((p) => p.place === null).length

  // Hold Tab to look, let go to put it away, the way a scoreboard works in a
  // game. Opened by the button, it stays until closed; letting go of Tab only
  // closes what holding it opened.
  const held = useRef(false)
  const isOpen = useRef(open)
  isOpen.current = open
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return
      if (held.current) {
        // Key repeat, or Tab inside the open list: keep focus where it is.
        e.preventDefault()
        return
      }
      // Already open from the button: Tab moves round it as usual.
      if (e.repeat || typing(e.target) || isOpen.current) return
      e.preventDefault()
      held.current = true
      setOpen(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !held.current) return
      e.preventDefault()
      held.current = false
      setOpen(false)
    }
    // Switching windows mid-hold never sends the keyup.
    const lost = () => {
      if (!held.current) return
      held.current = false
      setOpen(false)
    }
    // Capture, so the open dialog's own focus trap never sees the Tab first.
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', lost)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', lost)
    }
  }, [])

  return (
    <>
      <AppBarAction
        label="Standings (hold Tab)"
        onClick={() => {
          sound.play('tap')
          setOpen(true)
        }}
      >
        <Trophy className="size-4" />
      </AppBarAction>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) held.current = false
          setOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Standings</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground tabular-nums">
            {view.phase === 'finished'
              ? 'Final standings.'
              : `${left} of ${view.players.length} still in · hand ${view.handIndex}${
                  (view.settings.rebuys ?? 0) !== 0 ? ' · ranked by chips less buy-ins' : ''
                }`}
          </p>
          <StandingsList view={view} hand={hand} className="max-h-[60vh] min-h-0 overflow-y-auto" />
        </DialogContent>
      </Dialog>
    </>
  )
}
