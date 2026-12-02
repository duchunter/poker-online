import test from 'ava'
import { VENUES } from '@/config/venues'
import { mulberry32 } from '@/lib/poker/cards'
import {
  addBots,
  banWatcher,
  block,
  canWatch,
  configure,
  createRoom,
  join,
  kick,
  MAX_WATCHERS,
  setSpectators,
  spectatorsAllowed,
  start,
  tick,
  type Joiner,
  type Result,
  type RoomState,
} from '@/lib/multiplayer/room'
import { parseClientMessage } from '@/lib/multiplayer/protocol'
import { viewFor, type WatcherView } from '@/lib/multiplayer/view'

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
const errorOf = (r: Result): string | null => (r.ok ? null : r.error)

const room = (kind: 'private' | 'quick' | 'slow' = 'private') =>
  createRoom({
    code: 'ABCDEF',
    kind,
    venue: pub,
    ...(kind === 'quick' ? { reserved: ['user-0', 'user-1'] } : { host: person(0) }),
    now: 0,
  })

/** A private room with two people and the cast, dealt. */
function dealt(seed = 1): RoomState {
  const rng = mulberry32(seed)
  let s = must(join(room(), person(1), 0))
  s = must(addBots(s, 'user-0', 2, rng))
  return must(start(s, 'user-0', 0, rng))
}

// --- who may watch -------------------------------------------------------------

test('anybody may watch a private room, in the lobby or once it is dealt', (t) => {
  t.is(canWatch(room(), 'user-9', 0), null)
  t.is(canWatch(dealt(), 'user-9', 0), null)
  t.true(spectatorsAllowed(room()))
})

test('quick match and slow games cannot be watched', (t) => {
  t.is(canWatch(room('quick'), 'user-9', 0), 'not-invited')
  t.is(canWatch(room('slow'), 'user-9', 0), 'not-invited')
  t.false(spectatorsAllowed(room('quick')))
  t.false(spectatorsAllowed(room('slow')))
})

test('a finished or closed room cannot be watched', (t) => {
  t.is(canWatch({ ...dealt(), phase: 'finished' }, 'user-9', 0), 'closed')
  t.is(canWatch({ ...dealt(), phase: 'closed' }, 'user-9', 0), 'closed')
})

test('watching stops at the cap', (t) => {
  t.is(canWatch(dealt(), 'user-9', MAX_WATCHERS - 1), null)
  t.is(canWatch(dealt(), 'user-9', MAX_WATCHERS), 'watch-full')
})

test('a room stored before the rule existed lets people watch', (t) => {
  const s = dealt()
  const { spectators: _gone, ...settings } = s.settings
  const old: RoomState = { ...s, settings }
  t.is(old.settings.spectators, undefined)
  t.true(spectatorsAllowed(old))
  t.is(canWatch(old, 'user-9', 0), null)
})

test('somebody the host has blocked cannot watch either', (t) => {
  const s = createRoom({
    code: 'ABCDEF',
    kind: 'private',
    venue: pub,
    host: person(0),
    hostBlocks: ['user-9'],
    now: 0,
  })
  t.is(canWatch(s, 'user-9', 0), 'kicked')
  t.is(canWatch(s, 'user-8', 0), null)
})

test('a block made at the table by the host keeps that person from watching', (t) => {
  let s = must(join(room(), person(1), 0))
  const p1 = s.players.find((p) => p.userId === 'user-1')!.id
  s = must(block(s, 'user-0', p1))
  t.is(canWatch(s, 'user-1', 0), 'kicked')
})

// --- the host's rule -----------------------------------------------------------

test('only the host turns watching off and on, before or after the deal', (t) => {
  let s = dealt()
  t.is(errorOf(setSpectators(s, 'user-1', false)), 'not-host')
  const before = s.version
  s = must(setSpectators(s, 'user-0', false))
  t.false(s.settings.spectators!)
  t.true(s.version > before)
  t.is(canWatch(s, 'user-9', 0), 'no-watchers')
  t.false(spectatorsAllowed(s))
  s = must(setSpectators(s, 'user-0', true))
  t.is(canWatch(s, 'user-9', 0), null)
})

test('setting the rule to what it already is changes nothing', (t) => {
  const s = dealt()
  t.is(must(setSpectators(s, 'user-0', true)), s)
})

test('the rule is for private rooms only', (t) => {
  t.is(errorOf(setSpectators(room('slow'), 'user-0', false)), 'not-host')
  t.is(errorOf(setSpectators(room('quick'), 'user-0', false)), 'not-host')
})

test('configure leaves the spectators rule alone', (t) => {
  let s = must(setSpectators(room(), 'user-0', false))
  s = must(configure(s, 'user-0', { blinds: 'turbo' }))
  t.false(s.settings.spectators!)
})

// --- removing a watcher --------------------------------------------------------

test('the host removes a watcher for good: no watching, no sitting down', (t) => {
  let s = room()
  t.is(errorOf(banWatcher(s, 'user-1', 'user-9')), 'not-host')
  s = must(banWatcher(s, 'user-0', 'user-9'))
  t.is(canWatch(s, 'user-9', 0), 'kicked')
  t.is(errorOf(join(s, person(9), 0)), 'kicked')
  // Twice is once.
  t.is(must(banWatcher(s, 'user-0', 'user-9')), s)
})

test('a seated player, or the host, is not removed as a watcher', (t) => {
  const s = must(join(room(), person(1), 0))
  t.is(errorOf(banWatcher(s, 'user-0', 'user-1')), 'illegal')
  t.is(errorOf(banWatcher(s, 'user-0', 'user-0')), 'illegal')
  // A seated player goes through `kick`, which deals with the seat.
  const p1 = s.players.find((p) => p.userId === 'user-1')!.id
  t.is(canWatch(must(kick(s, 'user-0', p1, 0)), 'user-1', 0), 'kicked')
})

// --- what a watcher is sent ----------------------------------------------------

const rail: WatcherView[] = [
  { id: 'w1', name: 'Carol', avatar: { seed: 'c', backgroundColor: 'b6e3f4' } },
]

test('a watcher has no seat and sees no hole card before a showdown, hand after hand', (t) => {
  const rng = mulberry32(7)
  let s = dealt(7)
  let now = 0
  for (let i = 0; i < 400 && s.phase === 'playing'; i++) {
    const v = viewFor(s, 'user-9', rail)
    t.is(v.you, null)
    t.false(v.isHost)
    if (v.hand) {
      t.deepEqual(v.hand.deck, [])
      const shown = Boolean(v.hand.result?.showdown)
      for (const p of v.hand.players) {
        if (!shown || p.status === 'folded') t.deepEqual(p.hole, [], `hole cards of ${p.id}`)
      }
    }
    now = Math.max(now, s.dueAt ?? now)
    s = tick(s, now, rng)
  }
})

test('everybody is sent the watchers, and never an account id with them', (t) => {
  const s = dealt()
  // The server's own record of a watcher, account and all.
  const record = { ...rail[0], userId: 'user-9' }
  const leaky: WatcherView[] = [record]
  for (const viewer of ['user-0', 'user-1', 'user-9']) {
    const v = viewFor(s, viewer, leaky)
    t.deepEqual(v.watchers, rail)
    t.false(JSON.stringify(v).includes('user-9'))
  }
  t.deepEqual(viewFor(s, 'user-0').watchers, [])
})

// --- the messages ----------------------------------------------------------------

const avatar = { seed: 'abc', backgroundColor: 'b6e3f4' }
const send = (m: unknown) => parseClientMessage(JSON.stringify(m))

test('a hello can ask to watch, and only with a plain true', (t) => {
  t.deepEqual(send({ t: 'hello', token: 'tok', name: 'C', avatar, ring: null, watch: true }), {
    t: 'hello',
    token: 'tok',
    name: 'C',
    avatar,
    ring: null,
    watch: true,
  })
  const loose = send({ t: 'hello', token: 'tok', name: 'C', avatar, ring: null, watch: 'yes' })
  t.false(loose !== null && 'watch' in loose)
})

test('the host’s spectator messages are read only in shape', (t) => {
  t.deepEqual(send({ t: 'spectators', allow: false }), { t: 'spectators', allow: false })
  t.is(send({ t: 'spectators', allow: 'no' }), null)
  t.is(send({ t: 'spectators' }), null)
  t.deepEqual(send({ t: 'unwatch', id: 'w1' }), { t: 'unwatch', id: 'w1' })
  t.is(send({ t: 'unwatch', id: 'x'.repeat(40) }), null)
  t.is(send({ t: 'unwatch' }), null)
})
