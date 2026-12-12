'use client'
// 12/12: inscrição de testers. Os dados vão para o servidor (/api/beta) — nenhuma regra nova no Firestore.
// Textos da página pública em EN / PT / ES (o público de Dublin). // i18n-ok
import { useEffect, useState } from 'react'

type L = 'en' | 'pt' | 'es'
const T: Record<L, Record<string, string>> = { // i18n-ok
  en: {
// i18n-ok
    titulo: 'Help us test ZIVO', sub: 'Safety-first navigation for delivery riders. We are looking for riders in Dublin to try the app before launch.',
    b1: 'Risk zones on the map and safer routes around them', b2: 'Report police, bike theft or road works in 1 tap', b3: 'SOS that alerts your crew with your location', b4: 'Free PRO during the test',
    como: 'How the test works', c1: 'You get an invite to the Android test on Google Play (iPhone: you use the web app).', c2: 'Keep the app installed for 14 days and use it on your deliveries.', c3: 'Tell us what works and what does not.',
// i18n-ok
    nome: 'First name', email: 'Email (the Google account you use on your phone)', cidade: 'City', celular: 'Phone', outra: 'Other',
    entregas: 'Do you do deliveries?', sim: 'Yes', nao: 'Not yet', veiculo: 'Vehicle', bike: 'Bike', ebike: 'E-bike', moto: 'Scooter / motorbike', carro: 'Car',
    consent: 'I agree that ZIVO keeps these details to invite me to the test and contact me about it. I can ask to delete them at any time.',
    enviar: 'Sign me up', enviando: 'Sending…', ok: 'You are on the list! We will email you the invite when the test starts.', erro: 'Something went wrong. Try again or email zivo.app.ie@gmail.com.',
    faltam: 'Fill in your name, a valid email and accept the consent.', app: 'Open the app', priv: 'Privacy',
  },
  pt: {
// i18n-ok
    titulo: 'Ajude a testar o ZIVO', sub: 'Navegação com segurança em primeiro lugar para entregadores. Procuramos riders em Dublin para testar o app antes do lançamento.',
    b1: 'Zonas de risco no mapa e rotas mais seguras', b2: 'Reporte polícia, roubo de bike ou obra em 1 toque', b3: 'SOS que avisa o seu grupo com a sua localização', b4: 'PRO grátis durante o teste',
    como: 'Como funciona o teste', c1: 'Você recebe um convite para o teste no Google Play (Android). No iPhone, usa o app pelo navegador.', c2: 'Deixe o app instalado por 14 dias e use nas suas entregas.', c3: 'Conte para a gente o que funciona e o que não funciona.',
// i18n-ok
    nome: 'Primeiro nome', email: 'E-mail (a conta Google que você usa no celular)', cidade: 'Cidade', celular: 'Celular', outra: 'Outra',
    entregas: 'Você faz entregas?', sim: 'Sim', nao: 'Ainda não', veiculo: 'Veículo', bike: 'Bike', ebike: 'Bike elétrica', moto: 'Scooter / moto', carro: 'Carro',
    consent: 'Concordo que o ZIVO guarde estes dados para me convidar para o teste e falar comigo sobre ele. Posso pedir para apagar quando quiser.',
    enviar: 'Quero testar', enviando: 'Enviando…', ok: 'Você está na lista! Mandamos o convite por e-mail quando o teste começar.', erro: 'Algo deu errado. Tente de novo ou escreva para zivo.app.ie@gmail.com.',
    faltam: 'Preencha o nome, um e-mail válido e aceite o consentimento.', app: 'Abrir o app', priv: 'Privacidade',
  },
  es: {
// i18n-ok
    titulo: 'Ayúdanos a probar ZIVO', sub: 'Navegación con la seguridad primero para repartidores. Buscamos riders en Dublín para probar la app antes del lanzamiento.',
    b1: 'Zonas de riesgo en el mapa y rutas más seguras', b2: 'Reporta policía, robo de bici u obras con 1 toque', b3: 'SOS que avisa a tu grupo con tu ubicación', b4: 'PRO gratis durante la prueba',
    como: 'Cómo funciona la prueba', c1: 'Recibes una invitación a la prueba en Google Play (Android). En iPhone, usas la app web.', c2: 'Mantén la app instalada 14 días y úsala en tus repartos.', c3: 'Cuéntanos qué funciona y qué no.',
// i18n-ok
    nome: 'Nombre', email: 'Email (la cuenta de Google de tu móvil)', cidade: 'Ciudad', celular: 'Móvil', outra: 'Otra',
    entregas: '¿Haces repartos?', sim: 'Sí', nao: 'Todavía no', veiculo: 'Vehículo', bike: 'Bici', ebike: 'Bici eléctrica', moto: 'Scooter / moto', carro: 'Coche',
    consent: 'Acepto que ZIVO guarde estos datos para invitarme a la prueba y contactarme sobre ella. Puedo pedir que los borren cuando quiera.',
    enviar: 'Quiero probar', enviando: 'Enviando…', ok: '¡Estás en la lista! Te enviaremos la invitación por email cuando empiece la prueba.', erro: 'Algo salió mal. Inténtalo de nuevo o escribe a zivo.app.ie@gmail.com.',
    faltam: 'Rellena el nombre, un email válido y acepta el consentimiento.', app: 'Abrir la app', priv: 'Privacidad',
  },
}

const amber = 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)'
const campo: React.CSSProperties = { width: '100%', padding: '13px 14px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.16)', background: 'rgba(255,255,255,0.06)', color: '#fff', fontSize: 16, outline: 'none', boxSizing: 'border-box' }
const rotulo: React.CSSProperties = { display: 'block', fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.8)', margin: '14px 0 6px' }

function Opcoes({ valor, set, ops }: { valor: string; set: (v: string) => void; ops: [string, string][] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {ops.map(([v, txt]) => (
        <button type="button" key={v} onClick={() => set(v)} aria-pressed={valor === v}
          style={{ padding: '9px 13px', borderRadius: 999, fontSize: 14, fontWeight: 700, cursor: 'pointer',
            border: valor === v ? '1px solid #f59e0b' : '1px solid rgba(255,255,255,0.16)',
            background: valor === v ? 'rgba(245,158,11,0.18)' : 'transparent', color: valor === v ? '#fbbf24' : 'rgba(255,255,255,0.85)' }}>
          {txt}
        </button>
      ))}
    </div>
  )
}

export default function Beta() {
  const [lang, setLang] = useState<L>('en')
  // idioma do celular depois de montar (evita diferença entre o HTML do servidor e o do navegador)
  useEffect(() => {
    const n = (navigator.language || '').slice(0, 2)
    if (n === 'pt' || n === 'es') setLang(n)
  }, [])
  const t = T[lang]
  const [nome, setNome] = useState(''); const [email, setEmail] = useState('')
  const [cidade, setCidade] = useState('dublin'); const [celular, setCelular] = useState('android')
  const [entregas, setEntregas] = useState('sim'); const [veiculo, setVeiculo] = useState('ebike')
  const [consent, setConsent] = useState(false); const [site, setSite] = useState('')  // site = armadilha para robôs
  const [estado, setEstado] = useState<'' | 'enviando' | 'ok' | 'erro' | 'faltam'>('')

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!nome.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !consent) { setEstado('faltam'); return }
    setEstado('enviando')
    try {
      const r = await fetch('/api/beta', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome, email, cidade, celular, entregas, veiculo, consent, idioma: lang, site }) })
      setEstado(r.ok ? 'ok' : 'erro')
    } catch { setEstado('erro') }
  }

  return (
    <main style={{ position: 'fixed', inset: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain', background: '#0b0f17', color: '#fff', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: 460, margin: '0 auto', padding: 'calc(18px + env(safe-area-inset-top, 0px)) 20px 40px' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/icons/v2/zivo-app.svg" alt="" width={34} height={34} style={{ borderRadius: 9 }} />
          <span style={{ fontWeight: 800, fontSize: 20 }}>ZIVO</span>
          <div role="group" style={{ marginLeft: 'auto', display: 'inline-flex', background: 'rgba(255,255,255,0.08)', borderRadius: 999, padding: 3 }}>
            {(['en', 'pt', 'es'] as L[]).map(l => (
              <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l}
                style={{ border: 'none', borderRadius: 999, padding: '6px 11px', fontSize: 12, fontWeight: 800, cursor: 'pointer', background: lang === l ? '#f59e0b' : 'transparent', color: lang === l ? '#111' : 'rgba(255,255,255,0.75)' }}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </header>

        <section style={{ marginTop: 30 }}>
{/* i18n-ok */}
          <span style={{ display: 'inline-block', fontSize: 12, fontWeight: 800, color: '#111', background: amber, borderRadius: 999, padding: '4px 10px' }}>BETA</span>
          <h1 style={{ fontSize: 30, lineHeight: 1.12, fontWeight: 800, margin: '12px 0 0', letterSpacing: '-0.02em' }}>{t.titulo}</h1>
          <p style={{ fontSize: 16, lineHeight: 1.5, color: 'rgba(255,255,255,0.72)', margin: '12px 0 0' }}>{t.sub}</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: '20px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[['🛡️', t.b1], ['⚠️', t.b2], ['🆘', t.b3], ['⭐', t.b4]].map(([i, x]) => (
              <li key={x} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '11px 14px', borderRadius: 14, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', fontSize: 14.5 }}>
                <span aria-hidden style={{ fontSize: 20 }}>{i}</span>{x}
              </li>
            ))}
          </ul>
        </section>

        <section style={{ marginTop: 26 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, margin: '0 0 10px' }}>{t.como}</h2>
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 9 }}>
            {[t.c1, t.c2, t.c3].map((p, i) => (
              <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 14, color: 'rgba(255,255,255,0.85)', lineHeight: 1.4 }}>
                <span style={{ width: 24, height: 24, borderRadius: 12, background: '#f59e0b', color: '#111', fontWeight: 800, fontSize: 12, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{i + 1}</span>{p}
              </li>
            ))}
          </ol>
        </section>

        {estado === 'ok' ? (
          <div role="status" style={{ marginTop: 28, padding: 18, borderRadius: 16, background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.4)', fontSize: 15, lineHeight: 1.5 }}>✅ {t.ok}</div>
        ) : (
          <form onSubmit={enviar} style={{ marginTop: 22 }} noValidate>
            <label style={rotulo} htmlFor="b-nome">{t.nome}</label>
            <input id="b-nome" style={campo} value={nome} onChange={e => setNome(e.target.value)} maxLength={40} autoComplete="given-name" />
            <label style={rotulo} htmlFor="b-email">{t.email}</label>
            <input id="b-email" style={campo} type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={120} autoComplete="email" />
            <input aria-hidden tabIndex={-1} value={site} onChange={e => setSite(e.target.value)} style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} autoComplete="off" />
            <span style={rotulo}>{t.cidade}</span>
            <Opcoes valor={cidade} set={setCidade} ops={[['dublin', 'Dublin'], ['florianopolis', 'Florianópolis'], ['outra', t.outra]]} />
            <span style={rotulo}>{t.celular}</span>
            <Opcoes valor={celular} set={setCelular} ops={[['android', 'Android'], ['iphone', 'iPhone']]} />
            <span style={rotulo}>{t.entregas}</span>
            <Opcoes valor={entregas} set={setEntregas} ops={[['sim', t.sim], ['nao', t.nao]]} />
            <span style={rotulo}>{t.veiculo}</span>
            <Opcoes valor={veiculo} set={setVeiculo} ops={[['bike', t.bike], ['ebike', t.ebike], ['moto', t.moto], ['carro', t.carro]]} />
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 18, fontSize: 13, lineHeight: 1.45, color: 'rgba(255,255,255,0.75)', cursor: 'pointer' }}>
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1, accentColor: '#f59e0b', flexShrink: 0 }} />
              <span>{t.consent}</span>
            </label>
            {(estado === 'faltam' || estado === 'erro') && (
              <p role="alert" style={{ color: '#ff8a8e', fontSize: 13.5, margin: '12px 0 0' }}>{estado === 'faltam' ? t.faltam : t.erro}</p>
            )}
            <button type="submit" disabled={estado === 'enviando'}
              style={{ width: '100%', marginTop: 18, padding: '15px 0', borderRadius: 14, border: 'none', fontSize: 16, fontWeight: 800, color: '#111', background: amber, cursor: 'pointer', opacity: estado === 'enviando' ? 0.6 : 1 }}>
              {estado === 'enviando' ? t.enviando : t.enviar}
            </button>
          </form>
        )}

        <footer style={{ marginTop: 30, fontSize: 12.5, color: 'rgba(255,255,255,0.5)', textAlign: 'center', lineHeight: 1.7 }}>
{/* i18n-ok */}
          <a href="/" style={{ color: '#f59e0b' }}>{t.app}</a> · <a href="/privacidade" style={{ color: '#f59e0b' }}>{t.priv}</a> · <a href="https://instagram.com/zivoriders" style={{ color: '#f59e0b' }}>@zivoriders</a>
        </footer>
      </div>
    </main>
  )
}
