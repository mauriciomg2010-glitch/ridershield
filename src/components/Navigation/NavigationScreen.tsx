// src/components/Navigation/NavigationScreen.tsx
'use client'
import { useEffect, useRef, useCallback, useState } from 'react'
import { isVoiceMuted, setVoiceMuted } from '@/lib/voicePref'
import { diag } from '@/lib/diagnostics'
import ManeuverIcon, { roundaboutExitAngle } from './ManeuverIcon'
import ReportPromptCard from '@/components/Report/ReportPromptCard'
import { INCIDENT_TYPES } from '@/data/incidentTypes'
import { Incident } from '@/types'
import { VoiceGuide, bannerText, formatDistance, formatDuration, spokenDistance } from '@/lib/navigation/instructions'
import type { ZoneAlertState } from '@/lib/navigation/zoneAlert'
import ZoneAlertBanner, { eAvisoDeDestino } from './ZoneAlertBanner'
import { paleta } from '@/lib/googleLook'
import { useLang } from '@/contexts/LangContext'
import { idiomaAtual, tx } from '@/lib/idioma'
import type { Lang } from '@/lib/textos/def'

// Voz da navegação no idioma do app: vozes preferidas por ordem; sem nenhuma, fala com o código do idioma.
const VOZ_TAG: Record<Lang, string> = { pt: 'pt-BR', en: 'en-IE', es: 'es-ES', pl: 'pl-PL', ro: 'ro-RO', hi: 'hi-IN', ar: 'ar-SA', yo: 'yo-NG', bn: 'bn-IN' }
const VOZ_PREF: Record<Exclude<Lang, 'pt'>, string[]> = {
  en: ['en-IE', 'en-GB', 'en-US'], es: ['es-ES', 'es-US', 'es-MX'], pl: ['pl-PL'], ro: ['ro-RO'], hi: ['hi-IN'],
  ar: ['ar-SA', 'ar-AE', 'ar-EG'], yo: ['yo-NG'], bn: ['bn-IN', 'bn-BD'],
}
const normLang = (l: string) => (l || '').replace('_', '-').toLowerCase()
function filtrosVoz(l: Lang): Array<(v: SpeechSynthesisVoice) => boolean> {
  if (l === 'pt') return [
    v => v.lang === 'pt-BR' && v.name.toLowerCase().includes('francisca'),
    v => v.lang === 'pt-BR' && v.name.toLowerCase().includes('luciana'),
    v => v.lang === 'pt-BR' && v.name.toLowerCase().includes('vitoria'),
    v => v.lang === 'pt-BR' && !v.name.toLowerCase().includes('male'),
    v => v.lang === 'pt-BR',
    v => v.lang === 'pt-PT',
    v => v.lang.startsWith('pt'),
  ]
  const tags = VOZ_PREF[l].map(x => x.toLowerCase())
  return [
    ...tags.map(tag => (v: SpeechSynthesisVoice) => normLang(v.lang) === tag && !v.name.toLowerCase().includes('male')),
    ...tags.map(tag => (v: SpeechSynthesisVoice) => normLang(v.lang) === tag),
    v => normLang(v.lang).startsWith(l),
  ]
}

interface Props {
  isNavigating: boolean
  currentStep: any
  nextStep?: any
  steps?: any[]
  stepIdx?: number
  nextGap?: number          // metros entre a próxima manobra e a seguinte
  speedMps?: number
  hasArrived?: boolean
  /** mapa noturno: painéis escuros como o Google Maps à noite */
  noite?: boolean
  distToNext: number
  remainingDist: number
  remainingSec?: number
  navEta: number
  riskOnRoute: boolean
  navModeKey: string
  isRecalculating: boolean
  onCancel: () => void
  northLocked: boolean
  navBearing: number
  onToggleNorth: () => void
  onSOS?: () => void
  onReport?: () => void
  /** 08/12: visão geral da rota (norte para cima, de cima) — volta com Recentralizar */
  onOverview?: () => void
  totalDist?: number
  speed?: number
  heading?: number
  hideControls?: boolean
  nearbyIncident?: Incident | null
  /** limite de velocidade (km/h) da rua atual, quando conhecido */
  speedLimit?: number | null
  onCloseIncident?: () => void
  safeAlt?: 'checking' | 'yes' | 'no' | 'none-needed' | null
  /** rota escolhida pelo rider: mostra o botão para trocar para a outra */
  modoRota?: 'segura' | 'rapida' | null
  onSwitchToFast?: () => void
  destZone?: { id: string; name: string } | null
  /** 'ahead' = aviso antes de chegar; 'passed' = já passou, pergunta se ainda está */
  incidentPhase?: 'ahead' | 'passed'
  incidentDist?: number | null
  currentUserId?: string
  onVoteIncident?: (id: string, vote: 'confirm' | 'deny') => void
  zoneAlert?: ZoneAlertState | null
  zoneSpeech?: { id: number; text: string } | null
  onSwitchToSafe?: () => void
}

export default function NavigationScreen({
  isNavigating,
  currentStep,
  nextStep,
  steps = [],
  stepIdx = 0,
  nextGap,
  speedMps = 0,
  hasArrived = false,
  noite = false,
  distToNext,
  remainingDist,
  remainingSec,
  navEta,
  riskOnRoute,
  navModeKey,
  isRecalculating,
  onCancel,
  northLocked,
  navBearing,
  onToggleNorth,
  onSOS,
  onReport,
  onOverview,
  totalDist = 0,
  speed = 0,
  heading = 0,
  hideControls = false,
  nearbyIncident = null,
  speedLimit = null,
  onCloseIncident,
  safeAlt = null,
  modoRota = null,
  onSwitchToFast,
  destZone = null,
  incidentPhase = 'passed',
  incidentDist = null,
  currentUserId,
  onVoteIncident,
  zoneAlert = null,
  zoneSpeech = null,
  onSwitchToSafe,
}: Props) {
  const { t, lang } = useLang()
  const [muted, setMuted] = useState(() => isVoiceMuted())
  const [voting, setVoting] = useState(false)
  const [barraAberta, setBarraAberta] = useState(false)
  const avisoDestino = eAvisoDeDestino(zoneAlert, destZone)
  useEffect(() => { if (!avisoDestino) setBarraAberta(false) }, [avisoDestino])
  // Cache voices — on mobile they load asynchronously after mount
  const voicesRef = useRef<SpeechSynthesisVoice[]>([])

  // Load and cache voices; re-fires on voiceschanged (iOS/Android async load)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return
    const load = () => { voicesRef.current = window.speechSynthesis.getVoices() }
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])

  const getVoice = useCallback((): SpeechSynthesisVoice | null => {
    const voices = voicesRef.current.length
      ? voicesRef.current
      : (typeof window !== 'undefined' ? window.speechSynthesis?.getVoices() ?? [] : [])
    const filters = filtrosVoz(idiomaAtual())
    for (const f of filters) {
      const voice = voices.find(f)
      if (voice) return voice
    }
    return null
  }, [])

  const speak = useCallback((text: string) => {
    diag('voz', { texto: text, mudo: muted })
    if (typeof window === 'undefined' || !window.speechSynthesis) return
    if (muted) return
    // não corta a frase que está sendo falada (ex.: aviso de zona); só descarta fila antiga
    if (window.speechSynthesis.pending) window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    const voice = getVoice()
    if (voice) utterance.voice = voice
    const l = idiomaAtual()
    utterance.lang = l === 'pt' ? 'pt-BR' : voice?.lang || VOZ_TAG[l] || l
    utterance.rate = 0.9
    utterance.pitch = 1.0
    utterance.volume = 1
    window.speechSynthesis.speak(utterance)
  }, [getVoice, muted])

  // Guia de voz estilo Google Maps: aviso antecipado ("Em 300 metros, vire à direita"),
  // aviso na hora da manobra e "Siga em frente por 2 km" quando a próxima está longe.
  // (Antes falava uma única vez, logo depois da manobra anterior, e às vezes em inglês.)
  const guideRef = useRef(new VoiceGuide())
  const guideStepsRef = useRef<any[] | null>(null)
  useEffect(() => {
    if (!isNavigating || muted || !steps.length || hasArrived) {
      if (isNavigating) diag('voz-pausa', { mudo: muted, passos: steps.length, chegou: hasArrived, passo: stepIdx, ate: Math.round(distToNext) }, 10000)
      return
    }
    // Rota nova (recálculo / troca de rota) → recomeça os avisos
    if (guideStepsRef.current !== steps) { guideStepsRef.current = steps; guideRef.current.reset() }
    const text = guideRef.current.next(steps, stepIdx, distToNext, speedMps, nextGap)
    if (text) speak(text)
    else diag('voz-nada', { passo: stepIdx, tipo: steps[stepIdx]?.maneuver?.type, ate: Math.round(distToNext), vel: +speedMps.toFixed(1) }, 3000)
  }, [isNavigating, steps, stepIdx, distToNext, speedMps, nextGap, muted, hasArrived, speak])

  useEffect(() => {
    if (hasArrived && isNavigating && !muted) speak(tx('nav.arrived'))
  }, [hasArrived, isNavigating, muted, speak])

  // Modo alerta: avisos de zona de risco
  const lastZoneSpeechRef = useRef(0)
  useEffect(() => {
    if (!isNavigating || muted || !zoneSpeech || zoneSpeech.id === lastZoneSpeechRef.current) return
    lastZoneSpeechRef.current = zoneSpeech.id
    speak(zoneSpeech.text)
  }, [isNavigating, muted, zoneSpeech, speak])

  const lastRecalcSpeechRef = useRef(0)
  // Announce recalculation
  useEffect(() => {
    // no máximo 1 vez a cada 30 s (antes repetia a cada recálculo, até 5 vezes seguidas numa rotatória)
    if (isRecalculating && !muted && Date.now() - lastRecalcSpeechRef.current > 30_000) {
      lastRecalcSpeechRef.current = Date.now()
      speak(tx('nav.voz_recalc'))
    }
  }, [isRecalculating, speak, muted])

  // Cancel speech on nav end
  useEffect(() => {
    if (!isNavigating) {
      window.speechSynthesis?.cancel()
      guideRef.current.reset()
      guideStepsRef.current = null
    }
    return () => { window.speechSynthesis?.cancel() }
  }, [isNavigating])

  // Voz: avisa uma vez por report, antes de chegar
  const spokenIncidentRef = useRef<string | null>(null)
  useEffect(() => {
    if (!isNavigating || muted || !nearbyIncident || incidentPhase !== 'ahead') return
    if (spokenIncidentRef.current === nearbyIncident.id) return
    spokenIncidentRef.current = nearbyIncident.id
    // nome do tipo no idioma do app (pelo id; o label gravado em INCIDENT_TYPES é pt)
    const chave = `nav.inc_${nearbyIncident.type}`
    const traduzido = tx(chave)
    const label = traduzido !== chave ? traduzido : INCIDENT_TYPES.find(it => it.id === nearbyIncident.type)?.label ?? tx('nav.inc_generic')
    speak(incidentDist != null && incidentDist >= 30
      ? tx('nav.inc_dist', { tipo: label, dist: spokenDistance(incidentDist) })
      : tx('nav.inc_frente', { tipo: label }))
  }, [isNavigating, muted, nearbyIncident, incidentPhase, incidentDist, speak])

  // Reset voting state when incident panel closes
  useEffect(() => {
    if (!nearbyIncident) setVoting(false)
  }, [nearbyIncident])

  if (!isNavigating) return null

  const arrivalTime = new Date(Date.now() + (remainingSec ?? navEta * 60) * 1000)
  const arrivalStr = arrivalTime.toLocaleTimeString(lang === 'pt' ? 'pt-BR' : lang, { hour: '2-digit', minute: '2-digit' })

  const T = paleta(noite)
  // nome da rua onde o rider está (pílula por baixo da seta, como o Google)
  const ruaAtual = ((steps[stepIdx]?.name as string) || '').split(/[;,]/)[0].trim()

  return (
    <>
      {/* Limite da rua + velocidade (como no Google Maps). Passou do limite → número a vermelho */}
      {(speed > 0 || speedLimit) && !nearbyIncident && (
        <div className="absolute z-[601]" style={{ bottom: 'calc(100px + env(safe-area-inset-bottom, 0px))', left: 14, display: 'flex', alignItems: 'flex-end', gap: 6 }}>
          {speedLimit ? (
            <div style={{
              width: 46, height: 46, borderRadius: '50%', background: 'white', border: '4px solid #d93025',
              boxShadow: '0 1px 4px rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 17, fontWeight: 800, color: '#202124',
            }}>{speedLimit}</div>
          ) : null}
          <div style={{
            width: 54, height: 54, borderRadius: '50%', background: T.botao,
            color: speedLimit && speed > speedLimit + 4 ? '#f28b82' : T.painelTexto, boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
          }}>
            <span style={{ fontSize: 19, fontWeight: 700 }}>{speed > 0 ? speed : '--'}</span>
            <span style={{ fontSize: 9, fontWeight: 600, color: T.painelSub, marginTop: 2 }}>km/h</span>
          </div>
        </div>
      )}

      {/* Barra de navegação (estilo Google Maps): seta grande + distância à esquerda,
          estrada em letra grande à direita, "Depois" quando a próxima manobra vem logo a seguir */}
      {currentStep && (() => {
        const tipo = currentStep.maneuver?.type ?? ''
        const mod = currentStep.maneuver?.modifier ?? ''
        const chegando = tipo === 'arrive'
        const longeDoFim = chegando && distToNext > 80
        const isRot = /roundabout|rotary/.test(tipo)
        const exitN = currentStep.maneuver?.exit
        const via = (currentStep.name || '').trim()
        // Como o Google: título curto. Saídas sem nome ("Pegue a saída 3 para N82 em direção à…")
        // passam a "N82" no quadradinho + "Citywest" em grande + "Saída 3" por baixo.
        const destStr = String(currentStep.destinations || '')
        const destRefs = destStr.includes(':') ? destStr.split(':')[0].split(/[,;]/)[0].trim() : ''
        const destNomes = (destStr.includes(':') ? destStr.split(':').slice(1).join(':') : destStr).split(',').map((x: string) => x.trim()).filter(Boolean).slice(0, 2).join(', ')
        const saida = String(currentStep.exits || '').split(';')[0].trim()
        const ref = ((currentStep.ref || '').split(';')[0].trim()) || (!via ? destRefs : '')
        const nomeSemRef = ref && via.toUpperCase().startsWith(ref.toUpperCase()) ? via.slice(ref.length).replace(/^[\s/,-]+/, '') : via
        const saidaTxt = saida ? t('nav.saida', { n: saida }) : ''
        const titulo = chegando ? t('nav.destino') : (nomeSemRef || destNomes || saidaTxt || (ref ? '' : bannerText(currentStep, distToNext))) || ref
        const sub = isRot && exitN ? t('nav.rotSub', { n: exitN }) : (saida && titulo !== saidaTxt ? saidaTxt : '')
        const mostrarDepois = !!nextStep?.maneuver && nextStep.maneuver.type !== 'arrive' && nextGap != null && nextGap < 250
        // Faixas (lane guidance): faixas certas a branco, as outras apagadas
        const faixas: any[] = Array.isArray(currentStep.intersections?.[0]?.lanes) ? currentStep.intersections[0].lanes : []
        const mostrarFaixas = faixas.length >= 2 && distToNext < 600 && faixas.some(l => l.valid) && !faixas.every(l => l.valid)
        const setaFaixa = (l: any): string => {
          const ind: string[] = l.valid && l.valid_indication ? [l.valid_indication] : (l.indications ?? ['straight'])
          return ind[0] ?? 'straight'
        }
        return (
          <div className="absolute z-[600]" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 6px)', left: 8, right: 8 }}>
            <div style={{
              background: T.banner, borderRadius: 16, padding: '12px 14px',
              boxShadow: '0 4px 16px rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', gap: 12,
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 56 }}>
                <ManeuverIcon type={longeDoFim ? 'continue' : tipo} modifier={longeDoFim ? 'straight' : mod} size={46}
                  exitAngle={isRot ? roundaboutExitAngle(currentStep) : null} exit={isRot ? exitN : undefined} />
                <span style={{ color: 'white', fontSize: 17, fontWeight: 700, marginTop: 2, whiteSpace: 'nowrap' }}>
                  {formatDistance(distToNext)}
                </span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                {ref && !chegando && titulo !== ref && (
                  <span style={{ display: 'inline-block', background: 'white', color: '#202124', fontWeight: 800, fontSize: 15, borderRadius: 4, padding: '1px 7px', marginBottom: 4 }}>
                    {ref}
                  </span>
                )}
                <div style={{
                  color: 'white', fontSize: titulo.length > 26 ? 21 : 26, fontWeight: 600, lineHeight: 1.15,
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  {titulo}
                </div>
                {sub && <div style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, marginTop: 3 }}>{sub}</div>}
              </div>
            </div>
            {mostrarFaixas && (
              <div style={{ background: T.bannerEscuro, borderRadius: '0 0 14px 14px', margin: '-8px 10px 0', padding: '10px 10px 6px', display: 'flex', justifyContent: 'center', gap: 4 }}>
                {faixas.map((l, i) => {
                  const ind = setaFaixa(l)
                  const isU = ind === 'uturn'
                  return (
                    <ManeuverIcon key={i} type="turn" modifier={isU ? 'uturn' : ind === 'straight' || ind === 'none' ? 'straight' : ind} size={30} dim={!l.valid} />
                  )
                })}
              </div>
            )}
            {(mostrarDepois || isRecalculating || (riskOnRoute && !zoneAlert)) && (
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                {mostrarDepois && (
                  <div style={{ background: T.bannerEscuro, borderRadius: 12, padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 6, boxShadow: '0 2px 8px rgba(0,0,0,0.3)' }}>
                    <span style={{ color: 'white', fontSize: 15, fontWeight: 600 }}>{t('nav.depoisLbl')}</span>
                    <ManeuverIcon type={nextStep.maneuver?.type} modifier={nextStep.maneuver?.modifier} size={24}
                      exitAngle={/roundabout|rotary/.test(nextStep.maneuver?.type ?? '') ? roundaboutExitAngle(nextStep) : null} />
                  </div>
                )}
                {isRecalculating && (
                  <div style={{ background: T.bannerEscuro, borderRadius: 12, padding: '6px 12px', color: 'white', fontSize: 13, fontWeight: 600 }}>{t('nav.recalculando')}</div>
                )}
                {riskOnRoute && !zoneAlert && !isRecalculating && (
                  <div style={{ background: '#7c2d12', borderRadius: 12, padding: '6px 12px', color: 'white', fontSize: 13, fontWeight: 600 }}>{t('nav.riscoFrente')}</div>
                )}
              </div>
            )}
          </div>
        )
      })()}

      {/* Modo alerta — fica na tela até passar por todas as zonas ou mudar para a rota segura */}
      {!hideControls && onSwitchToSafe && (
        <ZoneAlertBanner alert={zoneAlert} isRecalculating={isRecalculating} onSwitchToSafe={onSwitchToSafe} top={158} safeAlt={safeAlt} destZone={destZone} />
      )}

      {/* Troca rota segura ⇄ mais rápida sem terminar a navegação (pedido de 29/11) */}
      {!hideControls && !hasArrived && modoRota && (modoRota === 'segura' ? onSwitchToFast : onSwitchToSafe) && (
        <button
          onClick={() => (modoRota === 'segura' ? onSwitchToFast : onSwitchToSafe)?.()}
          disabled={isRecalculating}
          className="absolute z-[600]"
          style={{
            top: `calc(env(safe-area-inset-top, 0px) + ${zoneAlert ? 236 : 158}px)`, left: 12,
            minHeight: 44, padding: '0 16px', borderRadius: 22, border: 'none',
            background: modoRota === 'segura' ? '#ffffff' : '#1a6b4a',
            color: modoRota === 'segura' ? '#b45309' : '#ffffff',
            fontWeight: 800, fontSize: 14, boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
            opacity: isRecalculating ? 0.6 : 1, cursor: 'pointer',
          }}
        >
          {isRecalculating ? t('nav.calculando') : modoRota === 'segura' ? t('nav.rotaRapida') : t('nav.rotaSegura')}
        </button>
      )}

      {/* Side column: compass + mute + SOS — hidden when any report panel is open */}
      {!hideControls && <div className="absolute z-[600]" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 158px)', right: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button
          onClick={onToggleNorth}
          title={northLocked ? t('nav.norteFixo') : t('nav.norteLivre')}
          style={{
            width: 44, height: 44, borderRadius: '50%',
            background: northLocked ? (noite ? '#2b3a55' : '#e8f0fe') : T.botao, border: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
            padding: 0,
          }}
        >
          <svg
            width="24" height="24" viewBox="0 0 24 24"
            style={{
              transform: northLocked ? 'rotate(0deg)' : `rotate(${-heading}deg)`,
              transition: 'transform 0.15s linear',
            }}
          >
            <polygon points="12,2 16,12 12,10 8,12" fill="#d93025" />
            <polygon points="12,22 16,12 12,14 8,12" fill="#9aa0a6" />
          </svg>
        </button>
        <button
          onClick={() => {
            setMuted(m => {
              const next = !m
              diag('voz-mudo', { mudo: next })
              setVoiceMuted(next)
              // Cancel any in-progress speech immediately when muting
              if (next && typeof window !== 'undefined') window.speechSynthesis?.cancel()
              return next
            })
          }}
          style={{
            width: 44, height: 44, borderRadius: '50%',
            background: T.botao, border: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
          }}
          title={muted ? t('nav.vozOff') : t('nav.vozOn')}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={T.botaoIcone} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 9h4l5-4v14l-5-4H4z" fill={T.botaoIcone} />
            {muted
              ? <path d="M17 9l5 6M22 9l-5 6" stroke="#d93025" />
              : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
          </svg>
        </button>
        {onSOS && (
          // 29/11 (Maurício): o SOS estava pequeno demais debaixo do botão de voz — agora é um
          // botão vermelho maior, com "SOS" escrito, separado dos outros para não falhar o toque
          <button
            onClick={onSOS}
            aria-label="SOS" // i18n-ok
            title="SOS" // i18n-ok
            style={{
              width: 58, height: 58, borderRadius: '50%', marginTop: 8, marginRight: -7,
              background: '#d93025', border: '3px solid #fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', boxShadow: '0 2px 10px rgba(217,48,37,0.55)',
              color: '#fff', fontWeight: 900, fontSize: 16, letterSpacing: 0.5,
              fontFamily: 'system-ui, sans-serif', padding: 0,
            }}
          >
            {/* i18n-ok */}
            SOS
          </button>
        )}
        {/* Report button moved to bottom-right standalone position below */}
      </div>}

      {/* Nome da rua atual por baixo da seta (como o Google Maps) */}
      {ruaAtual && !hasArrived && !nearbyIncident && (
        <div className="absolute z-[599]" style={{ bottom: 'calc(98px + env(safe-area-inset-bottom, 0px))', left: '50%', transform: 'translateX(-50%)', maxWidth: '46%', pointerEvents: 'none' }}>
          <div style={{
            background: noite ? '#2a3b52' : '#ffffff', color: noite ? '#ffffff' : '#191a59',
            borderRadius: 14, padding: '4px 12px', fontSize: 14, fontWeight: 600,
            boxShadow: '0 1px 4px rgba(0,0,0,0.3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>{ruaAtual}</div>
        </div>
      )}

      {/* Report à frente / "ainda está aí?" — cartão grande por cima do rodapé */}
      {nearbyIncident && (
        <ReportPromptCard
          key={nearbyIncident.id + incidentPhase}
          type={nearbyIncident.type}
          timestamp={nearbyIncident.timestamp}
          phase={incidentPhase}
          dist={incidentDist}
          isMine={nearbyIncident.userId === currentUserId}
          confirmations={(nearbyIncident as any).confirmations ?? 0}
          bottom="calc(96px + env(safe-area-inset-bottom, 0px))"
          onVote={async v => { if (onVoteIncident) await onVoteIncident(nearbyIncident.id, v) }}
          onClose={() => onCloseIncident?.()}
        />
      )}

      {/* Barra de baixo — painel branco como no Google Maps (antes era escura e chamava muita atenção) */}
      <div className="absolute z-[600]" style={{ bottom: 0, left: 0, right: 0, display: hasArrived ? 'none' : undefined, zIndex: barraAberta ? 700 : undefined }}>
        <div style={{
          background: avisoDestino ? '#4c1d95' : T.painel,
          borderRadius: '18px 18px 0 0',
          boxShadow: '0 -2px 12px rgba(0,0,0,0.18)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          transition: 'background .25s',
        }}>
          <div onClick={avisoDestino ? () => setBarraAberta(v => !v) : undefined} style={{ cursor: avisoDestino ? 'pointer' : undefined }}>
            <div style={{ width: 36, height: 4, borderRadius: 2, background: avisoDestino ? 'rgba(255,255,255,0.6)' : noite ? '#5f6368' : '#dadce0', margin: '7px auto 0' }} />
            {avisoDestino && (
              <div style={{ color: 'white', padding: '8px 16px 0', textAlign: 'center' }}>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{t('nav.b_entrega')} {barraAberta ? '⌄' : '⌃'}</div>
                {barraAberta && (
                  <div style={{ fontSize: 13, opacity: 0.95, marginTop: 4, lineHeight: 1.35 }}>
                    {/* i18n-ok: só separador + t() */}
                    {destZone?.name}{zoneAlert?.phase !== 'inside' && zoneAlert?.distToEntry != null ? ` · ${t('nav.b_entraEm', { d: formatDistance(zoneAlert.distToEntry) })}` : ''} · {t('nav.b_redobrada')}
                  </div>
                )}
              </div>
            )}
          </div>
          <div style={{ padding: '6px 16px 12px', display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 44 }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: 24, fontWeight: 700, color: avisoDestino ? '#fff' : T.minutos, lineHeight: 1.05, letterSpacing: '-0.01em' }}>
                {formatDuration(remainingSec ?? navEta * 60)}
              </div>
              <div style={{ fontSize: 14, color: avisoDestino ? 'rgba(255,255,255,0.85)' : T.painelSub, marginTop: 3 }}>{formatDistance(remainingDist)} · {arrivalStr}</div>
            </div>
            <button
              onClick={onCancel}
              style={{
                background: '#d93025', border: 'none', borderRadius: 22,
                padding: '10px 18px', color: 'white', fontWeight: 700,
                fontSize: 15, cursor: 'pointer', minWidth: 64,
              }}
            >
              {t('nav.sair')}
            </button>
          </div>
        </div>
      </div>

      {/* 08/12: visão geral da rota — por cima do botão de report, como no Google Maps */}
      {onOverview && !hideControls && !nearbyIncident && (
        <button
          onClick={onOverview}
          title={t('nav.verRota')}
          aria-label={t('nav.verRota')}
          className="absolute z-[601]"
          style={{
            bottom: 'calc(166px + env(safe-area-inset-bottom, 0px))', right: 14,
            width: 54, height: 54, borderRadius: '50%',
            background: T.botao, border: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', boxShadow: '0 1px 6px rgba(0,0,0,0.3)',
          }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
            <path d="M6 18c0-4 12-4 12-9" stroke="#1a73e8" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 3.2" />
            <circle cx="6" cy="18" r="2.6" fill="#1a73e8" />
            <path d="M18 2.5a3.6 3.6 0 0 0-3.6 3.6c0 2.6 3.6 6.1 3.6 6.1s3.6-3.5 3.6-6.1A3.6 3.6 0 0 0 18 2.5z" fill="#d93025" />
            <circle cx="18" cy="6.1" r="1.3" fill="#fff" />
          </svg>
        </button>
      )}

      {/* Report button — bottom-right, consistent with main map position */}
      {onReport && !hideControls && !nearbyIncident && (
        <button
          onClick={onReport}
          title={t('nav.reportar')}
          className="absolute z-[601]"
          style={{
            bottom: 'calc(100px + env(safe-area-inset-bottom, 0px))', right: 14,
            width: 54, height: 54, borderRadius: '50%',
            background: T.botao, border: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: '0 1px 6px rgba(0,0,0,0.3)',
          }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24"><path d="M12 3 L22 20 H2 Z" fill="#f29900" stroke="#f29900" strokeWidth="1.5" strokeLinejoin="round"/><rect x="11" y="9" width="2" height="6" rx="1" fill="white"/><circle cx="12" cy="17.2" r="1.2" fill="white"/></svg>
        </button>
      )}
    </>
  )
}
