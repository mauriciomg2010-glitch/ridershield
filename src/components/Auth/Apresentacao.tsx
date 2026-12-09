// src/components/Auth/Apresentacao.tsx
// 09/12 (sugestão do Thales): quem chega a zivoriders.com pelo link ou pelo Google vê primeiro o que
// é o ZIVO; o login fica a seguir. Textos honestos (auditoria): só o que o app faz hoje.
'use client'
import { useLang } from '@/contexts/LangContext'

type L = 'pt' | 'en'

const TXT: Record<L, {
  hero: string; sub: string; criar: string; entrar: string; gratis: string
  itens: { i: string; t: string; d: string }[]; como: string; passos: string[]
  aviso: string; termos: string; privacidade: string; contato: string; legenda: string
}> = {
  en: {
    hero: 'Navigate safe. Arrive alive.',
    sub: 'Navigation for delivery riders in Dublin, with routes that avoid risk areas reported by riders.',
    criar: 'Create free account', entrar: 'I already have an account', gratis: 'Free · works in your phone browser · Android app coming to Google Play',
    itens: [
      { i: '🧭', t: 'Safer route', d: 'See the fastest route and a safer one that avoids risk zones, with voice guidance for moto, bike and walking.' },
      { i: '🛡️', t: 'Risk zones', d: 'Areas mapped by the ZIVO team plus rider reports (robbery, bike theft, police, hazards). Community data, so it can be incomplete.' },
      { i: '🆘', t: 'SOS', d: 'One tap opens a message to your emergency contacts with your location, or calls 112.' },
      { i: '👥', t: 'Groups', d: 'Ride with friends and see each other on the map. Your live location is only shared when you turn it on.' },
      { i: '💶', t: 'Earnings', d: 'Track shifts, costs and your real €/hour.' },
    ],
    como: 'How it works',
    passos: ['Create your account with Google or email', 'Search the delivery address or paste the Google Maps link', 'Choose the safe or the fast route and go'],
    aviso: 'ZIVO helps you plan, it does not replace emergency services or your own judgement on the road.',
    termos: 'Terms', privacidade: 'Privacy', contato: 'Contact', legenda: 'Illustration: safe route (blue) going around a risk zone (red)',
  },
  pt: {
    hero: 'Navegue seguro. Chegue bem.',
    sub: 'Navegação para entregadores em Dublin, com rotas que desviam das áreas de risco reportadas pelos riders.',
    criar: 'Criar conta grátis', entrar: 'Já tenho conta', gratis: 'Grátis · funciona no navegador do celular · app Android em breve na Google Play',
    itens: [
      { i: '🧭', t: 'Rota mais segura', d: 'Veja a rota mais rápida e uma mais segura que desvia das zonas de risco, com voz para moto, bike e a pé.' },
      { i: '🛡️', t: 'Zonas de risco', d: 'Áreas mapeadas pela equipe ZIVO e reports dos riders (assalto, roubo de bike, polícia, perigos na via). São dados da comunidade e podem estar incompletos.' },
      { i: '🆘', t: 'SOS', d: 'Um toque abre a mensagem para os seus contatos de emergência com a sua localização, ou liga para o 112.' },
      { i: '👥', t: 'Grupos', d: 'Ande com os amigos e vejam-se no mapa. A sua localização ao vivo só é compartilhada quando você liga.' },
      { i: '💶', t: 'Ganhos', d: 'Registre turnos, custos e o seu €/hora de verdade.' },
    ],
    como: 'Como funciona',
    passos: ['Crie a conta com Google ou email', 'Pesquise o endereço da entrega ou cole o link do Google Maps', 'Escolha a rota segura ou a rápida e siga'],
    aviso: 'O ZIVO ajuda a planejar; não substitui os serviços de emergência nem a sua atenção na rua.',
    termos: 'Termos', privacidade: 'Privacidade', contato: 'Contato', legenda: 'Ilustração: rota segura (azul) contornando uma zona de risco (vermelha)',
  },
}

/** Botão EN | PT (o resto do app continua a usar a mesma escolha). */
export function BotaoIdioma() {
  const { lang, setLang } = useLang()
  const atual: L = lang === 'pt' ? 'pt' : 'en'
  return (
    <div role="group" aria-label="Language / Idioma" style={{ display: 'inline-flex', background: 'rgba(255,255,255,0.08)', borderRadius: 999, padding: 3, border: '1px solid rgba(255,255,255,0.12)' }}>
      {(['en', 'pt'] as L[]).map((l) => (
        <button key={l} onClick={() => setLang(l)} aria-pressed={atual === l}
          style={{ border: 'none', borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer',
            background: atual === l ? '#f59e0b' : 'transparent', color: atual === l ? '#111' : 'rgba(255,255,255,0.75)' }}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

/** Ilustração simples (não é captura de tela): mapa escuro, zona vermelha e a rota azul a contorná-la. */
function Ilustracao({ legenda }: { legenda: string }) {
  return (
    <figure style={{ margin: '28px auto 0', maxWidth: 300 }}>
      <svg viewBox="0 0 300 220" role="img" aria-label={legenda} style={{ width: '100%', height: 'auto', borderRadius: 22, border: '1px solid rgba(255,255,255,0.12)', background: '#1b2330', display: 'block' }}>
        <g stroke="#2c3648" strokeWidth="10" strokeLinecap="round">
          <path d="M-10 60 H310" /><path d="M-10 150 H310" /><path d="M70 -10 V230" /><path d="M200 -10 V230" />
        </g>
        <g stroke="#3a465c" strokeWidth="4"><path d="M-10 105 H310" /><path d="M135 -10 V230" /><path d="M255 -10 V230" /></g>
        <path d="M150 70 L240 85 L250 140 L170 150 Z" fill="rgba(229,72,77,0.28)" stroke="#e5484d" strokeWidth="2" strokeDasharray="6 4" />
        <path d="M70 200 V150 H135 V60 H255 V20" fill="none" stroke="#9aa3b2" strokeWidth="5" strokeDasharray="2 8" strokeLinecap="round" opacity="0.6" />
        <path d="M70 200 V105 H135 V60 H200 V20 H255" fill="none" stroke="#4c8dff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="70" cy="200" r="9" fill="#4c8dff" stroke="#fff" strokeWidth="3" />
        <g transform="translate(243 2)"><path d="M12 0 C5 0 0 5 0 12 C0 20 12 30 12 30 C12 30 24 20 24 12 C24 5 19 0 12 0 Z" fill="#f59e0b" /><circle cx="12" cy="12" r="4.5" fill="#111" /></g>
        <text x="205" y="120" fill="#ff8a8e" fontSize="12" fontWeight="700" fontFamily="system-ui, sans-serif" textAnchor="middle">⚠</text>
      </svg>
      <figcaption style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', textAlign: 'center', marginTop: 8 }}>{legenda}</figcaption>
    </figure>
  )
}

export default function Apresentacao({ onCriar, onEntrar }: { onCriar: () => void; onEntrar: () => void }) {
  const { lang } = useLang()
  const T = TXT[lang === 'pt' ? 'pt' : 'en']
  const botao: React.CSSProperties = { width: '100%', padding: '15px 0', borderRadius: 14, fontSize: 16, fontWeight: 800, cursor: 'pointer' }
  return (
    <div className="fixed inset-0 bg-shield-bg overflow-y-auto" style={{ WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain', color: '#fff' }}>
      <div style={{ maxWidth: 440, margin: '0 auto', padding: 'calc(16px + env(safe-area-inset-top, 0px)) 20px calc(36px + env(safe-area-inset-bottom, 0px))' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/icons/v2/zivo-app.svg" alt="" width={34} height={34} style={{ borderRadius: 9 }} />
          <span style={{ fontWeight: 800, fontSize: 20, letterSpacing: '-0.01em' }}>ZIVO</span>
          <span style={{ marginLeft: 'auto' }}><BotaoIdioma /></span>
        </header>

        <section style={{ marginTop: 34, textAlign: 'center' }}>
          <h1 style={{ fontSize: 32, lineHeight: 1.12, fontWeight: 800, margin: 0, letterSpacing: '-0.02em' }}>{T.hero}</h1>
          <p style={{ fontSize: 16, lineHeight: 1.5, color: 'rgba(255,255,255,0.72)', margin: '14px 0 0' }}>{T.sub}</p>
          <Ilustracao legenda={T.legenda} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 26 }}>
            <button onClick={onCriar} style={{ ...botao, border: 'none', color: '#111', background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)' }}>{T.criar}</button>
            <button onClick={onEntrar} style={{ ...botao, border: '1px solid rgba(255,255,255,0.2)', color: '#fff', background: 'transparent' }}>{T.entrar}</button>
          </div>
          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 12 }}>{T.gratis}</p>
        </section>

        <section style={{ marginTop: 36, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {T.itens.map((it) => (
            <div key={it.t} style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: '14px 16px', borderRadius: 16, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <span style={{ fontSize: 24, lineHeight: 1 }} aria-hidden>{it.i}</span>
              <div>
                <h2 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>{it.t}</h2>
                <p style={{ fontSize: 13.5, lineHeight: 1.45, color: 'rgba(255,255,255,0.68)', margin: '4px 0 0' }}>{it.d}</p>
              </div>
            </div>
          ))}
        </section>

        <section style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, margin: '0 0 12px' }}>{T.como}</h2>
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {T.passos.map((p, i) => (
              <li key={p} style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 14, color: 'rgba(255,255,255,0.85)' }}>
                <span style={{ width: 26, height: 26, borderRadius: 13, background: '#f59e0b', color: '#111', fontWeight: 800, fontSize: 13, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{i + 1}</span>
                {p}
              </li>
            ))}
          </ol>
          <button onClick={onCriar} style={{ ...botao, marginTop: 22, border: 'none', color: '#111', background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)' }}>{T.criar}</button>
        </section>

        <footer style={{ marginTop: 30, fontSize: 12, color: 'rgba(255,255,255,0.5)', textAlign: 'center', lineHeight: 1.6 }}>
          <p style={{ margin: '0 0 10px' }}>{T.aviso}</p>
          <a href="/termos" style={{ color: '#f59e0b' }}>{T.termos}</a> · <a href="/privacidade" style={{ color: '#f59e0b' }}>{T.privacidade}</a> · <a href="mailto:zivo.app.ie@gmail.com" style={{ color: '#f59e0b' }}>{T.contato}</a>
        </footer>
      </div>
    </div>
  )
}
