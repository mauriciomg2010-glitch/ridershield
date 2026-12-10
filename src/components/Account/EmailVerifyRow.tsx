'use client'
// Estado da verificação do e-mail na Conta, com "Reenviar". Não bloqueia o uso do app.
import { useState } from 'react'
import { enviarConfirmacaoEmail } from '@/lib/emailsConta'
import { auth } from '@/lib/firebase'
import { useLang } from '@/contexts/LangContext'

export default function EmailVerifyRow() {
  const { t } = useLang()
  const u = auth.currentUser
  const [verificado, setVerificado] = useState(!!u?.emailVerified)
  const [msg, setMsg] = useState<string | null>(null)
  if (!u || !u.email) return null
  if (verificado) return <p className="text-xs" style={{ color: '#16a34a' }}>{t('conta.emailConfirmed')}</p>
  return (
    <div className="rounded-xl p-3 text-xs" style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)', color: 'var(--text)' }}>
      <div className="font-semibold">{t('conta.emailConfirmTitle')}</div>
      <div style={{ color: 'var(--muted)', marginTop: 2 }}>{t('conta.emailSentTo', { email: u.email })}</div>
      <div className="flex gap-2 mt-2">
        <button className="px-3 py-1.5 rounded-lg font-semibold" style={{ background: '#f59e0b', color: '#111' }}
          onClick={async () => {
            try { await enviarConfirmacaoEmail(u); setMsg(t('conta.emailResent')) }
            catch (e: any) { setMsg(String(e?.code || '').includes('too-many') ? t('conta.emailWait') : t('conta.emailSendFail')) }
          }}>{t('conta.emailResend')}</button>
        <button className="px-3 py-1.5 rounded-lg" style={{ border: '1px solid var(--border)', color: 'var(--muted)' }}
          onClick={async () => { try { await u.reload(); setVerificado(!!auth.currentUser?.emailVerified); if (!auth.currentUser?.emailVerified) setMsg(t('conta.emailNotYet')) } catch {} }}>
          {t('conta.emailDone')}
        </button>
      </div>
      {msg && <div style={{ marginTop: 6, color: 'var(--muted)' }}>{msg}</div>}
    </div>
  )
}
