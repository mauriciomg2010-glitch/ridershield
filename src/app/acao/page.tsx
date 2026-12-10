'use client'
// Página própria do ZIVO para os links dos emails do Firebase (confirmar email, nova senha,
// recuperar email). Configurar no Firebase: Authentication > Templates > "Personalizar URL de ação"
// → https://zivoriders.com/acao
import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { applyActionCode, verifyPasswordResetCode, confirmPasswordReset } from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { useLang } from '@/contexts/LangContext'

type Estado = 'a-carregar' | 'ok' | 'erro' | 'senha'

/** Devolve a CHAVE do texto (área seguranca); a tradução é feita no render. */
function erroTexto(code: string) {
  if (code.includes('expired')) return 'seguranca.acao_expirou'
  if (code.includes('invalid') || code.includes('used')) return 'seguranca.acao_usado'
  if (code.includes('weak-password')) return 'seguranca.acao_senha_curta'
  if (code.includes('network')) return 'seguranca.acao_sem_internet'
  return 'seguranca.acao_falhou'
}

function Acao() {
  const p = useSearchParams()
  const { t } = useLang()
  const mode = p.get('mode') ?? ''
  const code = p.get('oobCode') ?? ''
  const [estado, setEstado] = useState<Estado>('a-carregar')
  const [msg, setMsg] = useState('') // chave do texto (traduzida no render)
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!code) { setEstado('erro'); setMsg('seguranca.acao_incompleto'); return }
    auth.languageCode = 'pt'
    if (mode === 'verifyEmail' || mode === 'recoverEmail' || mode === 'verifyAndChangeEmail') {
      applyActionCode(auth, code)
        .then(() => {
          setEstado('ok')
          setMsg(mode === 'verifyEmail' ? 'seguranca.acao_email_ok' : 'seguranca.acao_email_atualizado')
          auth.currentUser?.reload().catch(() => {})
        })
        .catch(e => { setEstado('erro'); setMsg(erroTexto(String(e?.code ?? ''))) })
    } else if (mode === 'resetPassword') {
      verifyPasswordResetCode(auth, code)
        .then(em => { setEmail(em); setEstado('senha') })
        .catch(e => { setEstado('erro'); setMsg(erroTexto(String(e?.code ?? ''))) })
    } else { setEstado('erro'); setMsg('seguranca.acao_nao_reconhecido') }
  }, [mode, code])

  async function gravarSenha(e: React.FormEvent) {
    e.preventDefault()
    if (senha.length < 6) { setMsg('seguranca.acao_senha_curta'); return }
    setBusy(true); setMsg('')
    try { await confirmPasswordReset(auth, code, senha); setEstado('ok'); setMsg('seguranca.acao_senha_salva') }
    catch (err: any) { setMsg(erroTexto(String(err?.code ?? ''))) }
    setBusy(false)
  }

  // 08/12: visual novo (pedido do Maurício: "bonito, moderno, um botão — não parecer vírus")
  const btn: React.CSSProperties = {
    display: 'block', width: '100%', marginTop: 26, padding: '16px 0', borderRadius: 16,
    background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 55%, #f97316 100%)', color: '#111',
    fontWeight: 800, fontSize: 17, border: 'none', textAlign: 'center', textDecoration: 'none',
    boxShadow: '0 10px 30px rgba(245,158,11,0.35)', cursor: 'pointer',
  }
  const icone = (bg: string, conteudo: React.ReactNode) => (
    <div style={{ width: 84, height: 84, borderRadius: 42, margin: '0 auto', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'zPop .45s cubic-bezier(.2,1.4,.4,1) both' }}>{conteudo}</div>
  )

  return (
    <main style={{ position: 'fixed', inset: 0, overflowY: 'auto', background: 'radial-gradient(120% 70% at 50% 0%, #2a1d05 0%, #0a0e1a 55%)', color: 'white', fontFamily: "'DM Sans', system-ui, sans-serif", WebkitOverflowScrolling: 'touch' } as React.CSSProperties}>
      {/* i18n-ok (CSS) */}
      <style>{`
        @keyframes zPop { from { transform: scale(.6); opacity: 0 } to { transform: scale(1); opacity: 1 } }
        @keyframes zUp { from { transform: translateY(14px); opacity: 0 } to { transform: none; opacity: 1 } }
        @keyframes zSpin { to { transform: rotate(360deg) } }
        @media (prefers-reduced-motion: reduce) { * { animation: none !important } }
      `}</style>
      <div style={{ minHeight: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 20px' }}>
        <div style={{ maxWidth: 400, width: '100%', textAlign: 'center', animation: 'zUp .4s ease-out both' }}>
          <img src="/icons/v2/zivo-192.png" alt="ZIVO" width={56} height={56} style={{ borderRadius: 14, margin: '0 auto 28px', display: 'block', boxShadow: '0 8px 24px rgba(245,158,11,0.3)' }} />
          <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 24, padding: '32px 24px 28px' }}>
            {estado === 'a-carregar' && <>
              <div style={{ width: 44, height: 44, margin: '8px auto 18px', borderRadius: 22, border: '4px solid rgba(245,158,11,0.25)', borderTopColor: '#f59e0b', animation: 'zSpin .9s linear infinite' }} />
              <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: 16, margin: 0 }}>{t('seguranca.acao_confirmando')}</p>
            </>}

            {estado === 'ok' && <>
              {icone('linear-gradient(135deg, #22c55e, #15803d)', <svg width="42" height="42" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>)}
              <h1 style={{ fontSize: 26, fontWeight: 800, margin: '20px 0 0', letterSpacing: -0.3 }}>{t('seguranca.acao_tudo_certo')}</h1>
              <p style={{ color: 'rgba(255,255,255,0.72)', fontSize: 16, lineHeight: 1.5, margin: '10px 0 0' }}>{t(msg)}</p>
              <a href="/" style={btn}>{t('seguranca.acao_abrir')}</a>
              <p style={{ color: 'rgba(255,255,255,0.45)', fontSize: 13, margin: '14px 0 0', lineHeight: 1.45 }}>{t('seguranca.acao_ja_aberto')}</p>
            </>}

            {estado === 'erro' && <>
              {icone('rgba(245,158,11,0.15)', <span style={{ fontSize: 40 }}>⚠️</span>)}
              <h1 style={{ fontSize: 24, fontWeight: 800, margin: '20px 0 0' }}>{t('seguranca.acao_erro_titulo')}</h1>
              <p style={{ color: 'rgba(255,255,255,0.72)', fontSize: 16, lineHeight: 1.5, margin: '10px 0 0' }}>{t(msg)}</p>
              <a href="/" style={btn}>{t('seguranca.acao_abrir')}</a>
            </>}

            {estado === 'senha' && (
              <form onSubmit={gravarSenha}>
                {icone('rgba(245,158,11,0.15)', <span style={{ fontSize: 38 }}>🔑</span>)}
                <h1 style={{ fontSize: 24, fontWeight: 800, margin: '20px 0 0' }}>{t('seguranca.acao_nova_senha')}</h1>
                <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, margin: '8px 0 0' }}>{t('seguranca.acao_para')} <b style={{ color: '#fbbf24' }}>{email}</b></p>
                <input type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} placeholder={t('seguranca.acao_placeholder')}
                  style={{ width: '100%', marginTop: 20, padding: '15px 16px', borderRadius: 14, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(0,0,0,0.35)', color: 'white', fontSize: 16, boxSizing: 'border-box', outline: 'none' }} />
                <button type="submit" disabled={busy} style={btn}>{busy ? t('seguranca.acao_salvando') : t('seguranca.acao_salvar')}</button>
                {msg && <p style={{ color: '#fca5a5', fontSize: 13, marginTop: 12 }}>{t(msg)}</p>}
              </form>
            )}
          </div>
          {/* i18n-ok (slogan da marca, igual em todos os idiomas) */}
          <p style={{ color: 'rgba(255,255,255,0.35)', fontSize: 12, marginTop: 22, letterSpacing: 0.3 }}>ZIVO · Navigate safe. Arrive alive.</p>
        </div>
      </div>
    </main>
  )
}

export default function Page() {
  return <Suspense fallback={null}><Acao /></Suspense>
}
