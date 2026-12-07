import test from 'ava'
import { LATE_JOIN_CHOICES } from '@/config/roomRules'
import { VENUES } from '@/config/venues'
import { settle as settleLedger } from '@/lib/multiplayer/ledger'
import { parseClientMessage } from '@/lib/multiplayer/protocol'
import {
  act,
  answerAsk,
  askToJoin,
  buyInChips,
  cancelAsk,
  configure,
  createRoom,
  freeChairs,
  join,
  MAX_REQUESTS,
  setLateJoin,
  setSpectators,
  start,
  tick,
  type Joiner,
  type Result,
  type RoomState,
} from '@/lib/multiplayer/room'
import { viewFor } from '@/lib/multiplayer/view'
import { mulberry32 } from '@/lib/poker/cards'
import { isHandComplete, legalActions, type Action } from '@/lib/poker/engine'

// Joining a private live room after the deal (docs/multiplayer.md, "Late joins").
// Somebody watching asks; the host lets them in or not. In, they buy in for the
// starting stack and are dealt in from the next hand.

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

const failsWith = (r: Result): string | null => (r.ok ? null : r.error)

/** A dealt room of `n` people in `seats` chairs, with late joins on unless told otherwise. */
function dealt(n = 2, seats = 6, lateJoin = true): RoomState {
  let s = createRoom({ code: 'ABCDEF', kind: 'private', venue: pub, host: person(0), now: 0 })
  for (let i = 1; i < n; i++) s = must(join(s, person(i), 0))
  s = must(configure(s, 'user-0', { seats, lateJoin }))
  return must(start(s, 'user-0', 0, mulberry32(1)))
}

/** Everybody puts it all in, every street, until the hand is over. */
function shoveOut(s: RoomState, now: number): RoomState {
  while (s.phase === 'playing' && s.hand && !isHandComplete(s.hand)) {
    const hand = s.hand
    const legal = legalActions(hand)!
    const seat = s.players.find((p) => p.id === hand.players[hand.toActIndex].id)!
    const action: Action = legal.canBet
      ? { type: 'bet', amount: legal.maxRaiseTo }
      : legal.canRaise
        ? { type: 'raise', amount: legal.maxRaiseTo }
        : legal.canCall
          ? { type: 'call' }
          : { type: 'check' }
    s = must(act(s, seat.userId!, action, now))
  }
  return s
}

test('the host can offer late joins as a room is opened', (t) => {
  let s = createRoom({ code: 'ABCDEF', kind: 'private', venue: pub, host: person(0), now: 0 })
  for (const [lateJoin] of LATE_JOIN_CHOICES) {
    t.true(configure(s, 'user-0', { lateJoin }).ok, `lateJoin ${lateJoin}`)
  }
  s = createRoom({ code: 'ABCDEF', kind: 'slow', venue: pub, host: person(0), now: 0 })
  t.is(failsWith(configure(s, 'user-0', { lateJoin: true })), 'bad-settings')
})

test('nobody can ask while the rule is off', (t) => {
  const s = dealt(2, 6, false)
  t.is(failsWith(askToJoin(s, person(5), 0)), 'no-late-join')
})

test('an ask waits for the host and only the host sees it', (t) => {
  const s = must(askToJoin(dealt(), person(5), 100))
  t.is(s.requests?.length, 1)
  t.is(s.players.length, 2, 'nobody seated yet')
  const host = viewFor(s, 'user-0')
  t.deepEqual(
    host.requests.map((r) => r.name),
    ['Player 5'],
  )
  t.false(JSON.stringify(host).includes('user-5'), 'no account in the view')
  t.deepEqual(viewFor(s, 'user-1').requests, [])
  t.is(viewFor(s, 'user-5').ask, 'asked')
  // Asking twice is the one ask.
  t.is(must(askToJoin(s, person(5), 200)).requests?.length, 1)
})

test('letting somebody in seats them with a fresh buy-in, dealt from the next hand', (t) => {
  let s = must(askToJoin(dealt(), person(5), 100))
  const prize = s.prize
  const id = s.requests![0].id
  t.is(failsWith(answerAsk(s, 'user-1', id, true, 200)), 'not-host')
  s = must(answerAsk(s, 'user-0', id, true, 200))
  const late = s.players.find((p) => p.userId === 'user-5')!
  t.is(late.stack, buyInChips(s))
  t.is(late.place, null)
  t.is(s.prize, prize + s.buyIn)
  t.is(s.requests, undefined)
  t.false(
    s.hand!.players.some((p) => p.id === late.id),
    'not in the hand being played',
  )
  s = shoveOut(s, 300)
  if (s.phase === 'playing') {
    s = tick(s, s.dueAt!, mulberry32(2))
    t.true(
      s.hand!.players.some((p) => p.id === late.id),
      'dealt in next hand',
    )
  }
  // Their device charges the buy-in once it sees them seated in the game.
  const { delta } = settleLedger({}, viewFor(s, 'user-5'), 0)
  t.is(delta, -s.buyIn)
})

test('declining is for this game: they can watch but not ask again', (t) => {
  let s = must(askToJoin(dealt(), person(5), 100))
  s = must(answerAsk(s, 'user-0', s.requests![0].id, false, 200))
  t.is(s.players.length, 2)
  t.is(viewFor(s, 'user-5').ask, 'declined')
  t.is(failsWith(askToJoin(s, person(5), 300)), 'illegal')
})

test('an ask can be taken back', (t) => {
  let s = must(askToJoin(dealt(), person(5), 100))
  s = must(cancelAsk(s, 'user-5'))
  t.is(s.requests, undefined)
  t.is(viewFor(s, 'user-5').ask, 'none')
})

test('a full table takes no asks until somebody is knocked out', (t) => {
  let s = dealt(2, 2)
  t.is(freeChairs(s), 0)
  t.is(failsWith(askToJoin(s, person(5), 0)), 'full')
  // Shove until the heads-up game ends: a knocked-out player frees their chair.
  for (let i = 0; i < 50 && s.phase === 'playing'; i++) {
    s = shoveOut(s, 1000)
    if (s.phase === 'playing') s = tick(s, s.dueAt!, mulberry32(i))
  }
  t.is(s.phase, 'finished')
  t.is(failsWith(askToJoin(s, person(5), 0)), 'closed', 'no asks once it is over')
})

test('a knocked-out player frees a chair, and finishes below the newcomer', (t) => {
  let s = dealt(3, 3)
  for (let i = 0; i < 50 && !s.players.some((p) => p.place !== null); i++) {
    s = shoveOut(s, 1000)
    if (s.phase === 'playing' && !s.players.some((p) => p.place !== null)) {
      s = tick(s, s.dueAt!, mulberry32(i))
    }
  }
  if (s.phase !== 'playing') return t.pass('the deal ended the game; nothing to test')
  const out = s.players.find((p) => p.place !== null)!
  const place = out.place!
  t.is(freeChairs(s), 1)
  s = must(askToJoin(s, person(5), 2000))
  s = must(answerAsk(s, 'user-0', s.requests![0].id, true, 2000))
  t.is(s.players.find((p) => p.id === out.id)!.place, place + 1)
  t.is(freeChairs(s), 0)
})

test('the removed and the host’s blocked cannot ask', (t) => {
  const s = dealt()
  t.is(failsWith(askToJoin({ ...s, banned: ['user-5'] }, person(5), 0)), 'kicked')
  t.is(failsWith(askToJoin({ ...s, blocks: { 'user-0': ['user-5'] } }, person(5), 0)), 'kicked')
  t.is(failsWith(askToJoin(s, person(1), 0)), 'illegal', 'already seated')
})

test('asks are capped', (t) => {
  let s = dealt(2, 15)
  for (let i = 0; i < MAX_REQUESTS; i++) s = must(askToJoin(s, person(100 + i), 0))
  t.is(failsWith(askToJoin(s, person(999), 0)), 'full')
})

test('turning the rule off, or watching off, answers every ask', (t) => {
  const s = must(askToJoin(dealt(), person(5), 0))
  t.is(must(setLateJoin(s, 'user-0', false)).requests, undefined)
  t.is(must(setSpectators(s, 'user-0', false)).requests, undefined)
  t.is(failsWith(setLateJoin(s, 'user-1', false)), 'not-host')
})

test('the messages parse, and nothing else does', (t) => {
  t.deepEqual(parseClientMessage('{"t":"ask"}'), { t: 'ask' })
  t.deepEqual(parseClientMessage('{"t":"unask"}'), { t: 'unask' })
  t.deepEqual(parseClientMessage('{"t":"late-join","allow":true}'), {
    t: 'late-join',
    allow: true,
  })
  t.deepEqual(parseClientMessage('{"t":"answer","id":"r12","accept":false}'), {
    t: 'answer',
    id: 'r12',
    accept: false,
  })
  t.is(parseClientMessage('{"t":"answer","id":"r12"}'), null)
  t.is(parseClientMessage('{"t":"late-join","allow":"yes"}'), null)
  t.deepEqual(parseClientMessage('{"t":"configure","settings":{"lateJoin":true}}'), {
    t: 'configure',
    settings: { lateJoin: true },
  })
})
