// src/lib/navigation/instructions.ts
// Textos das manobras no idioma do app e o "guia de voz" no estilo Google Maps:
// avisa com antecedência (ex.: "Em 300 metros, vire à direita") e de novo na hora da manobra.
import { idiomaAtual, tx } from '@/lib/idioma'
import type { Lang } from '@/lib/textos/def'

// Textos vêm de src/lib/textos/nav.ts no idioma do app (idiomaAtual). Em pt o resultado é igual ao antigo.
const MOD_KEY: Record<string, string> = {
  uturn: 'nav.m_uturn',
  'sharp right': 'nav.m_sharp_right',
  right: 'nav.m_right',
  'slight right': 'nav.m_slight_right',
  straight: 'nav.m_straight',
  'slight left': 'nav.m_slight_left',
  left: 'nav.m_left',
  'sharp left': 'nav.m_sharp_left',
}
/** ação da manobra ("vire à direita"); sem modificador conhecido → "continue" */
const acao = (m?: string) => tx(MOD_KEY[m ?? ''] ?? 'nav.m_continue')
const side = (m?: string): '' | '_l' | '_r' => (!m ? '' : m.includes('left') ? '_l' : m.includes('right') ? '_r' : '')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** junta a ação com a rua: 'na' (vire na Rua X), 'pela' (siga pela Rua X), 'para', 'rumo' */
const comRua = (modo: 'na' | 'pela' | 'para' | 'rumo', a: string, road: string) => (road ? tx(`nav.${modo}`, { acao: a, rua: road }) : a)

/** Instrução no idioma do app montada a partir do tipo/modificador da manobra (reserva quando não vem pronta). */
export function buildInstruction(step: any): string {
  const m = step?.maneuver ?? {}
  const type: string = m.type ?? ''
  const mod: string | undefined = m.modifier
  const road: string = step?.name || step?.ref || ''
  switch (type) {
    case 'depart': return road ? comRua('pela', tx('nav.dep'), road) : cap(tx('nav.m_straight'))
    case 'arrive': return mod && (mod.includes('left') || mod.includes('right')) ? tx(`nav.arr${side(mod)}`) : tx('nav.arrived')
    case 'turn': case 'end of road':
      if (mod === 'straight') return comRua('pela', cap(tx('nav.m_straight')), road)
      return comRua('na', cap(acao(mod)), road)
    case 'continue': case 'new name': case 'notification':
      if (mod === 'uturn') return comRua('na', cap(tx('nav.m_uturn')), road)
      if (mod && mod !== 'straight' && type === 'continue') return comRua('pela', cap(acao(mod)), road)
      return comRua('pela', cap(tx('nav.m_continue')), road)
    case 'merge': return road ? comRua('na', tx(`nav.merge${side(mod)}`), road) : tx('nav.via', { acao: tx(`nav.merge${side(mod)}`) })
    case 'on ramp': return comRua('para', tx(`nav.on${side(mod)}`), road)
    case 'off ramp': return comRua('para', tx(`nav.off${side(mod)}`), road)
    case 'fork': return comRua('na', tx(`nav.fork${side(mod)}`), road)
    case 'roundabout': case 'rotary':
      return m.exit ? comRua('para', tx('nav.rot_saida', { n: m.exit }), road) : comRua('rumo', tx('nav.rot_entre'), road)
    case 'roundabout turn': return tx('nav.rot_turn', { acao: acao(mod) })
    case 'exit roundabout': case 'exit rotary': return comRua('para', tx('nav.rot_sair'), road)
    case 'use lane': return comRua('pela', cap(acao(mod)), road)
    default: return comRua('pela', cap(tx('nav.m_continue')), road)
  }
}

// Detecta instrução que veio em inglês (ex.: rota antiga sem language=pt-BR)
const EN = /\b(turn|left|right|continue|head|keep|merge|roundabout|exit|arrive|destination|onto|toward|slight)\b/i
// idiomas em que o Mapbox E o Valhalla devolvem o texto no idioma do app (ver routing.ts);
// nos outros (hi, ar, yo, bn) o servidor pode responder em inglês → usamos sempre o nosso texto
const SERVIDOR_FALA = new Set<Lang>(['en', 'es', 'pl', 'ro'])

/** Texto da manobra para o painel: usa o do servidor e cai para o nosso se faltar (ou, em pt, vier em inglês). */
export function instructionText(step: any): string {
  const t: string = step?.maneuver?.instruction ?? ''
  const l = idiomaAtual()
  if (l === 'pt') {
    if (!t || EN.test(t)) return buildInstruction(step)
    return t.replace(/\.$/, '')
  }
  if (t && SERVIDOR_FALA.has(l)) return t.replace(/\.$/, '')
  // rota nova que começa "para trás": o motor marca a partida como retorno
  if (step?.maneuver?.type === 'depart' && step.maneuver.modifier === 'uturn') {
    return comRua('na', cap(tx('nav.m_uturn')), step?.name || step?.ref || '')
  }
  return buildInstruction(step)
}

/** Texto do painel: longe do destino mostra "Siga até o destino" em vez de "Você chegou". */
export function bannerText(step: any, distToManeuver: number): string {
  if (step?.maneuver?.type === 'arrive' && distToManeuver > 80) return tx('nav.ate_destino')
  return instructionText(step)
}

// Unidades por idioma (formas do plural do CLDR: Intl.PluralRules). Só a unidade muda; o número é o mesmo.
type Formas = { one: string; two?: string; few?: string; many?: string; other: string }
const UNIDADES: Record<Lang, { dec: string; m: Formas; km: Formas }> = {
  pt: { dec: ',', m: { one: 'metro', other: 'metros' }, km: { one: 'quilômetro', other: 'quilômetros' } },
  en: { dec: '.', m: { one: 'metre', other: 'metres' }, km: { one: 'kilometre', other: 'kilometres' } },
  es: { dec: ',', m: { one: 'metro', other: 'metros' }, km: { one: 'kilómetro', other: 'kilómetros' } },
  pl: { dec: ',', m: { one: 'metr', few: 'metry', many: 'metrów', other: 'metra' }, km: { one: 'kilometr', few: 'kilometry', many: 'kilometrów', other: 'kilometra' } },
  ro: { dec: ',', m: { one: 'metru', few: 'metri', other: 'de metri' }, km: { one: 'kilometru', few: 'kilometri', other: 'de kilometri' } },
  hi: { dec: '.', m: { one: 'मीटर', other: 'मीटर' }, km: { one: 'किलोमीटर', other: 'किलोमीटर' } },
  ar: { dec: '.', m: { one: 'متر', two: 'متر', few: 'أمتار', many: 'مترًا', other: 'متر' }, km: { one: 'كيلومتر', two: 'كيلومتر', few: 'كيلومترات', many: 'كيلومترًا', other: 'كيلومتر' } },
  yo: { dec: '.', m: { one: 'mítà', other: 'mítà' }, km: { one: 'kìlómítà', other: 'kìlómítà' } },
  bn: { dec: '.', m: { one: 'মিটার', other: 'মিটার' }, km: { one: 'কিলোমিটার', other: 'কিলোমিটার' } },
}
const unidades = () => UNIDADES[idiomaAtual()] ?? UNIDADES.en
const numero = (n: number) => String(n).replace('.', unidades().dec)
/** "300 metros" / "1,5 quilômetros" no idioma do app. `singular1=false` mantém o "1 quilômetros" antigo da voz da zona (só em pt). */
function comUnidade(n: number, f: Formas, singular1 = true): string {
  const l = idiomaAtual()
  let cat: keyof Formas = 'other'
  if (n === 1 && (singular1 || l !== 'pt')) cat = 'one'
  else if (n !== 1) {
    try { const c = new Intl.PluralRules(l).select(n); if (c === 'two' || c === 'few' || c === 'many') cat = c } catch { /* sem ICU */ }
  }
  const u = f[cat] ?? f.other
  return l === 'yo' ? `${u} ${numero(n)}` : `${numero(n)} ${u}`
}

/** Distância no estilo do Google: "50 m", "350 m", "1,2 km", "12 km". */
export function formatDistance(m: number): string {
  if (!isFinite(m) || m < 0) return ''
  if (m < 1000) {
    const r = m < 100 ? Math.round(m / 5) * 5 : m < 500 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50
    return r >= 1000 ? '1 km' : `${r} m`
  }
  const km = m / 1000
  return `${km < 10 ? km.toFixed(1).replace('.', unidades().dec) : Math.round(km)} km`
}

/** Distância falada: "300 metros", "1 quilômetro", "1,5 quilômetros". */
export function spokenDistance(m: number, singular1 = true): string {
  const u = unidades()
  if (m >= 950) return comUnidade(Math.round(m / 100) / 10, u.km, singular1)
  const r = m >= 100 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10)
  return comUnidade(r, u.m)
}

/** Tempo: "8 min", "1 h 05 min". */
export function formatDuration(s: number): string {
  const min = Math.max(1, Math.round(s / 60))
  if (min < 60) return tx('nav.du_min', { n: min })
  const h = Math.floor(min / 60), r = min % 60
  return r ? tx('nav.du_hmin', { h, m: String(r).padStart(2, '0') }) : tx('nav.du_h', { h })
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/**
 * Decide o que falar a cada atualização de posição.
 * - aviso antecipado (distâncias maiores em velocidade alta)
 * - aviso "agora" alguns segundos antes da manobra, encadeando a seguinte se estiver perto
 * - cada aviso é falado uma única vez por manobra
 */
export class VoiceGuide {
  private said = new Set<string>()
  private lastStep = -1
  private lastPromptAt = new Map<number, number>()  // distância em que o último aviso da manobra foi falado

  reset() { this.said.clear(); this.lastStep = -1; this.lastPromptAt.clear() }

  next(steps: any[], stepIdx: number, distToManeuver: number, speedMps: number, nextGap?: number): string | null {
    const step = steps[stepIdx]
    if (!step) return null
    const type = step.maneuver?.type
    const v = Math.max(0, speedMps || 0)
    const text = instructionText(step)

    // Acabou de completar uma manobra e a próxima está longe → "Siga por 2 km"
    if (stepIdx !== this.lastStep) {
      const first = this.lastStep === -1
      this.lastStep = stepIdx
      if (first) {
        // início da navegação: "Siga para norte na Rua X por 2 quilômetros"
        const start = steps[0]?.maneuver?.type === 'depart' ? instructionText(steps[0]) : tx('nav.siga_rota')
        if (distToManeuver > 1500 && type !== 'arrive') return tx('nav.por', { acao: start, dist: spokenDistance(distToManeuver) })
        if (distToManeuver > 250) return start
      } else if (distToManeuver > 3000 && type !== 'arrive') {
        // 08/12 (Maurício: voz demais): "Siga em frente por…" só em retas longas (antes 1,5 km)
        this.said.add(`${stepIdx}:start`)
        return tx('nav.reto_por', { dist: spokenDistance(distToManeuver) })
      }
    }

    // 08/12 (Maurício: "a voz fala muito seguido"): 1 aviso antecipado + 1 na hora (antes 2 + 1),
    // nada em manobras que só seguem em frente/mudam de nome, e sem aviso antecipado quando a
    // manobra vem logo depois da anterior (o "Depois, …" já a anunciou)
    if (type === 'new name' || type === 'notification' || ((type === 'continue' || type === 'use lane') && (!step.maneuver?.modifier || step.maneuver.modifier === 'straight'))) {
      this.said.add(`${stepIdx}:now`); return null
    }
    const far = v > 14 ? [800] : v > 5 ? [200] : [120]
    const antes = steps[stepIdx - 1]?.distance
    const curta = typeof antes === 'number' && antes < far[0] * 1.3
    const nowAt = Math.max(v > 5 ? 35 : 15, v * 4)

    if (type === 'arrive') {
      // "Você chegou ao destino" é falado pela tela quando a chegada é confirmada
      if (distToManeuver <= nowAt + 10) { this.said.add(`${stepIdx}:now`); return null }
      if (distToManeuver <= far[1] && distToManeuver > nowAt + 30 && !this.said.has(`${stepIdx}:f1`)) {
        this.said.add(`${stepIdx}:f1`)
        return tx('nav.em_destino', { dist: spokenDistance(distToManeuver) })
      }
      return null
    }

    if (distToManeuver <= nowAt) {
      if (this.said.has(`${stepIdx}:now`)) return null
      this.said.add(`${stepIdx}:now`); this.said.add(`${stepIdx}:f0`); this.said.add(`${stepIdx}:f1`)
      const nx = steps[stepIdx + 1]
      if (nx && nextGap != null && nextGap < 120 && nx.maneuver?.type !== 'arrive') {
        return tx('nav.depois', { a: text, b: lower(instructionText(nx)) })
      }
      return text
    }
    for (let k = 0; k < far.length; k++) {
      if (curta) break
      const key = `${stepIdx}:f${k}`
      // fala quando entra na faixa do limiar (com folga para GPS que pula)
      if (distToManeuver <= far[k] && distToManeuver > (far[k + 1] ?? nowAt) + 20 && !this.said.has(key)) {
        for (let j = 0; j <= k; j++) this.said.add(`${stepIdx}:f${j}`)
        // não repete o mesmo aviso se o anterior foi há menos de 100 m (trechos curtos)
        const prev = this.lastPromptAt.get(stepIdx)
        if (prev != null && prev - distToManeuver < 100) return null
        this.lastPromptAt.set(stepIdx, distToManeuver)
        return tx('nav.em', { dist: spokenDistance(distToManeuver), acao: lower(text) })
      }
    }
    return null
  }
}
