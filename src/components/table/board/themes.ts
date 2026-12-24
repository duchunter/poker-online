// Everything that changes with the suit at the wibu level: colours, element and
// suit shape.
//
// These are the artwork's own colours, not the interface's, which is why they
// are hexes here and not tokens: a card back or a table finish keeps its
// swatches in config for the same reason. The canvases need plain hex anyway.

import type { Suit } from '@/lib/poker/cards'

export type SuitName = 'heart' | 'diamond' | 'spade' | 'club'
export type FigureRank = 'J' | 'Q' | 'K' | 'A'

export const SUIT_NAMES: Record<Suit, SuitName> = {
  h: 'heart',
  d: 'diamond',
  s: 'spade',
  c: 'club',
}

type Shades = readonly [light: string, middle: string, dark: string]

export interface Fx {
  main: string
  bright: string
  warm: string
  accent: string
  hot: string
  chunk: string
  backdrop: Shades
}

export interface Art {
  ink: string
  robe: Shades
  cape: Shades
  light: string
  metal: Shades
  gem: Shades
  paper: string
  paperLine: string
  skin: readonly [light: string, shade: string]
  hair: Record<'K' | 'Q' | 'J', Shades>
}

// Suit outlines in a 100 x 100 box, shared by the SVG art and the canvas effects.
export const SUIT_PATHS: Record<SuitName, string> = {
  heart:
    'M50 92C20 66 5 50 5 31C5 16 16 7 28 7C38 7 46 13 50 23C54 13 62 7 72 7C84 7 95 16 95 31C95 50 80 66 50 92Z',
  diamond: 'M50 3C60 21 74 37 88 50C74 63 60 79 50 97C40 79 26 63 12 50C26 37 40 21 50 3Z',
  spade:
    'M50 5C62 27 93 42 93 63C93 76 83 83 73 83C65 83 58 79 54 71C55 83 59 90 67 95H33C41 90 45 83 46 71C42 79 35 83 27 83C17 83 7 76 7 63C7 42 38 27 50 5Z',
  club: 'M29 27a21 21 0 1 0 42 0a21 21 0 1 0-42 0ZM6 58a21 21 0 1 0 42 0a21 21 0 1 0-42 0ZM52 58a21 21 0 1 0 42 0a21 21 0 1 0-42 0ZM38 50a12 12 0 1 0 24 0a12 12 0 1 0-24 0ZM46 50C47 75 42 89 32 95H68C58 89 53 75 54 50Z',
}

// fx: effect colours. art: costume colours, each gradient as [light, middle, dark].
export const themes: Record<SuitName, { fx: Fx; art: Art }> = {
  // Fire
  heart: {
    fx: {
      main: '#dc102e',
      bright: '#ff4058',
      warm: '#ff963c',
      accent: '#ffd36b',
      hot: '#fff4d2',
      chunk: '#1c0a0f',
      backdrop: ['#8d1029', '#3b0515', '#0e0106'],
    },
    art: {
      ink: '#2a0610',
      robe: ['#e0203f', '#c8102e', '#80091f'],
      cape: ['#7d0a20', '#a50f2b', '#4a0413'],
      light: '#e8415c',
      metal: ['#fff0b8', '#e9b445', '#9a5f14'],
      gem: ['#ff9aa6', '#f0203f', '#8e0b22'],
      paper: '#f6dfae',
      paperLine: '#e3b765',
      skin: ['#f3c8a2', '#cc8f66'],
      hair: {
        K: ['#ffffff', '#efe5d4', '#a8957c'],
        Q: ['#ffe9a6', '#eebf5c', '#a87324'],
        J: ['#a8683c', '#7c4524', '#4a2610'],
      },
    },
  },
  // Shadow and moonlight
  spade: {
    fx: {
      main: '#5b2be0',
      bright: '#9a6bff',
      warm: '#7f8cff',
      accent: '#cfd8ff',
      hot: '#f2eeff',
      chunk: '#0b0818',
      backdrop: ['#3a2394', '#160c48', '#04020f'],
    },
    art: {
      ink: '#0c0824',
      robe: ['#5a4cc4', '#3b2f94', '#1c1552'],
      cape: ['#1d1648', '#30257a', '#0b0720'],
      light: '#8f7df0',
      metal: ['#ffffff', '#b9c2da', '#5f6a8c'],
      gem: ['#d8c9ff', '#7a4df0', '#2c1478'],
      paper: '#dedaf3',
      paperLine: '#b7afe0',
      skin: ['#c08e6a', '#8f6044'],
      hair: {
        K: ['#5b5674', '#322d4a', '#15112a'],
        Q: ['#4b4566', '#27223d', '#0f0b20'],
        J: ['#e6e8f6', '#b4b8d4', '#6d7196'],
      },
    },
  },
  // Ice and crystal
  diamond: {
    fx: {
      main: '#0a7fd0',
      bright: '#35c8ff',
      warm: '#5ff0e6',
      accent: '#d4f5ff',
      hot: '#f2fdff',
      chunk: '#041624',
      backdrop: ['#1273a8', '#073252', '#010a14'],
    },
    art: {
      ink: '#04192b',
      robe: ['#38b8ea', '#1586c2', '#0a4f7c'],
      cape: ['#0d4f78', '#1778ab', '#062c49'],
      light: '#7fe0ff',
      metal: ['#fff8d8', '#e8c86e', '#94702a'],
      gem: ['#e6fbff', '#45c9f5', '#0b5f96'],
      paper: '#d3edf8',
      paperLine: '#9fd3ea',
      skin: ['#f7d6b8', '#d4a27c'],
      hair: {
        K: ['#ffedb0', '#eec566', '#a8782a'],
        Q: ['#ffffff', '#dcecf6', '#8fb0c6'],
        J: ['#ffe9a6', '#e8b953', '#9c6d22'],
      },
    },
  },
  // Forest
  club: {
    fx: {
      main: '#119046',
      bright: '#3fe07a',
      warm: '#a6e04a',
      accent: '#ffe07a',
      hot: '#f6ffdc',
      chunk: '#06170d',
      backdrop: ['#177443', '#07331e', '#010d07'],
    },
    art: {
      ink: '#04200f',
      robe: ['#34b368', '#1a8347', '#0a4725'],
      cape: ['#0c4a29', '#177040', '#052714'],
      light: '#7fe6a0',
      metal: ['#ffe9a8', '#d9a03c', '#855013'],
      gem: ['#d2ffd9', '#35c26a', '#0c5a2c'],
      paper: '#e0efcf',
      paperLine: '#b5d498',
      skin: ['#a06a48', '#70432c'],
      hair: {
        K: ['#e09a60', '#ad5c2e', '#6a2f14'],
        Q: ['#a35a34', '#74391d', '#42190a'],
        J: ['#f0a052', '#c86f28', '#7c3c10'],
      },
    },
  },
}
