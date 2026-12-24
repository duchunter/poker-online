// The 12 court figures and 4 ace crests, drawn in a 1000 x 1000 box.
// Each figure is a list of named layers, so the cut-in can move them separately
// while the card face reuses the same drawing.
//
// Trusted markup: every string here is written in this file, and the only
// things put into it are the colours in ./themes. Nothing a player types gets in.
import type { Card } from '@/lib/poker/cards'
import { type Art, type FigureRank, SUIT_PATHS, type SuitName, themes } from './themes'

const mirror = (markup: string) => `<g transform="matrix(-1 0 0 1 1000 0)">${markup}</g>`
const both = (markup: string) => markup + mirror(markup)
const STEEL = ['#f7f3ff', '#a9a5c4', '#6b6788']

export const figureId = (rank: FigureRank, suit: SuitName) => `wibu-${rank}-${suit}`

interface Kit {
  rank: FigureRank
  suit: SuitName
  art: Art
  fill: (name: string) => string
  defs: string
  /** Suit symbol centred on x, y. */
  suitAt: (x: number, y: number, size: number, color?: string, outline?: number) => string
  trimmed: (d: string, color: string) => string
  inked: (markup: string) => string
  metal: string
  robe: string
  hair: string
  hairLine: string
}
type Draw = (kit: Kit) => string
type Layer = [name: string, markup: string]

/* ---------- Shared drawing kit, bound to one figure's colours ---------- */

const makeKit = (rank: FigureRank, suit: SuitName): Kit => {
  const art = themes[suit].art
  const id = figureId(rank, suit)
  const hairShades = rank === 'A' ? art.metal : art.hair[rank]
  const fill = (name: string) => `url(#${id}-${name})`
  const linear = (name: string, stops: readonly string[], x2 = 0, y2 = 1) =>
    `<linearGradient id="${id}-${name}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops
      .map((color, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${color}"/>`)
      .join('')}</linearGradient>`

  const defs = [
    linear('metal', art.metal),
    linear('robe', art.robe, 1, 0),
    linear('cape', art.cape),
    linear('hair', hairShades),
    linear('feather', ['#ffffff', art.paper, art.light], 1, 0),
    `<radialGradient id="${id}-gem" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${art.gem[0]}"/>
      <stop offset=".4" stop-color="${art.gem[1]}"/><stop offset="1" stop-color="${art.gem[2]}"/></radialGradient>`,
  ].join('')

  // Suit symbol centred on x, y. Outline first, so the club's inner joins stay hidden.
  const suitAt: Kit['suitAt'] = (x, y, size, color = fill('gem'), outline = 5) => {
    const k = size / 100
    const place = `transform="translate(${x - size / 2} ${y - size / 2}) scale(${k})"`
    const d = SUIT_PATHS[suit]
    return `${outline ? `<path d="${d}" ${place} fill="${art.ink}" stroke="${art.ink}" stroke-width="${(outline * 2) / k}" stroke-linejoin="round"/>` : ''}
      <path d="${d}" ${place} fill="${color}" stroke="none"/>`
  }
  // Shape with an ink outline and a metal trim
  const trimmed = (d: string, color: string) =>
    `<path d="${d}" fill="none" stroke="${art.ink}" stroke-width="18" stroke-linejoin="round"/>
     <path d="${d}" fill="${color}" stroke="${fill('metal')}" stroke-width="9" stroke-linejoin="round"/>`
  const inked = (markup: string) =>
    `<g stroke="${art.ink}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round">${markup}</g>`

  return {
    rank,
    suit,
    art,
    fill,
    defs,
    suitAt,
    trimmed,
    inked,
    metal: fill('metal'),
    robe: fill('robe'),
    hair: fill('hair'),
    hairLine: hairShades[2],
  }
}

/* ---------- What the raised hand holds: the suit in its element ---------- */

const orbs: Record<SuitName, Draw> = {
  heart: ({ suitAt, inked }) => {
    const flame =
      'M800 446C738 436 708 382 726 326C735 344 746 352 756 350C738 298 768 256 790 214C793 250 808 264 820 278C828 260 828 244 822 226C862 264 886 318 872 366C880 360 886 350 888 338C898 398 866 442 800 446Z'
    return inked(`<path d="${flame}" fill="#ff5a1f"/>
      <path d="${flame}" fill="#ffb52e" stroke="none" transform="translate(800 440) scale(.86) translate(-800 -440)"/>
      <path d="${flame}" fill="#ffe27a" stroke="none" transform="translate(800 440) scale(.68) translate(-800 -440)"/>
      ${suitAt(802, 372, 92)}`)
  },
  spade: ({ suitAt, inked, metal }) => {
    const star = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2
      const r = i % 2 ? 74 : i % 4 ? 104 : 130
      return `${(800 + Math.cos(a) * r).toFixed(1)},${(332 + Math.sin(a) * r).toFixed(1)}`
    }).join(' ')
    return inked(`<polygon points="${star}" fill="#8a5cff"/>
      <circle cx="800" cy="332" r="76" fill="#120a35"/>
      <path d="M842 278A68 68 0 1 0 842 386A54 54 0 1 1 842 278Z" fill="${metal}" stroke-width="4"/>
      ${suitAt(812, 332, 74)}`)
  },
  diamond: ({ suitAt, inked }) =>
    inked(`
      <path d="M752 440L700 372L716 300L752 330L772 420Z" fill="#5cc8f0"/><path d="M752 440L716 300L752 330Z" fill="#b9efff" stroke="none"/>
      <path d="M848 440L900 372L884 300L848 330L828 420Z" fill="#2f9fd6"/><path d="M848 440L884 300L848 330Z" fill="#8fdcf8" stroke="none"/>
      <path d="M800 206L850 268V392L800 448L750 392V268Z" fill="#7fdcfa"/>
      <path d="M800 206L850 268L826 286L800 262Z" fill="#d9f8ff" stroke="none"/><path d="M750 268L774 286V384L800 448L750 392Z" fill="#c4f2ff" stroke="none"/>
      <path d="M850 268L826 286V384L800 448L850 392Z" fill="#3fb1e2" stroke="none"/>
      ${suitAt(800, 334, 88)}`),
  club: ({ suitAt, inked, metal }) =>
    inked(`${Array.from(
      { length: 9 },
      (_, i) => `
      <g transform="rotate(${i * 40} 800 336)"><path d="M800 270C766 250 768 214 800 190C832 214 834 250 800 270Z" fill="${i % 2 ? '#7fd65a' : '#35a853'}"/>
      <path d="M800 262V212" stroke-width="3"/></g>`,
    ).join('')}
      <circle cx="800" cy="336" r="70" fill="#0d4a28"/><circle cx="800" cy="336" r="60" fill="none" stroke="${metal}" stroke-width="7"/>
      ${suitAt(800, 336, 82)}`),
}

/* ---------- Weapons, gripped at 235, 505 ---------- */

const kingWeapons: Record<SuitName, Draw> = {
  heart: ({ metal, suitAt }) => `
    <path d="M219 442V112L235 48L251 112V442Z" fill="${STEEL[0]}"/><path d="M235 48L251 112V442H235Z" fill="${STEEL[1]}" stroke="none"/>
    <path d="M235 130V420" stroke="${STEEL[2]}" stroke-width="4"/>
    <rect x="225" y="455" width="20" height="96" fill="#8e0b22"/>
    <path d="M160 436C190 446 210 430 235 430C260 430 280 446 310 436V460C280 462 262 456 235 462C208 456 190 462 160 460Z" fill="${metal}"/>
    <circle cx="158" cy="448" r="13" fill="${metal}"/><circle cx="312" cy="448" r="13" fill="${metal}"/>
    ${suitAt(235, 446, 28)}${suitAt(235, 570, 48, metal)}`,
  spade: ({ metal, suitAt }) => `
    <path d="M200 436L190 170L212 150L204 118L235 34L266 118L258 150L280 170L270 436Z" fill="#4b4678"/>
    <path d="M235 34L266 118L258 150L280 170L270 436H235Z" fill="#272246" stroke="none"/>
    <path d="M235 110V410" stroke="#b79bff" stroke-width="8"/>
    <rect x="224" y="455" width="22" height="100" fill="#1d1648"/>
    <path d="M140 408C160 440 200 432 235 432C270 432 310 440 330 408C332 452 296 470 235 468C174 470 138 452 140 408Z" fill="${metal}"/>
    ${suitAt(235, 448, 38)}${suitAt(235, 578, 52, metal)}`,
  diamond: ({ metal, suitAt }) => `
    <rect x="226" y="60" width="18" height="560" fill="#6b4a22"/>
    <path d="M244 118C286 104 318 84 334 56C366 128 366 208 334 280C318 252 286 232 244 218Z" fill="${STEEL[0]}"/>
    <path d="M334 56C366 128 366 208 334 280C346 208 346 128 334 56Z" fill="#7fdcfa" stroke="none"/>
    <path d="M226 118C184 104 152 84 136 56C104 128 104 208 136 280C152 252 184 232 226 218Z" fill="${STEEL[1]}"/>
    <path d="M235 20L252 62H218Z" fill="${metal}"/><rect x="216" y="104" width="38" height="128" rx="8" fill="${metal}"/>
    ${suitAt(235, 168, 50)}${suitAt(235, 630, 46, metal)}`,
  club: ({ metal, suitAt }) => `
    <rect x="225" y="170" width="20" height="440" fill="#5b3a1c"/>
    ${[-60, -20, 20, 60].map((a) => `<path d="M235 118L222 60L235 8L248 60Z" fill="${STEEL[0]}" transform="rotate(${a} 235 118)"/>`).join('')}
    ${suitAt(235, 118, 150, metal)}
    <circle cx="235" cy="86" r="11" fill="#fff" stroke-width="4"/><circle cx="200" cy="130" r="11" fill="#fff" stroke-width="4"/><circle cx="270" cy="130" r="11" fill="#fff" stroke-width="4"/>
    <rect x="212" y="192" width="46" height="22" rx="6" fill="${metal}"/>${suitAt(235, 616, 46, metal)}`,
}

const sceptre: Draw = ({ metal, suitAt, art }) => `
  <rect x="227" y="176" width="16" height="470" rx="8" fill="${metal}"/>
  <path d="M176 150C150 96 190 40 235 40C280 40 320 96 294 150C284 176 262 186 235 188C208 186 186 176 176 150Z" fill="${art.cape[0]}"/>
  <path d="M176 150C150 96 190 40 235 40C280 40 320 96 294 150C284 176 262 186 235 188C208 186 186 176 176 150Z" fill="none" stroke="${metal}" stroke-width="10"/>
  ${suitAt(235, 112, 86)}
  <path d="M235 4L246 32H224Z" fill="${metal}"/>
  <path d="M190 190C210 206 260 206 280 190C276 220 256 232 235 232C214 232 194 220 190 190Z" fill="${metal}"/>
  <rect x="220" y="300" width="30" height="14" rx="5" fill="${metal}"/><circle cx="235" cy="652" r="15" fill="${metal}"/>`

const lance: Draw = ({ metal, suitAt, art, robe }) => `
  <path d="M246 186C300 168 330 214 398 192C374 216 374 240 400 270C330 280 300 240 246 262Z" fill="${robe}"/>
  ${suitAt(306, 226, 38, art.paper, 3)}
  <rect x="227" y="140" width="16" height="780" fill="${art.cape[1]}"/>
  <path d="M235 6L272 96L250 152H220L198 96Z" fill="${STEEL[0]}"/><path d="M235 6L272 96L250 152H235Z" fill="${STEEL[1]}" stroke="none"/>
  ${suitAt(235, 98, 36)}
  <path d="M200 150C215 162 255 162 270 150L262 178H208Z" fill="${metal}"/><rect x="220" y="262" width="30" height="14" rx="5" fill="${metal}"/>`

/* ---------- Arms: left hand grips the weapon, right hand lifts the orb ---------- */

const arms = ({ art, robe }: Kit, glove: string, cuff: string, puffs = false) => {
  const sleeve = `<path d="M345 460C296 496 256 562 242 624C240 664 280 676 306 652C340 620 376 574 400 520Z" fill="${robe}"/>
    <path d="M322 512C296 548 280 590 274 628" stroke="${art.robe[2]}" fill="none"/>
    ${
      puffs
        ? `<path d="M402 446C352 424 300 452 296 506C300 552 356 566 398 530Z" fill="${robe}"/>
      <path d="M340 446C326 474 324 514 340 546M372 440C362 470 362 510 374 542" stroke="${art.light}" stroke-width="5" fill="none"/>`
        : ''
    }`
  return `<g>${sleeve}
      <path d="M246 652C220 616 208 574 204 540L264 528C274 562 294 592 312 616C312 652 274 676 246 652Z" fill="${glove}"/>
      <path d="M214 584C236 588 258 582 280 570M228 622C250 624 274 614 296 598" fill="none" stroke-width="4"/>
      <path d="M204 482C202 466 214 460 232 460C254 460 268 466 268 482V520C266 536 252 542 234 542C214 542 204 534 204 520Z" fill="${glove}"/>
      <path d="M206 482H266M206 502H266M206 522H264" fill="none" stroke-width="4"/>
      <path d="M198 540C220 552 250 550 272 534L276 556C250 572 220 574 200 562Z" fill="${cuff}"/></g>
    <g>${mirror(sleeve)}
      <path d="M734 660C776 634 808 592 826 542L772 520C756 556 728 590 696 616C690 652 710 672 734 660Z" fill="${glove}"/>
      <path d="M718 588C738 600 760 608 786 608M742 556C762 570 786 580 810 580" fill="none" stroke-width="4"/>
      <path d="M770 526C758 502 746 482 736 462C748 452 764 464 777 486C771 464 771 444 780 434C792 438 797 460 801 481C805 460 814 442 825 440C832 454 828 474 822 492C832 476 845 464 855 468C855 492 842 518 826 546Z" fill="${glove}"/>
      <path d="M764 518C784 536 806 546 832 546L824 566C796 566 772 554 754 536Z" fill="${cuff}"/></g>`
}

/* ---------- Faces ---------- */

const eyes = (
  { art, hair }: Kit,
  { lashes = false, brow }: { lashes?: boolean; brow: 'stern' | 'arched' | 'bold' },
) =>
  both(`
  <path d="M452 266C460 250 484 250 492 268C480 277 462 277 452 266Z" fill="#fff" stroke-width="4"/>
  <circle cx="474" cy="265" r="${lashes ? 8 : 6.5}" fill="${art.gem[2]}" stroke="none"/><circle cx="477" cy="262" r="2.4" fill="#fff" stroke="none"/>
  ${lashes ? `<path d="M450 266C458 247 484 246 494 266M452 262L441 254M458 254L450 244" fill="none" stroke-width="5"/>` : ''}
  ${
    brow === 'stern'
      ? `<path d="M442 250C456 230 482 234 496 254L492 262C476 248 458 246 442 250Z" fill="${hair}" stroke-width="4"/>`
      : `<path d="M446 242C458 ${brow === 'arched' ? 226 : 230} 478 ${brow === 'arched' ? 226 : 232} 490 240" fill="none" stroke-width="${brow === 'arched' ? 5 : 7}"/>`
  }`)

const youngFace: Draw = ({ art }) => `
  <path d="M466 360H534V440C520 456 480 456 466 440Z" fill="${art.skin[1]}"/>
  <path d="M434 200H566C574 270 568 326 542 360C526 380 512 390 500 390C488 390 474 380 458 360C432 326 426 270 434 200Z" fill="${art.skin[0]}"/>
  <path d="M530 206H564C572 270 566 324 540 358C526 376 512 386 500 388C526 350 536 280 530 206Z" fill="${art.skin[1]}" stroke="none" opacity=".55"/>`

/* ---------- Kings ---------- */

const beards: Record<SuitName, string> = {
  heart: 'C468 462 484 490 500 520C516 490 532 462 540 434',
  spade: 'C474 448 488 458 500 458C512 458 526 448 540 434',
  diamond:
    'C460 474 462 504 474 526C486 506 494 482 500 462C506 482 514 506 526 526C538 504 540 474 540 434',
  club: 'C436 474 468 512 500 516C532 512 564 474 540 434',
}
const crowns: Record<SuitName, [shape: string, tips: [x: number, y: number][]]> = {
  heart: [
    'M410 174L386 74L438 122L456 50L486 110L500 34L514 110L544 50L562 122L614 74L590 174C540 194 460 194 410 174Z',
    [
      [386, 70],
      [456, 46],
      [544, 46],
      [614, 70],
    ],
  ],
  spade: [
    'M410 174L380 44L432 124L446 30L484 112L500 8L516 112L554 30L568 124L620 44L590 174C540 194 460 194 410 174Z',
    [],
  ],
  diamond: [
    'M410 174L398 96L430 60L462 100L500 36L538 100L570 60L602 96L590 174C540 194 460 194 410 174Z',
    [
      [398, 92],
      [430, 56],
      [570, 56],
      [602, 92],
    ],
  ],
  club: [
    'M410 174L392 92C416 92 434 108 442 130C444 96 456 72 476 60C486 82 490 100 500 112C510 100 514 82 524 60C544 72 556 96 558 130C566 108 584 92 608 92L590 174C540 194 460 194 410 174Z',
    [
      [392, 88],
      [476, 54],
      [524, 54],
      [608, 88],
    ],
  ],
}

const king = (kit: Kit): Layer[] => {
  const { suit, art, fill, metal, robe, hair, hairLine, suitAt, trimmed, inked } = kit
  const lock = `<path d="M446 190C392 196 366 240 376 292C340 308 334 356 362 380C330 408 350 456 392 452C396 474 440 470 452 430C462 380 458 260 446 190Z" fill="${hair}"/>
    <path d="M420 230C398 262 404 300 414 322C386 334 382 362 398 384C378 404 388 426 408 428" fill="none" stroke="${hairLine}" stroke-width="5"/>`
  const [crown, tips] = crowns[suit]
  return [
    [
      'cape',
      `${trimmed('M400 420C290 440 215 540 165 680C130 780 80 850 20 900C80 905 120 895 150 880C140 930 120 960 95 990C170 985 225 950 255 915C260 950 255 975 245 1000H755C745 975 740 950 745 915C775 950 830 985 905 990C880 960 860 930 850 880C880 895 920 905 980 900C920 850 870 780 835 680C785 540 710 440 600 420Z', fill('cape'))}
      <g fill="none" stroke-linecap="round" opacity=".5">${both(`<path d="M340 500C280 610 250 750 160 850M370 560C330 690 320 800 268 900" stroke="${art.ink}" stroke-width="10"/>
      <path d="M300 505C240 600 210 720 130 830" stroke="${art.light}" stroke-width="5"/>`)}</g>`,
    ],
    ['weapon', inked(kingWeapons[suit](kit))],
    [
      'body',
      inked(`
      <path d="M418 660H582C612 760 648 880 672 1000H328C352 880 388 760 418 660Z" fill="${robe}"/>
      <path d="M400 760C388 840 376 920 368 1000M600 760C612 840 624 920 632 1000" fill="none" stroke="${art.robe[2]}"/>
      <path d="M460 670H540L564 1000H436Z" fill="${metal}"/>
      ${suitAt(500, 768, 44, art.robe[1], 3)}${suitAt(500, 846, 50, art.robe[1], 3)}${suitAt(500, 930, 56, art.robe[1], 3)}
      <path d="M370 450C430 425 570 425 630 450C622 540 602 610 586 672H414C398 610 378 540 370 450Z" fill="${robe}"/>
      <path d="M452 440H548L540 672H460Z" fill="${metal}"/><path d="M474 600L500 574L526 600L500 626Z" fill="${art.robe[2]}"/>
      <path d="M424 560C430 600 438 630 444 650M576 560C570 600 562 630 556 650" fill="none" stroke="${metal}" stroke-width="7"/>
      <path d="M406 648C460 670 540 670 594 648L600 690C540 714 460 714 400 690Z" fill="${metal}"/>${suitAt(500, 684, 52)}
      ${arms(kit, metal, art.metal[0])}
      <path d="M500 398C430 398 345 418 306 492C334 540 380 546 410 524C440 546 474 552 500 596C526 552 560 546 590 524C620 546 666 540 694 492C655 418 570 398 500 398Z" fill="${suit === 'spade' ? '#c9cbe0' : '#f8f1e4'}"/>
      <g fill="${art.ink}" stroke="none">${[
        [352, 490, -24],
        [392, 462, -14],
        [420, 500, -6],
        [462, 520, 0],
        [538, 520, 0],
        [580, 500, 6],
        [608, 462, 14],
        [648, 490, 24],
      ]
        .map(
          ([x, y, r]) =>
            `<path d="M0 -13C5 -4 7 4 3 13L0 8L-3 13C-7 4 -5 -4 0 -13Z" transform="translate(${x} ${y}) rotate(${r})"/>`,
        )
        .join('')}</g>`),
    ],
    [
      'head',
      inked(`
      ${trimmed('M385 450C335 380 312 300 326 222C362 280 410 315 445 330H555C590 315 638 280 674 222C688 300 665 380 615 450Z', art.cape[1])}
      ${both(lock)}
      <path d="M434 200H566C574 270 568 322 546 352C530 372 470 372 454 352C432 322 426 270 434 200Z" fill="${art.skin[0]}"/>
      <path d="M500 206H564C572 270 566 322 544 350C532 364 516 368 500 368L514 300L500 250Z" fill="${art.skin[1]}" stroke="none" opacity=".6"/>
      ${eyes(kit, { brow: 'stern' })}
      <path d="M496 256L487 298C493 308 507 308 513 298" fill="none" stroke-width="5" opacity=".6"/>
      <path d="M432 286C426 350 436 402 460 434${beards[suit]}C564 402 574 350 568 286C558 316 542 326 520 322C508 318 492 318 480 322C458 326 442 316 432 286Z" fill="${hair}"/>
      <path d="M460 372C464 398 470 420 478 438M500 362V448M540 372C536 398 530 420 522 438" fill="none" stroke="${hairLine}" stroke-width="5"/>
      <path d="M482 336C492 342 508 342 518 336C512 352 488 352 482 336Z" fill="#7a0a1e" stroke-width="3"/>
      ${both(`<path d="M500 310C484 298 460 306 446 328C436 342 420 340 414 322C406 352 434 370 462 354C482 344 494 334 500 324Z" fill="${hair}"/>`)}
      <path d="M420 176C424 96 576 96 580 176Z" fill="${art.robe[1]}"/>
      <path d="${crown}" fill="${metal}"/><path d="M408 168C460 190 540 190 592 168L584 212C540 232 460 232 416 212Z" fill="${metal}"/>
      ${tips.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${art.metal[0]}"/>`).join('')}
      ${suit === 'spade' ? '' : suitAt(500, 32, 38)}${suitAt(500, 201, 34, undefined, 4)}
      <circle cx="452" cy="197" r="8" fill="#fff" stroke-width="4"/><circle cx="548" cy="197" r="8" fill="#fff" stroke-width="4"/>`),
    ],
    ['orb', orbs[suit](kit)],
  ]
}

/* ---------- Queens ---------- */

const queen = (kit: Kit): Layer[] => {
  const { art, fill, metal, robe, hair, hairLine, suitAt, trimmed, inked } = kit
  const lace = '#fdf6ea'
  return [
    [
      'cape',
      `${trimmed('M420 430C320 450 250 540 215 660C185 770 150 870 70 960C160 965 230 950 280 920C285 955 275 980 262 1000H738C725 980 715 955 720 920C770 950 840 965 930 960C850 870 815 770 785 660C750 540 680 450 580 430Z', fill('cape'))}
      <g fill="none" stroke-linecap="round" opacity=".5">${both(`<path d="M330 540C290 660 270 800 200 910M372 640C346 760 336 860 316 950" stroke="${art.light}" stroke-width="6"/>`)}</g>`,
    ],
    [
      'hair',
      inked(`
      <path d="M440 176C346 190 322 300 334 410C342 500 296 580 318 690C350 684 366 660 376 626C384 664 404 690 430 700H570C596 690 616 664 624 626C634 660 650 684 682 690C704 580 658 500 666 410C678 300 654 190 560 176Z" fill="${hair}"/>
      ${both(`<path d="M372 260C352 340 366 420 352 500C342 560 330 610 336 664M400 330C384 420 398 520 388 610" fill="none" stroke="${hairLine}" stroke-width="5"/>`)}`),
    ],
    ['weapon', inked(sceptre(kit))],
    [
      'body',
      inked(`
      <path d="M444 636H556C610 720 680 860 720 1000H280C320 860 390 720 444 636Z" fill="${robe}"/>
      ${both(`<path d="M430 690C394 780 366 890 350 1000" fill="none" stroke="${art.robe[2]}"/><path d="M412 700C370 790 334 890 312 1000" fill="none" stroke="${art.light}" stroke-width="4"/>`)}
      <path d="M470 640H530C545 760 565 880 582 1000H418C435 880 455 760 470 640Z" fill="${lace}"/>
      ${suitAt(500, 730, 38, art.robe[1], 3)}${suitAt(500, 806, 46, art.robe[1], 3)}${suitAt(500, 892, 54, art.robe[1], 3)}
      <path d="M404 442C440 424 560 424 596 442C602 520 576 590 558 640H442C424 590 398 520 404 442Z" fill="${robe}"/>
      <path d="M464 430H536L520 640H480Z" fill="${lace}"/>
      <path d="M470 520L528 546M530 520L472 546M474 566L524 590M526 566L476 590" stroke="${metal}" stroke-width="6" fill="none"/>
      <path d="M438 618C470 636 530 636 562 618L570 658C530 676 470 676 430 658Z" fill="${metal}"/>${suitAt(500, 648, 44)}
      ${arms(kit, lace, metal, true)}
      <path d="M418 440C450 470 550 470 582 440C576 486 540 506 500 510C460 506 424 486 418 440Z" fill="${metal}"/>${suitAt(500, 494, 46)}`),
    ],
    [
      'head',
      inked(`
      <path d="M398 452C330 412 290 340 298 262C322 276 338 292 350 320C372 346 400 368 430 386H570C600 368 628 346 650 320C662 292 678 276 702 262C710 340 670 412 602 452Z" fill="${lace}"/>
      ${both(`<path d="M430 400L320 300M418 424L308 340M412 444L326 390" fill="none" stroke="${art.light}" stroke-width="4"/>`)}
      ${youngFace(kit)}
      <path d="M464 408C486 420 514 420 536 408V426C514 438 486 438 464 426Z" fill="${metal}" stroke-width="4"/>
      ${both(`<circle cx="456" cy="312" r="15" fill="#e2455f" stroke="none" opacity=".24"/>`)}
      ${eyes(kit, { lashes: true, brow: 'arched' })}
      <path d="M497 270L491 304C496 309 504 309 508 304" fill="none" stroke-width="4" opacity=".6"/>
      <path d="M480 338C488 330 495 331 500 335C505 331 512 330 520 338C510 354 490 354 480 338Z" fill="#c2183c" stroke-width="3"/><path d="M482 339C492 342 508 342 518 339" fill="none" stroke-width="2.5"/>
      <path d="M500 170C436 164 404 208 402 270C398 326 408 356 424 384C432 336 430 286 452 250C468 224 486 210 500 204C514 210 532 224 548 250C570 286 568 336 576 384C592 356 602 326 598 270C596 208 564 164 500 170Z" fill="${hair}"/>
      ${both(`<path d="M480 188C440 204 420 244 416 320" fill="none" stroke="${hairLine}" stroke-width="5"/><g>${suitAt(420, 396, 26, undefined, 3)}</g>`)}
      <path d="M424 188L402 104L446 146L470 74L500 128L530 74L554 146L598 104L576 188C540 206 460 206 424 188Z" fill="${metal}"/>
      ${[
        [402, 100],
        [470, 70],
        [530, 70],
        [598, 100],
      ]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#fff" stroke-width="4"/>`)
        .join('')}
      ${suitAt(500, 166, 42, undefined, 4)}<circle cx="450" cy="174" r="7" fill="#fff" stroke-width="3"/><circle cx="550" cy="174" r="7" fill="#fff" stroke-width="3"/>`),
    ],
    ['orb', orbs[kit.suit](kit)],
  ]
}

/* ---------- Jacks ---------- */

const jack = (kit: Kit): Layer[] => {
  const { art, fill, metal, robe, hair, hairLine, suitAt, trimmed, inked } = kit
  const lace = '#fdf6ea'
  return [
    [
      'cape',
      `${trimmed('M400 430C310 450 236 530 196 640C166 726 160 790 96 856C160 868 220 850 262 816C262 870 246 910 216 950C290 946 350 910 380 860H620C650 910 710 946 784 950C754 910 738 870 738 816C780 850 840 868 904 856C840 790 834 726 804 640C764 530 690 450 600 430Z', fill('cape'))}
      <g fill="none" stroke-linecap="round" opacity=".5">${both(`<path d="M320 530C270 630 256 730 200 810" stroke="${art.light}" stroke-width="6"/>`)}</g>`,
    ],
    ['weapon', inked(lance(kit))],
    [
      'body',
      inked(`
      ${both(`<path d="M414 780H494L488 1000H400Z" fill="${art.cape[0]}"/><path d="M446 820L440 1000" fill="none" stroke="${art.light}" stroke-width="4"/>`)}
      <path d="M408 676H592C622 730 640 790 646 850L604 826L556 858L500 830L444 858L396 826L354 850C360 790 378 730 408 676Z" fill="${robe}"/>
      <path d="M354 850L396 826L444 858L500 830L556 858L604 826L646 850" fill="none" stroke="${metal}" stroke-width="9"/>
      <path d="M376 450C430 425 570 425 624 450C616 540 598 610 582 680H418C402 610 384 540 376 450Z" fill="${robe}"/>
      <path d="M500 440V680" stroke="${art.robe[2]}"/>${[492, 536, 580, 624].map((y) => `<circle cx="500" cy="${y}" r="9" fill="${metal}" stroke-width="4"/>`).join('')}
      ${both(`<path d="M420 470C426 550 438 620 450 664M452 462C456 540 464 610 472 664" fill="none" stroke="${metal}" stroke-width="6"/>`)}
      <path d="M410 654C460 674 540 674 590 654L594 692C540 712 460 712 406 692Z" fill="${metal}"/>${suitAt(500, 686, 46)}
      ${arms(kit, metal, lace, true)}`),
    ],
    [
      'head',
      inked(`
      ${both(`<path d="M444 186C392 198 376 258 384 318C370 354 386 398 420 404C446 392 450 350 442 306Z" fill="${hair}"/><path d="M412 246C400 290 414 330 404 372" fill="none" stroke="${hairLine}" stroke-width="5"/>`)}
      ${youngFace(kit)}
      <path d="M394 436C396 408 420 408 430 420C440 404 462 404 472 418C482 402 518 402 528 418C538 404 560 404 570 420C580 408 604 408 606 436C606 462 582 464 572 452C560 470 538 470 528 456C516 474 484 474 472 456C462 470 440 470 428 452C418 464 394 462 394 436Z" fill="${lace}"/>
      ${eyes(kit, { brow: 'bold' })}
      <path d="M497 266L489 304C495 310 505 310 511 304" fill="none" stroke-width="4" opacity=".6"/>
      <path d="M478 340C494 350 512 348 526 334" fill="none" stroke-width="6"/>
      <path d="M434 250C452 222 474 240 492 228C512 246 540 220 566 250L570 196H430Z" fill="${hair}"/>
      <path d="M596 176C664 150 716 86 704 14C648 26 594 78 572 150Z" fill="${art.light}"/><path d="M584 164C628 128 668 80 700 22" fill="none" stroke-width="4"/>
      <path d="M404 204C372 164 396 96 480 84C574 72 648 118 632 180C626 200 610 212 594 216C540 196 460 194 404 204Z" fill="${robe}"/>
      <path d="M440 116C470 100 530 96 566 110" fill="none" stroke="${art.light}" stroke-width="6"/>
      <path d="M408 190C460 176 540 178 596 200L592 228C540 208 460 206 412 218Z" fill="${metal}"/>${suitAt(566, 196, 46)}`),
    ],
    ['orb', orbs[kit.suit](kit)],
  ]
}

/* ---------- Aces: a winged crest instead of a person ---------- */

const ace = (kit: Kit): Layer[] => {
  const { suit, art, fill, metal, suitAt, inked } = kit
  const feather = 'M0 -16C-70 -52 -210 -62 -340 -20C-220 26 -80 40 0 20Z'
  const wing = inked(`<g transform="translate(410 500)">${[
    [62, 1.12],
    [44, 1.2],
    [26, 1.18],
    [8, 1.06],
    [-10, 0.9],
    [-28, 0.72],
  ]
    .map(
      ([
        angle,
        size,
      ]) => `<g transform="rotate(${angle}) scale(${size})"><path d="${feather}" fill="${fill('feather')}"/>
      <path d="M-30 0C-120 -14 -220 -26 -310 -20" fill="none" stroke="${art.light}" stroke-width="4"/></g>`,
    )
    .join('')}
    ${[
      [50, 0.6],
      [26, 0.62],
      [2, 0.56],
      [-22, 0.46],
    ]
      .map(
        ([angle, size]) =>
          `<path d="${feather}" transform="rotate(${angle}) scale(${size})" fill="${metal}"/>`,
      )
      .join('')}</g>`)
  const crossed = `<g transform="rotate(44 500 500) translate(265 150)">${kingWeapons[suit](kit)}</g>`
  const d = SUIT_PATHS[suit]
  const big = 'transform="translate(290 270) scale(4.2)" stroke-linejoin="round"'
  return [
    [
      'halo',
      `<g fill="none" stroke="${metal}">
      <circle cx="500" cy="480" r="430" stroke-width="5"/><circle cx="500" cy="480" r="404" stroke-width="16" stroke-dasharray="4 38.3"/>
      <circle cx="500" cy="480" r="372" stroke-width="3"/></g>
      ${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45} 500 480)">${inked(suitAt(500, 50, 52, undefined, 4))}</g>`).join('')}`,
    ],
    ['weapon', inked(both(crossed))],
    ['wing-left', wing],
    ['wing-right', mirror(wing)],
    [
      'emblem',
      `<path d="${d}" ${big} fill="${art.ink}" stroke="${art.ink}" stroke-width="12"/>
      <path d="${d}" ${big} fill="${metal}" stroke="${metal}" stroke-width="7.5"/>
      <path d="${d}" ${big} fill="${art.ink}" stroke="${art.ink}" stroke-width="1.6"/>
      <path d="${d}" ${big} fill="${fill('gem')}"/>
      <g opacity=".9">${inked(suitAt(500, suit === 'spade' ? 520 : 480, 150, metal, 5))}${suitAt(500, suit === 'spade' ? 520 : 480, 96, fill('robe'), 0)}</g>`,
    ],
    [
      'crown',
      inked(`<g transform="translate(0 ${suit === 'heart' ? 150 : 104})">
      <path d="${crowns.heart[0]}" fill="${metal}"/><path d="M408 168C460 190 540 190 592 168L584 212C540 232 460 232 416 212Z" fill="${metal}"/>
      ${crowns.heart[1].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${art.metal[0]}"/>`).join('')}${suitAt(500, 201, 34, undefined, 4)}</g>`),
    ],
  ]
}

/* ---------- Public: sprite definitions and the figure for the cut-in ---------- */

const builders: Record<FigureRank, (kit: Kit) => Layer[]> = { K: king, Q: queen, J: jack, A: ace }

/** The rank a card has a figure for, or null for the number cards. */
export const figureRank = ({ rank }: Card): FigureRank | null =>
  rank in builders ? (rank as FigureRank) : null

const LAYERS: Record<FigureRank, readonly string[]> = {
  K: ['cape', 'weapon', 'body', 'head', 'orb'],
  Q: ['cape', 'hair', 'weapon', 'body', 'head', 'orb'],
  J: ['cape', 'weapon', 'body', 'head', 'orb'],
  A: ['halo', 'weapon', 'wing-left', 'wing-right', 'emblem', 'crown'],
}

/** Definitions for one figure. On the page before the figure or its card is shown. */
export const figureDefs = (rank: FigureRank, suit: SuitName) => {
  const kit = makeKit(rank, suit)
  const id = figureId(rank, suit)
  const layers = builders[rank](kit)
  // The halo is the cut-in's alone: on a card it would be a ring of dots.
  const onCard = LAYERS[rank].filter((name) => name !== 'halo')
  return `${kit.defs}${layers.map(([name, markup]) => `<g id="${id}-layer-${name}">${markup}</g>`).join('')}
    <g id="${id}">${onCard.map((name) => `<use href="#${id}-layer-${name}"/>`).join('')}</g>`
}

/** The figure full size, each layer its own element so the cut-in can move it. */
export const figureMarkup = (rank: FigureRank, suit: SuitName) =>
  `<svg viewBox="0 0 1000 1000" aria-hidden="true">${LAYERS[rank]
    .map((name) => `<use data-layer="${name}" href="#${figureId(rank, suit)}-layer-${name}"/>`)
    .join('')}</svg>`
