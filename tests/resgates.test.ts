import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pinValido, gerarCodigo, agoraDublin, distanciaAoParceiro, lerValor, dentroDoHorario } from '../src/lib/resgates'

test('PIN: só 4 dígitos', () => {
  assert.equal(pinValido('1234'), true)
  assert.equal(pinValido('123'), false)
  assert.equal(pinValido('12a4'), false)
  assert.equal(pinValido(1234), false)
})

test('código: 4 caracteres sem 0 nem 1', () => {
  for (let i = 0; i < 50; i++) assert.match(gerarCodigo(), /^[2-9]{4}$/)
})

test('hora de Dublin: inverno = UTC, verão = UTC+1', () => {
  assert.equal(agoraDublin(new Date('2026-12-08T17:00:00Z')).getHours(), 17)
  assert.equal(agoraDublin(new Date('2026-07-08T17:00:00Z')).getHours(), 18)
})

test('distância à morada mais próxima', () => {
  const p: any = { id: 'x', name: 'Hot Dog', offer: '10%', locations: [{ lat: 53.35, lng: -6.26 }, { lat: 53.40, lng: -6.30 }] }
  const d = distanciaAoParceiro(p, { lat: 53.3501, lng: -6.26 })!
  assert.ok(d > 5 && d < 20)
  assert.equal(distanciaAoParceiro(p, null), null)
  assert.equal(distanciaAoParceiro({ ...p, locations: [] }, { lat: 53, lng: -6 }), null)
})

test('valor da conta', () => {
  assert.equal(lerValor('12,50'), 12.5)
  assert.equal(lerValor('€ 8'), 8)
  assert.equal(lerValor(''), null)
  assert.equal(lerValor('abc'), null)
  assert.equal(lerValor('5000'), null)
})

test('horário do desconto em hora de Dublin', () => {
  const p: any = { id: 'x', name: 'H', offer: '1', windows: [{ days: [2], from: '17:00', to: '18:00' }] }
  assert.equal(dentroDoHorario(p, new Date('2026-12-08T17:30:00Z')), true) // terça 17:30 Dublin
  assert.equal(dentroDoHorario(p, new Date('2026-12-08T19:30:00Z')), false)
})

import { novoTokenTag, tokenValido, linkDaTag } from '../src/lib/resgates'
test('token da tag: válido, único e link certo', () => {
  const a = novoTokenTag(), b = novoTokenTag()
  assert.equal(tokenValido(a), true)
  assert.notEqual(a, b)
  assert.equal(tokenValido('../etc'), false)
  assert.equal(tokenValido('abc'), false)
  assert.match(linkDaTag(a), /^https:\/\/ridershield\.vercel\.app\/t\/[A-Za-z0-9]+$/)
})

import { textoTipoOferta, diasAtivos } from '../src/lib/partners'
test('tipo de oferta e dias ativos', () => {
  assert.equal(textoTipoOferta({ id: '', name: '', offer: '15%', offerType: 'percent' } as any), 'Em todo o menu')
  assert.equal(textoTipoOferta({ id: '', name: '', offer: '€6', offerType: 'item', prato: 'Hot dog' } as any), 'Só no: Hot dog')
  assert.deepEqual(diasAtivos({ id: '', name: '', offer: '', windows: [{ days: [1, 2, 3], from: '11:00', to: '15:00' }] } as any), [false, true, true, true, false, false, false])
  assert.equal(diasAtivos({ id: '', name: '', offer: '' } as any).every(Boolean), true)
})
