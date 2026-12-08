'use client'
// Tag NFC / QR do restaurante parceiro: o rider encosta o celular no adesivo (ou lê o QR),
// o celular abre este link e o desconto fica confirmado (gravado no servidor, só o admin vê).
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useStore } from '@/lib/store'
import { confirmarTag } from '@/lib/resgatesCliente'

type Estado = 'gps' | 'enviando' | 'ok' | 'ja' | 'longe' | 'sem-gps' | 'login' | 'erro' | 'horario'

function posicaoFresca(): Promise<{ lat: number; lng: number } | null> {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null)
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => res(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    )
  })
}

export default function TagPage({ params }: { params: { token: string } }) {
  const { firebaseUser, loading } = useAuth()
  const ultima = useStore(s => s.currentLocation)
  const [estado, setEstado] = useState<Estado>('gps')
  const [info, setInfo] = useState<{ nome?: string; emoji?: string; oferta?: string; codigo?: string; dist?: number | null }>({})
  const [agora, setAgora] = useState(new Date())
  const feito = useRef(false)

  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t) }, [])

  async function tentar() {
    setEstado('gps')
    const aqui = (await posicaoFresca()) ?? (ultima ? { lat: ultima.lat, lng: ultima.lng } : null)
    if (!aqui) { setEstado('sem-gps'); return }
    setEstado('enviando')
    const r = await confirmarTag(params.token, aqui).catch(() => null)
    const d = r?.dados ?? {}
    setInfo({ nome: d.partnerName, emoji: d.emoji, oferta: d.oferta, codigo: d.codigo, dist: d.distM })
    if (r?.ok && d.status === 'confirmado') { setEstado('ok'); try { navigator.vibrate?.([60, 40, 60]) } catch {} }
    else if (r?.ok && d.status === 'ja-confirmado') setEstado('ja')
    else if (d.erro === 'longe') setEstado('longe')
    else if (d.erro === 'fora-horario') setEstado('horario')
    else if (d.erro === 'sem-gps') setEstado('sem-gps')
    else if (r?.status === 401) setEstado('login')
    else setEstado('erro')
  }

  useEffect(() => {
    if (loading || feito.current) return
    feito.current = true
    if (!firebaseUser) { setEstado('login'); return }
    tentar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, firebaseUser])

  const verde = estado === 'ok' || estado === 'ja'
  const titulo = {
    gps: 'Confirmando sua localização…', enviando: 'Confirmando…',
    ok: '✅ Desconto confirmado', ja: '✅ Já confirmado',
    longe: 'Você precisa estar no restaurante', 'sem-gps': 'Ligue a localização',
    login: 'Entre no ZIVO', erro: 'Não deu para confirmar', horario: 'Fora do horário do desconto',
  }[estado]
  const texto = {
    gps: '', enviando: '',
    ok: 'Mostre esta tela no balcão.',
    ja: 'Você já confirmou este desconto há pouco. Mostre esta tela no balcão.',
    longe: info.dist != null ? `Você está a ${info.dist >= 1000 ? (info.dist / 1000).toFixed(1) + ' km' : info.dist + ' m'} do restaurante. Encoste na tag quando estiver lá.` : 'Encoste na tag quando estiver lá.',
    'sem-gps': 'O ZIVO precisa da sua localização para confirmar que você está no restaurante.',
    login: 'Abra o ZIVO, entre na sua conta e encoste na tag de novo.',
    erro: 'Esta tag não é válida ou sem internet. Tente de novo ou peça ao funcionário o PIN.',
    horario: 'Hoje o código deste restaurante não está liberado. Veja os dias no ZIVO → Parceiros.',
  }[estado]

  return (
    <div className="fixed inset-0 overflow-y-auto" style={{ background: '#0a0e1a', WebkitOverflowScrolling: 'touch' }}>
      <div className="min-h-full flex flex-col items-center justify-center px-6 py-10 text-center">
        <div className="w-full max-w-sm rounded-3xl p-6"
          style={{ background: verde ? 'linear-gradient(135deg,#059669,#10b981)' : '#111827', border: verde ? 'none' : '1px solid rgba(255,255,255,0.1)', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
          <div className="flex items-center justify-center gap-2">
            <img src="/icons/v2/zivo-app.svg" alt="" width={28} height={28} style={{ borderRadius: 8 }} />
            <span className="text-white font-black tracking-wide">ZIVO RIDER</span>
          </div>
          {info.nome && <div className="mt-4 text-white/85 text-sm">{info.emoji} {info.nome}</div>}
          {(estado === 'gps' || estado === 'enviando') && <div className="mx-auto mt-6 w-12 h-12 rounded-full border-4 border-white/20 border-t-white animate-spin" />}
          <div className="mt-4 text-white text-2xl font-black">{titulo}</div>
          {verde && info.oferta && <div className="mt-1 text-white text-3xl font-black">{info.oferta}</div>}
          {texto && <p className="mt-3 text-white/85 text-sm">{texto}</p>}
          {verde && info.codigo && (
            <div className="mt-4 rounded-2xl py-3" style={{ background: 'rgba(0,0,0,0.25)' }}>
              <div className="text-white/70 text-xs">Código</div>
              <div className="text-white font-mono font-black text-3xl tracking-[0.3em]">{info.codigo}</div>
            </div>
          )}
          {verde && <div className="mt-4 text-white text-3xl font-mono font-black">{agora.toLocaleTimeString('pt-PT')}</div>}
        </div>
        {(estado === 'longe' || estado === 'sem-gps' || estado === 'erro') && (
          <button onClick={tentar} className="mt-5 px-8 py-3 rounded-xl text-sm font-bold" style={{ background: '#fff', color: '#0a0e1a', border: 'none' }}>Tentar de novo</button>
        )}
        <a href="/" className="mt-4 px-8 py-3 rounded-xl text-sm font-bold" style={{ background: 'rgba(255,255,255,0.1)', color: '#fff' }}>Abrir o ZIVO</a>
      </div>
    </div>
  )
}
