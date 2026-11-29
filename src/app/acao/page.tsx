'use client'
// Página própria do ZIVO para os links dos emails do Firebase (confirmar email, nova senha,
// recuperar email). Configurar no Firebase: Authentication > Templates > "Personalizar URL de ação"
// → https://ridershield.vercel.app/acao
import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { applyActionCode, verifyPasswordResetCode, confirmPasswordReset } from 'firebase/auth'
import { auth } from '@/lib/firebase'

type Estado = 'a-carregar' | 'ok' | 'erro' | 'senha'

function erroTexto(code: string) {
  if (code.includes('expired')) return 'Este link expirou. Abre o ZIVO e pede um novo.'
  if (code.includes('invalid') || code.includes('used')) return 'Este link já foi usado ou não é válido. Se já confirmaste, é só abrir o ZIVO.'
  if (code.includes('weak-password')) return 'A senha tem de ter pelo menos 6 caracteres.'
  if (code.includes('network')) return 'Sem ligação à internet. Tenta outra vez.'
  return 'Não foi possível concluir. Abre o ZIVO e tenta outra vez.'
}

function Acao() {
  const p = useSearchParams()
  const mode = p.get('mode') ?? ''
  const code = p.get('oobCode') ?? ''
  const [estado, setEstado] = useState<Estado>('a-carregar')
  const [msg, setMsg] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!code) { setEstado('erro'); setMsg('Link incompleto. Abre o link diretamente a partir do email.'); return }
    auth.languageCode = 'pt'
    if (mode === 'verifyEmail' || mode === 'recoverEmail' || mode === 'verifyAndChangeEmail') {
      applyActionCode(auth, code)
        .then(() => {
          setEstado('ok')
          setMsg(mode === 'verifyEmail' ? 'Email confirmado. A tua conta ZIVO está ativa.' : 'Email atualizado na tua conta ZIVO.')
          auth.currentUser?.reload().catch(() => {})
        })
        .catch(e => { setEstado('erro'); setMsg(erroTexto(String(e?.code ?? ''))) })
    } else if (mode === 'resetPassword') {
      verifyPasswordResetCode(auth, code)
        .then(em => { setEmail(em); setEstado('senha') })
        .catch(e => { setEstado('erro'); setMsg(erroTexto(String(e?.code ?? ''))) })
    } else { setEstado('erro'); setMsg('Link não reconhecido.') }
  }, [mode, code])

  async function gravarSenha(e: React.FormEvent) {
    e.preventDefault()
    if (senha.length < 6) { setMsg('A senha tem de ter pelo menos 6 caracteres.'); return }
    setBusy(true); setMsg('')
    try { await confirmPasswordReset(auth, code, senha); setEstado('ok'); setMsg('Senha nova gravada. Já podes entrar no ZIVO.') }
    catch (err: any) { setMsg(erroTexto(String(err?.code ?? ''))) }
    setBusy(false)
  }

  const btn: React.CSSProperties = { display: 'block', width: '100%', marginTop: 22, padding: '15px 0', borderRadius: 14, background: '#f59e0b', color: '#111', fontWeight: 800, fontSize: 16, border: 'none', textAlign: 'center', textDecoration: 'none' }

  return (
    <main style={{ minHeight: '100vh', background: '#0a0e1a', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, color: 'white', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 380, width: '100%', textAlign: 'center' }}>
        <img src="/icons/v2/zivo-192.png" alt="ZIVO" width={72} height={72} style={{ borderRadius: 18, margin: '0 auto 20px', display: 'block' }} />
        {estado === 'a-carregar' && <p style={{ color: 'rgba(255,255,255,0.7)' }}>A confirmar…</p>}

        {estado === 'ok' && <>
          <div style={{ fontSize: 44, lineHeight: 1 }}>✅</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: '12px 0 0' }}>Tudo certo!</h1>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 15, lineHeight: 1.5, marginTop: 10 }}>{msg}</p>
          <a href="/" style={btn}>Abrir o ZIVO</a>
          <p style={{ color: 'rgba(255,255,255,0.45)', fontSize: 13, marginTop: 14 }}>Se o ZIVO já estava aberto no telemóvel, volta a ele: entra sozinho.</p>
        </>}

        {estado === 'erro' && <>
          <div style={{ fontSize: 44, lineHeight: 1 }}>⚠️</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: '12px 0 0' }}>Algo correu mal</h1>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 15, lineHeight: 1.5, marginTop: 10 }}>{msg}</p>
          <a href="/" style={btn}>Abrir o ZIVO</a>
        </>}

        {estado === 'senha' && (
          <form onSubmit={gravarSenha}>
            <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Nova senha</h1>
            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, marginTop: 8 }}>para <b style={{ color: '#f59e0b' }}>{email}</b></p>
            <input type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} placeholder="Pelo menos 6 caracteres"
              style={{ width: '100%', marginTop: 18, padding: '14px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.15)', background: '#111827', color: 'white', fontSize: 16, boxSizing: 'border-box' }} />
            <button type="submit" disabled={busy} style={btn}>{busy ? 'A gravar…' : 'Gravar senha'}</button>
            {msg && <p style={{ color: '#fca5a5', fontSize: 13, marginTop: 12 }}>{msg}</p>}
          </form>
        )}

        <p style={{ color: 'rgba(255,255,255,0.35)', fontSize: 12, marginTop: 28 }}>ZIVO · Navigate safe. Arrive alive.</p>
      </div>
    </main>
  )
}

export default function Page() {
  return <Suspense fallback={null}><Acao /></Suspense>
}
