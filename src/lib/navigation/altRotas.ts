// src/lib/navigation/altRotas.ts — alternativas como o Google Maps (08/12)
// O Maurício comparou Tallaght → Liffey Valley: o Google ofereceu o caminho "por dentro"
// (R113/R136, sem autoestrada) e o ZIVO só deu rotas pela N4/M50. A Mapbox, com
// alternatives=true, quase sempre devolve variantes da mesma autoestrada.
// Solução: na escolha de rota de moto/carro pedimos também uma rota com exclude=motorway e
// juntamo-la como opção se for mesmo diferente e não for muito mais lenta.
import { overlap } from './habits'

type LngLat = [number, number]
interface R { duration: number; distance: number; geometry: { coordinates: LngLat[] }; [k: string]: any }

/** Quanto mais lenta (no máximo) pode ser a rota por dentro para entrar como opção. */
export const MAX_LENTIDAO = 1.6
/** Abaixo desta sobreposição com uma rota já listada, conta como caminho diferente. */
export const MAX_SOBREPOSICAO = 0.8
export const MAX_ROTAS = 4

export function juntarSemAutoestrada<T extends R>(rotas: T[], semAuto: T[]): T[] {
  if (!rotas.length) return semAuto.slice(0, 1).map(r => ({ ...r, _semAutoestrada: true }))
  const maisRapida = Math.min(...rotas.map(r => r.duration ?? Infinity))
  const out = [...rotas]
  for (const r of semAuto) {
    if (out.length >= MAX_ROTAS) break
    if (!(r.duration > 0) || r.duration > maisRapida * MAX_LENTIDAO) continue
    const c = r.geometry?.coordinates ?? []
    if (c.length < 2) continue
    // diferente de TODAS as já listadas (nos dois sentidos: uma rota curta pode caber dentro da outra)
    const repetida = out.some(o => {
      const oc = o.geometry?.coordinates ?? []
      return overlap(c, oc, 40) >= MAX_SOBREPOSICAO && overlap(oc, c, 40) >= MAX_SOBREPOSICAO
    })
    if (!repetida) out.push({ ...r, _semAutoestrada: true })
  }
  return out
}
