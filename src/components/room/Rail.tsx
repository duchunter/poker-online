'use client'

// Who is watching a private room from the rail, in the table's bar.
//
// Everybody at the table sees the count and the names; nobody is watched
// without the table knowing. The host also gets the rule (let people watch,
// or not) and can remove one watcher, for good. Both work before and after
// the deal, unlike the other table rules.

import { useState } from 'react'
import { Eye } from 'lucide-react'
import { PlayerAvatar } from '@/components/PlayerAvatar'
import { ToggleRow } from '@/components/settings/ToggleRow'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { RoomView } from '@/lib/multiplayer/view'
import { sound } from '@/lib/sound'
import { useRoom } from '@/store/room'

export function RailButton({ view }: { view: RoomView }) {
  const [open, setOpen] = useState(false)
  const setSpectators = useRoom((s) => s.setSpectators)
  const unwatch = useRoom((s) => s.unwatch)
  const count = view.watchers.length
  const allowed = view.settings.spectators !== false
  const watching = view.you === null

  // Only a private live room has a rail. The host always sees it, to set the
  // rule; everybody else only once somebody is on it.
  if (view.kind !== 'private' || (count === 0 && !view.isHost)) return null

  return (
    <>
      <button
        type="button"
        onClick={() => {
          sound.play('tap')
          setOpen(true)
        }}
        aria-label={count === 1 ? '1 person watching' : `${count} people watching`}
        className="flex items-center gap-1.5 rounded-full px-2.5 py-2 text-xs font-medium tabular-nums text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
      >
        <Eye className="size-4" />
        {count}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>On the rail</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {watching
              ? 'Watchers see the table as everybody at it does: nobody’s cards until a showdown turns them over.'
              : 'People watching see what the whole table sees, and never your cards until a showdown turns them over.'}
          </p>
          {count === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">Nobody is watching.</p>
          ) : (
            <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
              {view.watchers.map((w) => (
                <li
                  key={w.id}
                  className="flex items-center gap-3 rounded-2xl bg-foreground/[0.03] px-3 py-2"
                >
                  <PlayerAvatar spec={w.avatar} size={32} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{w.name}</span>
                  {view.isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        sound.play('tap')
                        unwatch(w.id)
                      }}
                      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-medium text-suit-red transition hover:bg-foreground/[0.06]"
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {view.isHost && (
            <div className="mt-2 border-t border-foreground/10 pt-4">
              <ToggleRow
                label="Let people watch"
                hint="Anyone with the code and a free account. Turning this off sends everyone watching away."
                checked={allowed}
                onChange={() => {
                  sound.play('tap')
                  setSpectators(!allowed)
                }}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
