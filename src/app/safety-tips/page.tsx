// src/app/safety-tips/page.tsx
// Guias de segurança em texto (sem vídeos "em construção"). PT e EN; outras línguas usam EN.
'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLang } from '@/contexts/LangContext'

type Txt = { en: string; pt: string }
interface Guide { id: string; icon: string; title: Txt; description: Txt; tips: Txt[] }

const GUIDES: Guide[] = [
  {
    id: 'g1', icon: '🔐',
    title: { en: 'How to lock your bike properly', pt: 'Como trancar bem a bike' },
    description: { en: 'The D-lock + chain technique used by professional couriers.', pt: 'A técnica cadeado em U + corrente usada por estafetas profissionais.' },
    tips: [
      { en: 'Always lock through the frame AND the rear wheel', pt: 'Tranca sempre pelo quadro E pela roda traseira' },
      { en: 'D-lock on the rear wheel + chain through the frame to a fixed object', pt: 'Cadeado em U na roda traseira + corrente pelo quadro a um ponto fixo' },
      { en: 'Leave minimal slack in the lock — harder to use tools', pt: 'Deixa o cadeado justo, com pouca folga — dificulta o uso de ferramentas' },
      { en: 'Lock at hip height — harder to attack with leverage', pt: 'Tranca à altura da anca — mais difícil de forçar com alavanca' },
      { en: 'Never use a cable lock alone — it can be cut in seconds', pt: 'Nunca uses só um cabo — corta-se em segundos' },
    ],
  },
  {
    id: 'g2', icon: '🏪',
    title: { en: 'Safe parking during deliveries', pt: 'Estacionar em segurança nas entregas' },
    description: { en: 'Where and how to park during short stops at restaurants and customers.', pt: 'Onde e como estacionar nas paragens curtas em restaurantes e clientes.' },
    tips: [
      { en: 'Park as close to the entrance as possible — always in sight', pt: 'Estaciona o mais perto possível da entrada — sempre à vista' },
      { en: 'Choose busy, well-lit spots even if slightly further', pt: 'Prefere sítios movimentados e iluminados, mesmo que um pouco mais longe' },
      { en: 'Never leave your bike/moto more than 2 min without locking', pt: 'Nunca deixes a bike/mota mais de 2 min sem trancar' },
      { en: "Ask restaurant staff if there's a safe area at the back", pt: 'Pergunta no restaurante se há uma zona segura nas traseiras' },
      { en: 'Face your bike towards the exit for a quick departure', pt: 'Deixa a bike virada para a saída para sair depressa' },
    ],
  },
  {
    id: 'g3', icon: '👁️',
    title: { en: 'Spotting & avoiding risky areas', pt: 'Reconhecer e evitar zonas de risco' },
    description: { en: 'How to identify and avoid areas with high theft risk.', pt: 'Como identificar e evitar zonas com muito roubo.' },
    tips: [
      { en: 'Check the red zones on the ZIVO map before your route', pt: 'Vê as zonas vermelhas no mapa do ZIVO antes de sair' },
      { en: 'Trust your instincts — if it feels wrong, leave', pt: 'Confia no teu instinto — se parece mal, sai dali' },
      { en: 'Avoid stopping in blind alleys or dark side streets', pt: 'Evita parar em becos sem saída ou ruas escuras' },
      { en: 'Report what you see with one tap — it protects other riders', pt: 'Reporta o que vês com 1 toque — protege os outros riders' },
      { en: "Vary your route — don't create predictable patterns", pt: 'Varia o caminho — não cries rotinas previsíveis' },
    ],
  },
  {
    id: 'g4', icon: '📡',
    title: { en: 'Hiding a GPS tracker', pt: 'Esconder um localizador GPS' },
    description: { en: 'Best places to hide an AirTag or GPS tracker on bikes and motos.', pt: 'Os melhores sítios para esconder um AirTag ou GPS na bike ou mota.' },
    tips: [
      { en: 'Inside the handlebar tube (bikes) — use a waterproof case', pt: 'Dentro do guiador (bike) — numa caixa impermeável' },
      { en: 'Under the seat compartment (moto) — wrap it in foam', pt: 'Debaixo do banco (mota) — embrulhado em espuma' },
      { en: 'Inside a frame bag or under the bottle cage', pt: 'Dentro de uma bolsa do quadro ou debaixo do suporte da garrafa' },
      { en: 'Write down your frame number and keep photos of your bike', pt: 'Aponta o número do quadro e guarda fotos da bike' },
      { en: 'Use 2 trackers in different places for redundancy', pt: 'Usa 2 localizadores em sítios diferentes, por segurança' },
    ],
  },
  {
    id: 'g5', icon: '🚨',
    title: { en: 'If your bike is stolen', pt: 'Se te roubarem a bike' },
    description: { en: 'Immediate steps to take if your bike or moto is stolen.', pt: 'O que fazer logo a seguir a um roubo da bike ou mota.' },
    tips: [
      { en: 'In danger? Call An Garda Síochána: 999 or 112', pt: 'Em perigo? Liga para a Garda: 999 ou 112' },
      { en: 'Share the tracker location with the Gardaí — do not confront the thief', pt: 'Partilha a localização do GPS com a Garda — não confrontes o ladrão' },
      { en: 'Report it at your local Garda station or garda.ie for insurance', pt: 'Faz queixa na esquadra ou em garda.ie, para o seguro' },
      { en: 'Contact your insurer within 24 hours', pt: 'Contacta o seguro nas primeiras 24 horas' },
      { en: 'Ask nearby businesses for CCTV footage', pt: 'Pede imagens de CCTV aos negócios perto' },
      { en: 'Post photos and frame number in local Dublin rider groups', pt: 'Publica fotos e o número do quadro nos grupos de riders de Dublin' },
    ],
  },
]

export default function SafetyTipsPage() {
  const router = useRouter()
  const { t, lang } = useLang()
  const L = (x: Txt) => (lang === 'pt' ? x.pt : x.en)
  const [open, setOpen] = useState<string | null>(null)

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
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
              <button onClick={() => setOpen(isOpen ? null : g.id)} className="w-full p-4 text-left flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl flex-shrink-0"
                  style={{ background: 'rgba(245,158,11,0.15)' }}>{g.icon}</div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-sm leading-tight" style={{ color: 'var(--text)' }}>{L(g.title)}</h3>
                  <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{L(g.description)}</p>
                  <span className="text-xs mt-1 inline-block" style={{ color: '#f59e0b' }}>
                    {g.tips.length} {lang === 'pt' ? 'dicas' : 'tips'}
                  </span>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2"
                  style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
              {isOpen && (
                <div className="px-4 pb-4 space-y-2">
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
