'use client'
// Tag NFC / QR do restaurante parceiro: o rider encosta o celular no adesivo (ou lê o QR),
// o celular abre este link e o desconto fica confirmado (gravado no servidor, só o admin vê).
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useStore } from '@/lib/store'
import { confirmarTag } from '@/lib/resgatesCliente'
import { useLang } from '@/contexts/LangContext'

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
  const { t, lang } = useLang()
  const ultima = useStore(s => s.currentLocation)
  const [estado, setEstado] = useState<Estado>('gps')
  const [info, setInfo] = useState<{ nome?: string; emoji?: string; oferta?: string; codigo?: string; dist?: number | null }>({})
  const [agora, setAgora] = useState(new Date())
  const feito = useRef(false)

  useEffect(() => { const i = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(i) }, [])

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
    gps: t('parceiros.tag_gps'), enviando: t('parceiros.confirmando'),
    ok: t('parceiros.tag_ok'), ja: t('parceiros.tag_ja'),
    longe: t('parceiros.tag_longe'), 'sem-gps': t('parceiros.tag_semgps'),
    login: t('parceiros.tag_login'), erro: t('parceiros.tag_erro'), horario: t('parceiros.tag_horario'),
  }[estado]
  const texto = {
    gps: '', enviando: '',
    ok: t('parceiros.tag_ok_txt'),
    ja: t('parceiros.tag_ja_txt'),
    longe: info.dist != null ? t('parceiros.tag_longe_dist', { dist: info.dist >= 1000 ? (info.dist / 1000).toFixed(1) + ' km' : info.dist + ' m' }) : t('parceiros.tag_longe_txt'),
    'sem-gps': t('parceiros.tag_semgps_txt'),
    login: t('parceiros.tag_login_txt'),
    erro: t('parceiros.tag_erro_txt'),
    horario: t('parceiros.tag_horario_txt'),
  }[estado]

  return (
    <div className="fixed inset-0 overflow-y-auto" style={{ background: '#0a0e1a', WebkitOverflowScrolling: 'touch' }}>
      <div className="min-h-full flex flex-col items-center justify-center px-6 py-10 text-center">
        <div className="w-full max-w-sm rounded-3xl p-6"
          style={{ background: verde ? 'linear-gradient(135deg,#059669,#10b981)' : '#111827', border: verde ? 'none' : '1px solid rgba(255,255,255,0.1)', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
          <div className="flex items-center justify-center gap-2">
            <img src="/icons/v2/zivo-app.svg" alt="" width={28} height={28} style={{ borderRadius: 8 }} />
            {/* i18n-ok (marca) */}
            <span className="text-white font-black tracking-wide">ZIVO RIDER</span>
          </div>
          {info.nome && <div className="mt-4 text-white/85 text-sm">{info.emoji} {info.nome}</div>}
          {(estado === 'gps' || estado === 'enviando') && <div className="mx-auto mt-6 w-12 h-12 rounded-full border-4 border-white/20 border-t-white animate-spin" />}
          <div className="mt-4 text-white text-2xl font-black">{titulo}</div>
          {verde && info.oferta && <div className="mt-1 text-white text-3xl font-black">{info.oferta}</div>}
          {texto && <p className="mt-3 text-white/85 text-sm">{texto}</p>}
          {verde && info.codigo && (
            <div className="mt-4 rounded-2xl py-3" style={{ background: 'rgba(0,0,0,0.25)' }}>
              <div className="text-white/70 text-xs">{t('parceiros.codigo')}</div>
              <div className="text-white font-mono font-black text-3xl tracking-[0.3em]">{info.codigo}</div>
            </div>
          )}
          {verde && <div className="mt-4 text-white text-3xl font-mono font-black">{agora.toLocaleTimeString(lang)}</div>}
        </div>
        {(estado === 'longe' || estado === 'sem-gps' || estado === 'erro') && (
          <button onClick={tentar} className="mt-5 px-8 py-3 rounded-xl text-sm font-bold" style={{ background: '#fff', color: '#0a0e1a', border: 'none' }}>{t('parceiros.tentar')}</button>
        )}
        <a href="/" className="mt-4 px-8 py-3 rounded-xl text-sm font-bold" style={{ background: 'rgba(255,255,255,0.1)', color: '#fff' }}>{t('parceiros.abrir')}</a>
      </div>
    </div>
  )
}
