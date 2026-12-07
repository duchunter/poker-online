'use client'

// Joining a private live room after the deal (lib/multiplayer/room, "late joins").
//
// Somebody watching from the rail asks; the host answers when they choose to.
// Nothing pops up at the table: the host's only sign is a count on a button in
// the bar, so an ask never lands on top of a hand they are playing. The server
// is the rule (it checks the host, the free chair and the switch); this only
// asks and draws.

import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { PlayerAvatar } from '@/components/PlayerAvatar'
import { ToggleRow } from '@/components/settings/ToggleRow'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { RoomView } from '@/lib/multiplayer/view'
import { sound } from '@/lib/sound'
import { useMoney } from '@/lib/useMoney'
import { useProfile } from '@/store/profile'
import { useRoom } from '@/store/room'

/** Chairs nobody is using: knocked-out players have left theirs. As `freeChairs` in room.ts. */
function freeChairs(view: RoomView): number {
  return view.maxSeats - view.players.filter((p) => p.place === null).length
}

/** The host's asks, in the table's bar: a count when somebody is waiting, the rule inside. */
export function JoinRequestsButton({ view }: { view: RoomView }) {
  const [open, setOpen] = useState(false)
  const setLateJoin = useRoom((s) => s.setLateJoin)
  const setSpectators = useRoom((s) => s.setSpectators)
  const answer = useRoom((s) => s.answer)
  const money = useMoney()

  if (view.kind !== 'private' || !view.isHost || view.phase !== 'playing') return null

  const on = view.settings.lateJoin === true
  const count = view.requests.length
  const chairs = freeChairs(view)

  return (
    <>
      <button
        type="button"
        onClick={() => {
          sound.play('tap')
          setOpen(true)
        }}
        aria-label={
          count === 0
            ? 'Joining after the deal'
            : count === 1
              ? '1 person asking to join'
              : `${count} people asking to join`
        }
        className="relative rounded-full p-2 text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
      >
        <UserPlus className="size-4" />
        {count > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-2xs font-semibold leading-4 text-primary-foreground tabular-nums">
            {count}
          </span>
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Asking to join</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Somebody watching can ask for a seat. Let them in and they buy in for{' '}
            {view.buyInChips.toLocaleString()} chips
            {view.settings.forRoll ? ` (${money(view.buyIn)} more in the prize)` : ''} and are dealt
            in from the next hand.
          </p>
          {count === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              {on ? 'Nobody is asking right now.' : 'Turn it on below to let people ask.'}
            </p>
          ) : (
            <>
              {chairs <= 0 && (
                <p className="text-sm text-muted-foreground">
                  Every chair is taken. A chair frees up when somebody is knocked out.
                </p>
              )}
              <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
                {view.requests.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center gap-3 rounded-2xl bg-foreground/[0.03] px-3 py-2"
                  >
                    <PlayerAvatar spec={r.avatar} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        sound.play('tap')
                        answer(r.id, false)
                      }}
                      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      disabled={chairs <= 0}
                      onClick={() => {
                        sound.play('tap')
                        answer(r.id, true)
                      }}
                      className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
                    >
                      Let in
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-2 border-t border-foreground/10 pt-4">
            <ToggleRow
              label="Let people ask to join"
              hint={
                view.settings.spectators === false
                  ? 'People ask from the rail, so this also lets people watch.'
                  : 'Anyone watching can ask. Nothing interrupts your hand: asks wait here.'
              }
              checked={on}
              onChange={() => {
                sound.play('tap')
                // Asks come from the rail: there is nowhere to ask from without it.
                if (!on && view.settings.spectators === false) setSpectators(true)
                setLateJoin(!on)
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * The rail's own part: ask for a seat, wait, or hear no. Nothing when the host
 * isn't taking anyone or every chair is in use.
 */
export function AskToJoin({ view }: { view: RoomView }) {
  const ask = useRoom((s) => s.ask)
  const unask = useRoom((s) => s.unask)
  const roll = useProfile((s) => s.roll)
  const money = useMoney()

  if (view.you !== null || view.kind !== 'private' || view.phase !== 'playing') return null
  if (view.ask === 'declined') {
    return <span className="text-sm text-muted-foreground">The host said no this time.</span>
  }
  if (view.ask === 'asked') {
    return (
      <span className="flex items-center gap-3 text-sm text-muted-foreground">
        Asked the host…
        <button
          type="button"
          onClick={() => {
            sound.play('tap')
            unask()
          }}
          className="font-medium underline underline-offset-4 transition hover:text-foreground"
        >
          Cancel
        </button>
      </span>
    )
  }
  if (view.settings.lateJoin !== true || freeChairs(view) <= 0) return null
  // A seat here spends the Roll itself, as a buy-in after a bust does.
  const short = view.settings.forRoll && roll < view.buyIn
  return (
    <button
      type="button"
      disabled={short}
      title={short ? `The buy-in is ${money(view.buyIn)}` : undefined}
      onClick={() => {
        sound.play('call')
        ask()
      }}
      className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
    >
      Ask to join
    </button>
  )
}
