'use client'
import { useState, useRef, useCallback, useEffect } from 'react'
import Map, { Source, Layer, Marker, GeolocateControl, NavigationControl } from 'react-map-gl/mapbox'
import { useStore } from '@/lib/store'
import 'mapbox-gl/dist/mapbox-gl.css'
import {
  collection, getDocs, setDoc, deleteDoc, doc, updateDoc,
  serverTimestamp, query, orderBy, onSnapshot,
} from 'firebase/firestore'
import { db, auth } from '@/lib/firebase'
import { hoursLabel } from '@/lib/navigation/zones'
import DublinCoverage from './DublinCoverage'

type EditorMode = null | 'point' | 'polygon' | 'segment'
type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

interface PendingZone {
  type: 'point' | 'polygon' | 'segment'
  lat: number; lng: number
  radius: number
  name: string
  riskLevel: RiskLevel
  peakHours: number[]
  /** true = só desviar nas horas marcadas (fora delas a zona não bloqueia a rota) */
  onlyPeak?: boolean
  notes: string
  coordinates?: number[][]
  geometry?: any
  segmentName?: string
}

interface SavedZone {
  zoneId: string; docRef: any
  areaName: string; riskLevel: RiskLevel
  lat: number; lng: number; radius?: number
  zoneType: string; createdAt?: Date; createdBy?: string
  polygon?: any[] | null
  geometry?: { type: string; coordinates: any[] } | null
  peakHours: number[]
  blockOnlyInPeakHours: boolean
  notes?: string
}

/** Zona guardada aberta para edição (pontos arrastáveis). `pts` = [lng,lat][] sem repetir o 1.º ponto. */
interface EditingZone {
  z: SavedZone
  kind: 'polygon' | 'segment' | 'point'
  pts: number[][]
  lat: number; lng: number; radius: number
  name: string; riskLevel: RiskLevel; peakHours: number[]; onlyPeak: boolean; notes: string
}

const LEVEL_COLOR: Record<RiskLevel, string> = {
  low: '#eab308', medium: '#f97316', high: '#ef4444', critical: '#7c3aed',
}

// Firestore does not support nested arrays.
// Converts [[lng, lat], ...] → [{lng, lat}, ...] for storage.
function coordsToObjects(coords: number[][]): { lng: number; lat: number }[] {
  return coords.map(c => ({ lng: c[0], lat: c[1] }))
}

// Converts [{lng, lat}, ...] back to [[lng, lat], ...] for GeoJSON rendering.
function coordsToArrays(coords: any[]): number[][] {
  return coords.map(c => Array.isArray(c) ? c : [c.lng, c.lat])
}

async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  try {
    const res = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=neighborhood,locality,place&access_token=${token}`)
    const data = await res.json()
    return data.features?.[0]?.text ?? `${lat.toFixed(4)}, ${lng.toFixed(4)}`
  } catch { return `${lat.toFixed(4)}, ${lng.toFixed(4)}` }
}

async function snapSegmentToRoad(lng: number, lat: number): Promise<{ geometry: any; name: string } | null> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  for (const raio of [25, 50, 100, 200]) {
    try {
      const url = `https://api.mapbox.com/matching/v5/mapbox/driving/${lng},${lat}?geometries=geojson&radiuses=${raio}&access_token=${token}`
      const res = await fetch(url)
      const data = await res.json()
      if (data.matchings?.[0]?.geometry) {
        return { geometry: data.matchings[0].geometry, name: data.tracepoints?.[0]?.name ?? 'Segmento' }
      }
    } catch { continue }
  }
  return null
}

function canEditZone(zone: SavedZone, currentUid: string, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true
  if (!zone.createdBy || zone.createdBy !== currentUid) return false
  if (!zone.createdAt) return false
  const ageMs = Date.now() - zone.createdAt.getTime()
  return ageMs <= 48 * 60 * 60 * 1000
}

export default function ZoneEditor({ onToast, isSuperAdmin = false, currentUid = '' }: { onToast: (msg: string) => void; isSuperAdmin?: boolean; currentUid?: string }) {
  const mapRef = useRef<any>(null)
  const [mode, setMode] = useState<EditorMode>(null)
  const [polyPoints, setPolyPoints] = useState<number[][]>([])
  const polyPointsRef = useRef<number[][]>([])   // ref avoids stale closure in fecharPoligono
  const [pending, setPending] = useState<PendingZone | null>(null)
  const [pendingState, setPendingState] = useState<PendingZone | null>(null)
  const [savedZones, setSavedZones] = useState<SavedZone[]>([])
  const [loadingSave, setLoadingSave] = useState(false)
  // ── edição de zonas já guardadas (13/12) ──
  const [editing, setEditing] = useState<EditingZone | null>(null)
  const [selVertex, setSelVertex] = useState<number | null>(null)

  const startEdit = (z: SavedZone) => {
    activateMode(null)
    setPending(null); setPendingState(null)
    let kind: EditingZone['kind'] = 'point'
    let pts: number[][] = []
    if (z.polygon && Array.isArray(z.polygon) && z.polygon.length >= 3) {
      kind = 'polygon'
      pts = coordsToArrays(z.polygon)
      const f = pts[0], l = pts[pts.length - 1]
      if (pts.length > 3 && f[0] === l[0] && f[1] === l[1]) pts = pts.slice(0, -1)
    } else if (z.geometry?.type === 'LineString' && z.geometry.coordinates?.length >= 2) {
      kind = 'segment'
      pts = coordsToArrays(z.geometry.coordinates)
    }
    setEditing({
      z, kind, pts, lat: z.lat, lng: z.lng, radius: z.radius ?? 200,
      name: z.areaName, riskLevel: z.riskLevel, peakHours: z.peakHours,
      onlyPeak: z.blockOnlyInPeakHours, notes: z.notes ?? '',
    })
    setSelVertex(null)
    const c = pts.length ? pts[Math.floor(pts.length / 2)] : [z.lng, z.lat]
    mapRef.current?.flyTo({ center: [c[0], c[1]], zoom: 16 })
  }

  const moveVertex = (i: number, lng: number, lat: number) =>
    setEditing(e => e ? { ...e, pts: e.pts.map((p, k) => k === i ? [lng, lat] : p) } : e)
  const addVertexAfter = (i: number, lng: number, lat: number) =>
    setEditing(e => e ? { ...e, pts: [...e.pts.slice(0, i + 1), [lng, lat], ...e.pts.slice(i + 1)] } : e)
  const deleteVertex = () => {
    if (!editing || selVertex === null) return
    const min = editing.kind === 'polygon' ? 3 : 2
    if (editing.pts.length <= min) { onToast(`Precisa de pelo menos ${min} pontos`); return }
    setEditing({ ...editing, pts: editing.pts.filter((_, k) => k !== selVertex) })
    setSelVertex(null)
  }

  const saveEdit = async () => {
    if (!editing) return
    setLoadingSave(true)
    try {
      const { latLngToCell } = await import('h3-js')
      const e = editing
      let lat = e.lat, lng = e.lng
      const data: any = {
        areaName: e.name, riskLevel: e.riskLevel,
        riskScore: e.riskLevel === 'critical' ? 90 : e.riskLevel === 'high' ? 70 : e.riskLevel === 'medium' ? 45 : 20,
        peakHours: e.peakHours, blockOnlyInPeakHours: e.onlyPeak && e.peakHours.length > 0,
        notes: e.notes, updatedAt: serverTimestamp(),
      }
      if (e.kind === 'polygon') {
        lat = e.pts.reduce((a, c) => a + c[1], 0) / e.pts.length
        lng = e.pts.reduce((a, c) => a + c[0], 0) / e.pts.length
        data.polygon = coordsToObjects([...e.pts, e.pts[0]])
      } else if (e.kind === 'segment') {
        lat = e.pts.reduce((a, c) => a + c[1], 0) / e.pts.length
        lng = e.pts.reduce((a, c) => a + c[0], 0) / e.pts.length
        data.geometry = { type: 'LineString', coordinates: coordsToObjects(e.pts) }
      } else {
        data.radius = e.radius
      }
      data.lat = lat; data.lng = lng
      data.h3Index = latLngToCell(lat, lng, 9)
      await updateDoc(e.z.docRef, data)
      onToast('✅ Zona atualizada!')
      setEditing(null); setSelVertex(null)
    } catch (err: any) {
      onToast(`❌ Erro: ${err.message}`)
    }
    setLoadingSave(false)
  }

  const [fullscreen, setFullscreen] = useState(false)
  const mapKey = fullscreen ? 'fullscreen' : 'normal'

  // Load saved zones
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'risk_zones'), orderBy('createdAt', 'desc')),
      snap => setSavedZones(snap.docs.map(d => ({
        zoneId: d.id, docRef: d.ref,
        areaName: d.data().areaName ?? d.id,
        riskLevel: d.data().riskLevel ?? 'medium',
        lat: d.data().lat ?? 0, lng: d.data().lng ?? 0,
        radius: d.data().radius ?? 200,
        zoneType: d.data().zoneType ?? 'manual',
        createdAt: d.data().createdAt?.toDate(),
        createdBy: d.data().createdBy ?? '',
        polygon: d.data().polygon ?? null,
        geometry: d.data().geometry ?? null,
        peakHours: Array.isArray(d.data().peakHours) ? d.data().peakHours : [],
        blockOnlyInPeakHours: d.data().blockOnlyInPeakHours === true,
        notes: d.data().notes ?? '',
      })))
    )
    return unsub
  }, [])

  const handleMapClick = useCallback(async (e: any) => {
    const { lng, lat } = e.lngLat
    if (mode === 'point') {
      const name = await reverseGeocode(lat, lng)
      setPending({ type: 'point', lat, lng, radius: 200, name, riskLevel: 'medium', peakHours: [20,21,22,23,0,1], notes: '' })
      setPendingState({ type: 'point', lat, lng, radius: 200, name, riskLevel: 'medium', peakHours: [20,21,22,23,0,1], notes: '' })
    } else if (mode === 'polygon') {
      const newPts = [...polyPointsRef.current, [lng, lat]]
      polyPointsRef.current = newPts
      setPolyPoints([...newPts])
    } else if (mode === 'segment') {
      const result = await snapSegmentToRoad(lng, lat)
      if (result) {
        const coords: number[][] = result.geometry.coordinates
        const centLat = coords.reduce((s, c) => s + c[1], 0) / coords.length
        const centLng = coords.reduce((s, c) => s + c[0], 0) / coords.length
        setPending({ type: 'segment', lat: centLat, lng: centLng, radius: 50, name: result.name, riskLevel: 'high', peakHours: [20,21,22,23,0,1], notes: '', geometry: result.geometry, segmentName: result.name })
        setPendingState({ type: 'segment', lat: centLat, lng: centLng, radius: 50, name: result.name, riskLevel: 'high', peakHours: [20,21,22,23,0,1], notes: '', geometry: result.geometry, segmentName: result.name })
      } else {
        onToast('Faz mais zoom e toca diretamente em cima de uma rua.')
      }
    }
  }, [mode, onToast])

  const fecharPoligono = () => {
    const pts = polyPointsRef.current
    if (pts.length < 3) { onToast('Precisa de pelo menos 3 pontos para criar uma área'); return }
    const closed = [...pts, pts[0]]
    const centLat = pts.reduce((s, c) => s + c[1], 0) / pts.length
    const centLng = pts.reduce((s, c) => s + c[0], 0) / pts.length
    const zone: PendingZone = { type: 'polygon', lat: centLat, lng: centLng, radius: 0, name: '', riskLevel: 'medium', peakHours: [20,21,22,23,0,1], notes: '', coordinates: closed }
    setPending(zone)
    setPendingState(zone)
    polyPointsRef.current = []
    setPolyPoints([])
    setMode(null)
    if (mapRef.current) {
      mapRef.current.getMap().doubleClickZoom.enable()
      mapRef.current.getMap().getCanvas().style.cursor = ''
    }
  }

  const undoUltimoPonto = () => {
    const newPts = polyPointsRef.current.slice(0, -1)
    polyPointsRef.current = newPts
    setPolyPoints([...newPts])
  }

  const activateMode = (m: EditorMode) => {
    setMode(m)
    setPolyPoints([])
    polyPointsRef.current = []
    setPending(null)
    setPendingState(null)
    if (mapRef.current) {
      const map = mapRef.current.getMap()
      map.getCanvas().style.cursor = m ? 'crosshair' : ''
      if (m === 'polygon') map.doubleClickZoom.disable()
      else map.doubleClickZoom.enable()
    }
  }

  const togglePeakHour = (h: number) => {
    if (!pendingState) return
    const peaks = pendingState.peakHours
    setPendingState({ ...pendingState, peakHours: peaks.includes(h) ? peaks.filter(x => x !== h) : [...peaks, h] })
  }

  const saveZone = async () => {
    if (!pendingState) return
    setLoadingSave(true)
    try {
      const { latLngToCell } = await import('h3-js')
      const h3Index = latLngToCell(pendingState.lat, pendingState.lng, 9)
      const zoneId = `MANUAL-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`
      // Convert nested arrays to objects — Firestore does not support nested arrays
      const polygonForFirestore = pendingState.coordinates
        ? coordsToObjects(pendingState.coordinates)
        : null
      const geometryForFirestore = pendingState.geometry?.coordinates
        ? { type: pendingState.geometry.type, coordinates: coordsToObjects(pendingState.geometry.coordinates) }
        : null

      await setDoc(doc(db, 'risk_zones', zoneId), {
        zoneId, h3Index,
        zoneType: 'manual',
        lat: pendingState.lat, lng: pendingState.lng,
        radius: pendingState.radius ?? null,
        polygon: polygonForFirestore,
        geometry: geometryForFirestore,
        areaName: pendingState.name,
        segmentName: pendingState.segmentName ?? null,
        riskLevel: pendingState.riskLevel,
        riskScore: pendingState.riskLevel === 'critical' ? 90 : pendingState.riskLevel === 'high' ? 70 : pendingState.riskLevel === 'medium' ? 45 : 20,
        peakHours: pendingState.peakHours,
        blockOnlyInPeakHours: !!pendingState.onlyPeak && pendingState.peakHours.length > 0,
        notes: pendingState.notes,
        isPermanent: true,
        canBeRemovedByReports: false,
        source: 'admin_manual',
        createdBy: auth.currentUser?.uid ?? 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        autoExpireAt: null,
        incidentCount: 0,
      })
      onToast('✅ Zona guardada!')
      setPending(null); setPendingState(null); setPolyPoints([])
    } catch (e: any) {
      onToast(`❌ Erro: ${e.message}`)
    }
    setLoadingSave(false)
  }

  const toggleOnlyPeak = async (z: SavedZone) => {
    if (!z.peakHours.length) { onToast('Esta zona não tem horas marcadas'); return }
    try {
      await updateDoc(z.docRef, { blockOnlyInPeakHours: !z.blockOnlyInPeakHours, updatedAt: serverTimestamp() })
      onToast(z.blockOnlyInPeakHours ? '🛡️ Agora bloqueia o dia todo' : `🕗 Só bloqueia ${hoursLabel(z.peakHours)}`)
    } catch (e: any) {
      onToast(`❌ Erro: ${e.message}`)
    }
  }

  const deleteZone = async (z: SavedZone) => {
    if (!confirm(`APAGAR "${z.areaName}"?`)) return
    try {
      console.log('Deletando zona:', z.zoneId)
      await deleteDoc(doc(db, 'risk_zones', z.zoneId))
      onToast('✅ Zona apagada')
      setSavedZones(savedZones.filter(zone => zone.zoneId !== z.zoneId))
    } catch (e: any) {
      console.error('ERRO COMPLETO:', e)
      onToast('❌ ' + e.message)
    }
  }

  // GeoJSON for preview — polygon points being drawn + completed polygon fill
  const previewGeoJSON: any = {
    type: 'FeatureCollection',
    features: [
      // Line while drawing (connects points in order)
      ...(polyPoints.length >= 2 ? [{
        type: 'Feature', properties: { kind: 'line' },
        geometry: { type: 'LineString', coordinates: polyPoints },
      }] : []),
      // Closed polygon fill after fecharPoligono (shown while filling the form)
      ...(pendingState?.type === 'polygon' && pendingState.coordinates ? [{
        type: 'Feature', properties: { kind: 'polygon', level: pendingState.riskLevel },
        geometry: { type: 'Polygon', coordinates: [pendingState.coordinates] },
      }] : []),
      // Saved zones — polygons, segments, or point circles
      ...(editing && editing.kind === 'polygon' && editing.pts.length >= 3 ? [{
        type: 'Feature', properties: { kind: 'polygon', level: editing.riskLevel },
        geometry: { type: 'Polygon', coordinates: [[...editing.pts, editing.pts[0]]] },
      }] : []),
      ...(editing && editing.kind === 'segment' ? [{
        type: 'Feature', properties: { kind: 'saved-segment', level: editing.riskLevel },
        geometry: { type: 'LineString', coordinates: editing.pts },
      }] : []),
      ...savedZones.filter(z => z.zoneId !== editing?.z.zoneId).flatMap(z => {
        const features: any[] = []
        if (z.polygon && Array.isArray(z.polygon) && z.polygon.length > 0) {
          features.push({
            type: 'Feature',
            properties: { kind: 'saved-polygon', level: z.riskLevel, name: z.areaName },
            geometry: { type: 'Polygon', coordinates: [coordsToArrays(z.polygon)] },
          })
        } else if (z.geometry?.type === 'LineString' && z.geometry.coordinates?.length > 0) {
          features.push({
            type: 'Feature',
            properties: { kind: 'saved-segment', level: z.riskLevel, name: z.areaName },
            geometry: { type: 'LineString', coordinates: coordsToArrays(z.geometry.coordinates) },
          })
        } else {
          features.push({
            type: 'Feature',
            properties: { kind: 'saved-point', level: z.riskLevel, name: z.areaName },
            geometry: { type: 'Point', coordinates: [z.lng, z.lat] },
          })
        }
        return features
      }),
    ],
  }

  const handleFullscreen = () => {
    setFullscreen(true)
    setTimeout(() => {
      try {
        if (mapRef.current?.getMap) mapRef.current.getMap().resize()
      } catch (e) {
        console.error('Erro ao expandir:', e)
      }
    }, 100)
  }

  const handleCloseFullscreen = () => {
    setFullscreen(false)
    setTimeout(() => {
      try {
        if (mapRef.current?.getMap) mapRef.current.getMap().resize()
      } catch (e) {
        console.error('Erro ao fechar fullscreen:', e)
      }
    }, 100)
  }

  const cellBg = (m: EditorMode) => mode === m ? '#4f46e5' : '#1a1035'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 0 }}>

      {/* Mode buttons */}
      <div style={{ display: 'flex', gap: 8, padding: '12px 0', flexShrink: 0, flexWrap: 'wrap' }}>
        {[
          { m: 'point' as EditorMode, label: '📍 Ponto', desc: 'Círculo' },
          { m: 'polygon' as EditorMode, label: '⬡ Polígono', desc: 'Área livre' },
          { m: 'segment' as EditorMode, label: '🛣️ Segmento', desc: 'Snap to road' },
        ].map(({ m, label, desc }) => (
          <button key={m!} onClick={() => activateMode(mode === m ? null : m)}
            style={{ padding: '8px 14px', borderRadius: 10, border: mode === m ? '2px solid #818cf8' : '1px solid rgba(124,58,237,0.3)', background: cellBg(m), color: mode === m ? '#c7d2fe' : '#9ca3af', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            {label}
            <div style={{ fontSize: 10, opacity: 0.7, fontWeight: 400 }}>{desc}</div>
          </button>
        ))}
        {mode && (
          <button onClick={() => activateMode(null)} style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid rgba(239,68,68,0.4)', background: 'rgba(239,68,68,0.1)', color: '#f87171', fontSize: 12, cursor: 'pointer' }}>
            ✕ Sair
          </button>
        )}
      </div>

      {mode && (
        <p style={{ fontSize: 12, color: '#9ca3af', marginBottom: 8, padding: '6px 10px', background: 'rgba(79,70,229,0.1)', borderRadius: 8 }}>
          {mode === 'point' && '📍 Toca no mapa para criar uma zona circular'}
          {mode === 'polygon' && (
            polyPoints.length === 0 ? '👆 Toca no mapa para adicionar o primeiro ponto' :
            polyPoints.length < 3  ? `👆 Adiciona mais ${3 - polyPoints.length} ponto(s) — mínimo 3` :
            `✅ ${polyPoints.length} pontos — toca "Fechar área" para guardar`
          )}
          {mode === 'segment' && '🛣️ Toca numa rua para encaixar automaticamente num segmento'}
        </p>
      )}
      {mode === 'polygon' && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          {polyPoints.length >= 3 && (
            <button onClick={fecharPoligono}
              style={{ flex: 1, background: '#d97706', color: 'white', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
              ✅ Fechar área ({polyPoints.length} pontos)
            </button>
          )}
          {polyPoints.length > 0 && (
            <button onClick={undoUltimoPonto}
              style={{ background: 'rgba(255,255,255,0.07)', color: '#9ca3af', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, padding: '10px 14px', fontSize: 13, cursor: 'pointer' }}>
              ↩ Desfazer
            </button>
          )}
        </div>
      )}

      {/* Map — tap to expand on mobile */}
      <div style={{
        position: fullscreen ? 'fixed' : 'relative',
        inset: fullscreen ? 0 : undefined,
        zIndex: fullscreen ? 9999 : undefined,
        height: fullscreen ? '100vh' : 340,
        width: fullscreen ? '100vw' : undefined,
        borderRadius: fullscreen ? 0 : 12,
        overflow: 'hidden',
        border: fullscreen ? 'none' : '1px solid rgba(124,58,237,0.3)',
        flexShrink: 0,
      }}>
        {/* Fullscreen controls overlay */}
        {fullscreen && (
          <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 10, display: 'flex', gap: 8 }}>
            {polyPoints.length >= 3 && (
              <button onClick={fecharPoligono}
                style={{ background: '#f59e0b', color: '#0a0e1a', border: 'none', borderRadius: 20, padding: '10px 18px', fontSize: 13, fontWeight: 800, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.4)' }}>
                ✅ Fechar área ({polyPoints.length} pts)
              </button>
            )}
            <button onClick={handleCloseFullscreen}
              style={{ background: 'rgba(0,0,0,0.7)', color: 'white', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 20, padding: '10px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', backdropFilter: 'blur(4px)' }}>
              ✕ Fechar
            </button>
          </div>
        )}
        {/* Expand hint — mobile only, shown when not fullscreen */}
        {!fullscreen && (
          <button
            onClick={handleFullscreen}
            style={{ position: 'absolute', bottom: 10, left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.6)', color: 'white', border: 'none', borderRadius: 20, padding: '6px 14px', fontSize: 11, cursor: 'pointer', zIndex: 5, backdropFilter: 'blur(4px)', pointerEvents: 'auto' }}>
            ⛶ Expandir mapa
          </button>
        )}
        <Map
          key={mapKey}
          ref={mapRef}
          mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
          initialViewState={{ longitude: -6.26, latitude: 53.35, zoom: 11 }}
          mapStyle="mapbox://styles/mapbox/streets-v12"
          style={{ width: '100%', height: '100%' }}
          onClick={handleMapClick}
          onLoad={() => {
            // abre onde o admin está (ex.: teste em Limerick) em vez de sempre em Dublin
            const here = useStore.getState().currentLocation
            if (here) mapRef.current?.jumpTo({ center: [here.lng, here.lat], zoom: 14 })
          }}
        >
          <GeolocateControl position="top-right" positionOptions={{ enableHighAccuracy: true }} />
          <NavigationControl position="top-right" showCompass={false} />
          {/* Preview: line while drawing + polygon fill after closing */}
          <Source id="preview" type="geojson" data={previewGeoJSON}>
            <Layer id="preview-poly-fill" type="fill" filter={['==', ['geometry-type'], 'Polygon']}
              paint={{ 'fill-color': ['match', ['get', 'level'], 'critical', '#7c3aed', 'high', '#ef4444', 'medium', '#f97316', '#eab308'], 'fill-opacity': 0.18 }} />
            <Layer id="preview-poly-line" type="line" filter={['==', ['geometry-type'], 'Polygon']}
              paint={{ 'line-color': '#f59e0b', 'line-width': 2 }} />
            <Layer id="preview-line" type="line" filter={['==', ['geometry-type'], 'LineString']}
              paint={{ 'line-color': '#818cf8', 'line-width': 2, 'line-dasharray': [3, 2] }} />
            <Layer id="saved-zones-fill" type="fill" filter={['==', ['get', 'kind'], 'saved-polygon']}
              paint={{ 'fill-color': ['match', ['get', 'level'], 'critical', '#7c3aed', 'high', '#ef4444', 'medium', '#f97316', '#eab308'], 'fill-opacity': 0.12 }} />
            <Layer id="saved-zones-line" type="line" filter={['==', ['get', 'kind'], 'saved-polygon']}
              paint={{ 'line-color': ['match', ['get', 'level'], 'critical', '#7c3aed', 'high', '#ef4444', 'medium', '#f97316', '#eab308'], 'line-width': 1.5, 'line-opacity': 0.6 }} />
            <Layer id="saved-segments-line" type="line" filter={['==', ['get', 'kind'], 'saved-segment']}
              paint={{ 'line-color': '#10b981', 'line-width': 2.5, 'line-dasharray': [5, 3] }} />
            <Layer id="saved-points-circle" type="circle" filter={['==', ['get', 'kind'], 'saved-point']}
              paint={{
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 15, 15],
                'circle-color': ['match', ['get', 'level'], 'critical', '#7c3aed', 'high', '#ef4444', 'medium', '#f97316', '#eab308'],
                'circle-opacity': 0.6,
                'circle-stroke-width': 1,
                'circle-stroke-color': '#fff',
              }} />
          </Source>

          {/* Polygon point markers */}
          {polyPoints.map(([lng, lat], i) => (
            <Marker key={i} longitude={lng} latitude={lat} anchor="center">
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#818cf8', border: '2px solid white' }} />
            </Marker>
          ))}

          {/* Pending zone preview */}
          {pendingState && pendingState.type === 'point' && (
            <Marker longitude={pendingState.lng} latitude={pendingState.lat} anchor="center">
              <div style={{ width: 14, height: 14, borderRadius: '50%', background: LEVEL_COLOR[pendingState.riskLevel], border: '2px solid white', boxShadow: '0 0 8px rgba(0,0,0,0.5)' }} />
            </Marker>
          )}

          {/* Saved zone markers */}
          {savedZones.filter(z => z.zoneId !== editing?.z.zoneId).map(z => (
            <Marker key={z.zoneId} longitude={z.lng} latitude={z.lat} anchor="center">
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: LEVEL_COLOR[z.riskLevel], border: '1.5px solid white', opacity: 0.8 }} />
            </Marker>
          ))}
          {/* Edição de zona guardada: pontos arrastáveis, + no meio de cada lado para criar ponto */}
          {editing && editing.kind !== 'point' && editing.pts.map((pt, i) => (
            <Marker key={`ev-${i}`} longitude={pt[0]} latitude={pt[1]} anchor="center" draggable
              onDrag={e => moveVertex(i, e.lngLat.lng, e.lngLat.lat)}
              onDragEnd={e => moveVertex(i, e.lngLat.lng, e.lngLat.lat)}
              onClick={e => { e.originalEvent.stopPropagation(); setSelVertex(i) }}>
              <div style={{ width: selVertex === i ? 22 : 18, height: selVertex === i ? 22 : 18, borderRadius: '50%', background: selVertex === i ? '#ef4444' : '#f59e0b', border: '3px solid white', boxShadow: '0 0 6px rgba(0,0,0,0.5)', touchAction: 'none' }} />
            </Marker>
          ))}
          {editing && editing.kind !== 'point' && editing.pts.map((pt, i) => {
            const n = editing.pts.length
            if (editing.kind === 'segment' && i === n - 1) return null
            const nx = editing.pts[(i + 1) % n]
            const mx = (pt[0] + nx[0]) / 2, my = (pt[1] + nx[1]) / 2
            return (
              <Marker key={`em-${i}`} longitude={mx} latitude={my} anchor="center"
                onClick={e => { e.originalEvent.stopPropagation(); addVertexAfter(i, mx, my) }}>
                <div style={{ width: 16, height: 16, borderRadius: '50%', background: 'rgba(255,255,255,0.9)', border: '2px solid #f59e0b', color: '#b45309', fontSize: 12, lineHeight: '12px', textAlign: 'center', fontWeight: 800 }}>+</div>
              </Marker>
            )
          })}
          {editing && editing.kind === 'point' && (
            <Marker longitude={editing.lng} latitude={editing.lat} anchor="center" draggable
              onDrag={e => setEditing(ed => ed ? { ...ed, lng: e.lngLat.lng, lat: e.lngLat.lat } : ed)}
              onDragEnd={e => setEditing(ed => ed ? { ...ed, lng: e.lngLat.lng, lat: e.lngLat.lat } : ed)}>
              <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#f59e0b', border: '3px solid white', boxShadow: '0 0 6px rgba(0,0,0,0.5)' }} />
            </Marker>
          )}
        </Map>
      </div>

      {/* Painel de edição de zona guardada */}
      {editing && (
        <div style={{ background: '#1a1035', border: '1px solid rgba(245,158,11,0.5)', borderRadius: 12, padding: 16, marginTop: 12, flexShrink: 0 }}>
          <h4 style={{ margin: '0 0 6px', fontSize: 14, color: '#fbbf24' }}>✏️ Editando zona</h4>
          {editing.kind !== 'point' ? (
            <p style={{ fontSize: 11, color: '#9ca3af', margin: '0 0 12px', lineHeight: 1.4 }}>
              Arraste os pontos laranja para mover. Toque no <b>+</b> branco entre dois pontos para criar um ponto novo. Para tirar um ponto: toque nele (fica vermelho) e use "Apagar ponto".
            </p>
          ) : (
            <p style={{ fontSize: 11, color: '#9ca3af', margin: '0 0 12px' }}>Arraste o ponto laranja para mudar o centro; ajuste o raio abaixo.</p>
          )}
          {editing.kind !== 'point' && (
            <button onClick={deleteVertex} disabled={selVertex === null}
              style={{ marginBottom: 12, padding: '6px 12px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 8, color: '#f87171', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: selVertex === null ? 0.5 : 1 }}>
              🗑️ Apagar ponto selecionado ({editing.pts.length} pts)
            </button>
          )}
          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>NOME</label>
          <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}
            style={{ width: '100%', padding: '8px 10px', marginTop: 4, marginBottom: 12, background: '#110d2a', border: '1px solid rgba(124,58,237,0.3)', borderRadius: 8, color: 'white', fontSize: 13, boxSizing: 'border-box' }} />
          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>NÍVEL DE RISCO</label>
          <div style={{ display: 'flex', gap: 6, marginTop: 4, marginBottom: 12 }}>
            {(['low', 'medium', 'high', 'critical'] as RiskLevel[]).map(lvl => (
              <button key={lvl} onClick={() => setEditing({ ...editing, riskLevel: lvl })}
                style={{ flex: 1, padding: '7px 4px', border: 'none', borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer', background: editing.riskLevel === lvl ? LEVEL_COLOR[lvl] : '#110d2a', color: editing.riskLevel === lvl ? 'white' : '#9ca3af' }}>
                {lvl === 'low' ? '🟡 Baixo' : lvl === 'medium' ? '🟠 Médio' : lvl === 'high' ? '🔴 Alto' : '🟣 Crítico'}
              </button>
            ))}
          </div>
          {editing.kind === 'point' && (
            <>
              <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>RAIO: {editing.radius}m</label>
              <input type="range" min={50} max={1000} step={50} value={editing.radius}
                onChange={e => setEditing({ ...editing, radius: parseInt(e.target.value) })}
                style={{ width: '100%', marginTop: 4, marginBottom: 12, accentColor: '#7c3aed' }} />
            </>
          )}
          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>HORAS DE PICO</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, marginBottom: 12 }}>
            {Array.from({ length: 24 }, (_, i) => i).map(h => (
              <button key={h} onClick={() => setEditing({ ...editing, peakHours: editing.peakHours.includes(h) ? editing.peakHours.filter(x => x !== h) : [...editing.peakHours, h] })}
                style={{ width: 32, height: 26, border: 'none', borderRadius: 6, fontSize: 10, cursor: 'pointer', fontWeight: 700, background: editing.peakHours.includes(h) ? '#4f46e5' : '#110d2a', color: editing.peakHours.includes(h) ? 'white' : '#6b7280' }}>
                {h}
              </button>
            ))}
          </div>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={editing.onlyPeak} onChange={e => setEditing({ ...editing, onlyPeak: e.target.checked })} style={{ marginTop: 2, accentColor: '#f59e0b' }} />
            <span style={{ fontSize: 12, color: '#d1d5db', lineHeight: 1.35 }}>
              🕗 Só desviar nestas horas
              <span style={{ display: 'block', fontSize: 11, color: '#9ca3af' }}>
                {editing.onlyPeak ? (editing.peakHours.length ? `A rota só evita esta zona ${hoursLabel(editing.peakHours)}.` : 'Marca pelo menos uma hora acima.') : 'Desligado: a zona é evitada o dia todo.'}
              </span>
            </span>
          </label>
          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>NOTAS (opcional)</label>
          <textarea value={editing.notes} onChange={e => setEditing({ ...editing, notes: e.target.value })} rows={2}
            style={{ width: '100%', padding: '8px 10px', marginTop: 4, marginBottom: 14, background: '#110d2a', border: '1px solid rgba(124,58,237,0.3)', borderRadius: 8, color: 'white', fontSize: 13, resize: 'none', boxSizing: 'border-box' }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => { setEditing(null); setSelVertex(null) }}
              style={{ flex: 1, padding: 11, background: '#110d2a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, color: '#9ca3af', fontSize: 13, cursor: 'pointer' }}>
              Cancelar
            </button>
            <button onClick={saveEdit} disabled={loadingSave || !editing.name}
              style={{ flex: 2, padding: 11, background: '#d97706', border: 'none', borderRadius: 10, color: 'white', fontSize: 14, fontWeight: 700, cursor: 'pointer', opacity: (!editing.name || loadingSave) ? 0.6 : 1 }}>
              {loadingSave ? 'A guardar…' : '✅ Guardar alterações'}
            </button>
          </div>
        </div>
      )}

      {/* Zone configuration panel */}
      {pendingState && (
        <div style={{ background: '#1a1035', border: '1px solid rgba(124,58,237,0.3)', borderRadius: 12, padding: 16, marginTop: 12, flexShrink: 0 }}>
          <h4 style={{ margin: '0 0 12px', fontSize: 14, color: '#c4b5fd' }}>
            {pendingState.type === 'point' ? '📍' : pendingState.type === 'polygon' ? '⬡' : '🛣️'} Nova zona de atenção
          </h4>

          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>NOME</label>
          <input
            value={pendingState.name}
            onChange={e => setPendingState({ ...pendingState, name: e.target.value })}
            placeholder="Ex: Belgard Road Sul"
            style={{ width: '100%', padding: '8px 10px', marginTop: 4, marginBottom: 12, background: '#110d2a', border: '1px solid rgba(124,58,237,0.3)', borderRadius: 8, color: 'white', fontSize: 13, boxSizing: 'border-box' }}
          />

          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>NÍVEL DE RISCO</label>
          <div style={{ display: 'flex', gap: 6, marginTop: 4, marginBottom: 12 }}>
            {(['low', 'medium', 'high', 'critical'] as RiskLevel[]).map(lvl => (
              <button key={lvl} onClick={() => setPendingState({ ...pendingState, riskLevel: lvl })}
                style={{ flex: 1, padding: '7px 4px', border: 'none', borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer', background: pendingState.riskLevel === lvl ? LEVEL_COLOR[lvl] : '#110d2a', color: pendingState.riskLevel === lvl ? 'white' : '#6b7280' }}>
                {lvl === 'low' ? '🟡 Baixo' : lvl === 'medium' ? '🟠 Médio' : lvl === 'high' ? '🔴 Alto' : '🟣 Crítico'}
              </button>
            ))}
          </div>

          {pendingState.type === 'point' && (
            <>
              <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>RAIO: {pendingState.radius}m</label>
              <input type="range" min={50} max={1000} step={50} value={pendingState.radius}
                onChange={e => setPendingState({ ...pendingState, radius: parseInt(e.target.value) })}
                style={{ width: '100%', marginTop: 4, marginBottom: 12, accentColor: '#7c3aed' }} />
            </>
          )}

          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>HORAS DE PICO</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, marginBottom: 12 }}>
            {Array.from({ length: 24 }, (_, i) => i).map(h => (
              <button key={h} onClick={() => togglePeakHour(h)}
                style={{ width: 32, height: 26, border: 'none', borderRadius: 6, fontSize: 10, cursor: 'pointer', fontWeight: 700, background: pendingState.peakHours.includes(h) ? '#4f46e5' : '#110d2a', color: pendingState.peakHours.includes(h) ? '#c7d2fe' : '#6b7280' }}>
                {h}
              </button>
            ))}
          </div>

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={!!pendingState.onlyPeak}
              onChange={e => setPendingState({ ...pendingState, onlyPeak: e.target.checked })}
              style={{ marginTop: 2, accentColor: '#f59e0b' }} />
            <span style={{ fontSize: 12, color: '#d1d5db', lineHeight: 1.35 }}>
              🕗 Só desviar nestas horas
              <span style={{ display: 'block', fontSize: 11, color: '#9ca3af' }}>
                {pendingState.onlyPeak
                  ? (pendingState.peakHours.length ? `A rota só evita esta zona ${hoursLabel(pendingState.peakHours)}.` : 'Marca pelo menos uma hora acima.')
                  : 'Desligado: a zona é evitada o dia todo (recomendado).'}
              </span>
            </span>
          </label>

          <label style={{ fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>NOTAS (opcional)</label>
          <textarea
            value={pendingState.notes}
            onChange={e => setPendingState({ ...pendingState, notes: e.target.value })}
            placeholder="O que acontece aqui, tipo de incidente…"
            rows={2}
            style={{ width: '100%', padding: '8px 10px', marginTop: 4, marginBottom: 14, background: '#110d2a', border: '1px solid rgba(124,58,237,0.3)', borderRadius: 8, color: 'white', fontSize: 13, resize: 'none', boxSizing: 'border-box' }}
          />

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => { setPending(null); setPendingState(null) }}
              style={{ flex: 1, padding: 11, background: '#110d2a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, color: '#9ca3af', fontSize: 13, cursor: 'pointer' }}>
              Cancelar
            </button>
            <button onClick={saveZone} disabled={loadingSave || !pendingState.name}
              style={{ flex: 2, padding: 11, background: '#4f46e5', border: 'none', borderRadius: 10, color: 'white', fontSize: 14, fontWeight: 700, cursor: 'pointer', opacity: (!pendingState.name || loadingSave) ? 0.6 : 1 }}>
              {loadingSave ? 'A guardar…' : '✅ Guardar zona'}
            </button>
          </div>
        </div>
      )}

      <DublinCoverage zones={savedZones} onGo={(lat, lng) => mapRef.current?.flyTo({ center: [lng, lat], zoom: 14 })} />

      {/* Saved zones list */}
      <div style={{ marginTop: 16, flex: 1 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: '#c4b5fd', marginBottom: 8 }}>
          ZONAS GUARDADAS ({savedZones.length})
        </p>
        {savedZones.length === 0 ? (
          <p style={{ fontSize: 13, color: '#6b7280', textAlign: 'center', padding: 20 }}>Nenhuma zona criada ainda</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {savedZones.map(z => (
              <div key={z.zoneId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: '#110d2a', borderRadius: 10, border: '1px solid rgba(124,58,237,0.15)' }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: LEVEL_COLOR[z.riskLevel], flexShrink: 0 }} />
                <span style={{ flex: 1, fontSize: 13, color: '#d1d5db' }}>{z.areaName}</span>
                <span style={{ fontSize: 10, color: '#9ca3af', background: '#1a1035', padding: '2px 6px', borderRadius: 6 }}>{z.zoneType}</span>
                {(isSuperAdmin || canEditZone(z, currentUid, isSuperAdmin)) && z.peakHours.length > 0 ? (
                  <button onClick={() => toggleOnlyPeak(z)}
                    title={z.blockOnlyInPeakHours ? `Só bloqueia ${hoursLabel(z.peakHours)} — toca para bloquear o dia todo` : 'Bloqueia o dia todo — toca para bloquear só nas horas de pico'}
                    style={{ background: z.blockOnlyInPeakHours ? 'rgba(245,158,11,0.15)' : 'transparent', border: `1px solid ${z.blockOnlyInPeakHours ? 'rgba(245,158,11,0.4)' : 'rgba(255,255,255,0.1)'}`, borderRadius: 6, padding: '2px 6px', color: z.blockOnlyInPeakHours ? '#fbbf24' : '#6b7280', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>
                    {z.blockOnlyInPeakHours ? `🕗 ${hoursLabel(z.peakHours)}` : '24h'}
                  </button>
                ) : z.blockOnlyInPeakHours ? (
                  <span style={{ fontSize: 10, color: '#fbbf24' }}>🕗 {hoursLabel(z.peakHours)}</span>
                ) : null}
                <span style={{ fontSize: 10, fontWeight: 700, color: LEVEL_COLOR[z.riskLevel] }}>{z.riskLevel}</span>
                {(isSuperAdmin || canEditZone(z, currentUid, isSuperAdmin)) && (
                  <button onClick={() => startEdit(z)} title="Editar pontos, nível e horas"
                    style={{ background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 6, padding: '3px 8px', color: '#fbbf24', fontSize: 11, cursor: 'pointer' }}>
                    ✏️
                  </button>
                )}
                {(isSuperAdmin || canEditZone(z, currentUid, isSuperAdmin)) ? (
                  <button onClick={() => deleteZone(z)}
                    style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 6, padding: '3px 8px', color: '#f87171', fontSize: 11, cursor: 'pointer' }}>
                    🗑️
                  </button>
                ) : (
                  <span style={{ fontSize: 10, color: '#6b7280', padding: '3px 6px' }} title="Apenas o criador pode apagar nas primeiras 48h">🔒</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
