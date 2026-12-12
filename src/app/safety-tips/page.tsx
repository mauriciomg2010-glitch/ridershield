// src/app/safety-tips/page.tsx
// Guias de segurança: texto nos 9 idiomas + 1 vídeo do YouTube por guia (07/12).
// Para trocar um vídeo (ex.: influencers de Dublin), basta mudar o `video.id` (o código depois de
// watch?v= no link do YouTube) e o `by`. O vídeo só carrega quando o rider toca (poupa dados).
'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLang } from '@/contexts/LangContext'

// Textos dos guias: área "seguranca" (src/lib/textos/seguranca.ts), chaves g{N}_t, g{N}_d e g{N}_1…g{N}_{dicas}.
interface Video { id: string; by: string; lang: 'en' | 'pt' }
interface Guide { id: string; icon: string; dicas: number; video?: Video; videoPt?: Video }

const GUIDES: Guide[] = [
  { video: { id: 'DAZQwM-2O7M', by: 'Two Wheel Cruise', lang: 'en' }, videoPt: { id: 'EpVrlPc5FbI', by: 'YouTube (PT-BR)', lang: 'pt' }, id: 'g1', icon: '🔐', dicas: 5 },
  { video: { id: 'bmw9Xv_Mcmg', by: 'NVR Nerds', lang: 'en' }, id: 'g2', icon: '🏪', dicas: 5 },
  { video: { id: 'ug0r2GHupxc', by: 'Uber Eats + Cycling UK', lang: 'en' }, id: 'g3', icon: '👁️', dicas: 5 },
  { video: { id: 'hiivC_4li8Q', by: 'Anthony Mendez', lang: 'en' }, id: 'g4', icon: '📡', dicas: 5 },
  { video: { id: 'XdB1XYFb0TM', by: 'Bikmo', lang: 'en' }, id: 'g5', icon: '🚨', dicas: 6 },
]

export default function SafetyTipsPage() {
  const router = useRouter()
  const { t, lang } = useLang()
  // 12/12: em português usa o vídeo em português (quando existe); senão o de sempre
  const vid = (g: Guide) => (lang === 'pt' && g.videoPt) || g.video
  const [open, setOpen] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  return (
    // 07/12: body tem overflow:hidden (mapa) — a página rola dentro deste contentor
    <div style={{ background: 'var(--bg)', height: '100dvh', overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' } as React.CSSProperties}>
      <div className="flex items-center gap-2 px-4 pt-14 pb-4 border-b flex-shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
        <button onClick={() => router.back()} className="p-2 -ml-2" style={{ color: 'var(--text)' }} aria-label={t('seguranca.voltar')}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text)' }}>📘 {t('safety_tips_nav')}</h1>
      </div>

      <div className="px-5 py-4 space-y-3 pb-20">
        {GUIDES.map(g => {
          const isOpen = open === g.id
          const titulo = t(`seguranca.${g.id}_t`)
          const tips = Array.from({ length: g.dicas }, (_, i) => t(`seguranca.${g.id}_${i + 1}`))
          return (
            <div key={g.id} className="rounded-2xl overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
              <button onClick={() => { setOpen(isOpen ? null : g.id); setPlaying(null) }} className="w-full p-4 text-left flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl flex-shrink-0"
                  style={{ background: 'rgba(245,158,11,0.15)' }}>{g.icon}</div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-sm leading-tight" style={{ color: 'var(--text)' }}>{titulo}</h3>
                  <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{t(`seguranca.${g.id}_d`)}</p>
                  <span className="text-xs mt-1 inline-block" style={{ color: '#f59e0b' }}>
                    {t('seguranca.dicas', { n: tips.length })}{vid(g) && <> · ▶ {t('seguranca.video')}</>}
                  </span>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2"
                  style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
              {isOpen && (
                <div className="px-4 pb-4 space-y-2">
                  {vid(g) && (
                    <div className="mb-3">
                      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: 12, overflow: 'hidden', background: '#000' }}>
                        {playing === g.id ? (
                          <iframe
                            src={`https://www.youtube-nocookie.com/embed/${vid(g)!.id}?autoplay=1&rel=0&playsinline=1`}
                            title={titulo}
                            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                            allowFullScreen
                            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
                          />
                        ) : (
                          <button onClick={() => setPlaying(g.id)} aria-label={t('seguranca.ver_video')}
                            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, padding: 0, cursor: 'pointer', background: '#000' }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`https://i.ytimg.com/vi/${vid(g)!.id}/hqdefault.jpg`} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }} />
                            <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 64, height: 44, borderRadius: 12, background: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <svg width="22" height="22" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="#111" /></svg>
                            </span>
                          </button>
                        )}
                      </div>
                      <p className="text-xs mt-1.5" style={{ color: 'var(--muted)' }}>
                        ▶ {vid(g)!.by}{vid(g)!.lang === 'en' && lang !== 'en' && <> · {t('seguranca.em_ingles')}</>}
                      </p>
                    </div>
                  )}
                  {tips.map((tip, i) => (
                    <div key={i} className="flex gap-3 items-start p-3 rounded-xl" style={{ background: 'var(--surface)' }}>
                      <div className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 text-white"
                        style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)', minWidth: '24px' }}>{i + 1}</div>
                      <p className="text-sm" style={{ color: 'var(--text)' }}>{tip}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
