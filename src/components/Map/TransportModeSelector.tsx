'use client'
import { useEffect, useState, useRef } from 'react'
import { fetchMapboxRoutes, findSafeRoute } from '@/lib/navigation/routing'
import { habitualTrace, viasFromTrace, overlap } from '@/lib/navigation/habits'
import { useStore } from '@/lib/store'
import { ADMIN_UID } from '@/lib/admin'
import { diag } from '@/lib/diagnostics'
import { loadAvoidZones, toZoneHit } from '@/lib/navigation/zoneSource'
import { zonesOnRoute as zonesHitByRoute, pointInZone, zoneExposureM, minDistToZoneM, sliceRoute } from '@/lib/navigation/zones'
import { zoneSpansOnRoute } from '@/lib/navigation/zoneAlert'
import { juntarSemAutoestrada } from '@/lib/navigation/altRotas'
import { useLang } from '@/contexts/LangContext'
import { idiomaAtual } from '@/lib/idioma'

// label = chave de tradução (t(label) na hora de mostrar)
export const TRANSPORT_MODES = [
  { key: 'car',     label: 'mapa.modo_carro', icon: '🏍️', profile: 'driving-traffic' },
  { key: 'cycling', label: 'mapa.modo_bicicleta', icon: '🚲', profile: 'cycling' },
  { key: 'walking', label: 'mapa.modo_ape', icon: '🚶', profile: 'walking' },
] as const

export type ModeKey = typeof TRANSPORT_MODES[number]['key']

export function getModeIcon(key: string): string {
  return TRANSPORT_MODES.find(m => m.key === key)?.icon ?? '🚗'
}
export function getSavedMode(): ModeKey {
  if (typeof window === 'undefined') return 'car'
  const saved = localStorage.getItem('navMode')
  if (saved === 'moto' || saved === 'car') return 'car'
  if (saved === 'cycling' || saved === 'walking') return saved as ModeKey
  return 'car'
}
export function getProfileForMode(key: string): string {
  return TRANSPORT_MODES.find(m => m.key === key)?.profile ?? 'driving-traffic'
}

// ── Zone checking ─────────────────────────────────────────────────────────────
// Verificação de zonas e rota segura agora ficam em src/lib/navigation (zones.ts / routing.ts)

export interface ZoneHit {
  id: string; name: string; zone: string; city: string; country: string
  lat: number; lng: number; radius: number
  riskLevel: 'low' | 'medium' | 'high' | 'critical'
  actualLevel: 'low' | 'medium' | 'high' | 'critical'
  isPicoAgora: boolean
}

// ── Route utils ──────────────────────────────────────────────────────────────

async function fetchRoutes(
  origin: { lat: number; lng: number },
  dest: { lat: number; lng: number },
  profile: string
): Promise<any[]> {
  // pt-BR (antes vinha sem idioma → instruções em inglês no painel da navegação)
  let routes: any[] = []
  // moto/carro: pede em paralelo rotas sem autoestrada (o caminho "por dentro" do Google), com
  // alternativas, e o traçado que a bike faria (13/12: "quero ir por onde a bike vai, de moto")
  const driving = profile.startsWith('driving')
  const evitarAuto = driving && evitarAutoestradas()
  const semAutoP: Promise<any[]> = driving
    ? fetchMapboxRoutes(origin, dest, profile, { _semAutoestrada: true, alternatives: true } as any).catch(() => [])
    : Promise.resolve([])
  const bikeP: Promise<any[]> = driving
    ? fetchMapboxRoutes(origin, dest, 'cycling').then(async bikes => {
        const b = bikes[0]
        if (!b) return []
        const vias = viasFromTrace(b.geometry.coordinates, 3)
        if (!vias.length) return []
        const r = (await fetchMapboxRoutes(origin, dest, profile, { vias }))[0]
        return r ? [{ ...r, _viaBike: true }] : []
      }).catch(() => [])
    : Promise.resolve([])
  try { routes = await fetchMapboxRoutes(origin, dest, profile, { alternatives: true, ...(evitarAuto ? { _semAutoestrada: true } : {}) } as any) }
  catch { return [] }
  try { routes = juntarSemAutoestrada(routes, evitarAuto ? [] : await semAutoP) } catch { /* fica só com as rotas normais */ }
  try { routes = juntarSemAutoestrada(routes, await bikeP) } catch { /* idem */ }
  // Caminho habitual do rider (aprendido no aparelho): vira a 1ª opção se não for muito mais lento
  try {
    const trace = habitualTrace([origin.lng, origin.lat], [dest.lng, dest.lat], profile)
    if (trace && routes.length) {
      const [hab] = await fetchMapboxRoutes(origin, dest, profile, { vias: viasFromTrace(trace) })
      const fastest = Math.min(...routes.map(r => r.duration ?? Infinity))
      if (hab && overlap(trace, hab.geometry.coordinates, 50) >= 0.75 && hab.duration <= fastest * 1.25) {
        // fica como opção a mais (no fim): a 1.ª rota é sempre a recomendada, como no Google Maps
        if (overlap(hab.geometry.coordinates, routes[0].geometry.coordinates, 40) < 0.9) routes = [...routes, { ...hab, _habitual: true }]
      }
    }
  } catch { /* sem caminho habitual: segue com as rotas normais */ }
  return routes
}

const AUTO_KEY = 'zivo_evitar_autoestradas'
export function evitarAutoestradas(): boolean { try { return localStorage.getItem(AUTO_KEY) === '1' } catch { return false } }
export function setEvitarAutoestradas(v: boolean) { try { localStorage.setItem(AUTO_KEY, v ? '1' : '0') } catch { /* sem storage */ } }

function fmtEta(s: number) { return Math.ceil(s / 60) }
function fmtDist(m: number) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m` }
function fmtArrival(s: number) {
  return new Date(Date.now() + s * 1000).toLocaleTimeString(idiomaAtual(), { hour: '2-digit', minute: '2-digit' })
}
function getRouteName(route: any): string {
  const steps: any[] = route.legs?.[0]?.steps ?? []
  let best = { name: '', dist: 0 }
  for (const step of steps) {
    if (step.name && step.distance > best.dist) best = { name: step.name, dist: step.distance }
  }
  return best.name
}
function hasCongestion(route: any): boolean {
  const cong: string[] = route.legs?.[0]?.annotation?.congestion ?? []
  if (cong.length === 0) return false
  return cong.filter(c => c === 'heavy' || c === 'severe').length / cong.length > 0.1
}

const ACTIVE_TABS: Array<{ key: ModeKey; icon: string; label: string; profile: string }> = [
  { key: 'car',     icon: '🏍️', label: 'mapa.modo_carro', profile: 'driving-traffic' },
  { key: 'cycling', icon: '🚲', label: 'mapa.modo_bicicleta', profile: 'cycling' },
  { key: 'walking', icon: '🚶', label: 'mapa.modo_ape', profile: 'walking' },
]

// ── Props ─────────────────────────────────────────────────────────────────────

interface Props {
  destination: { lat: number; lng: number }
  origin: { lat: number; lng: number }
  onConfirm: (profile: string, modeKey: ModeKey, route?: any) => void
  onClose: () => void
  onRoutesLoaded?: (routes: any[]) => void
  selectedRouteIdx?: number
  onRouteSelected?: (idx: number) => void
  onSafeRouteReady?: (safeRoute: any | null, zones: ZoneHit[]) => void
  /** 13/12: por rota (mesma ordem de `routes`): true = passa por zona de risco */
  onAnaliseRotas?: (info: { comZona: boolean; trechos: [number, number][][] }[]) => void
  /** escolha segura/rápida controlada pelo mapa (tocar nas rotas do mapa também escolhe) */
  routeChoice?: 'safe' | 'fast'
  onChoiceChange?: (c: 'safe' | 'fast') => void
  /** 08/12: partida escolhida no mapa (simulação) em vez da localização do GPS */
  partidaEscolhida?: boolean
  onEscolherPartida?: () => void
  onUsarMinhaLocalizacao?: () => void
  /** 09/12: como no Google Maps — linhas De/Para tocáveis e ⇅ para inverter */
  nomePartida?: string | null
  nomeDestino?: string | null
  onEscolherDestino?: () => void
  onInverter?: () => void
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function TransportModeSelector({
  destination, origin, onConfirm, onClose,
  onRoutesLoaded, onRouteSelected, onSafeRouteReady, onAnaliseRotas,
  selectedRouteIdx, routeChoice: routeChoiceProp, onChoiceChange,
  partidaEscolhida, onEscolherPartida, onUsarMinhaLocalizacao,
  nomePartida, nomeDestino, onEscolherDestino, onInverter,
}: Props) {
  const { t } = useLang()
  const [selectedMode, setSelectedMode] = useState<ModeKey>(getSavedMode)
  const [routesByMode, setRoutesByMode] = useState<Partial<Record<ModeKey, any[]>>>({})
  const [loadingModes, setLoadingModes] = useState<string[]>(['car', 'cycling', 'walking'])
  const [localIdx, setLocalIdx] = useState(0)

  // Route zone analysis state
  const [zonesOnRoute, setZonesOnRoute] = useState<ZoneHit[]>([])
  const [safeRoute, setSafeRoute] = useState<any | null>(null)
  const [safeRouteLoading, setSafeRouteLoading] = useState(false)
  const [routeChoiceLocal, setRouteChoiceLocal] = useState<'safe' | 'fast'>('safe')
  const routeChoice = routeChoiceProp ?? routeChoiceLocal
  const onChoiceChangeRef = useRef(onChoiceChange)
  onChoiceChangeRef.current = onChoiceChange
  // a escolha passa sempre também para o mapa (antes só mudava o texto: o mapa ficava igual)
  const setRouteChoice = (c: 'safe' | 'fast') => { setRouteChoiceLocal(c); onChoiceChangeRef.current?.(c) }
  type TipoAnalise = 'loading' | 'sem_zonas' | 'destino_em_zona' | 'tem_rota_segura' | 'todas_passam_por_zona'
  const [tipoAnalise, setTipoAnalise] = useState<TipoAnalise>('loading')
  // 13/12: análise de CADA rota (antes só a mais rápida com zona — o painel dizia "rápida + zona" para qualquer alternativa)
  const [analiseRotas, setAnaliseRotas] = useState<{ route: any; zones: any[]; expM: number }[]>([])
  const onAnaliseRotasRef = useRef(onAnaliseRotas)
  onAnaliseRotasRef.current = onAnaliseRotas
  const [destZonaInfo, setDestZonaInfo] = useState<any | null>(null)
  // o rider já está DENTRO de uma zona (não dá para evitar — a navegação avisa à saída)
  const [origemZona, setOrigemZona] = useState<{ name: string; level: string } | null>(null)
  // metros da rota rápida dentro de zonas de risco (para mostrar ao rider)
  const [fastRiskMeters, setFastRiskMeters] = useState(0)

  // Panel height: 3 states — normal (45vh default), expanded (80vh), minimized (72px)
  const [heightState, setHeightState] = useState<'normal' | 'expanded' | 'minimized'>('normal')
  const dragStartYRef = useRef<number | null>(null)
  const dragDeltaRef = useRef(0)

  const originRef = useRef(origin)
  const destinationRef = useRef(destination)
  const onRoutesLoadedRef = useRef(onRoutesLoaded)
  const onRouteSelectedRef = useRef(onRouteSelected)
  const onSafeRouteReadyRef = useRef(onSafeRouteReady)
  onRoutesLoadedRef.current = onRoutesLoaded
  onRouteSelectedRef.current = onRouteSelected
  onSafeRouteReadyRef.current = onSafeRouteReady

  // tocou numa rota no mapa → o painel acompanha (antes o Iniciar usava outra rota)
  useEffect(() => {
    if (selectedRouteIdx == null) return
    setLocalIdx(i => (i === selectedRouteIdx ? i : selectedRouteIdx))
  }, [selectedRouteIdx])

  const prevNotifiedMode = useRef<ModeKey | null>(null)
  // Tracks which mode's zone check we've run to avoid double-running
  const zoneCheckedModeRef = useRef<string | null>(null)

  // Fetch all modes in parallel on mount
  useEffect(() => {
    const org = originRef.current
    const dest = destinationRef.current
    ACTIVE_TABS.forEach(async ({ key, profile }) => {
      try {
        const routes = await fetchRoutes(org, dest, profile)
        setRoutesByMode(prev => ({ ...prev, [key]: routes }))
      } catch {
        setRoutesByMode(prev => ({ ...prev, [key]: [] }))
      } finally {
        setLoadingModes(prev => prev.filter(k => k !== key))
      }
    })
  }, [])

  // Notify MapView when selected mode routes change
  useEffect(() => {
    const routes = routesByMode[selectedMode]
    if (!routes) return
    if (prevNotifiedMode.current === selectedMode) return
    prevNotifiedMode.current = selectedMode
    setLocalIdx(0)
    onRoutesLoadedRef.current?.(routes)
    if (routes.length > 0) onRouteSelectedRef.current?.(0)
  }, [routesByMode, selectedMode])

  // Zone analysis — correct 4-case logic using ALL routes, not just routes[0]
  useEffect(() => {
    const routes = routesByMode[selectedMode]
    if (!routes || routes.length === 0) return
    const modeKey = `${selectedMode}`
    if (zoneCheckedModeRef.current === modeKey) return
    zoneCheckedModeRef.current = modeKey

    const hour = new Date().getHours()
    const dest = destinationRef.current
    const org = originRef.current

    setTipoAnalise('loading')
    setSafeRouteLoading(true)

    // descarta o resultado se o usuário trocou de modo enquanto calculava
    const stale = () => zoneCheckedModeRef.current !== modeKey
    loadAvoidZones().then(async zones => {
      if (stale()) return
      const profile = getProfileForMode(selectedMode)
      const destInZone = zones.find(z => pointInZone([dest.lng, dest.lat], z)) ?? null
      const orgZone = zones.find(z => pointInZone([org.lng, org.lat], z)) ?? null
      setOrigemZona(orgZone ? { name: orgZone.name, level: orgZone.level } : null)

      // Zonas que cada rota atravessa (verificação por segmento, inclui trechos de rua e polígonos)
      const avoidable = zones.filter(z => z !== destInZone && !pointInZone([org.lng, org.lat], z))
      const analysed = routes.map((r: any) => ({ route: r, zones: zonesHitByRoute(r.geometry.coordinates, avoidable) }))
      setAnaliseRotas(analysed.map((a: any) => ({
        route: a.route, zones: a.zones.map(toZoneHit),
        expM: Math.round(zoneSpansOnRoute(a.route.geometry.coordinates, a.zones).reduce((sum, sp) => sum + Math.max(0, sp.exit - sp.entry), 0)),
      })))
      onAnaliseRotasRef.current?.(analysed.map((a: any) => ({
        comZona: a.zones.length > 0,
        trechos: zoneSpansOnRoute(a.route.geometry.coordinates, a.zones).map(sp => sliceRoute(a.route.geometry.coordinates, sp.entry, sp.exit)).filter(t => t.length > 1) as [number, number][][],
      })))
      // a "rápida" é só UMA: a de menor duração. Se ela não passa por zona, não há o que escolher.
      const idxRapida = routes.reduce((b: number, r: any, i: number) => r.duration < routes[b].duration ? i : b, 0)
      const rapidaLimpa = analysed[idxRapida]?.zones.length === 0
      // 13/12: diagnóstico das zonas perto da rota (super admin vê na tela; vai também para o .json)
      try {
        const rb = routes[0]?.geometry?.coordinates as [number, number][] | undefined
        const perto = rb ? zones.filter(z => {
          const xs = rb.map(p => p[0]), ys = rb.map(p => p[1])
          return z.bbox[0] <= Math.max(...xs) + 0.002 && z.bbox[2] >= Math.min(...xs) - 0.002 && z.bbox[1] <= Math.max(...ys) + 0.002 && z.bbox[3] >= Math.min(...ys) - 0.002
        }) : []
        const linhas = perto.slice(0, 8).map(z => {
          const porRota = analysed.map((a: any) => a.zones.includes(z) ? 'bate' : 'não')
          const dentro = rb ? Math.round(zoneExposureM(rb as any, [z])) : 0
          const dist = rb ? minDistToZoneM(rb as any, z) : -1
          return { nome: z.name, nivel: z.level, tipo: z.kind, pts: z.ring.length, raioM: Math.round(z.radiusM), dentroRota1M: dentro, distRota1M: dist, rotas: porRota, destDentro: z === destInZone, origemDentro: z === orgZone }
        })
        diag('zonas-rota', { carregadas: zones.length, perto: perto.length, linhas })
        setDebugZonas(`🧪 ${zones.length} zonas ativas · ${perto.length} perto da rota` + linhas.map(l => `\n• ${l.nome} (${l.nivel}) ${l.dentroRota1M} m dentro, a ${l.distRota1M} m · ${l.rotas.join('/')}${l.destDentro ? ' · DESTINO' : ''}${l.origemDentro ? ' · ORIGEM' : ''}`).join(''))
      } catch { /* só diagnóstico */ }
      const semZona = analysed.filter((a: any) => a.zones.length === 0)
        .sort((a: any, b: any) => (b.route._habitual ? 1 : 0) - (a.route._habitual ? 1 : 0) || a.route.duration - b.route.duration)
      const comZona = analysed.filter((a: any) => a.zones.length > 0).sort((a: any, b: any) => a.route.duration - b.route.duration)
      const fastZones = (comZona[0]?.zones ?? []).map(toZoneHit) as ZoneHit[]
      setFastRiskMeters(comZona[0]
        ? zoneSpansOnRoute(comZona[0].route.geometry.coordinates, comZona[0].zones).reduce((sum, sp) => sum + Math.max(0, sp.exit - sp.entry), 0)
        : 0)

      let safe: any | null = semZona[0]?.route ?? null
      if (!safe && comZona.length) {
        try {
          // Valhalla (exclui as zonas no servidor) → reserva: contorno pela borda
          const res = await findSafeRoute(org, dest, profile, zones, { baseRoutes: routes })
          safe = res.route
        } catch { safe = null }
      }
      if (stale()) return

      if (destInZone) {
        // ── Caso 1: destino dentro de zona — avisa, mas continua evitando as OUTRAS zonas do caminho
        setDestZonaInfo({ areaName: destInZone.name, riskLevel: destInZone.level })
        setTipoAnalise('destino_em_zona')
        setZonesOnRoute(fastZones)
        setSafeRoute(fastZones.length ? safe : null)
        setRouteChoice('safe')
        onSafeRouteReadyRef.current?.(fastZones.length ? safe : null, fastZones)
      } else if (!comZona.length || rapidaLimpa) {
        // ── Caso 2: nenhuma rota passa por zona (ou a mais rápida está limpa; as outras mostram o seu estado)
        setTipoAnalise('sem_zonas')
        setZonesOnRoute([])
        setSafeRoute(null)
        onSafeRouteReadyRef.current?.(null, [])
      } else if (safe) {
        // ── Caso 3: existe rota segura
        setZonesOnRoute(fastZones)
        setSafeRoute(safe)
        setRouteChoice('safe')
        setTipoAnalise('tem_rota_segura')
        onSafeRouteReadyRef.current?.(safe, fastZones)
      } else {
        // ── Caso 4: impossível evitar
        setZonesOnRoute(fastZones)
        setSafeRoute(null)
        setTipoAnalise('todas_passam_por_zona')
        onSafeRouteReadyRef.current?.(null, fastZones)
      }
      setSafeRouteLoading(false)
    }).catch(() => {
      if (stale()) return
      setTipoAnalise('sem_zonas')
      setSafeRouteLoading(false)
    })
  }, [routesByMode, selectedMode])

  const switchMode = (mode: ModeKey) => {
    if (mode === selectedMode) return
    prevNotifiedMode.current = null
    zoneCheckedModeRef.current = null
    setSelectedMode(mode)
    setLocalIdx(0)
    setZonesOnRoute([])
    setSafeRoute(null)
    setSafeRouteLoading(false)
    setRouteChoice('safe')
  }

  const pickRoute = (i: number) => {
    setLocalIdx(i)
    onRouteSelectedRef.current?.(i)
  }

  const confirm = () => {
    const routes = routesByMode[selectedMode] ?? []
    const usesSafe = !altManual && zonesOnRoute.length > 0 && routeChoice === 'safe' && safeRoute
    const route = usesSafe ? safeRoute : altManual ? routes[localIdx] : (zonesOnRoute.length > 0 ? fastRoute : routes[localIdx])
    if (!route) return
    localStorage.setItem('navMode', selectedMode)
    onConfirm(getProfileForMode(selectedMode), selectedMode, route)
  }

  const routes = routesByMode[selectedMode] ?? []
  const isLoading = loadingModes.includes(selectedMode)
  // a "rápida" é a alternativa escolhida (por defeito a 1.ª, a mesma que o Google mostraria)
  const fastIdx = routes.length ? routes.reduce((b: number, r: any, i: number) => r.duration < routes[b].duration ? i : b, 0) : 0
  const fastRoute = routes[fastIdx] ?? routes[0]
  // alternativa escolhida à mão (nem a mais rápida, nem a "segura" calculada): tem o seu próprio estado
  const analiseSel = analiseRotas.find(a => a.route === routes[localIdx])
  const altManual = !!analiseSel && localIdx !== fastIdx && routes[localIdx] !== safeRoute
    && (tipoAnalise === 'tem_rota_segura' || tipoAnalise === 'sem_zonas' || tipoAnalise === 'todas_passam_por_zona')
  const hasZones = zonesOnRoute.length > 0

  const extraMinutos = safeRoute && fastRoute
    ? Math.max(0, Math.round((safeRoute.duration - fastRoute.duration) / 60))
    : 0
  const extraKm = safeRoute && fastRoute ? (safeRoute.distance - fastRoute.distance) / 1000 : 0
  const zonasTxt = t(zonesOnRoute.length === 1 ? 'mapa.rota_zona1' : 'mapa.rota_zonasN', { n: zonesOnRoute.length })

  const levelColor = (level: string) =>
    level === 'critical' ? '#7c3aed' : level === 'high' ? '#dc2626' : '#f97316'

  const handleDragStart = (e: React.TouchEvent) => {
    // 13/12: só arrasta pela pega/abas (topo do painel). Antes, deslizar nas pastilhas das rotas
    // minimizava o painel e o botão Iniciar sumia.
    const topo = e.currentTarget.getBoundingClientRect().top
    if (e.touches[0].clientY - topo > 56) { dragStartYRef.current = null; return }
    dragStartYRef.current = e.touches[0].clientY
    dragDeltaRef.current = 0
  }
  const handleDragMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return
    dragDeltaRef.current = e.touches[0].clientY - dragStartYRef.current
  }
  const handleDragEnd = () => {
    const delta = dragDeltaRef.current
    if (delta > 100) {
      // Drag down → minimize
      setHeightState('minimized')
    } else if (delta < -80) {
      // Drag up → expand
      setHeightState('expanded')
    } else if (delta > 40 && heightState === 'expanded') {
      // Drag down from expanded → normal
      setHeightState('normal')
    }
    dragStartYRef.current = null
    dragDeltaRef.current = 0
  }

  const isMinimized = heightState === 'minimized'
  const [detalhes, setDetalhes] = useState(false)
  const [evitarAuto, setEvitarAuto] = useState(false)
  const adminUser = useStore(s => s.user)
  const ehSuper = adminUser?.id === ADMIN_UID || !!adminUser?.isSuperAdmin
  const [debugZonas, setDebugZonas] = useState('')
  useEffect(() => { setEvitarAuto(evitarAutoestradas()) }, [])
  const trocarAuto = async () => {
    const v = !evitarAuto
    setEvitarAuto(v); setEvitarAutoestradas(v)
    setLoadingModes(prev => [...prev, 'car'])
    try {
      const rs = await fetchRoutes(originRef.current, destinationRef.current, 'driving-traffic')
      setRoutesByMode(prev => ({ ...prev, car: rs }))
      zoneCheckedModeRef.current = null; prevNotifiedMode.current = null
    } finally { setLoadingModes(prev => prev.filter(k => k !== 'car')) }
  }

  // ── Estilo Google Maps: painel branco e baixo; o mapa é que mostra as rotas ──
  const C = { text: '#202124', muted: '#5f6368', line: '#e8eaed', blue: '#1a73e8', safe: '#188038', fast: '#e37400', warn: '#b06000' }
  const temEscolha = tipoAnalise === 'tem_rota_segura' && hasZones && !!safeRoute
  const usandoSegura = temEscolha ? routeChoice === 'safe' : !!(safeRoute && tipoAnalise === 'destino_em_zona')
  const rotaAtual = altManual ? routes[localIdx] : temEscolha ? (routeChoice === 'safe' ? safeRoute : fastRoute) : (tipoAnalise === 'destino_em_zona' ? (safeRoute ?? routes[localIdx] ?? fastRoute) : routes[localIdx])
  const corTempo = altManual ? (analiseSel!.zones.length ? C.fast : C.safe) : temEscolha ? (routeChoice === 'safe' ? C.safe : C.fast) : (rotaAtual && hasCongestion(rotaAtual) ? '#d93025' : C.safe)
  const nomeVia = rotaAtual ? getRouteName(rotaAtual) : ''

  let linhaInfo: { txt: string; cor: string } | null = null
  if (tipoAnalise === 'loading' || safeRouteLoading) linhaInfo = { txt: t('mapa.rota_verificandoZonas'), cor: C.muted }
  else if (altManual && analiseSel) {
    const n = analiseSel.zones.length
    const zt = t(n === 1 ? 'mapa.rota_zona1' : 'mapa.rota_zonasN', { n })
    linhaInfo = n === 0 ? { txt: t('mapa.rota_semZonas'), cor: C.safe }
      : { txt: analiseSel.expM >= 50 ? t('mapa.rota_passaPorDentro', { zonas: zt, dist: fmtDist(analiseSel.expM) }) : t('mapa.rota_passaPor', { zonas: zt }), cor: C.fast }
  }
  else if (tipoAnalise === 'destino_em_zona') linhaInfo = { txt: t('mapa.rota_destinoEmZona') + (destZonaInfo?.areaName ? ` · ${destZonaInfo.areaName}` : ''), cor: C.warn }
  else if (tipoAnalise === 'todas_passam_por_zona') linhaInfo = { txt: t('mapa.rota_todasPassam', { zonas: zonasTxt }), cor: C.warn }
  else if (temEscolha && routeChoice === 'safe') linhaInfo = { txt: extraMinutos > 0 ? t('mapa.rota_evitaMais', { zonas: zonasTxt, n: extraMinutos }) : t('mapa.rota_evitaMesmo', { zonas: zonasTxt }), cor: C.safe }
  else if (temEscolha) linhaInfo = { txt: fastRiskMeters >= 50 ? t('mapa.rota_passaPorDentro', { zonas: zonasTxt, dist: fmtDist(fastRiskMeters) }) : t('mapa.rota_passaPor', { zonas: zonasTxt }), cor: C.fast }
  else if (origemZona) linhaInfo = { txt: t('mapa.rota_dentroDe', { nome: origemZona.name }), cor: C.warn }
  else if (tipoAnalise === 'sem_zonas') linhaInfo = { txt: t('mapa.rota_semZonas'), cor: C.safe }

  const podeIniciar = !isLoading && routes.length > 0 && !(temEscolha && routeChoice === 'safe' && safeRouteLoading)
  const corBotao = !podeIniciar ? '#9aa0a6' : altManual ? (analiseSel!.zones.length ? C.fast : '#0b6e63') : temEscolha && routeChoice === 'fast' ? C.fast : '#0b6e63'

  return (
    <div
      onClick={e => e.stopPropagation()}
      onTouchStart={handleDragStart}
      onTouchMove={handleDragMove}
      onTouchEnd={handleDragEnd}
      style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 9999,
        background: '#ffffff', color: C.text,
        borderRadius: '18px 18px 0 0',
        boxShadow: '0 -2px 14px rgba(0,0,0,0.22)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        maxHeight: isMinimized ? 64 : detalhes ? '72vh' : '54vh',
        transition: 'max-height 0.25s ease',
        animation: 'slideUp 0.22s ease-out',
      }}
    >
      {/* pega */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 16px 2px', flexShrink: 0 }}
        onClick={() => isMinimized && setHeightState('normal')}>
        <div style={{ width: 36, height: 4, background: '#dadce0', borderRadius: 2 }} />
        {isMinimized && <span style={{ fontSize: 11, color: C.muted, marginTop: 6 }}>{t('mapa.rota_deslizar')}</span>}
      </div>

      {!isMinimized && (<>
      {/* modos pequenos numa linha + fechar (como o Google: 🚗 11 min  🚲 16 min …) */}
      <div style={{ display: 'flex', alignItems: 'center', padding: '2px 8px 0 12px', borderBottom: `1px solid ${C.line}`, flexShrink: 0 }}>
        {ACTIVE_TABS.map(tab => {
          const sel = tab.key === selectedMode
          const tr = routesByMode[tab.key]
          const lbl = loadingModes.includes(tab.key) ? '…' : tr?.[0] ? `${fmtEta(tr[0].duration)} min` : '--'
          return (
            <button key={tab.key} onClick={() => switchMode(tab.key)} aria-label={t(tab.label)} style={{
              display: 'flex', alignItems: 'center', gap: 5, padding: '9px 10px 8px', marginRight: 2,
              background: 'none', border: 'none', cursor: 'pointer',
              borderBottom: sel ? `3px solid ${C.blue}` : '3px solid transparent',
              color: sel ? C.blue : C.muted, fontWeight: sel ? 700 : 500, fontSize: 14,
            }}>
              <span style={{ fontSize: 16, filter: sel ? 'none' : 'grayscale(0.6)' }}>{tab.icon}</span>{lbl}
            </button>
          )
        })}
        <button onClick={onClose} aria-label={t('mapa.fechar')} style={{ marginLeft: 'auto', width: 34, height: 34, borderRadius: 17, border: 'none', background: '#f1f3f4', color: C.muted, fontSize: 16, cursor: 'pointer' }}>✕</button>
      </div>

      {/* 09/12: De / Para como no Google Maps — tocar muda o ponto, ⇅ inverte */}
      {onEscolherPartida && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px 6px 14px', borderBottom: `1px solid ${C.line}`, flexShrink: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 14, flexShrink: 0 }} aria-hidden>
            <span style={{ width: 11, height: 11, borderRadius: 6, border: `2.5px solid ${partidaEscolhida ? '#5f6368' : C.blue}`, background: partidaEscolhida ? '#fff' : C.blue, boxSizing: 'border-box' }} />
            <span style={{ width: 2, height: 14, margin: '3px 0', backgroundImage: 'linear-gradient(#9aa0a6 50%, transparent 50%)', backgroundSize: '2px 4px' }} />
            <span style={{ fontSize: 13, lineHeight: 1, color: '#d93025' }}>📍</span>
          </div>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {[
              { k: 'de', txt: partidaEscolhida ? (nomePartida || t('mapa.pontoNoMapa')) : t('mapa.suaLocalizacao'), cor: partidaEscolhida ? C.text : C.blue, on: onEscolherPartida },
              { k: 'para', txt: nomeDestino || t('mapa.destino'), cor: C.text, on: onEscolherDestino },
            ].map((r) => (
              <button key={r.k} onClick={r.on} disabled={!r.on} aria-label={r.k === 'de' ? t('mapa.rota_mudarPartida') : t('mapa.rota_mudarDestino')} style={{
                textAlign: 'left', padding: '6px 10px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#fff',
                fontSize: 14, fontWeight: 600, color: r.cor, cursor: r.on ? 'pointer' : 'default',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>{r.txt}</button>
            ))}
          </div>
          {onInverter && (
            <button onClick={onInverter} aria-label={t('mapa.rota_inverter')} style={{ width: 38, height: 38, borderRadius: 19, border: 'none', background: 'none', color: '#3c4043', fontSize: 20, cursor: 'pointer', flexShrink: 0 }}>⇅</button>
          )}
        </div>
      )}
      {partidaEscolhida && onUsarMinhaLocalizacao && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 16px', borderBottom: `1px solid ${C.line}`, flexShrink: 0, fontSize: 12, color: '#7c3aed', background: '#f5f3ff' }}>
          <span style={{ flex: 1 }}>{t('mapa.rota_partidaSimulacao')}</span>
          <button onClick={onUsarMinhaLocalizacao} style={{ background: 'none', border: 'none', color: C.blue, fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: '4px 2px' }}>{t('mapa.usarMinhaLocalizacao')}</button>
        </div>
      )}

      {/* resumo da rota */}
      <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '10px 16px 4px' } as React.CSSProperties}>
        {isLoading ? (
          <div style={{ padding: '14px 0', color: C.muted, fontSize: 14 }}>{t('mapa.rota_calculando')}</div>
        ) : routes.length === 0 ? (
          <div style={{ padding: '14px 0', color: '#d93025', fontSize: 14 }}>{t('mapa.rota_naoDisponivel')}</div>
        ) : (<>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 24, fontWeight: 600, color: corTempo }}>{/* i18n-ok */}{rotaAtual ? `${fmtEta(rotaAtual.duration)} min` : '--'}</span>
            <span style={{ fontSize: 16, color: C.muted }}>{/* i18n-ok */}{rotaAtual ? `(${fmtDist(rotaAtual.distance)})` : ''}</span>
            <span style={{ marginLeft: 'auto', fontSize: 13, color: C.muted }}>{rotaAtual ? t('mapa.rota_chegaAs', { hora: fmtArrival(rotaAtual.duration) }) : ''}</span>
          </div>
          <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
            {altManual ? t('mapa.rota_alternativa') : usandoSegura ? t('mapa.rota_segura') : temEscolha ? t('mapa.rota_maisRapida') : rotaAtual?._habitual ? t('mapa.rota_habitual') : rotaAtual?._semAutoestrada ? t('mapa.rota_semAutoestrada') : localIdx === fastIdx ? t('mapa.rota_maisRapida') : t('mapa.rota_alternativa')}
            {nomeVia ? ' · ' + t('mapa.rota_via', { nome: nomeVia }) : ''}
          </div>
          {linhaInfo && <div style={{ fontSize: 13, fontWeight: 600, color: linhaInfo.cor, marginTop: 5 }}>{linhaInfo.txt}</div>}

          {/* escolha segura / rápida em pastilhas pequenas */}
          {temEscolha && (
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              {([['safe', t('mapa.rota_pilulaSegura'), safeRoute, C.safe], ['fast', t('mapa.rota_pilulaRapida'), fastRoute, C.fast]] as const).map(([k, lbl, r, cor]) => {
                const sel = !altManual && routeChoice === k
                return (
                  <button key={k} onClick={() => {
                    setRouteChoice(k)
                    const i = k === 'fast' ? fastIdx : routes.indexOf(safeRoute)
                    pickRoute(i >= 0 ? i : fastIdx)
                  }} style={{
                    flex: 1, padding: '7px 0', borderRadius: 18, cursor: 'pointer', fontSize: 13, fontWeight: 700,
                    border: sel ? `2px solid ${cor}` : `1px solid ${C.line}`,
                    background: sel ? (k === 'safe' ? '#e6f4ea' : '#fef3e8') : '#fff', color: sel ? cor : C.muted,
                  }}>{lbl} · {/* i18n-ok */}{r ? `${fmtEta(r.duration)} min` : '--'}</button>
                )
              })}
            </div>
          )}

          {/* com escolha segura/rápida: as outras alternativas, cada uma com o seu estado (⚠ zona · ✓ livre) */}
          {temEscolha && routes.some((r: any, i: number) => i !== fastIdx && r !== safeRoute) && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8, overflowX: 'auto' }}>
              {routes.map((r: any, i: number) => {
                if (i === fastIdx || r === safeRoute) return null
                const a = analiseRotas.find(x => x.route === r)
                const sel = altManual && i === localIdx
                return (
                  <button key={i} onClick={() => { setRouteChoice('fast'); pickRoute(i) }} style={{
                    padding: '6px 12px', borderRadius: 16, whiteSpace: 'nowrap', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                    border: sel ? `2px solid ${C.blue}` : `1px solid ${C.line}`,
                    background: sel ? '#e8f0fe' : '#fff', color: sel ? C.blue : C.muted,
                  }}>{a ? (a.zones.length ? '⚠ ' : '✓ ') : ''}{fmtEta(r.duration)} min</button>
                )
              })}
            </div>
          )}

          {/* sem zonas: alternativas em pastilhas (o mapa mostra-as) */}
          {!temEscolha && (tipoAnalise !== 'destino_em_zona' || !safeRoute) && routes.length > 1 && (
            <div style={{ display: 'flex', gap: 8, marginTop: 10, overflowX: 'auto' }}>
              {routes.map((r: any, i: number) => (
                <button key={i} onClick={() => pickRoute(i)} style={{
                  padding: '6px 12px', borderRadius: 16, whiteSpace: 'nowrap', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                  border: i === localIdx ? `2px solid ${C.blue}` : `1px solid ${C.line}`,
                  background: i === localIdx ? '#e8f0fe' : '#fff', color: i === localIdx ? C.blue : C.muted,
                }}>{analiseRotas.find(x => x.route === r)?.zones.length ? '⚠ ' : ''}{fmtEta(r.duration)} min{r._habitual ? ' ⭐' : ''}{r._semAutoestrada ? ' · ' + t('mapa.rota_porDentro') : ''}</button>
              ))}
            </div>
          )}

          {selectedMode === 'car' && (
            <div style={{ marginTop: 8 }}>
              <button onClick={trocarAuto} style={{
                padding: '5px 12px', borderRadius: 16, cursor: 'pointer', fontSize: 12, fontWeight: 600,
                border: evitarAuto ? `2px solid ${C.blue}` : `1px solid ${C.line}`,
                background: evitarAuto ? '#e8f0fe' : '#fff', color: evitarAuto ? C.blue : C.muted,
              }}>{evitarAuto ? '✓ ' : ''}{t('mapa.evitarAuto')}</button>
            </div>
          )}

          {ehSuper && debugZonas && (
            <pre style={{ margin: '8px 0 0', padding: '6px 8px', background: '#f3e8ff', color: '#581c87', borderRadius: 8, fontSize: 10, lineHeight: 1.35, whiteSpace: 'pre-wrap' }}>{debugZonas}</pre>
          )}

          {/* detalhes só quando o rider quer */}
          {detalhes && (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.line}`, fontSize: 13, color: C.text, lineHeight: 1.45 }}>
              {temEscolha && fastRoute && (
                <p style={{ margin: '0 0 8px' }}>
                  {t('mapa.rota_seguraLeva')} <b>{extraMinutos > 0 ? `+${extraMinutos} min` /* i18n-ok */ : t('mapa.rota_mesmoTempo')}</b>
                  {Math.abs(extraKm) >= 0.1 && <> {t('mapa.e')} <b>{extraKm > 0 ? '+' : ''}{extraKm.toLocaleString(idiomaAtual(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km</b></>} {t('mapa.rota_eEvita')} <b>{zonasTxt}</b>
                  {fastRiskMeters >= 50 && <> {t('mapa.rota_dentroZonasRapida', { dist: fmtDist(fastRiskMeters) })}</>}.
                </p>
              )}
              {zonesOnRoute.length > 0 && zonesOnRoute.map(z => (
                <div key={z.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: levelColor(z.actualLevel), display: 'inline-block' }} />
                  <span style={{ flex: 1 }}>{z.name}</span>
                  {z.isPicoAgora && <span style={{ fontSize: 11, color: levelColor(z.actualLevel), fontWeight: 700 }}>{t('mapa.horaDePico')}</span>}
                </div>
              ))}
              {temEscolha && routeChoice === 'fast' && (
                <p style={{ margin: '8px 0 0', color: C.fast }}>{t('mapa.rota_alertaRapida')}</p>
              )}
              {tipoAnalise === 'destino_em_zona' && (
                <p style={{ margin: '8px 0 0', color: C.warn }}>{t('mapa.rota_destinoCuidado')}</p>
              )}
            </div>
          )}
        </>)}
      </div>
      </>)}

      {/* botões, como no Google: [Iniciar] [Detalhes] */}
      <div style={{ flexShrink: 0, display: 'flex', gap: 10, padding: '8px 16px', paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))' }}>
        <button onClick={confirm} disabled={!podeIniciar} style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '11px 22px', borderRadius: 24, border: 'none',
          background: corBotao, color: '#fff', fontWeight: 700, fontSize: 16, cursor: podeIniciar ? 'pointer' : 'not-allowed',
        }}>
          {partidaEscolhida ? <><span style={{ fontSize: 13 }}>🧪</span> {t('mapa.simular')}</> : <><span style={{ fontSize: 13 }}>▲</span> {t('mapa.iniciar')}</>}
        </button>
        {!isMinimized && routes.length > 0 && (hasZones || tipoAnalise === 'destino_em_zona' || tipoAnalise === 'todas_passam_por_zona') && (
          <button onClick={() => setDetalhes(d => !d)} style={{
            padding: '11px 18px', borderRadius: 24, border: 'none', background: '#e8f0fe', color: '#0b57d0', fontWeight: 600, fontSize: 15, cursor: 'pointer',
          }}>
            {detalhes ? t('mapa.menos') : t('mapa.detalhes')}
          </button>
        )}
      </div>
    </div>
  )
}
