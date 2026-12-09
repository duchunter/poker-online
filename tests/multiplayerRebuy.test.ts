import test from 'ava'
import { REBUY_CHOICES, REBUY_WAIT_CHOICES } from '@/config/roomRules'
import { VENUES } from '@/config/venues'
import { settle as settleLedger } from '@/lib/multiplayer/ledger'
import { parseClientMessage } from '@/lib/multiplayer/protocol'
import {
  act,
  buyInChips,
  configure,
  createRoom,
  declineRebuy,
  join,
  kick,
  leave,
  mayRebuy,
  rebuy,
  start,
  tick,
  REBUY_MS,
  REBUY_OPEN_MS,
  type Joiner,
  type RebuyCap,
  type RebuyWait,
  type Result,
  type RoomState,
} from '@/lib/multiplayer/room'
import { standings } from '@/lib/multiplayer/standings'
import { viewFor } from '@/lib/multiplayer/view'
import { mulberry32 } from '@/lib/poker/cards'
import { isHandComplete, legalActions, type Action } from '@/lib/poker/engine'

// Buy-ins at a private live room (docs/multiplayer.md, "Buy-ins"). A player who
// busts may buy back in for the starting stack within REBUY_MS, up to the
// host's cap; until they decide they are not placed, and the game waits on
// them instead of ending.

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

/** A dealt room of `n` people with the host's buy-in rule (and, if given, its window). */
function dealt(rebuys: RebuyCap, n = 2, seed = 1, rebuyWait?: RebuyWait): RoomState {
  let s = createRoom({ code: 'ABCDEF', kind: 'private', venue: pub, host: person(0), now: 0 })
  for (let i = 1; i < n; i++) s = must(join(s, person(i), 0))
  s = must(configure(s, 'user-0', rebuyWait === undefined ? { rebuys } : { rebuys, rebuyWait }))
  return must(start(s, 'user-0', 0, mulberry32(seed)))
}

/**
 * Everybody puts it all in, every street, until the hand is over; `sitter`, if
 * given, checks when it can and folds when it can't.
 */
function shoveOut(s: RoomState, now: number, sitter?: string): RoomState {
  while (s.phase === 'playing' && s.hand && !isHandComplete(s.hand)) {
    const hand = s.hand
    const legal = legalActions(hand)!
    const seat = s.players.find((p) => p.id === hand.players[hand.toActIndex].id)!
    const action: Action =
      seat.id === sitter
        ? legal.canCheck
          ? { type: 'check' }
          : { type: 'fold' }
        : legal.canBet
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

/** Shove hand after hand until somebody busts (a chopped pot busts nobody). */
function untilBust(s: RoomState, now: number, rng = mulberry32(9)): RoomState {
  for (let i = 0; i < 50; i++) {
    s = shoveOut(s, now)
    const busted = s.players.some(
      (p) => p.rebuyUntil !== undefined || (p.place !== null && p.place > 1),
    )
    if (busted || s.phase !== 'playing') return s
    s = tick(s, s.dueAt!, rng)
  }
  throw new Error('nobody busted')
}

const loser = (s: RoomState) =>
  s.players.find((p) => p.rebuyUntil !== undefined || (p.place !== null && p.place > 1))!

test('with buy-ins off, a heads-up bust ends the game as before', (t) => {
  const s = untilBust(dealt(0), 1000)
  t.is(s.phase, 'finished')
  t.deepEqual(s.players.map((p) => p.place).sort(), [1, 2])
  t.true(s.players.every((p) => p.rebuyUntil === undefined))
})

test('a bust with buy-ins on waits on the decision instead of ending', (t) => {
  const s = untilBust(dealt(2), 1000)
  const out = loser(s)
  t.is(s.phase, 'playing')
  t.is(s.dueKind, 'rebuy')
  t.is(s.dueAt, 1000 + REBUY_MS)
  t.is(out.place, null)
  t.is(out.stack, 0)
  t.is(out.rebuyUntil, 1000 + REBUY_MS)
})

test('buying back in restores the starting stack, grows the prize, and deals on', (t) => {
  let s = untilBust(dealt(2), 1000)
  const out = loser(s)
  const prize = s.prize
  s = must(rebuy(s, out.userId!, 2000))
  const back = s.players.find((p) => p.id === out.id)!
  t.is(back.stack, buyInChips(s))
  t.is(back.rebuys, 1)
  t.is(back.rebuyUntil, undefined)
  t.is(s.prize, prize + s.buyIn)
  t.is(s.dueKind, 'next-hand')
  s = tick(s, s.dueAt!, mulberry32(3))
  t.true(
    s.hand!.players.some((p) => p.id === out.id),
    'dealt in again',
  )
})

test('a game for fun takes buy-ins without a prize', (t) => {
  let s = createRoom({ code: 'ABCDEF', kind: 'private', venue: pub, host: person(0), now: 0 })
  s = must(join(s, person(1), 0))
  s = must(configure(s, 'user-0', { rebuys: 1, forRoll: false }))
  s = untilBust(must(start(s, 'user-0', 0, mulberry32(1))), 1000)
  s = must(rebuy(s, loser(s).userId!, 1000))
  t.is(s.prize, 0)
})

test('running out of time is a no: placed, and the game ends', (t) => {
  let s = untilBust(dealt(2), 1000)
  const out = loser(s)
  t.is(tick(s, 1000 + REBUY_MS - 1, mulberry32(1)), s, 'not yet')
  s = tick(s, 1000 + REBUY_MS, mulberry32(1))
  t.is(s.phase, 'finished')
  t.is(s.players.find((p) => p.id === out.id)!.place, 2)
  t.false(rebuy(s, out.userId!, 1000 + REBUY_MS).ok)
})

test('a room without a window chosen gives 15 s', (t) => {
  t.is(REBUY_MS, 15_000)
  t.is(loser(untilBust(dealt(2), 1000)).rebuyUntil, 1000 + 15_000)
})

test('the host can give 30 s instead', (t) => {
  let s = untilBust(dealt(2, 2, 1, 30), 1000)
  const out = loser(s)
  t.is(out.rebuyUntil, 1000 + 30_000)
  t.is(s.dueAt, 1000 + 30_000)
  t.is(tick(s, 1000 + 30_000 - 1, mulberry32(1)), s, 'still deciding at 29.999 s')
  s = tick(s, 1000 + 30_000, mulberry32(1))
  t.is(s.phase, 'finished')
})

test('"until they answer" holds the table on the decision, then deals on a buy-in', (t) => {
  let s = untilBust(dealt(2, 2, 1, 'open'), 1000)
  const out = loser(s)
  t.is(s.dueKind, 'rebuy')
  t.is(out.rebuyUntil, 1000 + REBUY_OPEN_MS)
  // Well past any timed window, still waiting.
  t.is(tick(s, 1000 + 30 * 60_000, mulberry32(1)), s)
  s = must(rebuy(s, out.userId!, 1000 + 30 * 60_000))
  t.is(s.dueKind, 'next-hand')
  t.is(s.players.find((p) => p.id === out.id)!.stack, buyInChips(s))
})

test('"until they answer" still ends on a no, a leave, a removal or the backstop', (t) => {
  const s = untilBust(dealt(2, 2, 1, 'open'), 1000)
  const out = loser(s)
  t.is(must(declineRebuy(s, out.userId!, 5000)).phase, 'finished')
  t.is(leave(s, out.userId!, 5000).phase, 'finished')
  // The host removes them (when the host isn't the one deciding).
  if (out.userId !== 'user-0') t.is(must(kick(s, 'user-0', out.id, 5000)).phase, 'finished')
  t.is(tick(s, 1000 + REBUY_OPEN_MS, mulberry32(1)).phase, 'finished')
})

test('a buy-in after the deadline is refused', (t) => {
  const s = untilBust(dealt(2), 1000)
  t.false(rebuy(s, loser(s).userId!, 1001 + REBUY_MS).ok)
})

test('declining, or leaving, ends it at once', (t) => {
  const s = untilBust(dealt(2), 1000)
  const out = loser(s)
  for (const next of [must(declineRebuy(s, out.userId!, 1500)), leave(s, out.userId!, 1500)]) {
    t.is(next.phase, 'finished')
    t.is(next.players.find((p) => p.id === out.id)!.place, 2)
    t.is(next.players.find((p) => p.id !== out.id)!.place, 1)
  }
})

test('only the busted player decides, and only for themselves', (t) => {
  const s = untilBust(dealt(2), 1000)
  const winner = s.players.find((p) => p.id !== loser(s).id)!
  t.false(rebuy(s, winner.userId!, 1500).ok)
  t.false(declineRebuy(s, winner.userId!, 1500).ok)
  t.false(rebuy(s, 'user-99', 1500).ok)
})

test('the cap is the cap: the last buy-in used, the next bust is the end', (t) => {
  let s = untilBust(dealt(1), 1000)
  let rng = mulberry32(4)
  s = must(rebuy(s, loser(s).userId!, 1000))
  // Keep going until somebody busts with the cap reached or the game ends.
  for (let i = 0; i < 20 && s.phase === 'playing'; i++) {
    s = tick(s, s.dueAt!, rng)
    s = shoveOut(s, 2000)
    const deciding = s.players.find((p) => p.rebuyUntil !== undefined)
    if (deciding) {
      // Only the player with a buy-in left may be asked.
      t.is(deciding.rebuys ?? 0, 0)
      s = must(rebuy(s, deciding.userId!, 2000))
      rng = mulberry32(5 + i)
    }
  }
  t.is(s.phase, 'finished')
  const last = s.players.find((p) => p.place === 2)!
  t.is(last.rebuys, 1)
})

test('with more than one still in, the table deals on while somebody decides', (t) => {
  // Three equal stacks all in always bust two at once, so one player sits the
  // hand out: the other two shove, and the loser busts with two still in.
  for (let seed = 1; seed < 30; seed++) {
    let s = dealt('unlimited', 3, seed)
    const hand = s.hand!
    const sitter = hand.players[hand.toActIndex].id
    s = shoveOut(s, 1000, sitter)
    const alive = s.players.filter((p) => p.place === null && p.stack > 0).length
    if (alive !== 2) continue // a chopped pot busts nobody
    t.is(s.phase, 'playing')
    t.is(s.dueKind, 'next-hand')
    const out = s.players.find((p) => p.rebuyUntil !== undefined)!
    t.truthy(out)
    t.not(out.id, sitter)
    t.is(out.place, null)
    const at = s.dueAt!
    s = tick(s, at, mulberry32(seed))
    t.is(s.hand!.players.length, 2)
    t.false(
      s.hand!.players.some((p) => p.id === out.id),
      'not dealt while deciding',
    )
    // Bought back in mid-hand: chips now, cards from the next deal.
    s = must(rebuy(s, out.userId!, at))
    t.is(s.players.find((p) => p.id === out.id)!.stack, buyInChips(s))
    t.false(s.hand!.players.some((p) => p.id === out.id))
    return
  }
  t.fail('no seed busted one of three')
})

test('bots, players who left and players at the cap may not buy in', (t) => {
  const s = dealt(2)
  const base = { bot: false, left: false, standing: false, rebuys: 0 }
  t.true(mayRebuy(s, base))
  t.false(mayRebuy(s, { ...base, bot: true }))
  t.false(mayRebuy(s, { ...base, left: true }))
  t.false(mayRebuy(s, { ...base, standing: true }))
  t.false(mayRebuy(s, { ...base, rebuys: 2 }))
  t.true(mayRebuy(dealt('unlimited'), { ...base, rebuys: 50 }))
  t.false(mayRebuy(dealt(0), base))
})

test('buy-ins are for private live rooms, and every choice shown is accepted', (t) => {
  const lobby = () =>
    createRoom({ code: 'ABCDEF', kind: 'private', venue: pub, host: person(0), now: 0 })
  for (const [rebuys] of REBUY_CHOICES) t.true(configure(lobby(), 'user-0', { rebuys }).ok)
  t.false(configure(lobby(), 'user-0', { rebuys: 4 as RebuyCap }).ok)
  const slow = createRoom({ code: 'ABCDEF', kind: 'slow', venue: pub, host: person(0), now: 0 })
  t.false(configure(slow, 'user-0', { rebuys: 1 }).ok)
  t.true(configure(slow, 'user-0', { rebuys: 0 }).ok)
  for (const [rebuyWait] of REBUY_WAIT_CHOICES)
    t.true(configure(lobby(), 'user-0', { rebuys: 1, rebuyWait }).ok, `wait ${rebuyWait}`)
  t.false(configure(lobby(), 'user-0', { rebuyWait: 20 as RebuyWait }).ok)
  t.false(configure(slow, 'user-0', { rebuyWait: 30 }).ok)
})

test('the protocol carries the decision and the setting', (t) => {
  t.deepEqual(parseClientMessage(JSON.stringify({ t: 'rebuy' })), { t: 'rebuy' })
  t.deepEqual(parseClientMessage(JSON.stringify({ t: 'no-rebuy' })), { t: 'no-rebuy' })
  t.deepEqual(
    parseClientMessage(JSON.stringify({ t: 'configure', settings: { rebuys: 'unlimited' } })),
    { t: 'configure', settings: { rebuys: 'unlimited' } },
  )
  t.is(parseClientMessage(JSON.stringify({ t: 'configure', settings: { rebuys: 'lots' } })), null)
  t.deepEqual(
    parseClientMessage(JSON.stringify({ t: 'configure', settings: { rebuyWait: 'open' } })),
    { t: 'configure', settings: { rebuyWait: 'open' } },
  )
  t.is(parseClientMessage(JSON.stringify({ t: 'configure', settings: { rebuyWait: 20 } })), null)
})

test('the Roll is charged once for each buy-in', (t) => {
  let s = untilBust(dealt(2), 1000)
  const out = loser(s)
  let ledger = settleLedger({}, viewFor(s, out.userId), 1000).ledger
  t.is(Object.values(ledger)[0].paid, s.buyIn)
  s = must(rebuy(s, out.userId!, 1000))
  const first = settleLedger(ledger, viewFor(s, out.userId), 1000)
  t.is(first.delta, -s.buyIn)
  ledger = first.ledger
  t.is(settleLedger(ledger, viewFor(s, out.userId), 1000).delta, 0, 'not twice')
})

test('the view shows buy-ins and who is deciding', (t) => {
  const s = untilBust(dealt(2), 1000)
  const out = loser(s)
  const view = viewFor(s, null)
  t.is(view.buyInChips, buyInChips(s))
  const seat = view.players.find((p) => p.id === out.id)!
  t.is(seat.rebuyUntil, 1000 + REBUY_MS)
  t.is(seat.rebuys, 0)
})

test('standings rank by chips less the buy-ins after the first', (t) => {
  const rows = standings(
    [
      { id: 'a', stack: 3000, place: null, rebuys: 2 },
      { id: 'b', stack: 2500, place: null, rebuys: 0 },
      { id: 'c', stack: 1500, place: null, rebuys: 1 },
      { id: 'd', stack: 0, place: 4, rebuys: 1 },
    ],
    {},
    1000,
  )
  t.deepEqual(
    rows.map((r) => [r.id, r.rank, r.net, r.rebuys]),
    [
      ['b', 1, 2500, 0],
      ['a', 2, 1000, 2],
      ['c', 3, 500, 1],
      ['d', 4, 0, 1],
    ],
  )
})

test('standings without buy-ins are by chips, as before', (t) => {
  const rows = standings([
    { id: 'a', stack: 3000, place: null, rebuys: 2 },
    { id: 'b', stack: 2500, place: null },
  ])
  t.deepEqual(
    rows.map((r) => r.id),
    ['a', 'b'],
  )
})
