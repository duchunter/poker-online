// The illustrated card faces of the wibu board, drawn in a 250 x 350 box.
//
// A board card is about 55 pixels wide on a phone, so the corner index is a
// column of its own, as large as it can be, and the art takes what is left. The
// same drawing is the card in front of the camera and the card on the cloth.

import { type Card, SUITS } from '@/lib/poker/cards'
import { figureDefs, figureId, figureRank } from './figures'
import { SUIT_NAMES, SUIT_PATHS, type SuitName, themes } from './themes'

const RANK_NAMES: Partial<Record<Card['rank'], string>> = {
  A: 'Ace',
  K: 'King',
  Q: 'Queen',
  J: 'Jack',
}
const suitWord = (suit: SuitName) => `${suit[0].toUpperCase()}${suit.slice(1)}s`

const rankLabel = (rank: Card['rank']) => (rank === 'T' ? '10' : rank)

/** "King of Hearts", for the banner and for a screen reader. */
export const cardName = ({ rank, suit }: Card) =>
  `${RANK_NAMES[rank] ?? rankLabel(rank)} of ${suitWord(SUIT_NAMES[suit])}`

const RED = 'var(--color-suit-red)'
const BLACK = 'var(--color-cardface-ink)'

/** The deck's own ink. The four-colour deck keeps its colours here. */
export function inkFor(suit: Card['suit'], fourColour: boolean): string {
  if (fourColour && suit === 'd') return 'var(--color-suit-blue)'
  if (fourColour && suit === 'c') return 'var(--color-suit-green)'
  return suit === 'h' || suit === 'd' ? RED : BLACK
}

const suitId = (suit: SuitName) => `wibu-suit-${suit}`

/** Everything the faces and figures of these cards refer to. */
export function defsFor(cards: readonly Card[]): string {
  const figures = cards.map((card) => {
    const rank = figureRank(card)
    return rank ? figureDefs(rank, SUIT_NAMES[card.suit]) : ''
  })
  const suits = SUITS.map((s) => {
    const name = SUIT_NAMES[s]
    return `<symbol id="${suitId(name)}" viewBox="0 0 100 100"><path d="${SUIT_PATHS[name]}"/></symbol>`
  })
  return `${suits.join('')}
  <radialGradient id="wibu-back" cx=".5" cy=".5" r=".75">
    <stop offset="0" stop-color="#b3122f"/><stop offset="1" stop-color="#5f0719"/>
  </radialGradient>
  <pattern id="wibu-lattice" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <path d="M0 0H20M0 0V20" stroke="#e9b445" stroke-width="1.6" opacity=".7"/>
    <circle cx="10" cy="10" r="2.4" fill="#e9b445" opacity=".75"/>
  </pattern>${figures.join('')}`
}

const [L, C, R] = [120, 169, 218]
const [TOP, MIDDLE, BOTTOM] = [48, 175, 302]
/** Where the pips sit, in the panel beside the index. */
const PIPS: Record<string, [x: number, y: number][]> = {
  2: [
    [C, TOP],
    [C, BOTTOM],
  ],
  3: [
    [C, TOP],
    [C, MIDDLE],
    [C, BOTTOM],
  ],
  4: [
    [L, TOP],
    [R, TOP],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
  5: [
    [L, TOP],
    [R, TOP],
    [C, MIDDLE],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
  6: [
    [L, TOP],
    [R, TOP],
    [L, MIDDLE],
    [R, MIDDLE],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
  7: [
    [L, TOP],
    [R, TOP],
    [C, 112],
    [L, MIDDLE],
    [R, MIDDLE],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
  8: [
    [L, TOP],
    [R, TOP],
    [C, 112],
    [L, MIDDLE],
    [R, MIDDLE],
    [C, 238],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
  9: [
    [L, TOP],
    [R, TOP],
    [L, 133],
    [R, 133],
    [C, MIDDLE],
    [L, 217],
    [R, 217],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
  T: [
    [L, TOP],
    [R, TOP],
    [C, 90],
    [L, 133],
    [R, 133],
    [L, 217],
    [R, 217],
    [C, 260],
    [L, BOTTOM],
    [R, BOTTOM],
  ],
}

const numberArt = (rank: string, suit: SuitName) =>
  PIPS[rank]
    .map(
      ([x, y]) =>
        `<use href="#${suitId(suit)}" x="${x - 21}" y="${y - 21}" width="42" height="42"${y > MIDDLE ? ` transform="rotate(180 ${x} ${y})"` : ''}/>`,
    )
    .join('')

const aceArt = (suit: SuitName) =>
  `<svg x="24" y="128" width="216" height="216" viewBox="0 0 1000 1000"><use href="#${figureId('A', suit)}"/></svg>`

/** Double-ended, as a court card is: the half figure, then the same upside down. */
const courtArt = (rank: 'J' | 'Q' | 'K', suit: SuitName) => {
  const { paper, paperLine, metal } = themes[suit].art
  const rays = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2
    return `M500 330L${(500 + Math.cos(a) * 760).toFixed(0)} ${(330 + Math.sin(a) * 760).toFixed(0)}`
  }).join('')
  const half = `<svg x="98" y="14" width="140" height="161" viewBox="246 0 508 584">
      <rect x="246" width="508" height="584" fill="${paper}"/>
      <path d="${rays}" stroke="${paperLine}" stroke-width="7"/>
      <use href="#${figureId(rank, suit)}"/></svg>`
  return `${half}<g transform="rotate(180 168 175)">${half}</g>
    <path d="M98 175H238" stroke="${metal[1]}" stroke-width="5"/>
    <rect x="98" y="14" width="140" height="322" rx="4" fill="none" stroke="${metal[2]}" stroke-width="3"/>`
}

const svgCard = (inner: string) => `<svg viewBox="0 0 250 350" aria-hidden="true">${inner}</svg>`
const PAPER = '<rect width="250" height="350" rx="24" style="fill:var(--color-cardface)"/>'

export function cardFace(card: Card, fourColour: boolean): string {
  const suit = SUIT_NAMES[card.suit]
  const rank = figureRank(card)
  const art =
    rank === null ? numberArt(card.rank, suit) : rank === 'A' ? aceArt(suit) : courtArt(rank, suit)
  // Ten is the one rank with two characters, so it is squeezed to the column.
  const squeeze = card.rank === 'T' ? ' textLength="82" lengthAdjust="spacingAndGlyphs"' : ''
  return svgCard(`${PAPER}<g style="fill:${inkFor(card.suit, fourColour)}">${art}
    <text x="51" y="92" text-anchor="middle" font-size="104" font-weight="700"${squeeze}>${rankLabel(card.rank)}</text>
    <use href="#${suitId(suit)}" x="19" y="108" width="64" height="64"/></g>`)
}

export const cardBack = svgCard(`${PAPER}
  <rect x="12" y="12" width="226" height="326" rx="14" fill="url(#wibu-back)"/>
  <rect x="12" y="12" width="226" height="326" rx="14" fill="url(#wibu-lattice)"/>
  <rect x="20" y="20" width="210" height="310" rx="9" fill="none" stroke="#e9b445" stroke-width="2.5"/>
  <circle cx="125" cy="175" r="44" fill="#6d081d" stroke="#e9b445" stroke-width="3"/>
  <use href="#${suitId('heart')}" x="99" y="151" width="52" height="52" fill="#e9b445"/>`)
