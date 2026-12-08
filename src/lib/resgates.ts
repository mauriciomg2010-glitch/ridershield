// Resgates do Cartão ZIVO: o rider gera um código no restaurante parceiro e o funcionário
// confirma com o PIN do restaurante. Funções puras (testadas em tests/resgates.test.ts).
import { PartnerDoc, distanciaM, moradasDe, disponivelAgora } from './partners'

/** a até 150 m de uma morada do parceiro conta como "estava no restaurante" */
export const RAIO_PERTO_M = 150
/** o mesmo rider no mesmo parceiro: reaproveita o código pendente durante 15 min */
export const REUSO_MS = 15 * 60_000
/** tag NFC/QR: no máximo 1 confirmação por rider e restaurante a cada 3 h */
export const TAG_INTERVALO_MS = 3 * 60 * 60_000
/** endereço gravado nas tags (o mesmo onde os riders já têm sessão: app Android/PWA) */
export const ORIGEM_TAG = 'https://ridershield.vercel.app'

export function tokenValido(t: unknown): t is string {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{12,40}$/.test(t)
}

/** token secreto da tag (URL-safe) */
export function novoTokenTag(): string {
  const a = new Uint8Array(12)
  crypto.getRandomValues(a)
  return Array.from(a, b => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join('') + 'z'
}

export const linkDaTag = (token: string) => `${ORIGEM_TAG}/t/${token}`

/** PIN errado 5 vezes bloqueia esse código */
export const MAX_TENTATIVAS = 5

export function pinValido(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4}$/.test(pin)
}

/** código curto que o funcionário vê no ecrã (sem 0/1 para não confundir com O/I) */
export function gerarCodigo(rand: () => number = Math.random): string {
  const d = '23456789'
  let s = ''
  for (let i = 0; i < 4; i++) s += d[Math.floor(rand() * d.length)]
  return s
}

/** hora de Dublin (o servidor corre em UTC; o horário do desconto é hora local) */
export function agoraDublin(base: Date = new Date()): Date {
  return new Date(base.toLocaleString('en-US', { timeZone: 'Europe/Dublin' }))
}

export function distanciaAoParceiro(p: PartnerDoc, aqui: { lat: number; lng: number } | null): number | null {
  if (!aqui || !isFinite(aqui.lat) || !isFinite(aqui.lng)) return null
  const ls = moradasDe(p)
  if (!ls.length) return null
  return Math.round(Math.min(...ls.map(l => distanciaM(aqui, l))))
}

export function dentroDoHorario(p: PartnerDoc, base: Date = new Date()): boolean {
  return disponivelAgora(p, agoraDublin(base))
}

/** valor da conta digitado pelo funcionário (opcional): "12,50" → 12.5 */
export function lerValor(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(',', '.').replace(/[^\d.]/g, ''))
  return isFinite(n) && n > 0 && n < 1000 ? Math.round(n * 100) / 100 : null
}
