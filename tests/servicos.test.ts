import { test } from 'node:test'
import assert from 'node:assert/strict'
import { servicoOnline, onlineHa, ONLINE_MAX_MS } from '../src/lib/servicos'

test('online só com o botão ligado e há menos de 12 h', () => {
  const agora = 1_000_000_000_000
  assert.equal(servicoOnline({ available: false }, agora), false)
  assert.equal(servicoOnline({}, agora), false)
  assert.equal(servicoOnline({ available: true, availableSince: agora - 60_000 }, agora), true)
  assert.equal(servicoOnline({ available: true, availableSince: agora - ONLINE_MAX_MS - 1 }, agora), false)
  assert.equal(servicoOnline({ available: true }, agora), true)
})

test('texto desde quando', () => {
  const agora = 1_000_000_000_000
  assert.equal(onlineHa(agora - 5 * 60000, agora), 'há 5 min')
  assert.equal(onlineHa(agora - 130 * 60000, agora), 'há 2 h')
  assert.equal(onlineHa(null, agora), '')
})
