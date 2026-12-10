// Table chat in a room: what may be sent, and how the browser keeps the list.
//
// The socket is open to anybody with the URL, so the parser is the line between
// what a person typed and what the room passes on to everybody else.

import test from 'ava'
import {
  appendChat,
  bubbleMs,
  CHAT_KEEP,
  cleanChat,
  MAX_CHAT,
  type ChatLine,
} from '@/lib/multiplayer/chat'
import { parseClientMessage } from '@/lib/multiplayer/protocol'
import {
  isBardLine,
  isEmojiOnly,
  QUICK_EMOJI,
  QUICK_TERMS,
  QUICK_VI,
} from '@/lib/multiplayer/quickChat'

const line = (id: string, text = 'hi'): ChatLine => ({
  id,
  from: 'p1',
  name: 'Sam',
  text,
  at: 1_000,
  watcher: false,
})

test('a chat line is trimmed and its whitespace collapsed', (t) => {
  t.is(cleanChat('  nice   hand \n\t sir  '), 'nice hand sir')
})

test('nothing to say is nothing sent', (t) => {
  t.is(cleanChat(''), null)
  t.is(cleanChat('   \n '), null)
  t.is(cleanChat(42), null)
  t.is(cleanChat(null), null)
})

test('control, zero-width and bidi characters do not survive', (t) => {
  t.is(cleanChat('gg\u0000​‮ wp'), 'gg wp')
  t.is(cleanChat('​​'), null)
})

test('the limit is exactly MAX_CHAT characters, counted as people see them', (t) => {
  t.is(MAX_CHAT, 80)
  t.is(cleanChat('a'.repeat(MAX_CHAT)), 'a'.repeat(MAX_CHAT))
  t.is(cleanChat('a'.repeat(MAX_CHAT + 1)), null)
  // Eighty emoji are eighty characters, though each is two UTF-16 units.
  t.is(cleanChat('🂡'.repeat(MAX_CHAT)), '🂡'.repeat(MAX_CHAT))
  t.is(cleanChat('🂡'.repeat(MAX_CHAT + 1)), null)
})

test('the parser takes a chat line and refuses one that is too long or empty', (t) => {
  t.deepEqual(parseClientMessage(JSON.stringify({ t: 'chat', text: ' gl ' })), {
    t: 'chat',
    text: 'gl',
  })
  t.is(parseClientMessage(JSON.stringify({ t: 'chat', text: 'x'.repeat(MAX_CHAT + 1) })), null)
  t.is(parseClientMessage(JSON.stringify({ t: 'chat', text: '' })), null)
  t.is(parseClientMessage(JSON.stringify({ t: 'chat', text: { evil: true } })), null)
  t.is(parseClientMessage(JSON.stringify({ t: 'chat' })), null)
})

test('a line already in the list is not added twice', (t) => {
  const once = appendChat([], line('a'))
  t.is(appendChat(once, line('a')).length, 1)
})

test('the list keeps the newest CHAT_KEEP lines', (t) => {
  let lines: ChatLine[] = []
  for (let i = 0; i < CHAT_KEEP + 5; i++) lines = appendChat(lines, line(`l${i}`))
  t.is(lines.length, CHAT_KEEP)
  t.is(lines[0].id, 'l5')
  t.is(lines.at(-1)?.id, `l${CHAT_KEEP + 4}`)
})

test('a bubble stays longer for a longer line, within bounds', (t) => {
  t.true(bubbleMs('gg') < bubbleMs('that was a very long and thoughtful line about the river'))
  t.true(bubbleMs('a') >= 3_500)
  t.true(bubbleMs('a'.repeat(MAX_CHAT)) <= 8_000)
})

// --- the quick picker --------------------------------------------------------

test('every quick line is sent as it is written: it survives cleanChat unchanged', (t) => {
  const lines = [
    ...QUICK_EMOJI,
    ...QUICK_TERMS.flatMap((q) => [q.term, q.bard]),
    ...QUICK_VI.map((q) => q.text),
  ]
  for (const text of lines) t.is(cleanChat(text), text, text)
})

test('quick lines are unique, so a tap is never ambiguous', (t) => {
  const terms = QUICK_TERMS.map((q) => q.term)
  const bards = QUICK_TERMS.map((q) => q.bard)
  t.is(new Set(terms).size, terms.length)
  t.is(new Set(bards).size, bards.length)
  t.is(new Set(QUICK_EMOJI).size, QUICK_EMOJI.length)
  t.is(new Set(QUICK_VI.map((q) => q.text)).size, QUICK_VI.length)
})

test('the picker has the terms asked for, each with a bard line', (t) => {
  const terms = QUICK_TERMS.map((q) => q.term)
  for (const term of ['Noob', 'Skill issue', 'GG', 'WTF', 'Get rekt', 'AFK']) {
    t.true(terms.includes(term), term)
  }
  t.is(QUICK_TERMS.find((q) => q.term === 'GG')?.bard, 'A fine battle, good sir')
})

test('the Vietnamese lines are precomposed, glossed and free of money talk', (t) => {
  t.is(QUICK_VI.length, 12)
  for (const q of QUICK_VI) {
    t.is(q.text, q.text.normalize('NFC'), q.text)
    t.true(q.gloss.length > 0, q.text)
    for (const word of ['tiền', 'gỡ', 'cháy túi', 'đô'])
      t.false(q.text.toLowerCase().includes(word), q.text)
  }
  t.false(isBardLine('Đánh hay!'))
})

test('no emoji in the picker reads as money or a casino', (t) => {
  for (const e of ['💰', '💵', '🎰', '🤑', '💸']) t.false(QUICK_EMOJI.includes(e as never), e)
})

test('a bard line is known as one; the gamer term is not', (t) => {
  t.true(isBardLine('What sorcery is this?!'))
  t.false(isBardLine('WTF'))
})

test('a line of one to three emoji is drawn large; anything else is text', (t) => {
  for (const e of QUICK_EMOJI) t.true(isEmojiOnly(e), e)
  t.true(isEmojiOnly('🔥🔥'))
  t.true(isEmojiOnly('👍🏽'))
  t.true(isEmojiOnly('♠️'))
  t.false(isEmojiOnly('🔥🔥🔥🔥'))
  t.false(isEmojiOnly('nice 🔥'))
  t.false(isEmojiOnly('123'))
  t.false(isEmojiOnly('GG'))
})
