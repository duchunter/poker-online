import test from 'ava'
import {
  BEATS,
  dealMs,
  type Entrance,
  planDeal,
  roomDealBudgetMs,
  SUMMON_SPEED,
} from '../src/lib/boardAnimation'
import type { Card } from '../src/lib/poker/cards'

const cards = (text: string): Card[] =>
  text.split(' ').map((c) => ({ rank: c[0], suit: c[1] }) as Card)
const count = (entrances: Entrance[], kind: Entrance) => entrances.filter((e) => e === kind).length

test('with no budget every jack or better is summoned and the rest drop', (t) => {
  t.deepEqual(planDeal(cards('Kh 7d Ac Ts Jd'), 'wibu'), [
    'summon',
    'drop',
    'summon',
    'drop',
    'summon',
  ])
  t.deepEqual(planDeal([], 'wibu'), [])
})

test('dramatic slams what wibu summons, and never summons', (t) => {
  const deal = cards('Kh 7d Ac Ts Jd')
  t.deepEqual(planDeal(deal, 'dramatic'), ['slam', 'drop', 'slam', 'drop', 'slam'])
  t.true(dealMs(['slam']) < 1000)
  // The biggest flop there is, which a ladder table waits for on every street.
  t.true(dealMs(planDeal(cards('Kh Qd As'), 'dramatic')) < 2600)
})

test('the lowest summons are given up first', (t) => {
  const deal = cards('Kh Jd Ac')
  const two = dealMs(['summon', 'quick', 'summon'])
  t.deepEqual(planDeal(deal, 'wibu', two), ['summon', 'quick', 'summon'])
  t.deepEqual(planDeal(deal, 'wibu', two - 1), ['drop', 'drop', 'summon'])
})

test('of two cards alike, the later one keeps its summon', (t) => {
  t.deepEqual(planDeal(cards('Kh 2d Ks'), 'wibu', 4000), ['drop', 'drop', 'summon'])
})

test('a plan always fits its budget, or is the quickest there is', (t) => {
  const deals = ['Ah Kh Qh Jh As', '2h 3h 4h 5h 6h', 'Kh 2c 7d Qs 9h', 'As', 'Jd Qd']
  for (const text of deals) {
    const deal = cards(text)
    for (let budget = 0; budget <= 16_000; budget += 250) {
      for (const level of ['dramatic', 'wibu'] as const) {
        const plan = planDeal(deal, level, budget)
        t.is(plan.length, deal.length)
        t.true(dealMs(plan) <= budget || plan.every((e) => e === 'quick'), `${text} at ${budget}`)
      }
    }
  }
})

test('more time never means fewer summons', (t) => {
  const deal = cards('Ah Kh 5c Jh As')
  let before = 0
  for (let budget = 0; budget <= 16_000; budget += 100) {
    const now = count(planDeal(deal, 'wibu', budget), 'summon')
    t.true(now >= before, `at ${budget}`)
    before = now
  }
  t.is(before, 4)
})

test('the default room pause fits one summon in a five-card run-out', (t) => {
  // A fifth of a second for the view to arrive.
  const budget = roomDealBudgetMs({ settled: true, untilNextHandMs: 4800, turnMs: 30_000 })
  for (const text of ['Kh 2c 7d Qs 9h', '2c Kh 7d 9s 3h', '2c 3d 7d 9s Ah']) {
    t.is(count(planDeal(cards(text), 'wibu', budget), 'summon'), 1, text)
  }
})

test('a turn keeps two thirds of its clock', (t) => {
  t.is(roomDealBudgetMs({ settled: false, untilNextHandMs: 900, turnMs: 30_000 }), 10_000)
  // Three summons fit a 30s clock; a 15s one has room for one.
  t.is(count(planDeal(cards('Kh Qd As'), 'wibu', 10_000), 'summon'), 3)
  t.is(count(planDeal(cards('Kh Qd As'), 'wibu', 5_000), 'summon'), 1)
})

test('no next hand is no limit, and an overdue one is no time', (t) => {
  t.is(roomDealBudgetMs({ settled: true, untilNextHandMs: null, turnMs: 30_000 }), null)
  t.is(roomDealBudgetMs({ settled: true, untilNextHandMs: 200, turnMs: 30_000 }), 0)
})

test('beats run in order', (t) => {
  for (const beats of Object.values(BEATS)) {
    const times = Object.values(beats)
    t.deepEqual(
      times,
      [...times].sort((a, b) => a - b),
    )
  }
  t.true(SUMMON_SPEED > 1)
})
