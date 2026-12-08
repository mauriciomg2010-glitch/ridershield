// Avaliações rider ⇄ mecânico e cálculo da chegada. Funções puras (tests/servicos.test.ts).
import { distanciaM } from './partners'

/** nova média depois de mais uma nota (1–5) */
export function novaMedia(soma: number | undefined, n: number | undefined, estrelas: number) {
  const e = Math.max(1, Math.min(5, Math.round(estrelas)))
  const s = (soma ?? 0) + e, c = (n ?? 0) + 1
  return { soma: s, n: c, media: Math.round((s / c) * 10) / 10 }
}

/** distância em linha reta e tempo estimado (bike/moto na cidade ~18 km/h, +25% pelas ruas) */
export function chegada(a: { lat: number; lng: number } | null, b: { lat: number; lng: number } | null, kmh = 18) {
  if (!a || !b) return null
  const m = distanciaM(a, b)
  const min = Math.max(1, Math.round(((m * 1.25) / 1000 / kmh) * 60))
  return { m: Math.round(m), min }
}

export const textoDist = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`)

/** o pedido ainda precisa da nota de alguém? Só pedidos concluídos depois da regra (têm concluidoEm):
 *  os testes antigos, concluídos antes, não travam ninguém. */
export const faltaNotaDoRider = (r: { status?: string; notaDoRider?: unknown; respondedBy?: string | null; concluidoEm?: unknown }) =>
  r.status === 'completed' && !!r.respondedBy && !!r.concluidoEm && !r.notaDoRider
export const faltaNotaDoMecanico = (r: { status?: string; notaDoMecanico?: unknown; concluidoEm?: unknown }) =>
  r.status === 'completed' && !!r.concluidoEm && !r.notaDoMecanico

/** o alerta no celular do mecânico dura 2 min; à espera há mais de 5 min = ninguém aceitou */
export const PENDENTE_MAX_MS = 5 * 60_000

/** pedidos "à espera" que já não fazem sentido: velhos, ou mais antigos que um pedido já aceite/concluído */
export function pendentesParaFechar(lista: { id: string; status?: string; t: number }[], agora = Date.now()): string[] {
  const ultimoAtendido = Math.max(0, ...lista.filter(x => x.status === 'accepted' || x.status === 'completed').map(x => x.t))
  return lista.filter(x => x.status === 'pending' && (agora - x.t > PENDENTE_MAX_MS || x.t <= ultimoAtendido)).map(x => x.id)
}
