import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calcularScoreReporte, horaDePico } from '../src/lib/reportScore'
import { getIncidentType } from '../src/data/incidentTypes'

const base = { riderTrustScore: 50, initialScore: 50, hasPhoto: false, hasDescription: false, gpsSnapped: false, isPeakHour: false }

test('score: rider novo com tipo médio fica em 35 (pendente)', () => {
  assert.equal(calcularScoreReporte(base), 35)
})
test('score: valores inventados são cortados (máximo real 95) e nunca fica negativo', () => {
  assert.equal(calcularScoreReporte({ ...base, riderTrustScore: 9999, initialScore: 9999, hasPhoto: true, hasDescription: true, gpsSnapped: true, isPeakHour: true }), 95)
  assert.equal(calcularScoreReporte({ ...base, riderTrustScore: -50, initialScore: -50 }), 0)
})
test('score: assalto de rider muito confiável confirma sozinho; de rider novo fica pendente', () => {
  const t = getIncidentType('assault_robbery')!
  assert.ok(calcularScoreReporte({ ...base, riderTrustScore: 100, initialScore: t.initialScore, gpsSnapped: true, isPeakHour: true }) >= 70)
  assert.ok(calcularScoreReporte({ ...base, riderTrustScore: 50, initialScore: t.initialScore, gpsSnapped: true }) < 70)
})
test('horas de pico', () => {
  assert.equal(horaDePico(8), true)
  assert.equal(horaDePico(13), false)
  assert.equal(horaDePico(23), true)
})
test('todos os tipos têm pontuação inicial entre 0 e 100 (o servidor usa esta tabela, não a do app)', async () => {
  const { INCIDENT_TYPES } = await import('../src/data/incidentTypes')
  for (const t of INCIDENT_TYPES) assert.ok(t.initialScore >= 0 && t.initialScore <= 100, t.id)
})

// 13/12: recálculo não manda o rider voltar quando há rota mais rápida na direção dele
import { rotaNaDirecaoDoRider } from '../src/lib/navigation/riderChoice'
const angDif = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180)
const bi = (r: any) => r.b as number
test('rider: segura manda voltar e há rota à frente mais rápida → segue o rider', () => {
  const segura = { b: 180, duration: 600 }, frente = { b: 10, duration: 420 }
  assert.equal(rotaNaDirecaoDoRider([segura, frente], segura, 0, bi, angDif), frente)
})
test('rider: a segura já segue em frente → não mexe', () => {
  const segura = { b: 20, duration: 600 }, frente = { b: 10, duration: 300 }
  assert.equal(rotaNaDirecaoDoRider([segura, frente], segura, 0, bi, angDif), null)
})
test('rider: rota à frente quase igual em tempo → não troca', () => {
  const segura = { b: 180, duration: 600 }, frente = { b: 10, duration: 590 }
  assert.equal(rotaNaDirecaoDoRider([segura, frente], segura, 0, bi, angDif), null)
})

// 13/12: zona fina (canal ~35 m) — rota junto à borda tem de contar como "dentro"
import { fromFirestoreZone as fz, zonesOnRoute as zor } from '../src/lib/navigation/zones'
test('zona fina: rota a 10 m da borda conta; cruzar de lado não', () => {
  const lat0 = 53.37, lng0 = -6.27
  const mLng = 1 / (111320 * Math.cos(lat0 * Math.PI / 180)), mLat = 1 / 110540
  // faixa de 1,2 km × 35 m
  const poly = [[0, 0], [1200, 0], [1200, 35], [0, 35]].map(([x, y]) => ({ lng: lng0 + x * mLng, lat: lat0 + y * mLat }))
  const z = fz({ id: 'canal', areaName: 'Canal', riskLevel: 'high', polygon: poly })!
  const ao_longo = Array.from({ length: 25 }, (_, i) => [lng0 + (i * 50) * mLng, lat0 + 10 * mLat] as [number, number])
  assert.equal(zor(ao_longo, [z]).length, 1)
  const cruzando = [[lng0 + 600 * mLng, lat0 - 100 * mLat], [lng0 + 600 * mLng, lat0 + 150 * mLat]] as [number, number][]
  assert.equal(zor(cruzando, [z]).length, 0)
})

// 13/12 (2.º teste do canal): rota a 8 m da borda, por dentro, 1 km → tem de contar e não ser "travessia"
import { isShortCrossing as isShort, entryExitAlong as eeAlong } from '../src/lib/navigation/zones'
test('canal largo: rota por dentro a 8 m da borda durante 1 km avisa', () => {
  const lat0 = 53.37, lng0 = -6.27
  const mLng = 1 / (111320 * Math.cos(lat0 * Math.PI / 180)), mLat = 1 / 110540
  const poly = [[0, 0], [1500, 0], [1500, 60], [0, 60]].map(([x, y]) => ({ lng: lng0 + x * mLng, lat: lat0 + y * mLat }))
  const z = fz({ id: 'canal2', areaName: 'Canal', riskLevel: 'high', polygon: poly })!
  const zigzag = Array.from({ length: 41 }, (_, i) => [lng0 + (100 + i * 30) * mLng, lat0 + (i % 2 ? 7 : 9) * mLat] as [number, number])
  assert.equal(zor(zigzag, [z]).length, 1)
  assert.equal(isShort(zigzag, z), false)
  assert.ok(eeAlong(zigzag, z))
  // avenida paralela por FORA da borda não conta
  const fora = Array.from({ length: 41 }, (_, i) => [lng0 + (100 + i * 30) * mLng, lat0 - 8 * mLat] as [number, number])
  assert.equal(zor(fora, [z]).length, 0)
  // travessia de lado continua a ser passagem
  const cruz = [[lng0 + 600 * mLng, lat0 - 100 * mLat], [lng0 + 600 * mLng, lat0 + 150 * mLat]] as [number, number][]
  assert.equal(zor(cruz, [z]).length, 0)
})
