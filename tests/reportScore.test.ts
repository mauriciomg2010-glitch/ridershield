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
