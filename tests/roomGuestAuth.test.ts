import test from 'ava'
import { identify, isMember } from '../rooms/src/auth'

test('guest rooms authenticate the private token and expose a separate stable seat id', async (t) => {
  const env = { GUEST_ROOMS: '1' }
  const token = `guest:${'ab'.repeat(32)}`
  const id = await identify(token, env)
  t.truthy(id)
  t.is(await identify(token, env), id)
  t.not(await identify(`guest:${'cd'.repeat(32)}`, env), id)
  t.true(await isMember(id!, token, env))
  t.is(await identify(id!, env), null)
  t.is(await identify('dev:other:member', env), null)
  t.is(await identify(token, {}), null)
})
