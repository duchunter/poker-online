import test from 'ava'
import { standings } from '@/lib/multiplayer/standings'

const seat = (id: string, stack: number, place: number | null = null) => ({ id, stack, place })

test('players still in rank by chips, biggest first', (t) => {
  const rows = standings([seat('a', 500), seat('b', 1500), seat('c', 1000)])
  t.deepEqual(
    rows.map((r) => [r.id, r.rank]),
    [
      ['b', 1],
      ['c', 2],
      ['a', 3],
    ],
  )
  t.is(rows[0].share, 0.5)
  t.true(rows.every((r) => !r.out && !r.tied))
})

test('level stacks share a rank and the next rank is skipped', (t) => {
  const rows = standings([seat('a', 800), seat('b', 800), seat('c', 400)])
  t.deepEqual(
    rows.map((r) => [r.id, r.rank, r.tied]),
    [
      ['a', 1, true],
      ['b', 1, true],
      ['c', 3, false],
    ],
  )
})

test('players out go below everybody still in, by their place', (t) => {
  const rows = standings([seat('a', 0, 4), seat('b', 2000), seat('c', 0, 3), seat('d', 1000)])
  t.deepEqual(
    rows.map((r) => [r.id, r.rank, r.out]),
    [
      ['b', 1, false],
      ['d', 2, false],
      ['c', 3, true],
      ['a', 4, true],
    ],
  )
  t.is(rows[2].chips, 0)
  t.is(rows[2].share, 0)
})

test('live chips override the seats', (t) => {
  const rows = standings([seat('a', 1000), seat('b', 1000)], { a: 1500, b: 500 })
  t.deepEqual(
    rows.map((r) => [r.id, r.chips]),
    [
      ['a', 1500],
      ['b', 500],
    ],
  )
})

test('a split finish shows as tied', (t) => {
  const rows = standings([seat('a', 0, 1), seat('b', 0, 1), seat('c', 0, 3)])
  t.deepEqual(
    rows.map((r) => [r.id, r.rank, r.tied]),
    [
      ['a', 1, true],
      ['b', 1, true],
      ['c', 3, false],
    ],
  )
})

test('somebody removed keeps their place and shows the chips they went with', (t) => {
  const rows = standings([
    { id: 'a', stack: 0, place: 3, leftWith: 2400 },
    seat('b', 1000),
    seat('c', 0, 4),
    seat('d', 600),
  ])
  t.deepEqual(
    rows.map((r) => [r.id, r.rank, r.out, r.leftWith]),
    [
      ['b', 1, false, null],
      ['d', 2, false, null],
      ['a', 3, true, 2400],
      ['c', 4, true, null],
    ],
  )
  // Their chips are a record, not chips in play.
  t.is(rows[2].chips, 0)
  t.is(rows[0].share + rows[1].share, 1)
})
