// src/app/safety-tips/page.tsx
// Guias de segurança: texto PT/EN + 1 vídeo do YouTube por guia (07/12).
// Para trocar um vídeo (ex.: influencers de Dublin), basta mudar o `video.id` (o código depois de
// watch?v= no link do YouTube) e o `by`. O vídeo só carrega quando o rider toca (poupa dados).
'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLang } from '@/contexts/LangContext'

type Txt = { en: string; pt: string }
interface Video { id: string; by: string; lang: 'en' | 'pt' }
interface Guide { id: string; icon: string; title: Txt; description: Txt; tips: Txt[]; video?: Video }

const GUIDES: Guide[] = [
  {
    video: { id: 'DAZQwM-2O7M', by: 'Two Wheel Cruise', lang: 'en' },
    id: 'g1', icon: '🔐',
    title: { en: 'How to lock your bike properly', pt: 'Como trancar bem a bike' },
    description: { en: 'The D-lock + chain technique used by professional couriers.', pt: 'A técnica cadeado em U + corrente usada por entregadores profissionais.' },
    tips: [
      { en: 'Always lock through the frame AND the rear wheel', pt: 'Sempre tranque pelo quadro E pela roda traseira' },
      { en: 'D-lock on the rear wheel + chain through the frame to a fixed object', pt: 'Cadeado em U na roda traseira + corrente pelo quadro a um ponto fixo' },
      { en: 'Leave minimal slack in the lock — harder to use tools', pt: 'Deixe o cadeado justo, com pouca folga — dificulta o uso de ferramentas' },
      { en: 'Lock at hip height — harder to attack with leverage', pt: 'Tranque na altura do quadril — mais difícil de forçar com alavanca' },
      { en: 'Never use a cable lock alone — it can be cut in seconds', pt: 'Nunca use só um cabo — dá para cortar em segundos' },
    ],
  },
  {
    video: { id: 'bmw9Xv_Mcmg', by: 'NVR Nerds', lang: 'en' },
    id: 'g2', icon: '🏪',
    title: { en: 'Safe parking during deliveries', pt: 'Estacionar em segurança nas entregas' },
    description: { en: 'Where and how to park during short stops at restaurants and customers.', pt: 'Onde e como estacionar nas paradas rápidas em restaurantes e clientes.' },
    tips: [
      { en: 'Park as close to the entrance as possible — always in sight', pt: 'Estacione o mais perto possível da entrada — sempre à vista' },
      { en: 'Choose busy, well-lit spots even if slightly further', pt: 'Prefira lugares movimentados e iluminados, mesmo que um pouco mais longe' },
      { en: 'Never leave your bike/moto more than 2 min without locking', pt: 'Nunca deixe a bike/moto mais de 2 min sem trancar' },
      { en: "Ask restaurant staff if there's a safe area at the back", pt: 'Pergunte no restaurante se tem uma área segura nos fundos' },
      { en: 'Face your bike towards the exit for a quick departure', pt: 'Deixe a bike virada para a saída para sair rápido' },
    ],
  },
  {
    video: { id: 'ug0r2GHupxc', by: 'Uber Eats + Cycling UK', lang: 'en' },
    id: 'g3', icon: '👁️',
    title: { en: 'Spotting & avoiding risky areas', pt: 'Reconhecer e evitar zonas de risco' },
    description: { en: 'How to identify and avoid areas with high theft risk.', pt: 'Como identificar e evitar áreas com muito roubo.' },
    tips: [
      { en: 'Check the red zones on the ZIVO map before your route', pt: 'Veja as zonas vermelhas no mapa do ZIVO antes de sair' },
      { en: 'Trust your instincts — if it feels wrong, leave', pt: 'Confie no seu instinto — se parecer estranho, saia dali' },
      { en: 'Avoid stopping in blind alleys or dark side streets', pt: 'Evite parar em becos sem saída ou ruas escuras' },
      { en: 'Report what you see with one tap — it protects other riders', pt: 'Reporte o que você vê com 1 toque — protege os outros riders' },
      { en: "Vary your route — don't create predictable patterns", pt: 'Varie o caminho — não crie rotinas previsíveis' },
    ],
  },
  {
    video: { id: 'hiivC_4li8Q', by: 'Anthony Mendez', lang: 'en' },
    id: 'g4', icon: '📡',
    title: { en: 'Hiding a GPS tracker', pt: 'Esconder um localizador GPS' },
    description: { en: 'Best places to hide an AirTag or GPS tracker on bikes and motos.', pt: 'Os melhores lugares para esconder um AirTag ou GPS na bike ou moto.' },
    tips: [
      { en: 'Inside the handlebar tube (bikes) — use a waterproof case', pt: 'Dentro do guidão (bike) — numa caixinha à prova d\'água' },
      { en: 'Under the seat compartment (moto) — wrap it in foam', pt: 'Embaixo do banco (moto) — embrulhado em espuma' },
      { en: 'Inside a frame bag or under the bottle cage', pt: 'Dentro de uma bolsa do quadro ou embaixo do suporte da garrafinha' },
      { en: 'Write down your frame number and keep photos of your bike', pt: 'Anote o número do quadro e guarde fotos da bike' },
      { en: 'Use 2 trackers in different places for redundancy', pt: 'Use 2 localizadores em lugares diferentes, por segurança' },
    ],
  },
  {
    video: { id: 'XdB1XYFb0TM', by: 'Bikmo', lang: 'en' },
    id: 'g5', icon: '🚨',
    title: { en: 'If your bike is stolen', pt: 'Se roubarem sua bike' },
    description: { en: 'Immediate steps to take if your bike or moto is stolen.', pt: 'O que fazer logo depois de um roubo da bike ou moto.' },
    tips: [
      { en: 'In danger? Call An Garda Síochána: 999 or 112', pt: 'Em perigo? Ligue para a Garda: 999 ou 112' },
      { en: 'Share the tracker location with the Gardaí — do not confront the thief', pt: 'Passe a localização do GPS para a Garda — não enfrente o ladrão' },
      { en: 'Report it at your local Garda station or garda.ie for insurance', pt: 'Registre a ocorrência na delegacia (Garda station) ou em garda.ie, para o seguro' },
      { en: 'Contact your insurer within 24 hours', pt: 'Avise o seguro nas primeiras 24 horas' },
      { en: 'Ask nearby businesses for CCTV footage', pt: 'Peça imagens de câmeras (CCTV) às lojas próximas' },
      { en: 'Post photos and frame number in local Dublin rider groups', pt: 'Publique fotos e o número do quadro nos grupos de riders de Dublin' },
    ],
  },
]

export default function SafetyTipsPage() {
  const router = useRouter()
  const { t, lang } = useLang()
  const L = (x: Txt) => (lang === 'pt' ? x.pt : x.en)
  const [open, setOpen] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  return (
    // 07/12: body tem overflow:hidden (mapa) — a página rola dentro deste contentor
    <div style={{ background: 'var(--bg)', height: '100dvh', overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' } as React.CSSProperties}>
      <div className="flex items-center gap-2 px-4 pt-14 pb-4 border-b flex-shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
        <button onClick={() => router.back()} className="p-2 -ml-2" style={{ color: 'var(--text)' }} aria-label="Voltar">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text)' }}>📘 {t('safety_tips_nav')}</h1>
      </div>

      <div className="px-5 py-4 space-y-3 pb-20">
        {GUIDES.map(g => {
          const isOpen = open === g.id
          return (
            <div key={g.id} className="rounded-2xl overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
              <button onClick={() => { setOpen(isOpen ? null : g.id); setPlaying(null) }} className="w-full p-4 text-left flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl flex-shrink-0"
                  style={{ background: 'rgba(245,158,11,0.15)' }}>{g.icon}</div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-sm leading-tight" style={{ color: 'var(--text)' }}>{L(g.title)}</h3>
                  <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{L(g.description)}</p>
                  <span className="text-xs mt-1 inline-block" style={{ color: '#f59e0b' }}>
                    {g.tips.length} {lang === 'pt' ? 'dicas' : 'tips'}{g.video ? (lang === 'pt' ? ' · ▶ vídeo' : ' · ▶ video') : ''}
                  </span>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2"
                  style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
              {isOpen && (
                <div className="px-4 pb-4 space-y-2">
                  {g.video && (
                    <div className="mb-3">
                      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: 12, overflow: 'hidden', background: '#000' }}>
                        {playing === g.id ? (
                          <iframe
                            src={`https://www.youtube-nocookie.com/embed/${g.video.id}?autoplay=1&rel=0&playsinline=1`}
                            title={L(g.title)}
                            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                            allowFullScreen
                            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
                          />
                        ) : (
                          <button onClick={() => setPlaying(g.id)} aria-label={lang === 'pt' ? 'Ver vídeo' : 'Play video'}
                            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, padding: 0, cursor: 'pointer', background: '#000' }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`https://i.ytimg.com/vi/${g.video.id}/hqdefault.jpg`} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }} />
                            <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 64, height: 44, borderRadius: 12, background: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <svg width="22" height="22" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="#111" /></svg>
                            </span>
                          </button>
                        )}
                      </div>
                      <p className="text-xs mt-1.5" style={{ color: 'var(--muted)' }}>
                        ▶ {g.video.by}{g.video.lang === 'en' && lang === 'pt' ? ' · em inglês' : ''}
                      </p>
                    </div>
                  )}
                  {g.tips.map((tip, i) => (
                    <div key={i} className="flex gap-3 items-start p-3 rounded-xl" style={{ background: 'var(--surface)' }}>
                      <div className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 text-white"
                        style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)', minWidth: '24px' }}>{i + 1}</div>
                      <p className="text-sm" style={{ color: 'var(--text)' }}>{L(tip)}</p>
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
