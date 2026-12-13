// src/components/Map/MapView.tsx
'use client'
// Suppress debug logs in production (identified 65 console calls in codebase)
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'production') {
  const noop = () => {}
  console.log = noop
  console.warn = noop
}
import { paisAtual, idiomaPesquisa, atualizarPais } from '@/lib/pais'
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { isVoiceMuted } from '@/lib/voicePref'
import Map, { Source, Layer, Marker } from 'react-map-gl/mapbox'
import type { MapRef } from 'react-map-gl/mapbox'
import 'mapbox-gl/dist/mapbox-gl.css'
import { useStore } from '@/lib/store'
import { nextReportOnRoute, nextReportAheadFree } from '@/lib/navigation/reportAhead'
import { frequentPlaces } from '@/lib/navigation/habits'
import { normalizeEircode, lookupEircode } from '@/lib/eircode'
import { diag, diagOn, onDiagChange } from '@/lib/diagnostics'
import { subscribeToIncidents, subscribeToGlobalPresence, reportIncident, voteIncident } from '@/lib/firestore'
import { INCIDENT_TYPES as QUICK_REPORT_TYPES, REPORT_MENU_TYPES } from '@/data/incidentTypes'
import ReportIcon, { reportIconSvg } from '@/components/Report/ReportIcon'
import ReportPromptCard from '@/components/Report/ReportPromptCard'
import { isReportActive, MAX_TTL_MIN, reportAppliesToDirection } from '@/lib/reportRules'
import { sentidoAtual } from '@/lib/reportHeading'
import { isNight } from '@/lib/sun'
import { resolverDestino, variantesMorada } from '@/lib/sharedDestination'
import { findMapsUrl } from '@/lib/mapsLink'
import { useLang } from '@/contexts/LangContext'
import { useTheme } from '@/contexts/ThemeContext'
import { Incident, IncidentType } from '@/types'
import { tx, idiomaAtual } from '@/lib/idioma'
import { ref, onValue } from 'firebase/database'
import { rtdb, db } from '@/lib/firebase'
import { collection, onSnapshot, query, orderBy, getDocs, where } from 'firebase/firestore'
import LocationBottomSheet, { TappedLocation } from './LocationBottomSheet'
import TransportModeSelector, { ModeKey, getSavedMode, getProfileForMode, ZoneHit } from './TransportModeSelector'
import MapSearchBar from './MapSearchBar'
import NavigationScreen from '@/components/Navigation/NavigationScreen'
import { ALL_ZONES, getRiskLevelActual, circleToPolygon, PERM_ZONE_COLORS, COUNTRY_FLAG, CITY_LABEL, PermanentZone } from '@/lib/permanentZones'
import toast from 'react-hot-toast'
import { findSafeRoute } from '@/lib/navigation/routing'
import { loadAvoidZones, primeZoneCache } from '@/lib/navigation/zoneSource'
import { lerpAngle } from '@/lib/navigation/geo'
import { avancar, velocidadeSim } from '@/lib/navigation/simulador'
import { useNavigationCore, guard } from '@/components/Navigation/useNavigationCore'
import SafeBoundary from '@/components/SafeBoundary'
import UserPuck from './UserPuck'
import BotaoOnline from './BotaoOnline'
import { formatDistance } from '@/lib/navigation/instructions'
import { navZoom, navPitch, zoomPorVelocidade, numeroDaPorta } from '@/lib/navigation/cameraZoom'
import { aplicarVisualGoogle, paleta } from '@/lib/googleLook'
import { carregarParceiros } from '@/lib/ads'
import { moradasDe, anuncioPerto, PartnerDoc } from '@/lib/partners'
import { SponsoredPins, SponsorCard, PostDeliveryAd } from '@/components/Ads/SponsoredAds'
import { useMostraAnuncios } from '@/hooks/useMostraAnuncios'

const DUBLIN_LNG = -6.2603
const DUBLIN_LAT = 53.3498

// Ícones dos reports no mapa: cria a imagem quando o mapa a pede (também depois de trocar o estilo)
function registarIconesReport(map: any) {
  if (!map || map.__zivoIcons) return
  map.__zivoIcons = true
  const pedidos = new Set<string>()
  const adicionar = (id: string) => {
    if (!id.startsWith('rep-') || pedidos.has(id)) return
    pedidos.add(id)
    const img = new Image(96, 96)
    img.onload = () => {
      try { if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 }) } catch {}
      pedidos.delete(id)
    }
    img.onerror = () => pedidos.delete(id)
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(reportIconSvg(id.slice(4), 96))
  }
  map.on('styleimagemissing', (ev: any) => adicionar(String(ev.id)))
}

// Cor/nome dos reports a partir da lista única de tipos (src/data/incidentTypes.ts)
const incColor = (k: string) => QUICK_REPORT_TYPES.find(x => x.id === k)?.color ?? ({ robbery: '#dc2626', aggression: '#b91c1c' } as any)[k] ?? '#6b7280'
const incLabel = (k: string) => QUICK_REPORT_TYPES.find(x => x.id === k)?.label ?? (k === 'robbery' || k === 'aggression' ? tx(k) : tx('mapa.incidente'))

// "há 5 minutos" no idioma atual (antes: date-fns só em inglês)
function tempoAtras(d: Date, lang: string): string {
  const s = Math.round((d.getTime() - Date.now()) / 1000)
  const abs = Math.abs(s)
  const [v, u]: [number, Intl.RelativeTimeFormatUnit] = abs < 60 ? [s, 'second'] : abs < 3600 ? [Math.round(s / 60), 'minute'] : abs < 86400 ? [Math.round(s / 3600), 'hour'] : [Math.round(s / 86400), 'day']
  try { return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(v, u) } catch { return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(v, u) }
}
// voz do aviso de report: idioma atual (antes fixo em pt-BR)
const VOZ_LANG: Record<string, string> = { en: 'en-IE', pt: 'pt-BR', es: 'es-ES', pl: 'pl-PL', ro: 'ro-RO', hi: 'hi-IN', ar: 'ar-SA', yo: 'yo-NG', bn: 'bn-IN' }
// idiomas que a Mapbox devolve nas moradas; yo/bn → inglês
const MAPBOX_LANGS = ['en', 'es', 'pl', 'ro', 'pt', 'ar', 'hi']

export interface RiskZone {
  id: string; name: string; level: 'high' | 'medium' | 'low'; type: string; description?: string
  polygon: [number, number][]
}

interface WeatherData { icon: string; description: string; temp: number; windKph: number }
const WEATHER_ICONS: Record<string, string> = {
  Clear: '☀️', Clouds: '⛅', Rain: '🌧️', Drizzle: '🌦️',
  Thunderstorm: '⛈️', Snow: '❄️', Mist: '🌫️', Fog: '🌫️', Haze: '🌫️',
}

// Hardcoded zones cleared — map is clean by default.
// All zones come from Firestore (created via Admin ZoneEditor).
export const RISK_ZONES: RiskZone[] = []

function metersBetweenLocal(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000
  const dLat = (b.lat - a.lat) * Math.PI / 180
  const dLng = (b.lng - a.lng) * Math.PI / 180
  const aa = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa))
}

function bearingBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLng = (b.lng - a.lng) * Math.PI / 180
  const lat1 = a.lat * Math.PI / 180
  const lat2 = b.lat * Math.PI / 180
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360
}

const ZONE_COLORS = {
  high: { fill: '#ef4444', stroke: '#dc2626' },
  medium: { fill: '#f97316', stroke: '#ea580c' },
  low: { fill: '#eab308', stroke: '#ca8a04' },
}

const CAT_COLORS: Record<string, string> = {
  restaurant: '#FF5722', fuel: '#607D8B', supermarket: '#4CAF50',
  cafe: '#795548', hospital: '#F44336', mechanic: '#2196F3',
}

const zonesGeoJSON = {
  type: 'FeatureCollection' as const,
  features: RISK_ZONES.map(zone => ({
    type: 'Feature' as const,
    properties: { id: zone.id, name: zone.name, level: zone.level, type: zone.type, description: zone.description ?? '' },
    geometry: { type: 'Polygon' as const, coordinates: [zone.polygon.map(([lat, lng]) => [lng, lat])] },
  })),
}

// ─── Camera constants — tune here if rider position needs adjustment ──────────
const NAV_ZOOM    = 17.0  // zoom inicial da navegação (parado) — igual ao Google: vê as ruas à volta
const NAV_PITCH   = 48    // inclinação como o Google Maps: vê a rua à frente sem chegar ao horizonte
const NAV_RIDER_Y = 0.80  // seta no terço de baixo do ecrã (0=topo, 1=base) — mais rua à frente
const NAV_ZOOM_BIAS_KEY = 'zivo_nav_zoom_bias'

// ---- Navigation helpers ----

const calcularZoomPorVelocidade = zoomPorVelocidade

// Ajuste de zoom escolhido pelo rider (pinça + "re-centralizar") — fica guardado no aparelho
function lerZoomBias(): number {
  try {
    // v5: zoom base mais afastado (29 nov 2026, vídeo vs Google) — zera o ajuste antigo para o novo padrão valer
    if (localStorage.getItem('zivo_nav_zoom_bias_v') !== '5') {
      localStorage.removeItem(NAV_ZOOM_BIAS_KEY); localStorage.setItem('zivo_nav_zoom_bias_v', '5')
    }
    const v = Number(localStorage.getItem(NAV_ZOOM_BIAS_KEY))
    return Number.isFinite(v) ? Math.max(-1.5, Math.min(1, v)) : 0
  } catch { return 0 }
}
function gravarZoomBias(v: number) {
  try { localStorage.setItem(NAV_ZOOM_BIAS_KEY, String(Math.round(v * 100) / 100)) } catch {}
}

// Seta no terço de baixo: em vez de deslocar o centro à mão (errava com inclinação 3D e zoom
// afastado — a seta fugia para baixo da tela), dizemos ao Mapbox para reservar espaço em cima.
// O ponto do rider fica exatamente em NAV_RIDER_Y da altura, em qualquer zoom/inclinação.
function navPadding() {
  const H = typeof window !== 'undefined' ? window.innerHeight : 844
  return { top: Math.round(H * (2 * NAV_RIDER_Y - 1)), bottom: 0, left: 0, right: 0 }
}
const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 }

// Haversine distance between two {lat,lng} points — returns metres
function haversineDist(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000
  const dLat = (b.lat - a.lat) * Math.PI / 180
  const dLng = (b.lng - a.lng) * Math.PI / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.asin(Math.sqrt(s))
}

// Smooth heading with circular mean to avoid 359→1 jumps
function smoothHeading(history: number[], newHeading: number): number {
  history.push(newHeading)
  if (history.length > 5) history.shift()
  const sin = history.reduce((s, h) => s + Math.sin(h * Math.PI / 180), 0) / history.length
  const cos = history.reduce((c, h) => c + Math.cos(h * Math.PI / 180), 0) / history.length
  return (Math.atan2(sin, cos) * 180 / Math.PI + 360) % 360
}

function buildCongestionGeoJSON(coords: [number, number][], congestion: string[]): any {
  if (congestion.length === 0 || coords.length < 2) {
    return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { congestion: 'unknown' }, geometry: { type: 'LineString', coordinates: coords } }] }
  }
  const features: any[] = []
  let start = 0
  let level = congestion[0] || 'unknown'
  for (let i = 1; i < congestion.length; i++) {
    const next = congestion[i] || 'unknown'
    if (next !== level) {
      features.push({ type: 'Feature', properties: { congestion: level }, geometry: { type: 'LineString', coordinates: coords.slice(start, i + 1) } })
      start = i
      level = next
    }
  }
  features.push({ type: 'Feature', properties: { congestion: level }, geometry: { type: 'LineString', coordinates: coords.slice(start) } })
  return { type: 'FeatureCollection', features }
}

function distMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000
  const dLat = (b.lat - a.lat) * Math.PI / 180
  const dLng = (b.lng - a.lng) * Math.PI / 180
  const aa = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa))
}

function distToSegment(p: { lat: number; lng: number }, a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dx = b.lng - a.lng, dy = b.lat - a.lat
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return distMeters(p, a)
  const t = Math.max(0, Math.min(1, ((p.lng - a.lng) * dx + (p.lat - a.lat) * dy) / len2))
  return distMeters(p, { lat: a.lat + t * dy, lng: a.lng + t * dx })
}

function distToRouteMeters(pos: { lat: number; lng: number }, coords: [number, number][]): number {
  let min = Infinity
  for (let i = 0; i < coords.length - 1; i++) {
    const d = distToSegment(pos, { lat: coords[i][1], lng: coords[i][0] }, { lat: coords[i + 1][1], lng: coords[i + 1][0] })
    if (d < min) min = d
  }
  return min
}

function pointInPolygon(lat: number, lng: number, polygon: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ilat, ilng] = polygon[i], [jlat, jlng] = polygon[j]
    if ((ilng > lng) !== (jlng > lng) && lat < ((jlat - ilat) * (lng - ilng)) / (jlng - ilng) + ilat) inside = !inside
  }
  return inside
}

function polygonCentroid(polygon: [number, number][]): { lat: number; lng: number } {
  return {
    lat: polygon.reduce((s, p) => s + p[0], 0) / polygon.length,
    lng: polygon.reduce((s, p) => s + p[1], 0) / polygon.length,
  }
}

function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const t = text.trim()
  // "53.3436, -6.4122" or "53.3436,-6.4122"
  const simple = t.match(/^(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)$/)
  if (simple) {
    const lat = parseFloat(simple[1]), lng = parseFloat(simple[2])
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return { lat, lng }
  }
  // "53.3436° N, 6.4122° W"
  const dms = t.match(/(\d+\.?\d*)[°\s]+([NS])[,\s]+(\d+\.?\d*)[°\s]+([WE])/i)
  if (dms) {
    let lat = parseFloat(dms[1]), lng = parseFloat(dms[3])
    if (dms[2].toUpperCase() === 'S') lat = -lat
    if (dms[4].toUpperCase() === 'W') lng = -lng
    return { lat, lng }
  }
  return null
}

function getSearchIcon(featureType: string): string {
  if (featureType === 'poi') return '🏢'
  if (featureType === 'address') return '📍'
  if (featureType === 'street') return '🛣️'
  if (featureType === 'neighborhood' || featureType === 'place') return '🏙️'
  return '📍'
}

async function geocodeAddress(text: string, proximity: { lat: number; lng: number } | null): Promise<any> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  const encoded = encodeURIComponent(text)
  const prox = proximity ? `&proximity=${proximity.lng},${proximity.lat}` : ''
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encoded}.json?access_token=${token}&country=${paisAtual()}${prox}`
  const res = await fetch(url)
  const data = await res.json()
  return data.features?.[0] ?? null
}

async function reverseGeocode(lat: number, lng: number): Promise<{ address?: string; name?: string }> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${token}&language=${MAPBOX_LANGS.includes(idiomaAtual()) ? idiomaAtual() : 'en'}&types=address,neighborhood,locality,place`
  try {
    const res = await fetch(url)
    const data = await res.json()
    const feat = data.features?.[0]
    if (!feat) return {}
    return { name: feat.text, address: feat.place_name }
  } catch {
    return {}
  }
}

// ----

interface GroupMemberLocation { userId: string; name: string; lat: number; lng: number }
interface EmergencyData { lat: number; lng: number; userName: string; timestamp: number }
interface Props {
  groupMembers?: GroupMemberLocation[]
  currentUserId?: string
  groupId?: string
  onPanelChange?: (isOpen: boolean) => void
  followUserId?: string
  onFollowChange?: (uid: string | null) => void
  requestNavTo?: { lat: number; lng: number } | null
  onNavRequested?: () => void
  onNavigationChange?: (navigating: boolean) => void
  searchCategory?: { key: string; label: string; icon: string; query: string } | null
  /** parceiros escolhidos no ecrã Parceiros: só estes aparecem no mapa (null = todos) */
  partnerIds?: string[] | null
  /** abre o ecrã Parceiros (a partir do anúncio patrocinado) */
  onOpenPartners?: () => void
  onSOS?: () => void
  onModeSelectorChange?: (isOpen: boolean) => void
  workMode?: boolean
  onReport?: () => void
  onCategorySearching?: (loading: boolean) => void
  /** 12/12: fechar a lista de resultados fecha também o filtro (chip) lá em cima e os pinos */
  onCloseCategory?: () => void
  controlsTopOffset?: number
  externalReportOpen?: boolean
  isActive?: boolean
}

// GeoJSON estável por geometria: o <Source> reenvia os dados ao mapa sempre que recebe um
// objeto novo, então criar `{ type: 'Feature', ... }` dentro do JSX custava um envio por render.
const featureCache = new WeakMap<object, any>()
function asFeature(geometry: any) {
  if (!geometry || typeof geometry !== 'object') return { type: 'Feature', geometry, properties: {} }
  let f = featureCache.get(geometry)
  if (!f) { f = { type: 'Feature', geometry, properties: {} }; featureCache.set(geometry, f) }
  return f
}

// Nível de zoom a partir do qual as zonas aparecem como ÁREA (polígono). Mais afastado que isso,
// aparecem só como pontos. Antes era 13 (bem perto); 10 mostra as áreas de quase toda a cidade.
const ZONE_AREA_MIN_ZOOM = 10

// Lista vazia ESTÁVEL: um `= []` no parâmetro cria um array novo a cada render, o que fazia o
// efeito dos "riders próximos" rodar em loop infinito (aviso "Maximum update depth exceeded").
const EMPTY_MEMBERS: GroupMemberLocation[] = []

function RiderPin({ name, isEmergency = false }: { name: string; isEmergency?: boolean }) {
  const ring = isEmergency ? '#dc3545' : '#f59e0b'
  return (
    <div style={{ position: 'relative', textAlign: 'center', width: 52, userSelect: 'none', pointerEvents: 'none' }}>
      <div style={{
        width: 40, height: 40, borderRadius: '50%',
        background: 'linear-gradient(145deg, #b0c4de, #4a6a8a)',
        margin: '0 auto',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: `2px solid ${ring}`,
        boxShadow: `0 0 10px ${ring}60, 0 4px 12px rgba(0,0,0,0.5)`,
      }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M12 2L3 7v5c0 5.25 3.75 10.15 9 11.35C17.25 22.15 21 17.25 21 12V7L12 2z"
            fill="#1a2a4a" stroke={ring} strokeWidth="1.5"/>
          <line x1="11" y1="5" x2="13" y2="19" stroke={ring} strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </div>
      <div style={{
        width: 0, height: 0,
        borderLeft: '7px solid transparent', borderRight: '7px solid transparent',
        borderTop: '10px solid #4a6a8a',
        margin: '-2px auto 0',
      }} />
      <div style={{
        width: 18, height: 6, borderRadius: '50%',
        background: ring,
        margin: '0 auto',
        boxShadow: `0 0 8px ${ring}, 0 0 16px ${ring}80`,
        animation: isEmergency ? 'pulseAmbarFast 0.5s ease-in-out infinite' : 'pulseAmbar 2s ease-in-out infinite',
      }} />
      <div style={{
        fontSize: 9, color: 'white', fontWeight: 700,
        background: 'rgba(10,14,26,0.9)',
        border: `1px solid ${ring}`,
        borderRadius: 4, padding: '1px 5px', marginTop: 2,
        whiteSpace: 'nowrap', display: 'inline-block',
      }}>{name}</div>
    </div>
  )
}

export default function MapView({ groupMembers = EMPTY_MEMBERS, currentUserId, groupId, onPanelChange, followUserId, onFollowChange, requestNavTo, onNavRequested, onNavigationChange, searchCategory = null, partnerIds = null, onOpenPartners, onSOS, onModeSelectorChange, workMode = false, onReport, onCategorySearching, onCloseCategory, controlsTopOffset = 12, externalReportOpen = false, isActive = true }: Props) {
  const { t, lang } = useLang()
  const { theme } = useTheme()
  const mapUser = useStore((s) => s.user)
  const mapRef = useRef<MapRef>(null)
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null)
  const [selectedZone, setSelectedZone] = useState<RiskZone | null>(null)
  const [timeFilter, setTimeFilter] = useState<6 | 12 | 24>(24)
  const [showHeatmap, setShowHeatmap] = useState(false)
  const [showZones, setShowZones] = useState(() => {
    if (typeof window === 'undefined') return true
    const saved = localStorage.getItem('showZones')
    return saved === null ? true : JSON.parse(saved)
  })
  const [firestoreZones, setFirestoreZones] = useState<any[]>([])
  const [legendCollapsed, setLegendCollapsed] = useState(true)
  const [autoFollow, setAutoFollow] = useState(true)
  const [emergencies, setEmergencies] = useState<Record<string, EmergencyData>>({})
  const autoFollowRef = useRef(true)
  const firstFixRef = useRef(false)
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Toque longo (≈0,6 s) no mapa = "navegar até aqui". Toque curto só fecha painéis.
  const longPressRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; fired: boolean }>({ timer: null, x: 0, y: 0, fired: false })
  const zoneTapPointRef = useRef<{ lat: number; lng: number } | null>(null)
  const tapHintShownRef = useRef(false)
  // último lugar com nome escolhido (para o app aprender os destinos frequentes)
  const lastPlaceRef = useRef<{ lat: number; lng: number; name: string } | null>(null)
  const [weather, setWeather] = useState<WeatherData | null>(null)
  const [weatherFading, setWeatherFading] = useState(false)
  const weatherFetchedRef = useRef(false)
  const [globalRiders, setGlobalRiders] = useState<Array<{ userId: string; userName: string; lat: number; lng: number; lastUpdated: number }>>([])
  const [nearbyNavRiders, setNearbyNavRiders] = useState<Array<{ userId: string; lat: number; lng: number }>>([])
  const prevFollowPosRef = useRef<{ lat: number; lng: number } | null>(null)

  // Bottom sheet + mode selector
  const [tappedLocation, setTappedLocation] = useState<TappedLocation | null>(null)
  const [pendingNavDest, setPendingNavDest] = useState<{ lat: number; lng: number } | null>(null)
  const [showModeSelector, setShowModeSelector] = useState(false)
  // 08/12: partida escolhida no mapa (como no Google Maps) → "Simular" a navegação A → B
  const [partida, setPartida] = useState<{ lat: number; lng: number } | null>(null)
  // 09/12: como no Google Maps — escolher De/Para pela pesquisa ou no mapa (pino fixo no centro + Ok)
  const [partidaNome, setPartidaNome] = useState<string | null>(null)
  const [seletorPonto, setSeletorPonto] = useState<null | 'de' | 'para'>(null)
  const [escolhendoNoMapa, setEscolhendoNoMapa] = useState<null | 'de' | 'para'>(null)
  const escolhendoPartida = escolhendoNoMapa !== null
  const pinoCentroRef = useRef<HTMLDivElement>(null)
  const [, setNomeTick] = useState(0) // redesenha o painel quando chega o nome da rua do destino
  const [simVel, setSimVel] = useState(1)

  // Navigation
  const [isNavigating, setIsNavigating] = useState(false)
  const [navDest, setNavDest] = useState<{ lat: number; lng: number } | null>(null)
  const [routeProfile, setRouteProfile] = useState<string>(() => getProfileForMode(getSavedMode()))
  const [navModeKey, setNavModeKey] = useState<string>(getSavedMode)
  const [navBearing, setNavBearing] = useState(0)
  const [northLocked, setNorthLocked] = useState(false)
  const [navTotalDist, setNavTotalDist] = useState(0)
  const [navDestName, setNavDestName] = useState<string | null>(null)
  // anúncios do plano Free (pin patrocinado e cartão no fim da entrega)
  const anuncios = useMostraAnuncios()
  const [sponsorSel, setSponsorSel] = useState<PartnerDoc | null>(null)
  const [posEntrega, setPosEntrega] = useState<PartnerDoc | null>(null)
  const [arrivalMin, setArrivalMin] = useState(false)
  const [navSpeed, setNavSpeed] = useState(0)
  const [heading, setHeading] = useState(0)
  const [compassActive, setCompassActive] = useState(false)
  const speedPrevRef = useRef<{ lat: number; lng: number; time: number } | null>(null)
  const handleOrientationRef = useRef<((e: Event) => void) | null>(null)
  const compassFiredAbsoluteRef = useRef(false)
  const [showCategorySheet, setShowCategorySheet] = useState(false)
  const [altRoutes, setAltRoutes] = useState<any[]>([])
  const [selectedAltIdx, setSelectedAltIdx] = useState(0)
  const [showTraffic, setShowTraffic] = useState(() => {
    if (typeof window === 'undefined') return false
    return localStorage.getItem('showTraffic') === 'true'
  })
  const [showTrafficLegend, setShowTrafficLegend] = useState(true)
  const [navMapFree, setNavMapFree] = useState(false)
  const [showReCenter, setShowReCenter] = useState(false)
  const [mapBearing, setMapBearing] = useState(0)
  const [showQuickReport, setShowQuickReport] = useState(false)
  const [quickReporting, setQuickReporting] = useState(false)
  // Frozen position captured at the moment the report button is pressed
  const [frozenReportPos, setFrozenReportPos] = useState<{ lat: number; lng: number; timestamp: number; heading: number; speed: number } | null>(null)
  const [toastNav, setToastNav] = useState<string | null>(null)
  const [showSearchArea, setShowSearchArea] = useState(false)
  const [currentZoom, setCurrentZoom] = useState(14)
  const [categoryPins, setCategoryPins] = useState<Array<{ lat: number; lng: number; name: string; category: string; icon: string; catKey: string; address?: string }>>([])
  const categoryReqRef = useRef(0)
  const [categorySearchLoading, setCategorySearchLoading] = useState(false)
  const [showZonesModal, setShowZonesModal] = useState(false)
  const [selectedPermZone, setSelectedPermZone] = useState<PermanentZone | null>(null)
  const [currentHour, setCurrentHour] = useState(() => new Date().getHours())
  const [safeRouteData, setSafeRouteData] = useState<any | null>(null)
  // a navegação começou pela rota segura do seletor? (para mostrar logo "rota mais rápida")
  const iniciouSeguraRef = useRef(false)
  // pré-visualização: rota segura ou a rápida/alternativa escolhida (o mapa mostra a escolhida por cima)
  const [previewChoice, setPreviewChoice] = useState<'safe' | 'fast'>('safe')
  const [rotasInfo, setRotasInfo] = useState<{ comZona: boolean; trechos: [number, number][][] }[]>([])  // 13/12: por alternativa do preview
  const rotasComZona = rotasInfo.map(r => r.comZona)
  const [nearbyIncident, setNearbyIncident] = useState<Incident | null>(null)
  const alertedIncidentIdsRef = useRef<Set<string>>(new Set())
  // 'ahead' = aviso antes de chegar (com distância); 'passed' = já passou, pergunta se ainda está
  const [incidentPhase, setIncidentPhase] = useState<'ahead' | 'passed'>('ahead')
  const [incidentDist, setIncidentDist] = useState<number | null>(null)
  const incidentAlongRef = useRef<number | null>(null)
  const incidentPassTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevExternalReportRef = useRef(false)
  const prevSelectedPermZoneRef = useRef<typeof selectedPermZone>(null)

  // Nav alternative routes (preserved across mode-selector close)
  const [navAltRoutes, setNavAltRoutes] = useState<any[]>([])
  const [navRouteIdx, setNavRouteIdx] = useState(0)
  const [showNavAlts, setShowNavAlts] = useState(false)

  // Fast ref — avoids stale closure in RAF/callbacks needing to know nav state
  const navegandoRef = useRef(false)
  // Immediate ref — set synchronously on first touch so RAF stops easeTo before React re-renders
  const navMapFreeRef = useRef(false)

  // RAF smooth-animation refs (replace dead reckoning)
  const posAtualRef = useRef({ lat: 0, lng: 0 })
  const posAlvoRef = useRef({ lat: 0, lng: 0 })
  const headingAtualRef = useRef(0)
  const rafIdRef = useRef<number | null>(null)
  const lastRafTsRef = useRef(0)
  const lastSetPosRef = useRef({ lat: 0, lng: 0 })
  const rafNavStateRef = useRef({ isNavigating: false, navMapFree: false, navBearing: 0, northLocked: false, compassActive: false, heading: 0, navSpeed: 0 })
  const headingHistoryRef = useRef<number[]>([])
  const altRoutesRef = useRef<any[]>([])
  const selectedAltIdxRef = useRef(0)
  // Timer ref for snap animations (re-center / route switch / nav start).
  // Stored so any new gesture can cancel it before it fires navMapFreeRef = false.
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // True while a resumeFollow() snap is in progress — prevents the button-tap touch event
  // from bubbling to the map and accidentally cancelling the snap timer it just started.
  const snapFromResumeRef = useRef(false)

  const zoomAtualRef = useRef(NAV_ZOOM)
  const pitchAtualRef = useRef(NAV_PITCH)   // inclinação atual (baixa perto das viragens)
  const zoomBiasRef = useRef(0)
  const maneuverRef = useRef<{ type: string | null; modifier: string | null }>({ type: null, modifier: null })
  const pendingNavDestRef = useRef<{ lat: number; lng: number } | null>(null)
  const partnerIdsRef = useRef<string[] | null>(null)
  const enquadrarPreviewRef = useRef<((l: [number, number][][], d?: number) => void) | null>(null)
  const modeSelectorAbertoRef = useRef(false)
  const compassInfoRef = useRef<{ t: number; acc: number | null }>({ t: 0, acc: null })
  const userPinchedRef = useRef(false)
  useEffect(() => { zoomBiasRef.current = lerZoomBias() }, [])

  // Search
  const [showSearch, setShowSearch] = useState(false)
  const [searchText, setSearchText] = useState('')
  const searchTextRef = useRef(searchText)
  searchTextRef.current = searchText
  const [searchSuggestions, setSearchSuggestions] = useState<any[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [navError, setNavError] = useState<string | null>(null)
  const sessionTokenRef = useRef('')


  // Sync mutable refs so closures always see latest values
  altRoutesRef.current = altRoutes
  // Keep rafNavStateRef current so the RAF loop reads live values without stale closures
  rafNavStateRef.current = { isNavigating, navMapFree, navBearing, northLocked, compassActive, heading, navSpeed }
  navegandoRef.current = isNavigating
  selectedAltIdxRef.current = selectedAltIdx

  const incidents = useStore((s) => s.incidents)
  const setIncidents = useStore((s) => s.setIncidents)
  const currentLocation = useStore((s) => s.currentLocation)
  const currentFix = useStore((s) => s.currentFix)
  const simulando = useStore((s) => s.simulando)

  // ── Motor de navegação isolado (src/components/Navigation/useNavigationCore.ts) ──
  const {
    routeGeoJSON, routeCongestion, navSteps, currentStepIdx, distToNext, remainingDist, remainingSec, navEta,
    riskOnRoute, activeRouteZones, isRecalculating, hasArrived, routeTrim, nextGap, zoneAlert, zoneSpeech, altList, speedLimit, safeAlt, destZone, modoRota, setModoRota,
    trackerRef, progressRef,
    applyRoute, beginSession, resetNav, updateRiskForRoute, setActiveRouteZones, setHasArrived, switchToSafeRoute, switchToFastRoute, switchToAlt,
  } = useNavigationCore({
    isNavigating, currentFix, navDest, routeProfile,
    onBearing: setNavBearing,
    onArrived: () => mapRef.current?.easeTo({ pitch: 0, bearing: 0, duration: 600, easing: (t: number) => t }),
  })

  // ── 08/12: simulação A → B ─────────────────────────────────────────────────────────────
  // O simulador faz de GPS: a cada segundo avança pela rota ATIVA da navegação (segue
  // recálculos). O GPS real fica em pausa (useGeolocation) e nada é publicado/aprendido.
  const escolhendoPartidaRef = useRef(false)
  escolhendoPartidaRef.current = escolhendoPartida
  // nome do destino do painel de rotas (o mesmo critério do início da navegação)
  const nomeDestinoPainel = (() => {
    const d = pendingNavDest
    if (!d) return null
    const lp = lastPlaceRef.current
    if (lp && Math.abs(lp.lat - d.lat) < 0.0008 && Math.abs(lp.lng - d.lng) < 0.0012) return lp.name
    return tx('mapa.pontoNoMapa')
  })()
  const simRotaRef = useRef<any>(null)
  simRotaRef.current = routeGeoJSON
  const simIniciadaRef = useRef(false)
  const pararSimulacao = useCallback(() => {
    const st = useStore.getState()
    if (!st.simulando) return
    simIniciadaRef.current = false
    st.setSimulando(false)
    diag('sim-fim', {})
    // volta já à posição real (sem esperar pelo próximo fix do GPS)
    try {
      navigator.geolocation?.getCurrentPosition(
        (pos) => useStore.getState().setCurrentFix({
          lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null,
          heading: pos.coords.heading ?? null, speed: pos.coords.speed ?? null, time: Date.now(),
        }),
        () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 8000 },
      )
    } catch { /* sem GPS: fica a última posição até ao próximo fix */ }
  }, [])
  useEffect(() => {
    if (!simulando) return
    if (isNavigating) { simIniciadaRef.current = true; return }
    // a navegação acabou (chegou / cancelou) → desliga a simulação
    if (simIniciadaRef.current) { pararSimulacao(); return }
    // a navegação não chegou a começar (ex.: rota não encontrada) → não deixar o GPS congelado
    const t = setTimeout(() => { if (!simIniciadaRef.current) pararSimulacao() }, 4000)
    return () => clearTimeout(t)
  }, [simulando, isNavigating, pararSimulacao])
  useEffect(() => {
    if (!simulando || !isNavigating) return
    const t = setInterval(() => {
      try {
        const st = useStore.getState()
        const coords = simRotaRef.current?.coordinates
        const cur = st.currentFix
        if (!coords || coords.length < 2 || !cur) return
        const v = velocidadeSim(routeProfile) * simVel
        const r = avancar(coords, [cur.lng, cur.lat], v)
        st.setCurrentFix({ lat: r.p[1], lng: r.p[0], accuracy: 5, heading: r.rumo, speed: r.fim ? 0 : v, time: Date.now() })
      } catch (e) { console.error('[sim]', e) }
    }, 1000)
    return () => clearInterval(t)
  }, [simulando, isNavigating, routeProfile, simVel])
  // segurança: ao sair do mapa a simulação nunca fica ligada
  useEffect(() => () => { if (useStore.getState().simulando) useStore.getState().setSimulando(false) }, [])

  // Mapa de dia / de noite automático, como o Google Maps (escuro de madrugada e à noite,
  // rota azul néon; clareia quando o sol nasce). Revê a cada minuto pela altura do sol.
  // 08/12 (Maurício): o rider pode escolher — Auto (pelo sol), sempre Claro ou sempre Escuro.
  const [temaMapa, setTemaMapa] = useState<'auto' | 'claro' | 'escuro'>(() => {
    try { const v = localStorage.getItem('zivo-tema-mapa'); if (v === 'claro' || v === 'escuro') return v } catch {}
    return 'auto'
  })
  const trocarTemaMapa = () => setTemaMapa(t => {
    const n = t === 'auto' ? 'claro' : t === 'claro' ? 'escuro' : 'auto'
    try { localStorage.setItem('zivo-tema-mapa', n) } catch {}
    return n
  })
  const [noiteSol, setMapaNoite] = useState(() => isNight(new Date(), currentLocation?.lat ?? 53.35, currentLocation?.lng ?? -6.26))
  const mapaNoite = temaMapa === 'auto' ? noiteSol : temaMapa === 'escuro'
  const latRef = useRef<{ lat: number; lng: number }>({ lat: 53.35, lng: -6.26 })
  if (currentLocation) latRef.current = currentLocation
  useEffect(() => {
    const ver = () => setMapaNoite(isNight(new Date(), latRef.current.lat, latRef.current.lng))
    ver()
    const t = setInterval(ver, 60000)
    return () => clearInterval(t)
  }, [])
  // país das pesquisas = onde o rider está (Brasil, Itália…); revê só ao mudar ~0,5°
  const latArred = currentLocation ? Math.round(currentLocation.lat * 2) : null
  const lngArred = currentLocation ? Math.round(currentLocation.lng * 2) : null
  useEffect(() => {
    if (latArred == null || lngArred == null) return
    const c = useStore.getState().currentLocation
    if (c) atualizarPais(c.lat, c.lng).catch(() => {})
  }, [latArred, lngArred])
  // barra de estado do telemóvel (hora/bateria) da mesma cor do mapa — antes ficava dourada
  useEffect(() => {
    const cor = mapaNoite ? '#1d2733' : '#ffffff'
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', cor))
  }, [mapaNoite])
  // abre onde o rider estava da última vez (antes: sempre no centro de Dublin até chegar o GPS)
  const [vistaInicial] = useState(() => {
    const cur = useStore.getState().currentLocation
    if (cur) return { longitude: cur.lng, latitude: cur.lat, zoom: 15 }
    try {
      const u = JSON.parse(localStorage.getItem('zivo_last_pos') || 'null')
      if (u && typeof u.lat === 'number' && typeof u.lng === 'number') return { longitude: u.lng, latitude: u.lat, zoom: 15 }
    } catch {}
    return { longitude: DUBLIN_LNG, latitude: DUBLIN_LAT, zoom: 14 }
  })
  const mapStyle = mapaNoite ? 'mapbox://styles/mapbox/navigation-night-v1' : 'mapbox://styles/mapbox/streets-v12'
  // cores do Google Maps (medidas nos vídeos de 22 nov 2026) — ver lib/googleLook.ts
  const cores = paleta(mapaNoite)
  // 29/11 (Maurício): bike em verde, como no Google Maps — para distinguir logo de moto
  const ehBike = isNavigating ? routeProfile === 'cycling' : altRoutes[selectedAltIdx]?._perfil === 'cycling'
  const VERDE_BIKE = mapaNoite ? { rota: '#4ade80', borda: '#15803d' } : { rota: '#188038', borda: '#0d5c26' }
  const rotaAzul = ehBike ? VERDE_BIKE.rota : cores.rota
  const rotaContorno = ehBike ? VERDE_BIKE.borda : cores.rotaBorda
  const mapaNoiteRef = useRef(mapaNoite)
  mapaNoiteRef.current = mapaNoite

  // Persist shield (zones) preference
  useEffect(() => {
    localStorage.setItem('showZones', JSON.stringify(showZones))
  }, [showZones])

  const incidentsLoadedRef = useRef(false)
  // 24h cutoff — stable reference so the effect doesn't restart on every render
  // busca até à duração máxima de um report (buraco = 30 dias); quem decide se aparece é reportRules
  const incidentCutoff = useMemo(() => new Date(Date.now() - MAX_TTL_MIN * 60000), [])
  const [relogioReports, setRelogioReports] = useState(0)
  useEffect(() => { const t = setInterval(() => setRelogioReports(x => x + 1), 60_000); return () => clearInterval(t) }, [])

  // Subscribe to incidents only while the map tab is visible — saves Firestore reads on other tabs
  useEffect(() => {
    if (!isActive) return
    setIncidents([])
    return subscribeToIncidents(list => { incidentsLoadedRef.current = true; setIncidents(list) }, incidentCutoff)
  }, [isActive, setIncidents, incidentCutoff])

  // Subscribe to Firestore risk_zones — when shield is on OR zones modal is open, and not navigating
  useEffect(() => {
    if ((!showZones && !showZonesModal) || isNavigating) return
    const unsub = onSnapshot(
      query(collection(db, 'risk_zones'), orderBy('createdAt', 'desc')),
      snap => {
        const zs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        setFirestoreZones(zs)
        // rota segura usa as zonas mais recentes sem nova leitura — só dados confirmados pelo
        // servidor (o 1º evento pode vir do cache local, vazio ou desatualizado)
        if (!snap.metadata.fromCache) primeZoneCache(zs)
      }
    )
    return unsub
  }, [showZones, showZonesModal, isNavigating])

  // Reports vêm dos usuários: um registro malformado não pode derrubar o mapa (nem a navegação)
  const filteredIncidents = useMemo(
    () => incidents.filter(i =>
      i && i.location && Number.isFinite(i.location.lat) && Number.isFinite(i.location.lng)
      && i.timestamp instanceof Date && !isNaN(i.timestamp.getTime())
      && isReportActive(i as any)
      && (timeFilter >= 24 || i.timestamp.getTime() > Date.now() - timeFilter * 3600000)
    ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [incidents, timeFilter, relogioReports]
  )

  const nearbyNavRidersGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: nearbyNavRiders.map(r => ({
      type: 'Feature' as const,
      properties: { uid: r.userId },
      geometry: { type: 'Point' as const, coordinates: [r.lng, r.lat] },
    })),
  }), [nearbyNavRiders])

  const globalRidersGeoJSON = useMemo(() => {
    const groupIds = new Set([...groupMembers.map(m => m.userId), currentUserId].filter(Boolean) as string[])
    return {
      type: 'FeatureCollection' as const,
      features: globalRiders
        .filter(r => !groupIds.has(r.userId) && Number.isFinite(r.lat) && Number.isFinite(r.lng))
        .map(r => ({ type: 'Feature' as const, properties: { uid: r.userId }, geometry: { type: 'Point' as const, coordinates: [r.lng, r.lat] } })),
    }
  }, [globalRiders, groupMembers, currentUserId])

  const incidentsGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: filteredIncidents.map(inc => ({
      type: 'Feature' as const,
      properties: { id: inc.id, type: inc.type, description: inc.description ?? '', userName: inc.userName ?? 'Anonymous' },
      geometry: { type: 'Point' as const, coordinates: [inc.location.lng, inc.location.lat] },
    })),
  }), [filteredIncidents])

  // Normalise polygon coords — handles both legacy [lng,lat] arrays and new {lng,lat} objects
  function normCoords(raw: any[]): number[][] {
    return raw
      .map(p => Array.isArray(p) ? p as number[] : [p?.lng, p?.lat])
      .filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1]))
  }

  // Hora atual (muda 1x por hora) — zonas "só nas horas de pico" ficam apagadas fora do horário
  const [hourNow, setHourNow] = useState(() => new Date().getHours())
  useEffect(() => {
    const t = setInterval(() => {
      const h = new Date().getHours()
      setHourNow(prev => (prev === h ? prev : h))
    }, 60_000)
    return () => clearInterval(t)
  }, [])
  const zoneOffNow = (z: any) =>
    z?.blockOnlyInPeakHours === true && Array.isArray(z.peakHours) && z.peakHours.length > 0
    && !z.peakHours.map(Number).includes(hourNow)

  // GeoJSON from Firestore risk_zones (manual zones saved via ZoneEditor)
  const firestoreZonesGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: firestoreZones.flatMap(z => {
      const level = z.riskLevel ?? 'medium'
      // polygon type — stored as [{lng,lat}] objects (or legacy [[lng,lat]] arrays)
      if (Array.isArray(z.polygon) && z.polygon.length >= 3) {
        const coords = normCoords(z.polygon)
        if (coords.length < 3) return []
        return [{
          type: 'Feature' as const,
          properties: { id: z.id, level, name: z.areaName ?? z.id, off: zoneOffNow(z) },
          geometry: { type: 'Polygon' as const, coordinates: [coords] },
        }]
      }
      // point/radius type: draw circle
      if (z.lat && z.lng) {
        const poly = circleToPolygon(z.lat, z.lng, z.radius ?? 200)
        return [{
          type: 'Feature' as const,
          properties: { id: z.id, level, name: z.areaName ?? z.id, off: zoneOffNow(z) },
          geometry: { type: 'Polygon' as const, coordinates: [poly.map((p: number[]) => [p[1], p[0]])] },
        }]
      }
      return []
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [firestoreZones, hourNow])

  // Durante a navegação desenha só o trecho que falta (como o Google Maps)
  // Um ponto por zona (centro), usado quando o mapa está afastado
  const firestoreZonePinsGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: firestoreZones.flatMap(z => {
      let lng = Number(z.lng), lat = Number(z.lat)
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        const pts = Array.isArray(z.polygon) ? normCoords(z.polygon) : []
        if (!pts.length) return []
        lng = pts.reduce((a, p) => a + p[0], 0) / pts.length
        lat = pts.reduce((a, p) => a + p[1], 0) / pts.length
      }
      return [{ type: 'Feature' as const, properties: { id: z.id, level: z.riskLevel ?? 'medium', off: zoneOffNow(z) }, geometry: { type: 'Point' as const, coordinates: [lng, lat] } }]
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [firestoreZones, hourNow])

  const routeCongestionGeoJSON = useMemo(() => {
    if (!routeGeoJSON?.coordinates) return null
    const coords: [number, number][] = routeGeoJSON.coordinates
    if (isNavigating && routeTrim && routeTrim.seg < coords.length - 1) {
      const rest: [number, number][] = [routeTrim.point, ...coords.slice(routeTrim.seg + 1)]
      return buildCongestionGeoJSON(rest, routeCongestion.slice(routeTrim.seg))
    }
    return buildCongestionGeoJSON(coords, routeCongestion)
  }, [routeGeoJSON, routeCongestion, routeTrim, isNavigating])

  // Keep currentHour in sync (updates at the top of each hour)
  useEffect(() => {
    const tick = () => setCurrentHour(new Date().getHours())
    const msUntilNextHour = (60 - new Date().getMinutes()) * 60000 - new Date().getSeconds() * 1000
    const t = setTimeout(() => { tick(); const i = setInterval(tick, 3600000); return () => clearInterval(i) }, msUntilNextHour)
    return () => clearTimeout(t)
  }, [])

  // Show permanent zones within 200 km of user; skip recompute during navigation
  const visiblePermZones = useMemo(() => {
    if (isNavigating || ALL_ZONES.length === 0) return []
    if (!currentLocation) return ALL_ZONES.filter(z => z.country === 'ie')
    return ALL_ZONES.filter(z => distMeters(currentLocation, { lat: z.lat, lng: z.lng }) < 200000)
  }, [currentLocation, isNavigating])

  const permanentZonesGeoJSON = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: visiblePermZones.map(zone => {
      const level = getRiskLevelActual(zone, currentHour)
      return {
        type: 'Feature' as const,
        properties: { id: zone.id, name: zone.name, level, riskLevel: zone.riskLevel },
        geometry: { type: 'Polygon' as const, coordinates: [circleToPolygon(zone.lat, zone.lng, zone.radius)] },
      }
    }),
  }), [visiblePermZones, currentHour])

  // Auto-follow (disabled during navigation)
  useEffect(() => {
    if (isNavigating) return
    if (!currentLocation || !autoFollowRef.current) return
    // painel de rotas aberto: o mapa mostra o percurso todo, não segue o GPS
    if (modeSelectorAbertoRef.current) return
    const center: [number, number] = [currentLocation.lng, currentLocation.lat]
    if (!firstFixRef.current) {
      mapRef.current?.flyTo({ center, zoom: 14, pitch: 0, duration: 1000 })
      firstFixRef.current = true
    } else {
      mapRef.current?.easeTo({ center, pitch: 0, duration: 500 })
    }
  }, [currentLocation, isNavigating])

  // Sync GPS target position for RAF interpolation
  useEffect(() => {
    if (!currentLocation) return
    posAlvoRef.current = { lat: currentLocation.lat, lng: currentLocation.lng }
    if (posAtualRef.current.lat === 0) {
      posAtualRef.current = { lat: currentLocation.lat, lng: currentLocation.lng }
    }
    // Fora da navegação a animação fica parada — a posição vem direto do GPS
    if (!isNavigating) posAtualRef.current = { lat: currentLocation.lat, lng: currentLocation.lng }
  }, [currentLocation, isNavigating])

  // RAF loop — 60fps durante a navegação, parado fora dela.
  // A seta fica ENCAIXADA na rota e é projetada pelo tempo desde o último GPS (velocidade × tempo),
  // então anda de forma contínua, sem atraso e sem "pulos". A câmera usa jumpTo a cada quadro
  // (o código antigo chamava easeTo 60 vezes por segundo, reiniciando a animação o tempo todo).
  useEffect(() => {
    if (!isNavigating) {
      if (rafIdRef.current) { cancelAnimationFrame(rafIdRef.current); rafIdRef.current = null }
      return
    }
    lastRafTsRef.current = 0
    zoomAtualRef.current = mapRef.current?.getZoom() ?? NAV_ZOOM
    const animar = (ts: number) => {
      // erro num quadro não pode parar a animação: registra e agenda o próximo
      try { animarQuadro(ts) } catch (e) { console.error('[nav] erro no quadro da câmera', e) }
      rafIdRef.current = requestAnimationFrame(animar)
    }
    const animarQuadro = (ts: number) => {
      const dt = lastRafTsRef.current ? Math.min(ts - lastRafTsRef.current, 100) : 16
      lastRafTsRef.current = ts
      const nav = rafNavStateRef.current
      const tr = trackerRef.current
      const pr = progressRef.current

      let target = posAlvoRef.current
      let routeBrg: number | null = null
      if (tr && pr && pr.onRoute) {
        const elapsed = Math.min(1.5, Math.max(0, (Date.now() - pr.time) / 1000))
        const ahead = Math.min(tr.length, pr.along + (pr.speedMps > 1 ? pr.speedMps * elapsed : 0))
        const pt = tr.pointAt(ahead)
        target = { lat: pt[1], lng: pt[0] }
        routeBrg = tr.bearingAt(ahead)
      }
      if (posAtualRef.current.lat === 0) posAtualRef.current = { ...target }
      const k = 1 - Math.exp(-dt / 180)
      const newLat = posAtualRef.current.lat + (target.lat - posAtualRef.current.lat) * k
      const newLng = posAtualRef.current.lng + (target.lng - posAtualRef.current.lng) * k
      posAtualRef.current = { lat: newLat, lng: newLng }

      // Direção (como o Google Maps): segue SEMPRE a direção da rota onde o rider está — parado ou
      // a andar. A bússola só entra antes de haver rota e se for fiável. Os diagnósticos mostraram:
      // no iPhone, dentro do carro/suporte, a bússola tinha erro de ±89° em 1/4 do tempo; no Android
      // não chegava nenhum dado e o mapa virava para o NORTE em cada paragem.
      const moving = nav.navSpeed > 7
      const bussolaOk = nav.compassActive && Date.now() - compassInfoRef.current.t < 2000
        && (compassInfoRef.current.acc == null || compassInfoRef.current.acc <= 30)
      const targetH = nav.northLocked ? 0
        : routeBrg != null ? routeBrg
        : moving ? nav.navBearing
        : bussolaOk ? nav.heading : headingAtualRef.current
      headingAtualRef.current = lerpAngle(headingAtualRef.current, targetH, 1 - Math.exp(-dt / 350))
      diag('camara', { rumo: Math.round(headingAtualRef.current), alvo: Math.round(targetH), fonte: nav.northLocked ? 'norte' : routeBrg != null ? 'rota' : moving ? 'gps' : bussolaOk ? 'bussola' : 'parado', vel: Math.round(nav.navSpeed), zoom: +zoomAtualRef.current.toFixed(2), incl: Math.round(pitchAtualRef.current), livre: navMapFreeRef.current }, 500)

      // (a seta é desenhada pelo UserPuck com animação própria — sem redesenhar o mapa inteiro)

      if (nav.isNavigating && !navMapFreeRef.current && posAtualRef.current.lat !== 0) {
        // perto de uma curva/rotunda e do destino aproxima aos poucos (como o Google) — ver cameraZoom.ts
        const mv = maneuverRef.current
        const zIn = {
          speedKmh: nav.navSpeed,
          distToManeuverM: pr?.onRoute ? pr.distToManeuver : null,
          remainingM: pr?.onRoute ? pr.remainingM : null,
          maneuverType: mv.type, maneuverModifier: mv.modifier,
        }
        const zAlvo = navZoom(zIn, zoomBiasRef.current)
        // perto da viragem a câmara fica mais de cima (como o Google); depois volta devagar
        const pAlvo = navPitch(zIn)
        pitchAtualRef.current += (pAlvo - pitchAtualRef.current) * (1 - Math.exp(-dt / (pAlvo < pitchAtualRef.current ? 900 : 2500)))
        // aproximar é mais rápido (a manobra está a chegar); afastar é bem lento, como o Google:
        // uma aceleração curta depois do semáforo não afasta a câmara
        const tau = zAlvo > zoomAtualRef.current ? 900 : 4500
        zoomAtualRef.current += (zAlvo - zoomAtualRef.current) * (1 - Math.exp(-dt / tau))
        const zoom = zoomAtualRef.current
        const heading = headingAtualRef.current
        mapRef.current?.getMap()?.jumpTo({ center: [newLng, newLat], bearing: heading, pitch: pitchAtualRef.current, zoom, padding: navPadding() } as any)
      }
    }
    rafIdRef.current = requestAnimationFrame(animar)
    return () => { if (rafIdRef.current) { cancelAnimationFrame(rafIdRef.current); rafIdRef.current = null } }
  }, [isNavigating])

  // Emergency markers from RTDB
  useEffect(() => {
    if (!groupId) return
    const emergRef = ref(rtdb, `emergencies/${groupId}`)
    return onValue(emergRef, (snapshot) => {
      const data: Record<string, any> = snapshot.val() ?? {}
      const THIRTY_MIN = 30 * 60 * 1000
      const active: Record<string, EmergencyData> = {}
      Object.entries(data).forEach(([uid, emerg]: [string, any]) => {
        if (!emerg?.active || !emerg.lat || !emerg.lng) return
        if (Date.now() - emerg.timestamp > THIRTY_MIN) return
        active[uid] = { lat: emerg.lat, lng: emerg.lng, userName: emerg.userName, timestamp: emerg.timestamp }
      })
      setEmergencies(active)
    })
  }, [groupId])

  // Weather — skip during navigation
  useEffect(() => {
    if (!currentLocation || weatherFetchedRef.current || isNavigating) return
    const key = process.env.NEXT_PUBLIC_WEATHER_KEY
    if (!key || key === 'YOUR_OPENWEATHERMAP_KEY_HERE') return
    weatherFetchedRef.current = true
    fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${currentLocation.lat}&lon=${currentLocation.lng}&appid=${key}&units=metric`)
      .then(r => r.json())
      .then(data => {
        const main = data.weather?.[0]?.main ?? 'Clear'
        const desc = (data.weather?.[0]?.description ?? '') as string
        const temp = Math.round(data.main?.temp ?? 0)
        const windKph = Math.round((data.wind?.speed ?? 0) * 3.6)
        setWeather({ icon: WEATHER_ICONS[main] ?? '🌡️', description: desc.charAt(0).toUpperCase() + desc.slice(1), temp, windKph })
        setWeatherFading(false)
        setTimeout(() => setWeatherFading(true), 4400)
        setTimeout(() => setWeather(null), 5200)
      })
      .catch(() => {})
  }, [currentLocation])

  // Pause global presence during navigation — other riders' GPS updates cause unnecessary re-renders
  useEffect(() => {
    if (isNavigating) return
    // no máximo 1 atualização a cada 3 s (cada rider publica a posição a cada poucos segundos;
    // atualizar o mapa a cada mensagem deixava o app pesado com muitos riders online)
    let pending: any[] | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let last = 0
    const flush = () => { timer = null; last = Date.now(); if (pending) { setGlobalRiders(pending); pending = null } }
    const unsub = subscribeToGlobalPresence(riders => {
      pending = riders
      if (timer) return
      timer = setTimeout(flush, Math.max(0, 3000 - (Date.now() - last)))
    })
    return () => { unsub(); if (timer) clearTimeout(timer) }
  }, [isNavigating])

  // During navigation: subscribe to nearby riders and render them as small dots (Waze style).
  // Runs only while navigating; cleans up on cancel. Filters by 2.5 km radius, max 20 riders.
  useEffect(() => {
    if (!isNavigating) { setNearbyNavRiders(prev => (prev.length ? [] : prev)); return }

    const FIVE_MIN = 5 * 60 * 1000
    const MAX_DIST = 2500  // metres — 2.5 km radius
    const MIN_MOVE = 50    // re-filter when rider has moved > 50 m

    let cachedData: Record<string, any> = {}
    let lastFilterPos = { lat: 0, lng: 0 }

    const doFilter = () => {
      const pos = posAtualRef.current.lat !== 0 ? posAtualRef.current : null
      if (!pos) return
      const groupIds = new Set([...groupMembers.map(m => m.userId), currentUserId].filter(Boolean) as string[])
      type R = { userId: string; lat: number; lng: number; dist: number }
      const filtered: R[] = Object.values(cachedData)
        .filter((r: any) => r?.lat && r?.lng && !groupIds.has(r.userId) && Date.now() - r.lastUpdated < FIVE_MIN)
        .map((r: any): R => ({ userId: r.userId, lat: r.lat, lng: r.lng, dist: haversineDist(pos, { lat: r.lat, lng: r.lng }) }))
        .filter(r => r.dist < MAX_DIST)
        // a menos de 35 m é quase sempre outro telemóvel no mesmo carro/bike: o ponto ficava a
        // "saltar" colado à seta (posição do outro aparelho chega com atraso)
        .filter(r => r.dist > 35)
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 20)
      setNearbyNavRiders(filtered.map(({ userId, lat, lng }) => ({ userId, lat, lng })))
      lastFilterPos = { ...pos }
    }

    const unsub = onValue(ref(rtdb, 'riderPresence'), (snap) => {
      cachedData = snap.val() ?? {}
      doFilter()
    })

    // Re-filter every 5 s — catches user movement without waiting for a remote RTDB update
    const interval = setInterval(() => {
      const pos = posAtualRef.current.lat !== 0 ? posAtualRef.current : null
      if (pos && haversineDist(pos, lastFilterPos) > MIN_MOVE) doFilter()
    }, 5000)

    return () => { unsub(); clearInterval(interval); setNearbyNavRiders(prev => (prev.length ? [] : prev)) }
  }, [isNavigating, currentUserId, groupMembers])

  useEffect(() => {
    if (!followUserId) { prevFollowPosRef.current = null; return }
    const m = groupMembers.find(m => m.userId === followUserId)
    if (!m) return
    const prev = prevFollowPosRef.current
    if (prev && prev.lat === m.lat && prev.lng === m.lng) return
    prevFollowPosRef.current = { lat: m.lat, lng: m.lng }
    mapRef.current?.flyTo({ center: [m.lng, m.lat], zoom: 16, duration: 600 })
  }, [followUserId, groupMembers])

  const startCompass = useCallback(async () => {
    if (handleOrientationRef.current) {
      window.removeEventListener('deviceorientationabsolute', handleOrientationRef.current, true)
      window.removeEventListener('deviceorientation', handleOrientationRef.current, true)
    }
    compassFiredAbsoluteRef.current = false

    const handler = (event: Event) => {
      const e = event as any
      if (e.type === 'deviceorientationabsolute') compassFiredAbsoluteRef.current = true
      if (e.type === 'deviceorientation' && compassFiredAbsoluteRef.current) return
      let direction = 0
      if (e.webkitCompassHeading != null) {
        direction = e.webkitCompassHeading
      } else if (e.alpha != null) {
        direction = 360 - e.alpha
      } else {
        return
      }
      compassInfoRef.current = { t: Date.now(), acc: typeof e.webkitCompassAccuracy === 'number' && e.webkitCompassAccuracy >= 0 ? e.webkitCompassAccuracy : null }
      const smoothed = Math.round(smoothHeading(headingHistoryRef.current, direction))
      diag('bussola', { bruto: Math.round(direction), suave: smoothed, fonte: e.webkitCompassHeading != null ? 'ios' : e.type === 'deviceorientationabsolute' ? 'abs' : 'rel', precisao: e.webkitCompassAccuracy ?? null, beta: Math.round(e.beta ?? 0), gamma: Math.round(e.gamma ?? 0) }, 200)
      setHeading(prev => {
        const diff = Math.abs(smoothed - prev)
        if (Math.min(diff, 360 - diff) < 3) return prev
        return smoothed
      })
    }

    handleOrientationRef.current = handler

    const DOE = DeviceOrientationEvent as any
    if (typeof DOE.requestPermission === 'function') {
      try {
        const permission = await DOE.requestPermission()
        if (permission !== 'granted') return
      } catch {
        return
      }
    }

    window.addEventListener('deviceorientationabsolute', handler, true)
    window.addEventListener('deviceorientation', handler, true)
    setCompassActive(true)
  }, [])

  const stopCompass = useCallback(() => {
    if (handleOrientationRef.current) {
      window.removeEventListener('deviceorientationabsolute', handleOrientationRef.current, true)
      window.removeEventListener('deviceorientation', handleOrientationRef.current, true)
      handleOrientationRef.current = null
    }
    compassFiredAbsoluteRef.current = false
    setCompassActive(false)
    setHeading(0)
  }, [])

  const startNavigation = useCallback(async (dest: { lat: number; lng: number }, profile?: string, preloadedRoute?: any) => {
    // com rota já escolhida (inclui simulação a partir de outro ponto) não precisa do GPS aqui
    if (!currentLocation && !preloadedRoute) return
    const p = profile ?? routeProfile
    setNavError(null)
    try {
      let route = preloadedRoute
      if (!route) {
        // Sem rota escolhida no seletor: calcula já a rota segura
        const zones = await loadAvoidZones()
        const res = await findSafeRoute(currentLocation!, dest, p, zones)
        route = res.route ?? res.candidates
          .slice().sort((a: any, b: any) => (a._hits?.length ?? 0) - (b._hits?.length ?? 0) || a.duration - b.duration)[0]
      }
      if (!route) { setNavError(tx('mapa.erro_rotaNaoEncontrada')); return }
      // Dismiss any focused input to prevent iOS shake-to-undo dialog during navigation
      if (typeof document !== 'undefined') (document.activeElement as HTMLElement)?.blur()
      setNavDest(dest)
      const lp = lastPlaceRef.current
      const tl = tappedLocation
      const destName = lp && metersBetweenLocal(lp, dest) < 80 ? lp.name
        : tl && (tl.name || tl.address) && metersBetweenLocal(tl, dest) < 80 ? (tl.name || tl.address) : undefined
      beginSession(dest, p, destName)
      // começou pela rota segura do seletor? já mostra o botão para voltar à mais rápida
      if (iniciouSeguraRef.current) setModoRota('segura')
      iniciouSeguraRef.current = false
      setNavDestName(destName ?? null)
      setArrivalMin(false)
      applyRoute(route)
      const b0 = Math.round(trackerRef.current?.bearingAt(0) ?? navBearing)
      setNavBearing(b0)
      headingAtualRef.current = b0
      setNavTotalDist(route.distance)
      setIsNavigating(true)
      navMapFreeRef.current = true  // pause RAF so the flyTo intro plays uninterrupted
      setNavMapFree(false)
      setShowReCenter(false)
      // Turn off traffic layer — it's extremely heavy and unnecessary during navigation
      // (route congestion is already shown via the route line's congestion annotation)
      setShowTraffic(false)
      setShowNavAlts(false)
      // Preserve all alternative routes for mid-nav switching
      setNavAltRoutes(altRoutesRef.current)
      setNavRouteIdx(selectedAltIdxRef.current)
      startCompass()
      setTappedLocation(null)
      setShowModeSelector(false)
      setPendingNavDest(null)
      autoFollowRef.current = false
      setAutoFollow(false)
      setSelectedIncident(null)
      setSelectedZone(null)
      onPanelChange?.(false)
      const z0 = NAV_ZOOM + zoomBiasRef.current
      userPinchedRef.current = false
      pitchAtualRef.current = NAV_PITCH
      // simulação: a câmara vai para a partida escolhida (início da rota), não para o GPS
      const c0 = route.geometry?.coordinates?.[0]
      const centro: [number, number] = (useStore.getState().simulando || !currentLocation) && c0 ? [c0[0], c0[1]] : [currentLocation!.lng, currentLocation!.lat]
      mapRef.current?.flyTo({
        center: centro,
        pitch: NAV_PITCH, zoom: z0, bearing: b0, duration: 800, padding: navPadding(),
      } as any)
      if (snapTimerRef.current !== null) clearTimeout(snapTimerRef.current)
      snapTimerRef.current = setTimeout(() => {
        snapTimerRef.current = null
        const s = rafNavStateRef.current
        headingAtualRef.current = s.northLocked ? 0 : s.navBearing
        zoomAtualRef.current = NAV_ZOOM + zoomBiasRef.current
        navMapFreeRef.current = false
      }, 800)
    } catch {
      setNavError(tx('mapa.erro_calcularRota'))
    }
  }, [currentLocation, routeProfile, navBearing, onPanelChange, applyRoute, beginSession, startCompass])

  const cancelNavigation = useCallback(() => {
    // Capture pre-restore state before clearing
    const restoreDest = navDest
    const restoreRoutes = navAltRoutes
    const restoreRouteIdx = navRouteIdx

    stopCompass()
    resetNav()
    setIsNavigating(false)
    setNavTotalDist(0)
    setNavSpeed(0)
    speedPrevRef.current = null
    setNavDest(null)
    setNavError(null)
    setNorthLocked(false)
    navMapFreeRef.current = false
    setNavMapFree(false)
    setShowReCenter(false)
    setNavAltRoutes([])
    setNavRouteIdx(0)
    setShowNavAlts(false)
    headingHistoryRef.current = []
    setTappedLocation(null)
    setSelectedPermZone(null)
    setNearbyIncident(null)
    alertedIncidentIdsRef.current = new Set()
    try { mapRef.current?.getMap()?.setPadding(NO_PADDING as any) } catch {}

    if (restoreDest && restoreRoutes.length > 0) {
      // Restore pre-navigation view: reopen mode selector with saved routes + fitBounds
      setPendingNavDest(restoreDest)
      setAltRoutes(restoreRoutes)
      setSelectedAltIdx(restoreRouteIdx)
      setSafeRouteData(null)
      setShowModeSelector(true)
      autoFollowRef.current = false
      setAutoFollow(false)
      enquadrarPreviewRef.current?.(restoreRoutes.map((r: any) => r.geometry.coordinates as [number, number][]))
    } else {
      mapRef.current?.easeTo({ pitch: 0, bearing: 0, zoom: 14, duration: 800, easing: (t: number) => t })
      autoFollowRef.current = true
      setAutoFollow(true)
    }
  }, [navDest, navAltRoutes, navRouteIdx, stopCompass, resetNav])

  // Single source of truth for resuming follow-mode after any free-camera interaction.
  // All paths that need to re-engage the RAF camera (re-center button, post-route-switch,
  // etc.) must call this — never inline the logic again.
  // Chegada: em vez de tapar o mapa, aproxima no ponto de entrega (vêem-se os números das casas)
  // e mostra um cartão pequeno em baixo. Enquadra o rider e a porta.
  useEffect(() => {
    if (!hasArrived || !isNavigating || !navDest) return
    const pos = posAtualRef.current.lat !== 0 ? posAtualRef.current : currentLocation
    navMapFreeRef.current = true
    setNavMapFree(true)
    setShowReCenter(true)
    const H = typeof window !== 'undefined' ? window.innerHeight : 844
    const m = mapRef.current
    if (!m) return
    m.stop()
    if (pos && pos.lat !== 0) {
      m.fitBounds(
        [[Math.min(pos.lng, navDest.lng), Math.min(pos.lat, navDest.lat)], [Math.max(pos.lng, navDest.lng), Math.max(pos.lat, navDest.lat)]],
        { padding: { top: Math.round(H * 0.22), bottom: 240, left: 60, right: 60 }, maxZoom: 18.6, bearing: headingAtualRef.current, pitch: 30, duration: 900 } as any,
      )
    } else {
      m.easeTo({ center: [navDest.lng, navDest.lat], zoom: 18.4, pitch: 30, duration: 900 } as any)
    }
    diag('chegada-mapa', { nome: navDestName, porta: numeroDaPorta(navDestName) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasArrived, isNavigating])

  // "Concluir entrega": termina a navegação e (só plano Free) mostra o parceiro patrocinado mais perto
  const concluirEntrega = useCallback(() => {
    const pos = posAtualRef.current.lat !== 0 ? { lat: posAtualRef.current.lat, lng: posAtualRef.current.lng } : (useStore.getState().currentLocation ?? null)
    cancelNavigation()
    if (!anuncios || !pos) return
    carregarParceiros().then(ps => { const a = anuncioPerto(ps, pos, 1500); if (a) setPosEntrega(a.p) }).catch(() => {})
  }, [cancelNavigation, anuncios])

  const irPara = useCallback((lat: number, lng: number) => {
    setSponsorSel(null); setPosEntrega(null)
    mapRef.current?.flyTo({ center: [lng, lat], zoom: 15, duration: 800 })
    setPendingNavDest({ lat, lng })
    setShowModeSelector(true)
    setTappedLocation(null)
  }, [])

  // 08/12 (como no Google Maps): visão geral — afasta o mapa, norte para cima, vista de cima,
  // com o que FALTA da rota até ao destino. O botão Recentralizar volta à navegação.
  const verRotaToda = useCallback(() => {
    const m = mapRef.current
    const coords: [number, number][] | undefined = routeGeoJSON?.coordinates
    if (!m || !coords || coords.length < 2) return
    if (snapTimerRef.current !== null) { clearTimeout(snapTimerRef.current); snapTimerRef.current = null }
    navMapFreeRef.current = true
    setNavMapFree(true)
    setShowReCenter(true)
    // só o resto da rota (a partir do vértice mais perto do rider)
    const pos = posAtualRef.current.lat !== 0 ? posAtualRef.current : useStore.getState().currentLocation
    let i0 = 0
    if (pos) {
      let best = Infinity
      for (let i = 0; i < coords.length; i++) {
        const dx = (coords[i][0] - pos.lng) * Math.cos(pos.lat * Math.PI / 180), dy = coords[i][1] - pos.lat
        const d = dx * dx + dy * dy
        if (d < best) { best = d; i0 = i }
      }
    }
    const pts = coords.slice(i0)
    if (pos) pts.push([pos.lng, pos.lat])
    const lngs = pts.map(c => c[0]), lats = pts.map(c => c[1])
    const H = typeof window !== 'undefined' ? window.innerHeight : 844
    try {
      m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
        padding: { top: Math.round(Math.min(190, H * 0.22)), bottom: Math.round(Math.min(200, H * 0.24)), left: 40, right: 80 },
        bearing: 0, pitch: 0, duration: 900, maxZoom: 17,
      } as any)
    } catch (e) { console.error('[visão geral]', e) }
    diag('visao-geral', { pontos: pts.length })
  }, [routeGeoJSON])

  const resumeFollow = useCallback(() => {
    if (snapTimerRef.current !== null) { clearTimeout(snapTimerRef.current); snapTimerRef.current = null }
    const s = rafNavStateRef.current
    const trR = trackerRef.current, prR = progressRef.current
    const rotaBrg = trR && prR ? trR.bearingAt(prR.along) : null
    const liveHeading = s.northLocked ? 0 : (rotaBrg ?? (s.navSpeed > 7 ? s.navBearing : headingAtualRef.current))
    headingAtualRef.current = liveHeading
    const auto = calcularZoomPorVelocidade(s.navSpeed)
    // Se o rider afastou/aproximou com a pinça antes de re-centralizar, guarda essa preferência
    // (só quando foi mesmo a pinça do rider — antes o início da navegação, com o mapa ainda
    //  longe, gravava −2 e a navegação ficava presa num zoom muito afastado)
    const zNow = mapRef.current?.getZoom()
    if (userPinchedRef.current && typeof zNow === 'number' && Number.isFinite(zNow)) {
      const bias = Math.max(-1.5, Math.min(1, zNow - auto))
      if (Math.abs(bias - zoomBiasRef.current) > 0.15) { zoomBiasRef.current = bias; gravarZoomBias(bias) }
      diag('zoom-preferido', { zoom: +zNow.toFixed(2), auto: +auto.toFixed(2), bias: +bias.toFixed(2) })
    }
    userPinchedRef.current = false
    const zoom = auto + zoomBiasRef.current
    const pos = posAtualRef.current.lat !== 0 ? posAtualRef.current : currentLocation
    if (!pos || pos.lat === 0) return
    navMapFreeRef.current = true          // keep true during animation so RAF doesn't fight easeTo
    setNavMapFree(false)
    setShowReCenter(false)
    mapRef.current?.stop()
    mapRef.current?.easeTo({ center: [pos.lng, pos.lat], bearing: liveHeading, pitch: NAV_PITCH, zoom, duration: 150, padding: navPadding() } as any)
    snapFromResumeRef.current = true      // block accidental touch/drag/zoom from killing this timer
    snapTimerRef.current = setTimeout(() => {
      snapTimerRef.current = null
      snapFromResumeRef.current = false
      const s2 = rafNavStateRef.current
      if (s2.northLocked) headingAtualRef.current = 0
      zoomAtualRef.current = zoom
      navMapFreeRef.current = false
    }, 160)
  }, [currentLocation])

  const switchNavRoute = useCallback((idx: number) => {
    const route = navAltRoutes[idx]
    if (!route) return
    applyRoute(route)
    setNavTotalDist(route.distance)
    setNavRouteIdx(idx)
    setShowNavAlts(false)
    lastRafTsRef.current = 0
    // Re-engage follow mode immediately on route switch (Waze-like behaviour:
    // camera follows rider on new route without requiring manual re-center).
    resumeFollow()
  }, [navAltRoutes, applyRoute, resumeFollow])

  const goToCoords = useCallback((lat: number, lng: number) => {
    setShowSearch(false)
    setSearchText('')
    setSearchSuggestions([])
    setNavError(null)
    mapRef.current?.flyTo({ center: [lng, lat], zoom: 15, duration: 800 })
    setTappedLocation({ lat, lng, loading: true })
    reverseGeocode(lat, lng)
      .then(result => setTappedLocation(prev => prev ? { ...prev, ...result, loading: false } : null))
      .catch(() => setTappedLocation(prev => prev ? { ...prev, loading: false } : null))
  }, [])

  const suggestPlaces = useCallback(async (text: string) => {
    if (text.length < 2) { setSearchSuggestions([]); return }
    if (normalizeEircode(text)) {
      try {
        const r = await lookupEircode(text)
        setSearchSuggestions(r
          ? [{ __eircode: r, name: r.eircode, full_address: r.label, feature_type: 'address' }]
          : [{ __eircodeMissing: true, name: normalizeEircode(text), full_address: tx('mapa.busca_eircodeNaoEncontrado') }])
        return
      } catch { /* serviço não configurado: pesquisa normal */ }
    }
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    const prox = currentLocation ? `&proximity=${currentLocation.lng},${currentLocation.lat}` : ''
    const url = `https://api.mapbox.com/search/searchbox/v1/suggest?q=${encodeURIComponent(text)}&language=${idiomaPesquisa()}&country=${paisAtual()}${prox}&types=poi,address,place,neighborhood,street&limit=6&session_token=${sessionTokenRef.current}&access_token=${token}`
    try {
      const res = await fetch(url)
      const data = await res.json()
      setSearchSuggestions(data.suggestions ?? [])
    } catch {
      setSearchSuggestions([])
    }
  }, [currentLocation])

  const retrievePlace = useCallback(async (mapboxId: string) => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    const url = `https://api.mapbox.com/search/searchbox/v1/retrieve/${mapboxId}?session_token=${sessionTokenRef.current}&access_token=${token}`
    const res = await fetch(url)
    const data = await res.json()
    return data.features?.[0] ?? null
  }, [])

  const selectSuggestion = useCallback(async (suggestion: any) => {
    if (suggestion?.__eircodeMissing) return
    if (suggestion?.__eircode) {
      const r = suggestion.__eircode
      lastPlaceRef.current = { lat: r.lat, lng: r.lng, name: r.label }
      setSearchSuggestions([]); setShowSearch(false); setSearchText('')
      mapRef.current?.flyTo({ center: [r.lng, r.lat], zoom: 16, duration: 800 })
      setPendingNavDest({ lat: r.lat, lng: r.lng })
      setShowModeSelector(true)
      return
    }
    setSearchLoading(true)
    setSearchSuggestions([])
    try {
      const feat = await retrievePlace(suggestion.mapbox_id)
      if (!feat) { setNavError(tx('mapa.erro_detalhes')); setSearchLoading(false); return }
      const [lng, lat] = feat.geometry.coordinates
      const nm = feat.properties?.name ?? suggestion.name
      if (nm) lastPlaceRef.current = { lat, lng, name: String(nm) }
      setShowSearch(false)
      setSearchText('')
      setSearchLoading(false)
      mapRef.current?.flyTo({ center: [lng, lat], zoom: 15, duration: 800 })
      setPendingNavDest({ lat, lng })
      setShowModeSelector(true)
    } catch {
      setNavError(tx('mapa.erro_detalhes'))
      setSearchLoading(false)
    }
  }, [retrievePlace])

  const abrirDestinoExternoRef = useRef<((t: string) => void) | null>(null)
  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
    const dt = e.clipboardData
    const text = (dt?.getData('text') || dt?.getData('text/plain') || dt?.getData('text/uri-list') || dt?.getData('URL') || '').trim()
    // Coordinates
    const coords = parseCoordinates(text)
    if (coords) { e.preventDefault(); goToCoords(coords.lat, coords.lng); return }
    // Google Maps URL with @lat,lng
    // Link do Google Maps (curto maps.app.goo.gl ou longo): lê o destino e abre as rotas
    if (findMapsUrl(text)) { e.preventDefault(); abrirDestinoExternoRef.current?.(text); return }
    // texto normal: deixa o iPhone colar (29/11: colar à mão impedia links partilhados de colar)
  }, [goToCoords])

  const handleSearch = useCallback(async () => {
    if (searchSuggestions.length > 0) { selectSuggestion(searchSuggestions[0]); return }
    if (!searchText.trim()) return
    setSearchLoading(true)
    setNavError(null)
    try {
      const feat = await geocodeAddress(searchText, currentLocation ?? null)
      if (!feat) { setNavError(tx('mapa.erro_enderecoNaoEncontrado')); setSearchLoading(false); return }
      const [lng, lat] = feat.geometry.coordinates
      setShowSearch(false)
      setSearchText('')
      setSearchLoading(false)
      setPendingNavDest({ lat, lng })
      setShowModeSelector(true)
    } catch {
      setNavError(tx('mapa.erro_pesquisa'))
      setSearchLoading(false)
    }
  }, [searchText, searchSuggestions, currentLocation, selectSuggestion])

  // Link do Google Maps escrito/colado na pesquisa (o teclado do Android cola pela sugestão da
  // área de transferência SEM evento de "colar") → lê o destino em vez de pesquisar o texto
  useEffect(() => {
    if (!showSearch || !findMapsUrl(searchText)) return
    const t = setTimeout(() => abrirDestinoExternoRef.current?.(searchText), 150)
    return () => clearTimeout(t)
  }, [searchText, showSearch])

  // Debounced suggestions on text change
  useEffect(() => {
    if (!showSearch || !searchText) { if (!searchText) setSearchSuggestions([]); return }
    if (findMapsUrl(searchText)) { setSearchSuggestions([]); return }
    const timer = setTimeout(() => suggestPlaces(searchText), 250)
    return () => clearTimeout(timer)
  }, [searchText, showSearch, suggestPlaces])

  // Enquadra o percurso todo (origem, destino e alternativas) entre a barra de pesquisa e o painel
  // de rotas — antes ficava perto demais e o GPS puxava o mapa de volta para o rider.
  const enquadrarPreview = useCallback((linhas: [number, number][][], duration = 800) => {
    const m = mapRef.current
    if (!m) return
    const pts: [number, number][] = linhas.flat()
    const cl = useStore.getState().currentLocation
    if (cl) pts.push([cl.lng, cl.lat])
    const pd = pendingNavDestRef.current
    if (pd) pts.push([pd.lng, pd.lat])
    if (!pts.length) return
    const lngs = pts.map(c => c[0]), lats = pts.map(c => c[1])
    const H = typeof window !== 'undefined' ? window.innerHeight : 844
    const top = Math.round(Math.min(200, H * 0.2)) + 20      // pesquisa + botões Zonas/Trânsito
    const bottom = Math.round(Math.min(380, H * 0.38)) + 20  // painel de rotas
    autoFollowRef.current = false
    try {
      m.stop()
      m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
        { padding: { top, bottom, left: 50, right: 50 }, duration, maxZoom: 16, pitch: 0, bearing: 0 } as any)
    } catch { /* bounds inválidos */ }
  }, [])

  enquadrarPreviewRef.current = enquadrarPreview
  partnerIdsRef.current = partnerIds
  pendingNavDestRef.current = pendingNavDest
  modeSelectorAbertoRef.current = showModeSelector

  const handleRoutesLoaded = useCallback((routes: any[]) => {
    setAltRoutes(routes)
    setSelectedAltIdx(0)
    // Re-evaluate risk any time routes change (catches mode switches: moto→bike→walk)
    if (routes.length > 0) updateRiskForRoute(routes[0].geometry.coordinates)
    if (routes.length === 0 || !mapRef.current) return
    enquadrarPreview(routes.map((r: any) => r.geometry.coordinates as [number, number][]))
  }, [updateRiskForRoute, enquadrarPreview])

  const handleRouteSelected = useCallback((idx: number) => {
    setSelectedAltIdx(idx)
  }, [])

  const handleSafeRouteReady = useCallback((safe: any | null, zones: ZoneHit[]) => {
    setSafeRouteData(safe)
    setActiveRouteZones(zones)
    // Extend fitBounds to include safe route geometry if available
    if (safe && mapRef.current) {
      enquadrarPreview([...altRoutes.map((r: any) => r.geometry?.coordinates ?? []), safe.geometry.coordinates], 600)
    }
  }, [altRoutes, enquadrarPreview])

  useEffect(() => {
    const tl = tappedLocation
    const nm = tl?.name || tl?.address
    if (tl && nm && !tl.loading) lastPlaceRef.current = { lat: tl.lat, lng: tl.lng, name: String(nm) }
  }, [tappedLocation])

  const abrirPontoParaNavegar = useCallback((lat: number, lng: number) => {
    setSelectedIncident(null); setSelectedZone(null); setSelectedPermZone(null)
    setTappedLocation({ lat, lng, loading: true })
    reverseGeocode(lat, lng)
      .then(result => setTappedLocation(prev => prev ? { ...prev, ...result, loading: false } : null))
      .catch(() => setTappedLocation(prev => prev ? { ...prev, loading: false } : null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cancelarToqueLongo = () => {
    const lp = longPressRef.current
    if (lp.timer) { clearTimeout(lp.timer); lp.timer = null }
  }
  const iniciarToqueLongo = (e: any) => {
    cancelarToqueLongo()
    if (navegandoRef.current || showModeSelector) return
    const pts = e.points ?? (e.point ? [e.point] : [])
    if (pts.length !== 1 || !e.lngLat) return               // pinça com 2 dedos não conta
    const lp = longPressRef.current
    lp.x = pts[0].x; lp.y = pts[0].y; lp.fired = false
    const { lat, lng } = e.lngLat
    lp.timer = setTimeout(() => {
      lp.timer = null
      lp.fired = true
      try { navigator.vibrate?.(20) } catch {}
      abrirPontoParaNavegar(lat, lng)
    }, 600)
  }
  const moverToqueLongo = (e: any) => {
    const lp = longPressRef.current
    if (!lp.timer) return
    const p = e.points?.[0] ?? e.point
    if (!p || (e.points && e.points.length > 1) || Math.hypot(p.x - lp.x, p.y - lp.y) > 12) cancelarToqueLongo()
  }

  // ── 09/12: De/Para do painel de rotas (como no Google Maps) ─────────────────
  const definirPonto = useCallback((qual: 'de' | 'para', p: { lat: number; lng: number }, nome: string | null) => {
    setSeletorPonto(null); setEscolhendoNoMapa(null)
    if (qual === 'de') { setPartida(p); setPartidaNome(nome) }
    else { lastPlaceRef.current = { lat: p.lat, lng: p.lng, name: nome || tx('mapa.pontoNoMapa') }; setPendingNavDest(p) }
    diag('rota-ponto', { qual, lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) })
  }, [])
  const usarMinhaLocalizacaoEm = useCallback((qual: 'de' | 'para') => {
    const loc = useStore.getState().currentLocation
    setSeletorPonto(null)
    if (qual === 'de') { setPartida(null); setPartidaNome(null); return }
    if (!loc) return
    lastPlaceRef.current = { lat: loc.lat, lng: loc.lng, name: tx('mapa.suaLocalizacao') }
    setPendingNavDest({ lat: loc.lat, lng: loc.lng })
  }, [])
  const abrirEscolhaNoMapa = useCallback((qual: 'de' | 'para') => {
    setSeletorPonto(null)
    setEscolhendoNoMapa(qual)
    const alvo = qual === 'de' ? (partida ?? currentLocation) : pendingNavDest
    if (alvo) mapRef.current?.easeTo({ center: [alvo.lng, alvo.lat], zoom: Math.max(mapRef.current.getZoom(), 16), pitch: 0, bearing: 0, duration: 500 })
  }, [partida, currentLocation, pendingNavDest])
  const confirmarPontoNoMapa = useCallback(async () => {
    const qual = escolhendoNoMapa
    const map = mapRef.current
    if (!qual || !map) return
    // o ponto exato debaixo da ponta do pino (não depende do padding da câmara)
    const pin = pinoCentroRef.current?.getBoundingClientRect()
    const box = map.getContainer().getBoundingClientRect()
    const ll = pin ? map.unproject([pin.left - box.left, pin.top - box.top]) : map.getCenter()
    const p = { lat: ll.lat, lng: ll.lng }
    definirPonto(qual, p, null)
    // nome da rua (quando houver) para mostrar no painel
    try {
      const r = await reverseGeocode(p.lat, p.lng)
      const nome = r.name || r.address
      if (nome) {
        if (qual === 'de') setPartidaNome(String(nome))
        else lastPlaceRef.current = { lat: p.lat, lng: p.lng, name: String(nome) }
        if (qual === 'para') setNomeTick(t => t + 1)
      }
    } catch { /* fica "Ponto no mapa" */ }
  }, [escolhendoNoMapa, definirPonto])
  const inverterPontos = useCallback(() => {
    const d = pendingNavDest
    const origem = partida ?? currentLocation
    if (!d || !origem) return
    const nomeD = nomeDestinoPainel && nomeDestinoPainel !== tx('mapa.pontoNoMapa') ? nomeDestinoPainel : null
    const nomeO = partida ? partidaNome : tx('mapa.suaLocalizacao')
    setPartida({ lat: d.lat, lng: d.lng }); setPartidaNome(nomeD)
    lastPlaceRef.current = { lat: origem.lat, lng: origem.lng, name: nomeO || tx('mapa.pontoNoMapa') }
    setPendingNavDest({ lat: origem.lat, lng: origem.lng })
    diag('rota-inverter', {})
  }, [pendingNavDest, partida, partidaNome, currentLocation, nomeDestinoPainel])

  const handleMapClick = useCallback((e: any) => {
    // 08/12: a escolher o ponto de partida da simulação — o toque define a partida
    // 09/12: a escolher no mapa — o toque leva o pino (centro) até ali; confirma-se no Ok
    if (escolhendoPartidaRef.current) {
      mapRef.current?.easeTo({ center: [e.lngLat.lng, e.lngLat.lat], duration: 300 })
      return
    }
    const features: any[] = e.features ?? []
    // toque numa zona (área ou ponto) — funciona também durante a navegação
    const zf = features.find(f => f.layer?.id === 'fs-zones-fill' || f.layer?.id === 'fs-zone-pins')
    if (zf && !showModeSelector) {
      const z = firestoreZones.find(x => x.id === zf.properties?.id)
      if (z) {
        zoneTapPointRef.current = { lat: e.lngLat.lat, lng: e.lngLat.lng }
        const level = z.riskLevel ?? 'medium'
        const lat = Number.isFinite(Number(z.lat)) && Number(z.lat) !== 0 ? Number(z.lat) : e.lngLat.lat
        const lng = Number.isFinite(Number(z.lng)) && Number(z.lng) !== 0 ? Number(z.lng) : e.lngLat.lng
        setSelectedPermZone({ id: z.id, name: z.areaName ?? z.id, lat, lng, radius: z.radius ?? 200, zone: 'manual', country: 'ie', riskLevel: level, peakHours: z.peakHours ?? [], notes: z.notes ?? '' } as any)
        setSelectedZone(null); setSelectedIncident(null); setTappedLocation(null); onPanelChange?.(true)
        return
      }
    }
    if (isNavigating || showModeSelector) return
    if (features.length === 0) {
      setSelectedIncident(null)
      setSelectedZone(null)
      onPanelChange?.(false)
      // toque curto não abre mais "navegar até aqui" (era fácil abrir sem querer)
      if (longPressRef.current.fired) { longPressRef.current.fired = false; return }
      if (tappedLocation) { setTappedLocation(null); return }
      if (!tapHintShownRef.current) {
        tapHintShownRef.current = true
        toast(tx('mapa.dica_segurarMapa'), { icon: '👆', duration: 2500 })
      }
      return
    }
    const feat = features[0]
    if (feat.layer?.id === 'incidents-circle') {
      const inc = filteredIncidents.find(i => i.id === feat.properties?.id)
      if (inc) { setSelectedIncident(inc); setSelectedZone(null); setTappedLocation(null); onPanelChange?.(true) }
    } else if (feat.layer?.id === 'poi-label') {
      const coords = feat.geometry?.coordinates
      const lng = coords ? coords[0] : e.lngLat.lng
      const lat = coords ? coords[1] : e.lngLat.lat
      const name = feat.properties?.name
      const category = feat.properties?.category_en || feat.properties?.category || feat.properties?.type || ''
      setSelectedIncident(null)
      setSelectedZone(null)
      setTappedLocation({ lat, lng, name, category, loading: false })
    }
    // Zone fill layers are not interactive — their center pins handle clicks via React Markers
  }, [filteredIncidents, firestoreZones, onPanelChange, isNavigating, showModeSelector, currentHour])

  const interactiveLayerIds = useMemo(() => {
    const ids: string[] = ['poi-label']
    if (!showHeatmap) ids.push('incidents-circle')
    if (showZones) ids.push('fs-zones-fill', 'fs-zone-pins')
    return ids
  }, [showHeatmap, showZones])

  const zoneCount = useMemo(() => {
    const c = { high: 0, medium: 0, low: 0 }
    RISK_ZONES.forEach(z => c[z.level]++)
    return c
  }, [])

  // Velocidade: usa a do GPS quando o aparelho informa; senão estima pela variação de posição
  useEffect(() => {
    if (!isNavigating || !currentLocation) {
      if (!isNavigating) { speedPrevRef.current = null; setNavSpeed(0) }
      return
    }
    if (currentFix?.speed != null) { setNavSpeed(Math.round(currentFix.speed * 3.6)); return }
    const now = Date.now()
    const prev = speedPrevRef.current
    if (prev) {
      const dt = (now - prev.time) / 1000
      if (dt >= 1 && dt < 30) {
        setNavSpeed(Math.round((distMeters(prev, currentLocation) / dt) * 3.6))
      }
      if (dt >= 1) speedPrevRef.current = { ...currentLocation, time: now }
    } else {
      speedPrevRef.current = { ...currentLocation, time: now }
    }
  }, [currentLocation, currentFix, isNavigating])

  // Clear alert refs when navigation ends
  useEffect(() => {
    if (!isNavigating) {
      alertedIncidentIdsRef.current = new Set()
      if (incidentPassTimerRef.current) { clearTimeout(incidentPassTimerRef.current); incidentPassTimerRef.current = null }
      incidentAlongRef.current = null
      setIncidentDist(null)
      setNearbyIncident(null)
    }
  }, [isNavigating])

  // Re-engage follow mode when external report modal closes during navigation
  useEffect(() => {
    const wasOpen = prevExternalReportRef.current
    prevExternalReportRef.current = externalReportOpen
    if (wasOpen && !externalReportOpen && navegandoRef.current) resumeFollow()
  }, [externalReportOpen, resumeFollow])

  // Re-engage follow mode when zone popup is dismissed during navigation
  useEffect(() => {
    const was = prevSelectedPermZoneRef.current
    prevSelectedPermZoneRef.current = selectedPermZone
    if (was && !selectedPermZone && navegandoRef.current) resumeFollow()
  }, [selectedPermZone, resumeFollow])

  // Report novo de OUTRO rider por perto (até 1,5 km): aviso imediato em todos os aparelhos.
  // Ignora a 1ª carga (reports antigos) e os próprios reports.
  const seenIncidentIdsRef = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!incidentsLoadedRef.current) return
    if (seenIncidentIdsRef.current === null) {
      seenIncidentIdsRef.current = new Set(incidents.map(i => i?.id).filter(Boolean))
      return
    }
    const seen = seenIncidentIdsRef.current
    for (const inc of incidents) {
      if (!inc?.id || seen.has(inc.id)) continue
      seen.add(inc.id)
      try {
        if (!currentUserId || inc.userId === currentUserId) continue
        if (!(inc.timestamp instanceof Date) || Date.now() - inc.timestamp.getTime() > 5 * 60_000) continue
        const pos = posAtualRef.current.lat !== 0 ? posAtualRef.current : currentLocation
        if (!pos || !inc.location) continue
        const d = metersBetweenLocal(pos, inc.location)
        if (d > 1500) continue
        const label = QUICK_REPORT_TYPES.find(t => t.id === inc.type)?.label ?? tx('mapa.incidente')
        const emoji = QUICK_REPORT_TYPES.find(t => t.id === inc.type)?.emoji ?? '⚠️'
        toast(tx('mapa.novoReportPerto', { emoji, tipo: label, dist: d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toLocaleString(idiomaAtual(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km` }), { duration: 5000 })
      } catch { /* aviso é opcional */ }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidents])

  // Reports de outros riders durante a navegação (estilo Waze):
  // avisa a até 300 m À FRENTE NA ROTA (não em linha reta — rua paralela não conta),
  // e depois de passar pergunta "ainda está aí?" por 20 s.
  const clearIncidentAlert = useCallback(() => {
    if (incidentPassTimerRef.current) { clearTimeout(incidentPassTimerRef.current); incidentPassTimerRef.current = null }
    incidentAlongRef.current = null
    setIncidentDist(null)
    setNearbyIncident(null)
  }, [])

  const askIncidentNow = useCallback(() => {
    setIncidentPhase('passed')
    setIncidentDist(null)
    if (incidentPassTimerRef.current) clearTimeout(incidentPassTimerRef.current)
    incidentPassTimerRef.current = setTimeout(() => {
      incidentPassTimerRef.current = null
      incidentAlongRef.current = null
      setNearbyIncident(null)
    }, 20_000)
  }, [])

  useEffect(() => () => { if (incidentPassTimerRef.current) clearTimeout(incidentPassTimerRef.current) }, [])

  const [diagAtivo, setDiagAtivo] = useState(false)
  useEffect(() => { setDiagAtivo(diagOn()); return onDiagChange(() => setDiagAtivo(diagOn())) }, [])

  // Tela sempre ligada durante a navegação (iPhone iOS 16.4+ e Android). Se a tela apagar,
  // o navegador para o GPS — era por isso que a rota caía no iPhone.
  useEffect(() => {
    if (!isNavigating) return
    const nav: any = navigator
    if (!nav.wakeLock?.request) { diag('tela-ligada', { suportado: false }); return }
    let lock: any = null
    let ativo = true
    const pedir = async () => {
      try {
        if (!ativo || document.visibilityState !== 'visible') return
        lock = await nav.wakeLock.request('screen')
        diag('tela-ligada', { ok: true })
        lock.addEventListener?.('release', () => diag('tela-ligada', { liberada: true }))
      } catch (e: any) { diag('tela-ligada', { ok: false, erro: String(e?.message ?? e).slice(0, 80) }) }
    }
    const onVis = () => { if (document.visibilityState === 'visible') pedir() }
    pedir()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      ativo = false
      document.removeEventListener('visibilitychange', onVis)
      try { lock?.release?.() } catch {}
    }
  }, [isNavigating])

  // o mesmo report pode voltar a avisar 10 min depois (rider passa várias vezes no mesmo sítio)
  const marcarAvisado = (id: string) => {
    const set = alertedIncidentIdsRef.current
    set.add(id)
    setTimeout(() => { if (alertedIncidentIdsRef.current === set) set.delete(id) }, 10 * 60_000)
  }

  // Voz do aviso quando NÃO está a navegar (na navegação quem fala é o NavigationScreen)
  const falouReportRef = useRef<string | null>(null)
  useEffect(() => {
    if (isNavigating || !nearbyIncident || incidentPhase !== 'ahead') return
    if (falouReportRef.current === nearbyIncident.id) return
    falouReportRef.current = nearbyIncident.id
    if (isVoiceMuted()) return
    try {
      const label = QUICK_REPORT_TYPES.find(t => t.id === nearbyIncident.type)?.label ?? tx('mapa.incidente')
      const u = new SpeechSynthesisUtterance(tx('mapa.voz_reportFrente', { tipo: label }))
      u.lang = VOZ_LANG[idiomaAtual()] ?? 'en-IE'
      window.speechSynthesis?.speak(u)
    } catch {}
  }, [isNavigating, nearbyIncident, incidentPhase])

  // rumo/velocidade do GPS fora da navegação (a bússola treme demais para isto)
  const freeMotionRef = useRef<{ lat: number; lng: number; t: number; rumo: number | null; vel: number } | null>(null)
  const incidentModeRef = useRef<'rota' | 'livre'>('livre')

  useEffect(() => {
    if (!currentLocation || !currentUserId) return
    try {
      const tr = isNavigating ? trackerRef.current : null
      const pr = isNavigating ? progressRef.current : null
      const pos = isNavigating && posAtualRef.current.lat !== 0 ? posAtualRef.current : currentLocation
      const isMine = (inc: any) => inc?.userId === currentUserId

      // movimento a partir do GPS (para o modo sem navegação)
      const fix = currentFix
      const prevM = freeMotionRef.current
      let rumo: number | null = fix?.heading != null && (fix.speed ?? 0) > 1 ? fix.heading : null
      let vel = fix?.speed ?? 0
      if (prevM) {
        const d = metersBetweenLocal(prevM, currentLocation)
        const dt = (Date.now() - prevM.t) / 1000
        if (fix?.speed == null && dt > 0.5) vel = d / dt
        if (rumo == null && d > 8) rumo = bearingBetween(prevM, currentLocation)
      }
      if (!prevM || metersBetweenLocal(prevM, currentLocation) > 8 || Date.now() - prevM.t > 4000) {
        freeMotionRef.current = { lat: currentLocation.lat, lng: currentLocation.lng, t: Date.now(), rumo: rumo ?? prevM?.rumo ?? null, vel }
      }
      rumo = rumo ?? prevM?.rumo ?? null

      // 1) já há um aviso ativo
      if (nearbyIncident) {
        if (incidentPhase === 'passed') return            // o temporizador fecha sozinho
        const passou = () => {
          diag('report', { id: nearbyIncident.id, fase: 'passou', meu: isMine(nearbyIncident) })
          if (isMine(nearbyIncident)) clearIncidentAlert()   // o próprio report: não pergunta
          else askIncidentNow()
        }
        if (incidentModeRef.current === 'rota' && tr && pr && incidentAlongRef.current != null && !pr.offRoute) {
          const ahead = incidentAlongRef.current - pr.along
          // 12/12: passou, ou está em cima do report (< 20 m) — pergunta "ainda está aí?"
          if (ahead < -15 || metersBetweenLocal(pos, nearbyIncident.location) < 20) { passou(); return }
          const rounded = Math.max(0, Math.round(ahead / 10) * 10)
          setIncidentDist(prev => (prev === rounded ? prev : rounded))
          return
        }
        const dist = metersBetweenLocal(pos, nearbyIncident.location)
        const diff = rumo == null ? 0 : Math.abs(((bearingBetween(pos, nearbyIncident.location) - rumo + 540) % 360) - 180)
        if (dist < 20 || (dist < 120 && diff > 100)) passou()
        else if (dist > 400) clearIncidentAlert()
        else { const r = Math.round(dist / 10) * 10; setIncidentDist(prev => (prev === r ? prev : r)) }
        return
      }

      // 2) procura o próximo report à frente (os do próprio rider ficam de fora)
      const candidates = filteredIncidents.filter(inc =>
        !alertedIncidentIdsRef.current.has(inc.id)
        // 12/12 (Maurício): quem fez o report não é avisado do próprio report (nem voz nem cartão)
        && !isMine(inc)
        && !(inc.voters ?? []).includes(currentUserId)
        && inc.type !== 'confirmed_safe')
      if (!candidates.length) return

      // diagnóstico: o que está perto e porque (não) avisou
      for (const inc of candidates) {
        const d = metersBetweenLocal(pos, inc.location)
        if (d < 400) diag('report-perto', {
          id: inc.id, tipo: inc.type, meu: isMine(inc), dist: Math.round(d),
          angulo: rumo == null ? null : Math.round(Math.abs(((bearingBetween(pos, inc.location) - rumo + 540) % 360) - 180)),
          vel: +vel.toFixed(1), navegando: isNavigating, naRota: !!(tr && pr && !pr.offRoute),
        }, 2000, `rp-${inc.id}`)
      }

      const lite = candidates.map(inc => ({ inc, id: inc.id, lat: inc.location.lat, lng: inc.location.lng }))
      // polícia/trânsito/obra: só avisa quem vai no mesmo sentido de quem reportou
      const mesmoSentido = (r: { inc: Incident }, rumoPassagem: number) => reportAppliesToDirection(r.inc.type, r.inc.heading, rumoPassagem)
      if (tr && pr && !pr.offRoute) {
        const hit = nextReportOnRoute(tr, pr.along, tr.currentSeg, lite, 300, 35, mesmoSentido)
        if (!hit) return
        marcarAvisado(hit.report.id)
        incidentModeRef.current = 'rota'
        incidentAlongRef.current = hit.reportAlong
        setIncidentPhase('ahead')
        setIncidentDist(Math.round(hit.distAhead / 10) * 10)
        setNearbyIncident(hit.report.inc)
        diag('report', { id: hit.report.id, fase: 'aviso', modo: 'rota', dist: Math.round(hit.distAhead) })
        return
      }

      // 3) sem rota (ou fora dela): a andar (> ~5 km/h), na direção do GPS, até 250 m
      if (rumo == null || vel < 1.5) return
      const hit = nextReportAheadFree([pos.lng, pos.lat], rumo, lite, 250, 30, 40, mesmoSentido)
      if (!hit) return
      marcarAvisado(hit.report.id)
      incidentModeRef.current = 'livre'
      incidentAlongRef.current = null
      setIncidentPhase('ahead')
      setIncidentDist(Math.round(hit.dist / 10) * 10)
      setNearbyIncident(hit.report.inc)
      diag('report', { id: hit.report.id, fase: 'aviso', modo: 'livre', dist: Math.round(hit.dist) })
    } catch (e) {
      console.warn('[reports] aviso falhou (navegação segue):', e)
      diag('erro', { onde: 'reports', msg: String((e as any)?.message ?? e) })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation, isNavigating, filteredIncidents, currentUserId, nearbyIncident, incidentPhase])


  // Show category sheet when new pins arrive
  useEffect(() => {
    if (categoryPins.length > 0) setShowCategorySheet(true)
    else setShowCategorySheet(false)
  }, [categoryPins])

  const handleToggleNorth = useCallback(() => {
    setNorthLocked(n => {
      const next = !n
      if (next) {
        // Snap map to North immediately — don't wait for RAF lerp
        headingAtualRef.current = 0
        mapRef.current?.easeTo({ bearing: 0, duration: 300, easing: (t: number) => t })
      }
      return next
    })
    // Always re-engage follow mode when toggling compass during navigation.
    // Without this, if the camera was in free mode (e.g. from a prior zoom),
    // it stays free even after the heading changes.
    if (navegandoRef.current) resumeFollow()
  }, [resumeFollow])

  const CATEGORY_SUGGEST_TERMS: Record<string, string> = {
    charging: 'ev charging station electric vehicle',
    cafe: 'cafe coffee',
    hospital: 'hospital emergency clinic urgent care',
  }

  const searchServiceProvidersFromFirestore = useCallback(async () => {
    setCategorySearchLoading(true)
    onCategorySearching?.(true)
    try {
      const snap = await getDocs(query(collection(db, 'service_providers'), where('status', '==', 'approved')))
      const pins = snap.docs
        .map(d => {
          const p = d.data()
          return {
            lat: p.lat as number,
            lng: p.lng as number,
            name: p.name as string,
            category: tx('mapa.cat_mecanicos'),
            icon: '🔧',
            catKey: 'mechanic',
            address: p.contact ?? p.serviceType ?? '',
          }
        })
        .filter(p => p.lat && p.lng)
      setCategoryPins(pins)
      setShowSearchArea(false)
      if (pins.length > 0 && mapRef.current) {
        const lngs = pins.map(p => p.lng)
        const lats = pins.map(p => p.lat)
        mapRef.current.fitBounds(
          [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
          { padding: 80, maxZoom: 17, duration: 800 }
        )
      }
    } catch {
      setCategoryPins([])
    } finally {
      setCategorySearchLoading(false)
      onCategorySearching?.(false)
    }
  }, [onCategorySearching])

  const searchPartnersFromFirestore = useCallback(async () => {
    setCategorySearchLoading(true)
    onCategorySearching?.(true)
    try {
      const ids = partnerIdsRef.current
      const partners = (await carregarParceiros())
        .filter(p => p.active !== false)
        .filter(p => !ids || ids.includes(p.id))
      const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
      // Dublin bounding box — ensures city-wide coverage regardless of rider position
      const DUBLIN_BBOX = '-6.49,53.23,-6.06,53.55'
      const allPins: Array<{ lat: number; lng: number; name: string; category: string; icon: string; catKey: string; address: string }> = []
      const seen = new Set<string>()  // deduplicate by rounded coords

      const addPin = (lat: number, lng: number, name: string, icon: string, offer: string, addr: string) => {
        const key = `${lat.toFixed(3)}_${lng.toFixed(3)}`
        if (seen.has(key)) return
        seen.add(key)
        allPins.push({ lat, lng, name, category: tx('mapa.cat_parceiros'), icon, catKey: 'partners', address: addr })
      }

      for (const p of partners) {
        const fixas = moradasDe(p)
        if (fixas.length) {
          // moradas registadas no painel admin (o normal para os restaurantes parceiros)
          for (const l of fixas) addPin(l.lat, l.lng, p.name, p.emoji ?? '🍔', p.offer ?? '', `${p.offer ?? ''}${p.offerDetail ? ' · ' + p.offerDetail : ''}${l.address ? ' · ' + l.address : ''}`)
          continue
        }
        if (p.mapboxQuery) {
          const icon = (p.emoji as string) ?? '🤝'
          const offerText = (p.offer as string) ?? ''

          // Strategy 1: Mapbox Search Box suggest (proximity-ranked, good for autocomplete)
          const sessionToken = crypto.randomUUID()
          const sbParams = new URLSearchParams({
            q: p.mapboxQuery as string,
            language: 'en',
            country: 'ie',
            types: 'poi',
            limit: '10',
            bbox: DUBLIN_BBOX,
            session_token: sessionToken,
            access_token: token ?? '',
          })
          try {
            const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/suggest?${sbParams}`)
            const data = await res.json()
            const suggestions: any[] = data.suggestions ?? []
            await Promise.all(suggestions.map(async (sug) => {
              if (!sug.mapbox_id) return
              try {
                const rRes = await fetch(`https://api.mapbox.com/search/searchbox/v1/retrieve/${sug.mapbox_id}?session_token=${sessionToken}&access_token=${token}`)
                const rData = await rRes.json()
                const feat = rData.features?.[0]
                if (!feat?.geometry?.coordinates) return
                const [lng, lat] = feat.geometry.coordinates
                const addr = feat.properties?.full_address || feat.properties?.place_formatted || sug.full_address || ''
                addPin(lat, lng, sug.name || (p.name as string), icon, offerText, `${offerText}${addr ? ' · ' + addr : ''}`)
              } catch { /* skip */ }
            }))
          } catch { /* fall through to strategy 2 */ }

          // Strategy 2: Geocoding V5 with Dublin bbox (better city-wide coverage)
          try {
            const gcUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(p.mapboxQuery as string)}.json?country=ie&bbox=${DUBLIN_BBOX}&limit=10&types=poi&access_token=${token}`
            const gcRes = await fetch(gcUrl)
            const gcData = await gcRes.json()
            for (const feat of (gcData.features ?? [])) {
              const [lng, lat] = feat.center
              const addr = feat.place_name ?? ''
              addPin(lat, lng, feat.text || (p.name as string), icon, offerText, `${offerText}${addr ? ' · ' + addr : ''}`)
            }
          } catch { /* skip */ }

        } else if (p.lat && p.lng) {
          allPins.push({
            lat: p.lat as number, lng: p.lng as number,
            name: p.name as string,
            category: tx('mapa.cat_parceiros'),
            icon: (p.emoji as string) ?? '🤝',
            catKey: 'partners',
            address: (p.offer as string) ?? '',
          })
        }
      }

      setCategoryPins(allPins)
      setShowSearchArea(false)
      if (allPins.length > 0 && mapRef.current) {
        const lngs = allPins.map(p => p.lng)
        const lats = allPins.map(p => p.lat)
        mapRef.current.fitBounds(
          [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
          { padding: 60, maxZoom: 17, duration: 800 }
        )
      }
    } catch {
      setCategoryPins([])
    } finally {
      setCategorySearchLoading(false)
      onCategorySearching?.(false)
    }
  }, [onCategorySearching])

  const doSearchInArea = useCallback(async (query: string, label: string, icon: string, catKey: string) => {
    const map = mapRef.current
    if (!map) return
    const center = map.getCenter()
    const bounds = map.getBounds()
    if (!center || !bounds) return
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    const myId = ++categoryReqRef.current
    setCategorySearchLoading(true)
    onCategorySearching?.(true)
    const sessionToken = crypto.randomUUID()
    const searchQuery = CATEGORY_SUGGEST_TERMS[catKey] ?? query
    const params = new URLSearchParams({
      q: searchQuery,
      language: 'en',
      country: paisAtual(),
      proximity: `${center.lng},${center.lat}`,
      bbox: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(','),
      types: 'poi',
      limit: '20',
      session_token: sessionToken,
      access_token: token ?? '',
    })
    try {
      const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/suggest?${params}`)
      const data = await res.json()
      const suggestions: any[] = data.suggestions ?? []
      if (categoryReqRef.current !== myId) return
      // Retrieve coordinates for each suggestion in parallel
      const pinResults = await Promise.all(
        suggestions.map(async (sug: any) => {
          if (!sug.mapbox_id) return null
          try {
            const rRes = await fetch(
              `https://api.mapbox.com/search/searchbox/v1/retrieve/${sug.mapbox_id}?session_token=${sessionToken}&access_token=${token}`
            )
            const rData = await rRes.json()
            const feat = rData.features?.[0]
            if (!feat?.geometry?.coordinates) return null
            const [lng, lat] = feat.geometry.coordinates
            return {
              lat, lng,
              name: sug.name || '',
              category: label,
              icon,
              catKey,
              address: feat.properties?.full_address || feat.properties?.place_formatted || sug.full_address || '',
            }
          } catch {
            return null
          }
        })
      )
      if (categoryReqRef.current !== myId) return
      const pins = pinResults.filter(Boolean) as Array<{ lat: number; lng: number; name: string; category: string; icon: string; catKey: string; address: string }>
      setCategoryPins(pins)
      setShowSearchArea(false)
      if (pins.length > 0) {
        const lngs = pins.map(p => p.lng)
        const lats = pins.map(p => p.lat)
        mapRef.current?.fitBounds(
          [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
          { padding: 60, maxZoom: 17, duration: 800 }
        )
      }
    } catch {
      if (categoryReqRef.current === myId) setCategoryPins([])
    } finally {
      if (categoryReqRef.current === myId) { setCategorySearchLoading(false); onCategorySearching?.(false) }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onCategorySearching])

  // React to category chip selection from page.tsx
  useEffect(() => {
    if (!searchCategory) {
      setCategoryPins([])
      setShowSearchArea(false)
      return
    }
    if (searchCategory.key === 'partners') { searchPartnersFromFirestore(); return }
    if (searchCategory.key === 'mechanic') { searchServiceProvidersFromFirestore(); return }
    doSearchInArea(searchCategory.query, searchCategory.label, searchCategory.icon, searchCategory.key)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchCategory?.key, (partnerIds ?? []).join(',')])

  useEffect(() => {
    if (!requestNavTo) return
    const { lat, lng } = requestNavTo
    // "Ir ajudar" (SOS do grupo) durante uma navegação: termina a atual e abre a rota até ao amigo
    if (isNavigating) { cancelNavigation(); setAltRoutes([]); setSafeRouteData(null) }
    mapRef.current?.flyTo({ center: [lng, lat], zoom: 15, duration: 800 })
    setPendingNavDest({ lat, lng })
    setShowModeSelector(true)
    setTappedLocation(null)
    onNavRequested?.()
  }, [requestNavTo, onNavRequested])

  // ── Destino vindo de fora: link do Google Maps (Deliveroo → Google Maps → Partilhar/Copiar),
  //    coordenadas, Eircode ou morada. Abre logo o painel de rotas.
  const [lendoDestino, setLendoDestino] = useState(false)
  const abrirDestinoExterno = useCallback(async (texto: string) => {
    setLendoDestino(true); setNavError(null)
    try {
      const d = await resolverDestino(texto)
      let alvo: { lat: number; lng: number } | null = null
      if (d && 'lat' in d) alvo = { lat: d.lat, lng: d.lng }
      else if (d && 'query' in d) {
        // morada completa → sem "Unit…" → sem o nome do restaurante → só rua/zona
        for (const q of variantesMorada(d.query)) {
          const feat = await geocodeAddress(q, currentLocation ?? null)
          if (feat) { const [lng, lat] = feat.geometry.coordinates; alvo = { lat, lng }; break }
        }
      }
      diag('destino-externo', { ok: !!alvo, tipo: d ? ('lat' in d ? 'coords' : 'texto') : 'nada', link: !!findMapsUrl(texto) })
      if (!alvo) { setNavError(tx('mapa.erro_lerDestinoLink')); return }
      if (isNavigating) { cancelNavigation(); setAltRoutes([]); setSafeRouteData(null) }
      setShowSearch(false); setSearchText(''); setSearchSuggestions([])
      mapRef.current?.flyTo({ center: [alvo.lng, alvo.lat], zoom: 15, duration: 800 })
      setPendingNavDest(alvo)
      setShowModeSelector(true)
      setTappedLocation(null)
    } catch {
      setNavError(tx('mapa.erro_lerDestino'))
    } finally { setLendoDestino(false) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation, isNavigating])

  abrirDestinoExternoRef.current = abrirDestinoExterno

  // Partilhar do Android (share target do manifest → /?text=…&url=…), atalho do iOS (?address=)
  // e link de navegação direto: /?dest=D12%20HP78 (Eircode, "lat,lng" ou morada; ?q= também serve)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const chaves = ['dest', 'q', 'address', 'title', 'text', 'url']
    const recebido = chaves.map(k => sp.get(k)).filter(Boolean).join('\n')
    if (!recebido.trim()) return
    if (sp.get('dest') || sp.get('q')) diag('link-navegacao', { dest: (sp.get('dest') || sp.get('q'))!.slice(0, 60) })
    const limpo = new URL(window.location.href)
    chaves.forEach(k => limpo.searchParams.delete(k))
    window.history.replaceState({}, '', limpo.toString())
    abrirDestinoExterno(recebido)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // botão "Colar destino": lê o que foi copiado no Google Maps (o iPhone pede para confirmar "Colar")
  const colarDestino = useCallback(async () => {
    try {
      const t = await navigator.clipboard.readText()
      if (!t?.trim()) { setNavError(tx('mapa.busca_nadaCopiado')); return }
      abrirDestinoExterno(t)
    } catch {
      setNavError(tx('mapa.busca_semAcessoClipboard'))
    }
  }, [abrirDestinoExterno])

  useEffect(() => {
    onNavigationChange?.(isNavigating)
    ;(window as any).__zivoNavegando = isNavigating   // a atualização automática espera pelo fim da navegação
  }, [isNavigating, onNavigationChange])

  useEffect(() => {
    onModeSelectorChange?.(showModeSelector)
  }, [showModeSelector, onModeSelectorChange])

  // Reset camera to top-down when mode selector opens
  useEffect(() => {
    if (showModeSelector && !isNavigating && mapRef.current) {
      mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 600, easing: (t: number) => t })
    }
  }, [showModeSelector, isNavigating])

  // Clear alt routes when mode selector closes
  useEffect(() => {
    if (!showModeSelector) {
      setAltRoutes([])
      setSelectedAltIdx(0)
    }
  }, [showModeSelector])

  const followedMember = followUserId ? groupMembers.find(m => m.userId === followUserId) ?? null : null
  const currentStep = navSteps[currentStepIdx]
  maneuverRef.current = { type: currentStep?.maneuver?.type ?? null, modifier: currentStep?.maneuver?.modifier ?? null }

  return (
    <div className="relative w-full h-full">
      <Map
        ref={mapRef}
        onLoad={(e: any) => {
          const m = e.target
          registarIconesReport(m)
          aplicarVisualGoogle(m, mapaNoiteRef.current)
          // a cada troca dia/noite o estilo recarrega: volta a pôr as cores do Google
          m.on('style.load', () => aplicarVisualGoogle(m, mapaNoiteRef.current))
        }}
        initialViewState={vistaInicial}
        style={{ width: '100%', height: '100%' }}
        mapStyle={mapStyle}
        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
        onClick={handleMapClick}
        onTouchMove={moverToqueLongo}
        onTouchEnd={cancelarToqueLongo}
        onTouchCancel={cancelarToqueLongo}
        onMouseDown={iniciarToqueLongo}
        onMouseMove={moverToqueLongo}
        onMouseUp={cancelarToqueLongo}
        onTouchStart={(e: any) => {
          iniciarToqueLongo(e)
          if (snapTimerRef.current !== null) {
            // Re-center button tap bubbles here — don't cancel the snap we just started
            if (snapFromResumeRef.current) return
            clearTimeout(snapTimerRef.current)
            snapTimerRef.current = null
            if (navegandoRef.current) { setShowReCenter(true) }
            return
          }
          if (navegandoRef.current && !navMapFreeRef.current) {
            navMapFreeRef.current = true
            setNavMapFree(true)
            setShowReCenter(true)
          }
        }}
        onDragStart={() => {
          // Don't cancel a resumeFollow snap in progress (only 160ms window, accidental during tap)
          if (snapTimerRef.current !== null && !snapFromResumeRef.current) {
            clearTimeout(snapTimerRef.current); snapTimerRef.current = null
          }
          if (!isNavigating) { autoFollowRef.current = false; setAutoFollow(false) }
          if (isNavigating) { navMapFreeRef.current = true; setNavMapFree(true); setShowReCenter(true) }
          if (tapTimerRef.current) { clearTimeout(tapTimerRef.current); tapTimerRef.current = null }
          cancelarToqueLongo()
          if (!longPressRef.current.fired) setTappedLocation(null)
        }}
        onZoomStart={(e: any) => {
          // Cancel only user-initiated zooms; never cancel a resumeFollow snap
          if (e.originalEvent && snapTimerRef.current !== null && !snapFromResumeRef.current) {
            clearTimeout(snapTimerRef.current); snapTimerRef.current = null
          }
          if (isNavigating && e.originalEvent) { userPinchedRef.current = true; navMapFreeRef.current = true; setNavMapFree(true); setShowReCenter(true) }
        }}
        // Na navegação a câmera se move a cada quadro (jumpTo) e o mapa dispara "fim de movimento"
        // a cada quadro. Atualizar estado aqui redesenhava o mapa inteiro ~50x/s — por isso só
        // atualiza quando o valor muda de verdade e ignora movimentos da própria câmera.
        onZoomEnd={(e: any) => {
          const z = mapRef.current?.getZoom() ?? 14
          setCurrentZoom(prev => (Math.abs(prev - z) < 0.25 ? prev : z))
          if (isNavigating && e.originalEvent) setShowNavAlts(z < 14.5)
        }}
        onMoveEnd={(e: any) => {
          if (searchCategory && !isNavigating && e.originalEvent) setShowSearchArea(true)
          if (isNavigating && !e.originalEvent) return
          const b = mapRef.current?.getBearing() ?? 0
          setMapBearing(prev => (Math.abs(((b - prev + 540) % 360) - 180) < 2 ? prev : b))
        }}
        onRotateEnd={(e: any) => {
          if (isNavigating && !e?.originalEvent) return
          const b = mapRef.current?.getBearing() ?? 0
          setMapBearing(prev => (Math.abs(((b - prev + 540) % 360) - 180) < 2 ? prev : b))
        }}
        interactiveLayerIds={interactiveLayerIds}
      >

        {/* Traffic layer — only when user explicitly toggles it (never auto-enabled during nav: tiles are heavy) */}
        {showTraffic && (
          <Source id="mapbox-traffic" type="vector" url="mapbox://mapbox.mapbox-traffic-v1">
            <Layer
              id="traffic-layer"
              type="line"
              source-layer="traffic"
              filter={[
                'step', ['zoom'],
                ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
                12,
                ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
                14,
                ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
              ] as any}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-width': [
                  'interpolate', ['linear'], ['zoom'],
                  10, ['match', ['get', 'class'], ['motorway', 'trunk'], 3, 'primary', 2, 1.5],
                  14, ['match', ['get', 'class'], ['motorway', 'trunk'], 5, 'primary', 4, 3],
                  17, ['match', ['get', 'class'], ['motorway', 'trunk'], 8, 'primary', 6, 5],
                ],
                'line-color': ['match', ['get', 'congestion'],
                  'low', '#00c853',
                  'moderate', '#ffab00',
                  'heavy', '#ff6d00',
                  'severe', '#d50000',
                  '#aaaaaa',
                ],
                'line-opacity': [
                  'interpolate', ['linear'], ['zoom'],
                  10, 0.8,
                  14, 0.9,
                  17, 1.0,
                ],
              } as any}
            />
          </Source>
        )}

        {/* Risk Zones — dimmed 13-14, full at 15+ */}
        {showZones && currentZoom >= ZONE_AREA_MIN_ZOOM && (
          <Source id="zones" type="geojson" data={zonesGeoJSON}>
            <Layer id="zones-fill" type="fill" paint={{
              'fill-color': ['match', ['get', 'level'], 'high', '#ef4444', 'medium', '#f97316', '#eab308'],
              'fill-opacity': currentZoom >= 15 ? 0.22 : 0.10,
            }} />
            <Layer id="zones-line" type="line" paint={{
              'line-color': ['match', ['get', 'level'], 'high', '#dc2626', 'medium', '#ea580c', '#ca8a04'],
              'line-width': 2,
              'line-opacity': currentZoom >= 15 ? 0.55 : 0.25,
            }} />
            <Layer id="zone-labels" type="symbol" layout={{
              'text-field': ['get', 'name'], 'text-size': 10,
              'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
              'text-anchor': 'center', 'text-max-width': 8,
            }} paint={{
              'text-color': ['match', ['get', 'level'], 'high', '#ef4444', 'medium', '#f97316', '#eab308'],
              'text-halo-color': 'rgba(0,0,0,0.9)', 'text-halo-width': 1.5,
            }} />
          </Source>
        )}

        {/* Permanent zones — zoom-gated */}
        {showZones && currentZoom >= ZONE_AREA_MIN_ZOOM && <Source id="perm-zones" type="geojson" data={permanentZonesGeoJSON}>
          <Layer id="perm-zones-fill" type="fill" paint={{
            'fill-color': ['match', ['get', 'level'],
              'critical', '#ef4444',
              'high', '#ef4444',
              'medium', '#f97316',
              '#eab308',
            ],
            'fill-opacity': currentZoom >= 15 ? 0.18 : 0.08,
          }} />
          <Layer id="perm-zones-line" type="line" paint={{
            'line-color': ['match', ['get', 'level'],
              'critical', '#dc2626',
              'high', '#dc2626',
              'medium', '#ea580c',
              '#ca8a04',
            ],
            'line-width': 1.5,
            'line-opacity': currentZoom >= 15 ? 0.55 : 0.25,
            'line-dasharray': [3, 2],
          }} />
          <Layer id="perm-zones-labels" type="symbol" layout={{
            'text-field': ['get', 'name'], 'text-size': 10,
            'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
            'text-anchor': 'center', 'text-max-width': 8,
          }} paint={{
            'text-color': ['match', ['get', 'level'],
              'critical', '#f87171',
              'high', '#f87171',
              'medium', '#fb923c',
              '#fbbf24',
            ],
            'text-halo-color': 'rgba(0,0,0,0.9)', 'text-halo-width': 1.5,
          }} />
        </Source>}

        <SafeBoundary name="zonas-no-mapa">
        {/* Zonas do Firestore — ÁREA a partir do zoom ZONE_AREA_MIN_ZOOM, PONTO quando mais afastado.
            Tudo em camadas do mapa (GPU): antes cada zona era um elemento HTML com sombra por cima do
            mapa, o que deixava arrastar e dar zoom pesado com muitas zonas. */}
        {showZones && (
          <Source id="fs-zones" type="geojson" data={firestoreZonesGeoJSON}>
            <Layer id="fs-zones-fill" type="fill" minzoom={ZONE_AREA_MIN_ZOOM} paint={{
              'fill-color': ['match', ['get', 'level'],
                'critical', '#ef4444', 'high', '#ef4444', 'medium', '#f97316', '#eab308'],
              'fill-opacity': ['interpolate', ['linear'], ['zoom'],
                ZONE_AREA_MIN_ZOOM, ['case', ['==', ['get', 'off'], true], 0.04, 0.14],
                14, ['case', ['==', ['get', 'off'], true], 0.06, 0.22]],
            } as any} />
            <Layer id="fs-zones-line" type="line" minzoom={ZONE_AREA_MIN_ZOOM} paint={{
              'line-color': ['match', ['get', 'level'],
                'critical', '#dc2626', 'high', '#dc2626', 'medium', '#ea580c', '#ca8a04'],
              'line-width': ['interpolate', ['linear'], ['zoom'], ZONE_AREA_MIN_ZOOM, 1, 15, 2],
              'line-opacity': ['case', ['==', ['get', 'off'], true], 0.25, 0.6],
            } as any} />
          </Source>
        )}
        {showZones && (
          <Source id="fs-zone-pins" type="geojson" data={firestoreZonePinsGeoJSON}>
            <Layer id="fs-zone-pins" type="circle" maxzoom={ZONE_AREA_MIN_ZOOM} paint={{
              'circle-radius': 7,
              'circle-color': ['match', ['get', 'level'],
                'critical', '#ef4444', 'high', '#ef4444', 'medium', '#f97316', '#eab308'],
              'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff',
              'circle-opacity': ['case', ['==', ['get', 'off'], true], 0.35, 1],
              'circle-stroke-opacity': ['case', ['==', ['get', 'off'], true], 0.35, 1],
            } as any} />
          </Source>
        )}

        {/* Zone center pins — ONLY clickable element of each zone (fills are visual-only) */}
        {showZones && !isNavigating && visiblePermZones.map(pz => {
          const level = getRiskLevelActual(pz, currentHour)
          const emoji = level === 'critical' ? '🔴' : level === 'high' ? '🔴' : level === 'medium' ? '🟠' : '🟡'
          const borderColor = level === 'critical' || level === 'high' ? '#ef4444' : PERM_ZONE_COLORS[level]?.fill ?? '#f97316'
          return (
            <Marker /* i18n-ok */ key={`pin-pz-${pz.id}`} longitude={pz.lng} latitude={pz.lat} anchor="bottom">
              <div
                onClick={(e) => {
                  e.stopPropagation()
                  setSelectedPermZone(pz)
                  setSelectedZone(null)
                  setSelectedIncident(null)
                  setTappedLocation(null)
                  onPanelChange?.(true)
                }}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center',
                  cursor: 'pointer', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.4))',
                }}
              >
                <div style={{
                  width: 28, height: 28, borderRadius: '50%',
                  background: 'var(--surface)', border: `2px solid ${borderColor}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 13,
                }}>
                  {emoji}
                </div>
                <div style={{ width: 0, height: 0, borderLeft: '4px solid transparent', borderRight: '4px solid transparent', borderTop: `6px solid ${borderColor}` }} />
              </div>
            </Marker>
          )
        })}
        {showZones && !isNavigating && RISK_ZONES.map(z => {
          const centroid = polygonCentroid(z.polygon)
          const emoji = z.level === 'high' ? '🟠' : z.level === 'medium' ? '🟡' : '🟢'
          const borderColor = ZONE_COLORS[z.level]?.stroke ?? '#f97316'
          return (
            <Marker /* i18n-ok */ key={`pin-z-${z.id}`} longitude={centroid.lng} latitude={centroid.lat} anchor="bottom">
              <div
                onClick={(e) => {
                  e.stopPropagation()
                  setSelectedZone(z)
                  setSelectedIncident(null)
                  setTappedLocation(null)
                  setSelectedPermZone(null)
                  onPanelChange?.(true)
                }}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center',
                  cursor: 'pointer', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.4))',
                }}
              >
                <div style={{
                  width: 28, height: 28, borderRadius: '50%',
                  background: 'var(--surface)', border: `2px solid ${borderColor}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 13,
                }}>
                  {emoji}
                </div>
                <div style={{ width: 0, height: 0, borderLeft: '4px solid transparent', borderRight: '4px solid transparent', borderTop: `6px solid ${borderColor}` }} />
              </div>
            </Marker>
          )
        })}

        </SafeBoundary>

        {/* Alternative routes — shown when mode selector is open */}
        {/* Pré-visualização das rotas (como no Google): todas as alternativas a cinzento-azulado,
            e a ESCOLHIDA desenhada por cima. A ordem das camadas no Mapbox é a de criação, por isso
            a escolhida é uma camada própria ('rota-escolhida') e a segura apagada vai por baixo dela. */}
        {showModeSelector && altRoutes.map((route, i) => (
          <Source /* i18n-ok */ key={`alt-${i}`} id={`alt-route-${i}`} type="geojson" data={asFeature(route.geometry)}>
            <Layer /* i18n-ok */ id={`alt-casing-${i}`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': cores.alternativaBorda, 'line-width': 7, 'line-opacity': 0.9 }} />
            <Layer /* i18n-ok */ id={`alt-line-${i}`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': cores.alternativa, 'line-width': 4, 'line-opacity': 1 }} />
          </Source>
        ))}
        {showModeSelector && altRoutes[selectedAltIdx] && (
          <Source id="rota-escolhida" type="geojson" data={asFeature(altRoutes[selectedAltIdx].geometry)}>
            <Layer id="rota-escolhida-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': rotaContorno, 'line-width': 10,
                'line-opacity': safeRouteData && previewChoice === 'safe' ? 0 : 1 }} />
            <Layer id="rota-escolhida-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': rotasComZona[selectedAltIdx] ? '#e37400' : rotaAzul, 'line-width': 6,
                'line-opacity': safeRouteData && previewChoice === 'safe' ? 0 : 1 }} />
          </Source>
        )}
        {/* 13/12: trecho da rota escolhida DENTRO de uma zona — vermelho forte com tracejado branco (destaca-se do rosa da zona) */}
        {showModeSelector && altRoutes[selectedAltIdx] && (rotasInfo[selectedAltIdx]?.trechos.length ?? 0) > 0 && !(safeRouteData && previewChoice === 'safe') && (
          <Source id="rota-trechos-zona" type="geojson" data={{ type: 'FeatureCollection', features: rotasInfo[selectedAltIdx].trechos.map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })) } as any}>
            <Layer id="rota-trechos-zona-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': '#c5221f', 'line-width': 7, 'line-opacity': 1 }} />
            <Layer id="rota-trechos-zona-trac" type="line" layout={{ 'line-cap': 'butt', 'line-join': 'round' }}
              paint={{ 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [1.5, 2.5], 'line-opacity': 0.9 }} />
          </Source>
        )}

        {/* Rota segura: verde e por cima quando é a escolhida; apagada e POR BAIXO da escolhida quando o rider escolheu a rápida */}
        {showModeSelector && safeRouteData && altRoutes[selectedAltIdx] && (
          <Source id="safe-route" type="geojson" data={asFeature(safeRouteData.geometry)}>
            <Layer id="safe-route-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              beforeId={previewChoice === 'fast' ? 'rota-escolhida-casing' : undefined}
              paint={{ 'line-color': '#0a4a2a', 'line-width': previewChoice === 'safe' ? 11 : 8,
                'line-opacity': previewChoice === 'safe' ? 0.9 : 0.35 }} />
            <Layer id="safe-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              beforeId={previewChoice === 'fast' ? 'rota-escolhida-casing' : undefined}
              paint={{ 'line-color': '#1a9c5b', 'line-width': previewChoice === 'safe' ? 7 : 5,
                'line-opacity': previewChoice === 'safe' ? 1 : 0.55 }} />
          </Source>
        )}

        {/* Safe route midpoint label */}
        {showModeSelector && safeRouteData && (() => {
          const coords: [number, number][] = safeRouteData.geometry.coordinates
          const mid = coords[Math.floor(coords.length / 2)]
          return (
            <Marker longitude={mid[0]} latitude={mid[1]} anchor="center">
              <div onClick={() => setPreviewChoice('safe')} style={{
                background: previewChoice === 'safe' ? '#1a6b4a' : '#ffffff', color: previewChoice === 'safe' ? 'white' : '#1a6b4a',
                border: previewChoice === 'safe' ? 'none' : '1px solid #1a6b4a', cursor: 'pointer', pointerEvents: 'auto',
                padding: '5px 12px', borderRadius: 16,
                fontSize: 12, fontWeight: 800,
                boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                whiteSpace: 'nowrap',
              }}>
                🛡️ {Math.ceil(safeRouteData.duration / 60)} min
              </div>
            </Marker>
          )
        })()}

        {/* Alt route midpoint labels (selectable) */}
        {showModeSelector && altRoutes.map((route, i) => {
          const coords: [number, number][] = route.geometry.coordinates
          const mid = coords[Math.floor(coords.length / 2)]
          const isSel = i === selectedAltIdx
          if (safeRouteData && route === safeRouteData) return null   // já tem a etiqueta 🛡️
          const livre = rotasComZona[i] === false   // alternativa sem zona: verde, não laranja
          const corSel = livre ? '#188038' : '#d97706'
          return (
            <Marker /* i18n-ok */ key={`alt-lbl-${i}`} longitude={mid[0]} latitude={mid[1]} anchor="center">
              <div
                onClick={() => { setSelectedAltIdx(i); handleRouteSelected(i); if (safeRouteData) setPreviewChoice('fast') }}
                style={{
                  background: isSel && !(safeRouteData && previewChoice === 'safe') ? corSel : 'white',
                  color: isSel && !(safeRouteData && previewChoice === 'safe') ? 'white' : '#333',
                  border: isSel && !(safeRouteData && previewChoice === 'safe') ? 'none' : '1px solid #ccc',
                  padding: '5px 10px', borderRadius: 20,
                  fontWeight: 700, fontSize: 13,
                  boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                  cursor: 'pointer', whiteSpace: 'nowrap',
                  pointerEvents: 'auto',
                }}
              >
                {rotasComZona[i] ? '⚠ ' : ''}{Math.ceil(route.duration / 60)} min
              </div>
            </Marker>
          )
        })}

        {/* Alternativa durante a navegação (cinzento, como no Google Maps) — por baixo da rota.
            beforeId: a alternativa aparece a meio da navegação e o Mapbox punha-a POR CIMA da linha
            azul nos troços em comum (= "pedaços cinza" na rota, 29/11). */}
        {isNavigating && altList.map((alt, i) => (
          <Source /* i18n-ok */ key={`alt-route-${i}`} id={`alt-route-${i}`} type="geojson" data={asFeature(alt.route.geometry)}>
            <Layer /* i18n-ok */ id={`alt-route-casing-${i}`} type="line" beforeId={routeCongestionGeoJSON ? 'route-line-casing' : undefined} layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': cores.alternativaBorda, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 10, 18, 15] as any }} />
            <Layer /* i18n-ok */ id={`alt-route-line-${i}`} type="line" beforeId={routeCongestionGeoJSON ? 'route-line-casing' : undefined} layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': cores.alternativa, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 16, 7, 18, 11] as any }} />
          </Source>
        ))}
        {isNavigating && altList.map((alt, i) => {
          const d = alt.deltaS
          const base = Math.abs(d) < 60 ? t('mapa.alt_mesmoTempo') : d > 0 ? `+${Math.round(d / 60)} min` : t('mapa.alt_maisRapida', { n: Math.round(-d / 60) })
          const zm = alt.zoneM ?? 0
          const txt = zm > 0 ? `${base} · ⚠️ ` + t('mapa.alt_emZona', { dist: zm >= 1000 ? (zm / 1000).toFixed(1) + ' km' : Math.round(zm / 10) * 10 + ' m' }) : base
          return (
            <Marker /* i18n-ok */ key={`alt-lbl-${i}`} longitude={alt.label[0]} latitude={alt.label[1]} anchor="bottom">
              <button onClick={(e) => { e.stopPropagation(); switchToAlt(i); toast(t('mapa.alt_escolhida')) }}
                style={{ background: 'white', color: d < -59 ? '#188038' : '#3c4043', border: 'none', borderRadius: 10, padding: '5px 9px', fontSize: 13, fontWeight: 700, boxShadow: '0 2px 6px rgba(0,0,0,0.3)', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                {txt}
              </button>
            </Marker>
          )
        })}

        {/* Linha da rota estilo Google Maps: azul; laranja/vermelho só onde há trânsito */}
        {routeCongestionGeoJSON && (
          <Source id="route" type="geojson" data={routeCongestionGeoJSON}>
            {/* a navegar: ponta reta (a ponta redonda desenhava ~6 m de linha ATRÁS do corte = "rabo") */}
            <Layer id="route-line-casing" type="line"
              layout={{ 'line-cap': isNavigating ? 'butt' : 'round', 'line-join': 'round' }}
              paint={{ 'line-color': rotaContorno, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 7, 16, 14, 18, 23] as any }} />
            <Layer id="route-line" type="line"
              layout={{ 'line-cap': isNavigating ? 'butt' : 'round', 'line-join': 'round' }}
              paint={{
                'line-color': ['match', ['get', 'congestion'],
                  'moderate', '#f29900',
                  'heavy', '#d93025',
                  'severe', '#a50e0e',
                  rotaAzul,
                ] as any,
                'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4.5, 16, 10, 18, 17] as any,
              }} />
          </Source>
        )}

        <SafeBoundary name="reports-no-mapa">
        {/* Incidents */}
        <Source id="incidents" type="geojson" data={incidentsGeoJSON}>
          {showHeatmap ? (
            <Layer id="incidents-heat" type="heatmap" paint={{
              'heatmap-weight': 0.8, 'heatmap-radius': 35,
              'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
                0, 'rgba(0,0,0,0)', 0.4, '#3b82f6', 0.65, '#f97316', 1, '#ef4444'],
              'heatmap-opacity': 0.8,
            }} />
          ) : (
            <Layer id="incidents-circle" type="symbol" layout={{
              // ícone desenhado de cada tipo (policial, ladrão, buraco, obra…) — imagens 'rep-<tipo>'
              'icon-image': ['concat', 'rep-', ['get', 'type']],
              'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.32, 14, 0.45, 16, 0.6, 18, 0.75],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'icon-pitch-alignment': 'viewport',
            } as any} />
          )}
        </Source>

        </SafeBoundary>

        {/* Destination marker — bounces on appear */}
        {navDest && (
          <Marker longitude={navDest.lng} latitude={navDest.lat} anchor="bottom">
            <div style={{ textAlign: 'center', pointerEvents: 'none', animation: 'pinBounce 0.55s ease-out', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {(hasArrived || (remainingDist > 0 && remainingDist < 300)) && numeroDaPorta(navDestName) && (
                <div style={{ background: '#111827', color: '#fff', fontWeight: 800, fontSize: 13, borderRadius: 8, padding: '2px 8px', marginBottom: 2, boxShadow: '0 2px 6px rgba(0,0,0,0.4)', whiteSpace: 'nowrap' }}>
                  {t('mapa.numeroPorta')} {numeroDaPorta(navDestName)}
                </div>
              )}
              <div style={{ fontSize: 30, filter: 'drop-shadow(0 3px 8px rgba(0,0,0,0.5))' }}>📍</div>
            </div>
          </Marker>
        )}

        {/* Tapped location pin (pending) */}
        {tappedLocation && !isNavigating && (
          <Marker longitude={tappedLocation.lng} latitude={tappedLocation.lat} anchor="bottom">
            <div style={{ fontSize: 26, filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.6))', pointerEvents: 'none', opacity: 0.9 }}>📍</div>
          </Marker>
        )}

        {/* Pending nav dest pin (mode selector open) */}
        {pendingNavDest && showModeSelector && (
          <Marker longitude={pendingNavDest.lng} latitude={pendingNavDest.lat} anchor="bottom">
            <div style={{ fontSize: 28, filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.6))', pointerEvents: 'none' }}>📍</div>
          </Marker>
        )}

        {/* Usuário — seta com animação própria durante a navegação */}
        <UserPuck
          noite={mapaNoite}
          navigating={isNavigating}
          posRef={posAtualRef}
          headingRef={headingAtualRef}
          northLocked={northLocked}
          fallback={currentLocation}
          idlePin={<RiderPin name="Eu" />}
        />

        <SafeBoundary name="riders-e-categorias">
        {/* Group member markers */}
        {groupMembers.filter(m => m.userId !== currentUserId && Number.isFinite(m.lat) && Number.isFinite(m.lng)).map(member => (
          <Marker key={member.userId} longitude={member.lng} latitude={member.lat} anchor="bottom"
            onClick={onFollowChange ? (e) => {
              e.originalEvent.stopPropagation()
              const next = member.userId === followUserId ? null : member.userId
              onFollowChange(next)
              if (next) { autoFollowRef.current = false; setAutoFollow(false) }
            } : undefined}
          >
            <div style={{ pointerEvents: onFollowChange ? 'auto' : 'none', cursor: onFollowChange ? 'pointer' : 'default' }}>
              <RiderPin name={member.name} />
            </div>
          </Marker>
        ))}

        {/* Emergency markers */}
        {Object.entries(emergencies).map(([uid, em]) => (
          <Marker key={uid} longitude={em.lng} latitude={em.lat} anchor="center">
            <div style={{ fontSize: 28, filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))', pointerEvents: 'none' }}>🚨</div>
          </Marker>
        ))}

        {/* Nearby riders during navigation — Waze-style small circle dots, no labels.
            minzoom=15 hides them automatically on zoom out; opacity 0.85 keeps route visible. */}
        {isNavigating && (
          <Source
            id="nav-riders"
            type="geojson"
            data={nearbyNavRidersGeoJSON}
          >
            <Layer
              id="nav-riders-dots"
              type="circle"
              minzoom={15}
              paint={{
                'circle-radius': 5,
                'circle-color': '#4f8ef7',
                'circle-opacity': 0.85,
                'circle-stroke-width': 1.5,
                'circle-stroke-color': '#ffffff',
              }}
            />
          </Source>
        )}

        {/* Riders online (fora do grupo) — camada do mapa (GPU), aparece só de perto */}
        <Source id="global-riders" type="geojson" data={globalRidersGeoJSON}>
          <Layer id="global-riders-dots" type="circle" minzoom={15} paint={{
            'circle-radius': 8, 'circle-color': '#f59e0b',
            'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff',
          }} />
        </Source>

        {/* Category search pins — tap opens info sheet, not auto-navigation */}
        {/* Anúncio: parceiros patrocinados perto (só plano Free, fora da navegação) */}
        <SponsoredPins ativo={anuncios && !isNavigating && !showModeSelector} aqui={currentLocation ?? null} onSelect={p => { setPosEntrega(null); setSponsorSel(p) }} />

        {categoryPins.map((pin, i) => {
          const color = CAT_COLORS[pin.catKey] ?? '#d97706'
          return (
            <Marker /* i18n-ok */ key={`cat_${i}`} longitude={pin.lng} latitude={pin.lat} anchor="bottom">
              <div
                onClick={(e) => {
                  e.stopPropagation()
                  setTappedLocation({ lat: pin.lat, lng: pin.lng, name: pin.name, address: pin.address, loading: false })
                }}
                style={{ textAlign: 'center', cursor: 'pointer' }}
              >
                <div style={{
                  width: 32, height: 32, borderRadius: '50%',
                  background: color, border: '2px solid white',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 16,
                }}>{pin.icon}</div>
                <div style={{
                  fontSize: 9, fontWeight: 700, color: 'white',
                  background: color, borderRadius: 4,
                  padding: '1px 5px', whiteSpace: 'nowrap',
                  maxWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis',
                  marginTop: 2,
                }}>{pin.name}</div>
              </div>
            </Marker>
          )
        })}

        </SafeBoundary>

        {/* Nav alternative routes — gray lines when zoomed out during navigation */}
        {isNavigating && showNavAlts && navAltRoutes.map((route, i) => {
          if (i === navRouteIdx) return null
          return (
            <Source /* i18n-ok */ key={`nav-alt-${i}`} id={`nav-alt-${i}`} type="geojson"
              data={asFeature(route.geometry)}>
              <Layer /* i18n-ok */ id={`nav-alt-casing-${i}`} type="line"
                beforeId={routeCongestionGeoJSON ? 'route-line-casing' : undefined}
                layout={{ 'line-cap': 'round', 'line-join': 'round' }}
                paint={{ 'line-color': cores.alternativaBorda, 'line-width': 7, 'line-opacity': 0.9 }} />
              <Layer /* i18n-ok */ id={`nav-alt-line-${i}`} type="line"
                beforeId={routeCongestionGeoJSON ? 'route-line-casing' : undefined}
                layout={{ 'line-cap': 'round', 'line-join': 'round' }}
                paint={{ 'line-color': cores.alternativa, 'line-width': 5, 'line-opacity': 1 }} />
            </Source>
          )
        })}
        {isNavigating && showNavAlts && navAltRoutes.map((route, i) => {
          if (i === navRouteIdx) return null
          const coords: [number, number][] = route.geometry.coordinates
          const mid = coords[Math.floor(coords.length / 2)]
          return (
            <Marker /* i18n-ok */ key={`nav-alt-lbl-${i}`} longitude={mid[0]} latitude={mid[1]} anchor="center">
              <div
                onClick={() => switchNavRoute(i)}
                style={{
                  background: 'white', color: '#333',
                  border: '1px solid #ccc',
                  padding: '5px 12px', borderRadius: 20,
                  fontWeight: 700, fontSize: 13,
                  boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                  cursor: 'pointer', whiteSpace: 'nowrap',
                  pointerEvents: 'auto',
                }}
              >
                {/* i18n-ok */}{Math.ceil(route.duration / 60)} min · {(route.distance / 1000).toFixed(1)} km
              </div>
            </Marker>
          )
        })}
        {/* 08/12: ponto de partida escolhido (simulação) */}
        {partida && showModeSelector && !isNavigating && (
          <Marker longitude={partida.lng} latitude={partida.lat} anchor="bottom">
            <div style={{ background: '#1a73e8', color: '#fff', fontWeight: 800, fontSize: 12, padding: '5px 9px', borderRadius: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.35)', border: '2px solid #fff' }}>{t('mapa.marcadorPartida')}</div>
          </Marker>
        )}
      </Map>

      {/* 08/12: navegação simulada — aviso, velocidade e parar */}
      {isNavigating && simulando && (
        <div style={{ position: 'fixed', left: 10, top: '46%', zIndex: 1700, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ background: '#7c3aed', color: '#fff', fontSize: 12, fontWeight: 800, padding: '6px 10px', borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.3)' }}>{t('mapa.simulacao')}</div>
          <button onClick={() => setSimVel(v => (v === 1 ? 3 : v === 3 ? 6 : 1))}
            style={{ background: '#fff', color: '#3c4043', border: 'none', fontSize: 13, fontWeight: 800, padding: '8px 10px', borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.25)', cursor: 'pointer' }}>
            ⏩ {simVel}×
          </button>
          <button onClick={() => cancelNavigation()}
            style={{ background: '#fff', color: '#d93025', border: 'none', fontSize: 13, fontWeight: 800, padding: '8px 10px', borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.25)', cursor: 'pointer' }}>
            {t('mapa.parar')}
          </button>
        </div>
      )}

      <SafeBoundary name="seletor-de-rota">
      {/* Transport mode selector (full-screen overlay) */}
      {/* 08/12: a escolher a partida — o painel sai da frente e o mapa fica livre para tocar */}
      {showModeSelector && escolhendoNoMapa && (<>
        <div style={{ position: 'fixed', left: 0, right: 0, top: 0, zIndex: 1600, background: '#fff', padding: 'calc(12px + env(safe-area-inset-top)) 16px 12px', boxShadow: '0 2px 12px rgba(0,0,0,0.2)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#202124' }}>{escolhendoNoMapa === 'de' ? t('mapa.escolherPartida') : t('mapa.escolherDestino')}</div>
            <div style={{ fontSize: 12, color: '#5f6368' }}>{t('mapa.ajustarNoMapa')}</div>
          </div>
          <button onClick={() => setEscolhendoNoMapa(null)} aria-label={t('cancel')} style={{ width: 36, height: 36, borderRadius: 18, background: '#f1f3f4', border: 'none', fontSize: 16, color: '#3c4043', cursor: 'pointer' }}>✕</button>
        </div>
        {/* pino fixo no centro do mapa (o mapa mexe por baixo) */}
        <div ref={pinoCentroRef} style={{ position: 'fixed', left: '50%', top: '50%', width: 0, height: 0, zIndex: 1550, pointerEvents: 'none' }}>
          <div style={{ position: 'absolute', left: -18, top: -44, fontSize: 36, lineHeight: 1, filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.4))' }}>📍</div>
          <div style={{ position: 'absolute', left: -4, top: -2, width: 8, height: 4, borderRadius: '50%', background: 'rgba(0,0,0,0.35)' }} />
        </div>
        <div style={{ position: 'fixed', left: 16, right: 16, bottom: 'calc(20px + env(safe-area-inset-bottom))', zIndex: 1600 }}>
          <button onClick={confirmarPontoNoMapa} style={{ width: '100%', padding: '14px 0', borderRadius: 26, border: 'none', background: '#0b57d0', color: '#fff', fontSize: 16, fontWeight: 700, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', cursor: 'pointer' }}>Ok</button>
        </div>
      </>)}
      {/* 09/12: pesquisa para mudar De/Para (Sua localização, Escolher no mapa, Casa/Trabalho, recentes) */}
      {showModeSelector && (
        <MapSearchBar
          userLocation={currentLocation ?? undefined}
          controlado={{
            aberto: seletorPonto !== null,
            onFechar: () => setSeletorPonto(null),
            titulo: seletorPonto === 'para' ? t('mapa.escolherDestino') : t('mapa.escolherPartida'),
            extras: [
              ...(currentLocation && (seletorPonto === 'de' || partida) ? [{ icone: '🔵', texto: t('mapa.suaLocalizacao'), onClick: () => usarMinhaLocalizacaoEm(seletorPonto!) }] : []),
              { icone: '📍', texto: t('mapa.escolherNoMapa'), sub: t('mapa.escolherNoMapaSub'), onClick: () => abrirEscolhaNoMapa(seletorPonto!) },
            ],
          }}
          onPlaceSelected={(lat, lng, name) => definirPonto(seletorPonto ?? 'de', { lat, lng }, name ?? null)}
        />
      )}
      {showModeSelector && !escolhendoPartida && pendingNavDest && (partida || currentLocation) && (
        <TransportModeSelector
          // i18n-ok
          key={`${partida ? `p-${partida.lat.toFixed(5)},${partida.lng.toFixed(5)}` : 'gps'}>${pendingNavDest.lat.toFixed(5)},${pendingNavDest.lng.toFixed(5)}`}
          destination={pendingNavDest}
          origin={(partida ?? currentLocation)!}
          partidaEscolhida={!!partida}
          onEscolherPartida={() => setSeletorPonto('de')}
          onUsarMinhaLocalizacao={() => { setPartida(null); setPartidaNome(null) }}
          nomePartida={partidaNome}
          nomeDestino={nomeDestinoPainel}
          onEscolherDestino={() => setSeletorPonto('para')}
          onInverter={inverterPontos}
          selectedRouteIdx={selectedAltIdx}
          onRoutesLoaded={handleRoutesLoaded}
          onRouteSelected={handleRouteSelected}
          onSafeRouteReady={handleSafeRouteReady}
          onAnaliseRotas={setRotasInfo}
          routeChoice={previewChoice}
          onChoiceChange={setPreviewChoice}
          onConfirm={(profile, modeKey, route) => {
            setRouteProfile(profile)
            setNavModeKey(modeKey)
            setShowModeSelector(false)
            iniciouSeguraRef.current = !!safeRouteData && route === safeRouteData
            setSafeRouteData(null)
            if (partida) {
              // simulação: põe o "GPS" na partida, virado para onde a rota começa
              const c = route?.geometry?.coordinates
              const rumo = c && c.length > 1 ? avancar(c, c[0], 5).rumo : null
              simIniciadaRef.current = false
              useStore.getState().setSimulando(true)
              useStore.getState().setCurrentFix({ lat: partida.lat, lng: partida.lng, accuracy: 5, heading: rumo, speed: 0, time: Date.now() })
              diag('sim-inicio', { de: [+partida.lat.toFixed(5), +partida.lng.toFixed(5)], para: [+pendingNavDest.lat.toFixed(5), +pendingNavDest.lng.toFixed(5)], perfil: profile })
            }
            startNavigation(pendingNavDest, profile, route)
          }}
          onClose={() => { setShowModeSelector(false); setPendingNavDest(null); setSafeRouteData(null); setActiveRouteZones([]); setPartida(null); setPartidaNome(null); setEscolhendoNoMapa(null); setSeletorPonto(null) }}
        />
      )}

      </SafeBoundary>

      <SafeBoundary name="local-tocado">
      {/* Location bottom sheet — tap or long press result */}
      {tappedLocation && !isNavigating && !showModeSelector && (
        <LocationBottomSheet
          location={tappedLocation}
          riderLocation={currentLocation ?? undefined}
          onNavigate={() => {
            const dest = { lat: tappedLocation.lat, lng: tappedLocation.lng }
            setPendingNavDest(dest)
            setTappedLocation(null)
            setShowModeSelector(true)
          }}
          onClose={() => setTappedLocation(null)}
        />
      )}

      </SafeBoundary>

      {/* Anúncios do plano Free — nunca durante a navegação nem com o painel de rotas aberto */}
      {anuncios && !isNavigating && !showModeSelector && sponsorSel && (
        <SponsorCard p={sponsorSel} aqui={currentLocation ?? null} onClose={() => setSponsorSel(null)} onIr={irPara}
          onMaisParceiros={onOpenPartners ? () => { setSponsorSel(null); onOpenPartners() } : undefined} />
      )}
      {anuncios && !isNavigating && !showModeSelector && !sponsorSel && posEntrega && (
        <PostDeliveryAd p={posEntrega} aqui={currentLocation ?? null} onVer={() => { setSponsorSel(posEntrega); setPosEntrega(null) }} onClose={() => setPosEntrega(null)} />
      )}

      {/* Chegada — cartão pequeno em baixo; o mapa continua visível e aproximado na porta */}
      {hasArrived && isNavigating && (() => {
        const porta = numeroDaPorta(navDestName)
        const linha1 = navDestName ? navDestName.split(',')[0].trim() : t('mapa.destino')
        const resto = navDestName ? navDestName.split(',').slice(1, 3).join(',').trim() : ''
        if (arrivalMin) return (
          <div style={{ position: 'absolute', zIndex: 700, left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom))', display: 'flex', gap: 8 }}>
            <button onClick={() => setArrivalMin(false)} style={{ flex: 1, background: '#fff', color: '#111827', border: 'none', borderRadius: 14, padding: '12px 14px', fontWeight: 700, fontSize: 14, textAlign: 'left', boxShadow: '0 4px 16px rgba(0,0,0,0.25)' }}>
              📍 {porta ? t('mapa.numeroPorta') + ' ' + porta + ' · ' : ''}{linha1}
            </button>
            <button onClick={concluirEntrega} style={{ background: '#10b981', color: '#fff', border: 'none', borderRadius: 14, padding: '12px 16px', fontWeight: 800, fontSize: 14, boxShadow: '0 4px 16px rgba(0,0,0,0.25)' }}>{t('mapa.concluir')}</button>
          </div>
        )
        return (
          <div style={{
            position: 'absolute', zIndex: 700, left: 0, right: 0, bottom: 0,
            background: '#fff', color: '#111827', borderRadius: '20px 20px 0 0',
            padding: '14px 16px calc(14px + env(safe-area-inset-bottom))', boxShadow: '0 -4px 20px rgba(0,0,0,0.25)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {porta ? (
                <div style={{ minWidth: 56, height: 56, borderRadius: 14, background: '#111827', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 8px' }}>
                  <span style={{ fontSize: 10, opacity: 0.7, lineHeight: 1 }}>{t('mapa.numeroPorta')}</span>
                  <span style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.1 }}>{porta}</span>
                </div>
              ) : (
                <div style={{ width: 56, height: 56, borderRadius: 14, background: '#ecfdf5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28 }}>📍</div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: '#059669', fontWeight: 800, fontSize: 13 }}>{t('mapa.chegou')}</div>
                <div style={{ fontWeight: 700, fontSize: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{linha1}</div>
                {resto && <div style={{ color: '#6b7280', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{resto}</div>}
              </div>
              <button aria-label={t('mapa.minimizar')} onClick={() => setArrivalMin(true)} style={{ background: '#f3f4f6', border: 'none', borderRadius: 999, width: 36, height: 36, fontSize: 18, color: '#374151' }}>⌄</button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button onClick={() => setArrivalMin(true)} style={{ flex: 1, padding: '12px', background: '#f3f4f6', border: 'none', color: '#111827', borderRadius: 12, fontSize: 14, fontWeight: 700 }}>
                {t('mapa.verNoMapa')}
              </button>
              <button onClick={concluirEntrega} style={{ flex: 1.4, padding: '12px', background: '#10b981', border: 'none', color: '#fff', borderRadius: 12, fontSize: 15, fontWeight: 800 }}>
                {t('mapa.concluirEntrega')}
              </button>
            </div>
          </div>
        )
      })()}

      {/* Navigation overlay (banner + voice + bottom bar) — se o painel falhar, mostra uma barra mínima
          e a navegação (GPS, rota, câmera) continua rodando por baixo */}
      <SafeBoundary name="painel-navegacao" fallback={(reset) => isNavigating ? (
        <div className="absolute z-[600]" style={{ bottom: 12, left: 12, right: 12, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, color: 'var(--text)', fontWeight: 700 }}>{formatDistance(remainingDist)} · {navEta} min</div>
          <button onClick={reset} style={{ background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 10, padding: '8px 12px', fontSize: 12 }}>{t('mapa.recarregar')}</button>
          <button onClick={cancelNavigation} style={{ background: '#ef4444', border: 'none', color: 'white', borderRadius: 10, padding: '8px 14px', fontWeight: 700, fontSize: 13 }}>{t('cancel')}</button>
        </div>
      ) : null}>
      <NavigationScreen
        noite={mapaNoite}
        isNavigating={isNavigating}
        currentStep={currentStep}
        nextStep={navSteps[currentStepIdx + 1]}
        steps={navSteps}
        stepIdx={currentStepIdx}
        nextGap={nextGap}
        zoneAlert={zoneAlert}
        zoneSpeech={zoneSpeech}
        onSwitchToSafe={switchToSafeRoute}
        onSwitchToFast={switchToFastRoute}
        modoRota={modoRota}
        speedMps={navSpeed / 3.6}
        hasArrived={hasArrived}
        distToNext={distToNext}
        remainingDist={remainingDist}
        remainingSec={remainingSec}
        navEta={navEta}
        riskOnRoute={riskOnRoute}
        navModeKey={navModeKey}
        isRecalculating={isRecalculating}
        onCancel={cancelNavigation}
        northLocked={northLocked}
        navBearing={navBearing}
        onToggleNorth={handleToggleNorth}
        onSOS={onSOS}
        onReport={onReport}
        onOverview={verRotaToda}
        totalDist={navTotalDist}
        speed={navSpeed}
        heading={heading}
        hideControls={showQuickReport || externalReportOpen}
        nearbyIncident={nearbyIncident}
        speedLimit={speedLimit}
        safeAlt={safeAlt}
        destZone={destZone}
        onCloseIncident={clearIncidentAlert}
        incidentPhase={incidentPhase}
        incidentDist={incidentDist}
        currentUserId={currentUserId}
        onVoteIncident={async (id, vote) => {
          if (!currentUserId) return
          clearIncidentAlert()
          try {
            await voteIncident(id, currentUserId, vote)
            toast.success(vote === 'confirm' ? t('mapa.voto_confirmado') : t('mapa.voto_negadoNav'))
          } catch { toast.error(t('mapa.voto_erro')) }
        }}
      />
      </SafeBoundary>

      {/* Floating report button — outside navigation, right side */}
      {!isNavigating && onReport && (
        <button
          onClick={onReport}
          className="absolute z-[500]"
          style={{
            right: 12, bottom: 88,
            width: 56, height: 56, borderRadius: '50%',
            background: 'white', border: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 6px rgba(0,0,0,0.3)',
            cursor: 'pointer',
          }}
          title={t('mapa.reportarIncidente')}
        >
          <svg width="28" height="28" viewBox="0 0 24 24"><path d="M12 3 L22 20 H2 Z" fill="#f29900" stroke="#f29900" strokeWidth="1.5" strokeLinejoin="round"/><rect x="11" y="9" width="2" height="6" rx="1" fill="white"/><circle cx="12" cy="17.2" r="1.2" fill="white"/></svg>
        </button>
      )}

      {/* Follow rider badge */}
      {followedMember && !isNavigating && (
        <div className="absolute z-[500] flex justify-center pointer-events-none"
          style={{ top: 0, left: 0, right: 0, padding: '8px 12px' }}>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full shadow-lg pointer-events-auto"
            style={{ background: 'rgba(245,158,11,0.92)', color: 'white', fontSize: 12, fontWeight: 700, backdropFilter: 'blur(4px)', whiteSpace: 'nowrap' }}>
            <div className="w-1.5 h-1.5 rounded-full bg-white animate-pulse flex-shrink-0" />
            {t('mapa.seguindo', { nome: followedMember.name })}
            <button onClick={() => onFollowChange?.(null)}
              style={{ background: 'rgba(255,255,255,0.3)', border: 'none', color: 'white', width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 10, flexShrink: 0, padding: 0 }}>
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Controls — top bar (hidden during nav and in work mode) */}
      {!isNavigating && !workMode && (
        <div className="absolute left-3 right-3 z-[500] flex items-center gap-2" style={{ top: showModeSelector ? 12 : controlsTopOffset, transition: 'top .2s' }}>
          {/* 07/12 (Maurício): botões "Zonas" (lista) e "N reports →" removidos da tela inicial —
              ficam só 🛡️ Zonas (liga/desliga no mapa) e Trânsito. Os reports já avisam na rota. */}
          <button
            onClick={() => {
              const next = !showTraffic
              setShowTraffic(next)
              if (typeof window !== 'undefined') localStorage.setItem('showTraffic', next.toString())
              if (next) setShowTrafficLegend(true)
            }}
            className="px-3 py-2 text-xs font-semibold rounded-xl shadow-lg transition-colors"
            style={{ background: showTraffic ? '#e8f0fe' : 'white', color: showTraffic ? '#1a73e8' : '#3c4043', border: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.25)' }} title={t('mapa.transito')}>
            {t('mapa.transito')}
          </button>
          <button
            onClick={() => setShowZones((z: boolean) => !z)}
            className="px-3 py-2 text-xs font-semibold rounded-xl shadow-lg transition-colors"
            style={{ background: showZones ? '#e8f0fe' : 'white', color: showZones ? '#1a73e8' : '#3c4043', border: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.25)' }} title={t('mapa.mostrarZonasTitle')}>
            {t('mapa.zonasBtn')}
          </button>
          <button
            onClick={trocarTemaMapa}
            className="px-3 py-2 text-xs font-semibold rounded-xl shadow-lg transition-colors"
            style={{ background: temaMapa !== 'auto' ? '#e8f0fe' : 'white', color: temaMapa !== 'auto' ? '#1a73e8' : '#3c4043', border: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.25)' }}
            title={t('mapa.temaTitle')}>
            {temaMapa === 'auto' ? t('mapa.tema_auto') : temaMapa === 'claro' ? t('mapa.tema_claro') : t('mapa.tema_escuro')}
          </button>
          <BotaoOnline />
          {/* Compass — inline at end of controls row, aligned right */}
          <button
            onClick={() => { mapRef.current?.easeTo({ bearing: 0, duration: 300 }); setMapBearing(0) }}
            style={{
              marginLeft: 'auto', flexShrink: 0,
              width: 36, height: 36, borderRadius: '50%',
              background: 'white', border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
              padding: 0,
              transition: 'box-shadow 0.2s, border-color 0.2s',
            }}
            title={t('mapa.alinharNorte')}
          >
            <svg width="20" height="20" viewBox="0 0 24 24"
              style={{ transform: `rotate(${-mapBearing}deg)`, transition: 'transform 0.15s linear' }}>
              <polygon points="12,2 16,12 12,10 8,12" fill="#d93025" />
              <polygon points="12,22 16,12 12,14 8,12" fill="#9aa0a6" />
            </svg>
          </button>
        </div>
      )}

      <SafeBoundary name="pagina-de-zonas">
      {/* Zones full-screen page */}
      {showZonesModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 900,
          background: 'var(--surface)',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}>
          {/* Fixed header */}
          <div style={{
            flexShrink: 0,
            padding: '16px 16px 12px',
            paddingTop: 'max(16px, env(safe-area-inset-top))',
            borderBottom: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <h2 style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)', margin: 0 }}>{t('mapa.zonas_titulo')}</h2>
            <button onClick={() => setShowZonesModal(false)}
              style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 22, padding: '4px 8px', lineHeight: 1 }}>✕</button>
          </div>

          {/* Fixed filter row */}
          <div style={{
            flexShrink: 0,
            padding: '10px 12px',
            borderBottom: '1px solid var(--border)',
            display: 'flex', gap: 8, overflowX: 'auto', scrollbarWidth: 'none',
          } as React.CSSProperties}>
            {([6, 12, 24] as const).map(h => (
              <button key={h} onClick={() => setTimeFilter(h)}
                style={{
                  flexShrink: 0, padding: '7px 14px', borderRadius: 20, fontSize: 12, fontWeight: 700,
                  background: timeFilter === h ? '#d97706' : 'var(--card)',
                  color: timeFilter === h ? 'white' : 'var(--muted)',
                  border: `1px solid ${timeFilter === h ? '#d97706' : 'var(--border)'}`,
                  cursor: 'pointer',
                }}>
                {h}h
              </button>
            ))}
            <button onClick={() => setShowHeatmap(!showHeatmap)}
              style={{
                flexShrink: 0, padding: '7px 14px', borderRadius: 20, fontSize: 12, fontWeight: 700,
                background: showHeatmap ? '#d97706' : 'var(--card)',
                color: showHeatmap ? 'white' : 'var(--muted)',
                border: `1px solid ${showHeatmap ? '#d97706' : 'var(--border)'}`,
                cursor: 'pointer',
              }}>
              {t('mapa.zonas_calor')}
            </button>
            <button onClick={() => setShowZones(!showZones)}
              style={{
                flexShrink: 0, padding: '7px 14px', borderRadius: 20, fontSize: 12, fontWeight: 700,
                background: showZones ? 'rgba(239,68,68,0.2)' : 'var(--card)',
                color: showZones ? '#f87171' : 'var(--muted)',
                border: `1px solid ${showZones ? 'rgba(239,68,68,0.4)' : 'var(--border)'}`,
                cursor: 'pointer',
              }}>
              {t('mapa.zonas_mostrar')}
            </button>
          </div>

          {/* Scrollable content */}
          <div style={{
            flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '16px',
          } as React.CSSProperties}>

            {/* Stats row — firestoreZones is the live Firestore data; RISK_ZONES is always empty */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              {[
                { count: firestoreZones.filter(z => (z.riskLevel ?? 'medium') === 'high' || (z.riskLevel ?? 'medium') === 'critical').length, label: t('mapa.nivel_altoCritico'), color: '#ef4444', bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.2)' },
                { count: firestoreZones.filter(z => (z.riskLevel ?? 'medium') === 'medium').length, label: t('mapa.nivel_medio'), color: '#f97316', bg: 'rgba(249,115,22,0.08)', border: 'rgba(249,115,22,0.2)' },
                { count: firestoreZones.filter(z => (z.riskLevel ?? 'medium') === 'low').length, label: t('mapa.nivel_baixo'), color: '#eab308', bg: 'rgba(234,179,8,0.08)', border: 'rgba(234,179,8,0.2)' },
                { count: ALL_ZONES.length + firestoreZones.length, label: t('mapa.zonas_total'), color: '#a78bfa', bg: 'rgba(124,58,237,0.08)', border: 'rgba(124,58,237,0.2)' },
              ].map(({ count, label, color, bg, border }) => (
                <div key={label} style={{ flex: 1, background: bg, border: `1px solid ${border}`, borderRadius: 10, padding: '10px 4px', textAlign: 'center' }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color }}>{count}</div>
                  <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2, lineHeight: 1.2 }}>{label}</div>
                </div>
              ))}
            </div>

            {/* Zones by level */}
            {(['critical', 'high', 'medium', 'low'] as const).map(level => {
              const levelZones = firestoreZones.filter(z => (z.riskLevel ?? 'medium') === level)
              if (levelZones.length === 0) return null
              const meta = {
                critical: { color: '#7c3aed', border: 'rgba(124,58,237,0.2)', bg: 'rgba(124,58,237,0.06)', label: t('mapa.risco_critico') },
                high: { color: '#ef4444', border: 'rgba(239,68,68,0.2)', bg: 'rgba(239,68,68,0.06)', label: t('mapa.risco_alto') },
                medium: { color: '#f97316', border: 'rgba(249,115,22,0.2)', bg: 'rgba(249,115,22,0.06)', label: t('mapa.risco_medio') },
                low: { color: '#eab308', border: 'rgba(234,179,8,0.2)', bg: 'rgba(234,179,8,0.06)', label: t('mapa.risco_baixo') },
              }[level]
              return (
                <div key={level} style={{ marginBottom: 16 }}>
                  <p style={{ fontSize: 11, fontWeight: 700, color: meta.color, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
                    {meta.label} · {t(levelZones.length === 1 ? 'mapa.rota_zona1' : 'mapa.rota_zonasN', { n: levelZones.length })}
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {levelZones.map(zone => (
                      <div key={zone.id} style={{ background: meta.bg, border: `1px solid ${meta.border}`, borderRadius: 10, padding: '10px 12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: 8, height: 8, borderRadius: '50%', background: meta.color, flexShrink: 0 }} />
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', flex: 1 }}>{zone.areaName ?? zone.id}</span>
                          <span style={{ fontSize: 10, color: meta.color, fontWeight: 600, textTransform: 'capitalize' }}>{zone.zoneType ?? 'manual'}</span>
                        </div>
                        {zone.notes && (
                          <p style={{ fontSize: 11, color: 'var(--muted)', margin: 0, paddingLeft: 16, lineHeight: 1.4, marginTop: 4 }}>{zone.notes}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}

            {/* Permanent zones by city */}
            {(() => {
              const cityKeys = [...new Set(ALL_ZONES.map(z => `${z.country}|${z.city}`))]
              return cityKeys.map(key => {
                const [country, city] = key.split('|')
                const cityZones = ALL_ZONES.filter(z => z.city === city)
                const flag = COUNTRY_FLAG[country] ?? '🌍'
                const label = CITY_LABEL[city] ?? city
                return (
                  <div key={key} style={{ marginTop: 8, marginBottom: 8 }}>
                    <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
                      {flag} {label} · {t(cityZones.length === 1 ? 'mapa.zonas_monitorizadas1' : 'mapa.zonas_monitorizadasN', { n: cityZones.length })}
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {cityZones.map(zone => {
                        const level = getRiskLevelActual(zone, currentHour)
                        const colors = PERM_ZONE_COLORS[level]
                        const levelLabel = { low: t('mapa.nivel_baixo'), medium: t('mapa.nivel_medio'), high: t('mapa.nivel_alto'), critical: t('mapa.nivel_critico') }[level]
                        return (
                          <div key={zone.id} style={{ background: `${colors.fill}18`, border: `1px solid ${colors.fill}44`, borderRadius: 10, padding: '10px 12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{ width: 8, height: 8, borderRadius: '50%', background: colors.fill, flexShrink: 0 }} />
                              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', flex: 1 }}>{zone.name}</span>
                              <span style={{ fontSize: 10, fontWeight: 700, color: colors.fill }}>{levelLabel} · {zone.zone}</span>
                            </div>
                            <p style={{ fontSize: 11, color: 'var(--muted)', margin: '4px 0 0', paddingLeft: 16, lineHeight: 1.4 }}>
                              {t('mapa.zona_descCurta')}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })
            })()}

            <div style={{ paddingBottom: 24 }} />
          </div>
        </div>
      )}

      </SafeBoundary>

      {/* Selected permanent zone popup — shown both in nav and normal mode */}
      {diagAtivo && (
        <div style={{ position: 'fixed', left: 10, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 92px)', zIndex: 40, background: 'rgba(220,38,38,0.92)', color: 'white', fontSize: 10, fontWeight: 800, padding: '3px 8px', borderRadius: 10, pointerEvents: 'none' }}>
          {/* i18n-ok */}● DIAG
        </div>
      )}

      {/* Aviso de report à frente SEM navegação (na navegação aparece no painel da navegação) */}
      {!isNavigating && nearbyIncident && (
        <ReportPromptCard
          key={nearbyIncident.id + incidentPhase}
          type={nearbyIncident.type}
          timestamp={nearbyIncident.timestamp}
          phase={incidentPhase}
          dist={incidentDist}
          isMine={nearbyIncident.userId === currentUserId}
          confirmations={(nearbyIncident as any).confirmations ?? 0}
          bottom="calc(env(safe-area-inset-bottom, 0px) + 84px)"
          onClose={clearIncidentAlert}
          onVote={async v => {
            if (!currentUserId) return
            const id = nearbyIncident.id
            clearIncidentAlert()
            try {
              await voteIncident(id, currentUserId, v)
              toast.success(v === 'confirm' ? t('mapa.voto_confirmado') : t('mapa.voto_negado'))
            } catch { toast.error(t('mapa.voto_erro')) }
          }}
        />
      )}

      {selectedPermZone && (() => {
        const level = getRiskLevelActual(selectedPermZone, currentHour)
        const colors = PERM_ZONE_COLORS[level]
        const levelLabel = { low: t('mapa.risco_baixo'), medium: t('mapa.risco_medio'), high: t('mapa.risco_alto'), critical: t('mapa.risco_critico') }[level]
        return (
          <div style={{
            position: 'absolute',
            // During navigation: sit above the bottom bar + speed badge (bottom: ~96px)
            bottom: isNavigating ? 'calc(150px + env(safe-area-inset-bottom, 0px))' : 90,
            left: 12, right: 12, zIndex: 500,
            background: 'var(--surface)', borderRadius: 14,
            border: `1px solid ${colors.fill}55`,
            boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
            padding: '14px 16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: colors.fill }} />
                <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)' }}>{selectedPermZone.name}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: colors.fill, background: `${colors.fill}22`, padding: '2px 8px', borderRadius: 10 }}>{levelLabel}</span>
                <button onClick={() => setSelectedPermZone(null)} style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: 0 }}>✕</button>
              </div>
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
              {t('mapa.zona_explicacao')}
            </p>
            <p style={{ fontSize: 11, color: 'var(--muted)', margin: '6px 0 0', opacity: 0.7 }}>
              {t('mapa.zonaAtencao')} · {selectedPermZone.zone} · {t('mapa.areaMonitorizada')}
            </p>
            {!isNavigating && (
              <button
                onClick={() => {
                  const p = zoneTapPointRef.current ?? { lat: selectedPermZone.lat, lng: selectedPermZone.lng }
                  abrirPontoParaNavegar(p.lat, p.lng)
                }}
                style={{ marginTop: 12, width: '100%', padding: '10px 0', borderRadius: 10, border: 'none', background: '#f59e0b', color: '#0a0e1a', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>
                {t('mapa.navegarAteAqui')}
              </button>
            )}
          </div>
        )
      })()}

      <SafeBoundary name="busca">
      {/* Search overlay — autocomplete */}
      {showSearch && (
        <div className="absolute z-[600]" style={{ top: 0, left: 0, right: 0 }}>
          <div style={{
            background: 'var(--surface)',
            borderRadius: '0 0 18px 18px',
            border: '1px solid var(--border)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.55)',
          }}>
            {/* Input row */}
            <div style={{ display: 'flex', gap: 8, padding: '12px 12px 10px', alignItems: 'center' }}>
              <span style={{ fontSize: 16, flexShrink: 0, color: 'var(--muted)' }}>🔍</span>
              <input
                autoFocus
                value={searchText}
                onChange={e => setSearchText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder={t('mapa.busca_paraOnde')}
                style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 15, outline: 'none', fontWeight: 500 }}
              />
              {searchText && (
                <button
                  onClick={() => { setSearchText(''); setSearchSuggestions([]) }}
                  style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 8px', color: 'var(--muted)', cursor: 'pointer', fontSize: 12, flexShrink: 0 }}>
                  ✕
                </button>
              )}
              <button
                onClick={() => { setShowSearch(false); setSearchText(''); setNavError(null); setSearchSuggestions([]) }}
                style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', color: 'var(--muted)', cursor: 'pointer', fontSize: 13, flexShrink: 0 }}>
                {t('cancel')}
              </button>
            </div>

            {/* Colar destino copiado no Google Maps (Deliveroo/Uber → Google Maps → Partilhar → Copiar) */}
            {!searchText.trim() && (
              <button onClick={colarDestino} disabled={lendoDestino}
                style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '11px 14px', background: 'none', border: 'none', borderTop: '1px solid var(--border)', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ fontSize: 18 }}>📋</span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{lendoDestino ? t('mapa.lendoDestino') : t('mapa.busca_colarDestino')}</span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{t('mapa.busca_colarDestinoSub')}</span>
                </span>
              </button>
            )}

            {/* Destinos frequentes (aprendidos no aparelho) — com a caixa vazia */}
            {!searchText.trim() && searchSuggestions.length === 0 && (() => {
              const freq = frequentPlaces(5)
              if (!freq.length) return null
              return (
                <div style={{ borderTop: '1px solid var(--border)', paddingBottom: 4 }}>
                  <div style={{ padding: '8px 14px 2px', fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('mapa.destinosFrequentes')}</div>
                  {freq.map((f, i) => (
                    <button key={i}
                      onClick={() => {
                        lastPlaceRef.current = { lat: f.lat, lng: f.lng, name: f.name }
                        setShowSearch(false); setSearchText('')
                        mapRef.current?.flyTo({ center: [f.lng, f.lat], zoom: 15, duration: 800 })
                        setPendingNavDest({ lat: f.lat, lng: f.lng })
                        setShowModeSelector(true)
                      }}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                      <span style={{ fontSize: 18, flexShrink: 0 }}>🔁</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>{t('mapa.viagens', { n: f.count })}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )
            })()}

            {/* Suggestions list */}
            {searchSuggestions.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border)', paddingBottom: 4 }}>
                {searchSuggestions.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => selectSuggestion(s)}
                    style={{
                      width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 14px', background: 'transparent', border: 'none',
                      cursor: 'pointer', textAlign: 'left',
                      borderBottom: i < searchSuggestions.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none',
                    }}>
                    <span style={{ fontSize: 18, flexShrink: 0 }}>{getSearchIcon(s.feature_type)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                        {s.full_address || s.place_formatted || s.address || ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {searchLoading && (
              <div style={{ padding: '10px 16px', textAlign: 'center', fontSize: 12, color: 'var(--muted)', borderTop: '1px solid var(--border)' }}>
                {t('mapa.busca_pesquisando')}
              </div>
            )}
            {navError && (
              <p style={{ color: '#f87171', fontSize: 12, padding: '0 14px 10px', margin: 0, borderTop: '1px solid var(--border)', paddingTop: 8 }}>{navError}</p>
            )}
          </div>
        </div>
      )}

      </SafeBoundary>

      <SafeBoundary name="clima">
      {/* Weather banner */}
      {weather && !isNavigating && (
        <div onClick={() => window.open('https://weather.com', '_blank')} className="absolute z-[450] cursor-pointer"
          style={{
            top: '56px', left: '12px', right: '12px',
            background: 'var(--surface)', border: '1px solid var(--border)',
            borderRadius: '12px', padding: '9px 14px',
            display: 'flex', alignItems: 'center', gap: '8px',
            boxShadow: '0 2px 16px rgba(0,0,0,0.35)',
            opacity: weatherFading ? 0 : 1, transition: 'opacity 0.7s ease',
            pointerEvents: weatherFading ? 'none' : 'auto',
          }}>
          <span style={{ fontSize: 22, flexShrink: 0 }}>{weather.icon}</span>
          <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
            {/* i18n-ok */}{weather.description} · {weather.temp}°C · {t('mapa.vento')} {weather.windKph}km/h
          </span>
          <span style={{ fontSize: 11, color: 'var(--muted)', flexShrink: 0, whiteSpace: 'nowrap' }}>{t('mapa.tocarVerMais')}</span>
        </div>
      )}

      </SafeBoundary>

      {/* Traffic legend */}
      {showTraffic && showTrafficLegend && (
        <div
          onClick={() => setShowTrafficLegend(false)}
          className="absolute z-[400] rounded-xl shadow-lg cursor-pointer"
          style={{
            bottom: isNavigating ? 'calc(100px + env(safe-area-inset-bottom, 0px))' : '136px',
            left: '12px',
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            padding: '8px 12px',
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginBottom: 6 }}>🚦 {t('mapa.transito')}</div>
          {[
            { label: t('mapa.transito_livre'), color: '#00c853' },
            { label: t('mapa.transito_moderado'), color: '#ffab00' },
            { label: t('mapa.transito_pesado'), color: '#ff6d00' },
            { label: t('mapa.transito_congestionado'), color: '#d50000' },
          ].map(({ label, color }) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{label}</span>
            </div>
          ))}
        </div>
      )}

      <SafeBoundary name="categorias-e-legenda">
      {/* Category results sheet */}
      {showCategorySheet && categoryPins.length > 0 && !isNavigating && !tappedLocation && (
        <div className="absolute z-[550]" style={{ bottom: '80px', left: '12px', right: '12px', animation: 'slideUp 0.22s ease-out' }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden', boxShadow: '0 8px 32px rgba(0,0,0,0.4)' }}>
            {/* Sheet header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px 8px', borderBottom: '1px solid var(--border)' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                {categoryPins[0].category} · {t('mapa.resultados', { n: categoryPins.length })}
              </span>
              <button onClick={() => { setShowCategorySheet(false); setCategoryPins([]); onCloseCategory?.() }}
                style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 14, padding: '2px 4px' }}>✕</button>
            </div>
            {/* Results list */}
            <div style={{ maxHeight: '36vh', overflowY: 'auto', WebkitOverflowScrolling: 'touch' } as React.CSSProperties}>
              {categoryPins.map((pin, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: i < categoryPins.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pin.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                      {/* i18n-ok */}{currentLocation ? `${Math.round(distMeters(currentLocation, pin))}m` : ''}
                      {/* i18n-ok */}{pin.address ? ` · ${pin.address.split(',')[0]}` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => { if (pin.name) lastPlaceRef.current = { lat: pin.lat, lng: pin.lng, name: String(pin.name) }; setPendingNavDest({ lat: pin.lat, lng: pin.lng }); setTappedLocation(null); setShowModeSelector(true) }}
                    style={{ background: '#d97706', border: 'none', borderRadius: 10, padding: '7px 13px', color: 'white', fontWeight: 700, fontSize: 11, cursor: 'pointer', flexShrink: 0 }}>
                    {t('mapa.navegar')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Legend */}
      {!isNavigating && (
        <div className="absolute z-[400] rounded-xl shadow-lg overflow-hidden"
          style={{ bottom: '88px', left: '12px', background: 'var(--surface)', border: '1px solid var(--border)', maxWidth: '165px' }}>
          <button onClick={() => setLegendCollapsed(!legendCollapsed)}
            className="flex items-center justify-between w-full px-3 py-2"
            style={{ borderBottom: legendCollapsed ? 'none' : '1px solid var(--border)' }}>
            <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>{t('legend')}</p>
            <span className="text-xs" style={{ color: 'var(--muted)' }}>{legendCollapsed ? '▼' : '▲'}</span>
          </button>
          {!legendCollapsed && (
            <div className="p-2">
              {showZones && (
                <div className="mb-2 pb-2" style={{ borderBottom: '1px solid var(--border)' }}>
                  <p className="text-xs mb-1 font-semibold" style={{ color: 'var(--muted)' }}>{t('risk_zones')}</p>
                  {(['high', 'medium', 'low'] as const).map((level) => (
                    <div key={level} className="flex items-center gap-1.5 mb-1">
                      <div className="w-3 h-3 rounded-sm border flex-shrink-0"
                        style={{ background: ZONE_COLORS[level].fill + '44', borderColor: ZONE_COLORS[level].stroke }} />
                      <span className="text-xs capitalize" style={{ color: 'var(--muted)' }}>{t(level)} ({zoneCount[level]})</span>
                    </div>
                  ))}
                </div>
              )}
              {REPORT_MENU_TYPES.slice(0, 6).map((rt) => (
                <div key={rt.id} className="flex items-center gap-1.5 mb-1">
                  <ReportIcon type={rt.id} size={16} />
                  <span className="text-xs truncate" style={{ color: 'var(--muted)' }}>{rt.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      </SafeBoundary>

      {/* Zone info popup */}
      {selectedZone && !isNavigating && (
        <div className="absolute rounded-2xl shadow-2xl"
          style={{ bottom: '8px', left: '12px', right: '12px', zIndex: 1001, background: 'var(--surface)', border: '1px solid rgba(239,68,68,0.3)', paddingBottom: '80px' }}>
          <div className="flex items-start justify-between p-4 pb-2">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-3 h-3 rounded-sm border"
                  style={{ background: ZONE_COLORS[selectedZone.level].fill + '66', borderColor: ZONE_COLORS[selectedZone.level].stroke }} />
                <span className="text-xs font-bold uppercase tracking-wide" style={{ color: ZONE_COLORS[selectedZone.level].fill }}>
                  {t(selectedZone.level)} {t('risk')} · {t(selectedZone.type)}
                </span>
              </div>
              <h3 className="font-bold text-base" style={{ color: 'var(--text)' }}>{selectedZone.name}</h3>
            </div>
            <button onClick={() => { setSelectedZone(null); onPanelChange?.(false) }} className="text-lg p-1" style={{ color: 'var(--muted)' }}>✕</button>
          </div>
          <div className="px-4 pb-3">
            <p className="text-sm" style={{ color: 'var(--muted)' }}>{t(selectedZone.id + '_desc')}</p>
            <p className="text-xs mt-2" style={{ color: 'var(--muted)' }}>{t('visible_all_riders')}</p>
            {currentLocation && (
              <button
                onClick={() => {
                  const dest = polygonCentroid(selectedZone.polygon)
                  setPendingNavDest(dest)
                  setSelectedZone(null)
                  setShowModeSelector(true)
                  onPanelChange?.(false)
                }}
                style={{ marginTop: 10, background: '#d97706', border: 'none', borderRadius: 10, padding: '9px 18px', color: 'white', fontWeight: 700, fontSize: 13, cursor: 'pointer', width: '100%' }}>
                {t('mapa.navegarAteAqui')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Auto-follow indicator */}
      {autoFollow && currentLocation && !isNavigating && (
        <div className="absolute z-[400] flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold pointer-events-none"
          style={{ bottom: '212px', right: '12px', background: 'rgba(245,158,11,0.88)', color: 'white', backdropFilter: 'blur(4px)' }}>
          <div className="w-1.5 h-1.5 rounded-full bg-white animate-pulse flex-shrink-0" />
          {t('mapa.seguindoAuto')}
        </div>
      )}

      {/* GPS re-center / Compass — shown based on nav state */}
      {!isNavigating && (
        <button
          onClick={() => {
            autoFollowRef.current = true; setAutoFollow(true)
            if (currentLocation) mapRef.current?.flyTo({ center: [currentLocation.lng, currentLocation.lat], zoom: 16, duration: 800 })
          }}
          className="absolute z-[400] w-11 h-11 rounded-full flex items-center justify-center text-xl shadow-lg transition-opacity"
          style={{
            bottom: '160px', right: '16px',
            background: 'white', border: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
            opacity: currentLocation ? 1 : 0.4,
          }}
          title={t('mapa.minhaLocalizacao')}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={autoFollow ? '#1a73e8' : '#5f6368'} strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="7" />
            <circle cx="12" cy="12" r="3" fill={autoFollow ? '#1a73e8' : 'none'} />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          </svg>
        </button>
      )}

      {/* Compass moved into controls bar above — no standalone button needed */}

      {/* Re-center button — hidden while any report panel is open */}
      {showReCenter && isNavigating && currentLocation && !showQuickReport && !externalReportOpen && (
        <button
          className="absolute z-[600]"
          onClick={resumeFollow}
          style={{
            // ao centro, acima do rodapé — antes ficava escondido atrás da velocidade
            bottom: 'calc(104px + env(safe-area-inset-bottom, 0px))', left: '50%', transform: 'translateX(-50%)',
            background: 'white', border: 'none',
            borderRadius: 24, padding: '10px 18px',
            boxShadow: '0 1px 6px rgba(0,0,0,0.3)',
            display: 'flex', alignItems: 'center', gap: 8,
            fontSize: 15, fontWeight: 700,
            color: '#1a73e8', cursor: 'pointer',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="#1a73e8">
            <polygon points="12,2 22,22 12,17 2,22" />
          </svg>
          {t('mapa.centralizar')}
        </button>
      )}

      {/* Quick report button removed — report accessible via NavigationScreen side panel */}

      <SafeBoundary name="report-rapido">
      {/* Quick report sheet — 1-tap during navigation */}
      {showQuickReport && isNavigating && (
        <div className="absolute inset-0 z-[800] flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => { setShowQuickReport(false); setFrozenReportPos(null) }}
          />
          <div
            className="relative rounded-t-3xl overflow-hidden"
            style={{
              background: 'var(--surface)',
              borderTop: '1px solid var(--border)',
              paddingBottom: 'env(safe-area-inset-bottom, 20px)',
              animation: 'slideUp 0.22s ease-out',
            }}
          >
            <div className="flex justify-center pt-3 pb-2">
              <div className="w-10 h-1 rounded-full" style={{ background: 'var(--border)' }} />
            </div>
            <div className="px-5 pb-4">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
                  {t('mapa.reportar')}
                </h3>
                <button onClick={() => { setShowQuickReport(false); setFrozenReportPos(null) }} style={{ color: 'var(--muted)' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
              {/* Show frozen position for user confirmation */}
              {frozenReportPos && (
                <div className="mb-3 px-3 py-2 rounded-xl text-xs" style={{ background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.25)', color: '#4ade80' }}>
                  {t('mapa.localCongelado', { hora: new Date(frozenReportPos.timestamp).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                {REPORT_MENU_TYPES.map((qt) => (
                  <button
                    key={qt.id}
                    disabled={quickReporting}
                    onClick={async () => {
                      if (!mapUser) return
                      if (useStore.getState().simulando) { toast(t('mapa.reportsSimulacao'), { icon: '🧪' }); return }
                      // Use FROZEN position captured at button-press time
                      const reportLat = frozenReportPos?.lat ?? posAtualRef.current.lat ?? currentLocation?.lat
                      const reportLng = frozenReportPos?.lng ?? posAtualRef.current.lng ?? currentLocation?.lng
                      if (!reportLat || !reportLng) return
                      setQuickReporting(true)
                      try {
                        await reportIncident(
                          mapUser.id,
                          mapUser.name,
                          qt.id as import('@/types').IncidentType,
                          reportLat,
                          reportLng,
                          { initialScore: qt.initialScore, mapWeight: qt.mapWeight, affectsMap: qt.affectsMap, heading: sentidoAtual() }
                        )
                        setShowQuickReport(false)
                        setFrozenReportPos(null)
                        setToastNav(t('mapa.reportado', { emoji: qt.emoji, tipo: qt.label }))
                        setTimeout(() => setToastNav(null), 2000)
                      } catch {
                        setToastNav(t('mapa.erroReportar'))
                        setTimeout(() => setToastNav(null), 2000)
                      } finally {
                        setQuickReporting(false)
                      }
                    }}
                    className="flex flex-col items-center justify-center py-3 rounded-xl border text-center transition-all active:scale-95 disabled:opacity-40"
                    style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
                  >
                    <span className="mb-1"><ReportIcon type={qt.id} size={38} /></span>
                    <span className="text-xs font-semibold leading-tight" style={{ color: 'var(--text)' }}>{qt.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-center mt-3" style={{ color: 'var(--muted)' }}>
                {t('mapa.umToque')}
              </p>
            </div>
          </div>
        </div>
      )}

      </SafeBoundary>

      {/* In-navigation toast — non-blocking, disappears in 2s */}
      {toastNav && (
        <div
          style={{
            position: 'fixed', top: 120, left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(0,0,0,0.75)', color: 'white',
            padding: '8px 20px', borderRadius: 20,
            fontSize: 13, fontWeight: 600, zIndex: 3000,
            pointerEvents: 'none', whiteSpace: 'nowrap',
          }}
        >
          {toastNav}
        </div>
      )}

      {/* "Pesquisar nesta área" — appears when map is moved with active category */}
      {showSearchArea && searchCategory && !isNavigating && (
        <div className="absolute z-[500]" style={{ top: 10, left: '50%', transform: 'translateX(-50%)' }}>
          <button
            onClick={() => {
              if (searchCategory.key === 'partners') { searchPartnersFromFirestore(); return }
              if (searchCategory.key === 'mechanic') { searchServiceProvidersFromFirestore(); return }
              doSearchInArea(searchCategory.query, searchCategory.label, searchCategory.icon, searchCategory.key)
            }}
            style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 24, padding: '10px 20px',
              boxShadow: '0 2px 12px rgba(0,0,0,0.25)',
              fontSize: 14, fontWeight: 700, color: 'var(--text)',
              cursor: 'pointer', whiteSpace: 'nowrap',
              display: 'flex', alignItems: 'center', gap: 8,
            }}
          >
            {t('mapa.pesquisarArea')}
          </button>
        </div>
      )}

      {/* Incident info popup */}
      {selectedIncident && !isNavigating && (
        <div className="absolute rounded-2xl shadow-2xl"
          style={{ bottom: '8px', left: '12px', right: '12px', zIndex: 1001, background: 'var(--surface)', border: '1px solid var(--border)', paddingBottom: '80px' }}>
          <div className="flex items-start justify-between p-4 pb-2">
            <div>
              <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-full mb-1"
                style={{ background: incColor(selectedIncident.type) + '22', color: incColor(selectedIncident.type), display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ReportIcon type={selectedIncident.type} size={18} /> {incLabel(selectedIncident.type)}
              </span>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>{tempoAtras(selectedIncident.timestamp, lang)}</p>
            </div>
            <button onClick={() => { setSelectedIncident(null); onPanelChange?.(false) }} className="text-lg p-1" style={{ color: 'var(--muted)' }}>✕</button>
          </div>
          <div className="px-4 pb-3">
            {selectedIncident.description && <p className="text-sm" style={{ color: 'var(--text)' }}>{selectedIncident.description}</p>}
            <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{t('mapa.reportadoPor', { nome: selectedIncident.userName || t('mapa.anonimo') })}</p>
            {currentLocation && (
              <button
                onClick={() => {
                  const dest = { lat: selectedIncident.location.lat, lng: selectedIncident.location.lng }
                  setPendingNavDest(dest)
                  setSelectedIncident(null)
                  setShowModeSelector(true)
                  onPanelChange?.(false)
                }}
                style={{ marginTop: 10, background: '#d97706', border: 'none', borderRadius: 10, padding: '9px 18px', color: 'white', fontWeight: 700, fontSize: 13, cursor: 'pointer', width: '100%' }}>
                {t('mapa.navegarAteAqui')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
