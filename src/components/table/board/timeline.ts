// One staged deal, dramatic or wibu, from the first card leaving the corner to the
// last shockwave fading.
//
// Built by hand on real elements rather than in React: it is one long timeline
// (GSAP) that moves a few dozen things sixty times a second and then goes away.
// `StagedBoard` owns the cards on the cloth and hands their elements over; this
// file flies stand-ins over the table and swaps each for the real card at the
// moment of contact, so what is left on the felt is an ordinary board.
//
// Times are written at the pace the animation was drawn at and played at
// `SUMMON_SPEED` (lib/boardAnimation, which also decides who gets a summon).

import gsap from 'gsap'
import { BEATS, type Entrance, LANDED_AFTER, SUMMON_SPEED } from '@/lib/boardAnimation'
import { type Card, cardName } from '@/lib/poker/cards'
import { figureMarkup, figureRank } from './figures'
import {
  drawBack,
  drawFront,
  drawGround,
  type ImpactFx,
  type Slot,
  type SummonFx,
  type View,
  waveArrival,
} from './fx'
import { type FigureRank, SUIT_NAMES, themes } from './themes'
import css from './stage.module.css'

type Timeline = gsap.core.Timeline
type Vars = gsap.TweenVars

/** Cards fly in from the top right, as a dramatic deal does. */
const CORNER = { x: 1, y: -1 }
/** After the last hit, for the effects to burn out. The table is already playing. */
const SETTLE = 1.6
/** How far behind the clock a slow device may fall before its cards are just put down. */
const LATE_MS = 500

export interface Dealt {
  card: Card
  /** The card's own element on the cloth, hidden until it lands. */
  node: HTMLElement
  entrance: Entrance
}

export interface Deal {
  cards: Dealt[]
  /** The cards already down, left to right. */
  down: HTMLElement[]
  /** Holds the player's card back, for the far side of a summoned card. */
  back: HTMLElement
  onLanded: () => void
}

/** A card that lands hard enough to shake the table and tip its neighbours. */
interface Impact extends ImpactFx {
  node: HTMLElement
  glow: HTMLElement
  /** How far along the board it lands, for which cards its wave tips. */
  place: number
}

interface Drop {
  node: HTMLElement
  slot: Slot
  shadow: HTMLElement
  flyer: HTMLElement
  /** Hangs higher and lands as an impact, not a tap. */
  heavy: boolean
  start: number
  hover: number
  slam: number
  hit: number
}

type SummonBeats = Record<keyof typeof BEATS.summon, number>

interface Summon extends SummonFx, Impact, SummonBeats {
  shadow: HTMLElement
  start: number
  rank: FigureRank
  hero: HTMLElement
  turner: HTMLElement
  figure: HTMLElement
  banner: HTMLElement
}

interface Geometry extends View {
  persp: number
  corner: Slot & { z: number }
  /** How far towards the camera a summoned card comes. */
  showDepth: number
  /** The big card's scale when it is the size of the one on the cloth. */
  restScale: number
  /** Screen pixels to the board's own: it may be drawn scaled. */
  local: number
}

interface Playing {
  deal: Deal
  drops: Drop[]
  summons: Summon[]
  /** The heavy drops and the summons: everything with a shockwave. */
  impacts: Impact[]
  landedAt: number
  endTime: number
  landed: boolean
  timeline: Timeline
  view: Geometry
}

const make = (parent: Element, className: string, tag: 'div' | 'canvas' = 'div') => {
  const element = document.createElement(tag)
  element.className = className
  parent.append(element)
  return element
}

/** "King of Hearts": the name said out loud, as a title. */
const bannerName = (card: Card) =>
  cardName(card).replace(/\b(?!of\b)[a-z]/g, (letter) => letter.toUpperCase())

/** A card in the air is a copy of the one on the cloth, so it lands as it flew. */
const copyCard = (parent: Element, source: Element) =>
  make(parent, css.copy).append(...Array.from(source.children, (c) => c.cloneNode(true)))

const addBeats = <K extends string>(beats: Record<K, number>, start: number) =>
  Object.fromEntries(
    Object.entries<number>(beats).map(([name, time]) => [name, start + time]),
  ) as Record<K, number>

export class SummonStage {
  private readonly overlay: HTMLElement
  private readonly camera: HTMLElement
  private readonly plane: HTMLElement
  private readonly shade: HTMLElement
  private readonly rays: HTMLElement
  private readonly spin: HTMLElement
  private readonly cutin: HTMLElement
  private readonly figures: HTMLElement
  private readonly banners: HTMLElement
  private readonly flash: HTMLElement
  private readonly ground: HTMLCanvasElement
  private readonly back: HTMLCanvasElement
  private readonly front: HTMLCanvasElement
  private playing: Playing | null = null
  private resizeTimer: ReturnType<typeof setTimeout> | undefined
  private lateTimer: ReturnType<typeof setTimeout> | undefined
  private startFrame = 0

  /**
   * `felt` is the whole screen the overlay covers, `table` the part of it that
   * shakes, and `cloth` an empty element under the cards for the shockwave.
   */
  constructor(
    private readonly felt: HTMLElement,
    private readonly table: HTMLElement,
    private readonly cloth: HTMLElement,
  ) {
    this.overlay = make(felt, css.overlay)
    this.overlay.setAttribute('aria-hidden', 'true')
    this.camera = make(this.overlay, css.camera)
    this.plane = make(make(this.camera, css.scene), css.plane)
    this.shade = make(this.plane, css.shade)
    this.rays = make(this.plane, css.rays)
    this.spin = make(this.rays, css.spin)
    this.cutin = make(this.overlay, css.cutin)
    this.back = make(this.overlay, css.fx, 'canvas') as HTMLCanvasElement
    this.figures = make(this.overlay, '')
    this.front = make(this.overlay, css.fx, 'canvas') as HTMLCanvasElement
    this.banners = make(this.overlay, '')
    this.flash = make(this.overlay, css.flash)
    this.ground = make(cloth, css.fx, 'canvas') as HTMLCanvasElement

    this.overlay.addEventListener('click', this.skip)
    window.addEventListener('keydown', this.onKey, true)
    window.addEventListener('resize', this.onResize)
    document.addEventListener('visibilitychange', this.onHide)
  }

  /** Deal these cards. Anything still playing ends where it was going. */
  play(deal: Deal) {
    this.finish()
    // Nobody is looking, and a hidden tab draws no frames to play it with.
    if (deal.cards.length === 0 || document.visibilityState === 'hidden') {
      settle(deal)
      deal.onLanded()
      return
    }
    const playing = this.cast(deal)
    this.playing = playing
    // Kept as one picture while it shakes. Otherwise the browser paints the
    // felt, the seats and the chips again at every step of the zoom.
    this.table.style.willChange = 'transform'
    this.build(playing)
    // Setting up takes a frame or two, and so does whatever dealt the cards. The
    // clock starts once they are drawn, so none of it is missing from the flight.
    this.startFrame = requestAnimationFrame(() => {
      this.startFrame = requestAnimationFrame(() => playing.timeline.play())
    })
    // The timeline slows down when frames are dropped, and what is waiting on
    // these cards (a room's clock, the game's own hold) does not.
    this.lateTimer = setTimeout(
      () => {
        if (!playing.landed) this.finish()
      },
      (playing.landedAt / SUMMON_SPEED) * 1000 + LATE_MS,
    )
  }

  /** Everything still in the air lands now. */
  finish() {
    const playing = this.playing
    if (!playing) return
    this.clear()
    settle(playing.deal)
    this.land(playing)
  }

  /** Take it all down without a word: the board is going away. */
  destroy() {
    clearTimeout(this.resizeTimer)
    this.clear()
    window.removeEventListener('keydown', this.onKey, true)
    window.removeEventListener('resize', this.onResize)
    document.removeEventListener('visibilitychange', this.onHide)
    this.overlay.remove()
    this.ground.remove()
  }

  // --- leaving early ----------------------------------------------------------

  /** Straight to the slam of the summon on screen. False if there is none. */
  private readonly skip = (): boolean => {
    const playing = this.playing
    if (!playing) return false
    const now = playing.timeline.time()
    const current = playing.summons.find((s) => now >= s.start && now < s.slam)
    if (!current) return false
    playing.timeline.time(current.slam)
    return true
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.repeat || !['Escape', 'Enter', ' '].includes(event.key)) return
    // Typing in the chat, or answering a dialog, is not about the card.
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, [contenteditable], [role="dialog"]')) return
    if (!this.skip()) return
    event.preventDefault()
    event.stopPropagation()
  }

  private readonly onHide = () => {
    if (document.visibilityState === 'hidden') this.finish()
  }

  private readonly onResize = () => {
    clearTimeout(this.resizeTimer)
    this.resizeTimer = setTimeout(() => {
      const playing = this.playing
      if (!playing) return
      // Carry on from the same moment at the new size.
      const time = playing.timeline.time()
      playing.timeline.revert()
      this.build(playing)
      playing.timeline.time(time).play()
    }, 150)
  }

  private land(playing: Playing) {
    if (playing.landed) return
    playing.landed = true
    for (const { node } of playing.deal.cards) node.dataset.landed = 'true'
    playing.deal.onLanded()
  }

  private clear() {
    clearTimeout(this.lateTimer)
    const playing = this.playing
    if (!playing) return
    this.playing = null
    cancelAnimationFrame(this.startFrame)
    playing.timeline.revert()
    this.table.style.willChange = ''
    for (const { shadow, flyer } of playing.drops) {
      shadow.remove()
      flyer.remove()
    }
    for (const { shadow, hero } of playing.summons) {
      shadow.remove()
      hero.remove()
    }
    for (const { glow } of playing.impacts) glow.remove()
    this.figures.replaceChildren()
    this.banners.replaceChildren()
    for (const canvas of [this.ground, this.back, this.front]) canvas.width = 0
  }

  // --- the cast: every card with its elements and its beats --------------------

  private cast(deal: Deal): Playing {
    const drops: Drop[] = []
    const summons: Summon[] = []
    const impacts: Impact[] = []
    let start = 0
    let hit = 0
    deal.cards.forEach(({ card, node, entrance }, i) => {
      const shadow = make(this.plane, css.shadow)
      const slot = { x: 0, y: 0 }
      const suit = SUIT_NAMES[card.suit]
      const { fx } = themes[suit]
      const place = deal.down.length + i
      const rank = entrance === 'summon' ? figureRank(card) : null
      if (rank === null) {
        const beats = addBeats(BEATS[entrance === 'summon' ? 'drop' : entrance], start)
        const flyer = make(this.plane, css.card)
        copyCard(flyer, node)
        const heavy = entrance === 'slam'
        drops.push({ node, slot, shadow, flyer, heavy, start, ...beats })
        if (heavy) {
          const glow = make(this.plane, css.glow)
          impacts.push({ node, slot, suit, fx, glow, place, hit: beats.hit })
        }
        start = beats.next
        hit = beats.hit
        return
      }
      const glow = make(this.plane, css.glow)
      const hero = make(this.plane, css.hero)
      const turner = make(hero, css.turner)
      copyCard(make(turner, css.side), node)
      copyCard(make(turner, `${css.side} ${css.back}`), deal.back)
      const figure = make(this.figures, css.figure)
      figure.innerHTML = figureMarkup(rank, suit)
      const banner = make(this.banners, css.banner)
      banner.textContent = bannerName(card)
      const beats = addBeats(BEATS.summon, start)
      const summon = {
        ...{ node, slot, shadow, start, place, rank, suit, fx, glow },
        ...{ hero, turner, figure, banner },
        ...beats,
      }
      summons.push(summon)
      impacts.push(summon)
      start = beats.next
      hit = beats.hit
    })
    return {
      deal,
      drops,
      summons,
      impacts,
      landedAt: hit + LANDED_AFTER,
      endTime: hit + SETTLE,
      landed: false,
      // Both are filled in by `build`, which also runs again on a resize.
      timeline: gsap.timeline({ paused: true }),
      view: {} as Geometry,
    }
  }

  // --- layout -------------------------------------------------------------------

  private measure({ deal, drops, summons, impacts }: Playing): Geometry {
    const screen = this.felt.getBoundingClientRect()
    const shaken = this.table.getBoundingClientRect()
    const w = screen.width
    const h = screen.height
    const middle = { x: screen.left + w / 2, y: screen.top + h / 2 }
    const placed = [...drops, ...summons]
    for (const { node, slot } of placed) {
      const at = node.getBoundingClientRect()
      slot.x = at.left + at.width / 2 - middle.x
      slot.y = at.top + at.height / 2 - middle.y
    }
    const cw = deal.cards[0].node.getBoundingClientRect().width
    const local = deal.cards[0].node.offsetWidth / cw
    const ch = cw * 1.4
    const persp = Math.max(w, h) * 1.1
    // How tall a summoned card is when it faces the camera.
    const showHeight = Math.min(h * 0.56, w * 1.15)
    const heroSize = Math.max(2.5, showHeight / ch)

    this.overlay.style.setProperty('--cw', `${cw}px`)
    this.overlay.style.setProperty('--hero-size', String(heroSize))
    this.overlay.style.setProperty('--copy-scale', String(1 / local))
    this.overlay.style.setProperty('--persp', `${persp}px`)
    for (const { slot, shadow } of placed) placeAt(shadow, slot)
    for (const { slot, flyer } of drops) placeAt(flyer, slot)
    for (const { slot, glow } of impacts) placeAt(glow, slot)

    // The table and the cards in the air shake about the same point.
    const pivot = {
      x: shaken.left + shaken.width / 2 - screen.left,
      y: shaken.top + shaken.height / 2 - screen.top,
    }
    this.camera.style.transformOrigin = `${pivot.x}px ${pivot.y}px`

    // The cloth's canvas covers the same rectangle as the overlay's two.
    Object.assign(this.cloth.style, {
      left: `${screen.left - shaken.left}px`,
      top: `${screen.top - shaken.top}px`,
      width: `${w}px`,
      height: `${h}px`,
    })
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    for (const canvas of [this.ground, this.back, this.front]) {
      canvas.width = w * dpr
      canvas.height = h * dpr
    }

    // Just outside the corner at height z, whatever the screen's shape.
    const z = ch * 0.8
    const reach = (persp - z) / persp
    return {
      ...{ w, h, cx: w / 2, cy: h / 2, u: h / 900, dpr, cw, ch, persp },
      // The browser's own perspective, for the debris.
      project: (x, y, depth) => {
        const scale = persp / (persp - depth)
        return { x: w / 2 + x * scale, y: h / 2 + y * scale, scale }
      },
      corner: {
        x: CORNER.x * (w / 2 + cw) * reach,
        y: CORNER.y * (h / 2 + ch) * reach,
        z,
      },
      showDepth: persp * (1 - ch / showHeight),
      restScale: 1 / heroSize,
      local,
    }
  }

  private build(playing: Playing) {
    playing.view = this.measure(playing)
    const { view, summons, impacts, drops } = playing
    const contexts = [this.back, this.front, this.ground].map((c) => c.getContext('2d')!)
    const taps = drops.filter(({ heavy }) => !heavy)
    const tl = gsap.timeline({
      paused: true,
      // Several summons share the same overlays, one after another.
      defaults: { immediateRender: false },
      onUpdate: () => {
        const t = tl.time()
        drawBack(contexts[0], t, summons, view)
        drawFront(contexts[1], t, summons, impacts, view)
        drawGround(contexts[2], t, impacts, taps, view)
      },
      onComplete: () => this.finish(),
    })
    playing.timeline = tl
    for (const drop of drops) this.addDrop(tl, drop, view)
    for (const summon of summons) {
      this.addReveal(tl, summon, view)
      this.addCutIn(tl, summon)
      this.addSlam(tl, summon, view)
    }
    for (const impact of impacts) {
      this.addImpact(tl, impact, view)
      this.addFlicks(tl, impact, playing)
    }
    tl.call(() => this.land(playing), undefined, playing.landedAt)
    tl.set({}, {}, playing.endTime)
    tl.timeScale(SUMMON_SPEED)
    // Rendered once, so the sets at zero apply before the first frame.
    tl.time(0.001)
  }

  // --- spin in from the corner, hang, drop ----------------------------------------

  private addDrop(tl: Timeline, drop: Drop, view: Geometry) {
    const { node, flyer, shadow, slot, heavy, start, hover, slam, hit } = drop
    const height = heavy
      ? { hang: 1.15, top: 1.42, shadow: 1 }
      : { hang: 0.75, top: 0.85, shadow: 0.6 }
    const { ch, corner } = view
    tl.set(
      flyer,
      {
        x: corner.x - slot.x,
        y: corner.y - slot.y,
        z: corner.z,
        rotation: CORNER.x * 300,
        willChange: 'transform',
      },
      0,
    )
      .to(
        flyer,
        {
          x: 0,
          y: 0,
          z: ch * height.hang,
          rotation: 0,
          duration: hover - start,
          ease: 'power2.out',
        },
        start,
      )
      .to(flyer, { z: ch * height.top, duration: slam - hover, ease: 'sine.out' }, hover)
      .to(flyer, { z: 1, duration: hit - slam, ease: 'power3.in' }, slam)
      .set(flyer, { visibility: 'hidden' }, hit)
      .set(node, { visibility: 'visible' }, hit)
    addShadow(tl, shadow, view, { from: start + 0.12, slam, hit }, height.shadow)
    if (heavy) this.addPush(tl, hover, slam)
    else this.addShake(tl, hit, 0.22, view)
  }

  // --- jacks and better: reveal, cut-in, slam --------------------------------------

  /** Up to the camera face down, then over with light bursting out behind it. */
  private addReveal(tl: Timeline, summon: Summon, view: Geometry) {
    const { hero, turner, fx, start, show, flip, flash, cut, slam } = summon
    const { cw, ch, corner, showDepth, restScale } = view

    // The backdrop, rays and flash are shared, so they take on this card's colours.
    // While it plays, a tap anywhere is a tap on it.
    tl.set(
      this.overlay,
      {
        '--main': fx.main,
        '--bright': fx.bright,
        '--warm': fx.warm,
        '--accent': fx.accent,
        '--hot': fx.hot,
        '--backdrop-1': fx.backdrop[0],
        '--backdrop-2': fx.backdrop[1],
        '--backdrop-3': fx.backdrop[2],
        pointerEvents: 'auto',
      },
      start,
    )
      .set(this.overlay, { pointerEvents: 'none' }, slam)
      .set(hero, { ...corner, rotation: 0, scale: restScale, visibility: 'visible' }, start)
      .set(turner, { rotationY: 180 }, start)
      .set(
        this.rays,
        { x: 0, y: 0, z: showDepth - cw * 0.5, scale: restScale * 0.3, opacity: 0 },
        start,
      )
      .set(this.shade, { z: ch * 0.3 }, start)

      .to(
        hero,
        {
          x: 0,
          y: 0,
          z: showDepth,
          rotation: CORNER.x * -360,
          duration: show - start,
          ease: 'power3.out',
        },
        start,
      )
      .set(hero, { rotation: 0 }, show)
      .to(this.shade, { opacity: 1, duration: 0.35 }, start + 0.05)

      // A short wind-up the wrong way, then the flip.
      .to(turner, { rotationY: 200, duration: flip - show, ease: 'sine.out' }, show)
      .to(turner, { rotationY: 0, duration: 0.32, ease: 'power2.inOut' }, flip)
      .to(hero, { scale: restScale * 1.12, duration: cut - flip, ease: 'power2.in' }, flip)

      .to(
        this.rays,
        { opacity: 1, scale: restScale, duration: 0.3, ease: 'power2.out' },
        flip + 0.04,
      )
      .fromTo(
        this.spin,
        { rotation: 0 },
        { rotation: 40, duration: cut - show, ease: 'none' },
        show,
      )

      .fromTo(
        this.flash,
        { opacity: 0 },
        { opacity: 1, duration: 0.09, ease: 'power2.in' },
        flash - 0.01,
      )
      .to(this.flash, { opacity: 0, duration: 0.4, ease: 'power2.out' }, cut + 0.05)

      // Behind the cut-in: put the card back at its normal size.
      .set(this.rays, { opacity: 0 }, cut + 0.02)
      .set(hero, { scale: restScale }, cut + 0.02)
  }

  private addCutIn(tl: Timeline, summon: Summon) {
    const { rank, figure, banner, cut, back } = summon
    const layer: MoveLayer = (name, svgOrigin, from, to, delay = 0) => {
      const target = figure.querySelector(`[data-layer="${name}"]`)
      // smoothOrigin off: GSAP would otherwise shift a turned layer to make up
      // for the pivot.
      const pivot = { svgOrigin, smoothOrigin: false }
      if (from) tl.fromTo(target, { ...from, ...pivot }, { ...to, ...pivot }, cut + delay)
      else tl.to(target, { ...to, ...pivot }, cut + delay)
    }

    tl.set(this.cutin, { opacity: 1 }, cut).set([figure, banner], { visibility: 'visible' }, cut)
    ENTRANCES[rank](tl, summon, layer)
    tl.fromTo(
      banner,
      { xPercent: -40, opacity: 0 },
      { xPercent: 0, opacity: 1, duration: 0.35, ease: 'power3.out' },
      cut + 0.06,
    )
      .to(
        [figure, banner, this.cutin, this.shade],
        { opacity: 0, duration: 0.24, ease: 'power1.in' },
        back,
      )
      .set([figure, banner], { visibility: 'hidden' }, back + 0.25)
  }

  private addSlam(tl: Timeline, summon: Summon, view: Geometry) {
    const { hero, node, shadow, slot, travel, hover, slam, hit } = summon
    const { ch } = view
    tl.to(
      hero,
      { x: slot.x, y: slot.y, z: ch * 1.15, duration: hover - travel, ease: 'power2.inOut' },
      travel,
    )
      // Hang time: a slow rise right before the drop.
      .to(hero, { z: ch * 1.42, duration: slam - hover, ease: 'sine.out' }, hover)
      .to(hero, { z: 2, duration: hit - slam, ease: 'power3.in' }, slam)

      // The big card was drawn large for the close-up. On contact, hidden by the
      // glow, it becomes the one on the cloth.
      .set(hero, { visibility: 'hidden' }, hit)
      .set(node, { visibility: 'visible' }, hit)
    addShadow(tl, shadow, view, { from: travel, slam, hit }, 1)
    this.addPush(tl, travel, slam)
  }

  // --- impact --------------------------------------------------------------------

  /** The table leans in while a card that means it hangs. */
  private addPush(tl: Timeline, from: number, slam: number) {
    const shaken = [this.camera, this.table]
    tl.to(shaken, { scale: 1.03, duration: slam - from, ease: 'sine.inOut' }, from)
  }

  private addImpact(tl: Timeline, { node, glow, fx, hit }: Impact, view: Geometry) {
    const shaken = [this.camera, this.table]
    tl.set(glow, { '--hot': fx.hot, '--accent': fx.accent, '--warm': fx.warm, z: 2 }, 0)
      .set(glow, { opacity: 1 }, hit)
      .to(glow, { opacity: 0, duration: 0.8, ease: 'power1.in' }, hit + 0.06)
      .fromTo(node, { scale: 1.1 }, { scale: 1, duration: 0.3, ease: 'power2.out' }, hit)
      .to(shaken, { scale: 1.055, duration: 0.05, ease: 'power2.out' }, hit)
      .to(shaken, { scale: 1, duration: 0.7, ease: 'power2.inOut' }, hit + 0.05)
    this.addShake(tl, hit, 1, view)
  }

  private addShake(tl: Timeline, hit: number, strength: number, { u }: Geometry) {
    KICKS.forEach(([x, y, rotation], i) => {
      tl.to(
        [this.camera, this.table],
        {
          x: x * u * strength,
          y: y * u * strength,
          rotation: rotation * strength,
          duration: 0.05,
          ease: 'sine.inOut',
        },
        hit + i * 0.05,
      )
    })
  }

  /** Cards already down tip up on their far edge as the ring reaches them. */
  private addFlicks(tl: Timeline, impact: Impact, { deal, view }: Playing) {
    const { cw, persp, local } = view
    const board = [...deal.down, ...deal.cards.map(({ node }) => node)]
    board.slice(0, impact.place).forEach((node, i) => {
      const distance = ((impact.place - i) * (impact.node.offsetWidth * 1.125)) / (cw * local)
      const start = impact.hit + waveArrival(Math.max(0.5, distance - 0.5))
      const strength = gsap.utils.clamp(0.3, 1, 1.3 - distance * 0.18)

      // Pivot on the edge away from the impact, so nothing dips below the cloth.
      tl.set(
        node,
        { transformOrigin: '0% 50% 0px', transformPerspective: persp * local },
        impact.hit - 0.1,
      )
        .to(
          node,
          {
            x: -cw * local * 0.12 * strength,
            z: cw * local * 0.2 * strength,
            rotationY: -34 * strength,
            rotation: (i % 2 ? 6 : -6) * strength,
            duration: 0.13,
            ease: 'power2.out',
          },
          start,
        )
        .to(
          node,
          { x: 0, z: 0, rotationY: 0, rotation: 0, duration: 0.42, ease: 'bounce.out' },
          start + 0.15,
        )
    })
  }
}

/** On the cloth, as if nothing had happened. */
function settle({ cards }: Deal) {
  for (const { node } of cards) {
    node.style.visibility = 'visible'
    node.dataset.landed = 'true'
  }
}

function placeAt(element: HTMLElement, { x, y }: Slot) {
  element.style.setProperty('--x', `${x}px`)
  element.style.setProperty('--y', `${y}px`)
}

/** The shadow slides out from under a hanging card, then snaps back as it lands. */
function addShadow(
  tl: Timeline,
  shadow: HTMLElement,
  { ch }: Geometry,
  { from, slam, hit }: { from: number; slam: number; hit: number },
  height: number,
) {
  tl.fromTo(
    shadow,
    { opacity: 0, scale: 1.5, x: ch * 0.5 * height, y: ch * 0.6 * height, z: 0.5 },
    { opacity: 0.55, scale: 1.12, x: ch * 0.32 * height, y: ch * 0.4 * height, duration: 0.3 },
    from,
  )
    .to(
      shadow,
      { opacity: 0.9, scale: 1, x: 0, y: 0, duration: hit - slam, ease: 'power3.in' },
      slam,
    )
    // The real card is on the cloth now, and this would lie on top of it.
    .set(shadow, { opacity: 0 }, hit)
}

const KICKS = [
  [0, 20, 0.5],
  [-13, -12, -0.6],
  [11, 9, 0.4],
  [-8, -7, -0.28],
  [6, 5, 0.18],
  [-4, -3, -0.1],
  [2, 2, 0.05],
  [0, 0, 0],
] as const

type MoveLayer = (
  name: string,
  svgOrigin: string,
  from: Vars | null,
  to: Vars,
  delay?: number,
) => void

/**
 * How each rank bursts out of its card. `layer` moves one layer of the drawing
 * about a pivot; layers settle at different speeds, which gives flat art depth.
 */
const ENTRANCES: Record<FigureRank, (tl: Timeline, summon: Summon, layer: MoveLayer) => void> = {
  // Swings his weapon up, orb flares
  K: (tl, { figure, cut, back }, layer) => {
    tl.fromTo(
      figure,
      { scale: 0.62, y: '4vh' },
      { scale: 1, y: 0, duration: 0.38, ease: 'back.out(1.5)' },
      cut,
    ).to(figure, { scale: 1.045, duration: back - cut - 0.2, ease: 'none' }, cut + 0.38)
    layer(
      'cape',
      '500 480',
      { scale: 0.8, rotation: -3 },
      { scale: 1.03, rotation: 0, duration: 0.7, ease: 'back.out(2)' },
    )
    layer(
      'cape',
      '500 480',
      null,
      { rotation: 1.6, scaleX: 1.07, duration: 0.4, ease: 'sine.inOut', yoyo: true, repeat: 1 },
      0.7,
    )
    layer(
      'weapon',
      '235 505',
      { rotation: -38 },
      { rotation: -5, duration: 0.5, ease: 'back.out(2.2)' },
    )
    layer('head', '500 400', { y: 16 }, { y: 0, duration: 0.6, ease: 'back.out(2)' })
    layer(
      'orb',
      '800 440',
      { scale: 0 },
      { scale: 1.12, duration: 0.45, ease: 'back.out(3)' },
      0.12,
    )
    layer(
      'orb',
      '800 440',
      null,
      { scale: 1.24, duration: 0.16, ease: 'sine.inOut', yoyo: true, repeat: 5 },
      0.58,
    )
  },
  // Rises gracefully, train and hair spreading, orb spinning into her hand
  Q: (tl, { figure, cut, back }, layer) => {
    tl.fromTo(
      figure,
      { scale: 0.9, y: '34vh' },
      { scale: 1, y: 0, duration: 0.6, ease: 'power3.out' },
      cut,
    ).to(
      figure,
      { scale: 1.04, y: '-1vh', duration: back - cut - 0.5, ease: 'sine.inOut' },
      cut + 0.6,
    )
    layer(
      'cape',
      '500 460',
      { scaleX: 0.45, scaleY: 0.9 },
      { scaleX: 1.05, scaleY: 1, duration: 0.8, ease: 'back.out(1.6)' },
    )
    layer(
      'hair',
      '500 240',
      { rotation: 7, scaleY: 0.86 },
      { rotation: -2, scaleY: 1.02, duration: 0.7, ease: 'sine.out' },
    )
    layer('hair', '500 240', null, { rotation: 2, duration: 0.7, ease: 'sine.inOut' }, 0.7)
    layer(
      'weapon',
      '235 505',
      { rotation: 26, y: 120 },
      { rotation: -3, y: 0, duration: 0.65, ease: 'back.out(1.5)' },
      0.05,
    )
    layer(
      'head',
      '500 440',
      { rotation: -6, y: 10 },
      { rotation: 0, y: 0, duration: 0.7, ease: 'power2.out' },
    )
    layer(
      'orb',
      '800 400',
      { scale: 0, rotation: -270 },
      { scale: 1.1, rotation: 0, duration: 0.75, ease: 'back.out(1.6)' },
      0.12,
    )
    layer(
      'orb',
      '800 400',
      null,
      { y: -14, duration: 0.25, ease: 'sine.inOut', yoyo: true, repeat: 1 },
      0.87,
    )
  },
  // Leaps in from the side, thrusts the lance, catches the orb
  J: (tl, { figure, cut, back }, layer) => {
    tl.fromTo(
      figure,
      { scale: 0.86, xPercent: 60, y: '-6vh', rotation: 12 },
      { scale: 1, xPercent: 0, y: 0, rotation: 0, duration: 0.42, ease: 'back.out(1.7)' },
      cut,
    ).to(
      figure,
      { scale: 1.045, xPercent: -1.5, duration: back - cut - 0.3, ease: 'none' },
      cut + 0.42,
    )
    layer(
      'cape',
      '500 450',
      { rotation: -16, scaleX: 1.2 },
      { rotation: 3, scaleX: 1.02, duration: 0.6, ease: 'back.out(2.4)' },
      0.04,
    )
    layer(
      'cape',
      '500 450',
      null,
      { rotation: -2, scaleX: 1.07, duration: 0.6, ease: 'sine.inOut' },
      0.64,
    )
    layer(
      'weapon',
      '235 505',
      { rotation: 34, y: 170 },
      { rotation: -7, y: 40, duration: 0.34, ease: 'power2.out' },
    )
    layer('weapon', '235 505', null, { y: -26, duration: 0.12, ease: 'power4.in' }, 0.42)
    layer(
      'weapon',
      '235 505',
      null,
      { y: 0, rotation: -4, duration: 0.4, ease: 'elastic.out(1, 0.4)' },
      0.54,
    )
    layer('head', '500 440', { rotation: 9 }, { rotation: 0, duration: 0.55, ease: 'back.out(3)' })
    layer(
      'orb',
      '800 440',
      { scale: 0.5, y: -420, rotation: 200 },
      { scale: 1.08, y: 0, rotation: 0, duration: 0.6, ease: 'bounce.out' },
      0.16,
    )
    layer(
      'orb',
      '800 440',
      null,
      { scale: 1.2, duration: 0.16, ease: 'sine.inOut', yoyo: true, repeat: 1 },
      0.8,
    )
  },
  // Suit crest drops in, wings snap open, crown lands on top
  A: (tl, { figure, cut, back }, layer) => {
    const length = back - cut + 0.24
    tl.fromTo(figure, { scale: 0.94, y: 0 }, { scale: 1.02, duration: length, ease: 'none' }, cut)
    layer(
      'halo',
      '500 480',
      { scale: 0.2, rotation: -120, opacity: 0 },
      { scale: 1, rotation: 0, opacity: 1, duration: 0.6, ease: 'power3.out' },
    )
    layer('halo', '500 480', null, { rotation: 22, duration: length - 0.6, ease: 'none' }, 0.6)
    layer(
      'emblem',
      '500 480',
      { scale: 2.6, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.24, ease: 'power3.in' },
    )
    layer(
      'emblem',
      '500 480',
      null,
      { scale: 1.07, duration: 0.16, ease: 'sine.inOut', yoyo: true, repeat: 3 },
      0.6,
    )
    layer(
      'weapon',
      '500 500',
      { scale: 0, rotation: -90 },
      { scale: 1, rotation: 0, duration: 0.45, ease: 'back.out(1.8)' },
      0.2,
    )
    for (const [name, pivot, side] of [
      ['wing-left', '410 500', 1],
      ['wing-right', '590 500', -1],
    ] as const) {
      layer(
        name,
        pivot,
        { scale: 0.1, rotation: side * -70 },
        { scale: 1, rotation: 0, duration: 0.55, ease: 'back.out(2)' },
        0.22,
      )
      layer(
        name,
        pivot,
        null,
        { rotation: side * 7, duration: 0.24, ease: 'sine.inOut', yoyo: true, repeat: 1 },
        0.8,
      )
    }
    layer('crown', '500 300', { y: -420 }, { y: 0, duration: 0.5, ease: 'bounce.out' }, 0.38)
  },
}
