// Testes do SOS rápido (S1)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toInternational, buildSosText, smsHref, whatsappHref, mapsLink } from '../src/lib/sos'

test('números irlandeses ganham o indicativo 353', () => {
  assert.equal(toInternational('087 123 4567'), '353871234567')
  assert.equal(toInternational('+353 87 123 4567'), '353871234567')
  assert.equal(toInternational('00353871234567'), '353871234567')
  assert.equal(toInternational('+55 11 91234-5678'), '5511912345678')
  assert.equal(toInternational(''), '')
})

test('mensagem SOS leva link do mapa, precisão, hora e número de emergência', () => {
  const txt = buildSosText({
    name: 'Maurício', point: { lat: 53.349812, lng: -6.260312, accuracy: 12.4 },
    ref: 'RS-1234', time: new Date(2026, 11, 7, 9, 5), emergencyNumber: '112',
  })
  assert.match(txt, /maps\.google\.com\/\?q=53\.349812,-6\.260312/)
  assert.match(txt, /~12 m/)
  assert.match(txt, /09:05 · Ref RS-1234/)
  assert.match(txt, /ligue 112/)
})

test('sem GPS a mensagem diz para ligar', () => {
  const txt = buildSosText({ name: 'R', point: null, ref: 'X', time: new Date(), emergencyNumber: '999' })
  assert.match(txt, /não disponível/)
  assert.equal(mapsLink(null), null)
})

test('SMS para dois contactos num só toque (Android e iOS)', () => {
  assert.equal(smsHref(['353871', '353872'], 'a b', false), 'sms:+353871,+353872?body=a%20b')
  assert.equal(smsHref(['353871', ''], 'x', true), 'sms:/open?addresses=+353871&body=x')
})

test('link WhatsApp com indicativo', () => {
  assert.equal(whatsappHref('353871234567', 'oi'), 'https://wa.me/353871234567?text=oi')
})
