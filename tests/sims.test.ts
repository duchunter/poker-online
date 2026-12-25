import { readFileSync } from 'node:fs'
import test from 'ava'
import { scoreDecisions } from '@/lib/coach'
import { applyAction, startHand } from '@/lib/poker/engine'
import { mulberry32 } from '@/lib/poker/cards'
import { answer } from '@/lib/sims/answer'
import { ask } from '@/lib/sims/ask'
import type { HandRecord } from '@/store/game'

const deal = () =>
  startHand({
    seats: ['you', 'a', 'b'].map((id) => ({ id, name: id, stack: 100 })),
    buttonIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    rng: mulberry32(4),
  })

test('a hand survives the trip to a worker', (t) => {
  // What `postMessage` does to it. A function on the state would throw here.
  const hand = applyAction(deal(), { type: 'call' })
  t.deepEqual(structuredClone(hand), hand)
})

test('without a worker the page still gets its odds', async (t) => {
  const asked = ask({ kind: 'odds', hand: deal(), playerId: 'you' })
  t.is(asked.peek(), undefined, 'answered before the page could draw')
  const odds = await new Promise<number | null>((resolve) => asked.whenIn(resolve))
  t.true(odds !== null && odds > 0 && odds < 1)
  t.is(asked.peek(), odds)
  const late: (number | null)[] = []
  asked.whenIn((value) => late.push(value))
  t.deepEqual(late, [odds], 'a listener that comes after the answer is told at once')
})

test('a finished hand scores the same wherever it is scored', (t) => {
  const { players } = deal()
  const record = {
    handNo: 3,
    smallBlind: 1,
    bigBlind: 2,
    community: [],
    events: [
      {
        kind: 'action',
        playerId: 'you',
        playerName: 'you',
        type: 'call',
        amount: 10,
        decision: { toCall: 10, pot: 20, opponents: 1, selectivity: [0.3], board: [] },
      },
    ],
    reveals: [{ playerId: 'you', playerName: 'you', cards: players[0].hole }],
    seats: [],
    summary: '',
    heroDelta: 0,
  } as unknown as HandRecord
  const here = scoreDecisions(record, { max: 8 })
  t.is(here.length, 1)
  t.deepEqual(answer({ kind: 'scores', record: structuredClone(record), max: 8 }), here)
})

// The landing is the one moment the table is still shaking, so the turn it hands
// over must not be worked out on the spot.
test('the store never works the odds out on the page', (t) => {
  const store = readFileSync(new URL('../src/store/game.ts', import.meta.url), 'utf-8')
  t.notRegex(store, /estimateEquity|heroEquity\(/)
  t.regex(store, /boardHeld: true[^\n]*\n\s*thinkAhead\(hand\)/)
})
