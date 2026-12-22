import test from 'ava'
import { VENUES } from '@/config/venues'
import { parseClientMessage } from '@/lib/multiplayer/protocol'
import {
  act,
  configure,
  createRoom,
  handPauseMs,
  join,
  start,
  MAX_SHOWDOWN_SECONDS,
  MIN_SHOWDOWN_SECONDS,
  NEXT_HAND_MS,
  type Joiner,
  type Result,
  type RoomState,
} from '@/lib/multiplayer/room'
import { mulberry32 } from '@/lib/poker/cards'
import { isHandComplete, legalActions, type Action } from '@/lib/poker/engine'

// The pause after a showdown (docs/multiplayer.md, "Showdown pause"): the
// host's number of seconds, held longer only for an all-in's board to land.

const pub = VENUES[1]
const person = (n: number): Joiner => ({
  userId: `user-${n}`,
  name: `Player ${n}`,
  avatar: { seed: `s${n}`, backgroundColor: 'b6e3f4' },
  ring: null,
})

const must = (r: Result): RoomState => {
  if (!r.ok) throw new Error(r.error)
  return r.state
}

const lobby = (kind: 'private' | 'slow' = 'private') =>
  createRoom({ code: 'ABCDEF', kind, venue: pub, host: person(0), now: 0 })

function dealt(showdownSeconds?: number): RoomState {
  let s = must(join(lobby(), person(1), 0))
  if (showdownSeconds !== undefined) s = must(configure(s, 'user-0', { showdownSeconds }))
  return must(start(s, 'user-0', 0, mulberry32(1)))
}

const NOW = 1000

/** The hand played to its end, every move `pick`ed. */
function play(s: RoomState, pick: (legal: NonNullable<ReturnType<typeof legalActions>>) => Action) {
  while (s.hand && !isHandComplete(s.hand)) {
    const hand = s.hand
    const seat = s.players.find((p) => p.id === hand.players[hand.toActIndex].id)!
    s = must(act(s, seat.userId!, pick(legalActions(hand)!), NOW))
  }
  return s
}

const checkDown = (s: RoomState) =>
  play(s, (legal) => (legal.canCheck ? { type: 'check' } : { type: 'call' }))

test('a showdown waits the seconds the host picked, and 5 when nobody picked', (t) => {
  for (const [picked, seconds] of [
    [undefined, 5],
    [3, 3],
    [10, 10],
    [17, 17],
  ] as const) {
    const s = checkDown(dealt(picked))
    t.true(s.hand!.result!.showdown)
    t.is(s.dueKind, 'next-hand')
    t.is(s.dueAt, NOW + seconds * 1000, `picked ${picked}`)
  }
})

test('a hand everybody folded out of keeps its own pause', (t) => {
  const s = play(dealt(30), () => ({ type: 'fold' }))
  t.false(s.hand!.result!.showdown)
  t.is(s.dueAt, NOW + NEXT_HAND_MS)
})

test('a short pause never deals over an all-in board still landing', (t) => {
  const s = play(dealt(3), (legal) =>
    legal.canRaise ? { type: 'raise', amount: legal.maxRaiseTo } : { type: 'call' },
  )
  const hand = s.hand!
  t.true(hand.result!.showdown)
  t.is(hand.community.length, 5)
  t.is(handPauseMs(hand, { showdownSeconds: 3 }), 4_250)
  // Long enough already: the host's number stands, and so does the default.
  t.is(handPauseMs(hand, { showdownSeconds: 10 }), 10_000)
  t.is(handPauseMs(hand, {}), 5_000)
})

test('only whole seconds in range, and only a private live room', (t) => {
  const accepts = (showdownSeconds: number, s = lobby()) =>
    configure(s, 'user-0', { showdownSeconds }).ok
  t.true(accepts(MIN_SHOWDOWN_SECONDS))
  t.true(accepts(MAX_SHOWDOWN_SECONDS))
  for (const bad of [0, MIN_SHOWDOWN_SECONDS - 1, MAX_SHOWDOWN_SECONDS + 1, 4.5, Number.NaN]) {
    t.false(accepts(bad), `${bad}`)
  }
  t.false(accepts(5, lobby('slow')))
})

test('the protocol carries the setting and drops a bad one', (t) => {
  const parse = (showdownSeconds: unknown) =>
    parseClientMessage(JSON.stringify({ t: 'configure', settings: { showdownSeconds } }))
  t.deepEqual(parse(12), { t: 'configure', settings: { showdownSeconds: 12 } })
  for (const bad of [2, 31, 4.5, '5', null]) t.is(parse(bad), null, `${bad}`)
})
