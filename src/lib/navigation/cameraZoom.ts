// Zoom da câmara na navegação (estilo Google Maps).
// 1) Base pela velocidade: mais perto do que antes (pedido do Maurício: ver bem a rua certa).
// 2) Ao aproximar de uma manobra (curva, rotunda, saída) a devagar, aproxima aos poucos para
//    mostrar exatamente em que rua entrar — mais ainda em rotundas.
// 3) Nos últimos metros até ao destino aproxima até se verem os números das casas.

export const NAV_ZOOM_MAX = 18.6

// Medido nos vídeos do Google Maps (22 nov 2026): a ~15 km/h as casas aparecem grandes (≈ z17,2) e
// mesmo a 60–70 km/h o Google quase não afasta (≈ z16,4). O diagnóstico também mostrou o Maurício
// a aproximar à mão até 16,9 quando o ZIVO estava em 15,1.
// 29/11: vídeo do Maurício ZIVO vs Google (R136, Brookfield Rd, Fortunestown Way): o Google
// fica bem mais afastado e vê o horizonte; o ZIVO estava perto demais o tempo todo.
export function zoomPorVelocidade(speedKmh: number): number {
  if (!speedKmh || speedKmh < 5) return 17.0   // parado / a pé
  if (speedKmh < 15)             return 16.8   // bicicleta / trânsito lento
  if (speedKmh < 30)             return 16.5   // cidade
  if (speedKmh < 50)             return 16.1   // avenidas
  if (speedKmh < 70)             return 15.8
  if (speedKmh < 90)             return 15.5
  return 15.2                                  // via rápida
}

const ROTUNDA = new Set(['roundabout', 'rotary', 'roundabout turn', 'exit roundabout', 'exit rotary'])
const SEM_MANOBRA = new Set(['depart', 'continue', 'new name', 'notification'])

export interface ZoomInput {
  speedKmh: number
  distToManeuverM?: number | null
  remainingM?: number | null
  maneuverType?: string | null
  maneuverModifier?: string | null
}

/** 0..1: quão "em cima" de uma viragem está (perto e a abrandar). 0 = longe ou em linha reta. */
export function pertoDaViragem(i: ZoomInput): number {
  const v = i.speedKmh || 0
  const d = i.distToManeuverM
  const tipo = i.maneuverType ?? ''
  const reto = SEM_MANOBRA.has(tipo) || (i.maneuverModifier === 'straight' && !ROTUNDA.has(tipo))
  if (d == null || d < 0 || v >= 50 || tipo === 'arrive' || reto) return 0
  // 29/11 (vídeo): só nos últimos ~130 m antes da viragem — a 200–300 m o Google ainda está afastado
  const RAIO = 130
  if (d >= RAIO) return 0
  const t = Math.min(1, (RAIO - d) / (RAIO - 25))   // 130 m → 0 ; 25 m → 1
  // 29/11 (Maurício): o Google aproxima sobretudo quando se ABRANDA para entrar na rua.
  // A ≤ 20 km/h conta inteiro; a 40+ km/h só metade.
  const lento = v <= 20 ? 1 : v >= 40 ? 0.5 : 1 - (v - 20) / 40
  return t * lento
}

/** Quanto aproximar (0..1) por causa da manobra ou do destino. */
export function zoomBoost(i: ZoomInput): number {
  let boost = 0
  const tipo = i.maneuverType ?? ''
  const v = i.speedKmh || 0
  const perto = pertoDaViragem(i)
  if (perto > 0) boost = (ROTUNDA.has(tipo) ? 0.85 : 0.7) * perto
  const r = i.remainingM
  if (r != null && r >= 0 && r < 300 && v < 50) {
    const t = Math.min(1, (300 - r) / (300 - 40))
    boost = Math.max(boost, 0.9 * t)
  }
  return boost
}

/** Inclinação da câmara: perto de uma viragem fica mais "de cima" para se ver bem a rua certa. */
export const NAV_PITCH_BASE = 48
export const NAV_PITCH_VIRAGEM = 32   // mais de cima, mas sem ficar plano (22° tirava o horizonte)
export function navPitch(i: ZoomInput): number {
  return NAV_PITCH_BASE - (NAV_PITCH_BASE - NAV_PITCH_VIRAGEM) * pertoDaViragem(i)
}

export function navZoom(i: ZoomInput, bias = 0): number {
  return Math.min(NAV_ZOOM_MAX, zoomPorVelocidade(i.speedKmh) + bias + zoomBoost(i))
}

/** Número da porta no início/fim da morada ("12 Main St" ou "Main St 12" → "12"). */
export function numeroDaPorta(morada?: string | null): string | null {
  if (!morada) return null
  const primeira = morada.split(',')[0].trim()
  const m = primeira.match(/^(\d{1,4}[a-zA-Z]?)\b/) || primeira.match(/\b(\d{1,4}[a-zA-Z]?)$/)
    || primeira.match(/^(?:apt|apartment|unit|flat|no\.?|nº)\s*(\d{1,4}[a-zA-Z]?)/i)
  return m ? m[1] : null
}
