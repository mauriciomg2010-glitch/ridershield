// Testes de 08/12: alternativa "por dentro", simulação A→B e lugares salvos
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { juntarSemAutoestrada, MAX_ROTAS } from '../src/lib/navigation/altRotas'
import { avancar, pontoAoLongo, distanciaAoLongo, velocidadeSim } from '../src/lib/navigation/simulador'
import { distM, LngLat } from '../src/lib/navigation/geo'

// linha reta ~1,1 km para leste a partir de Tallaght
const reta = (lat: number, n = 12): LngLat[] => Array.from({ length: n }, (_, i) => [-6.37 + i * 0.0015, lat] as LngLat)
const rota = (coords: LngLat[], duration: number) => ({ duration, distance: 1000, geometry: { coordinates: coords } })

test('rota sem autoestrada diferente e não muito mais lenta entra como opção "por dentro"', () => {
  const auto = rota(reta(53.29), 16 * 60)
  const porDentro = rota(reta(53.30), 21 * 60) // ~1,1 km ao lado: caminho diferente
  const out = juntarSemAutoestrada([auto], [porDentro])
  assert.equal(out.length, 2)
  assert.equal((out[1] as any)._semAutoestrada, true)
})

test('rota sem autoestrada igual a uma já listada não se repete', () => {
  const a = rota(reta(53.29), 16 * 60)
  const igual = rota(reta(53.29), 16 * 60)
  assert.equal(juntarSemAutoestrada([a], [igual]).length, 1)
})

test('rota por dentro muito mais lenta (>60%) fica de fora', () => {
  const a = rota(reta(53.29), 10 * 60)
  const lenta = rota(reta(53.31), 17 * 60)
  assert.equal(juntarSemAutoestrada([a], [lenta]).length, 1)
})

test('nunca passa de MAX_ROTAS opções', () => {
  const base = [0, 1, 2, 3].map(i => rota(reta(53.29 + i * 0.01), 600))
  assert.equal(juntarSemAutoestrada(base, [rota(reta(53.40), 600)]).length, MAX_ROTAS)
})

test('sem rotas normais, a rota por dentro passa a ser a única', () => {
  const out = juntarSemAutoestrada([], [rota(reta(53.3), 600)])
  assert.equal(out.length, 1)
})

test('simulação: avança o passo pedido ao longo da rota, com rumo para leste', () => {
  const c = reta(53.29)
  const r = avancar(c, c[0], 100)
  assert.ok(Math.abs(distM(c[0], r.p) - 100) < 3, `andou ${distM(c[0], r.p)} m`)
  assert.ok(Math.abs(r.rumo - 90) < 2)
  assert.equal(r.fim, false)
})

test('simulação: posição um pouco fora da linha é projetada e continua', () => {
  const c = reta(53.29)
  const fora: LngLat = [c[3][0], 53.2902] // ~22 m ao lado
  const s0 = distanciaAoLongo(c, fora)
  const s1 = distanciaAoLongo(c, avancar(c, fora, 50).p)
  assert.ok(Math.abs(s1 - s0 - 50) < 3)
})

test('simulação: no fim da rota para no destino', () => {
  const c = reta(53.29)
  const r = pontoAoLongo(c, 1e6)
  assert.equal(r.fim, true)
  assert.deepEqual(r.p, c[c.length - 1])
})

test('velocidades da simulação por modo', () => {
  assert.ok(Math.abs(velocidadeSim('driving-traffic') * 3.6 - 30) < 0.01)
  assert.ok(Math.abs(velocidadeSim('cycling') * 3.6 - 17.5) < 0.01)
})

test('lugares salvos: casa, trabalho e favoritos', async () => {
  const mem: Record<string, string> = {}
  ;(globalThis as any).localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v }, removeItem: (k: string) => { delete mem[k] } }
  const L = await import('../src/lib/lugaresSalvos')
  const casa = { id: 'h', name: 'Casa', address: 'D24 H9FK', lat: 53.28, lng: -6.37 }
  L.definirAtalho('casa', casa)
  assert.equal(L.lerLugares().casa?.address, 'D24 H9FK')
  const lv = { id: 'lv', name: 'Liffey Valley', address: 'Clondalkin', lat: 53.355, lng: -6.395 }
  L.alternarFavorito(lv)
  assert.equal(L.eFavorito(lv), true)
  assert.equal(L.eFavorito({ ...lv, id: 'outro', lat: lv.lat + 0.0001 }), true) // ~11 m: mesmo lugar
  L.alternarFavorito(lv)
  assert.equal(L.eFavorito(lv), false)
  L.apagarAtalho('casa')
  assert.equal(L.lerLugares().casa, undefined)
  mem['zivo-lugares-v1'] = '{lixo'
  assert.deepEqual(L.lerLugares(), { favoritos: [] })
})
