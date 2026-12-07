'use client'

// The browser's side of the room server: where it is, who you are to it, and
// the two plain requests (open a room, look a code up). The sockets live in
// `store/room.ts` and `store/queue.ts`.

import { getSupabase } from '@/lib/sync/client'
import type { AvatarSpec } from '@/lib/avatar'
import type { PlayPrefs } from './notices'
import type { RebuyCap, RoomKind, RoomSettings } from './room'
import type { SlowCard } from './slowCard'
import type { MoveHours, SlowEnding } from './slow'

const ROOMS_URL = process.env.NEXT_PUBLIC_ROOMS_URL?.replace(/\/$/, '')

/** Is there a room server in this build? Multiplayer hides itself when not. */
export function roomsConfigured(): boolean {
  return Boolean(ROOMS_URL)
}

export function socketUrl(path: string): string {
  return `${ROOMS_URL!.replace(/^http/, 'ws')}${path}`
}

export const guestRooms = process.env.NEXT_PUBLIC_GUEST_ROOMS === '1'

async function guestToken(): Promise<string | null> {
  const key = 'pip.roomsGuestSecret'
  const load = () => {
    const saved = localStorage.getItem(key)
    if (saved && /^guest:[a-f0-9]{64}$/.test(saved)) return saved
    const bytes = crypto.getRandomValues(new Uint8Array(32))
    const token = `guest:${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
    localStorage.setItem(key, token)
    return token
  }
  try {
    return navigator.locks ? await navigator.locks.request(key, load) : load()
  } catch {
    return null
  }
}

const DEV_TOKEN_KEY = 'pip.roomsDevToken'

/**
 * Local development only: a `dev:<name>:member` token stands in for a Supabase
 * session, so two browsers can sit at one table against `pnpm rooms:dev` with
 * no accounts. The room server accepts it only when its own DEV_AUTH is on,
 * which production never sets.
 */
function devToken(): string | null {
  if (process.env.NODE_ENV !== 'development') return null
  try {
    const stored = localStorage.getItem(DEV_TOKEN_KEY)
    // `pnpm lan`: every browser makes itself a member on first load, so anybody
    // can host. A token set by hand as `:free` is lifted to member too.
    if (process.env.NEXT_PUBLIC_ROOMS_DEV_AUTO === '1' && !stored?.endsWith(':member')) {
      const id = stored?.split(':')[1] ?? `p${Math.random().toString(36).slice(2, 8)}`
      const token = `dev:${id}:member`
      localStorage.setItem(DEV_TOKEN_KEY, token)
      return token
    }
    return stored
  } catch {
    return null
  }
}

/** Standalone guests and local test players can use the room UI without a Supabase session. */
export function localPlayerCanJoin(): boolean {
  return guestRooms || devToken() !== null
}

export function localPlayerCanHost(): boolean {
  return guestRooms || (devToken()?.endsWith(':member') ?? false)
}

/** Your session, as the room server reads it. Null when signed out. */
export async function sessionToken(): Promise<string | null> {
  if (guestRooms) return guestToken()
  const dev = devToken()
  if (dev) return dev
  const sb = await getSupabase()
  if (!sb) return null
  const { data } = await sb.auth.getSession()
  return data.session?.access_token ?? null
}

export interface Seat {
  name: string
  avatar: AvatarSpec
  ring: string | null
}

export type CreateResult = { code: string } | { error: string }

/** Open a private room (or a slow game) at a ladder stake, with you in the first seat and your rules set. */
export async function createRoom(
  venueId: string,
  seat: Seat,
  settings?: Partial<RoomSettings>,
  kind: Extract<RoomKind, 'private' | 'slow'> = 'private',
): Promise<CreateResult> {
  const token = await sessionToken()
  if (!token) return { error: 'auth' }
  try {
    const res = await fetch(`${ROOMS_URL}/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ venueId, kind, ...seat, settings }),
    })
    const body = (await res.json()) as { code?: string; error?: string }
    return body.code ? { code: body.code } : { error: body.error ?? 'busy' }
  } catch {
    return { error: 'offline' }
  }
}

/** What a code opens, before you sit down: shown on the join screen. */
export interface RoomPeek {
  code: string
  kind: RoomKind
  phase: 'lobby' | 'playing' | 'finished' | 'closed'
  venueId: string
  buyIn: number
  seated: number
  maxSeats: number
  host: string | null
  /** False for a game for fun: no buy-in, no prize. */
  forRoll?: boolean
  /** Buy-ins allowed after the first. Absent from an older server, which means none. */
  rebuys?: RebuyCap
  /** Slow games only. */
  moveHours?: MoveHours
  ending?: SlowEnding
  /** Whether people may watch: a private live room with the host's rule on. Absent from an older server. */
  spectators?: boolean
  /** How many are watching now. */
  watching?: number
  /** Whether somebody watching may ask to join once dealt. Absent from an older server. */
  lateJoin?: boolean
  /** Chairs nobody is using, knocked-out players' included. */
  freeChairs?: number
}

export async function peekRoom(code: string): Promise<RoomPeek | null> {
  try {
    const res = await fetch(`${ROOMS_URL}/rooms/${code}`)
    return res.ok ? ((await res.json()) as RoomPeek) : null
  } catch {
    return null
  }
}

/** The link a host shares. Opens the room on any device, the app included. */
export function inviteLink(code: string): string {
  return `${window.location.origin}/game/room?code=${code}`
}

// --- your own things: slow games and notifications ------------------------------

/** A signed-in request to the room server, or null when signed out or it fails. */
async function mine<T>(path: string, body?: unknown): Promise<T | null> {
  if (!ROOMS_URL) return null
  const token = await sessionToken()
  if (!token) return null
  try {
    const res = await fetch(`${ROOMS_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

/** Your slow games as mini tables. Null when they could not be fetched. */
export async function fetchSlowGames(): Promise<SlowCard[] | null> {
  const body = await mine<{ games: SlowCard[] }>('/slow')
  return body?.games ?? null
}

/** Swipe a finished slow game away. */
export async function dismissSlowGame(code: string): Promise<void> {
  await mine('/slow/dismiss', { code })
}

export interface NotifySettings {
  prefs: PlayPrefs
  /** Whether they have ever been saved. Until then the timezone is a guess. */
  set: boolean
  devices: { kind: 'web' | 'expo'; id: string }[]
}

export function fetchNotifySettings(): Promise<NotifySettings | null> {
  return mine<NotifySettings>('/notify/prefs')
}

export async function saveNotifyPrefs(prefs: PlayPrefs): Promise<boolean> {
  return (await mine('/notify/prefs', prefs)) !== null
}

/** Allow pushes on this device: a browser's subscription, or the app's Expo token. */
export async function registerDevice(
  device:
    | { kind: 'web'; endpoint: string; keys: { p256dh: string; auth: string } }
    | { kind: 'expo'; token: string },
): Promise<boolean> {
  return (await mine('/notify/devices', device)) !== null
}

/** The room server's web push key, or null when it has none. */
export async function vapidKey(): Promise<string | null> {
  if (!ROOMS_URL) return null
  try {
    const res = await fetch(`${ROOMS_URL}/notify/key`)
    const body = (await res.json()) as { key: string | null }
    return body.key
  } catch {
    return null
  }
}
