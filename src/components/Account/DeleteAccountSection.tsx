// src/components/Account/DeleteAccountSection.tsx
'use client'
import { useState } from 'react'
import toast from 'react-hot-toast'
import { deleteOwnAccount, DeleteStep, modoConfirmacao } from '@/lib/deleteAccount'
import { useLang } from '@/contexts/LangContext'

// só as chaves: o texto é traduzido na hora de mostrar
const STEP_KEY: Record<DeleteStep, string> = {
  auth: 'conta.stepAuth',
  groups: 'conta.stepGroups',
  reports: 'conta.stepReports',
  profile: 'conta.stepProfile',
  account: 'conta.stepAccount',
}

export default function DeleteAccountSection() {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [step, setStep] = useState<DeleteStep | null>(null)
  const [error, setError] = useState('')

  const busy = step !== null
  // 09/12: quem entrou com o Google confirma com o Google (não tem senha do ZIVO)
  const comGoogle = open && modoConfirmacao() === 'google'
  const canDelete = (comGoogle || password.length > 0) && [t('conta.delWord'), 'DELETE', 'EXCLUIR'].includes(confirmText.trim().toUpperCase()) && !busy

  async function handleDelete() {
    if (!canDelete) return
    setError('')
    try {
      await deleteOwnAccount(password, setStep)
      toast.success(t('conta.delDone'))
      // onAuthStateChanged leva para a tela de login automaticamente
    } catch (e: any) {
      setError(e?.message ?? t('conta.delError'))
      setStep(null)
    }
  }

  if (!open) {
    return (
      <div className="px-4 py-6">
        <button onClick={() => setOpen(true)}
          className="w-full py-2.5 rounded-lg text-xs font-semibold"
          style={{ background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border)' }}>
          {t('conta.delOpen')}
        </button>
      </div>
    )
  }

  return (
    <div className="px-4 py-6">
      <div className="rounded-xl p-4" style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.3)' }}>
        <p className="text-sm font-bold mb-2" style={{ color: '#f87171' }}>{t('conta.delTitle')}</p>
        <ul className="text-xs mb-3" style={{ color: 'var(--muted)', lineHeight: 1.5, paddingLeft: 16, listStyle: 'disc' }}>
          <li>{t('conta.delB1')}</li>
          <li>{t('conta.delB2')}</li>
          <li>{t('conta.delB3')}</li>
          <li>{t('conta.delB4')}</li>
        </ul>

        {comGoogle ? (
          <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>{t('conta.delGoogle')}</p>
        ) : (<>
        <label className="text-xs font-semibold" style={{ color: 'var(--text)' }}>{t('conta.delPassword')}</label>
        <input type="password" value={password} onChange={e => setPassword(e.target.value)}
          autoComplete="current-password" disabled={busy}
          className="w-full rounded-lg px-3 py-2 mt-1 mb-3 text-sm"
          style={{ background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }} />
        </>)}

        <label className="text-xs font-semibold" style={{ color: 'var(--text)' }}>{t('conta.delTypeWord', { palavra: t('conta.delWord') })}</label>
        <input value={confirmText} onChange={e => setConfirmText(e.target.value)} disabled={busy}
          autoCapitalize="characters"
          className="w-full rounded-lg px-3 py-2 mt-1 mb-3 text-sm"
          style={{ background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }} />

        {error && <p className="text-xs mb-3" style={{ color: '#f87171' }}>{error}</p>}

        <div className="flex gap-2">
          <button onClick={() => { setOpen(false); setPassword(''); setConfirmText(''); setError('') }} disabled={busy}
            className="flex-1 py-2.5 rounded-lg text-sm"
            style={{ background: 'var(--bg)', color: 'var(--muted)', border: '1px solid var(--border)' }}>
            {t('cancel')}
          </button>
          <button onClick={handleDelete} disabled={!canDelete}
            className="flex-[2] py-2.5 rounded-lg text-sm font-bold"
            style={{ background: '#dc2626', color: 'white', opacity: canDelete ? 1 : 0.45 }}>
            {busy ? t(STEP_KEY[step!]) : t('conta.delButton')}
          </button>
        </div>
      </div>
    </div>
  )
}
