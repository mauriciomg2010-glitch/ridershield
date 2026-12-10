// Testes do núcleo de navegação (rodar com: npm run test:nav)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distM, destination, decodePolyline6, LngLat, bearing } from '../src/lib/navigation/geo'
import { fromFirestoreZone, zonesOnRoute, pointInZone, AvoidZone, hoursLabel } from '../src/lib/navigation/zones'
import { normalizeReferralCode } from '../src/lib/referralLink'
import { flattenSteps, findSafeRoute, valhallaTripToRoute } from '../src/lib/navigation/routing'
import { RouteTracker, setaNaRota } from '../src/lib/navigation/routeTracker'
import { VoiceGuide, formatDistance, spokenDistance, instructionText, buildInstruction, bannerText } from '../src/lib/navigation/instructions'
import { setIdiomaAtual } from '../src/lib/idioma'
// estes testes conferem os textos e pedidos em português (o idioma padrão do app é 'en')
setIdiomaAtual('pt')

const DUB: LngLat = [-6.2603, 53.3498]

function enc6(coords: LngLat[]): string {
  let out = '', pl = 0, pg = 0
  for (const [lng, lat] of coords) {
    for (const [v, p] of [[Math.round(lat * 1e6), pl], [Math.round(lng * 1e6), pg]] as const) {
      let d = v - p; d = d < 0 ? ~(d << 1) : d << 1
      while (d >= 0x20) { out += String.fromCharCode((0x20 | (d & 0x1f)) + 63); d >>= 5 }
      out += String.fromCharCode(d + 63)
    }
    pl = Math.round(lat * 1e6); pg = Math.round(lng * 1e6)
  }
  return out
}

/** Linha reta amostrada a cada `step` metros. */
function line(a: LngLat, b: LngLat, step = 20): LngLat[] {
  const n = Math.max(1, Math.round(distM(a, b) / step))
  return Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] as LngLat)
}

// Rota em "L": 600 m para leste, vira à esquerda, 400 m para norte
const A = DUB, B = destination(DUB, 600, 90), C = destination(B, 400, 0)
function lRoute() {
  const coords = [...line(A, B), ...line(B, C).slice(1)]
  return {
    geometry: { type: 'LineString', coordinates: coords }, distance: 1000, duration: 100,
    legs: [{ steps: [
      { distance: 600, duration: 60, name: 'Rua Leste', maneuver: { type: 'depart', location: A, instruction: 'Siga para leste na Rua Leste' } },
      { distance: 400, duration: 40, name: 'Rua Norte', maneuver: { type: 'turn', modifier: 'left', location: B, instruction: 'Vire à esquerda na Rua Norte' } },
      { distance: 0, duration: 0, name: '', maneuver: { type: 'arrive', location: C, instruction: 'Você chegou ao destino' } },
    ] }],
  }
}

test('geo: distância, destino e polyline6', () => {
  const p = destination(DUB, 1000, 45)
  assert.ok(Math.abs(distM(DUB, p) - 1000) < 1)
  assert.ok(Math.abs(bearing(DUB, p) - 45) < 0.5)
  const pts: LngLat[] = [[-6.26, 53.34], [-6.25123, 53.35001], [-6.24, 53.3612]]
  const dec = decodePolyline6(enc6(pts))
  dec.forEach((q, i) => { assert.ok(Math.abs(q[0] - pts[i][0]) < 1e-6 && Math.abs(q[1] - pts[i][1]) < 1e-6) })
})

test('zonas: polígono, círculo, trecho de rua e zona expirada', () => {
  const poly = fromFirestoreZone({ id: 'p', areaName: 'P', riskLevel: 'high', polygon: [{ lng: -6.27, lat: 53.34 }, { lng: -6.25, lat: 53.34 }, { lng: -6.25, lat: 53.35 }] })!
  assert.equal(poly.kind, 'area'); assert.equal(poly.ring.length, 4)
  const circ = fromFirestoreZone({ id: 'c', lat: 53.3498, lng: -6.2603, radius: 200 })!
  assert.ok(pointInZone(DUB, circ)); assert.ok(!pointInZone(destination(DUB, 260, 0), circ))
  // polígono sem lat/lng NÃO pode virar um círculo em (0,0) — bug do código antigo
  assert.ok(Math.abs(poly.center[1] - 53.343) < 0.01)
  const street = fromFirestoreZone({ id: 's', lat: 0, lng: 0, radius: 50, geometry: { type: 'LineString', coordinates: [{ lng: -6.26, lat: 53.35 }, { lng: -6.25, lat: 53.35 }] } })!
  assert.equal(street.kind, 'street')
  assert.ok(pointInZone([-6.255, 53.3502], street))   // ~22 m da rua
  assert.ok(!pointInZone([-6.255, 53.352], street))   // ~220 m
  assert.equal(fromFirestoreZone({ id: 'e', lat: 53.3, lng: -6.2, radius: 100, autoExpireAt: { seconds: 1 } }), null)
  assert.equal(fromFirestoreZone({ id: 'z', lat: 0, lng: 0, radius: 100 }), null)
})

test('zonas: detecta zona pequena entre dois vértices distantes (amostragem antiga deixava passar)', () => {
  const a = DUB, b = destination(DUB, 3000, 90)
  const mid = destination(DUB, 1500, 90)
  const z = fromFirestoreZone({ id: 'small', lat: mid[1], lng: mid[0], radius: 60 })!
  assert.equal(zonesOnRoute([a, b], [z]).length, 1)
  const far = fromFirestoreZone({ id: 'far', ...(() => { const q = destination(mid, 150, 0); return { lat: q[1], lng: q[0] } })(), radius: 60 })!
  assert.equal(zonesOnRoute([a, b], [far]).length, 0)
})

test('rota com várias pernas: instruções não acabam no ponto de passagem', () => {
  const r = { legs: [
    { steps: [{ maneuver: { type: 'depart' } }, { maneuver: { type: 'turn', modifier: 'left' } }, { maneuver: { type: 'arrive' } }] },
    { steps: [{ name: 'X', maneuver: { type: 'depart' } }, { maneuver: { type: 'turn', modifier: 'right' } }, { maneuver: { type: 'arrive' } }] },
  ] }
  const s = flattenSteps(r)
  assert.deepEqual(s.map((x: any) => x.maneuver.type), ['depart', 'turn', 'continue', 'turn', 'arrive'])
})

test('rastreador: progresso, próxima manobra, chegada', () => {
  const tr = new RouteTracker(lRoute())
  assert.ok(Math.abs(tr.length - 1000) < 5)
  let p = tr.update({ lng: A[0], lat: A[1], speed: 8, heading: 90 })
  assert.equal(p.stepIdx, 1); assert.ok(Math.abs(p.distToManeuver - 600) < 5)
  const q = destination(A, 300, 90)
  p = tr.update({ lng: q[0], lat: q[1] + 0.0001, speed: 8, heading: 90 }) // ~11 m ao lado da rua
  assert.ok(Math.abs(p.distToManeuver - 300) < 5); assert.ok(p.offRouteM < 15); assert.ok(!p.offRoute)
  assert.ok(Math.abs(p.routeBearing - 90) < 2)
  assert.ok(Math.abs(p.remainingS - 70) < 2)
  const r = destination(B, 100, 0)
  p = tr.update({ lng: r[0], lat: r[1], speed: 8, heading: 0 })
  assert.equal(p.stepIdx, 2); assert.ok(Math.abs(p.distToManeuver - 300) < 5); assert.ok(Math.abs(p.routeBearing) < 2 || Math.abs(p.routeBearing - 360) < 2)
  const end = destination(C, 10, 180)
  p = tr.update({ lng: end[0], lat: end[1], speed: 3, heading: 0 })
  assert.ok(p.arrived)
})

test('rastreador: um ponto de GPS ruim não recalcula; três seguidos sim', () => {
  const tr = new RouteTracker(lRoute())
  tr.update({ lng: A[0], lat: A[1], speed: 8, heading: 90 })
  const off = destination(destination(A, 200, 90), 120, 180)
  let p = tr.update({ lng: off[0], lat: off[1], accuracy: 10, speed: 8, heading: 90 })
  assert.ok(!p.offRoute)
  const back = destination(A, 220, 90)
  p = tr.update({ lng: back[0], lat: back[1], accuracy: 10, speed: 8, heading: 90 })
  assert.ok(!p.offRoute)
  for (let i = 0; i < 3; i++) { const o = destination(destination(A, 240 + i * 10, 90), 120, 180); p = tr.update({ lng: o[0], lat: o[1], accuracy: 10, speed: 8, heading: 90 }) }
  assert.ok(p.offRoute)
})

test('rastreador: contramão é detectada', () => {
  const tr = new RouteTracker(lRoute())
  let p: any
  for (let i = 0; i < 6; i++) { const q = destination(A, 300 - i * 15, 90); p = tr.update({ lng: q[0], lat: q[1], speed: 8, heading: 270 }) }
  assert.ok(p.wrongWay && p.offRoute)
})

test('voz: aviso antecipado, aviso na hora e cada um só uma vez', () => {
  const route = lRoute(); const steps = flattenSteps(route)
  const v = new VoiceGuide(); const said: string[] = []
  for (let d = 600; d >= 0; d -= 10) { const s = v.next(steps, 1, d, 10); if (s) said.push(`${d}:${s}`) }
  // 08/12: menos voz — 1 aviso antecipado + 1 na hora
  assert.equal(said.length, 3, said.join(' | '))
  assert.equal(said[0], '600:Siga para leste na Rua Leste')
  assert.match(said[1], /^200:Em 200 metros, vire à esquerda/)
  assert.match(said[2], /^40:Vire à esquerda na Rua Norte$/)
  // início com a próxima manobra longe
  const v2 = new VoiceGuide()
  assert.equal(v2.next(steps, 1, 2500, 12), 'Siga para leste na Rua Leste por 2,5 quilômetros')
})

test('textos: distância e instrução em português mesmo se o servidor mandar em inglês', () => {
  assert.equal(formatDistance(47), '45 m'); assert.equal(formatDistance(1234), '1,2 km'); assert.equal(formatDistance(15400), '15 km')
  assert.equal(spokenDistance(1000), '1 quilômetro'); assert.equal(spokenDistance(1500), '1,5 quilômetros'); assert.equal(spokenDistance(320), '300 metros')
  assert.equal(instructionText({ name: 'Main St', maneuver: { type: 'turn', modifier: 'right', instruction: 'Turn right onto Main St' } }), 'Vire à direita na Main St')
  assert.equal(buildInstruction({ maneuver: { type: 'roundabout', exit: 2 }, name: 'R101' }), 'Na rotatória, pegue a 2ª saída para R101')
  assert.equal(bannerText({ maneuver: { type: 'arrive', instruction: 'Você chegou ao destino' } }, 5900), 'Siga até o destino')
  assert.equal(bannerText({ maneuver: { type: 'arrive', instruction: 'Você chegou ao destino' } }, 30), 'Você chegou ao destino')
})

test('Valhalla → formato Mapbox', () => {
  const shape: LngLat[] = [A, B, C]
  const r = valhallaTripToRoute({ summary: { length: 1, time: 100 }, legs: [{ shape: enc6(shape), maneuvers: [
    { type: 1, instruction: 'Dirija para leste.', length: 0.6, time: 60, begin_shape_index: 0, end_shape_index: 1, street_names: ['Rua Leste'] },
    { type: 15, instruction: 'Vire à esquerda para Rua Norte.', length: 0.4, time: 40, begin_shape_index: 1, end_shape_index: 2 },
    { type: 4, instruction: 'Você chegou ao seu destino.', length: 0, time: 0, begin_shape_index: 2, end_shape_index: 2 },
  ] }] })
  const s = flattenSteps(r)
  assert.equal(s[1].maneuver.type, 'turn'); assert.equal(s[1].maneuver.modifier, 'left')
  assert.equal(s[1].maneuver.instruction, 'Vire à esquerda para Rua Norte')
  assert.equal(r.distance, 1000)
  const tr = new RouteTracker(r)
  const p = tr.update({ lng: A[0], lat: A[1] })
  assert.ok(Math.abs(p.distToManeuver - 600) < 5)
})

// ─── Rota segura com servidores simulados ───────────────────────────────────

function mockFetch(handler: (url: string) => any) {
  ;(globalThis as any).fetch = async (url: string) => {
    const body = handler(url)
    if (body === null) return { ok: false, status: 503, json: async () => ({ message: 'down' }) }
    return { ok: true, status: 200, json: async () => body }
  }
}
function mbRouteThrough(points: LngLat[]) {
  const coords = points.flatMap((p, i) => i ? line(points[i - 1], p, 25).slice(1) : [p])
  let d = 0; for (let i = 1; i < coords.length; i++) d += distM(coords[i - 1], coords[i])
  return { geometry: { type: 'LineString', coordinates: coords }, distance: d, duration: d / 10,
    legs: [{ steps: [{ distance: d, duration: d / 10, maneuver: { type: 'depart', location: points[0] } }, { distance: 0, duration: 0, maneuver: { type: 'arrive', location: points[points.length - 1] } }] }] }
}
const O = DUB, D = destination(DUB, 4000, 90)
const Zmid = destination(DUB, 2000, 90)
const zone: AvoidZone = fromFirestoreZone({ id: 'z', areaName: 'Zona teste', lat: Zmid[1], lng: Zmid[0], radius: 400 })!
const coordsFromUrl = (url: string): LngLat[] => decodeURIComponent(url.split('/').pop()!.split('?')[0]).split(';').map(s => s.split(',').map(Number) as LngLat)

test('rota segura: usa o Valhalla quando a rota normal passa pela zona', async () => {
  let valCalls = 0
  mockFetch(url => {
    if (url.includes('api.mapbox.com')) return { code: 'Ok', routes: [mbRouteThrough([O, D])] }
    if (url.includes('/route?json=')) {
      valCalls++
      const q = JSON.parse(decodeURIComponent(url.split('json=')[1]))
      assert.equal(q.exclude_polygons.length, 1); assert.equal(q.directions_options.language, 'pt-BR')
      const around = destination(Zmid, 900, 0)
      const shape: LngLat[] = [O, ...line(O, around, 50).slice(1), ...line(around, D, 50).slice(1)]
      return { trip: { summary: { length: 4.6, time: 500 }, legs: [{ shape: enc6(shape), maneuvers: [
        { type: 1, instruction: 'Siga.', length: 4.6, time: 500, begin_shape_index: 0, end_shape_index: shape.length - 1 },
        { type: 4, instruction: 'Chegou.', length: 0, time: 0, begin_shape_index: shape.length - 1, end_shape_index: shape.length - 1 }] }] } }
    }
    throw new Error('url inesperada ' + url)
  })
  const res = await findSafeRoute({ lat: O[1], lng: O[0] }, { lat: D[1], lng: D[0] }, 'driving-traffic', [zone])
  assert.equal(res.method, 'valhalla'); assert.equal(valCalls, 1)
  assert.ok(res.route); assert.equal(zonesOnRoute(res.route.geometry.coordinates, [zone]).length, 0)
})

test('rota segura: Valhalla fora do ar → contorna a zona com pontos de passagem do Mapbox', async () => {
  const seen: string[] = []
  mockFetch(url => {
    if (url.includes('/route?json=')) return null
    seen.push(url)
    const pts = coordsFromUrl(url)
    if (pts.length > 2) {
      assert.ok(url.includes('/mapbox/driving/'), 'com mais de 3 pontos não pode usar driving-traffic')
      assert.ok(url.includes(`waypoints=0%3B${pts.length - 1}`) || url.includes(`waypoints=0;${pts.length - 1}`))
    }
    return { code: 'Ok', routes: [mbRouteThrough(pts)] }
  })
  const res = await findSafeRoute({ lat: O[1], lng: O[0] }, { lat: D[1], lng: D[0] }, 'driving-traffic', [zone])
  assert.equal(res.method, 'detour')
  assert.ok(res.route); assert.equal(zonesOnRoute(res.route.geometry.coordinates, [zone]).length, 0)
  assert.ok(seen.length <= 15, `consultas demais: ${seen.length}`)
})

test('rota segura: destino dentro da zona → zona inevitável, não tenta desviar', async () => {
  mockFetch(url => ({ code: 'Ok', routes: [mbRouteThrough([O, Zmid])] }))
  const res = await findSafeRoute({ lat: O[1], lng: O[0] }, { lat: Zmid[1], lng: Zmid[0] }, 'cycling', [zone])
  assert.equal(res.unavoidable.length, 1); assert.equal(res.method, 'direct'); assert.ok(res.route)
})

// ─── Modo alerta nas zonas ──────────────────────────────────────────────────
import { zoneSpansOnRoute, ZoneAlertGuide } from '../src/lib/navigation/zoneAlert'

test('modo alerta: avisa antes, ao entrar, ao sair e quando a rota fica livre', () => {
  const end = destination(DUB, 3000, 90)
  const coords = line(DUB, end, 20)
  const c1 = destination(DUB, 1000, 90), c2 = destination(DUB, 2000, 90)
  const z1 = fromFirestoreZone({ id: 'z1', areaName: 'Zona Norte', lat: c1[1], lng: c1[0], radius: 150 })!
  const z2 = fromFirestoreZone({ id: 'z2', areaName: 'Zona Sul', lat: c2[1], lng: c2[0], radius: 150 })!
  const spans = zoneSpansOnRoute(coords, [z2, z1])
  assert.deepEqual(spans.map(s => s.zone.id), ['z1', 'z2'])
  assert.ok(Math.abs(spans[0].entry - 850) < 25 && Math.abs(spans[0].exit - 1150) < 25)
  const g = new ZoneAlertGuide(spans)
  const said: string[] = []; let t = 0; let phases = new Set<string>()
  for (let a = 0; a <= 3000; a += 10) {
    t += 1000
    const r = g.update(a, new Set(), 10, t)
    phases.add(r.state.phase)
    if (r.speak) said.push(`${a}:${r.speak}`)
  }
  assert.equal(said.length, 6, said.join(' | '))
  assert.match(said[0], /^5[4-6]0:Atenção: zona de risco em 300 metros, Zona Norte/)
  assert.match(said[1], /entrou em zona de risco, Zona Norte/)
  assert.match(said[2], /saiu da zona de risco\. Falta 1 zona na rota/)
  assert.match(said[3], /zona de risco em 300 metros, Zona Sul/)
  assert.match(said[4], /entrou em zona de risco, Zona Sul/)
  assert.match(said[5], /Rota livre de zonas de risco/)
  assert.ok(['ahead', 'approaching', 'inside', 'clear'].every(p => phases.has(p)))
  assert.equal(g.update(3000, new Set(), 10, t + 1000).state.phase, 'clear')
})

test('modo alerta: lembrete a cada minuto dentro da zona e alerta mesmo fora da rota (GPS)', () => {
  const end = destination(DUB, 2000, 90)
  const coords = line(DUB, end, 20)
  const c = destination(DUB, 1000, 90)
  const z = fromFirestoreZone({ id: 'z', areaName: 'Z', lat: c[1], lng: c[0], radius: 300 })!
  const g = new ZoneAlertGuide(zoneSpansOnRoute(coords, [z]))
  const said: string[] = []
  let t = 0
  for (let a = 600; a <= 1400; a += 2) { t += 1000; const r = g.update(a, new Set(), 2, t); if (r.speak) said.push(r.speak) }
  assert.ok(said.filter(s => s.startsWith('Ainda em zona de risco')).length >= 4, said.join(' | '))
  // fora da rota, mas o GPS está dentro da zona → continua em alerta
  const g2 = new ZoneAlertGuide(zoneSpansOnRoute(coords, [z]))
  const r = g2.update(100, new Set(['z']), 5, 1000)
  assert.equal(r.state.phase, 'inside'); assert.match(r.speak ?? '', /entrou em zona de risco/)
  const out = g2.update(100, new Set(), 5, 2000)
  assert.match(out.speak ?? '', /saiu da zona de risco/)
})

test('servidor público do Valhalla: no máximo 1 consulta por segundo', async () => {
  const times: number[] = []
  mockFetch(url => {
    if (url.includes('/route?json=')) { times.push(Date.now()); return { trip: null } }
    return { code: 'Ok', routes: [] }
  })
  const { fetchValhallaRoutes } = await import('../src/lib/navigation/routing')
  const o = { lat: O[1], lng: O[0] }, d = { lat: D[1], lng: D[0] }
  await Promise.all([fetchValhallaRoutes(o, d, 'driving', []), fetchValhallaRoutes(o, d, 'driving', []), fetchValhallaRoutes(o, d, 'driving', [])])
  assert.equal(times.length, 3)
  assert.ok(times[1] - times[0] >= 1000 && times[2] - times[1] >= 1000, JSON.stringify(times))
})

// ── Zonas só por horário ─────────────────────────────────────────────
test('zona só nas horas de pico (canal à noite)', () => {
  const base = { id: 'canal', areaName: 'Canal', riskLevel: 'high', lat: 53.33, lng: -6.27, radius: 150, peakHours: [20, 21, 22, 23, 0, 1, 2, 3, 4, 5] }
  const at = (h: number) => new Date(2026, 10, 15, h, 10)
  assert.ok(fromFirestoreZone(base, at(14)), 'zona normal bloqueia de dia')
  assert.equal(fromFirestoreZone({ ...base, blockOnlyInPeakHours: true }, at(14)), null)
  assert.ok(fromFirestoreZone({ ...base, blockOnlyInPeakHours: true }, at(22)))
  assert.ok(fromFirestoreZone({ ...base, blockOnlyInPeakHours: true }, at(3)))
  assert.ok(fromFirestoreZone({ ...base, peakHours: [], blockOnlyInPeakHours: true }, at(14)), 'sem horas marcadas bloqueia sempre')
  assert.equal(hoursLabel(base.peakHours), '20h–6h')
  assert.equal(hoursLabel([7, 8, 17, 18]), '7h–9h, 17h–19h')
})

// ── Link de indicação ────────────────────────────────────────────────
test('código de indicação do link', () => {
  assert.equal(normalizeReferralCode(' zivo-ab12 '), 'ZIVO-AB12')
  assert.equal(normalizeReferralCode('<script>'), null)
})

// ── Reports à frente na rota ─────────────────────────────────────────
test('report à frente na rota: avisa só se estiver na rota e à frente', async () => {
  const { nextReportOnRoute } = await import('../src/lib/navigation/reportAhead')
  const a: LngLat = [-6.30, 53.30]
  const coords = line(a, destination(a, 1000, 90), 25)
  const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distM(coords[i - 1], coords[i]))
  const route = { coords, cum }
  const onRoute = destination(a, 400, 90), side = destination(destination(a, 400, 90), 120, 0), behind = destination(a, 100, 90)
  const reps = [
    { id: 'rua-paralela', lng: side[0], lat: side[1] },
    { id: 'atras', lng: behind[0], lat: behind[1] },
    { id: 'na-rota', lng: onRoute[0], lat: onRoute[1] },
  ]
  assert.equal(nextReportOnRoute(route, 50, 0, reps)?.report.id, 'atras', 'o mais próximo à frente vem primeiro')
  assert.equal(nextReportOnRoute(route, 50, 0, [reps[0], reps[2]]), null, 'a 350 m ainda não avisa; rua paralela nunca')
  const hit = nextReportOnRoute(route, 150, 0, reps)
  assert.equal(hit?.report.id, 'na-rota')
  assert.ok(Math.abs((hit?.distAhead ?? 0) - 250) < 15)
})

// ── Zonas automáticas ────────────────────────────────────────────────
test('zona automática precisa de mais de uma pessoa', async () => {
  const { avaliarCluster } = await import('../src/lib/clusterRules')
  const now = Date.now()
  const r = (userId: string, dx = 0, extra: any = {}) => ({ lat: 53.33 + dx, lng: -6.27, userId, type: 'bike_theft', hour: 21, timestampMs: now - 3600e3, ...extra })
  assert.equal(avaliarCluster(53.33, -6.27, [r('a')], now), null, '1 report sozinho não cria zona')
  assert.equal(avaliarCluster(53.33, -6.27, [r('a'), r('a', 0.0005)], now), null, 'o mesmo rider 2x não conta')
  assert.ok(avaliarCluster(53.33, -6.27, [r('a'), r('b', 0.001)], now), '2 riders a ~110 m criam')
  assert.ok(avaliarCluster(53.33, -6.27, [r('a', 0, { confirmations: 1 })], now), '1 report confirmado cria')
  assert.equal(avaliarCluster(53.33, -6.27, [r('a'), r('b', 0.01)], now), null, 'a 1 km não junta')
  assert.equal(avaliarCluster(53.33, -6.27, [r('a'), r('b', 0, { timestampMs: now - 9 * 86400e3 })], now), null, 'report velho não conta')
  assert.equal(avaliarCluster(53.33, -6.27, [r('a'), r('b', 0, { denials: 3 })], now), null, 'desmentido não conta')
  const many = avaliarCluster(53.33, -6.27, ['a', 'b', 'c', 'd', 'e'].map(u => r(u)), now)
  assert.equal(many?.riskLevel, 'high')
  assert.deepEqual(many?.peakHours, [21])
})

// ── Caminhos habituais ───────────────────────────────────────────────
test('aprende caminho habitual só depois de 2 viagens iguais pelo próprio caminho', async () => {
  const { habitualTrace, frequentPlaces, viasFromTrace } = await import('../src/lib/navigation/habits')
  const o: LngLat = [-6.42, 53.29], dst = destination(o, 2000, 90)
  const meu = [...line(o, destination(o, 600, 0), 8), ...line(destination(o, 600, 0), destination(dst, 600, 0), 20), ...line(destination(dst, 600, 0), dst, 8)]
  const trip = (t: number, followed: number, trace = meu) => ({ o, d: dst, t, dur: 600, dist: 3200, mode: 'cycling', trace, followed, name: 'Restaurante X' })
  assert.equal(habitualTrace(o, dst, 'cycling', [trip(1, 0.2)]), null, '1 viagem não chega')
  assert.equal(habitualTrace(o, dst, 'cycling', [trip(1, 0.9), trip(2, 0.95)]), null, 'seguiu a sugerida: nada a aprender')
  assert.ok(habitualTrace(o, dst, 'cycling', [trip(1, 0.2), trip(2, 0.3)]), '2 viagens iguais pelo próprio caminho')
  assert.equal(habitualTrace(o, dst, 'driving-traffic', [trip(1, 0.2), trip(2, 0.3)]), null, 'carro não usa caminho de bicicleta')
  const reto = line(o, dst, 30)
  assert.equal(habitualTrace(o, dst, 'cycling', [trip(1, 0.2), trip(2, 0.3, reto)]), null, 'caminhos diferentes não contam')
  const fp = frequentPlaces(5, [trip(1, 1), trip(2, 1)])
  assert.equal(fp.length, 1); assert.equal(fp[0].name, 'Restaurante X')
  assert.equal(viasFromTrace(meu).length, 3)
})

test('report à frente sem navegação (direção do GPS)', async () => {
  const { nextReportAheadFree } = await import('../src/lib/navigation/reportAhead')
  const me: LngLat = [-6.40, 53.28]
  const at = (d: number, b: number) => { const p = destination(me, d, b); return { lng: p[0], lat: p[1] } }
  const reps = [{ id: 'frente', ...at(180, 92) }, { id: 'lado', ...at(150, 150) }, { id: 'atras', ...at(100, 270) }, { id: 'longe', ...at(400, 90) }]
  assert.equal(nextReportAheadFree(me, 90, reps)?.report.id, 'frente')
  assert.equal(nextReportAheadFree(me, 270, reps)?.report.id, 'atras')
  assert.equal(nextReportAheadFree(me, 0, reps), null)
})

test('zona desenhada: avenida colada à borda não conta, atravessar conta', () => {
  const c: LngLat = [-6.41, 53.29]
  // quadrado de 200 m × 200 m
  const nw = destination(destination(c, 100, 0), 100, 270), ne = destination(destination(c, 100, 0), 100, 90)
  const se = destination(destination(c, 100, 180), 100, 90), sw = destination(destination(c, 100, 180), 100, 270)
  const z = fromFirestoreZone({ id: 'q', riskLevel: 'high', polygon: [nw, ne, se, sw].map(p => ({ lng: p[0], lat: p[1] })) })!
  // avenida 8 m para dentro da borda norte (desenho/GPS imprecisos) — não é zona
  const a = destination(nw, 8, 180), b = destination(ne, 8, 180)
  assert.equal(zonesOnRoute(line(destination(a, 200, 270), destination(b, 200, 90), 30), [z]).length, 0)
  assert.equal(pointInZone(destination(c, 92, 0), z), false, 'casa a 8 m da borda')
  // atravessar pelo meio — é zona
  assert.equal(zonesOnRoute(line(destination(c, 300, 0), destination(c, 300, 180), 30), [z]).length, 1)
  assert.equal(pointInZone(c, z), true)
})

test('zonas automáticas fracas não desviam a rota', () => {
  const base = { id: 'AUTO-x', source: 'auto_clustering', lat: 53.29, lng: -6.41, radius: 120 }
  assert.equal(fromFirestoreZone({ ...base, riskLevel: 'medium' }), null)
  assert.ok(fromFirestoreZone({ ...base, riskLevel: 'high' }))
})

test('regras de vida dos reports', async () => {
  const { isReportActive, reportExpiresAt } = await import('../src/lib/reportRules')
  const h = 3600e3, now = Date.UTC(2026, 10, 18, 12)
  const r = (type: string, horas: number, extra: any = {}) => ({ type, timestamp: new Date(now - horas * h), ...extra })
  assert.ok(isReportActive(r('police', 1), now), 'polícia com 1 h')
  assert.equal(isReportActive(r('police', 3), now), false, 'polícia some após 2 h')
  assert.ok(isReportActive(r('police', 3, { lastConfirmedAt: new Date(now - 0.5 * h) }), now), 'confirmação renova')
  assert.equal(isReportActive(r('police', 7, { lastConfirmedAt: new Date(now - 0.1 * h) }), now), false, 'máximo 3× a duração')
  assert.ok(isReportActive(r('pothole', 24 * 20), now), 'buraco dura 30 dias')
  assert.equal(isReportActive(r('assault_robbery', 1, { denials: 2 }), now), false, '2 "já saiu" sem confirmações → sai')
  assert.ok(isReportActive(r('assault_robbery', 1, { denials: 2, confirmations: 1 }), now), 'com 1 confirmação precisa de 3')
  assert.equal(isReportActive(r('assault_robbery', 1, { denials: 3, confirmations: 1 }), now), false)
  assert.ok(reportExpiresAt(r('traffic_jam', 0)) === now + h)
})

test('zona automática ignora reports de estrada', async () => {
  const { avaliarCluster } = await import('../src/lib/clusterRules')
  const now = Date.now()
  const r = (userId: string, type: string) => ({ lat: 53.33, lng: -6.27, userId, type, hour: 9, timestampMs: now - 3600e3 })
  assert.equal(avaliarCluster(53.33, -6.27, [r('a', 'police'), r('b', 'pothole')], now), null)
})

test('Eircode: reconhece e normaliza', async () => {
  const { normalizeEircode, isEircodeRoutingKey } = await import('../src/lib/eircode')
  assert.equal(normalizeEircode('d24x4y2'), 'D24 X4Y2')
  assert.equal(normalizeEircode(' D02 X285 '), 'D02 X285')
  assert.equal(normalizeEircode('D6W XY12'), 'D6W XY12')
  assert.equal(normalizeEircode('Grange Castle Road'), null)
  assert.equal(normalizeEircode('D24 XB12'), null, 'B não existe no Eircode')
  assert.ok(isEircodeRoutingKey('d24'))
})

// ── Travessia curta: avenida que só corta o canal não conta como "passar pela zona" ──
import { isShortCrossing, shortCrossingsOnRoute, insideRuns } from '../src/lib/navigation/zones'
test('travessia curta de um canal (polígono estreito) é ignorada; percorrer o canal conta', () => {
  // canal: faixa de 2 km (leste-oeste) com 60 m de largura
  const c: LngLat = [-6.26, 53.33]
  const w = destination(c, 1000, 270), e = destination(c, 1000, 90)
  const ring = [destination(w, 30, 0), destination(e, 30, 0), destination(e, 30, 180), destination(w, 30, 180)]
  const canal = fromFirestoreZone({ id: 'canal', areaName: 'Canal', riskLevel: 'high', polygon: ring.map(p => ({ lng: p[0], lat: p[1] })) })!
  // avenida norte-sul que atravessa o canal
  const cruza: LngLat[] = [destination(c, 500, 0), destination(c, 500, 180)]
  assert.ok(isShortCrossing(cruza, canal))
  assert.equal(zonesOnRoute(cruza, [canal]).length, 0)
  assert.equal(zonesOnRoute(cruza, [canal], { includeShortCrossings: true }).length, 1)
  assert.equal(shortCrossingsOnRoute(cruza, [canal]).length, 1)
  // rota que segue ao longo do canal 800 m
  const aoLongo: LngLat[] = [destination(c, 500, 0), c, destination(c, 800, 90), destination(destination(c, 800, 90), 500, 0)]
  assert.ok(insideRuns(aoLongo, canal).some(r => r.exit - r.entry > 500))
  assert.equal(zonesOnRoute(aoLongo, [canal]).length, 1)
  assert.equal(shortCrossingsOnRoute(aoLongo, [canal]).length, 0)
})

test('recálculo manda a direção do rider ao Mapbox (bearings) e ao Valhalla (heading)', async () => {
  const urls: string[] = []
  const orig = globalThis.fetch
  globalThis.fetch = (async (u: any) => { urls.push(String(u)); return new Response(JSON.stringify({ code: 'Ok', routes: [] }), { status: 200 }) }) as any
  try {
    const { fetchMapboxRoutes, fetchValhallaRoutes } = await import('../src/lib/navigation/routing')
    await fetchMapboxRoutes({ lat: 53.33, lng: -6.26 }, { lat: 53.34, lng: -6.25 }, 'driving-traffic', { heading: 271.6 })
    assert.match(decodeURIComponent(urls[0]), /bearings=272,60;(&|$)/)
    await fetchMapboxRoutes({ lat: 53.33, lng: -6.26 }, { lat: 53.34, lng: -6.25 }, 'driving-traffic', {})
    assert.ok(!urls[1].includes('bearings'))
    await fetchValhallaRoutes({ lat: 53.33, lng: -6.26 }, { lat: 53.34, lng: -6.25 }, 'driving', [], undefined, 90)
    assert.match(decodeURIComponent(urls[2]), /"heading":90,"heading_tolerance":60/)
  } finally { globalThis.fetch = orig }
})

test('rastreador: sair pela saída errada (afastar-se noutra direção) recalcula antes dos 35 m', () => {
  const tr = new RouteTracker(lRoute())
  let p: any = tr.update({ lng: A[0], lat: A[1], speed: 8, heading: 90 })
  const nearB = destination(B, 30, 270); p = tr.update({ lng: nearB[0], lat: nearB[1], accuracy: 8, speed: 8, heading: 90 })
  // na esquina a rota vira a norte; o rider segue para sul
  const seq = [8, 20, 30].map(d => destination(B, d, 180))
  for (const q of seq) p = tr.update({ lng: q[0], lat: q[1], accuracy: 8, speed: 8, heading: 180 })
  assert.ok(p.offRouteM < 35, 'ainda dentro da tolerância antiga')
  assert.ok(p.offRoute, 'mas já recalcula')
  // GPS fraco: não usa o atalho
  const tr2 = new RouteTracker(lRoute()); tr2.update({ lng: A[0], lat: A[1], speed: 8, heading: 90 })
  for (const q of seq) p = tr2.update({ lng: q[0], lat: q[1], accuracy: 40, speed: 8, heading: 180 })
  assert.ok(!p.offRoute)
})

import { isDetour, registerReroute, newChoiceState } from '../src/lib/navigation/riderChoice'
test('escolha do rider: à 2.ª recusa de uma rota segura com desvio passa a seguir o caminho dele', () => {
  const fast = { duration: 600, distance: 4000, _hits: [{}] }
  const safe = { duration: 780, distance: 5200, _hits: [] }
  assert.ok(isDetour(safe, fast))
  assert.ok(!isDetour(safe, { ...fast, _hits: [] }), 'sem zona na rápida não é desvio de segurança')
  assert.ok(!isDetour({ duration: 620, distance: 4100 }, fast), 'diferença pequena não conta')
  let s = newChoiceState()
  s = registerReroute(s, { leftDetour: true, moving: false, now: 0 }); assert.equal(s.rejects, 0, 'parado = ruído de GPS')
  s = registerReroute(s, { leftDetour: true, moving: true, now: 1000 }); assert.ok(!s.following)
  s = registerReroute(s, { leftDetour: true, moving: true, now: 60000 }); assert.ok(s.following)
  // recusas muito espaçadas não se somam
  let t = registerReroute(newChoiceState(), { leftDetour: true, moving: true, now: 0 })
  t = registerReroute(t, { leftDetour: true, moving: true, now: 6 * 60000 }); assert.ok(!t.following)
})

import { reportAppliesToDirection } from '../src/lib/reportRules'
import { nextReportAheadFree as livre, nextReportOnRoute as naRota } from '../src/lib/navigation/reportAhead'
test('sentido do report: polícia só avisa o mesmo lado da avenida; assalto avisa os dois', () => {
  assert.ok(reportAppliesToDirection('police', 90, 100))
  assert.ok(!reportAppliesToDirection('police', 90, 270), 'polícia do outro sentido não avisa')
  assert.ok(reportAppliesToDirection('police', null, 270), 'report antigo sem sentido avisa')
  assert.ok(reportAppliesToDirection('assault_robbery', 90, 270), 'assalto avisa os dois sentidos')
  assert.ok(reportAppliesToDirection('flooding', 90, 270))
  // sem navegação: rider vem para oeste numa avenida, polícia reportada por quem ia para leste
  const pos: LngLat = [-6.26, 53.34]
  const r = { id: 'p', inc: { type: 'police', heading: 90 } }
  const at = destination(pos, 150, 270)
  const rep = [{ ...r, lat: at[1], lng: at[0] }]
  const f = (x: any, h: number) => reportAppliesToDirection(x.inc.type, x.inc.heading, h)
  assert.equal(livre(pos, 270, rep, 250, 30, 40, f), null)
  assert.ok(livre(pos, 270, [{ ...rep[0], inc: { type: 'police', heading: 265 } }], 250, 30, 40, f))
  // com navegação: usa o sentido da rota no ponto do report
  const tr = new RouteTracker(lRoute())   // A → leste → B → norte → C
  const onEast = destination(A, 200, 90)
  const route = { coords: tr.coords, cum: (tr as any).cum }
  const mk = (h: number) => [{ id: 'x', lat: onEast[1], lng: onEast[0], inc: { type: 'police', heading: h } }]
  assert.ok(naRota(route as any, 0, 0, mk(85), 300, 35, f))
  assert.equal(naRota(route as any, 0, 0, mk(268), 300, 35, f), null)
})

import { sunAltitudeDeg, isNight } from '../src/lib/sun'
test('sol em Dublin: meio-dia de verão alto, meia-noite e 7h de novembro escuras, 13h de novembro dia', () => {
  const lat = 53.35, lng = -6.26
  assert.ok(sunAltitudeDeg(new Date('2026-06-21T12:30:00Z'), lat, lng) > 55)
  assert.ok(isNight(new Date('2026-11-18T00:00:00Z'), lat, lng))
  assert.ok(isNight(new Date('2026-11-18T07:00:00Z'), lat, lng), 'nascer do sol ~08:10')
  assert.ok(!isNight(new Date('2026-11-18T13:00:00Z'), lat, lng))
  assert.ok(isNight(new Date('2026-11-18T17:15:00Z'), lat, lng), 'pôr do sol ~16:25')
  assert.ok(!isNight(new Date('2026-11-18T16:20:00Z'), lat, lng))
})

import { findMapsUrl, destinoDeUrlGoogle, isShortMapsUrl, textoParaPesquisa } from '../src/lib/mapsLink'
test('link do Google Maps → destino', () => {
  const partilha = "Supermac's Tallaght\nMain St, Tallaght, Dublin 24\nhttps://maps.app.goo.gl/AbC123xyz"
  assert.equal(findMapsUrl(partilha), 'https://maps.app.goo.gl/AbC123xyz')
  assert.ok(isShortMapsUrl('https://maps.app.goo.gl/AbC123xyz'))
  const place = 'https://www.google.com/maps/place/Supermac%27s/@53.2880,-6.3700,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d53.28812!4d-6.37021!16s'
  assert.deepEqual(destinoDeUrlGoogle(place), { lat: 53.28812, lng: -6.37021, label: "Supermac's" })
  assert.deepEqual(destinoDeUrlGoogle('https://www.google.com/maps/dir/?api=1&destination=53.3498,-6.2603&travelmode=driving'), { lat: 53.3498, lng: -6.2603 })
  assert.deepEqual(destinoDeUrlGoogle('https://www.google.com/maps/dir/?api=1&destination=D24%20X4Y2'), { query: 'D24 X4Y2' })
  assert.deepEqual(destinoDeUrlGoogle('https://www.google.com/maps/dir/My+Location/53.29,-6.37/@53.3,-6.3,14z'), { lat: 53.29, lng: -6.37 })
  assert.deepEqual(destinoDeUrlGoogle('https://maps.google.com/?q=53.30,-6.36'), { lat: 53.30, lng: -6.36 })
  const consent = 'https://consent.google.com/m?continue=' + encodeURIComponent('https://www.google.com/maps/search/53.31,+-6.35?entry=tts')
  assert.deepEqual(destinoDeUrlGoogle(consent), { lat: 53.31, lng: -6.35 })
  assert.equal(textoParaPesquisa(partilha), "Supermac's Tallaght, Main St, Tallaght, Dublin 24")
})

test('link curto colado sem https ou com texto à volta', () => {
  assert.equal(findMapsUrl('maps.app.goo.gl/pq5RDGDDBbY9Fhp'), 'https://maps.app.goo.gl/pq5RDGDDBbY9Fhp')
  assert.equal(findMapsUrl('Ver no mapa: https://maps.app.goo.gl/pq5RDGDDBbY9Fhp?g_st=aw'), 'https://maps.app.goo.gl/pq5RDGDDBbY9Fhp')
})

import { variantesMorada } from '../src/lib/sharedDestination'
test('morada do Google: variantes para pesquisar', () => {
  const v = variantesMorada('Musashi Tallaght, UNIT A3, CROSS EAST, Tallaght, Dublin 24, D24 RX94')
  assert.equal(v[0], 'Musashi Tallaght, UNIT A3, CROSS EAST, Tallaght, Dublin 24, D24 RX94')
  assert.ok(v.includes('CROSS EAST, Tallaght, Dublin 24, D24 RX94'))
})

import { pareceDestinoExterno } from '../src/lib/sharedDestination'
test('caixa de pesquisa reconhece link do Google e coordenadas do Deliveroo', () => {
  assert.ok(pareceDestinoExterno('https://maps.app.goo.gl/FWRge1DxWWQcCUk77?g_st=ic'))
  assert.ok(pareceDestinoExterno('53.29355724,-6.383914948'))
  assert.ok(!pareceDestinoExterno('Tesco Cookstown'))
  assert.ok(!pareceDestinoExterno('D24 RX94'))
})

import { newAltState, shouldCheckAlt, ALT } from '../src/lib/navigation/altCheck'
test('alternativas: corrida curta sem trânsito não gasta pedidos; atraso dispara logo', () => {
  const t0 = 0
  // corrida de 7 min (420 s), a correr como previsto
  let s = newAltState(t0, 420)
  let pedidos = 0
  for (let t = 15; t <= 420; t += 15) {
    const restante = 420 - t
    if (shouldCheckAlt(s, t * 1000, restante, restante * 8)) { pedidos++; s.lastCheck = t * 1000; s.checks++ }
  }
  assert.ok(pedidos <= 1, `pedidos=${pedidos}`)
  // presa no trânsito: aos 90 s só fez 20 s do previsto → 70 s de atraso → verifica já
  const s2 = newAltState(t0, 600)
  assert.equal(shouldCheckAlt(s2, 90_000, 580, 4000), 'atraso')
  // nos últimos 3 min nunca
  assert.equal(shouldCheckAlt(newAltState(t0, 600), 500_000, 150, 1200), null)
  // corrida longa sem atraso: periódica a cada 3 min, máximo 4
  let s3 = newAltState(t0, 1800); let n = 0
  for (let t = 15; t <= 1800; t += 15) { const r = 1800 - t; if (shouldCheckAlt(s3, t * 1000, r, r * 8)) { n++; s3.lastCheck = t * 1000; s3.checks++ } }
  assert.ok(n >= 3 && n <= ALT.MAX_CHECKS, `n=${n}`)
})

// ── nov 2026: zoom dinâmico, chegada e exposição a zonas ──
import { navZoom, zoomPorVelocidade, zoomBoost, numeroDaPorta } from '../src/lib/navigation/cameraZoom'
import { zoneExposureM } from '../src/lib/navigation/zones'
import { escolherPorExposicao } from '../src/lib/navigation/routing'

test('zoom: afastado como o Google a andar e aproxima só perto da rotunda e do destino', () => {
  // 29/11 (vídeo ZIVO vs Google): a andar vê-se o horizonte — não pode ficar perto demais
  assert.ok(zoomPorVelocidade(25) <= 16.6 && zoomPorVelocidade(25) >= 16.3)
  assert.ok(zoomPorVelocidade(60) <= 16.0 && zoomPorVelocidade(60) >= 15.6)
  const longe = navZoom({ speedKmh: 25, distToManeuverM: 600, maneuverType: 'turn', remainingM: 3000 })
  const perto = navZoom({ speedKmh: 20, distToManeuverM: 40, maneuverType: 'turn', remainingM: 3000 })
  const rotunda = navZoom({ speedKmh: 20, distToManeuverM: 40, maneuverType: 'roundabout', remainingM: 3000 })
  assert.ok(perto > longe + 0.4, `${perto} vs ${longe}`)
  assert.ok(rotunda > perto)
  // "siga em frente" não aproxima; via rápida também não
  assert.equal(zoomBoost({ speedKmh: 20, distToManeuverM: 40, maneuverType: 'continue' }), 0)
  assert.equal(zoomBoost({ speedKmh: 70, distToManeuverM: 40, maneuverType: 'turn' }), 0)
  // a chegar: até ver as casas, sem passar o máximo
  const chegada = navZoom({ speedKmh: 10, distToManeuverM: 30, maneuverType: 'arrive', remainingM: 30 })
  assert.ok(chegada >= 17.6 && chegada <= 18.2, String(chegada))
})

test('número da porta a partir da morada', () => {
  assert.equal(numeroDaPorta('12 Main Street, Dublin 8'), '12')
  assert.equal(numeroDaPorta('Apartment 4, Spencer Dock'), '4')
  assert.equal(numeroDaPorta('Rua das Flores 27, Lisboa'), '27')
  assert.equal(numeroDaPorta('14B Clanbrassil St'), '14B')
  assert.equal(numeroDaPorta('Tesco Express'), null)
  assert.equal(numeroDaPorta(null), null)
})

test('rota rápida que cruza a mesma zona que a "segura" é escolhida', () => {
  const c: LngLat = DUB
  const z = fromFirestoreZone({ id: 'ex', areaName: 'Zona', lat: c[1], lng: c[0], radius: 300 })!
  const mk = (coords: LngLat[], dur: number) => ({ geometry: { coordinates: coords }, duration: dur, distance: 0 })
  // segura: corta 200 m da zona e dá a volta (12 min); rápida: corta 260 m e segue (5 min)
  const a = destination(c, 250, 180), b = destination(c, 250, 90)
  const segura = mk([...line(destination(c, 400, 200), a), ...line(a, destination(c, 150, 120)), ...line(destination(c, 150, 120), destination(c, 900, 120))], 720)
  const rapida = mk([...line(destination(c, 400, 200), a), ...line(a, b), ...line(b, destination(c, 600, 80))], 300)
  const eS = zoneExposureM(segura.geometry.coordinates as LngLat[], [z])
  const eR = zoneExposureM(rapida.geometry.coordinates as LngLat[], [z])
  assert.ok(eS >= 40, `segura ${eS}`)
  const r = escolherPorExposicao(segura, [segura, rapida], [z])
  console.log('exposicao', eS, eR)
  assert.ok(eR <= eS * 1.5 + 80, `eS=${eS} eR=${eR}`)
  assert.equal(r.route, rapida); assert.ok(r.trocou)
})

test('zona pequena que dá para evitar de todo continua evitada (mostra a rápida só como alternativa)', () => {
  const c: LngLat = DUB
  const z = fromFirestoreZone({ id: 'pq', areaName: 'Cruzamento', lat: c[1], lng: c[0], radius: 80 })!
  const mk = (coords: LngLat[], dur: number) => ({ geometry: { coordinates: coords }, duration: dur, distance: 0 })
  const rapida = mk(line(destination(c, 500, 270), destination(c, 500, 90)), 200)
  const p1 = destination(c, 300, 0)
  const segura = mk([...line(destination(c, 500, 270), p1), ...line(p1, destination(c, 500, 90))], 330)
  assert.equal(zoneExposureM(segura.geometry.coordinates as LngLat[], [z]), 0)
  const r = escolherPorExposicao(segura, [segura, rapida], [z])
  assert.equal(r.route, segura)
  assert.equal(r.fastAlt, rapida)
})

import { viragemRecusada, passaPor } from '../src/lib/navigation/skippedTurn'

test('entrada fechada: viragem recusada é guardada e a rota que volta a ela é detetada', () => {
  // estrada reta para leste 400 m, vira à esquerda (norte) numa entrada aos 200 m
  const a: LngLat = DUB, cruz = destination(DUB, 200, 90), fim = destination(cruz, 150, 0)
  const coords = [...line(a, cruz), ...line(cruz, fim).slice(1)]
  const tr = {
    steps: [{ maneuver: { type: 'depart' } }, { maneuver: { type: 'turn', modifier: 'left', location: cruz } }, { maneuver: { type: 'arrive' } }],
    maneuverAt: [0, 200, 350], length: 350,
    pointAt: (d: number): LngLat => d <= 200 ? destination(a, d, 90) : destination(cruz, d - 200, 0),
  }
  // estava a 30 m da viragem e seguiu em frente (60 m depois do cruzamento)
  const aqui = destination(cruz, 60, 90)
  const p = viragemRecusada(tr, { stepIdx: 1, distToManeuver: 30, along: 170 }, aqui)
  assert.ok(p, 'devia guardar o ponto')
  assert.ok(distM(p!, destination(cruz, 20, 0)) < 3)
  // rota nova que manda voltar e entrar na mesma entrada → passa pelo ponto
  assert.equal(passaPor([aqui, cruz, fim], [p!]), true)
  // rota pela outra entrada (mais à frente) → não passa
  const outra = destination(cruz, 250, 90)
  assert.equal(passaPor([aqui, outra, destination(outra, 150, 0)], [p!]), false)
  // fez a viragem → não é recusa
  assert.equal(viragemRecusada(tr, { stepIdx: 1, distToManeuver: 10, along: 190 }, destination(cruz, 25, 0)), null)
  // longe da viragem → não é recusa
  assert.equal(viragemRecusada(tr, { stepIdx: 1, distToManeuver: 150, along: 50 }, aqui), null)
  void coords
})

// ── nov 2026: parceiros (horários, filtro, anúncio perto) ──
import { disponivelAgora, textoHorario, proximaAbertura, filtrarParceiros, anuncioPerto, categoriaDe, textoDias } from '../src/lib/partners'

test('parceiros: desconto só em dias/horas menos movimentados', () => {
  const p: any = { id: 'a', name: 'Burrito', offer: '15% OFF', windows: [{ days: [1, 2, 3, 4, 5], from: '14:30', to: '17:00' }] }
  const seg15 = new Date(2026, 10, 23, 15, 0)   // segunda 15:00
  const seg18 = new Date(2026, 10, 23, 18, 0)
  const sab15 = new Date(2026, 10, 28, 15, 0)
  assert.equal(disponivelAgora(p, seg15), true)
  assert.equal(disponivelAgora(p, seg18), false)
  assert.equal(disponivelAgora(p, sab15), false)
  assert.equal(textoHorario(p), 'Seg–Sex 14:30–17:00')
  assert.equal(proximaAbertura(p, seg18), 'Amanhã às 14:30')
  assert.equal(proximaAbertura(p, sab15), 'Seg às 14:30')
  // sem horários = sempre; inativo = nunca
  assert.equal(disponivelAgora({ id: 'b', name: 'X', offer: 'y' } as any, seg18), true)
  assert.equal(disponivelAgora({ id: 'c', name: 'X', offer: 'y', active: false } as any, seg15), false)
  // passa da meia-noite (sexta 22:00–02:00 → sábado 01:00 vale)
  const noite: any = { id: 'd', name: 'Kebab', offer: 'Menu €6', windows: [{ days: [5], from: '22:00', to: '02:00' }] }
  assert.equal(disponivelAgora(noite, new Date(2026, 10, 28, 1, 0)), true)
  assert.equal(disponivelAgora(noite, new Date(2026, 10, 28, 3, 0)), false)
  assert.equal(textoDias([0, 6]), 'Fim de semana')
  assert.equal(categoriaDe({ category: 'food' } as any), 'restaurante')
})

test('parceiros: filtro e ordem (vale agora primeiro, depois mais perto) e anúncio no fim da entrega', () => {
  const aqui = { lat: 53.3438, lng: -6.2546 }
  const ps: any[] = [
    { id: 'longe', name: 'Longe', offer: '10%', category: 'restaurante', locations: [{ lat: 53.37, lng: -6.25 }], sponsored: true },
    { id: 'perto', name: 'Perto', offer: '15%', category: 'restaurante', locations: [{ lat: 53.3445, lng: -6.2550 }], sponsored: true },
    { id: 'fechado', name: 'Fechado', offer: '20%', category: 'cafe', locations: [{ lat: 53.3439, lng: -6.2547 }], windows: [{ days: [0], from: '03:00', to: '04:00' }], sponsored: true },
    { id: 'mec', name: 'Oficina', offer: '5%', category: 'mechanic', locations: [{ lat: 53.344, lng: -6.255 }] },
  ]
  const t = new Date(2026, 10, 23, 15, 0)
  const todos = filtrarParceiros(ps, { categorias: [], soAgora: false }, aqui, t).map(x => x.p.id)
  assert.deepEqual(todos.slice(0, 3), ['mec', 'perto', 'longe'])
  assert.equal(todos[3], 'fechado')
  assert.deepEqual(filtrarParceiros(ps, { categorias: ['restaurante'], soAgora: true }, aqui, t).map(x => x.p.id), ['perto', 'longe'])
  // anúncio: patrocinado, a valer agora, ≤ 1,5 km → "perto" (o "fechado" está mais perto mas fora de horas)
  assert.equal(anuncioPerto(ps, aqui, 1500, t)?.p.id, 'perto')
  assert.equal(anuncioPerto(ps, { lat: 53.5, lng: -6.0 }, 1500, t), null)
})


test('destino dentro de uma zona nunca é "só passagem" (há aviso antes de entrar)', () => {
  const c: LngLat = DUB
  const z = fromFirestoreZone({ id: 'casa', areaName: 'Teste casa', lat: c[1], lng: c[0], radius: 150 })!
  // rota vem de fora e acaba 40 m dentro da zona (entra ~40 m: seria "passagem curta")
  const borda = destination(c, 150, 270)
  const coords = line(destination(c, 800, 270), destination(c, 110, 270))
  assert.equal(isShortCrossing(coords, z), false)
  assert.equal(zonesOnRoute(coords, [z]).length, 1)
  void borda
})

test('destino em zona: lembrete a ~1 km e aviso antes de entrar', () => {
  const c: LngLat = DUB
  const z = fromFirestoreZone({ id: 'casa', areaName: 'Teste casa', lat: c[1], lng: c[0], radius: 150 })!
  const g = new ZoneAlertGuide([{ zone: z, entry: 5000, exit: 5100 }]).setDestino('casa')
  assert.equal(g.update(3000, new Set(), 25, 0).speak, null)
  const r1 = g.update(4100, new Set(), 25, 1000)
  assert.match(r1.speak ?? '', /destino fica dentro de zona de risco/)
  const r2 = g.update(4300, new Set(), 25, 2000)
  assert.match(r2.speak ?? '', /vais entrar em zona de risco.*O destino fica lá dentro/)
})

test('rastreador: virou para o lado contrário com GPS bom → recalcula em ~2 leituras (diag 25/11)', () => {
  const tr = new RouteTracker(lRoute())
  tr.update({ lng: A[0], lat: A[1], speed: 9, heading: 90 })
  const nearB = destination(B, 10, 270); tr.update({ lng: nearB[0], lat: nearB[1], accuracy: 10, speed: 9, heading: 90 })
  // a rota segue para norte; o rider vira para sul
  const q1 = destination(B, 6, 180); let p: any = tr.update({ lng: q1[0], lat: q1[1], accuracy: 10, speed: 9, heading: 180 })
  assert.ok(!p.offRoute, 'ainda na esquina')
  const q2 = destination(B, 16, 180); p = tr.update({ lng: q2[0], lat: q2[1], accuracy: 10, speed: 9, heading: 180 })
  assert.ok(p.offRoute, 'a 16 m e em sentido oposto já recalcula')
})

test('rastreador: entrou numa transversal (90°) com GPS bom → recalcula a ~14 m, como o Google (29/11)', () => {
  const tr = new RouteTracker(lRoute())
  tr.update({ lng: A[0], lat: A[1], speed: 6, heading: 90 })
  const nearB = destination(B, 8, 270); tr.update({ lng: nearB[0], lat: nearB[1], accuracy: 6, speed: 6, heading: 90 })
  // a rota vira para norte em B; o rider continua para leste (transversal errada)
  let p: any, leituras = 0
  for (const d of [5, 10, 15, 20, 25, 30]) {
    const q = destination(B, d, 90); p = tr.update({ lng: q[0], lat: q[1], accuracy: 6, speed: 6, heading: 90 }); leituras++
    if (p.offRoute) break
  }
  assert.ok(p.offRoute, 'recalculou')
  assert.ok(leituras <= 3, `recalculou só à leitura ${leituras}`)
  assert.ok(p.clearExit, 'saída clara permite recalcular sem os 8 s de espera')
})

test('seta: ao sair por outra rua solta da rota antiga ANTES do recálculo (rotatória presa, 09/12)', () => {
  const tr = new RouteTracker(lRoute())
  tr.update({ lng: A[0], lat: A[1], speed: 6, heading: 90 })
  const nearB = destination(B, 8, 270); let p: any = tr.update({ lng: nearB[0], lat: nearB[1], accuracy: 6, speed: 6, heading: 90 })
  assert.ok(setaNaRota(p), 'na rota: seta encaixada')
  // a rota vira para norte em B; o rider segue para leste
  let soltou = -1, recalculou = -1
  const ds = [5, 10, 15, 20, 25, 30]
  for (let i = 0; i < ds.length; i++) {
    const q = destination(B, ds[i], 90); p = tr.update({ lng: q[0], lat: q[1], accuracy: 6, speed: 6, heading: 90 })
    if (soltou < 0 && !setaNaRota(p)) soltou = i
    if (recalculou < 0 && p.offRoute) recalculou = i
  }
  assert.ok(soltou >= 0 && soltou <= recalculou, `seta soltou na leitura ${soltou}, recálculo na ${recalculou}`)
  assert.ok(ds[soltou] <= 15, `soltou só a ${ds[soltou]} m (antes ficava presa até 40 m)`)
  // a recalcular: a seta segue o GPS mesmo perto da rota
  assert.equal(setaNaRota({ offRouteM: 5, offRoute: false, afastando: false, precisao: 6 }, true), false)
})

test('seta: ruído de GPS a andar na rota mantém a seta encaixada', () => {
  const tr = new RouteTracker(lRoute())
  for (let i = 0; i < 25; i++) {
    const base = destination(A, 20 + i * 20, 90)
    const q = destination(base, i % 2 ? 6 : 1, i % 2 ? 0 : 180)
    const p = tr.update({ lng: q[0], lat: q[1], accuracy: 8, speed: 6, heading: 90 + (i % 2 ? 12 : -12) })
    assert.ok(setaNaRota(p), `seta saltou da rota na leitura ${i}`)
  }
})

test('rastreador: ruído de GPS (±6 m) a andar na rota não recalcula', () => {
  const tr = new RouteTracker(lRoute())
  let p: any
  for (let i = 0; i < 25; i++) {
    const base = destination(A, 20 + i * 20, 90)
    const q = destination(base, i % 2 ? 6 : 1, i % 2 ? 0 : 180)
    p = tr.update({ lng: q[0], lat: q[1], accuracy: 8, speed: 6, heading: 90 + (i % 2 ? 12 : -12) })
    assert.ok(!p.offRoute, `falso recálculo na leitura ${i}`)
  }
})

test('câmara: ao abrandar perto de uma viragem aproxima mais e fica mais de cima (29/11)', async () => {
  const { navPitch, navZoom } = await import('../src/lib/navigation/cameraZoom')
  const longe = { speedKmh: 25, distToManeuverM: 400, maneuverType: 'turn', maneuverModifier: 'left' }
  const perto = { speedKmh: 12, distToManeuverM: 30, maneuverType: 'turn', maneuverModifier: 'left' }
  assert.equal(navPitch(longe), 48)
  assert.ok(navPitch(perto) <= 34 && navPitch(perto) >= 30, `inclinação perto: ${navPitch(perto)}`)
  assert.ok(navZoom(perto) - navZoom(longe) >= 0.5, 'aproxima perto da viragem')
  // a 200 m ainda não aproxima (o Google também não)
  assert.equal(navPitch({ speedKmh: 25, distToManeuverM: 200, maneuverType: 'turn', maneuverModifier: 'right' }), 48)
  // em linha reta não muda
  assert.equal(navPitch({ speedKmh: 12, distToManeuverM: 30, maneuverType: 'continue' }), 48)
})

test('bike como o Google: tempo à velocidade de rider (7,7 km ≈ 26 min, 2,9 km ≈ 10 min)', async () => {
  const { retimeBike } = await import('../src/lib/navigation/routing')
  const r: any = { distance: 7700, duration: 1920, legs: [{ duration: 1920, steps: [{ duration: 960 }, { duration: 960 }] }] }
  retimeBike(r)
  assert.ok(Math.abs(r.duration / 60 - 26.4) < 0.5, String(r.duration / 60))
  assert.ok(Math.abs(r.legs[0].steps[0].duration - r.duration / 2) < 1)
  const r2: any = { distance: 2900, duration: 780, legs: [] }
  assert.ok(Math.abs(retimeBike(r2).duration / 60 - 9.9) < 0.5)
})

test('bike como o Google: junta rota de bike e de estrada e fica a mais curta, sem trânsito de carro', async () => {
  const { fetchMapboxRoutes } = await import('../src/lib/navigation/routing')
  const linha = (dx: number) => ({ type: 'LineString', coordinates: [[-6.40, 53.32], [-6.40 + dx, 53.30], [-6.38, 53.28]] })
  const orig = globalThis.fetch
  const urls: string[] = []
  globalThis.fetch = (async (u: any) => {
    const url = String(u); urls.push(url)
    const ciclo = url.includes('/cycling/')
    const routes = ciclo
      ? [{ distance: 7900, duration: 1920, geometry: linha(0.02), legs: [{ annotation: {} }] }]
      : [{ distance: 7700, duration: 780, geometry: linha(-0.02), legs: [{ annotation: { congestion: ['heavy'] } }] }]
    return { ok: true, json: async () => ({ code: 'Ok', routes }) } as any
  }) as any
  try {
    const rs: any[] = await fetchMapboxRoutes({ lat: 53.32, lng: -6.40 }, { lat: 53.28, lng: -6.38 }, 'cycling', { alternatives: true })
    assert.equal(rs[0].distance, 7700, 'a mais curta (pela estrada, como o Google) vem primeiro')
    assert.ok(Math.abs(rs[0].duration / 60 - 26.4) < 0.5)
    assert.equal(rs[0].legs[0].annotation.congestion, undefined)
    assert.equal(rs[0]._perfil, 'cycling', 'marcada como bike (linha verde)')
    assert.ok(urls.some(u => u.includes('/driving/') && decodeURIComponent(u).includes('motorway')), 'estrada sem autoestrada')
  } finally { globalThis.fetch = orig }
})

test('voz: cala em "mudou o nome da rua" e não antecipa manobra colada na anterior', () => {
  const steps: any[] = [
    { distance: 500, maneuver: { type: 'depart' }, name: 'A' },
    { distance: 120, maneuver: { type: 'new name', modifier: 'straight' }, name: 'B' },
    { distance: 300, maneuver: { type: 'turn', modifier: 'right', instruction: 'Vire à direita na C' }, name: 'C' },
  ]
  const v = new VoiceGuide(); v.next(steps, 0, 0, 8)
  const ditos: string[] = []
  for (let d = 400; d >= 0; d -= 10) { const s = v.next(steps, 1, d, 8); if (s) ditos.push(s) }
  assert.equal(ditos.length, 0, ditos.join(' | '))
  const v2 = new VoiceGuide(); v2.next(steps, 0, 0, 8)
  const ditos2: string[] = []
  for (let d = 120; d >= 0; d -= 10) { const s = v2.next(steps, 2, d, 8); if (s) ditos2.push(s) }
  assert.deepEqual(ditos2, ['Vire à direita na C']) // passo anterior de 120 m → só o aviso na hora
})
