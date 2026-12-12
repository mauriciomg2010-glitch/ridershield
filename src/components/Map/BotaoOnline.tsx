'use client'
// 12/12 (Maurício): o "🟢 Online" do painel admin também no mapa, ao lado do botão de tema.
// Só aparece para o admin (UID fixo ou isSuperAdmin no perfil). Reusa a mesma lista do painel.
import { useState } from 'react'
import { useStore } from '@/lib/store'
import { ADMIN_UID } from '@/lib/admin'
import OnlineAgora, { useOnlineAgora } from '@/components/Admin/OnlineAgora'

export default function BotaoOnline() {
  const user = useStore((s) => s.user)
  const ehSuper = user?.id === ADMIN_UID || !!user?.isSuperAdmin
  const dados = useOnlineAgora(ehSuper)
  const [aberto, setAberto] = useState(false)
  if (!ehSuper) return null
  return (
    <>
      <button
        onClick={() => setAberto(true)}
        className="px-3 py-2 text-xs font-semibold rounded-xl shadow-lg transition-colors"
        style={{ background: 'white', color: '#3c4043', border: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.25)' }}
        // i18n-ok
        title="Online">
        {/* i18n-ok */}
        <span style={{ color: '#10b981' }}>●</span> {dados.online.length}
      </button>
      {aberto && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 8500, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'flex-end' }}
          onClick={() => setAberto(false)}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxHeight: '80vh', overflowY: 'auto', background: '#0a0e1a', borderRadius: '20px 20px 0 0', padding: '16px 16px calc(24px + env(safe-area-inset-bottom))' }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
              {/* i18n-ok */}
              <span style={{ flex: 1, fontSize: 16, fontWeight: 800, color: '#e5e7eb' }}>🟢 Online</span>
              <button onClick={() => setAberto(false)} style={{ background: 'none', border: 'none', color: '#9ca3af', fontSize: 22, cursor: 'pointer' }}>✕</button>
            </div>
            <OnlineAgora dados={dados} />
          </div>
        </div>
      )}
    </>
  )
}
