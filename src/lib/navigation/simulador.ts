// src/lib/navigation/simulador.ts — simulação de navegação A → B (08/12)
// O Maurício quer testar rotas em casa, como no Google Maps: escolher outro ponto de partida
// no mapa e "andar" a rota sem sair do lugar. Aqui fica só a matemática (testada em
// tests/simulador.test.ts); quem alimenta o GPS falso é o MapView.
import { distM, bearing, LngLat } from './geo'

/** Velocidade da simulação em m/s por perfil (próximo do que os riders fazem em Dublin). */
export function velocidadeSim(perfil: string): number {
  if (perfil === 'cycling') return 17.5 / 3.6
  if (perfil === 'walking') return 5 / 3.6
  return 30 / 3.6 // moto/carro em cidade
}

/** Distância ao longo da rota do ponto da rota mais perto de p (projeção nos segmentos). */
export function distanciaAoLongo(coords: LngLat[], p: LngLat): number {
  if (coords.length < 2) return 0
  let acc = 0, melhor = Infinity, melhorAt = 0
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i]
    const seg = distM(a, b)
    // projeção aproximada (plano local): t em [0,1]
    const kx = Math.cos(a[1] * Math.PI / 180)
    const ax = a[0] * kx, ay = a[1], bx = b[0] * kx, by = b[1], px = p[0] * kx, py = p[1]
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
    const q: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const d = distM(q, p)
    if (d < melhor) { melhor = d; melhorAt = acc + seg * t }
    acc += seg
  }
  return melhorAt
}

/** Ponto e rumo a `s` metros do início da rota (fica no fim se passar do comprimento). */
export function pontoAoLongo(coords: LngLat[], s: number): { p: LngLat; rumo: number; fim: boolean } {
  if (coords.length < 2) return { p: coords[0] ?? [0, 0], rumo: 0, fim: true }
  let acc = 0
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i]
    const seg = distM(a, b)
    if (seg > 0 && acc + seg >= s) {
      const t = Math.max(0, (s - acc) / seg)
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], rumo: bearing(a, b), fim: false }
    }
    acc += seg
  }
  const n = coords.length
  return { p: coords[n - 1], rumo: bearing(coords[n - 2], coords[n - 1]), fim: true }
}

/** Próxima posição simulada: projeta a posição atual na rota (segue recálculos) e avança `passo` metros. */
export function avancar(coords: LngLat[], atual: LngLat, passo: number) {
  return pontoAoLongo(coords, distanciaAoLongo(coords, atual) + passo)
}
