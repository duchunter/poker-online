import test from 'ava'
import { cardFromString } from '@/lib/poker/cards'
import { applyAction, startHand, type HandState, type SeatConfig } from '@/lib/poker/engine'
import { asLanded, markFor, showdownCards } from '@/lib/poker/showdown'
import { makeDeck } from './helpers'

const seats = (): SeatConfig[] => [
  { id: 'P0', name: 'Zero', stack: 200 },
  { id: 'P1', name: 'One', stack: 200 },
]

/** Heads-up, checked down to the river. Hole cards alternate P0, P1, P0, P1; then the board. */
function checkedDown(order: string[]): HandState {
  let s = startHand({
    seats: seats(),
    buttonIndex: 0,
    smallBlind: 5,
    bigBlind: 10,
    deck: makeDeck(order),
  })
  s = applyAction(s, { type: 'call' })
  for (let i = 0; i < 7; i++) s = applyAction(s, { type: 'check' })
  return s
}

const keys = (set: ReadonlySet<string> | undefined) => [...(set ?? [])].sort()

test('a hand seen before its river is down has no winner and nobody paid', (t) => {
  const s = checkedDown(['Ah', 'Kh', 'Ad', 'Kd', '2c', '7s', 'Ts', 'Jc', '3d'])
  t.deepEqual(
    s.players.map((p) => p.stack),
    [210, 190],
  )
  const seen = asLanded(s, 3)
  t.is(seen.community.length, 3)
  t.is(seen.result, null)
  t.is(showdownCards(seen), null)
  t.deepEqual(
    seen.players.map((p) => p.stack),
    [190, 190],
  )
  // The hand itself is untouched.
  t.is(s.community.length, 5)
  t.is(s.players[0].stack, 210)
})

test('marks the winner’s five and leaves the rest of the showdown out', (t) => {
  // P0 AhAd vs P1 KhKd on 2c 7s Ts Jc 3d: aces with J T 7 kickers.
  const s = checkedDown(['Ah', 'Kh', 'Ad', 'Kd', '2c', '7s', 'Ts', 'Jc', '3d'])
  const marks = showdownCards(s)
  t.deepEqual(keys(marks?.winning), ['7s', 'Ad', 'Ah', 'Jc', 'Ts'])
  t.is(marks?.inPlay.size, 9)
  t.is(markFor(marks, cardFromString('Ah')), 'win')
  t.is(markFor(marks, cardFromString('Kh')), 'lose')
  t.is(markFor(marks, cardFromString('2c')), 'lose')
  // A card nobody showed is nobody's business.
  t.is(markFor(marks, cardFromString('9h')), null)
})

test('a split pot marks every winner’s five', (t) => {
  // Both play the broadway board.
  const s = checkedDown(['2c', '4c', '3d', '5d', 'Ts', 'Js', 'Qh', 'Kd', 'Ac'])
  const marks = showdownCards(s)
  t.deepEqual(keys(marks?.winning), ['Ac', 'Js', 'Kd', 'Qh', 'Ts'])
  t.is(markFor(marks, cardFromString('2c')), 'lose')
})

test('a split with different kickers unions both hands', (t) => {
  // Same straight from different hole cards: P0 9-8 makes Q-high, P1 9-x too.
  // P0 9c8c, P1 9d8d on Ts Js Qh 2h 3s → both Q-J-T-9-8.
  const s = checkedDown(['9c', '9d', '8c', '8d', 'Ts', 'Js', 'Qh', '2h', '3s'])
  const marks = showdownCards(s)
  t.deepEqual(keys(marks?.winning), ['8c', '8d', '9c', '9d', 'Js', 'Qh', 'Ts'])
})

test('no showdown, nothing to mark', (t) => {
  const s0 = startHand({ seats: seats(), buttonIndex: 0, smallBlind: 5, bigBlind: 10 })
  t.is(showdownCards(applyAction(s0, { type: 'fold' })), null)
  t.is(showdownCards(s0), null)
  t.is(markFor(null, cardFromString('Ah')), null)
})

test('a folded player’s cards are not part of it', (t) => {
  const three: SeatConfig[] = [...seats(), { id: 'P2', name: 'Two', stack: 200 }]
  // Deal order P0 P1 P2 P0 P1 P2, then the board.
  const deck = makeDeck(['Ah', 'Kh', 'Qh', 'Ad', 'Kd', 'Qd', '2c', '7s', 'Ts', 'Jc', '3d'])
  let s = startHand({ seats: three, buttonIndex: 0, smallBlind: 5, bigBlind: 10, deck })
  s = applyAction(s, { type: 'fold' }) // P0 (UTG = button three-handed) folds
  s = applyAction(s, { type: 'call' }) // P1 SB completes
  for (let i = 0; i < 7; i++) s = applyAction(s, { type: 'check' })
  const marks = showdownCards(s)
  t.truthy(marks)
  t.is(markFor(marks, cardFromString('Ah')), null)
  t.is(markFor(marks, cardFromString('Kh')), 'win')
  t.is(markFor(marks, cardFromString('Qh')), 'lose')
})
