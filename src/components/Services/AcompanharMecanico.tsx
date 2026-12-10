'use client'
// Acompanhar o mecânico a caminho (como nas entregas de comida): o mecânico publica o GPS em
// RTDB helpTracking/{pedido} enquanto o pedido está aceite; aqui o rider vê os dois no mapa,
// a distância e o tempo estimado.
import { useEffect, useRef, useState } from 'react'
import Map, { Marker, type MapRef } from 'react-map-gl/mapbox'
import 'mapbox-gl/dist/mapbox-gl.css'
import { ref, onValue } from 'firebase/database'
import { rtdb } from '@/lib/firebase'
import { useStore } from '@/lib/store'
import { chegada, textoDist } from '@/lib/avaliacoes'
import { useLang } from '@/contexts/LangContext'

interface Props {
  requestId: string
  nome: string
  tel?: string
  /** onde o rider pediu ajuda (se o GPS do rider não estiver disponível) */
  local?: { lat: number; lng: number } | null
  onClose: () => void
}

export default function AcompanharMecanico({ requestId, nome, tel, local, onClose }: Props) {
  const aqui = useStore(s => s.currentLocation)
  const { t } = useLang()
  const rider = aqui ? { lat: aqui.lat, lng: aqui.lng } : local ?? null
  const [mec, setMec] = useState<{ lat: number; lng: number; ts: number } | null>(null)
  const [agora, setAgora] = useState(Date.now())
  const mapRef = useRef<MapRef | null>(null)
  const enquadrou = useRef(false)

  useEffect(() => {
    const unsub = onValue(ref(rtdb, `helpTracking/${requestId}`), s => {
      const v = s.val()
      if (v && isFinite(v.lat) && isFinite(v.lng)) setMec({ lat: v.lat, lng: v.lng, ts: v.ts ?? Date.now() })
    })
    const t = setInterval(() => setAgora(Date.now()), 5000)
    return () => { unsub(); clearInterval(t) }
  }, [requestId])

  // enquadra os dois na primeira posição do mecânico
  useEffect(() => {
    if (!mec || !rider || enquadrou.current || !mapRef.current) return
    enquadrou.current = true
    mapRef.current.fitBounds([[Math.min(mec.lng, rider.lng), Math.min(mec.lat, rider.lat)], [Math.max(mec.lng, rider.lng), Math.max(mec.lat, rider.lat)]], { padding: 80, maxZoom: 16, duration: 800 })
  }, [mec, rider])

  const c = chegada(mec, rider)
  const atrasado = mec ? agora - mec.ts > 60_000 : false
  const centro = mec ?? rider ?? { lat: 53.35, lng: -6.26 }

  return (
    <div className="fixed inset-0 z-[1200] flex flex-col" style={{ background: 'var(--bg)' }}>
      <div className="flex-1 relative">
        <Map ref={mapRef} mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN} mapStyle="mapbox://styles/mapbox/streets-v12"
          initialViewState={{ latitude: centro.lat, longitude: centro.lng, zoom: 14 }} style={{ width: '100%', height: '100%' }} attributionControl={false}>
          {rider && (
            <Marker latitude={rider.lat} longitude={rider.lng}>
              <div style={{ width: 22, height: 22, borderRadius: 999, background: '#1a73e8', border: '3px solid #fff', boxShadow: '0 0 0 6px rgba(26,115,232,0.25)' }} />
            </Marker>
          )}
          {mec && (
            <Marker latitude={mec.lat} longitude={mec.lng}>
              <div style={{ width: 40, height: 40, borderRadius: 999, background: '#f59e0b', border: '3px solid #fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.35)' }}>🔧</div>
            </Marker>
          )}
        </Map>
        <button onClick={onClose} className="absolute top-12 left-4 w-10 h-10 rounded-full text-lg font-bold"
          style={{ background: '#fff', color: '#202124', boxShadow: '0 1px 4px rgba(0,0,0,0.3)' }} aria-label={t('servicos.fechar')}>✕</button>
      </div>
      <div className="px-5 pt-4 rounded-t-3xl -mt-5 relative" style={{ background: 'var(--surface)', paddingBottom: 'calc(18px + env(safe-area-inset-bottom, 0px))', boxShadow: '0 -4px 16px rgba(0,0,0,0.15)' }}>
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl" style={{ background: 'rgba(245,158,11,0.15)' }}>🔧</div>
          <div className="flex-1 min-w-0">
            <p className="font-bold truncate" style={{ color: 'var(--text)' }}>{t('servicos.aCaminho', { nome })}</p>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              {c ? (c.m < 60 ? t('servicos.chegouPerto') : t('servicos.chegaEm', { dist: textoDist(c.m), n: c.min })) : t('servicos.aguardandoGps')}
              {atrasado && ' · ' + t('servicos.sinalFraco')}
            </p>
          </div>
          {c && c.m >= 60 && <div className="text-2xl font-black" style={{ color: '#10b981' }}>{c.min}′</div>}
        </div>
        {tel && (
          <a href={'tel:' + tel.replace(/[^\d+]/g, '')} className="mt-4 block text-center py-3 rounded-xl text-sm font-bold"
            style={{ background: '#22c55e', color: '#fff', textDecoration: 'none' }}>{t('servicos.ligarPara', { nome })}</a>
        )}
      </div>
    </div>
  )
}
