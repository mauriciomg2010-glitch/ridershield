// src/components/Services/MechanicAlertOverlay.tsx
'use client'
import { useState, useEffect, useRef } from 'react'
import {
  collection, query, where, onSnapshot, updateDoc, doc, serverTimestamp,
} from 'firebase/firestore'
import { ref, onValue, set } from 'firebase/database'
import { db, rtdb } from '@/lib/firebase'
import { useStore } from '@/lib/store'
import toast from 'react-hot-toast'
import { notificarLocal } from '@/lib/pushCliente'
import { servicoOnline } from '@/lib/servicos'
import { faltaNotaDoMecanico } from '@/lib/avaliacoes'
import { useLang } from '@/contexts/LangContext'
import { tx } from '@/lib/idioma'
import { diag } from '@/lib/diagnostics'

// requestType gravado no banco → ícone + chave do texto (src/lib/textos/servicos.ts)
const REQUEST_TYPE_LABELS: Record<string, [string, string]> = {
  mechanic_local:    ['🔧', 'servicos.tipoAvaria'],
  mechanic_workshop: ['🏭', 'servicos.tipoOficina'],
  rescue:            ['🚐', 'servicos.tipoResgate'],
  accident:          ['🚨', 'servicos.acidente'],
}
/** rótulo do tipo de pedido no idioma atual (null se o tipo não for conhecido) */
function rotuloTipo(tipo: string, t: (k: string) => string = tx): string | null {
  const r = REQUEST_TYPE_LABELS[tipo]
  return r ? r[0] + ' ' + t(r[1]) : null
}

interface AlertData {
  requestId: string
  riderName: string
  type: string
  description: string
  lat: number | null
  lng: number | null
  timestamp: number
}

interface Props {
  onNavigate: (tab: string) => void
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLon = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export default function MechanicAlertOverlay({ onNavigate }: Props) {
  const user = useStore((s) => s.user)
  const currentLocation = useStore((s) => s.currentLocation)
  const { t } = useLang()
  const [myServiceId, setMyServiceId] = useState<string | null>(null)
  const isAvailableRef = useRef(false)
  const [alert, setAlert] = useState<AlertData | null>(null)
  const [accepting, setAccepting] = useState(false)
  // 08/12: pedidos que este mecânico aceitou — GPS ao vivo para o rider + avaliação obrigatória do rider
  const [aCaminho, setACaminho] = useState<string[]>([])
  const [avaliar, setAvaliar] = useState<{ id: string; riderName: string } | null>(null)
  const avaliarRef = useRef(false)
  const [estrelas, setEstrelas] = useState(0)
  const [aGravarNota, setAGravarNota] = useState(false)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const bipIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const bipFeitoRef = useRef<string | null>(null)

  function playBip() {
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)()
      }
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.frequency.value = 880
      osc.type = 'sine'
      gain.gain.setValueAtTime(0.6, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15)
      osc.start(ctx.currentTime)
      osc.stop(ctx.currentTime + 0.15)
    } catch {}
  }

  function startBip() {
    diag('som', { fase: 'origem-bip-mecanico' })
    playBip()
    bipIntervalRef.current = setInterval(playBip, 800)
  }

  function stopBip() {
    if (bipIntervalRef.current) { clearInterval(bipIntervalRef.current); bipIntervalRef.current = null }
    if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null }
  }

  // Subscribe to user's approved service to get ID + availability
  useEffect(() => {
    if (!user?.id) return
    const q = query(
      collection(db, 'services'),
      where('ownerId', '==', user.id),
      where('status', '==', 'approved')
    )
    const unsub = onSnapshot(q, (snap) => {
      if (snap.empty) {
        setMyServiceId(null)
        isAvailableRef.current = false
        return
      }
      const svc = snap.docs[0]
      setMyServiceId(svc.id)
      isAvailableRef.current = servicoOnline({ available: svc.data().available === true, availableSince: svc.data().availableSince?.toMillis?.() ?? null })
    }, () => {})
    return () => unsub()
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    const q = query(collection(db, 'helpRequests'), where('respondedBy', '==', user.id))
    const unsub = onSnapshot(q, (snap) => {
      const docs = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }))
      setACaminho(docs.filter(d => d.status === 'accepted').map(d => d.id))
      const p = docs.find(d => faltaNotaDoMecanico(d))
      avaliarRef.current = !!p
      setAvaliar(p ? { id: p.id, riderName: p.riderName ?? '' } : null)
    }, () => {})
    return () => unsub()
  }, [user?.id])

  // enquanto vai a caminho: publica o GPS a cada 5 s (o rider vê no mapa)
  useEffect(() => {
    if (!aCaminho.length || !user?.id) return
    const publicar = () => {
      const p = useStore.getState().currentLocation
      if (!p) return
      aCaminho.forEach(id => set(ref(rtdb, `helpTracking/${id}`), { lat: p.lat, lng: p.lng, ts: Date.now(), uid: user.id }).catch(() => {}))
    }
    publicar()
    const t = setInterval(publicar, 5000)
    return () => clearInterval(t)
  }, [aCaminho.join(','), user?.id])

  async function gravarNotaRider() {
    if (!avaliar || !estrelas) return
    setAGravarNota(true)
    try {
      await updateDoc(doc(db, 'helpRequests', avaliar.id), { notaDoMecanico: { estrelas, em: serverTimestamp() } })
      set(ref(rtdb, `helpTracking/${avaliar.id}`), null).catch(() => {})
      toast.success(t('servicos.obrigadoMec'))
      setEstrelas(0)
    } catch { toast.error(t('servicos.erroGravar')) }
    setAGravarNota(false)
  }

  // Subscribe to RTDB alert node for this service
  useEffect(() => {
    if (!myServiceId) return
    const alertRef = ref(rtdb, `serviceAlerts/${myServiceId}/request`)
    const unsub = onValue(alertRef, (snap) => {
      const data = snap.val()
      if (!data?.active) { setAlert(null); return }
      // 2 min: dá tempo de o mecânico desbloquear o celular depois do push
      if (data.timestamp < Date.now() - 120000) { setAlert(null); return }
      if (data.riderId === user?.id) { setAlert(null); return }
      // falta avaliar o último rider → não recebe chamado novo
      if (avaliarRef.current) { setAlert(null); toast(tx('servicos.avalieUltimo')); return }
      setAlert({
        requestId: data.requestId ?? '',
        riderName: data.riderName ?? 'Rider',
        type: data.requestType ?? '',
        description: data.description ?? '',
        lat: data.lat ?? null,
        lng: data.lng ?? null,
        timestamp: data.timestamp,
      })
      // 12/12 (Maurício: "bip ao abrir o app, como se estivesse guardado"): um pedido antigo que ainda está
      // no Realtime DB aparece no cartão, mas só toca/vibra se for recente (30 s) e uma vez por pedido.
      const idade = Date.now() - data.timestamp
      const chave = String(data.requestId || data.timestamp)
      const jaTocou = bipFeitoRef.current === chave
      diag('som', { fase: 'mecanico-pedido', idadeS: Math.round(idade / 1000), disponivel: isAvailableRef.current, jaTocou })
      if (isAvailableRef.current && idade < 30_000 && !jaTocou) {
        bipFeitoRef.current = chave
        startBip()
        navigator.vibrate?.([500, 200, 500, 200, 500])
        // app aberto mas em segundo plano / tela apagada → notificação do sistema também
        if (document.hidden) notificarLocal(tx('servicos.riderPrecisa'), (data.riderName ?? 'Rider') + ' · ' + (rotuloTipo(data.requestType) ?? tx('servicos.ajuda')))
      }
    })
    return () => unsub()
  }, [myServiceId, user?.id])

  useEffect(() => { return () => stopBip() }, [])

  async function handleAccept() {
    if (!alert || !user?.id || !myServiceId) return
    setAccepting(true)
    stopBip()
    try {
      await set(ref(rtdb, `serviceAlerts/${myServiceId}/request`), { active: false })
      if (alert.requestId) {
        await updateDoc(doc(db, 'helpRequests', alert.requestId), {
          status: 'accepted',
          respondedBy: user.id,
          respondedAt: serverTimestamp(),
        })
      }
      setAlert(null)
      toast.success(t('servicos.pedidoAceito'))
      onNavigate('my-services')
    } catch {
      toast.error(t('servicos.erroAceitar'))
    } finally {
      setAccepting(false)
    }
  }

  function handleIgnore() {
    stopBip()
    if (myServiceId) {
      set(ref(rtdb, `serviceAlerts/${myServiceId}/request`), { active: false }).catch(() => {})
    }
    setAlert(null)
  }

  if (avaliar && !alert) return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 8990, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'flex-end' }}>
      <div style={{ width: '100%', background: 'var(--surface)', borderRadius: '24px 24px 0 0', padding: '22px 20px calc(22px + env(safe-area-inset-bottom, 0px))' }}>
        <p style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', textAlign: 'center' }}>{t('servicos.avalieNome', { nome: avaliar.riderName || t('servicos.oRider') })}</p>
        <p style={{ fontSize: 13, color: 'var(--muted)', textAlign: 'center', marginTop: 4 }}>{t('servicos.servicoConcluidoNota')}</p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 16 }}>
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} onClick={() => setEstrelas(n)} aria-label={t('servicos.nEstrelas', { n })} style={{ fontSize: 38, lineHeight: 1, background: 'none', border: 'none', filter: n <= estrelas ? 'none' : 'grayscale(1) opacity(0.35)' }}>⭐</button>
          ))}
        </div>
        <button onClick={gravarNotaRider} disabled={!estrelas || aGravarNota}
          style={{ width: '100%', marginTop: 18, padding: 14, borderRadius: 14, border: 'none', fontWeight: 800, fontSize: 15, background: estrelas ? '#f59e0b' : 'rgba(255,255,255,0.1)', color: estrelas ? '#0a0e1a' : 'var(--muted)' }}>
          {aGravarNota ? t('servicos.salvando') : t('servicos.enviarNota')}
        </button>
      </div>
    </div>
  )
  if (!alert) return null

  const distKm = alert.lat && alert.lng && currentLocation
    ? haversineKm(currentLocation.lat, currentLocation.lng, alert.lat, alert.lng).toFixed(1)
    : null

  return (
    <>
      {/* i18n-ok: CSS, não é texto */}
      <style>{`
        @keyframes mechRedPulse {
          0%, 100% { background: #7f1d1d; }
          50% { background: #dc2626; }
        }
      `}</style>
      <div style={{
        position: 'fixed', inset: 0, zIndex: 9000,
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        padding: '24px 20px',
        animation: 'mechRedPulse 0.8s ease-in-out infinite',
      }}>
        <p style={{ fontSize: 56, textAlign: 'center', marginBottom: 12 }}>🆘</p>
        <p style={{ fontSize: 28, fontWeight: 900, color: 'white', textAlign: 'center', marginBottom: 12, letterSpacing: 1 }}>
          {t('servicos.pedidoDeAjuda')}
        </p>
        <p style={{ fontSize: 18, fontWeight: 700, color: 'white', textAlign: 'center', marginBottom: 6 }}>
          🏍️ {alert.riderName}
        </p>
        <p style={{ fontSize: 18, fontWeight: 600, color: 'rgba(255,255,255,0.85)', textAlign: 'center', marginBottom: 6 }}>
          {rotuloTipo(alert.type, t) ?? alert.type}
        </p>
        {alert.description ? (
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginBottom: 8 }}>
            {alert.description}
          </p>
        ) : null}
        {distKm ? (
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginBottom: 28 }}>
            {t('servicos.kmDistancia', { km: distKm })}
          </p>
        ) : alert.lat && alert.lng ? (
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginBottom: 28 }}>
            📍 {alert.lat.toFixed(4)}, {alert.lng.toFixed(4)}
          </p>
        ) : (
          <div style={{ marginBottom: 28 }} />
        )}
        <div style={{ display: 'flex', gap: 12, width: '100%', maxWidth: 360 }}>
          <button
            onClick={handleIgnore}
            style={{
              flex: 1, padding: '18px', borderRadius: 14,
              background: 'rgba(0,0,0,0.35)',
              border: '1px solid rgba(255,255,255,0.25)',
              color: 'white', fontSize: 16, fontWeight: 700, cursor: 'pointer',
            }}
          >
            {t('servicos.ignorar')}
          </button>
          <button
            onClick={handleAccept}
            disabled={accepting}
            style={{
              flex: 1, padding: '18px', borderRadius: 14,
              background: accepting ? 'rgba(34,197,94,0.3)' : 'rgba(34,197,94,0.5)',
              border: '2px solid rgba(34,197,94,0.8)',
              color: 'white', fontSize: 16, fontWeight: 700,
              cursor: accepting ? 'not-allowed' : 'pointer',
              opacity: accepting ? 0.7 : 1,
            }}
          >
            {accepting ? t('servicos.aceitando') : t('servicos.aceitar')}
          </button>
        </div>
      </div>
    </>
  )
}
