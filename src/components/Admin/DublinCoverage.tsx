// Cobertura de zonas de risco por distrito de Dublin (tarefa Z1 do Gantt).
// Cada zona conta para o distrito com o centro mais próximo (aproximação por centróides,
// suficiente para ver onde ainda não há zonas desenhadas).
'use client'
import { useMemo, useState } from 'react'

export interface CoverageZone { lat: number; lng: number; riskLevel: string }

const AREAS: { id: string; nome: string; lat: number; lng: number }[] = [
  { id: 'D1', nome: 'Centro norte', lat: 53.352, lng: -6.260 },
  { id: 'D2', nome: 'Centro sul', lat: 53.339, lng: -6.253 },
  { id: 'D3', nome: 'Clontarf · East Wall', lat: 53.364, lng: -6.225 },
  { id: 'D4', nome: 'Ballsbridge · Ringsend', lat: 53.329, lng: -6.228 },
  { id: 'D5', nome: 'Raheny · Artane', lat: 53.383, lng: -6.205 },
  { id: 'D6', nome: 'Rathmines · Ranelagh', lat: 53.320, lng: -6.260 },
  { id: 'D6W', nome: 'Terenure · Kimmage', lat: 53.311, lng: -6.300 },
  { id: 'D7', nome: 'Stoneybatter · Cabra', lat: 53.356, lng: -6.285 },
  { id: 'D8', nome: 'Liberties · Kilmainham', lat: 53.338, lng: -6.290 },
  { id: 'D9', nome: 'Drumcondra · Santry', lat: 53.380, lng: -6.245 },
  { id: 'D10', nome: 'Ballyfermot', lat: 53.343, lng: -6.350 },
  { id: 'D11', nome: 'Finglas', lat: 53.390, lng: -6.295 },
  { id: 'D12', nome: 'Crumlin · Walkinstown', lat: 53.322, lng: -6.315 },
  { id: 'D13', nome: 'Howth · Baldoyle', lat: 53.395, lng: -6.155 },
  { id: 'D14', nome: 'Dundrum · Churchtown', lat: 53.300, lng: -6.255 },
  { id: 'D15', nome: 'Blanchardstown', lat: 53.390, lng: -6.385 },
  { id: 'D16', nome: 'Ballinteer · Rathfarnham', lat: 53.285, lng: -6.280 },
  { id: 'D17', nome: 'Coolock · Darndale', lat: 53.400, lng: -6.205 },
  { id: 'D18', nome: 'Sandyford · Foxrock', lat: 53.260, lng: -6.180 },
  { id: 'D20', nome: 'Palmerstown · Chapelizod', lat: 53.350, lng: -6.390 },
  { id: 'D22', nome: 'Clondalkin', lat: 53.325, lng: -6.400 },
  { id: 'D24', nome: 'Tallaght', lat: 53.290, lng: -6.370 },
  { id: 'A96', nome: 'Dún Laoghaire', lat: 53.290, lng: -6.135 },
  { id: 'K67', nome: 'Swords', lat: 53.460, lng: -6.220 },
  { id: 'K78', nome: 'Lucan', lat: 53.355, lng: -6.450 },
]

const MAX_KM = 5

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r)
  const y = (b.lat - a.lat) * r
  return Math.sqrt(x * x + y * y) * 6371
}

export function areaOf(z: { lat: number; lng: number }): string | null {
  let best: string | null = null, bestD = Infinity
  for (const a of AREAS) { const d = km(z, a); if (d < bestD) { bestD = d; best = a.id } }
  return bestD <= MAX_KM ? best : null
}

export default function DublinCoverage({ zones, onGo }: { zones: CoverageZone[]; onGo: (lat: number, lng: number) => void }) {
  const [open, setOpen] = useState(false)
  const stats = useMemo(() => {
    const m: Record<string, { total: number; high: number }> = {}
    AREAS.forEach(a => { m[a.id] = { total: 0, high: 0 } })
    let fora = 0
    zones.forEach(z => {
      if (!z.lat && !z.lng) return
      const id = areaOf(z)
      if (!id) { fora++; return }
      m[id].total++
      if (z.riskLevel === 'high' || z.riskLevel === 'critical') m[id].high++
    })
    return { m, fora }
  }, [zones])

  const semZona = AREAS.filter(a => stats.m[a.id].total === 0)
  const cobertas = AREAS.length - semZona.length
  const pct = Math.round((cobertas / AREAS.length) * 100)

  return (
    <div style={{ marginTop: 16, background: '#1a1625', border: '1px solid #3b2f5c', borderRadius: 12, padding: 12 }}>
      <button onClick={() => setOpen(o => !o)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 0, color: '#c4b5fd', fontWeight: 700, fontSize: 12, cursor: 'pointer', padding: 0 }}>
        <span>COBERTURA DE DUBLIN · {cobertas}/{AREAS.length} áreas com zonas ({pct}%)</span>
        <span>{open ? '▲' : '▼'}</span>
      </button>
      <div style={{ height: 6, background: '#2a2438', borderRadius: 6, marginTop: 8, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: pct >= 80 ? '#3fa66b' : '#d9ad3c' }} />
      </div>
      {open && (
        <>
          {semZona.length > 0 && (
            <p style={{ fontSize: 12, color: '#fca5a5', margin: '10px 0 6px' }}>
              Sem zonas ainda: {semZona.map(a => a.id).join(', ')}. Toca numa área para ir lá no mapa.
            </p>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(140px,1fr))', gap: 6, marginTop: 8 }}>
            {AREAS.map(a => {
              const s = stats.m[a.id]
              const vazio = s.total === 0
              return (
                <button key={a.id} onClick={() => onGo(a.lat, a.lng)}
                  style={{ textAlign: 'left', padding: '8px 10px', borderRadius: 8, cursor: 'pointer', minHeight: 44,
                    background: vazio ? 'rgba(239,68,68,0.10)' : 'rgba(63,166,107,0.12)',
                    border: `1px solid ${vazio ? 'rgba(239,68,68,0.35)' : 'rgba(63,166,107,0.35)'}`, color: '#e5e7eb' }}>
                  <b style={{ fontSize: 12 }}>{a.id}</b> <span style={{ fontSize: 11, color: '#9ca3af' }}>{a.nome}</span>
                  <div style={{ fontSize: 11, color: vazio ? '#fca5a5' : '#86efac' }}>
                    {vazio ? 'sem zonas' : `${s.total} zona(s)${s.high ? ` · ${s.high} alto risco` : ''}`}
                  </div>
                </button>
              )
            })}
          </div>
          <p style={{ fontSize: 11, color: '#6b7280', marginTop: 8 }}>
            Áreas aproximadas pelo centro de cada distrito.{stats.fora ? ` ${stats.fora} zona(s) fora de Dublin.` : ''}
          </p>
        </>
      )}
    </div>
  )
}
