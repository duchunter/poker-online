import test from 'ava'
import { SHOP_ITEMS, SOUVENIRS, TABLE_FINISHES, tableFinishById } from '@/config/shop'
import {
  ALL_COSMETICS,
  SOUND_PACKS,
  avatarRingById,
  cosmeticPurchasable,
  cosmeticUnlocked,
  dealerButtonById,
  soundPackById,
} from '@/config/cosmetics'
import {
  ALL_CARD_BACKS,
  EARNED_BACKS,
  MEMBER_BACKS,
  MEMBER_SHOP_BACKS,
  cardBackPurchasable,
  cardBackUnlocked,
  cardBackById,
  isMemberBack,
} from '@/config/cardBacks'
import { KITCHEN_TABLE, SIDE_TABLES, VENUES, venueById } from '@/config/venues'

test('shop item ids are unique and no price is negative', (t) => {
  t.is(new Set(SHOP_ITEMS.map((i) => i.id)).size, SHOP_ITEMS.length)
  for (const item of SHOP_ITEMS) {
    t.true(item.price >= 0, `${item.id} has price ${item.price}`)
    t.true(Number.isInteger(item.price), `${item.id} has a fractional price`)
    t.truthy(item.name)
  }
})

test('every style in the shop is usable without a purchase', (t) => {
  const none = new Set<string>()
  for (const item of SHOP_ITEMS.filter((item) => item.kind !== 'souvenir')) {
    for (const member of [false, true]) {
      t.true(cosmeticUnlocked(item, none, member), item.id)
      t.false(cosmeticPurchasable(item, none, member), item.id)
    }
  }
})

test('the shop lists every ring, button, sound pack and former member back', (t) => {
  const listed = new Set(SHOP_ITEMS.map((item) => item.id))
  for (const item of [...ALL_COSMETICS, ...MEMBER_BACKS, ...MEMBER_SHOP_BACKS]) {
    t.true(listed.has(item.id), item.id)
  }
})

test('cosmetic ids are unique across every category', (t) => {
  const ids = ALL_COSMETICS.map((c) => c.id)
  t.is(new Set(ids).size, ids.length)
  // And they resolve. A typo'd id in the profile falls back rather than
  // throwing, so the failure this catches is silent by construction.
  t.is(avatarRingById('ring-gilt')?.name, 'Gilt')
  t.is(avatarRingById(null), undefined)
  t.is(avatarRingById('nonsense'), undefined)
  t.is(dealerButtonById('nonsense').id, 'button-house', 'an unknown button is not the free one')
  t.is(soundPackById(undefined).id, 'sound-house')
})

// A pack is a transform of the twelve voices (lib/sound.ts). These bounds are
// not taste, they are audibility: a pitch of 0.2 puts `fold` under 50Hz and a
// gain of 3 makes the table shout, and neither is a thing the shop may sell.
test('sound packs stay inside sane multipliers', (t) => {
  for (const pack of SOUND_PACKS) {
    t.true(pack.pitch >= 0.5 && pack.pitch <= 1.5, `${pack.id} pitch ${pack.pitch}`)
    t.true(pack.gain > 0 && pack.gain <= 1.2, `${pack.id} gain ${pack.gain}`)
    t.true(pack.length >= 0.5 && pack.length <= 2, `${pack.id} length ${pack.length}`)
  }
  // The house pack is the identity, so "what Pip has always sounded like" is
  // literally unchanged rather than approximately unchanged.
  const house = SOUND_PACKS.find((p) => p.id === 'sound-house')!
  t.is(house.pitch, 1)
  t.is(house.gain, 1)
  t.is(house.length, 1)
  t.is(house.timbre, undefined)
})

// A shop back gets its blurb from a lookup keyed by design id, so adding a
// design without adding its line ships an item with an empty subtitle (the
// Lilac back did exactly that). Every item on the shelf says something.
test('every shop item has a blurb', (t) => {
  for (const item of SHOP_ITEMS) {
    t.truthy(item.blurb, `${item.id} has no blurb`)
  }
})

test('every venue-win requirement points at a real venue', (t) => {
  for (const item of SHOP_ITEMS) {
    if (item.requiresVenueWin) {
      t.truthy(venueById(item.requiresVenueWin), `${item.id} requires unknown venue`)
    }
  }
})

test('every table has a souvenir requiring its win — ladder, side tables and the freeroll', (t) => {
  const allVenues = [...VENUES, ...SIDE_TABLES, KITCHEN_TABLE]
  for (const venue of allVenues) {
    const souvenir = SOUVENIRS.find((s) => s.requiresVenueWin === venue.id)
    t.truthy(souvenir, `${venue.id} has no souvenir`)
    t.truthy(souvenir!.name !== venue.id, `${venue.id} souvenir is missing its name`)
    if (venue.buyIn > 0) {
      t.true(souvenir!.price <= venue.buyIn, 'souvenirs cost less than the venue buy-in')
    }
  }
  // Plus exactly one no-win-required absurdity.
  const free = SOUVENIRS.filter((s) => !s.requiresVenueWin)
  t.is(free.length, 1)
  t.is(free[0].id, 'souvenir-goldenpip')
})

test('every card back is usable with an empty profile and cannot be bought', (t) => {
  const none = new Set<string>()
  for (const design of ALL_CARD_BACKS) {
    for (const member of [false, true]) {
      t.true(cardBackUnlocked(design, none, none, member), design.id)
      t.false(cardBackPurchasable(design, none, none, member), design.id)
    }
  }
})

test('only backs from the former member shelves wear the foil', (t) => {
  t.deepEqual(
    ALL_CARD_BACKS.filter(isMemberBack)
      .map((design) => design.id)
      .sort(),
    [...MEMBER_BACKS, ...MEMBER_SHOP_BACKS].map((design) => design.id).sort(),
  )
})

test('card back ids are unique and each earned design names a real venue', (t) => {
  t.is(new Set(ALL_CARD_BACKS.map((d) => d.id)).size, ALL_CARD_BACKS.length)
  t.is(EARNED_BACKS.length, VENUES.length)
  for (const design of EARNED_BACKS) t.truthy(venueById(design.unlock!.venueWin!))
})

test('unknown card back ids still fall back to the default', (t) => {
  t.is(cardBackById('back-goldleaf').name, 'Gold Leaf')
  t.is(cardBackById('nonsense').id, 'pip')
})

test('table finishes resolve by id', (t) => {
  t.is(tableFinishById('finish-walnut')?.name, 'Walnut')
  t.is(tableFinishById(null), undefined)
  t.is(tableFinishById('nope'), undefined)
  t.true(TABLE_FINISHES.every((f) => f.swatch.startsWith('#')))
})
