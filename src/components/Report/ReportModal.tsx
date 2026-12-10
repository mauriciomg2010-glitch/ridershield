// src/components/Report/ReportModal.tsx
'use client'
import { useState, useRef, useEffect } from 'react'
import { useStore } from '@/lib/store'
import { sentidoAtual } from '@/lib/reportHeading'
import { reportIncident, getRiderScore } from '@/lib/firestore'
import { REPORT_MENU_TYPES, IncidentTypeDef } from '@/data/incidentTypes'
import ReportIcon from './ReportIcon'
import { IncidentType } from '@/types'
import toast from 'react-hot-toast'
import { useLang } from '@/contexts/LangContext'

interface FrozenLocation {
  lat: number
  lng: number
  timestamp?: number
  heading?: number
  speed?: number
  roadSegment?: string | null
}

interface Props {
  onClose: () => void
  initialLocation?: FrozenLocation | null
  /** Durante a navegação: 1 toque envia (sem tela de detalhes). */
  quick?: boolean
}

/** 08/12 (estilo Google Maps): tempo do "Pronto" a contar antes de enviar sozinho. */
export const ENVIO_AUTO_MS = 5000
/** Tempo do cartão "Reportado — obrigado" na tela. */
const AUTO_CLOSE_MS = 2500

/** Ordem da grelha: os mais usados primeiro (Polícia e assaltos à frente, como pediu o Maurício). */
export const ORDEM_REPORT = ['police', 'assault_robbery', 'bike_theft', 'accident', 'traffic_jam', 'suspicious_activity',
  'physical_assault', 'construction', 'road_closed', 'pothole', 'road_hazard', 'flooding']
export function tiposOrdenados<T extends { id: string }>(tipos: T[]): T[] {
  const pos = (id: string) => { const i = ORDEM_REPORT.indexOf(id); return i < 0 ? 999 : i }
  return [...tipos].sort((a, b) => pos(a.id) - pos(b.id))
}

type Screen = 'type' | 'pending' | 'details' | 'confirm'

function ScoreBar({ score }: { score: number }) {
  const { t } = useLang()
  const color = score >= 70 ? '#22c55e' : score >= 45 ? '#f59e0b' : '#ef4444'
  const label = score >= 70 ? t('report.fiabAlta') : score >= 45 ? t('report.fiabMedia') : t('report.fiabBaixa')
  return (
    <div className="mb-4">
      <div className="flex justify-between items-center mb-1">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
          {t('report.scoreConfianca')}
        </span>
        <span className="text-sm font-bold" style={{ color }}>{score}%</span>
      </div>
      <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${score}%`, background: color }}
        />
      </div>
      <p className="text-xs mt-1" style={{ color }}>{label}</p>
    </div>
  )
}

export default function ReportModal({ onClose, initialLocation, quick = false }: Props) {
  const user = useStore((s) => s.user)
  const { t } = useLang()
  const [screen, setScreen] = useState<Screen>('type')
  const [selectedType, setSelectedType] = useState<IncidentTypeDef | null>(null)
  const [selectedSub, setSelectedSub] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(false)
  const [confidenceScore, setConfidenceScore] = useState(0)
  const startY = useRef(0)
  const enviadoRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // confirmação pequena fecha sozinha
  useEffect(() => {
    if (screen !== 'confirm') return
    const tm = setTimeout(() => onCloseRef.current(), AUTO_CLOSE_MS)
    return () => clearTimeout(tm)
  }, [screen])

  function onTouchStart(e: React.TouchEvent) { startY.current = e.touches[0].clientY }
  function onTouchEnd(e: React.TouchEvent) {
    if (screen === 'type' && e.changedTouches[0].clientY - startY.current > 80) onClose()
  }

  // 1 toque no tipo → janela pequena "A reportar…" com Desfazer / Pronto (a contar)
  function handleTypeSelect(typeDef: IncidentTypeDef) {
    if (useStore.getState().simulando) { toast(t('report.simulacao'), { icon: '🧪' }); return }
    setSelectedType(typeDef)
    setSelectedSub(null)
    setDescription('')
    enviadoRef.current = false
    setScreen('pending')
  }

  async function abrirDetalhes() {
    if (!selectedType) return
    const riderScore = user ? await getRiderScore(user.id).catch(() => 50) : 50
    const hour = new Date().getHours()
    const isPeak = (hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 20) || (hour >= 22 || hour <= 2)
    setConfidenceScore(Math.round((riderScore / 100) * 35 + (selectedType.initialScore / 100) * 35 + (isPeak ? 5 : 0)))
    setScreen('details')
  }

  function handleDescChange(val: string) {
    setDescription(val)
    if (!selectedType) return
    setConfidenceScore(prev => {
      const hadDesc = description.length >= 10
      const hasDesc = val.length >= 10
      if (hadDesc === hasDesc) return prev
      return prev + (hasDesc ? 5 : -5)
    })
  }

  async function handleSubmit(typeArg?: IncidentTypeDef) {
    const tipo = typeArg ?? selectedType
    if (!tipo || !initialLocation || enviadoRef.current) return
    if (!user) { toast.error(t('report.naoAutenticado')); return }
    // 08/12: em simulação a posição é falsa — não cria reports no mapa de todos
    if (useStore.getState().simulando) { toast(t('report.simulacao'), { icon: '🧪' }); return }
    enviadoRef.current = true
    setLoading(true)
    try {
      await reportIncident(
        user.id,
        user.name,
        tipo.id as IncidentType,
        initialLocation.lat,
        initialLocation.lng,
        {
          description,
          subcategory: selectedSub ?? undefined,
          hasPhoto: false,
          initialScore: tipo.initialScore,
          mapWeight: tipo.mapWeight,
          affectsMap: tipo.affectsMap,
          heading: sentidoAtual(),
        }
      )
      setScreen('confirm')
    } catch {
      enviadoRef.current = false
      toast.error(t('report.erroEnviar'))
      setScreen('type')
    } finally {
      setLoading(false)
    }
  }

  // contagem do "Pronto": ao chegar ao fim envia sozinho
  const submitRef = useRef(handleSubmit)
  submitRef.current = handleSubmit
  useEffect(() => {
    if (screen !== 'pending' || !initialLocation) return
    const tm = setTimeout(() => submitRef.current(), ENVIO_AUTO_MS)
    return () => clearTimeout(tm)
  }, [screen, initialLocation])

  // ── janela pequena (A reportar… / Reportado) — o mapa continua visível e a navegação segue ──
  if ((screen === 'pending' || screen === 'confirm') && selectedType) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-[800]" style={{ pointerEvents: 'none' }}>
        {/* i18n-ok: CSS, não é texto */}
        <style>{`@keyframes zivoFill { from { width: 0% } to { width: 100% } }`}</style>
        <div className="animate-slide-up" style={{
          pointerEvents: 'auto', background: '#fff', borderRadius: '22px 22px 0 0',
          boxShadow: '0 -4px 20px rgba(0,0,0,0.25)', padding: '18px 18px calc(18px + env(safe-area-inset-bottom))',
        }}>
          {screen === 'pending' ? (<>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <ReportIcon type={selectedType.id} size={44} />
              <span style={{ fontSize: 20, fontWeight: 700, color: '#202124' }}>{t('report.reportando', { tipo: selectedType.label.toLowerCase() })}</span>
            </div>
            {!initialLocation && <p style={{ margin: '0 0 10px', fontSize: 13, color: '#d93025' }}>{t('report.aguardarGps')}</p>}
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={onClose} disabled={loading}
                style={{ flex: 1, height: 52, borderRadius: 26, border: 'none', background: '#d3f4fb', color: '#0b5563', fontSize: 17, fontWeight: 700, cursor: 'pointer' }}>
                {t('report.desfazer')}
              </button>
              <button onClick={() => handleSubmit()} disabled={loading || !initialLocation}
                style={{ flex: 1, height: 52, borderRadius: 26, border: 'none', background: '#0b7f8c', color: '#fff', fontSize: 17, fontWeight: 700, cursor: 'pointer', position: 'relative', overflow: 'hidden' }}>
                {/* o botão "enche" enquanto conta — no fim envia sozinho */}
                {initialLocation && !loading && <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, background: '#0b5563', animation: `zivoFill ${ENVIO_AUTO_MS}ms linear forwards` }} />}
                <span style={{ position: 'relative' }}>{loading ? t('report.enviando') : t('report.pronto')}</span>
              </button>
            </div>
            {!quick && (
              <button onClick={abrirDetalhes} disabled={loading}
                style={{ display: 'block', margin: '12px auto 0', background: 'none', border: 'none', color: '#1a73e8', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
                {t('report.addDetalhes')}
              </button>
            )}
          </>) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }} onClick={onClose}>
              <span style={{ width: 44, height: 44, borderRadius: 22, background: '#1e8e3e', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>✓</span>
              <span>
                <span style={{ display: 'block', fontSize: 20, fontWeight: 700, color: '#202124' }}>{t('report.reportado', { tipo: selectedType.label })}</span>
                <span style={{ display: 'block', fontSize: 14, color: '#5f6368' }}>{t('report.obrigado')}</span>
              </span>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[800] flex flex-col justify-end">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        className="relative rounded-t-3xl animate-slide-up overflow-y-auto"
        style={{
          background: 'var(--surface)',
          borderTop: '1px solid var(--border)',
          maxHeight: '90vh',
          paddingBottom: 'env(safe-area-inset-bottom, 24px)',
        }}
      >
        {/* drag handle */}
        <div className="sticky top-0 flex justify-center pt-3 pb-2" style={{ background: 'var(--surface)' }}>
          <div className="w-10 h-1 rounded-full" style={{ background: 'var(--border)' }} />
        </div>

        {/* ── Grelha: ícones grandes, os mais usados primeiro (estilo Google Maps) ── */}
        {screen === 'type' && (
          <div className="px-4 pb-6">
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className="text-lg font-bold" style={{ color: 'var(--text)' }}>{t('report.oQueVe')}</h2>
              <button onClick={onClose} className="p-1" aria-label={t('report.fechar')} style={{ color: 'var(--muted)' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {initialLocation ? null : (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl mb-3 text-sm bg-red-500/10 border border-red-500/20 text-red-400">
                <div className="w-2 h-2 rounded-full bg-red-400" />
                {t('report.aguardarGps')}
              </div>
            )}

            <div className="grid grid-cols-3 gap-x-2 gap-y-4">
              {tiposOrdenados(REPORT_MENU_TYPES).map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleTypeSelect(item)}
                  disabled={loading}
                  className="flex flex-col items-center text-center transition-transform active:scale-95 disabled:opacity-40"
                  style={{ background: 'none', border: 'none', padding: '4px 2px' }}
                >
                  <span style={{ width: 68, height: 68, borderRadius: 34, background: item.color + '1f', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ReportIcon type={item.id} size={46} />
                  </span>
                  <span className="text-[13px] font-semibold leading-tight mt-1.5" style={{ color: 'var(--text)' }}>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Detalhes (opcional, fora da navegação) ── */}
        {screen === 'details' && selectedType && (
          <div className="px-5 pb-8">
            <div className="flex items-center gap-3 mb-4">
              <button onClick={() => setScreen('type')} aria-label={t('report.voltar')} style={{ color: 'var(--muted)' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <div className="flex items-center gap-2 flex-1">
                <ReportIcon type={selectedType.id} size={30} />
                <h2 className="text-lg font-bold" style={{ color: 'var(--text)' }}>{selectedType.label}</h2>
              </div>
            </div>

            <ScoreBar score={confidenceScore} />

            {selectedType.subcategories.length > 0 && (
            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--muted)' }}>
              {t('report.oQueAconteceu')}
            </p>
            )}
            <div className="grid grid-cols-1 gap-2 mb-4">
              {selectedType.subcategories.map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setSelectedSub(sub.id === selectedSub ? null : sub.id)}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm text-left transition-all"
                  style={{
                    background: selectedSub === sub.id ? selectedType.color + '15' : 'var(--card)',
                    borderColor: selectedSub === sub.id ? selectedType.color : 'var(--border)',
                    color: selectedSub === sub.id ? selectedType.color : 'var(--text)',
                  }}
                >
                  <div className="w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0"
                    style={{ borderColor: selectedSub === sub.id ? selectedType.color : 'var(--border)' }}>
                    {selectedSub === sub.id && (
                      <div className="w-2 h-2 rounded-full" style={{ background: selectedType.color }} />
                    )}
                  </div>
                  {sub.label}
                </button>
              ))}
            </div>

            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--muted)' }}>
              {t('report.descricaoOpc')}
            </p>
            <textarea
              value={description}
              onChange={(e) => handleDescChange(e.target.value)}
              placeholder={t('report.descrevaPh')}
              maxLength={500}
              rows={3}
              className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none resize-none mb-5"
              style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />

            <button
              onClick={() => handleSubmit()}
              disabled={loading || !initialLocation}
              className="w-full text-white font-bold py-4 rounded-xl text-base disabled:opacity-50"
              style={{ background: `linear-gradient(135deg, ${selectedType.color} 0%, ${selectedType.color}cc 100%)` }}
            >
              {loading ? t('report.enviando') : t('report.reportarTipo', { tipo: selectedType.label })}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
