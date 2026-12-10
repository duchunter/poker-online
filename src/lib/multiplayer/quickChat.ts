// The one-tap lines in a room's chat picker: emoji, gamer talk, the same
// gamer talk as a bard would say it, and Vietnamese table talk.
//
// They go out as ordinary chat lines (lib/multiplayer/chat), so the room
// server, the length limit, the rate limit and blocks treat them exactly like
// typed text. Nothing here is a new kind of message.

/**
 * Reactions for the moments a poker table has: a nice hand, a bad beat, a
 * bluff, a long think, good luck. Nothing about money or casinos (no 💰 💵 🎰
 * 🤑: see docs/brand.md), and nothing rude.
 */
export const QUICK_EMOJI = [
  '👍',
  '👏',
  '😂',
  '😮',
  '😭',
  '😤',
  '🤔',
  '😎',
  '🔥',
  '💀',
  '🤡',
  '🙈',
  '🙏',
  '🍀',
  '🃏',
  '🎉',
] as const

/** A gamer term and how a bard would put it. */
export interface QuickTerm {
  /** What the Gamer tab sends, and the label on both tabs. */
  term: string
  /** What the Bard tab sends. */
  bard: string
}

/**
 * Friendly first, taunts after, then the comings and goings. The plainly
 * hostile lines (STFU, "you are useless", "hacker"...) are left out: a tap is
 * too easy a way to throw those at a table of strangers.
 */
export const QUICK_TERMS: readonly QuickTerm[] = [
  { term: 'GG', bard: 'A fine battle, good sir' },
  { term: 'Nice try', bard: 'A valiant attempt, good sir' },
  { term: 'LOL', bard: 'Mine laughter knows no bounds' },
  { term: 'OMG', bard: 'By the heavens above!' },
  { term: 'WTF', bard: 'What sorcery is this?!' },
  { term: 'Noob', bard: 'Thy skill is most lacking' },
  { term: 'Skill issue', bard: '’Tis a failing of thine own abilities' },
  { term: 'Get rekt', bard: 'Thou hast been utterly vanquished' },
  { term: 'AFK', bard: 'I must briefly depart from this realm' },
  { term: 'I lagged', bard: 'My connection hath betrayed me' },
]

/** A Vietnamese line and what it means, for the tab's tooltips. */
export interface QuickVi {
  /** What the Tiếng Việt tab sends. Precomposed (NFC), so it looks the same everywhere. */
  text: string
  /** The English sense of it. */
  gloss: string
}

/**
 * Vietnamese table talk, in the same order as the gamer terms: praise first,
 * light teasing, then table moments, then the comings and goings. No insults
 * (ngu, óc chó, hack à...) and nothing about money (gỡ, cháy túi, tiền...):
 * see docs/brand.md.
 */
export const QUICK_VI: readonly QuickVi[] = [
  { text: 'Đánh hay!', gloss: 'Well played' },
  { text: 'Đỉnh quá', gloss: 'Amazing' },
  { text: 'Ăn may thôi', gloss: 'Just lucky' },
  { text: 'Chúc may mắn', gloss: 'Good luck' },
  { text: 'Cay quá', gloss: 'So salty' },
  { text: 'Bịp à?', gloss: 'Bluffing, huh?' },
  { text: 'Không tin đâu', gloss: "I don't believe you" },
  { text: 'Toang rồi', gloss: "It's over for me" },
  { text: 'Tất tay luôn!', gloss: 'All in!' },
  { text: 'Suy nghĩ lâu thế?', gloss: 'Taking so long?' },
  { text: 'Đợi chút nhé', gloss: 'One sec' },
  { text: 'Mạng lag quá', gloss: 'My connection lagged' },
]

const BARD = new Set(QUICK_TERMS.map((t) => t.bard))

/** Whether a line is one of the Bard tab's, so it can be drawn in character. */
export function isBardLine(text: string): boolean {
  return BARD.has(text)
}

/** Emoji pieces that are not a picture themselves: variation selector, joiner, skin tones. */
const JOINERS = /\u{fe0f}|\u{200d}|[\u{1f3fb}-\u{1f3ff}]|\s/gu
const PICTURE = /\p{Extended_Pictographic}/gu

/**
 * A line that is nothing but one to three emoji, which a bubble draws large
 * and bare instead of as text.
 */
export function isEmojiOnly(text: string): boolean {
  const pictures = text.match(PICTURE)?.length ?? 0
  if (pictures === 0 || pictures > 3) return false
  return text.replace(PICTURE, '').replace(JOINERS, '') === ''
}
