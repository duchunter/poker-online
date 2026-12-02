'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { sound } from '@/lib/sound'
import { cn } from '@/lib/utils'

/** From here down the number is red and every second ticks. */
const LATE = 5

/**
 * When the countdown appears: the last 10 seconds, or the last 5 of a 15-second
 * clock, where 10 would be most of the turn. An away seat's 8-second clock is
 * inside that from its first second, so it counts down from the start.
 */
export function warnFrom(totalMs: number): number {
  return totalMs <= 15_000 ? LATE : 10
}

/**
 * The end of your turn, said loudly enough to notice. `TurnClock`, the ring in
 * the corner of your panel, is there for the whole turn and is easy to miss
 * with your eyes on the cards and the buttons. Over the last seconds this puts
 * the number where you are already looking, just above the buttons:
 *
 * - **a number and a bar that drains**, red over the last five seconds;
 * - **a soft tick** each of those five seconds (and its haptic, which follows
 *   every sound), muted with everything else;
 * - **the seconds in the tab's title**, for a player who has looked away to
 *   another tab.
 *
 * It is drawn over the gap above the buttons rather than in a row of its own,
 * so nothing on the table moves when it appears. No flashing and no popup:
 * running out only checks or folds for you, and it should feel like a nudge.
 *
 * The time is the server's (`dueAt`, already moved onto this device's clock).
 */
export function TurnCountdown({
  dueAt,
  totalMs,
  className,
}: {
  dueAt: number
  totalMs: number
  className?: string
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    // The tick goes with the second changing, in the timer rather than in an
    // effect on the render, so a re-render for any other reason can't repeat it.
    let last = Number.POSITIVE_INFINITY
    const id = setInterval(() => {
      const t = Date.now()
      setNow(t)
      const s = Math.ceil((dueAt - t) / 1000)
      if (s !== last && s > 0 && s <= LATE) sound.play('tick')
      last = s
    }, 200)
    return () => clearInterval(id)
  }, [dueAt])

  const from = warnFrom(totalMs)
  const left = Math.max(0, dueAt - now)
  const seconds = Math.ceil(left / 1000)
  const showing = seconds > 0 && seconds <= from
  const late = seconds <= LATE
  const share = Math.min(1, left / (from * 1000))

  // "(7) Room ABCD · Pip" while it counts, and the title back as it was after.
  useEffect(() => {
    if (!showing) return
    const original = document.title
    document.title = `(${seconds}) ${original}`
    return () => {
      document.title = original
    }
  }, [showing, seconds])

  return (
    <AnimatePresence>
      {showing && (
        <motion.div
          key="countdown"
          role="timer"
          aria-label={`${seconds} seconds left`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className={cn('pointer-events-none flex items-center gap-2', className)}
        >
          <span
            className={cn(
              'flex h-8 min-w-8 items-center justify-center rounded-full bg-table-shade/90 px-2.5 text-base font-semibold tabular-nums ring-1 transition-colors',
              late ? 'text-suit-red ring-suit-red/50' : 'text-foreground ring-foreground/15',
            )}
          >
            <motion.span
              key={seconds}
              initial={{ scale: 1.35, opacity: 0.4 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 520, damping: 26 }}
            >
              {seconds}
            </motion.span>
          </span>
          <span className="h-[3px] flex-1 translate-y-1.5 overflow-hidden rounded-full bg-foreground/10">
            <span
              className={cn(
                'block h-full rounded-full transition-[width,background-color] duration-200 ease-linear',
                late ? 'bg-suit-red' : 'bg-foreground/60',
              )}
              style={{ width: `${share * 100}%` }}
            />
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
