// src/components/Layout/BetaBanner.tsx
'use client'
import { useState, useEffect } from 'react'
import { useLang } from '@/contexts/LangContext'

const SHOW_BETA_BANNER = false
const STORAGE_KEY = 'betaBannerDismissed'

interface Props {
  onFeedback: () => void
}

export default function BetaBanner({ onFeedback }: Props) {
  if (!SHOW_BETA_BANNER) return null
  const [visible, setVisible] = useState(false)
  const { t } = useLang()

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) setVisible(true)
  }, [])

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, '1')
    setVisible(false)
  }

  if (!visible) return null

  return (
    <div
      className="flex items-center justify-between gap-2 px-4 py-2 flex-shrink-0 text-white text-xs font-semibold"
      style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)' }}
    >
      <span>{t('geral.betaHelp')}</span>
      <div className="flex items-center gap-3 flex-shrink-0">
        <button
          onClick={onFeedback}
          className="underline underline-offset-2 opacity-90 hover:opacity-100 transition-opacity whitespace-nowrap"
        >
          {t('geral.betaFeedback')}
        </button>
        <button
          onClick={dismiss}
          className="opacity-75 hover:opacity-100 transition-opacity text-sm leading-none"
          aria-label={t('geral.betaDismiss')}
        >
          ✕
        </button>
      </div>
    </div>
  )
}
