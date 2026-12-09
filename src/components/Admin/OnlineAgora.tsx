'use client'
// 09/12 (Maurício): quem está com o ZIVO aberto agora (users/{doc}.presenca, ver src/lib/presenca.ts)
import { useEffect, useState } from 'react'
import { collection, onSnapshot, query, where, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { estaOnline, NOME_PLATAFORMA } from '@/lib/presenca'

export interface PresencaUser {
  docId: string
  nome: string
  email: string
  ativo: boolean
  em: Date | null
  plataforma: string
  navegando: boolean
  isPremium: boolean
}

const JANELA_MS = 24 * 3600_000

/** Escuta quem abriu o app nas últimas 24 h. `agora` atualiza a cada 15 s para a lista mudar sozinha. */
export function useOnlineAgora(ativo: boolean) {
  const [lista, setLista] = useState<PresencaUser[]>([])
  const [agora, setAgora] = useState(Date.now())
  const [erro, setErro] = useState(false)

  useEffect(() => {
    if (!ativo) return
    const t = setInterval(() => setAgora(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [ativo])

  // a janela de 24 h renova de hora a hora (a query fica com o corte fixo enquanto está aberta)
  const hora = Math.floor(agora / 3600_000)
  useEffect(() => {
    if (!ativo) return
    const corte = Timestamp.fromMillis(Date.now() - JANELA_MS)
    return onSnapshot(
      query(collection(db, 'users'), where('presenca.em', '>=', corte)),
      (snap) => {
        setErro(false)
        setLista(snap.docs.map((d) => {
          const x = d.data() as any
          const p = x.presenca ?? {}
          return {
            docId: d.id,
            nome: x.name || x.displayName || 'Sem nome',
            email: x.email || '',
            ativo: !!p.ativo,
            em: p.em?.toDate?.() ?? null,
            plataforma: p.plataforma || 'web',
            navegando: !!p.navegando,
            isPremium: !!x.isPremium,
          }
        }))
      },
      () => setErro(true),
    )
  }, [ativo, hora])

  const online = lista.filter((u) => estaOnline(u, agora)).sort((a, b) => a.nome.localeCompare(b.nome))
  const recentes = lista.filter((u) => !estaOnline(u, agora)).sort((a, b) => (b.em?.getTime() ?? 0) - (a.em?.getTime() ?? 0))
  return { online, recentes, agora, erro }
}

function ha(ms: number) {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return 'agora'
  if (m < 60) return `há ${m} min`
  const h = Math.floor(m / 60)
  return `há ${h} h${m % 60 ? ` ${m % 60} min` : ''}`
}

const card: React.CSSProperties = { background: '#111827', border: '1px solid rgba(245,158,11,0.15)', borderRadius: 16, padding: 16, marginBottom: 14 }

export default function OnlineAgora({ dados }: { dados: ReturnType<typeof useOnlineAgora> }) {
  const { online, recentes, agora, erro } = dados
  const navegando = online.filter((u) => u.navegando).length
  const porPlat = online.reduce<Record<string, number>>((acc, u) => { acc[u.plataforma] = (acc[u.plataforma] ?? 0) + 1; return acc }, {})
  const linha = (u: PresencaUser, on: boolean) => (
    <div key={u.docId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
      <span style={{ width: 10, height: 10, borderRadius: 5, flexShrink: 0, background: on ? '#10b981' : '#4b5563', boxShadow: on ? '0 0 6px #10b981' : 'none' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#e5e7eb', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {u.nome}{u.isPremium && <span style={{ marginLeft: 6, fontSize: 10, background: '#f59e0b', color: '#0a0e1a', padding: '1px 6px', borderRadius: 10 }}>PRO</span>}
        </div>
        <div style={{ fontSize: 12, color: '#9ca3af' }}>
          {NOME_PLATAFORMA[u.plataforma] ?? u.plataforma}{on && u.navegando ? ' · 🧭 navegando' : ''}
        </div>
      </div>
      <span style={{ fontSize: 12, color: on ? '#10b981' : '#6b7280', whiteSpace: 'nowrap' }}>
        {on ? 'online' : u.em ? ha(agora - u.em.getTime()) : '—'}
      </span>
    </div>
  )
  return (
    <>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <span style={{ fontSize: 40, fontWeight: 800, color: '#10b981' }}>{online.length}</span>
          <span style={{ fontSize: 15, color: '#e5e7eb', fontWeight: 600 }}>{online.length === 1 ? 'rider com o app aberto agora' : 'riders com o app aberto agora'}</span>
        </div>
        <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 4 }}>
          {navegando} navegando{Object.entries(porPlat).map(([k, n]) => ` · ${NOME_PLATAFORMA[k] ?? k}: ${n}`).join('')}
        </div>
        <div style={{ fontSize: 11, color: '#6b7280', marginTop: 8 }}>
          Atualiza sozinho. Conta como online quem está com o ZIVO aberto na tela (sinal a cada minuto). Só aparece quem abriu a versão nova do app.
        </div>
        {erro && <div style={{ fontSize: 12, color: '#f87171', marginTop: 8 }}>Não consegui ler a lista (sem permissão ou sem rede).</div>}
        {online.map((u) => linha(u, true))}
      </div>
      <div style={card}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#e5e7eb', marginBottom: 4 }}>Abriram nas últimas 24 h ({recentes.length})</div>
        {recentes.length === 0 && <div style={{ fontSize: 12, color: '#6b7280', padding: '8px 0' }}>Ninguém ainda.</div>}
        {recentes.map((u) => linha(u, false))}
      </div>
    </>
  )
}
