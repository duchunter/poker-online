'use client'

// Table chat in a multiplayer room: a button in the table's bar (or U on a
// keyboard) opens the list, and what anybody seated says also shows for a
// moment as a bubble over their seat (unless bubbles are off in Settings).
//
// Live only, by design (lib/multiplayer/chat): the server keeps nothing, so
// the list holds what was said since you came in, and says so.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { MessageCircle, SendHorizontal, Smile, X } from 'lucide-react'
import { cleanName } from '@/lib/multiplayer/protocol'
import { bubbleMs, MAX_CHAT, type ChatLine } from '@/lib/multiplayer/chat'
import {
  isBardLine,
  isEmojiOnly,
  QUICK_EMOJI,
  QUICK_TERMS,
  QUICK_VI,
} from '@/lib/multiplayer/quickChat'
import type { RoomView } from '@/lib/multiplayer/view'
import { sound } from '@/lib/sound'
import { useIsMobile } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { useProfile } from '@/store/profile'
import { useRoom } from '@/store/room'

/** Somewhere a key is a letter being typed, not a shortcut. */
function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

/** Whether a line is yours. From the rail there is no seat id, so it goes by name. */
function useIsMine(view: RoomView): (line: ChatLine) => boolean {
  const myName = cleanName(useProfile((s) => s.name))
  return (line) =>
    view.you !== null
      ? !line.watcher && line.from === view.you
      : line.watcher && line.name === myName
}

/** The chat button for the table's bar, with the list it opens and the U shortcut. */
export function ChatButton({ view }: { view: RoomView }) {
  const open = useRoom((s) => s.chatOpen)
  const setOpen = useRoom((s) => s.setChatOpen)
  const chat = useRoom((s) => s.chat)
  const seen = useRoom((s) => s.chatSeen)
  const mine = useIsMine(view)
  const unread = open ? 0 : chat.filter((l) => l.at > seen && !mine(l)).length

  // U opens and closes the list, anywhere but in a field being typed into.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'u' || e.repeat) return
      if (e.altKey || e.ctrlKey || e.metaKey || typing(e.target)) return
      // A dialog over the table has the keyboard.
      if (document.querySelector('[data-slot="dialog-content"]')) return
      // So the U isn't typed into the box that takes focus as the list opens.
      e.preventDefault()
      sound.play('tap')
      const room = useRoom.getState()
      room.setChatOpen(!room.chatOpen)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => {
          sound.play('tap')
          setOpen(!open)
        }}
        aria-label={unread > 0 ? `Chat (U), ${unread} unread` : 'Chat (U)'}
        aria-expanded={open}
        title="Chat (U)"
        className={cn(
          'relative rounded-full p-2 text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground',
          open && 'bg-foreground/[0.08] text-foreground',
        )}
      >
        <MessageCircle className="size-4" />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-3xs font-semibold leading-4 text-primary-foreground tabular-nums">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(<ChatPanel view={view} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function ChatPanel({ view, onClose }: { view: RoomView; onClose: () => void }) {
  const isMobile = useIsMobile()
  const chat = useRoom((s) => s.chat)
  const sendChat = useRoom((s) => s.sendChat)
  const connection = useRoom((s) => s.connection)
  const slowDown = useRoom((s) => s.error === 'slow-down')
  const mine = useIsMine(view)
  const [text, setText] = useState('')
  const [picker, setPicker] = useState(readPickerShown)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const length = [...text].length

  // Newest at the bottom, in view, as each line arrives.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll again on every new line
  useEffect(() => {
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.length])

  // Straight to typing on a keyboard; a phone's keyboard waits for a tap.
  useEffect(() => {
    if (!isMobile) input.current?.focus()
  }, [isMobile])

  const submit = () => {
    if (sendChat(text)) {
      sound.play('tap')
      setText('')
    }
  }

  /** A one-tap line from the picker, said at once. */
  const say = (line: string) => {
    if (sendChat(line)) sound.play('tap')
  }

  /** An emoji: said on its own, or added to what you are typing if you have started. */
  const emoji = (e: string) => {
    if (!text.trim()) return say(e)
    sound.play('tap')
    setText((t) => ([...`${t}${e}`].length <= MAX_CHAT ? `${t}${e}` : t))
    input.current?.focus()
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: isMobile ? -8 : 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15 }}
      aria-label="Table chat"
      className={cn(
        'fixed z-40 flex flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-foreground/10',
        // A phone: across the top, clear of your cards and the buttons. A wide
        // screen: the bottom-left corner, beside the buttons; narrower than
        // that, the right, below the bar, where it covers a seat, never a button.
        isMobile
          ? 'inset-x-2 top-14 max-h-[55dvh]'
          : 'right-4 top-16 h-[28rem] max-h-[calc(100dvh-5rem)] w-80 xl:top-auto xl:right-auto xl:bottom-4 xl:left-4',
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-foreground/10 px-4 py-2.5">
        <div className="leading-tight">
          <h2 className="text-sm font-semibold">Table chat</h2>
          <p className="text-2xs text-muted-foreground">Live only. Nothing is saved.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            sound.play('tap')
            onClose()
          }}
          aria-label="Close chat"
          className="rounded-full p-1.5 text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </header>

      <div
        ref={list}
        role="log"
        aria-live="polite"
        className="min-h-24 flex-1 overflow-y-auto px-4 py-3"
      >
        {chat.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nothing said yet. Say hello.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {chat.map((line) => (
              <li key={line.id} className="break-words text-sm leading-snug">
                <span
                  className={cn(
                    'font-semibold',
                    mine(line) ? 'text-primary' : 'text-foreground/80',
                  )}
                >
                  {mine(line) ? 'You' : line.name}
                </span>
                {line.watcher && (
                  <span className="text-2xs text-muted-foreground"> · watching</span>
                )}
                <span className="text-muted-foreground">: </span>
                <span className={cn(isBardLine(line.text) && 'italic')}>{line.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="border-t border-foreground/10 p-2"
      >
        {picker && (
          <QuickPicker disabled={slowDown || connection !== 'open'} onEmoji={emoji} onSay={say} />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              sound.play('tap')
              setPicker(!picker)
              writePickerShown(!picker)
            }}
            aria-label={picker ? 'Hide quick messages' : 'Show quick messages'}
            aria-pressed={picker}
            title="Quick messages"
            className={cn(
              'rounded-xl p-2 transition hover:bg-foreground/[0.06] hover:text-foreground',
              picker ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            <Smile className="size-4" />
          </button>
          <input
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.currentTarget.blur()
                onClose()
              }
            }}
            maxLength={MAX_CHAT}
            placeholder={view.you === null ? 'Say something from the rail' : 'Say something'}
            aria-label="Chat message"
            enterKeyHint="send"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-xl bg-foreground/[0.06] px-3 py-2 text-sm outline-none ring-1 ring-transparent transition placeholder:text-muted-foreground/70 focus:ring-foreground/20"
          />
          <button
            type="submit"
            disabled={!text.trim() || connection !== 'open'}
            aria-label="Send"
            className="rounded-xl bg-primary p-2 text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
          >
            <SendHorizontal className="size-4" />
          </button>
        </div>
        <div className="flex h-4 items-center justify-between px-1 pt-1 text-3xs text-muted-foreground">
          <span>{slowDown ? 'Slow down a moment.' : ''}</span>
          <span className={cn('tabular-nums', length >= MAX_CHAT && 'text-suit-red')}>
            {length > MAX_CHAT - 20 ? `${length}/${MAX_CHAT}` : ''}
          </span>
        </div>
      </form>
    </motion.section>
  )
}

type QuickTab = 'emoji' | 'gamer' | 'bard' | 'vi'

const QUICK_TABS: { id: QuickTab; label: string }[] = [
  { id: 'emoji', label: 'Emoji' },
  { id: 'gamer', label: 'Gamer' },
  { id: 'bard', label: 'Bard' },
  { id: 'vi', label: 'Tiếng Việt' },
]

/**
 * One-tap lines: emoji, gamer talk, the same talk as a bard says it, and
 * Vietnamese table talk. The tab you were on is remembered on this device.
 */
function QuickPicker({
  disabled,
  onEmoji,
  onSay,
}: {
  disabled: boolean
  onEmoji: (e: string) => void
  onSay: (line: string) => void
}) {
  const [tab, setTab] = useState<QuickTab>(readTab)
  const chip =
    'rounded-xl bg-foreground/[0.06] transition hover:bg-foreground/[0.12] active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40'

  return (
    <div className="mb-2 flex flex-col gap-2">
      <div role="tablist" aria-label="Quick messages" className="flex gap-1 px-1">
        {QUICK_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              sound.play('tap')
              setTab(t.id)
              writeTab(t.id)
            }}
            className={cn(
              'rounded-full px-2.5 py-1 text-2xs font-medium transition',
              tab === t.id
                ? 'bg-foreground/[0.1] text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="max-h-28 overflow-y-auto px-1">
        {tab === 'emoji' ? (
          <div className="grid grid-cols-8 gap-1">
            {QUICK_EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                disabled={disabled}
                onClick={() => onEmoji(e)}
                aria-label={`Send ${e}`}
                className={cn(chip, 'aspect-square text-lg leading-none')}
              >
                {e}
              </button>
            ))}
          </div>
        ) : tab === 'gamer' ? (
          <div className="flex flex-wrap gap-1">
            {QUICK_TERMS.map((q) => (
              <button
                key={q.term}
                type="button"
                disabled={disabled}
                onClick={() => onSay(q.term)}
                className={cn(chip, 'px-2.5 py-1.5 text-xs font-medium')}
              >
                {q.term}
              </button>
            ))}
          </div>
        ) : tab === 'vi' ? (
          <div lang="vi" className="flex flex-wrap gap-1">
            {QUICK_VI.map((q) => (
              <button
                key={q.text}
                type="button"
                disabled={disabled}
                onClick={() => onSay(q.text)}
                title={q.gloss}
                className={cn(chip, 'px-2.5 py-1.5 text-xs font-medium')}
              >
                {q.text}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {QUICK_TERMS.map((q) => (
              <button
                key={q.term}
                type="button"
                disabled={disabled}
                onClick={() => onSay(q.bard)}
                className={cn(chip, 'flex items-baseline gap-2 px-2.5 py-1.5 text-left text-xs')}
              >
                {/* The everyday term, faintly, so the line you want is easy to find. */}
                <span className="w-16 shrink-0 text-2xs text-muted-foreground">{q.term}</span>
                <span className="italic">{q.bard}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const TAB_KEY = 'pip.chatTab'
const PICKER_KEY = 'pip.chatPicker'

/** The picker's last tab on this device. Storage can be missing or refuse; then Emoji. */
function readTab(): QuickTab {
  try {
    const v = localStorage.getItem(TAB_KEY)
    return v === 'gamer' || v === 'bard' || v === 'vi' ? v : 'emoji'
  } catch {
    return 'emoji'
  }
}

function writeTab(tab: QuickTab): void {
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {
    // Not remembered: the next panel opens on Emoji.
  }
}

/** Whether the picker is out. Out unless you have put it away on this device. */
function readPickerShown(): boolean {
  try {
    return localStorage.getItem(PICKER_KEY) !== '0'
  } catch {
    return true
  }
}

function writePickerShown(shown: boolean): void {
  try {
    localStorage.setItem(PICKER_KEY, shown ? '1' : '0')
  } catch {
    // Not remembered: the next panel shows it again.
  }
}

/** Where a bubble sits: over the seat, or beside it (seats along the top of the felt). */
type BubbleSide = 'above' | 'left' | 'right'

/**
 * The latest line from a seat, beside it for a few seconds. Nothing when
 * bubbles are off in Settings, or for lines from the rail, which have no seat
 * to come from.
 */
export function SeatBubble({
  seatId,
  side = 'above',
  compact = false,
}: {
  seatId: string
  side?: BubbleSide
  compact?: boolean
}) {
  const on = useProfile((s) => s.chatBubbles)
  const line = useRoom((s) => s.chat.findLast((l) => !l.watcher && l.from === seatId))
  if (!on || !line) return null
  // Keyed by the line, so a new one replaces the old at once and starts its own clock.
  return <Bubble key={line.id} line={line} side={side} compact={compact} />
}

const PLACE: Record<BubbleSide, { box: string; tail: string; from: { x?: number; y?: number } }> = {
  above: {
    box: 'bottom-full left-1/2 mb-2 -translate-x-1/2 text-center',
    tail: '-bottom-1 left-1/2 -translate-x-1/2',
    from: { y: 4 },
  },
  right: {
    box: 'left-full top-1/2 ml-2 -translate-y-1/2 text-left',
    tail: '-left-1 top-1/2 -translate-y-1/2',
    from: { x: -4 },
  },
  left: {
    box: 'right-full top-1/2 mr-2 -translate-y-1/2 text-right',
    tail: '-right-1 top-1/2 -translate-y-1/2',
    from: { x: 4 },
  },
}

function Bubble({ line, side, compact }: { line: ChatLine; side: BubbleSide; compact: boolean }) {
  // How long it has left, worked out once: a table drawn again (the lobby
  // turning into the deal, a reconnect) never brings back an old line.
  const [left] = useState(
    () => bubbleMs(line.text) - (Date.now() + useRoom.getState().clockOffset - line.at),
  )
  const [shown, setShown] = useState(left > 0)
  useEffect(() => {
    if (left <= 0) return
    const id = setTimeout(() => setShown(false), left)
    return () => clearTimeout(id)
  }, [left])
  const place = PLACE[side]
  // A reaction on its own is drawn large and bare: it reads at a glance and covers less.
  const bare = isEmojiOnly(line.text)

  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          data-bubble
          initial={{ opacity: 0, scale: 0.9, ...place.from }}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 0.18 }}
          className={cn(
            'pointer-events-none absolute z-40 w-max',
            place.box,
            compact ? 'max-w-[8.5rem]' : 'max-w-[11rem]',
          )}
        >
          {bare ? (
            <div className={cn('leading-none drop-shadow-lg', compact ? 'text-2xl' : 'text-3xl')}>
              {line.text}
            </div>
          ) : (
            <div
              className={cn(
                'relative rounded-2xl bg-foreground px-2.5 py-1.5 leading-snug break-words text-background shadow-lg',
                compact ? 'text-2xs' : 'text-xs',
                isBardLine(line.text) && 'italic',
              )}
            >
              {line.text}
              <span
                aria-hidden
                className={cn('absolute size-2 rotate-45 bg-foreground', place.tail)}
              />
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
