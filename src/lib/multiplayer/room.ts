// A multiplayer table, as a pure reducer.
//
// **The room server runs this; nothing else decides a hand.** The Durable
// Object in `rooms/` holds one `RoomState`, passes every message and every
// alarm through the functions here, and sends each player `viewFor` the
// result. Keeping the whole table in one serialisable value with no clock and
// no I/O is what lets it be tested here in AVA and stored between messages
// (a hibernating object loses its memory, never its storage).
//
// A slow room (`kind: 'slow'`) is a private room for friends who cannot sit
// down together: turns measured in hours that skip each player's quiet hours,
// moves set ahead of your turn, and an ending the host picks. See `slow.ts`.
//
// It is a sit-and-go, the same shape as the ladder: everyone buys in for the
// same stack, the blinds rise on the venue's schedule, and the last player
// with chips takes the prize. The prize is the buy-in times the seats dealt
// in, bots included, exactly as a ladder table's is.
//
// A private live room can allow buy-ins (`settings.rebuys`): a person who busts
// has the host's window (`settings.rebuyWait`: 15 s, 30 s, or until they answer)
// to buy back in for the starting stack, up to the host's cap.
// Until they decide they are not placed, and the game does not end while
// anybody is still deciding. Every buy-in adds one buy-in to the prize.
//
// A private live room's host can also let people join once it is dealt
// (`settings.lateJoin`): somebody watching from the rail asks, and the host
// accepts or declines when they choose to look. Accepted, they sit down with a
// fresh buy-in (the starting stack, one more buy-in in the prize) and are dealt
// in from the next hand.
//
// Time comes in as `now` and leaves as `dueAt`: every transition says when the
// next thing happens (a turn running out, a bot thinking, the next deal) and
// the server sets one alarm for it. See `tick`.

import { draftCast, profileFor } from '@/config/cast'
import { HANDS_PER_LEVEL, blindsAt } from '@/config/blinds'
import { VENUES, type Venue } from '@/config/venues'
import type { AvatarSpec } from '@/lib/avatar'
import type { Rng } from '@/lib/poker/cards'
import {
  applyAction,
  isHandComplete,
  legalActions,
  startHand,
  type Action,
  type HandState,
  type Street,
} from '@/lib/poker/engine'
import { type AiProfile, decideAction } from '@/lib/poker/ai/policy'
import { createTableMemory, observeAction, type TableMemory } from '@/lib/poker/ai/memory'
import { BOT_ALONE_MS, botThinkMs, fillPlayers } from './players'
import {
  DEFAULT_ENDING,
  DEFAULT_MOVE_HOURS,
  DEFAULT_SLOW_SEATS,
  ENDING_HANDS,
  MOVE_HOURS,
  SLOW_SEATS,
  endingReached,
  placesByChips,
  slowDeadline,
  type MoveHours,
  type PreAction,
  type Quiet,
  type SlowEnding,
} from './slow'

/**
 * The seats a private room's host may set. Up to fifteen: past eight the felt
 * packs the chairs all the way round the rail (lib/tableSeats `FELT_WIDE_RING`,
 * `FELT_COMPACT_RING`). Every room deals Hold'em, and fifteen hands of two plus
 * a board and its burns is 38 cards, well inside the deck. Quick match uses the
 * venue's own count; the single-player tables stay at eight.
 */
export const ROOM_SEATS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const
export const MAX_ROOM_SEATS = 15
/** A new private room's seats until the host says otherwise: short-handed, as before. */
export const DEFAULT_ROOM_SEATS = 6

/** How long a connected player has to act. */
export const TURN_MS = 30_000
/**
 * How long a player who is not there gets: disconnected, or timed out twice
 * running. Long enough for a phone to come back from the lock screen, short
 * enough that the table is not held hostage by an empty chair.
 */
export const AWAY_TURN_MS = 8_000
/** The pause after a hand, before the next deal. Longer when cards were shown. */
export const NEXT_HAND_MS = 2_800
/**
 * Seconds the cards stay up after a showdown, unless the host of a private
 * live room chose otherwise. Any whole number in the range is allowed; the
 * presets are `SHOWDOWN_CHOICES` (config/roomRules).
 */
export const SHOWDOWN_SECONDS = 5
export const MIN_SHOWDOWN_SECONDS = 3
export const MAX_SHOWDOWN_SECONDS = 30
/**
 * An all-in's missing board cards land one at a time on the felt, each taking
 * up to this long (`BEATS` in lib/boardAnimation), and then need a moment to be read. A
 * short showdown never deals over them.
 */
const RUNOUT_CARD_MS = 650
const RUNOUT_READ_MS = 1_000
/** A quick-match table waits this long for everyone it matched to connect. */
export const QUICK_START_MS = 15_000
/** A room nobody has started, or a finished one, is cleared after this. */
export const IDLE_EXPIRE_MS = 2 * 60 * 60 * 1000
export const FINISHED_EXPIRE_MS = 30 * 60 * 1000
/** Timeouts in a row before a player is treated as away. */
const AWAY_AFTER_TIMEOUTS = 2
/** A move set ahead of time is made this long after the turn reaches it, so it can be seen. */
export const PRE_MS = 350
/** A slow game nobody has started is cleared after three days; a finished one shows for a week. */
export const SLOW_IDLE_EXPIRE_MS = 3 * 24 * 60 * 60 * 1000
export const SLOW_FINISHED_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000
/** Finished hands a slow game keeps, for the catch-up. */
export const SLOW_HISTORY = 10
/** How long somebody who has just busted has to buy back in, unless the host chose otherwise. */
export const REBUY_MS = 15_000
/**
 * How long the host may give a busted player to decide: seconds, or `open`,
 * held until they answer. Rooms stored before the rule count as 15.
 */
export const REBUY_WAITS = [15, 30, 'open'] as const
export type RebuyWait = (typeof REBUY_WAITS)[number]
/**
 * An open decision still closes after this long, as a no, so somebody who
 * walks away without leaving can't hold a heads-up table forever. The host can
 * also remove them, which closes it at once. Two hours, as long as an idle
 * room lasts (its own number, so the two can be tuned apart).
 */
export const REBUY_OPEN_MS = 2 * 60 * 60 * 1000
/** The next deal after a buy-in the table was waiting on. */
export const REBUY_DEAL_MS = 1_500

/**
 * Buy-ins each player may take after the first, as the host sets them. 0 is
 * off: a bust is the end, as in any sit-and-go.
 */
export const REBUY_CAPS = [0, 1, 2, 3, 'unlimited'] as const
export type RebuyCap = (typeof REBUY_CAPS)[number]

export type RoomKind = 'private' | 'quick' | 'slow'

/** How fast the blinds climb. `flat` never moves them. */
export type BlindSpeed = 'slow' | 'normal' | 'turbo' | 'flat'
/**
 * What standing up mid-game means. `keep-seat`: the seat and chips stay, their
 * hands are folded, and they can come back. `out`: they are eliminated after
 * the hand in progress and their chips leave the table.
 */
export type LeavingRule = 'keep-seat' | 'out'

/** What a private room's host can set before the deal. Quick match uses the defaults. */
export interface RoomSettings {
  seats: number
  /** Starting chips as a multiple of the buy-in. The prize is the buy-in times the seats either way. */
  depth: 1 | 2 | 3
  blinds: BlindSpeed
  turnSeconds: 15 | 30 | 60
  leaving: LeavingRule
  /**
   * Whether the chips come from the Roll. Off, it is a game for fun: nobody
   * pays the buy-in and nobody is paid a prize, and the stake only sets the
   * chips and the blinds.
   */
  forRoll: boolean
  /** Slow games: hours a player has for each move, outside their quiet hours. */
  moveHours?: MoveHours
  /** Slow games: how the game ends. */
  ending?: SlowEnding
  /**
   * Private rooms: whether people who are not seated may watch from the rail.
   * Absent on rooms stored before the rule existed, which count as on.
   */
  spectators?: boolean
  /**
   * Private live rooms: buy-ins a busted player may take after the first.
   * Absent (rooms stored before it, and every other kind of room) is off.
   */
  rebuys?: RebuyCap
  /** Private live rooms with buy-ins: how long a busted player has to decide. Absent is 15 s. */
  rebuyWait?: RebuyWait
  /** Private live rooms: seconds between a showdown and the next deal. Absent is `SHOWDOWN_SECONDS`. */
  showdownSeconds?: number
  /**
   * Private live rooms: whether somebody watching may ask to join once the game
   * is dealt. Absent (rooms stored before it, and every other kind) is off.
   */
  lateJoin?: boolean
}

export const DEFAULT_SETTINGS: Omit<RoomSettings, 'seats'> = {
  depth: 1,
  blinds: 'normal',
  turnSeconds: 30,
  leaving: 'keep-seat',
  forRoll: true,
}
export type RoomPhase = 'lobby' | 'playing' | 'finished' | 'closed'
/** `rebuy`: one player has chips and the table waits on somebody deciding to buy back in. */
export type DueKind = 'turn' | 'bot' | 'next-hand' | 'start' | 'expire' | 'pre' | 'rebuy'

export interface RoomPlayer {
  /** The seat's id, and the engine's player id. Never the account id. */
  id: string
  /** The account behind a person. Null for a bot. */
  userId: string | null
  name: string
  avatar: AvatarSpec
  /** An avatar ring id (config/cosmetics), drawn round a person's face. */
  ring: string | null
  bot: boolean
  /** Which cast character a bot is. Absent on a quick-match stranger. */
  characterId?: string
  ai?: AiProfile
  /** Chips between hands. During a hand the live stack is on `hand`. */
  stack: number
  connected: boolean
  /** Left the table on purpose: their turns are taken for them at once. */
  left: boolean
  /** Turns run out in a row. Reset whenever they act. */
  timeouts: number
  /** Where they finished, once they have. */
  place: number | null
  /** Out after the hand in progress: they left under the `out` rule, or the host removed them. */
  standing?: boolean
  /**
   * The chips they had when they were taken off the table for `standing`. Their
   * stack goes to 0 then; this keeps the record of it for the standings.
   */
  leftWith?: number
  /** Slow games: the hours their clock stops for. */
  quiet?: Quiet
  /** A move set ahead of their turn. Seen by nobody else. */
  pre?: PreAction
  /** Slow games: how far they have watched, for the catch-up. */
  seen?: { hand: number; actions: number }
  /** Buy-ins taken after the first. Absent is none. */
  rebuys?: number
  /**
   * Busted, and deciding whether to buy back in until then. Not placed yet:
   * they finish below everybody still in only once they decline or run out.
   */
  rebuyUntil?: number
}

export interface RoomState {
  code: string
  kind: RoomKind
  /** Who may start a private room and add bots to it. */
  hostUserId: string | null
  venueId: string
  buyIn: number
  startingStack: number
  smallBlind: number
  bigBlind: number
  handsPerLevel?: number
  maxSeats: number
  /** Quick match: the accounts the matchmaker put at this table. */
  reserved: string[]
  /** Accounts the host removed. They cannot come back to this room. */
  banned: string[]
  /**
   * Who has blocked whom, by account: blocker → blocked. The host's standing
   * blocks are loaded when the room opens, so somebody the host blocked cannot
   * join; anybody's block at the table stops camera and voice between the two.
   */
  blocks: Record<string, string[]>
  settings: RoomSettings
  phase: RoomPhase
  players: RoomPlayer[]
  hand: HandState | null
  /** Hands dealt so far. */
  handIndex: number
  blindLevel: number
  buttonId: string | null
  /** Set when the game starts: the buy-in times the seats dealt in, plus a buy-in for each buy-in taken since. */
  prize: number
  startedAt: number | null
  memory: TableMemory
  dueAt: number | null
  dueKind: DueKind | null
  /**
   * When the current person's turn began, so a turn clock decided again
   * mid-turn counts from there. Absent on a room stored before it existed.
   */
  turnFrom?: number
  /** Bumped on every change, so a client can tell a stale message. */
  version: number
  /** Next seat id to hand out. */
  nextSeat: number
  /** Slow games: the last few finished hands, deck removed, for the catch-up. */
  history?: { index: number; hand: HandState }[]
  /** People on the rail asking to join a dealt game, oldest first. Absent is none. */
  requests?: JoinRequest[]
  /** Accounts whose ask the host declined. They can still watch, but not ask again. */
  declined?: string[]
}

/** Somebody watching who has asked the host for a seat in a game already dealt. */
export interface JoinRequest {
  /** Names the request at the table. Never the account. */
  id: string
  userId: string
  name: string
  avatar: AvatarSpec
  ring: string | null
  at: number
}

/** Who is asking to sit down. Name and face come from their own profile. */
export interface Joiner {
  userId: string
  name: string
  avatar: AvatarSpec
  ring: string | null
  /** Their quiet hours, which a slow game's clock skips. */
  quiet?: Quiet
}

export type RoomError =
  | 'full'
  | 'started'
  | 'not-invited'
  | 'not-host'
  | 'not-your-turn'
  | 'illegal'
  | 'too-few'
  | 'not-seated'
  | 'closed'
  | 'kicked'
  | 'bad-settings'
  /** The host has turned watching off. */
  | 'no-watchers'
  /** As many people are watching as may. */
  | 'watch-full'
  /** The host isn't taking people once the game is dealt. */
  | 'no-late-join'

export type Result = { ok: true; state: RoomState } | { ok: false; error: RoomError }

const ok = (state: RoomState): Result => ({ ok: true, state })
const fail = (error: RoomError): Result => ({ ok: false, error })

/** Rooms a host runs: they set the rules, start the game and can remove people. */
export function hosted(state: Pick<RoomState, 'kind'>): boolean {
  return state.kind === 'private' || state.kind === 'slow'
}

function finishedExpiry(state: RoomState, now: number): number {
  return now + (state.kind === 'slow' ? SLOW_FINISHED_EXPIRE_MS : FINISHED_EXPIRE_MS)
}

/** The ladder rungs a room can be played at. Hold'em only: the stake is the venue. */
export function roomVenue(venueId: string): Venue | undefined {
  return VENUES.find((v) => v.id === venueId)
}

export function createRoom(opts: {
  code: string
  kind: RoomKind
  venue: Venue
  host?: Joiner
  reserved?: string[]
  /** Accounts the host has blocked before, from their account. */
  hostBlocks?: string[]
  now: number
}): RoomState {
  const { venue, now } = opts
  const slow = opts.kind === 'slow'
  const seats = opts.kind === 'quick' ? venue.seats : slow ? DEFAULT_SLOW_SEATS : DEFAULT_ROOM_SEATS
  let state: RoomState = {
    code: opts.code,
    kind: opts.kind,
    hostUserId: opts.host?.userId ?? null,
    venueId: venue.id,
    buyIn: venue.buyIn,
    startingStack: venue.startingStack ?? venue.buyIn,
    smallBlind: venue.smallBlind,
    bigBlind: venue.bigBlind,
    handsPerLevel: venue.handsPerLevel,
    maxSeats: seats,
    reserved: opts.reserved ?? [],
    banned: [],
    blocks: opts.host && opts.hostBlocks?.length ? { [opts.host.userId]: opts.hostBlocks } : {},
    settings: {
      ...DEFAULT_SETTINGS,
      seats,
      ...(slow ? { moveHours: DEFAULT_MOVE_HOURS, ending: DEFAULT_ENDING } : {}),
    },
    phase: 'lobby',
    players: [],
    hand: null,
    handIndex: 0,
    blindLevel: 0,
    buttonId: null,
    prize: 0,
    startedAt: null,
    memory: createTableMemory(),
    dueAt: null,
    dueKind: null,
    version: 0,
    nextSeat: 0,
    ...(slow ? { history: [] } : {}),
  }
  if (opts.host) state = seat(state, opts.host)
  return schedule(
    state,
    opts.kind === 'quick'
      ? now + QUICK_START_MS
      : now + (slow ? SLOW_IDLE_EXPIRE_MS : IDLE_EXPIRE_MS),
    opts.kind === 'quick' ? 'start' : 'expire',
  )
}

function seat(state: RoomState, j: Joiner, stack = state.startingStack): RoomState {
  const player: RoomPlayer = {
    id: `p${state.nextSeat}`,
    userId: j.userId,
    name: j.name,
    avatar: j.avatar,
    ring: j.ring,
    bot: false,
    stack,
    connected: true,
    left: false,
    timeouts: 0,
    place: null,
    ...(j.quiet ? { quiet: j.quiet } : {}),
  }
  return { ...state, players: [...state.players, player], nextSeat: state.nextSeat + 1 }
}

function schedule(state: RoomState, dueAt: number | null, dueKind: DueKind | null): RoomState {
  return { ...state, dueAt, dueKind, version: state.version + 1 }
}

export function playerFor(state: RoomState, userId: string): RoomPlayer | undefined {
  return state.players.find((p) => p.userId === userId)
}

/**
 * Sit somebody down, or welcome them back.
 *
 * Somebody already seated is a reconnect, at any phase: their seat, stack and
 * cards are where they left them, which is the whole of what makes a phone
 * locking mid-hand survivable. Anybody new can only sit down before the deal.
 */
export function join(state: RoomState, j: Joiner, now: number): Result {
  if (state.phase === 'closed') return fail('closed')
  if (state.banned.includes(j.userId)) return fail('kicked')
  // Somebody the host has blocked is told the same as somebody removed: no more.
  if (state.hostUserId && state.blocks[state.hostUserId]?.includes(j.userId)) {
    return fail('kicked')
  }
  const existing = playerFor(state, j.userId)
  if (existing) {
    const players = state.players.map((p) =>
      p.userId === j.userId
        ? {
            ...p,
            connected: true,
            // Somebody who is out after this hand comes back to watch, not to play.
            left: p.standing ? p.left : false,
            timeouts: 0,
            // Name and face can change in the lobby; once dealt, the table
            // keeps the one everybody has been looking at.
            ...(state.phase === 'lobby' ? { name: j.name, avatar: j.avatar, ring: j.ring } : {}),
            // Quiet hours are kept up to date whenever they open the game.
            ...(j.quiet ? { quiet: j.quiet } : {}),
          }
        : p,
    )
    const next = { ...state, players }
    return ok(state.phase === 'playing' ? retime(next, now) : bump(next))
  }
  if (state.phase !== 'lobby') return fail('started')
  if (state.kind === 'quick' && !state.reserved.includes(j.userId)) return fail('not-invited')
  if (state.players.length >= state.maxSeats) return fail('full')
  const next = seat(state, j)
  // The last matched player arriving starts a quick table without waiting.
  if (
    next.kind === 'quick' &&
    next.reserved.every((id) => next.players.some((p) => p.userId === id))
  ) {
    return ok(schedule(next, now, 'start'))
  }
  return ok(bump(next))
}

function bump(state: RoomState): RoomState {
  return { ...state, version: state.version + 1 }
}

/** A socket closed. In the lobby the seat stays theirs until they leave on purpose. */
export function disconnect(state: RoomState, userId: string, now: number): RoomState {
  if (!playerFor(state, userId)) return state
  const players = state.players.map((p) => (p.userId === userId ? { ...p, connected: false } : p))
  const next = { ...state, players }
  return state.phase === 'playing' ? retime(next, now) : bump(next)
}

/**
 * Stand up on purpose.
 *
 * Before the deal it frees the seat. If it was the host's, the room passes to
 * whoever has been there longest, so a room is never left with nobody able to
 * start it. Once the game is on, the seat and chips stay (a sit-and-go has no
 * cashing out) and their turns are folded for them until they bust or come back.
 */
export function leave(state: RoomState, userId: string, now: number): RoomState {
  const player = playerFor(state, userId)
  if (!player) return state
  if (state.phase === 'lobby') {
    const players = state.players.filter((p) => p.userId !== userId)
    const humans = players.filter((p) => !p.bot)
    const hostUserId = state.hostUserId === userId ? (humans[0]?.userId ?? null) : state.hostUserId
    // An empty private room with nobody left to start it is over.
    if (hosted(state) && humans.length === 0) {
      return schedule({ ...state, players: [], hostUserId: null }, now, 'expire')
    }
    return bump({ ...state, players, hostUserId })
  }
  const out = state.settings.leaving === 'out'
  const players = state.players.map((p) =>
    p.userId === userId ? { ...p, left: true, connected: false, standing: p.standing || out } : p,
  )
  // Leaving while deciding on a buy-in is saying no to it.
  const next = settleRebuys({ ...state, players }, now)
  return state.phase === 'playing' ? retime(next, now) : bump(next)
}

/**
 * The host removes somebody. Before the deal the seat is freed; once it is
 * dealt they are folded through the hand in progress and then out, exactly as
 * if they had left under the `out` rule. Either way they cannot come back.
 */
export function kick(state: RoomState, userId: string, playerId: string, now: number): Result {
  if (!hosted(state) || state.hostUserId !== userId) return fail('not-host')
  const target = state.players.find((p) => p.id === playerId)
  if (!target || target.bot || !target.userId || target.userId === userId) return fail('illegal')
  const banned = [...state.banned, target.userId]
  if (state.phase === 'lobby') {
    return ok(bump({ ...state, banned, players: state.players.filter((p) => p.id !== playerId) }))
  }
  const players = state.players.map((p) =>
    p.id === playerId ? { ...p, left: true, connected: false, standing: true } : p,
  )
  const next = settleRebuys({ ...state, banned, players }, now)
  return ok(state.phase === 'playing' ? retime(next, now) : bump(next))
}

/**
 * Block another person at the table. From now on no camera or voice passes
 * between the two of you, whoever turns theirs on. It is private: they are
 * not told, and nothing else about the game changes.
 */
export function block(state: RoomState, userId: string, playerId: string): Result {
  const me = playerFor(state, userId)
  const target = state.players.find((p) => p.id === playerId)
  if (!me || !target || target.bot || !target.userId || target.userId === userId) {
    return fail('illegal')
  }
  const mine = state.blocks[userId] ?? []
  if (mine.includes(target.userId)) return ok(state)
  return ok(bump({ ...state, blocks: { ...state.blocks, [userId]: [...mine, target.userId] } }))
}

/** Whether either of two accounts has blocked the other. */
export function blockedBetween(state: RoomState, a: string, b: string): boolean {
  return Boolean(state.blocks[a]?.includes(b) || state.blocks[b]?.includes(a))
}

// --- spectators ---------------------------------------------------------------
//
// Somebody who is not seated can watch a private live room from the rail. They
// are not part of `RoomState`: the room server knows them by their sockets, so
// a socket that dies takes its watcher with it and nothing is stored. What a
// watcher is sent is `viewFor(state, theirId)` with no seat, so only what the
// whole table can see: never a hole card before a showdown turns it over.

/** People watching one room at most. */
export const MAX_WATCHERS = 20

/** Whether a room lets people watch. Only private live rooms, and only with the host's rule on. */
export function spectatorsAllowed(state: Pick<RoomState, 'kind' | 'settings'>): boolean {
  return state.kind === 'private' && state.settings.spectators !== false
}

/**
 * Whether `userId`, who is not seated, may start watching while `watching`
 * others already are. Null if they may; otherwise why not.
 */
export function canWatch(state: RoomState, userId: string, watching: number): RoomError | null {
  if (state.phase === 'closed' || state.phase === 'finished') return 'closed'
  // Quick match is strangers the queue put together; a slow game has its own catch-up.
  if (state.kind !== 'private') return 'not-invited'
  if (state.banned.includes(userId)) return 'kicked'
  if (state.hostUserId && state.blocks[state.hostUserId]?.includes(userId)) return 'kicked'
  if (state.settings.spectators === false) return 'no-watchers'
  if (watching >= MAX_WATCHERS) return 'watch-full'
  return null
}

/** The host lets people watch, or stops them. Any time, unlike the other rules. */
export function setSpectators(state: RoomState, userId: string, allow: boolean): Result {
  if (state.kind !== 'private' || state.hostUserId !== userId) return fail('not-host')
  if (state.phase === 'closed') return fail('closed')
  if ((state.settings.spectators !== false) === allow) return ok(state)
  // Turning watching off sends the rail away, and anybody asking with it.
  const requests = allow ? state.requests : undefined
  return ok(bump({ ...state, settings: { ...state.settings, spectators: allow }, requests }))
}

/**
 * The host removes somebody watching. Like a kick, it is for good: they can no
 * longer watch this room or sit down at it.
 */
export function banWatcher(state: RoomState, userId: string, targetUserId: string): Result {
  if (state.kind !== 'private' || state.hostUserId !== userId) return fail('not-host')
  // A seated person is removed with `kick`, which also deals with their seat.
  if (targetUserId === userId || playerFor(state, targetUserId)) return fail('illegal')
  if (state.banned.includes(targetUserId)) return ok(state)
  return ok(
    bump({
      ...withoutRequest(state, targetUserId),
      banned: [...state.banned, targetUserId],
    }),
  )
}

// --- late joins ----------------------------------------------------------------
//
// With the host's rule on, somebody watching a dealt private live room can ask
// for a seat. The ask sits in `requests` until the host looks: nothing pops up
// at the table, so a host in the middle of a hand is never interrupted. Accept
// seats them with a fresh buy-in, dealt in from the next hand; decline is for
// this game (they can still watch). An ask goes when its socket does.

/** Asks waiting at one room at most. */
export const MAX_REQUESTS = 10

/** Whether this room takes people once dealt: a private live room with the host's rule on. */
export function lateJoinOn(state: Pick<RoomState, 'kind' | 'settings'>): boolean {
  return state.kind === 'private' && state.settings.lateJoin === true
}

/**
 * Chairs nobody is using. Somebody knocked out has left theirs (the felt only
 * draws who is dealt in), so a full table that has lost a player has room.
 * Anybody deciding on a buy-in still holds theirs.
 */
export function freeChairs(state: Pick<RoomState, 'players' | 'maxSeats'>): number {
  return state.maxSeats - state.players.filter((p) => p.place === null).length
}

function withoutRequest(state: RoomState, userId: string): RoomState {
  if (!state.requests?.some((r) => r.userId === userId)) return state
  const requests = state.requests.filter((r) => r.userId !== userId)
  return { ...state, requests: requests.length > 0 ? requests : undefined }
}

/** The host lets people ask to join once dealt, or stops it. Any time, like watching. */
export function setLateJoin(state: RoomState, userId: string, allow: boolean): Result {
  if (state.kind !== 'private' || state.hostUserId !== userId) return fail('not-host')
  if (state.phase === 'closed') return fail('closed')
  if (lateJoinOn(state) === allow) return ok(state)
  return ok(
    bump({
      ...state,
      settings: { ...state.settings, lateJoin: allow },
      // Turning it off answers everybody still asking.
      ...(allow ? {} : { requests: undefined }),
    }),
  )
}

/** Somebody watching asks for a seat. Asking twice is the one ask. */
export function askToJoin(state: RoomState, j: Joiner, now: number): Result {
  if (state.phase !== 'playing') return fail(state.phase === 'lobby' ? 'illegal' : 'closed')
  if (!lateJoinOn(state)) return fail('no-late-join')
  if (state.banned.includes(j.userId)) return fail('kicked')
  if (state.hostUserId && state.blocks[state.hostUserId]?.includes(j.userId)) return fail('kicked')
  if (playerFor(state, j.userId)) return fail('illegal')
  if (state.declined?.includes(j.userId)) return fail('illegal')
  const requests = state.requests ?? []
  if (requests.some((r) => r.userId === j.userId)) return ok(state)
  if (freeChairs(state) <= 0 || requests.length >= MAX_REQUESTS) return fail('full')
  const request: JoinRequest = {
    // Version is bumped on every change, so it never names two asks.
    id: `r${state.version}`,
    userId: j.userId,
    name: j.name,
    avatar: j.avatar,
    ring: j.ring,
    at: now,
  }
  return ok(bump({ ...state, requests: [...requests, request] }))
}

/** Take an ask back, or its socket went. */
export function cancelAsk(state: RoomState, userId: string): Result {
  const next = withoutRequest(state, userId)
  return ok(next === state ? state : bump(next))
}

/**
 * The host answers an ask. Yes seats them with a fresh buy-in, dealt in from
 * the next hand; everybody already knocked out finishes one place lower, since
 * they went out before the newcomer. No is for this game.
 */
export function answerAsk(
  state: RoomState,
  userId: string,
  requestId: string,
  accept: boolean,
  now: number,
): Result {
  if (state.kind !== 'private' || state.hostUserId !== userId) return fail('not-host')
  if (state.phase !== 'playing') return fail('illegal')
  const request = state.requests?.find((r) => r.id === requestId)
  if (!request) return fail('illegal')
  const rest = withoutRequest(state, request.userId)
  if (!accept) {
    return ok(bump({ ...rest, declined: [...(state.declined ?? []), request.userId] }))
  }
  if (freeChairs(state) <= 0) return fail('full')
  if (playerFor(state, request.userId) || state.banned.includes(request.userId)) {
    return ok(bump(rest))
  }
  const seated = seat(
    {
      ...rest,
      players: rest.players.map((p) => (p.place === null ? p : { ...p, place: p.place + 1 })),
    },
    request,
    buyInChips(state),
  )
  const next: RoomState = {
    ...seated,
    // A game for fun has no prize; otherwise the newcomer's buy-in goes into it.
    prize: state.settings.forRoll ? state.prize + state.buyIn : state.prize,
  }
  // A table waiting on somebody's buy-in with one player left has two again.
  return ok(next.dueKind === 'rebuy' ? waitOrDeal(next, now) : bump(next))
}

/** The host changes the table before the deal. Anything out of range is refused whole. */
export function configure(state: RoomState, userId: string, patch: Partial<RoomSettings>): Result {
  if (state.phase !== 'lobby') return fail('started')
  if (!hosted(state) || state.hostUserId !== userId) return fail('not-host')
  const settings = { ...state.settings, ...patch }
  if (state.kind === 'slow') {
    if (
      !SLOW_SEATS.includes(settings.seats as (typeof SLOW_SEATS)[number]) ||
      settings.seats < state.players.length ||
      !MOVE_HOURS.includes(settings.moveHours as MoveHours) ||
      !validEnding(settings.ending)
    ) {
      return fail('bad-settings')
    }
  } else if (patch.moveHours !== undefined || patch.ending !== undefined) {
    return fail('bad-settings')
  }
  // Buy-ins are for private live rooms: a slow game's decision would take
  // hours, and quick match has no host to choose them.
  if (settings.rebuys !== undefined) {
    if (!REBUY_CAPS.includes(settings.rebuys)) return fail('bad-settings')
    if (state.kind !== 'private' && settings.rebuys !== 0) return fail('bad-settings')
  }
  if (settings.rebuyWait !== undefined) {
    if (!REBUY_WAITS.includes(settings.rebuyWait)) return fail('bad-settings')
    if (state.kind !== 'private') return fail('bad-settings')
  }
  if (settings.showdownSeconds !== undefined) {
    if (!validShowdownSeconds(settings.showdownSeconds)) return fail('bad-settings')
    if (state.kind !== 'private') return fail('bad-settings')
  }
  if (settings.lateJoin !== undefined) {
    if (typeof settings.lateJoin !== 'boolean') return fail('bad-settings')
    if (state.kind !== 'private' && settings.lateJoin) return fail('bad-settings')
  }
  if (
    !Number.isInteger(settings.seats) ||
    settings.seats < Math.max(2, state.players.length) ||
    settings.seats > MAX_ROOM_SEATS ||
    ![1, 2, 3].includes(settings.depth) ||
    !['slow', 'normal', 'turbo', 'flat'].includes(settings.blinds) ||
    ![15, 30, 60].includes(settings.turnSeconds) ||
    !['keep-seat', 'out'].includes(settings.leaving) ||
    typeof settings.forRoll !== 'boolean'
  ) {
    return fail('bad-settings')
  }
  return ok(bump({ ...state, settings, maxSeats: settings.seats }))
}

/** Whole seconds within the range a host may pick. */
export function validShowdownSeconds(v: unknown): v is number {
  return (
    typeof v === 'number' &&
    Number.isInteger(v) &&
    v >= MIN_SHOWDOWN_SECONDS &&
    v <= MAX_SHOWDOWN_SECONDS
  )
}

function validEnding(e: SlowEnding | undefined): boolean {
  if (!e) return false
  if (e.kind === 'last-standing') return true
  if (e.kind === 'hands') return ENDING_HANDS.includes(e.hands)
  return e.kind === 'date' && Number.isSafeInteger(e.at) && e.at > 0
}

/** Hands per blind level for a speed, from the stake's own pace. */
export function handsPerLevelFor(speed: BlindSpeed, base: number | undefined): number {
  const normal = base ?? HANDS_PER_LEVEL
  if (speed === 'slow') return Math.round(normal * 1.75)
  if (speed === 'turbo') return Math.max(3, Math.round(normal / 2))
  if (speed === 'flat') return Number.MAX_SAFE_INTEGER
  return normal
}

/** The host fills empty chairs with the cast. */
export function addBots(state: RoomState, userId: string, count: number, rng: Rng): Result {
  if (state.phase !== 'lobby') return fail('started')
  // A slow game is for friends: no bots (Will, 2026-10-22).
  if (state.kind === 'slow') return fail('illegal')
  if (state.kind !== 'private' || state.hostUserId !== userId) return fail('not-host')
  return ok(bump(seatBots(state, count, rng)))
}

/** The host sends a bot home. */
export function removeBot(state: RoomState, userId: string, playerId: string): Result {
  if (state.phase !== 'lobby') return fail('started')
  if (state.kind !== 'private' || state.hostUserId !== userId) return fail('not-host')
  const players = state.players.filter((p) => !(p.bot && p.id === playerId))
  return ok(bump({ ...state, players }))
}

/**
 * Bots into the empty chairs. A private room's host picks from the cast, the
 * regulars everybody knows; a quick-match table is filled with ordinary
 * strangers (`players.ts`), each tagged AI at the table.
 */
function seatBots(
  state: RoomState,
  count: number,
  rng: Rng,
  who: 'cast' | 'strangers' = 'cast',
): RoomState {
  const room = Math.max(0, Math.min(count, state.maxSeats - state.players.length))
  if (room === 0) return state
  const venue = roomVenue(state.venueId)
  if (!venue) return state
  if (who === 'strangers') {
    let seat = state.nextSeat
    const strangers: RoomPlayer[] = fillPlayers(
      room,
      venue.ai,
      state.players.map((p) => p.name),
      rng,
    ).map((f) => ({
      id: `p${seat++}`,
      userId: null,
      name: f.name,
      avatar: f.avatar,
      ring: null,
      bot: true,
      ai: f.ai,
      stack: state.startingStack,
      connected: true,
      left: false,
      timeouts: 0,
      place: null,
    }))
    return { ...state, players: [...state.players, ...strangers], nextSeat: seat }
  }
  const sitting = new Set(state.players.map((p) => p.characterId).filter(Boolean))
  // Drafted from the venue's own regulars, as at the ladder table, with
  // anybody already sitting here left out so nobody is at the table twice.
  const cast = draftCast(venue, room + sitting.size, rng)
    .filter((ch) => !sitting.has(ch.id))
    .slice(0, room)
  let nextSeat = state.nextSeat
  const bots: RoomPlayer[] = cast.map((ch) => ({
    id: `p${nextSeat++}`,
    userId: null,
    name: ch.name,
    avatar: ch.avatar,
    ring: null,
    bot: true,
    characterId: ch.id,
    ai: profileFor(venue, ch),
    stack: state.startingStack,
    connected: true,
    left: false,
    timeouts: 0,
    place: null,
  }))
  return { ...state, players: [...state.players, ...bots], nextSeat }
}

/** The host deals the first hand. Two players at least, bots counted. */
export function start(state: RoomState, userId: string, now: number, rng: Rng): Result {
  if (state.phase !== 'lobby') return fail('started')
  if (!hosted(state) || state.hostUserId !== userId) return fail('not-host')
  if (state.players.length < 2) return fail('too-few')
  // An end date that has already gone would finish the game on its first hand.
  const ending = state.settings.ending
  if (state.kind === 'slow' && ending?.kind === 'date' && ending.at <= now) {
    return fail('bad-settings')
  }
  return ok(begin(state, now, rng))
}

function begin(state: RoomState, now: number, rng: Rng): RoomState {
  // Seat order is shuffled once, at the start, so where you sat down in the
  // lobby says nothing about where the button starts.
  const players = [...state.players]
  for (let i = players.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[players[i], players[j]] = [players[j], players[i]]
  }
  const button = players[Math.floor(rng() * players.length)]
  // The host's settings take effect here and are fixed from now on.
  const stack = state.startingStack * state.settings.depth
  return deal(
    {
      ...state,
      players: players.map((p) => ({ ...p, stack })),
      handsPerLevel: handsPerLevelFor(state.settings.blinds, state.handsPerLevel),
      phase: 'playing',
      // A game for fun pays nobody, so it has no prize to show.
      prize: state.settings.forRoll ? state.buyIn * players.length : 0,
      startedAt: now,
      handIndex: 0,
    },
    now,
    rng,
    button.id,
  )
}

/** The quick-match start: whoever turned up, and the cast in every other chair. */
function beginQuick(state: RoomState, now: number, rng: Rng): RoomState {
  const humans = state.players.filter((p) => !p.bot)
  if (humans.length === 0) return schedule({ ...state, phase: 'closed' }, null, null)
  const filled = seatBots(state, state.maxSeats - state.players.length, rng, 'strangers')
  return begin(filled, now, rng)
}

/**
 * Where the button goes for the next hand: wherever puts the big blind on the
 * first seat after the last big blind that still has chips.
 *
 * Moving the button one live seat instead skips somebody's big blind whenever
 * a blind busts: lose the small blind at four-handed and the player who was
 * due the big blind posts the small one, and nobody owes it them. Three down
 * to two after the button busts, the same rule had the last big blind post it
 * again. The big blind moving one seat is the rule a dealer keeps, so a busted
 * seat can give somebody the button twice but never a blind out of turn.
 * With nobody out, it is the same as the button moving one seat.
 */
export function nextButton(
  seats: readonly { id: string; stack: number }[],
  last: Pick<HandState, 'players' | 'buttonIndex'> | null,
  buttonId: string | null,
): string {
  const live = seats.filter((p) => p.stack > 0)
  const after = (id: string | null): string => {
    const from = seats.findIndex((p) => p.id === id)
    for (let i = 1; i <= seats.length; i++) {
      const p = seats[(from + i) % seats.length]
      if (p.stack > 0) return p.id
    }
    return live[0]?.id ?? seats[0].id
  }
  if (!last || last.players.length < 2 || live.length < 2) return after(buttonId)
  const dealt = last.players.length
  const bigBlind = last.players[(last.buttonIndex + (dealt === 2 ? 1 : 2)) % dealt].id
  const at = live.findIndex((p) => p.id === after(bigBlind))
  // Heads-up the button posts the small blind, so it sits one before the big
  // blind; otherwise two before.
  const back = live.length === 2 ? 1 : 2
  return live[(at - back + live.length) % live.length].id
}

/**
 * Players who are out after the hand (`standing`) are taken off the table
 * before the next deal: chips gone, and placed below everybody still playing
 * (anybody deciding on a buy-in included), the bigger stack higher.
 */
function release(state: RoomState): RoomState {
  const going = state.players
    .filter((p) => p.standing && p.place === null && p.stack > 0)
    .sort((a, b) => b.stack - a.stack)
  if (going.length === 0) return state
  const staying = state.players.filter(
    (p) => p.place === null && !p.standing && (p.stack > 0 || p.rebuyUntil !== undefined),
  ).length
  const placeOf = new Map(going.map((p, i) => [p.id, staying + 1 + i]))
  const players = state.players.map((p) =>
    placeOf.has(p.id) ? { ...p, stack: 0, leftWith: p.stack, place: placeOf.get(p.id)! } : p,
  )
  return { ...state, players }
}

/** Players still holding chips. */
function aliveCount(state: RoomState): number {
  return state.players.filter((p) => p.place === null && p.stack > 0).length
}

/**
 * One player (or nobody) left with chips: the game is over, unless somebody
 * who busted may still buy back in. Then the table waits on the first of them.
 */
function endOrWait(state: RoomState, now: number): RoomState {
  const deciding = state.players.filter((p) => p.rebuyUntil !== undefined)
  if (deciding.length > 0) {
    return schedule(state, Math.min(...deciding.map((p) => p.rebuyUntil!)), 'rebuy')
  }
  const players = state.players.map((p) => (p.place === null ? { ...p, place: 1 } : p))
  return schedule(
    { ...state, players, phase: 'finished', requests: undefined },
    finishedExpiry(state, now),
    'expire',
  )
}

// --- buy-ins -----------------------------------------------------------------
//
// A person who busts in a room with buy-ins on is not placed at once. They get
// `rebuyUntil` and a popup: buy back in for the starting stack and be dealt in
// from the next hand, or not. The table keeps dealing while two or more have
// chips; with one left it waits (`rebuy`) instead of ending. A decision that
// runs out, or a player who leaves or is removed meanwhile, is a no.

/** Whether this room lets a busted player buy back in. */
export function rebuysOn(state: Pick<RoomState, 'kind' | 'settings'>): boolean {
  return state.kind === 'private' && (state.settings.rebuys ?? 0) !== 0
}

/** Whether this player may buy back in once they bust: a person, still at the table, under the cap. */
export function mayRebuy(
  state: Pick<RoomState, 'kind' | 'settings'>,
  p: Pick<RoomPlayer, 'bot' | 'left' | 'standing' | 'rebuys'>,
): boolean {
  if (!rebuysOn(state) || p.bot || p.left || p.standing) return false
  const cap = state.settings.rebuys ?? 0
  return cap === 'unlimited' || (p.rebuys ?? 0) < cap
}

/** How long a player who has just busted has to decide, by the host's rule. */
export function rebuyWindowMs(settings: Pick<RoomSettings, 'rebuyWait'>): number {
  const wait = settings.rebuyWait ?? 15
  return wait === 'open' ? REBUY_OPEN_MS : wait * 1000
}

/** The chips one buy-in gets: the starting stack at the host's depth. */
export function buyInChips(state: Pick<RoomState, 'startingStack' | 'settings'>): number {
  return state.startingStack * state.settings.depth
}

/**
 * Everybody whose decision is over without a buy-in (time ran out, they left
 * or were removed, or they are `decline`) is placed below everybody still in,
 * whoever busted first lowest.
 */
function closeRebuys(state: RoomState, now: number, decline?: string): RoomState {
  const closing = state.players
    .filter(
      (p) =>
        p.rebuyUntil !== undefined &&
        (p.rebuyUntil <= now || p.left || p.standing || p.id === decline),
    )
    .sort((a, b) => a.rebuyUntil! - b.rebuyUntil!)
  if (closing.length === 0) return state
  const unplaced = state.players.filter((p) => p.place === null).length
  const placeOf = new Map(closing.map((p, i) => [p.id, unplaced - i]))
  const players = state.players.map((p) =>
    placeOf.has(p.id) ? { ...p, place: placeOf.get(p.id)!, rebuyUntil: undefined } : p,
  )
  return { ...state, players }
}

/** Between hands, with the table waiting on a decision: deal on, keep waiting, or end. */
function waitOrDeal(state: RoomState, now: number): RoomState {
  if (aliveCount(state) >= 2) return schedule(state, now + REBUY_DEAL_MS, 'next-hand')
  return endOrWait(state, now)
}

/** Decisions that are over closed, and the table moved on if it was waiting on them. */
function settleRebuys(state: RoomState, now: number, decline?: string): RoomState {
  const closed = closeRebuys(state, now, decline)
  if (closed.phase !== 'playing' || closed.dueKind !== 'rebuy') return closed
  return waitOrDeal(closed, now)
}

/** Buy back in: the starting stack again, dealt in from the next hand. */
export function rebuy(state: RoomState, userId: string, now: number): Result {
  if (state.phase !== 'playing') return fail('illegal')
  const player = playerFor(state, userId)
  if (!player) return fail('not-seated')
  if (player.rebuyUntil === undefined || now > player.rebuyUntil || !mayRebuy(state, player)) {
    return fail('illegal')
  }
  const stack = buyInChips(state)
  const players = state.players.map((p) =>
    p.id === player.id
      ? { ...p, stack, rebuys: (p.rebuys ?? 0) + 1, rebuyUntil: undefined, timeouts: 0 }
      : p,
  )
  const next: RoomState = {
    ...state,
    players,
    // A game for fun has no prize; otherwise every buy-in goes into it.
    prize: state.settings.forRoll ? state.prize + state.buyIn : state.prize,
  }
  return ok(next.dueKind === 'rebuy' ? waitOrDeal(next, now) : bump(next))
}

/** No buy-in: placed now, below everybody still in. */
export function declineRebuy(state: RoomState, userId: string, now: number): Result {
  if (state.phase !== 'playing') return fail('illegal')
  const player = playerFor(state, userId)
  if (!player) return fail('not-seated')
  if (player.rebuyUntil === undefined) return fail('illegal')
  return ok(bump(settleRebuys(state, now, player.id)))
}

function deal(before: RoomState, now: number, rng: Rng, buttonId?: string): RoomState {
  const state = release(closeRebuys(before, now))
  if (aliveCount(state) <= 1) return endOrWait(state, now)
  if (slowEnded(state, now)) return finishOnChips(state, now)
  const live = state.players.filter((p) => p.stack > 0)
  const button = buttonId ?? nextButton(state.players, state.hand, state.buttonId)
  const blinds = blindsAt(
    { smallBlind: state.smallBlind, bigBlind: state.bigBlind, handsPerLevel: state.handsPerLevel },
    state.handIndex,
  )
  const hand = startHand({
    seats: live.map((p) => ({ id: p.id, name: p.name, stack: p.stack })),
    buttonIndex: Math.max(
      0,
      live.findIndex((p) => p.id === button),
    ),
    smallBlind: blinds.smallBlind,
    bigBlind: blinds.bigBlind,
    rng,
  })
  const next: RoomState = {
    ...state,
    hand,
    buttonId: button,
    handIndex: state.handIndex + 1,
    blindLevel: blinds.level,
  }
  // Blinds can put everybody all-in and run the hand out on the deal.
  return isHandComplete(hand) ? settle(next, now) : reschedule(next, now)
}

/**
 * The clock after somebody arrives, drops, leaves or is removed. Nothing about
 * the hand has moved, so a turn already running counts from when it began: a
 * drop can shorten it to the away clock, and coming back restores the turn's
 * own deadline, never a fresh one. Rescheduling from scratch here let a
 * reconnect every 29 seconds hold a 30-second turn open forever, and gave
 * whoever was to act a new clock each time anybody else came or went.
 */
function retime(state: RoomState, now: number): RoomState {
  const fresh = reschedule(state, now)
  if (state.dueAt === null || fresh.dueAt === null || fresh.dueKind !== state.dueKind) return fresh
  if (fresh.dueKind !== 'turn' || state.turnFrom === undefined) {
    return { ...fresh, dueAt: Math.min(state.dueAt, fresh.dueAt) }
  }
  if (state.kind === 'slow') {
    // Worked out again from when the turn began, so new quiet hours apply
    // to the turn already running, and a reconnect never resets it.
    const player = toActPlayer(fresh)
    const whole = player ? slowTurnEnd(fresh, player, state.turnFrom) : fresh.dueAt
    return { ...fresh, dueAt: Math.min(whole, fresh.dueAt), turnFrom: state.turnFrom }
  }
  const whole = state.turnFrom + state.settings.turnSeconds * 1000
  return { ...fresh, dueAt: Math.min(whole, fresh.dueAt), turnFrom: state.turnFrom }
}

function toActPlayer(state: RoomState): RoomPlayer | undefined {
  const hand = state.hand
  const toAct = hand?.players[hand.toActIndex]
  return toAct && state.players.find((p) => p.id === toAct.id)
}

/**
 * A slow game's turn: the move clock outside the player's quiet hours. Being
 * offline is the normal state here, so it changes nothing; somebody who has
 * timed out twice running, or left, is sat out and moved for at once.
 */
function slowTurnEnd(state: RoomState, player: RoomPlayer, from: number): number {
  if (player.left || player.timeouts >= AWAY_AFTER_TIMEOUTS) return from + 400
  const hours = state.settings.moveHours ?? DEFAULT_MOVE_HOURS
  return slowDeadline(from, hours * 60 * 60 * 1000, player.quiet)
}

/** The move a player set ahead of time, if it still stands for the hand as it is now. */
export function preMove(hand: HandState, handIndex: number, pre: PreAction): Action | null {
  if (pre.hand !== handIndex || pre.street !== hand.street) return null
  const legal = legalActions(hand)
  if (!legal || legal.canDraw) return null
  switch (pre.kind) {
    case 'check-fold':
      return legal.canCheck ? { type: 'check' } : { type: 'fold' }
    case 'check':
      return legal.canCheck ? { type: 'check' } : null
    case 'call':
      return legal.canCall && legal.callAmount === pre.amount ? { type: 'call' } : null
  }
}

/** Moves set for a hand or street that has gone are dropped. */
function dropStalePre(state: RoomState): RoomState {
  const hand = state.hand
  if (!state.players.some((p) => p.pre)) return state
  const players = state.players.map((p) =>
    p.pre && (!hand || p.pre.hand !== state.handIndex || p.pre.street !== hand.street)
      ? { ...p, pre: undefined }
      : p,
  )
  return { ...state, players }
}

/**
 * Set (or clear, with null) a move to make when the turn comes round: check or
 * fold, check, or call this bet. Only while you are in the hand and it is not
 * already your turn; it lapses at the end of the street, and a call lapses if
 * the bet changes.
 */
export function setPre(
  state: RoomState,
  userId: string,
  pre: { kind: PreAction['kind']; amount?: number } | null,
): Result {
  if (state.phase !== 'playing' || !state.hand) return fail('illegal')
  const player = playerFor(state, userId)
  if (!player) return fail('not-seated')
  const hand = state.hand
  const inHand = hand.players.find((p) => p.id === player.id)
  if (inHand?.status !== 'active') return fail('illegal')
  if (pre && hand.players[hand.toActIndex]?.id === player.id) return fail('illegal')
  if (pre?.kind === 'call' && (!Number.isSafeInteger(pre.amount) || pre.amount! <= 0)) {
    return fail('illegal')
  }
  const next: PreAction | undefined = pre
    ? {
        kind: pre.kind,
        hand: state.handIndex,
        street: hand.street,
        ...(pre.kind === 'call' ? { amount: pre.amount } : {}),
      }
    : undefined
  const players = state.players.map((p) => (p.id === player.id ? { ...p, pre: next } : p))
  return ok(bump({ ...state, players }))
}

/**
 * A player's quiet hours changed (in Settings, on any device). A turn already
 * running is worked out again from when it began, with the new hours.
 */
export function setQuiet(
  state: RoomState,
  userId: string,
  quiet: Quiet | null,
  now: number,
): Result {
  const player = playerFor(state, userId)
  if (!player) return fail('not-seated')
  const players = state.players.map((p) =>
    p.id === player.id ? { ...p, quiet: quiet ?? undefined } : p,
  )
  const next = { ...state, players }
  return ok(state.phase === 'playing' ? retime(next, now) : bump(next))
}

/** A slow game's player has watched up to now: the catch-up starts from here next time. */
export function markSeen(state: RoomState, userId: string): Result {
  const player = playerFor(state, userId)
  if (!player) return fail('not-seated')
  const players = state.players.map((p) =>
    p.id === player.id ? { ...p, seen: seenNow(state) } : p,
  )
  return ok(bump({ ...state, players }))
}

function seenNow(state: RoomState): { hand: number; actions: number } {
  return { hand: state.handIndex, actions: state.hand?.actions.length ?? 0 }
}

/** Whether a slow game's ending has come, between hands. */
function slowEnded(state: RoomState, now: number): boolean {
  if (state.kind !== 'slow' || state.phase !== 'playing' || !state.settings.ending) return false
  return endingReached(state.settings.ending, state.handIndex, now)
}

/** The game ends on the chips: the bigger stack higher, level stacks sharing a place. */
function finishOnChips(state: RoomState, now: number): RoomState {
  const places = placesByChips(state.players)
  const players = state.players.map((p) =>
    places.has(p.id) ? { ...p, place: places.get(p.id)!, pre: undefined } : p,
  )
  return schedule({ ...state, players, phase: 'finished' }, finishedExpiry(state, now), 'expire')
}

/** Whose turn it is, and when it runs out. The one place the clock is decided. */
function reschedule(state: RoomState, now: number): RoomState {
  const hand = state.hand
  if (state.phase !== 'playing' || !hand) return bump(state)
  if (isHandComplete(hand)) return bump(state)
  const toAct = hand.players[hand.toActIndex]
  const player = toAct && state.players.find((p) => p.id === toAct.id)
  if (!player) return bump(state)
  if (!player.bot && player.pre) {
    if (preMove(hand, state.handIndex, player.pre)) return schedule(state, now + PRE_MS, 'pre')
    // It no longer stands (the bet changed): their turn as usual.
    const players = state.players.map((p) => (p.id === player.id ? { ...p, pre: undefined } : p))
    return reschedule({ ...state, players }, now)
  }
  if (state.kind === 'slow' && !player.bot) {
    return { ...schedule(state, slowTurnEnd(state, player, now), 'turn'), turnFrom: now }
  }
  if (player.bot) {
    // Nobody is waiting on it: every person has folded or is all-in.
    const peopleIn = hand.players.some((p) => {
      const seat = state.players.find((s) => s.id === p.id)
      return seat && !seat.bot && p.status === 'active'
    })
    if (!peopleIn) return schedule(state, now + BOT_ALONE_MS, 'bot')
    const facingBet = hand.currentBet > toAct.committedThisStreet
    const street = ['preflop', 'flop', 'turn', 'river'].indexOf(hand.street)
    const seed = state.handIndex * 131 + hand.actions.length * 17 + hand.toActIndex
    return schedule(state, now + botThinkMs(seed, facingBet, Math.max(0, street)), 'bot')
  }
  const turn = state.settings.turnSeconds * 1000
  const away = !player.connected || player.timeouts >= AWAY_AFTER_TIMEOUTS
  const due = player.left ? 400 : away ? Math.min(AWAY_TURN_MS, turn) : turn
  return { ...schedule(state, now + due, 'turn'), turnFrom: now }
}

/**
 * A person's move.
 *
 * The engine applies an action to whoever is to act and never asks who sent
 * it, so this is where that question is asked: the sender must own the seat
 * whose turn it is, and the move must be one `legalActions` allows. The
 * client's buttons are a convenience; this is the rule.
 */
export function act(state: RoomState, userId: string, action: Action, now: number): Result {
  if (state.phase !== 'playing' || !state.hand) return fail('illegal')
  const player = playerFor(state, userId)
  if (!player) return fail('not-seated')
  const toAct = state.hand.players[state.hand.toActIndex]
  if (!toAct || toAct.id !== player.id) return fail('not-your-turn')
  const applied = apply(state, action)
  if (!applied) return fail('illegal')
  const players = applied.players.map((p) =>
    p.id === player.id
      ? {
          ...p,
          timeouts: 0,
          left: false,
          pre: undefined,
          // Acting means they have seen the table as it was.
          ...(state.kind === 'slow' ? { seen: seenNow(applied) } : {}),
        }
      : p,
  )
  return ok(after({ ...applied, players }, now))
}

/** Apply a move to the hand, or null if the engine refuses it. */
function apply(state: RoomState, action: Action): RoomState | null {
  const hand = state.hand!
  if (!legalActions(hand)) return null
  let next: HandState
  try {
    next = applyAction(hand, action)
  } catch {
    return null
  }
  const memory = structuredClone(state.memory)
  observeAction(memory, hand, action)
  return { ...state, hand: next, memory }
}

function after(before: RoomState, now: number): RoomState {
  const state = dropStalePre(before)
  return state.hand && isHandComplete(state.hand) ? settle(state, now) : reschedule(state, now)
}

/** The move a player makes when their time runs out: check if it is free, fold if not. */
export function timeoutAction(hand: HandState): Action {
  const legal = legalActions(hand)
  if (legal?.canDraw) return { type: 'draw', discard: [] }
  return legal?.canCheck ? { type: 'check' } : { type: 'fold' }
}

/** Board cards out while each street is bet. A street not listed deals no board after it. */
const BOARD_ON: Partial<Record<Street, number>> = { preflop: 0, flop: 3, turn: 4 }

/**
 * The pause between a finished hand and the next deal. After a showdown it is
 * the host's choice, held longer only when an all-in's board is still landing.
 */
export function handPauseMs(
  hand: HandState,
  settings: Pick<RoomSettings, 'showdownSeconds'>,
): number {
  if (!hand.result?.showdown) return NEXT_HAND_MS
  const chosen = (settings.showdownSeconds ?? SHOWDOWN_SECONDS) * 1000
  // No action at all is everybody all-in on the blinds: the whole board ran out.
  const board = hand.community.length
  const runout = board - (BOARD_ON[hand.actions.at(-1)?.street ?? 'preflop'] ?? board)
  return Math.max(chosen, runout * RUNOUT_CARD_MS + RUNOUT_READ_MS)
}

/**
 * The end of a hand: stacks back onto the seats, and anybody who busted gets
 * their place.
 *
 * Two players out on the same hand are placed by the chips they started it
 * with, the bigger stack finishing higher, which is the standard tournament
 * rule. The last player standing wins the prize and the game is over.
 *
 * With buy-ins on, a person who busts and may still buy in is not placed yet
 * (`rebuyUntil`), and counts as still in for everybody placed below them. The
 * game waits on them rather than ending.
 */
function settle(state: RoomState, now: number): RoomState {
  const hand = state.hand!
  const after = new Map(hand.players.map((p) => [p.id, p.stack]))
  const busting = state.players
    .filter((p) => p.place === null && p.stack > 0 && after.get(p.id) === 0)
    .sort((a, b) => b.stack - a.stack)
  const choosing = new Set(busting.filter((p) => mayRebuy(state, p)).map((p) => p.id))
  const placed = busting.filter((p) => !choosing.has(p.id))
  const alive = state.players.filter(
    (p) => p.place === null && (after.get(p.id) ?? p.stack) > 0,
  ).length
  const deciding = state.players.filter((p) => p.rebuyUntil !== undefined).length + choosing.size
  const placeOf = new Map(placed.map((p, i) => [p.id, alive + deciding + 1 + i]))
  const players = state.players.map((p) => ({
    ...p,
    stack: after.get(p.id) ?? p.stack,
    place: placeOf.get(p.id) ?? p.place,
    pre: undefined,
    ...(choosing.has(p.id) ? { rebuyUntil: now + rebuyWindowMs(state.settings) } : {}),
  }))
  const history =
    state.kind === 'slow'
      ? [...(state.history ?? []), { index: state.handIndex, hand: { ...hand, deck: [] } }].slice(
          -SLOW_HISTORY,
        )
      : state.history
  const settled = { ...state, players, history }
  if (alive <= 1) return endOrWait(settled, now)
  if (slowEnded(settled, now)) return finishOnChips(settled, now)
  return schedule(settled, now + handPauseMs(hand, state.settings), 'next-hand')
}

/**
 * Whatever is due, done. The server calls this from its alarm.
 *
 * Returns the state unchanged when nothing is due yet, so an alarm that fires
 * early (or twice) is harmless.
 */
export function tick(state: RoomState, now: number, rng: Rng): RoomState {
  if (state.dueAt === null || now < state.dueAt) return state
  switch (state.dueKind) {
    case 'expire':
      return schedule({ ...state, phase: 'closed' }, null, null)
    case 'start':
      return state.phase === 'lobby' ? beginQuick(state, now, rng) : state
    case 'next-hand':
      return state.phase === 'playing' ? deal(state, now, rng) : state
    case 'rebuy':
      return state.phase === 'playing' ? waitOrDeal(closeRebuys(state, now), now) : state
    case 'bot': {
      const hand = state.hand
      if (!hand || isHandComplete(hand)) return reschedule(state, now)
      const toAct = hand.players[hand.toActIndex]
      const bot = state.players.find((p) => p.id === toAct?.id)
      if (!bot?.bot) return reschedule(state, now)
      // A bot that cannot decide checks or folds rather than taking the alarm
      // down with it: an alarm that throws is retried with a growing backoff,
      // and the whole table waits on it.
      let applied: RoomState | null = null
      try {
        const action = decideAction(hand, bot.ai ?? roomVenue(state.venueId)!.ai, rng, state.memory)
        applied = apply(state, action)
      } catch {
        applied = null
      }
      applied ??= apply(state, timeoutAction(hand))
      return applied ? after(applied, now) : reschedule(state, now)
    }
    case 'pre': {
      const hand = state.hand
      if (!hand || isHandComplete(hand)) return reschedule(state, now)
      const player = toActPlayer(state)
      const move = player?.pre && preMove(hand, state.handIndex, player.pre)
      if (!player || !move) return reschedule(state, now)
      const applied = apply(state, move)
      if (!applied) return reschedule(state, now)
      const players = applied.players.map((p) =>
        p.id === player.id ? { ...p, pre: undefined, timeouts: 0 } : p,
      )
      return after({ ...applied, players }, now)
    }
    case 'turn': {
      const hand = state.hand
      if (!hand || isHandComplete(hand)) return reschedule(state, now)
      const toAct = hand.players[hand.toActIndex]
      const applied = apply(state, timeoutAction(hand))
      if (!applied) return reschedule(state, now)
      const players = applied.players.map((p) =>
        p.id === toAct?.id && !p.left ? { ...p, timeouts: p.timeouts + 1 } : p,
      )
      return after({ ...applied, players }, now)
    }
    default:
      return state
  }
}
