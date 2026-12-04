'use client'

// Busted at a room with buy-ins on: buy back in for the starting stack, or be
// out. The server holds the decision open until `rebuyUntil` and treats running
// out as a no (lib/multiplayer/room, "buy-ins"); this only asks. A room whose
// host chose "Until they answer" shows no clock.

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type RebuyCap, type RebuyWait, rebuyWindowMs } from '@/lib/multiplayer/room'
import { sound } from '@/lib/sound'
import { useMoney } from '@/lib/useMoney'
import { cn } from '@/lib/utils'
import { useProfile } from '@/store/profile'

export function RebuyDialog({
  open,
  until,
  wait,
  chips,
  buyIn,
  forRoll,
  cap,
  taken,
  onRebuy,
  onDecline,
}: {
  open: boolean
  /** When the decision runs out, on this device's clock. */
  until: number
  /** The host's window: seconds, or `open` until you answer. */
  wait: RebuyWait
  /** The chips a buy-in gets. */
  chips: number
  buyIn: number
  forRoll: boolean
  cap: RebuyCap
  /** Buy-ins already taken after the first. */
  taken: number
  onRebuy: () => void
  onDecline: () => void
}) {
  const money = useMoney()
  // A buy-in at a table already open here spends the Roll itself, never chips
  // another device is holding (see useSpendableRoll).
  const roll = useProfile((s) => s.roll)
  const short = forRoll && roll < buyIn
  const timed = wait !== 'open'
  const [now, setNow] = useState(() => Date.now())
  // The answer is on its way: the buttons stand down until the view moves on.
  const [sentFor, setSentFor] = useState<number | null>(null)
  const sent = sentFor === until
  useEffect(() => {
    if (!open || !timed) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [open, timed])
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  const left = cap === 'unlimited' ? null : cap - taken - 1

  const answer = (rebuy: boolean) => {
    sound.play('tap')
    setSentFor(until)
    if (rebuy) onRebuy()
    else onDecline()
  }

  return (
    // Dismissing it does nothing: the clock answers for you if you don't.
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Buy back in?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          You’re out of chips. Buy back in for {chips.toLocaleString()} chips
          {forRoll ? ` (${money(buyIn)} from the Roll)` : ''} and you’re dealt in from the next
          hand.
          {left !== null &&
            (left === 0
              ? ' This is your last buy-in.'
              : ` You’ll have ${left} more after this one.`)}
        </p>
        {short && (
          <p className="text-sm text-muted-foreground">
            Your Roll has {money(roll)}, short of the buy-in.
          </p>
        )}
        {timed && (
          <div className="h-1 overflow-hidden rounded-full bg-foreground/[0.06]">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-200',
                seconds <= 5 ? 'bg-destructive' : 'bg-primary',
              )}
              style={{
                width: `${Math.min(100, ((seconds * 1000) / rebuyWindowMs({ rebuyWait: wait })) * 100)}%`,
              }}
            />
          </div>
        )}
        <div className="mt-1 flex gap-2">
          <button
            type="button"
            disabled={sent}
            onClick={() => answer(false)}
            className="flex-1 rounded-2xl bg-foreground/[0.08] py-3 font-semibold transition hover:bg-foreground/[0.14] disabled:opacity-50"
          >
            I’m out
          </button>
          <button
            type="button"
            disabled={sent || short || (timed && seconds === 0)}
            onClick={() => answer(true)}
            className="flex-1 rounded-2xl bg-primary py-3 font-semibold text-primary-foreground tabular-nums transition hover:bg-primary/90 disabled:opacity-50"
          >
            Buy back in{timed ? ` · ${seconds}s` : ''}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
