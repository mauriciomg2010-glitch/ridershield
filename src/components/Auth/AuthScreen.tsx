// src/components/Auth/AuthScreen.tsx
'use client'
import { useState, useRef, useEffect } from 'react'
import { enviarSenhaNova } from '@/lib/emailsConta'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { validateReferralCode } from '@/lib/firestore'
import { auth } from '@/lib/firebase'
import { captureReferralFromUrl, clearPendingReferral } from '@/lib/referralLink'
import toast from 'react-hot-toast'
import { BotaoIdioma } from './Apresentacao'

// 09/12 (Thales/auditoria): a tela misturava inglês e português. Agora tudo vem daqui, em EN ou PT.
const TX = {
  en: {
    entrar: 'Sign in', criarConta: 'Create account', aCarregar: 'Loading…', google: 'Continue with Google', abrindoGoogle: 'Opening Google…',
    aoContinuar: ['By continuing you confirm you are 18 or older and accept the ', 'Terms', ' and the ', 'Privacy Policy', '.'],
    ouEmail: 'or with email', nome: 'Full name', seuNome: 'Your name', email: 'Email', senha: 'Password',
    codigo: 'Invite code (optional)', codigoOk: '✅ Valid code! You get 30 days of Pro free', codigoErro: '❌ Invalid invite code — fix it or clear the field',
    aceito: ['I am 18 or older and accept the ', 'Terms of Use', ' and the ', 'Privacy Policy', '.'],
    esqueci: 'Forgot password?', enviarLink: 'Send link', voltar: '← Back',
    rodape: ['Terms of Use', ' and ', 'Privacy Policy'],
    eGoogleSenha: 'This email already has a password account. Sign in with email and password below.',
    googleInativo: 'Google sign-in is not active yet. Use email and password for now.', googleErro: 'Could not sign in with Google. Try again.',
    codigoFalhou: 'Could not check the code. Try again.', resetEnviado: 'Password reset email sent. Check your inbox.', emailNaoEncontrado: 'No account with this email.',
    erroEnvio: 'Could not send. Try again.', bemVindo: 'Welcome back!', nomeObrigatorio: 'Full name is required',
    aceiteObrigatorio: 'Accept the Terms and Privacy Policy to continue.', aVerificar: 'Checking the code… one moment.',
    codigoInvalido: 'Invalid invite code. Fix it or clear the field.', contaCriada: 'Account created!', falhou: 'Sign-in failed',
    tagline: 'Safe navigation for delivery riders',
  },
  pt: {
    entrar: 'Entrar', criarConta: 'Criar conta', aCarregar: 'Carregando…', google: 'Continuar com Google', abrindoGoogle: 'Abrindo o Google…',
    aoContinuar: ['Ao continuar, você confirma ter 18 anos ou mais e aceita os ', 'Termos', ' e a ', 'Privacidade', '.'],
    ouEmail: 'ou com email', nome: 'Nome completo', seuNome: 'Seu nome', email: 'Email', senha: 'Senha',
    codigo: 'Código de convite (opcional)', codigoOk: '✅ Código válido! Você ganha 30 dias de Pro grátis', codigoErro: '❌ Código de convite inválido — corrija ou apague o campo',
    aceito: ['Tenho 18 anos ou mais e aceito os ', 'Termos de Uso', ' e a ', 'Política de Privacidade', '.'],
    esqueci: 'Esqueceu a senha?', enviarLink: 'Enviar link', voltar: '← Voltar',
    rodape: ['Termos de Uso', ' e ', 'Política de Privacidade'],
    eGoogleSenha: 'Este email já tem conta com senha. Entre com email e senha abaixo.',
    googleInativo: 'O login com Google ainda não está ativo. Use email e senha por agora.', googleErro: 'Não foi possível entrar com Google. Tente de novo.',
    codigoFalhou: 'Não foi possível validar o código. Tente de novo.', resetEnviado: 'Enviamos o email para criar uma senha nova. Veja a caixa de entrada.', emailNaoEncontrado: 'Não há conta com este email.',
    erroEnvio: 'Erro ao enviar. Tente de novo.', bemVindo: 'Bem-vindo de volta!', nomeObrigatorio: 'O nome é obrigatório',
    aceiteObrigatorio: 'Aceite os Termos e a Política de Privacidade para continuar.', aVerificar: 'Verificando o código… um momento.',
    codigoInvalido: 'Código de convite inválido. Corrija ou apague o campo.', contaCriada: 'Conta criada!', falhou: 'Não foi possível entrar',
    tagline: 'Navegação segura para entregadores',
  },
}

export default function AuthScreen({ modoInicial = 'login', onVoltar }: { modoInicial?: 'login' | 'signup'; onVoltar?: () => void } = {}) {
  const { signIn, signUp, signInWithGoogle } = useAuth()
  const { lang } = useLang()
  const X = TX[lang === 'pt' ? 'pt' : 'en']
  const [googleLoading, setGoogleLoading] = useState(false)

  // 08/12: entrar com a conta Google (email já confirmado — não precisa de link)
  async function entrarGoogle() {
    setGoogleLoading(true)
    try {
      await signInWithGoogle(mode === 'signup' && referralStatus === 'valid' ? referralCode : undefined)
    } catch (err: any) {
      const c = String(err?.code || '')
      if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') { /* desistiu */ }
      else if (c === 'auth/account-exists-with-different-credential') toast.error(X.eGoogleSenha)
      else if (c === 'auth/operation-not-allowed' || c === 'auth/unauthorized-domain') toast.error(X.googleInativo)
      else toast.error(X.googleErro)
    } finally {
      setGoogleLoading(false)
    }
  }
  const [mode, setMode] = useState<'login' | 'signup'>(modoInicial)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [referralCode, setReferralCode] = useState('')
  const [referralStatus, setReferralStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle')
  const referrerIdRef = useRef<string | null>(null)
  const [loading, setLoading] = useState(false)
  // aceitar termos e privacidade é obrigatório para criar conta (RGPD / Play Store)
  const [aceito, setAceito] = useState(false)
  const [showResetInput, setShowResetInput] = useState(false)
  const [resetEmail, setResetEmail] = useState('')
  const [resetLoading, setResetLoading] = useState(false)

  // Link de indicação (?ref=ZIVO-XXXX): abre já no cadastro com o código preenchido e validado
  useEffect(() => {
    const code = captureReferralFromUrl()
    if (!code) return
    setMode('signup')
    setReferralCode(code)
    checkReferralCode(code)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function checkReferralCode(code: string) {
    const trimmed = code.trim().toUpperCase()
    if (!trimmed || trimmed.length < 6) { setReferralStatus('idle'); return }
    setReferralStatus('checking')
    try {
      const uid = await validateReferralCode(trimmed)
      if (uid) {
        referrerIdRef.current = uid
        setReferralStatus('valid')
      } else {
        referrerIdRef.current = null
        setReferralStatus('invalid')
      }
    } catch {
      referrerIdRef.current = null
      setReferralStatus('invalid')
      toast.error(X.codigoFalhou)
    }
  }

  async function handleForgotPassword(emailArg: string) {
    const emailToUse = emailArg.trim()
    if (!emailToUse) return
    setResetLoading(true)
    try {
      await enviarSenhaNova(emailToUse)
      toast.success(X.resetEnviado)
      setShowResetInput(false)
      setResetEmail('')
    } catch (err: any) {
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-email') {
        toast.error(X.emailNaoEncontrado)
      } else {
        toast.error(X.erroEnvio)
      }
    } finally {
      setResetLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      if (mode === 'login') {
        await signIn(email, password)
        toast.success(X.bemVindo)
      } else {
        if (!name.trim()) { toast.error(X.nomeObrigatorio); setLoading(false); return }
        if (!aceito) { toast.error(X.aceiteObrigatorio); setLoading(false); return }

        // If a referral code was typed it MUST be valid — block otherwise
        const codeTyped = referralCode.trim()
        if (codeTyped) {
          if (referralStatus === 'checking') {
            toast.error(X.aVerificar)
            setLoading(false)
            return
          }
          if (referralStatus !== 'valid') {
            // Re-trigger check in case user typed without blurring
            const uid = await validateReferralCode(codeTyped.toUpperCase())
            if (!uid) {
              setReferralStatus('invalid')
              referrerIdRef.current = null
              toast.error(X.codigoInvalido)
              setLoading(false)
              return
            }
            referrerIdRef.current = uid
            setReferralStatus('valid')
          }
        }

        await signUp(
          email, password, name,
          referrerIdRef.current ?? undefined,
          codeTyped ? codeTyped.toUpperCase() : undefined
        )
        clearPendingReferral()
        toast.success(X.contaCriada)
      }
    } catch (err: any) {
      toast.error(err.message || X.falhou)
    } finally {
      setLoading(false)
    }
  }

  return (
    // o body tem overflow:hidden (por causa do mapa): este ecrã rola sozinho, senão em telemóveis
    // pequenos o botão "Criar conta" ficava escondido por baixo do ecrã
    <div className="fixed inset-0 bg-shield-bg overflow-y-auto" style={{ WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
    <div className="min-h-full flex flex-col items-center justify-center px-6 py-10" style={{ paddingBottom: 'calc(40px + env(safe-area-inset-bottom, 0px))' }}>
      {/* 09/12: voltar à apresentação + idioma */}
      <div className="w-full max-w-sm flex items-center justify-between mb-6">
        {onVoltar ? <button type="button" onClick={onVoltar} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.7)', fontSize: 14, cursor: 'pointer', padding: 4 }}>{X.voltar}</button> : <span />}
        <BotaoIdioma />
      </div>
      {/* Logo */}
      <div className="mb-10 text-center">
        <div className="inline-flex items-center justify-center w-16 h-16 mb-4">
          <img src="/icons/v2/zivo-app.svg" alt="ZIVO" width={64} height={64} style={{ borderRadius: 16, boxShadow: '0 6px 24px rgba(245,158,11,0.25)' }} />
        </div>
        <h1 className="text-3xl font-bold text-white tracking-tight">ZIVO</h1>
        <p className="text-shield-muted text-sm mt-1">{X.tagline}</p>
      </div>

      {/* Card */}
      <div className="w-full max-w-sm">
        {/* Tab switcher */}
        <div className="flex rounded-xl bg-shield-surface border border-shield-border p-1 mb-6">
          <button
            onClick={() => setMode('login')}
            className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${
              mode === 'login' ? 'bg-[#d97706] text-white' : 'text-shield-muted hover:text-white'
            }`}
          >
            {X.entrar}
          </button>
          <button
            onClick={() => setMode('signup')}
            className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${
              mode === 'signup' ? 'bg-[#d97706] text-white' : 'text-shield-muted hover:text-white'
            }`}
          >
            {X.criarConta}
          </button>
        </div>

        {/* 08/12: Continuar com Google — 1 toque, sem link de confirmação */}
        <button type="button" onClick={entrarGoogle} disabled={googleLoading}
          className="w-full flex items-center justify-center gap-3 rounded-xl font-semibold disabled:opacity-60"
          style={{ background: '#fff', color: '#1f1f1f', height: 50, fontSize: 15, border: '1px solid #dadce0' }}>
          <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/>
            <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/>
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/>
          </svg>
          {googleLoading ? X.abrindoGoogle : X.google}
        </button>
        <p className="text-center mt-2" style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', lineHeight: 1.4 }}>
          {X.aoContinuar[0]}<a href="/termos" target="_blank" style={{ color: '#f59e0b' }}>{X.aoContinuar[1]}</a>{X.aoContinuar[2]}<a href="/privacidade" target="_blank" style={{ color: '#f59e0b' }}>{X.aoContinuar[3]}</a>{X.aoContinuar[4]}
        </p>
        <div className="flex items-center gap-3 my-5" style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12 }}>
          <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.15)' }} />{X.ouEmail}<div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.15)' }} />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-semibold text-shield-text-dim mb-1.5 uppercase tracking-wide">
                {X.nome}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={X.seuNome}
                className="w-full bg-shield-surface border border-shield-border rounded-xl px-4 py-3 text-white placeholder-shield-muted focus:outline-none focus:border-[#d97706] transition-colors"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-shield-text-dim mb-1.5 uppercase tracking-wide">
              {X.email}
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="rider@example.com"
              required
              className="w-full bg-shield-surface border border-shield-border rounded-xl px-4 py-3 text-white placeholder-shield-muted focus:outline-none focus:border-[#d97706] transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-shield-text-dim mb-1.5 uppercase tracking-wide">
              {X.senha}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              minLength={6}
              className="w-full bg-shield-surface border border-shield-border rounded-xl px-4 py-3 text-white placeholder-shield-muted focus:outline-none focus:border-[#d97706] transition-colors"
            />
          </div>

          {/* Referral code — signup only */}
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-semibold text-shield-text-dim mb-1.5 uppercase tracking-wide">
                {X.codigo}
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={referralCode}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase().slice(0, 10)
                    setReferralCode(v)
                    if (referralStatus !== 'idle') setReferralStatus('idle')
                  }}
                  onBlur={() => checkReferralCode(referralCode)}
                  placeholder="REF-XXXXXX"
                  maxLength={10}
                  className="w-full bg-shield-surface border rounded-xl px-4 py-3 text-white placeholder-shield-muted focus:outline-none transition-colors font-mono text-sm pr-10"
                  style={{
                    borderColor: referralStatus === 'valid' ? '#10b981'
                      : referralStatus === 'invalid' ? '#ef4444'
                      : undefined,
                  }}
                />
                {referralStatus === 'checking' && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: '#d97706', borderTopColor: 'transparent' }} />
                )}
                {referralStatus === 'valid' && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-base">✅</span>
                )}
                {referralStatus === 'invalid' && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-base">❌</span>
                )}
              </div>
              {referralStatus === 'valid' && (
                <p className="text-xs mt-1.5 font-semibold" style={{ color: '#10b981' }}>
                  {X.codigoOk}
                </p>
              )}
              {referralStatus === 'invalid' && (
                <p className="text-xs mt-1.5 font-semibold" style={{ color: '#ef4444' }}>
                  {X.codigoErro}
                </p>
              )}
            </div>
          )}

          {mode === 'signup' && (
            <label className="flex items-start gap-3 text-left" style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', lineHeight: 1.4 }}>
              <input type="checkbox" checked={aceito} onChange={e => setAceito(e.target.checked)}
                style={{ width: 20, height: 20, marginTop: 1, accentColor: '#f59e0b', flexShrink: 0 }} />
              <span>
                {X.aceito[0]}<a href="/termos" target="_blank" style={{ color: '#f59e0b' }}>{X.aceito[1]}</a>{X.aceito[2]}<a href="/privacidade" target="_blank" style={{ color: '#f59e0b' }}>{X.aceito[3]}</a>{X.aceito[4]}
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={
              loading ||
              (mode === 'signup' && !aceito) ||
              (mode === 'signup' && referralCode.trim().length > 0 &&
                (referralStatus === 'invalid' || referralStatus === 'checking'))
            }
            className="w-full text-white font-bold py-3.5 rounded-xl disabled:opacity-60 disabled:cursor-not-allowed mt-2"
            style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)' }}
          >
            {loading ? X.aCarregar : mode === 'login' ? X.entrar : X.criarConta}
          </button>

          {/* Forgot password — login mode only */}
          {mode === 'login' && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => email.trim() ? handleForgotPassword(email) : setShowResetInput(v => !v)}
                className="w-full text-center text-xs"
                style={{ color: '#f59e0b', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                {X.esqueci}
              </button>

              {showResetInput && (
                <div className="mt-3 flex gap-2">
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={e => setResetEmail(e.target.value)}
                    placeholder="rider@example.com"
                    className="flex-1 min-w-0 bg-shield-surface border border-shield-border rounded-xl px-4 py-3 text-white placeholder-shield-muted focus:outline-none focus:border-[#d97706] transition-colors text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => handleForgotPassword(resetEmail)}
                    disabled={resetLoading || !resetEmail.trim()}
                    className="flex-shrink-0 py-3 px-4 rounded-xl text-sm font-semibold disabled:opacity-50"
                    style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.3)' }}
                  >
                    {resetLoading ? '…' : X.enviarLink}
                  </button>
                </div>
              )}
            </div>
          )}
        </form>

        {/* exigido pela Play Store: link para a política de privacidade e termos */}
        <p className="text-center mt-5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)' }}>
          <a href="/termos" style={{ color: '#f59e0b' }}>{X.rodape[0]}</a>{X.rodape[1]}<a href="/privacidade" style={{ color: '#f59e0b' }}>{X.rodape[2]}</a>
        </p>

      </div>
    </div>
    </div>
  )
}
