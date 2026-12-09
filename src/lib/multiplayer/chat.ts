// Table chat in a multiplayer room: the shape of a line, and the checks on it.
//
// **Live only.** The room server passes a line on to everybody in the room at
// that moment and keeps nothing: no history, no storage, no log. Somebody who
// arrives later, or reconnects, sees only what is said from then on.
//
// Short on purpose. A line also shows as a bubble over the speaker's seat, and
// it must never cover the felt: `MAX_CHAT` is what fits a bubble of three short
// lines at the table's smallest size.

/** The longest line anybody can send, in characters. */
export const MAX_CHAT = 80

/** One line of chat, as the room server sends it on. */
export interface ChatLine {
  /** Unique within the room's lifetime, for React keys and bubbles. */
  id: string
  /** The speaker's seat id, or their watcher id when they are on the rail. */
  from: string
  name: string
  text: string
  /** The server's clock when it passed the line on. */
  at: number
  /** Said from the rail: there is no seat for a bubble. */
  watcher: boolean
}

/** Lines a browser keeps for the open list. Older ones drop off the top. */
export const CHAT_KEEP = 100

/**
 * A line as it may be sent: whitespace collapsed, control and invisible
 * formatting characters removed, trimmed. Null when nothing is left, or when it
 * is longer than `MAX_CHAT` (the input stops there, so anything longer did not
 * come from it and is dropped, never cut).
 */
export function cleanChat(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > MAX_CHAT * 4) return null
  const text = Array.from(v, (ch) => (invisible(ch.codePointAt(0) ?? 0) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || [...text].length > MAX_CHAT) return null
  return text
}

/**
 * C0/C1 controls, zero-widths, bidi overrides and the like: nothing a person
 * types on purpose, and the bidi ones can turn a line around.
 */
function invisible(c: number): boolean {
  return (
    c <= 0x1f ||
    (c >= 0x7f && c <= 0x9f) ||
    c === 0xad ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x202a && c <= 0x202e) ||
    (c >= 0x2060 && c <= 0x206f) ||
    c === 0xfeff
  )
}

/** The list with one more line on the end, kept to `CHAT_KEEP`. */
export function appendChat(lines: readonly ChatLine[], line: ChatLine): ChatLine[] {
  if (lines.some((l) => l.id === line.id)) return [...lines]
  const next = [...lines, line]
  return next.length > CHAT_KEEP ? next.slice(next.length - CHAT_KEEP) : next
}

/** How long a bubble stays over a seat: longer for a longer line, within limits. */
export function bubbleMs(text: string): number {
  return Math.min(8_000, 3_500 + [...text].length * 60)
}
