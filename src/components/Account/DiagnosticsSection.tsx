// src/components/Account/DiagnosticsSection.tsx
'use client'
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { useLang } from '@/contexts/LangContext'
import { diagOn, setDiag, diagCount, onDiagChange, clearDiag, exportDiag } from '@/lib/diagnostics'

export default function DiagnosticsSection() {
  const { t } = useLang()
  const [on, setOn] = useState(false)
  const [count, setCount] = useState(0)
  useEffect(() => {
    const upd = () => { setOn(diagOn()); setCount(diagCount()) }
    upd()
    const off = onDiagChange(upd)
    const iv = setInterval(upd, 2000)
    return () => { off(); clearInterval(iv) }
  }, [])

  return (
    <div className="px-4 pt-2">
      <div className="rounded-xl p-4" style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>{t('conta.diagTitle')}</p>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              {on ? t('conta.diagRecording', { n: count }) : t('conta.diagDesc')}
            </p>
          </div>
          <button onClick={() => { setDiag(!on); toast(on ? t('conta.diagOffToast') : t('conta.diagOnToast')) }}
            className="rounded-full text-xs font-bold px-3 py-1.5"
            style={{ background: on ? '#dc2626' : '#f59e0b', color: on ? 'white' : '#0a0e1a' }}>
            {on ? t('conta.diagStop') : t('conta.diagStart')}
          </button>
        </div>
        {count > 1 && (
          <div className="flex gap-2 mt-3">
            <button onClick={() => exportDiag().catch(() => toast.error(t('conta.diagExportFail')))}
              className="flex-[2] py-2 rounded-lg text-xs font-bold"
              style={{ background: '#f59e0b', color: '#0a0e1a' }}>
              {t('conta.diagExport')}
            </button>
            <button onClick={() => { if (confirm(t('conta.diagClearConfirm'))) clearDiag() }}
              className="flex-1 py-2 rounded-lg text-xs"
              style={{ background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border)' }}>
              {t('conta.diagClear')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
