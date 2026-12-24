// The summons' canvas effects. Every function is a pure function of the
// timeline time, with seeded randomness, so a deal can be skipped, resized or
// slowed down and always draws the same picture.
//
// Browser only: the shapes below are built with Path2D as the module loads, so
// it is only ever reached through the lazy import in ../useStagedBoard.

import { mulberry32 } from '@/lib/poker/cards'
import { type Fx, SUIT_PATHS, type SuitName } from './themes'

/** Where a card lands, in pixels from the middle of the screen. */
export interface Slot {
  x: number
  y: number
}

/** What the effects need to know about a card that lands hard: its look, its place, its moment. */
export interface ImpactFx {
  suit: SuitName
  fx: Fx
  slot: Slot
  hit: number
}

/** And about one whose figure comes out first. */
export interface SummonFx extends ImpactFx {
  flash: number
  cut: number
  back: number
}

export interface View {
  w: number
  h: number
  cx: number
  cy: number
  /** One unit of a 900-pixel-tall screen. */
  u: number
  dpr: number
  /** A board card's width and height on screen. */
  cw: number
  ch: number
  project: (x: number, y: number, z: number) => { x: number; y: number; scale: number }
}

type Ctx = CanvasRenderingContext2D
type Random = () => number

const TAU = Math.PI * 2
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const progress = (t: number, start: number, duration: number) => clamp01((t - start) / duration)
const easeOut = (p: number, power = 3) => 1 - (1 - p) ** power
const lerp = (a: number, b: number, p: number) => a + (b - a) * p
const tint = (hex: string, alpha: number) =>
  hex +
  Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')

const many = <T>(count: number, seed: number, make: (random: Random, i: number) => T): T[] => {
  const random = mulberry32(seed)
  return Array.from({ length: count }, (_, i) => make(random, i))
}

/* ---------- Small shapes, drawn at x, y with a size and an angle ---------- */

const suitShapes = Object.fromEntries(
  Object.entries(SUIT_PATHS).map(([suit, d]) => {
    const centred = new Path2D()
    centred.addPath(new Path2D(d), new DOMMatrix([0.01, 0, 0, 0.01, -0.5, -0.5]))
    return [suit, centred]
  }),
) as Record<SuitName, Path2D>
const star = new Path2D('M0 -.5L.09 -.09L.5 0L.09 .09L0 .5L-.09 .09L-.5 0L-.09 -.09Z')
const leaf = new Path2D('M0 -.5C.34 -.2 .3 .22 0 .5C-.3 .22 -.34 -.2 0 -.5Z')
const shard = new Path2D('M-.08 -.5L.2 -.1L.06 .5L-.2 .12Z')
const dot = new Path2D()
dot.arc(0, 0, 0.5, 0, TAU)

const stamp = (
  ctx: Ctx,
  shape: Path2D,
  x: number,
  y: number,
  size: number,
  angle = 0,
  line = 0,
) => {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(size, size)
  ctx.fill(shape)
  if (line) {
    ctx.lineWidth = line / size
    ctx.stroke(shape)
  }
  ctx.restore()
}

// A soft glow without shadowBlur: the same path stroked wide and faint first.
const glowStroke = (ctx: Ctx, path: Path2D, width: number, color: string, alpha: number) => {
  ctx.strokeStyle = color
  for (const [scale, strength] of [
    [6, 0.12],
    [3, 0.25],
    [1, 1],
  ]) {
    ctx.lineWidth = width * scale
    ctx.globalAlpha = alpha * strength
    ctx.stroke(path)
  }
}

const jagged = (
  random: Random,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  steps: number,
  spread: number,
) => {
  const path = new Path2D()
  path.moveTo(x0, y0)
  for (let i = 1; i <= steps; i++) {
    const p = i / steps
    const wobble = i === steps ? 0 : spread
    path.lineTo(
      lerp(x0, x1, p) + (random() - 0.5) * wobble,
      lerp(y0, y1, p) + (random() - 0.5) * wobble,
    )
  }
  return path
}

/* ---------- 1. Cut-in: circuit burst, pips, wisps, drifting element, lightning ---------- */

const circuits = many(84, 23, (random) => {
  const side = Math.floor(random() * 4)
  const along = (random() - 0.5) * 1.7
  const points: [x: number, y: number][] = []
  let out = 0.1 + random() * 0.15
  let across = along * 0.35
  points.push([out, across])
  for (let i = 0; i < 4; i++) {
    out += 0.08 + random() * 0.22
    points.push([out, across])
    const jog = (random() - 0.35) * 0.16 * Math.sign(along)
    out += Math.abs(jog)
    across += jog
    points.push([out, across])
  }
  points.push([out + 0.5, across])
  const turn = (side * TAU) / 4
  return {
    delay: random() * 0.12,
    accent: random() > 0.45,
    width: 1 + random() * 2.2,
    points: points.map(([x, y]): [number, number] => [
      x * Math.cos(turn) - y * Math.sin(turn),
      x * Math.sin(turn) + y * Math.cos(turn),
    ]),
  }
})

const drawCircuits = (ctx: Ctx, t: number, summon: SummonFx, view: View) => {
  const { flash, fx } = summon
  const p = progress(t, flash, 1)
  if (p <= 0 || p >= 1) return
  const scale = Math.max(view.w, view.h) * 0.62
  const fade = 1 - progress(t, flash + 0.35, 0.65)

  for (const line of circuits) {
    const head = easeOut(progress(t, flash + line.delay, 0.45), 2) * (line.points.length - 1)
    if (head <= 0) continue
    const path = new Path2D()
    line.points.forEach(([x, y], i) => {
      if (i === 0) path.moveTo(view.cx + x * scale, view.cy + y * scale)
      else if (i - 1 < head) {
        const [px, py] = line.points[i - 1]
        const part = clamp01(head - (i - 1))
        path.lineTo(view.cx + lerp(px, x, part) * scale, view.cy + lerp(py, y, part) * scale)
      }
    })
    glowStroke(ctx, path, line.width * view.u, line.accent ? fx.accent : fx.bright, fade * 0.85)
  }
}

const pipBits = many(46, 37, (random) => ({
  angle: random() * TAU,
  near: 0.12 + random() * 0.2,
  far: 0.35 + random() * 0.5,
  size: 14 + random() * 28,
  spin: (random() - 0.5) * 3,
  life: 0.6 + random() * 0.7,
  suit: random() > 0.35,
  accent: random() > 0.5,
}))

const drawPips = (ctx: Ctx, t: number, { cut, fx, suit }: SummonFx, view: View) => {
  for (const bit of pipBits) {
    const p = progress(t, cut, bit.life)
    if (p <= 0 || p >= 1) continue
    const r = lerp(bit.near, bit.far, easeOut(p)) * view.h
    const size = bit.size * view.u * (1 - p * 0.5)
    ctx.globalAlpha = 1 - p ** 2
    ctx.fillStyle = bit.accent ? fx.accent : fx.bright
    stamp(
      ctx,
      bit.suit ? suitShapes[suit] : star,
      view.cx + Math.cos(bit.angle) * r * 1.35,
      view.cy + Math.sin(bit.angle) * r,
      size,
      bit.spin * p,
    )
  }
}

const wisps = many(6, 41, (random, i) => ({
  y: 0.16 + i * 0.14,
  height: 0.03 + random() * 0.05,
  wave: 0.05 + random() * 0.07,
  length: 0.7 + random() * 0.8,
  speed: (0.5 + random() * 0.7) * (i % 2 ? 1 : -1),
  phase: random() * TAU,
}))

const drawWisps = (ctx: Ctx, t: number, { cut, back, fx }: SummonFx, view: View) => {
  const alpha = progress(t, cut + 0.25, 0.4) * (1 - progress(t, back - 0.1, 0.3))
  if (alpha <= 0) return
  const band = ctx.createLinearGradient(0, 0, view.w, 0)
  band.addColorStop(0, tint(fx.bright, 0.45))
  band.addColorStop(0.5, tint(fx.bright, 0.06))
  band.addColorStop(1, tint(fx.warm, 0.4))
  ctx.fillStyle = band
  ctx.globalAlpha = alpha * 0.6
  for (const wisp of wisps) {
    const edge = (x: number, side: number) => {
      const phase = (x / view.w) * TAU * wisp.length + wisp.phase + (t - cut) * wisp.speed
      const thick = wisp.height * (0.55 + 0.45 * Math.sin(phase * 0.6 + 1))
      return (wisp.y + Math.sin(phase) * wisp.wave + side * thick) * view.h
    }
    ctx.beginPath()
    for (let i = 0; i <= 24; i++) ctx.lineTo((i / 24) * view.w, edge((i / 24) * view.w, -1))
    for (let i = 24; i >= 0; i--) ctx.lineTo((i / 24) * view.w, edge((i / 24) * view.w, 1))
    ctx.fill()
  }
}

// The suit's element drifting through the cut-in. rise > 0 floats up, < 0 falls.
const drifts = {
  heart: { shape: dot, rise: 1, size: 7, sway: 14, spin: 0, twinkle: 1 }, // embers
  spade: { shape: star, rise: 0.12, size: 26, sway: 5, spin: 0.3, twinkle: 1 }, // stars
  diamond: { shape: shard, rise: -0.8, size: 20, sway: 10, spin: 2.4, twinkle: 0.6 }, // ice
  club: { shape: leaf, rise: -0.7, size: 24, sway: 46, spin: 3, twinkle: 0 }, // leaves
}
const drifters = many(54, 53, (random) => ({
  x: random(),
  y: random(),
  speed: 0.1 + random() * 0.25,
  size: 0.3 + random() * 0.7,
  phase: random() * TAU,
  accent: random() > 0.4,
}))

const drawDrift = (ctx: Ctx, t: number, { cut, back, fx, suit }: SummonFx, view: View) => {
  const alpha = progress(t, cut + 0.1, 0.3) * (1 - progress(t, back - 0.1, 0.3))
  if (alpha <= 0) return
  const kind = drifts[suit]
  const time = t - cut
  for (const bit of drifters) {
    const y = (((bit.y - time * bit.speed * kind.rise) % 1) + 1) % 1
    const x = bit.x * view.w + Math.sin(time * 2 + bit.phase) * kind.sway * view.u
    const shine = 0.45 + 0.55 * Math.sin(time * 6 + bit.phase) ** 2
    ctx.globalAlpha = alpha * lerp(0.9, shine, kind.twinkle)
    ctx.fillStyle = bit.accent ? fx.accent : fx.warm
    stamp(
      ctx,
      kind.shape,
      x,
      y * view.h,
      bit.size * kind.size * view.u,
      bit.phase + time * kind.spin * (bit.accent ? 1 : -1),
    )
  }
}

const drawLightning = (ctx: Ctx, t: number, { cut, fx }: SummonFx, view: View) => {
  const p = progress(t, cut + 0.08, 0.42)
  if (p <= 0 || p >= 1) return
  const random = mulberry32(1000 + Math.floor((t - cut) * 22))
  for (let i = 0; i < 7; i++) {
    const a = random() * TAU
    const r = (0.12 + random() * 0.12) * view.h
    const b = a + (random() - 0.5) * 1.4
    const r2 = r + (0.12 + random() * 0.16) * view.h
    const bolt = jagged(
      random,
      view.cx + Math.cos(a) * r,
      view.cy + Math.sin(a) * r,
      view.cx + Math.cos(b) * r2,
      view.cy + Math.sin(b) * r2,
      7,
      46 * view.u,
    )
    glowStroke(ctx, bolt, 3.2 * view.u, fx.hot, 1 - p)
  }
}

/* ---------- 2. Impacts on the plane the cards lie on. Units are card widths. ---------- */

const HEX = 0.46 // hexagon radius
const hexCells = (() => {
  const random = mulberry32(71)
  const cells: {
    x: number
    y: number
    distance: number
    filled: boolean
    scale: number
    life: number
  }[] = []
  for (let q = -8; q <= 8; q++) {
    for (let r = -6; r <= 6; r++) {
      const x = HEX * Math.sqrt(3) * (q + r / 2)
      const y = HEX * 1.5 * r
      const distance = Math.hypot(x, y)
      if (distance > 3.9 || random() < distance * 0.12) continue
      cells.push({
        x,
        y,
        distance,
        filled: random() > 0.86,
        scale: 0.8 + random() * 0.18,
        life: 0.45 + random() * 0.5,
      })
    }
  }
  return cells
})()

const spikes = many(30, 83, (random, i) => ({
  angle: ((i + random()) / 30) * TAU,
  length: 1 + random() * 1.9,
  width: 0.012 + random() * 0.03,
}))

const WAVE_TIME = 0.5
const WAVE_REACH = 4.6
export const waveArrival = (distance: number) => {
  // Inverse of the ring's ease-out, so cards tilt exactly as the ring gets there.
  const p = clamp01((distance - 0.4) / (WAVE_REACH - 0.4))
  return WAVE_TIME * (1 - Math.sqrt(1 - Math.min(p, 0.97)))
}

const drawShockwave = (ctx: Ctx, time: number, fx: Fx) => {
  const wave = easeOut(clamp01(time / WAVE_TIME), 2)
  const radius = lerp(0.4, WAVE_REACH, wave)

  // Hot core under the card
  const core = 1 - clamp01(time / 0.45)
  if (core > 0) {
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 2.1)
    glow.addColorStop(0, fx.hot)
    glow.addColorStop(0.35, tint(fx.warm, 0.7))
    glow.addColorStop(1, tint(fx.main, 0))
    ctx.globalAlpha = core ** 1.5
    ctx.fillStyle = glow
    ctx.fillRect(-2.1, -2.1, 4.2, 4.2)
  }

  // Expanding ring: thick and soft inside, sharp at the leading edge
  const ringAlpha = 1 - clamp01((time - 0.1) / 0.34)
  if (ringAlpha > 0) {
    const band = ctx.createRadialGradient(0, 0, Math.max(0, radius - 0.75), 0, 0, radius)
    band.addColorStop(0, tint(fx.main, 0))
    band.addColorStop(0.6, tint(fx.bright, 0.35))
    band.addColorStop(0.94, tint(fx.warm, 0.95))
    band.addColorStop(1, fx.hot)
    ctx.globalAlpha = ringAlpha
    ctx.fillStyle = band
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, TAU)
    ctx.fill()
  }

  // Hexagons light up as the ring passes, then burn out
  for (const cell of hexCells) {
    const age = time - waveArrival(cell.distance)
    if (age <= 0 || age > cell.life) continue
    const alpha = (1 - age / cell.life) ** 1.2
    const hex = new Path2D()
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6
      hex.lineTo(cell.x + Math.cos(a) * HEX * cell.scale, cell.y + Math.sin(a) * HEX * cell.scale)
    }
    hex.closePath()
    glowStroke(ctx, hex, 0.022, age < 0.12 ? fx.hot : fx.bright, alpha)
    if (cell.filled) {
      ctx.globalAlpha = alpha * 0.5
      ctx.fillStyle = fx.warm
      ctx.fill(hex)
    }
  }

  // Radial spikes
  const spikeLife = clamp01(time / 0.4)
  if (spikeLife < 1) {
    ctx.fillStyle = fx.accent
    ctx.globalAlpha = 1 - spikeLife
    for (const spike of spikes) {
      const from = 0.5 + spikeLife * spike.length * 0.7
      const to = 0.6 + easeOut(spikeLife) * spike.length
      const cos = Math.cos(spike.angle)
      const sin = Math.sin(spike.angle)
      ctx.beginPath()
      ctx.moveTo(cos * from - sin * spike.width, sin * from + cos * spike.width)
      ctx.lineTo(cos * to, sin * to)
      ctx.lineTo(cos * from + sin * spike.width, sin * from - cos * spike.width)
      ctx.fill()
    }
  }

  // Crackling arcs that jump along the ground
  if (time < 0.32) {
    const random = mulberry32(2000 + Math.floor(time * 30))
    for (let i = 0; i < 9; i++) {
      const a = random() * TAU
      const reach = 1 + random() * 1.1
      const bolt = jagged(
        random,
        Math.cos(a) * 0.6,
        Math.sin(a) * 0.7,
        Math.cos(a + 0.4) * reach,
        Math.sin(a + 0.4) * reach,
        6,
        0.32,
      )
      glowStroke(ctx, bolt, 0.02, fx.hot, 1 - time / 0.32)
    }
  }
}

// A number card landing: a puff of light the shape of the card's outline.
const drawTap = (ctx: Ctx, time: number) => {
  const p = clamp01(time / 0.32)
  const grow = 0.02 + easeOut(p) * 0.2
  const outline = new Path2D()
  outline.roundRect(-0.5 - grow, -0.7 - grow, 1 + grow * 2, 1.4 + grow * 2, 0.06 + grow)
  glowStroke(ctx, outline, 0.022, '#fff6e0', (1 - p) * 0.6)
}

export const drawGround = (
  ctx: Ctx,
  t: number,
  impacts: readonly ImpactFx[],
  taps: readonly { hit: number; slot: Slot }[],
  view: View,
) => {
  const { cw, dpr } = view
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineJoin = 'round'
  const unit = cw * dpr
  const at = (slot: Slot) =>
    ctx.setTransform(unit, 0, 0, unit, width / 2 + slot.x * dpr, height / 2 + slot.y * dpr)

  for (const { hit, slot, fx } of impacts) {
    if (t <= hit || t > hit + 1.6) continue
    at(slot)
    drawShockwave(ctx, t - hit, fx)
  }
  for (const { hit, slot } of taps) {
    if (t <= hit || t > hit + 0.32) continue
    at(slot)
    drawTap(ctx, t - hit)
  }
}

/* ---------- 3. Debris thrown up from the slot, projected to the screen ---------- */

const rock = new Path2D('M-.5 -.1L-.2 -.45L.25 -.4L.5 .05L.2 .45L-.3 .35Z')
const debrisLook: Record<
  SuitName,
  {
    shape: Path2D
    fill: keyof Omit<Fx, 'backdrop'>
    line: keyof Omit<Fx, 'backdrop'>
    size: number
  }
> = {
  heart: { shape: rock, fill: 'chunk', line: 'warm', size: 2 },
  spade: { shape: shard, fill: 'chunk', line: 'bright', size: 3.2 },
  diamond: { shape: shard, fill: 'accent', line: 'bright', size: 3 },
  club: { shape: leaf, fill: 'bright', line: 'chunk', size: 2.6 },
}
const debris = many(64, 97, (random, i) => ({
  angle: random() * TAU,
  speed: 1.4 + random() * 4.2,
  lift: 3 + random() * 6.5,
  size: i < 26 ? 0.04 + random() * 0.08 : 0.025 + random() * 0.05,
  spin: (random() - 0.5) * 16,
  kind: i < 26 ? 'chunk' : random() > 0.5 ? 'suit' : 'spark',
}))
const GRAVITY = 21

const drawDebris = (ctx: Ctx, t: number, { hit, slot, fx, suit }: ImpactFx, view: View) => {
  const time = t - hit
  if (time <= 0 || time > 1.5) return
  const { cw, project } = view
  const look = debrisLook[suit]
  const fade = 1 - progress(time, 0.4, 0.45)
  for (const bit of debris) {
    const z = bit.lift * time - (GRAVITY * time * time) / 2
    if (z < 0) continue
    const drift = 0.35 + bit.speed * time * 0.75
    const point = project(
      slot.x + Math.cos(bit.angle) * drift * cw,
      slot.y + Math.sin(bit.angle) * drift * cw,
      z * cw,
    )
    const size = bit.size * cw * point.scale
    ctx.globalAlpha = fade
    if (bit.kind === 'suit') {
      ctx.fillStyle = fx.bright
      stamp(ctx, suitShapes[suit], point.x, point.y, size * 2.7, bit.spin * time)
    } else if (bit.kind === 'spark') {
      ctx.fillStyle = fx.accent
      stamp(ctx, dot, point.x, point.y, size * 1.2)
    } else {
      ctx.fillStyle = fx[look.fill]
      ctx.strokeStyle = fx[look.line]
      stamp(
        ctx,
        look.shape,
        point.x,
        point.y,
        size * look.size,
        bit.spin * time,
        Math.max(1, size * 0.09),
      )
    }
  }
}

/* ---------- Per-frame entry points for the two screen-space canvases ---------- */

const begin = (ctx: Ctx, view: View) => {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0)
  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, view.w, view.h)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
}

export const drawBack = (ctx: Ctx, t: number, summons: readonly SummonFx[], view: View) => {
  begin(ctx, view)
  for (const summon of summons) {
    if (t < summon.flash || t > summon.back + 0.3) continue
    drawWisps(ctx, t, summon, view)
    drawCircuits(ctx, t, summon, view)
    drawPips(ctx, t, summon, view)
  }
}

export const drawFront = (
  ctx: Ctx,
  t: number,
  summons: readonly SummonFx[],
  impacts: readonly ImpactFx[],
  view: View,
) => {
  begin(ctx, view)
  for (const summon of summons) {
    if (t < summon.flash || t > summon.back + 0.3) continue
    drawDrift(ctx, t, summon, view)
    drawLightning(ctx, t, summon, view)
  }
  for (const impact of impacts) drawDebris(ctx, t, impact, view)
}
