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

import { novaMedia, chegada, textoDist, faltaNotaDoRider, faltaNotaDoMecanico } from '../src/lib/avaliacoes'
test('média das notas', () => {
  assert.deepEqual(novaMedia(undefined, undefined, 5), { soma: 5, n: 1, media: 5 })
  assert.deepEqual(novaMedia(9, 2, 3), { soma: 12, n: 3, media: 4 })
  assert.equal(novaMedia(0, 0, 9).media, 5)
})
test('chegada do mecânico', () => {
  const c = chegada({ lat: 53.35, lng: -6.26 }, { lat: 53.36, lng: -6.26 })!
  assert.ok(c.m > 1000 && c.m < 1200)
  assert.ok(c.min >= 4 && c.min <= 6)
  assert.equal(chegada(null, { lat: 1, lng: 1 }), null)
  assert.equal(textoDist(340), '340 m')
  assert.equal(textoDist(2340), '2.3 km')
})
import { pendentesParaFechar } from '../src/lib/avaliacoes'
test('pedidos à espera que fecham sozinhos', () => {
  const agora = 10_000_000
  const l = [
    { id: 'velho', status: 'pending', t: agora - 6 * 60_000 },
    { id: 'antesDoAceite', status: 'pending', t: agora - 60_000 },
    { id: 'aceite', status: 'accepted', t: agora - 30_000 },
    { id: 'novo', status: 'pending', t: agora - 10_000 },
  ]
  assert.deepEqual(pendentesParaFechar(l, agora), ['velho', 'antesDoAceite'])
})

test('quem falta avaliar', () => {
  const em = { seconds: 1 }
  assert.equal(faltaNotaDoRider({ status: 'completed', respondedBy: 'x', concluidoEm: em }), true)
  assert.equal(faltaNotaDoRider({ status: 'completed', respondedBy: 'x' }), false) // teste antigo
  assert.equal(faltaNotaDoRider({ status: 'completed', respondedBy: 'x', concluidoEm: em, notaDoRider: { estrelas: 5 } }), false)
  assert.equal(faltaNotaDoRider({ status: 'accepted', respondedBy: 'x' }), false)
  assert.equal(faltaNotaDoMecanico({ status: 'completed', concluidoEm: em }), true)
  assert.equal(faltaNotaDoMecanico({ status: 'completed' }), false)
})

import { paisAtual } from '../src/lib/pais'
test('país padrão sem GPS = Irlanda', () => { assert.equal(paisAtual(), 'ie') })
