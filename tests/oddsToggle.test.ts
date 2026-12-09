import { readFileSync } from 'node:fs'
import test from 'ava'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf-8')

/**
 * Whatever decides whether the win % shows has to reach every `HeroPanel` at a
 * live table: the room table once rendered one without `hideOdds`, so rooms
 * showed the win % to a player who had switched it off (pip-web#229). The
 * review is left out on purpose: reading the odds back is what it is for.
 *
 * Single-player follows the profile's "Win odds" setting. Multiplayer tables
 * hide it unless switched on from the console (`pip.showOdds()`, 2026-12-04,
 * `src/store/roomOdds.ts`), so the profile setting doesn't reach them.
 */
const LIVE_TABLES: [path: string, source: RegExp][] = [
  ['src/components/table/Table.tsx', /const showOdds = useProfile\(\(s\) => s\.showOdds\)/],
  ['src/components/room/RoomTable.tsx', /const showOdds = useRoomOdds\(\(s\) => s\.show\)/],
]

for (const [path, source] of LIVE_TABLES) {
  test(`every HeroPanel in ${path} honours the odds setting`, (t) => {
    const src = read(path)
    t.regex(src, source)
    const panels = src.split('<HeroPanel').slice(1)
    t.true(panels.length > 0)
    for (const panel of panels) {
      const props = panel.slice(0, panel.indexOf('/>'))
      t.true(props.includes('hideOdds={!showOdds}'), props)
    }
  })
}

test('the win % is hidden at multiplayer tables until switched on', (t) => {
  t.regex(read('src/store/roomOdds.ts'), /show: false,/)
})
