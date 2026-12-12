// src/app/page.tsx
'use client'
import { VERSAO } from '@/lib/version'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useLang } from '@/contexts/LangContext'
import { tx } from '@/lib/idioma'
import { useAuth } from '@/contexts/AuthContext'
import { useStore } from '@/lib/store'
import { useGeolocation } from '@/hooks/useGeolocation'
import { getDemoInfo } from '@/lib/demo'
import { getEmergencyContacts, clearLocation, clearGlobalPresence, getOwnedService, publishServicePresence, clearServicePresence, markOnboardingDone } from '@/lib/firestore'
// firebase/firestore direct imports removed — all Firestore access goes through src/lib/firestore.ts
import Entrada from '@/components/Auth/Entrada'
import VerifyEmailGate from '@/components/Auth/VerifyEmailGate'
import BottomNav, { Tab } from '@/components/Layout/BottomNav'
import ReportModal from '@/components/Report/ReportModal'
import GroupsScreen from '@/components/Groups/GroupsScreen'
import ServicesScreen from '@/components/Services/ServicesScreen'
import EarningsScreen from '@/components/Earnings/EarningsScreen'
import SafetyScreen from '@/components/Safety/SafetyScreen'
import FeedbackButton from '@/components/Feedback/FeedbackButton'
import BetaBanner from '@/components/Layout/BetaBanner'
import SideMenu from '@/components/Layout/SideMenu'
import SOSModal from '@/components/Layout/SOSModal'
import PartnersScreen from '@/components/Partners/PartnersScreen'
import ServiceRequestsScreen from '@/components/Services/ServiceRequestsScreen'
import MyServicesScreen from '@/components/Services/MyServicesScreen'
import MechanicAlertOverlay from '@/components/Services/MechanicAlertOverlay'
import OnboardingScreen from '@/components/Onboarding/OnboardingScreen'
import UpgradeScreen from '@/components/Upgrade/UpgradeScreen'
import ShiftBar from '@/components/Shift/ShiftBar'
import { useShift } from '@/contexts/ShiftContext'
import MapSearchBar from '@/components/Map/MapSearchBar'
import dynamic from 'next/dynamic'
import SafeBoundary from '@/components/SafeBoundary'
import GroupSosListener from '@/components/Groups/GroupSosListener'
import { iniciarPresenca } from '@/lib/presenca'

const SHOW_DEMO_BANNER = false

// Buscas no mapa a partir do menu. (Recarga, Pausa e Emergência saíram em nov 2026: não eram
// usadas — os cafés/restaurantes com desconto estão em Parceiros e a emergência é o botão SOS.)
// label = chave de tradução (traduzida na hora de mostrar / de passar ao mapa)
const CATEGORIES = [
  { key: 'mechanic',  label: 'geral.catMechanic', icon: '🔧', query: 'bicycle repair' }, // i18n-ok (chave)
  { key: 'partners',  label: 'geral.catPartners', icon: '🤝', query: '' }, // i18n-ok (chave)
] as const

const MapView = dynamic(() => import('@/components/Map/MapView'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center" style={{background:'var(--bg)'}}>
      <div className="text-center">
        <div className="w-10 h-10 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-3" style={{borderColor:'#d97706',borderTopColor:'transparent'}} />
        <p className="text-sm" style={{color:'var(--muted)'}}>{tx('geral.loadingMap')}</p>
      </div>
    </div>
  ),
})

export default function Home() {
  const { firebaseUser, loading } = useAuth()
  const { isActive: isShiftActive } = useShift()
  const { t, lang } = useLang()
  const user = useStore((s) => s.user)
  const setUser = useStore((s) => s.setUser)
  const setEmergencyContacts = useStore((s) => s.setEmergencyContacts)
  const isSharingLocation = useStore((s) => s.isSharingLocation)
  const setIsSharingLocation = useStore((s) => s.setIsSharingLocation)
  const activeGroupId = useStore((s) => s.activeGroupId)
  const currentLocation = useStore((s) => s.currentLocation)
  const [activeTab, setActiveTab] = useState<Tab>('map')
  const [showReport, setShowReport] = useState(false)
  const closeReport = useCallback(() => setShowReport(false), [])
  const [reportLocation, setReportLocation] = useState<{ lat: number; lng: number; timestamp?: number } | null>(null)
  const [showFeedback, setShowFeedback] = useState(false)
  const [showSideMenu, setShowSideMenu] = useState(false)
  const [showSOS, setShowSOS] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [demoInfo, setDemoInfo] = useState({ isDemo: false, daysLeft: 0 })
  const [isNavigating, setIsNavigating] = useState(false)
  const [isModeSelector, setIsModeSelector] = useState(false)
  const [searchDest, setSearchDest] = useState<{ lat: number; lng: number } | null>(null)
  const [activeSearchCategory, setActiveSearchCategory] = useState<typeof CATEGORIES[number] | null>(null)
  const [categoryLoading, setCategoryLoading] = useState(false)
  // categoria com o nome já traduzido para o mapa (memo: o mapa só reage à troca de key)
  const searchCategoryT = useMemo(() => activeSearchCategory ? { ...activeSearchCategory, label: t(activeSearchCategory.label) } : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeSearchCategory, lang])
  const [showUpgradeScreen, setShowUpgradeScreen] = useState(false)
  // parceiros escolhidos na tela Parceiros para aparecerem no mapa (só esses)
  const [partnerIds, setPartnerIds] = useState<string[] | null>(null)
  // 07/12 (Maurício): Oficinas/categorias ficavam marcadas no mapa (com o botão amarelo ✕) até
  // fechar à mão. Agora somem sozinhas ao sair do mapa, ao escolher um destino ou ao navegar.
  useEffect(() => {
    if (!activeSearchCategory) return
    if (activeTab !== 'map' || isNavigating || searchDest) { setActiveSearchCategory(null); setPartnerIds(null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isNavigating, searchDest])

  // 09/12 (auditoria E01): links diretos e atalhos do app instalado (/?abrir=sos|report|groups|…)
  const abrirFeitoRef = useRef(false)
  useEffect(() => {
    if (!user?.id || abrirFeitoRef.current || typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const alvo = url.searchParams.get('abrir')
    if (!alvo) return
    abrirFeitoRef.current = true
    url.searchParams.delete('abrir')
    window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash)
    if (alvo === 'sos') { setShowSOS(true); return }            // só abre a tela; o rider escolhe o que fazer
    if (alvo === 'report') { setActiveTab('map' as Tab); setReportLocation(currentLocation ? { ...currentLocation, timestamp: Date.now() } : null); setShowReport(true); return }
    const abas: Record<string, Tab> = { map: 'map', groups: 'groups', earnings: 'earnings', safety: 'safety', services: 'services', partners: 'partners' } as any
    if (abas[alvo]) setActiveTab(abas[alvo])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  // 09/12: este aparelho já entrou → depois de sair vai direto ao login (sem a apresentação)
  useEffect(() => { if (user?.id) try { localStorage.setItem('zivo-ja-entrou', '1') } catch {} }, [user?.id])

  // 09/12: "online agora" para o admin (app aberto neste celular; sem localização)
  const navegandoRef = useRef(false)
  navegandoRef.current = isNavigating
  useEffect(() => {
    if (!user?.id) return
    return iniciarPresenca(user.id, () => navegandoRef.current)
  }, [user?.id])

  useGeolocation({
    groupId: activeGroupId || undefined,
    userId: user?.id,
    enabled: isSharingLocation,
  })

  const ADMIN_UID = 'kXNpNTLYe5P55PhI8K4VrZSahOC2'

  // NOTE: One-time zone cleanup (mapaClearedV2) was permanently removed.
  // It used localStorage as guard, which failed on new devices/browsers and wiped ALL zones.

  // Show onboarding on first login
  // Só aparece a quem nunca a viu: a marca fica na conta (Firestore), não só no telemóvel.
  // Quem já tem contactos de emergência também não volta a ver.
  useEffect(() => {
    if (!firebaseUser?.uid || !user) return
    let local = false
    try { local = !!localStorage.getItem(`ridershield_onboarding_${firebaseUser.uid}`) } catch {}
    const jaViu = local || !!user.onboardingDone || !!user.hasEmergencyContacts
    if (!jaViu) { setShowOnboarding(true); return }
    if (!user.onboardingDone) markOnboardingDone(firebaseUser.uid).catch(() => {})
  }, [firebaseUser?.uid, user?.id])

  // Contatos de emergência (09/12, auditoria: os contatos do admin já não vêm escritos no código)
  useEffect(() => {
    if (!firebaseUser?.uid) return
    getEmergencyContacts(firebaseUser.uid).then((contacts) => setEmergencyContacts(contacts ?? null)).catch(() => {})
  }, [firebaseUser?.uid])

  // Clear location on page unload
  useEffect(() => {
    if (!user?.id || !isSharingLocation || !activeGroupId) return
    const cleanup = () => { clearLocation(user.id, activeGroupId); clearGlobalPresence(user.id) }
    window.addEventListener('beforeunload', cleanup)
    return () => window.removeEventListener('beforeunload', cleanup)
  }, [user?.id, activeGroupId, isSharingLocation])

  // 09/12 (auditoria S07 / GDPR): compartilhar a localização ao vivo começa DESLIGADO e só liga por
  // escolha do rider (menu ou no grupo). Antes ligava sozinho no 1.º uso — quem ficou ligado assim volta
  // a desligado até escolher. A navegação usa o GPS sem compartilhar nada.
  useEffect(() => {
    if (!user?.id) return
    let escolheu = false, saved: string | null = null
    try { escolheu = localStorage.getItem('locationSharingEscolha') === '1'; saved = localStorage.getItem('locationSharing') } catch {}
    setIsSharingLocation(escolheu && saved === 'true')
    if (!escolheu) { try { localStorage.setItem('locationSharing', 'false') } catch {} ; clearGlobalPresence(user.id) }
  }, [user?.id])

  // Teste PRO grátis: 14 dias (30 com código de convite) — ver src/lib/demo.ts
  useEffect(() => {
    const info = getDemoInfo(!!user?.convidado)
    setDemoInfo(info)
    if (info.isDemo && user && !user.isPremium) {
      setUser({ ...user, isPremium: true })
    }
  }, [user?.id])

  // Publica a presença do dono de um serviço (mecânico)
  useEffect(() => {
    if (!user?.id) return
    getOwnedService(user.id).then((owned) => {
      if (!owned) return
      publishServicePresence(owned.id, user.id)
      const cleanup = () => clearServicePresence(owned.id, user.id)
      window.addEventListener('beforeunload', cleanup)
      // Store cleanup ref on window to avoid duplicate listeners across re-renders
      ;(window as any).__svcPresenceCleanup = cleanup
    })
    return () => {
      const cleanup = (window as any).__svcPresenceCleanup
      if (cleanup) window.removeEventListener('beforeunload', cleanup)
    }
  }, [user?.id])

  // email confirmado: obrigatório para usar a app (admins ficam de fora para nunca se trancarem)
  const [emailOk, setEmailOk] = useState(true)
  useEffect(() => {
    if (!firebaseUser) return
    setEmailOk(firebaseUser.emailVerified || firebaseUser.uid === ADMIN_UID || !!user?.isAdmin)
  }, [firebaseUser?.uid, firebaseUser?.emailVerified, user?.isAdmin])

  if (loading) {
    return (
      <div style={{ position: 'fixed', inset: 0, background: '#0a0e1a', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
        {/* Radial glow */}
        <div style={{ position: 'absolute', width: 320, height: 320, borderRadius: '50%', background: 'radial-gradient(circle, rgba(245,158,11,0.12) 0%, transparent 70%)', pointerEvents: 'none' }} />
        {/* Shield logo with glow */}
        <div style={{ position: 'relative', marginBottom: 28 }}>
          <div style={{ position: 'absolute', inset: -20, borderRadius: '50%', background: 'radial-gradient(circle, rgba(245,158,11,0.22) 0%, transparent 70%)', filter: 'blur(14px)', pointerEvents: 'none' }} />
          <img src="/icons/v2/zivo-app.svg" alt="ZIVO" width={112} height={112} style={{ position: 'relative', borderRadius: 28 }} />
        </div>
        <h1 style={{ fontSize: 52, fontWeight: 900, color: 'white', letterSpacing: -2, margin: 0, lineHeight: 1 }}>ZIVO</h1>
        <p style={{ fontSize: 15, color: 'rgba(255,255,255,0.45)', marginTop: 10, letterSpacing: 1.5, textTransform: 'uppercase', fontWeight: 500 }}>{t('geral.slogan')}</p>
        <div className="animate-spin" style={{ marginTop: 52, width: 28, height: 28, borderRadius: '50%', border: '2.5px solid rgba(245,158,11,0.25)', borderTopColor: '#f59e0b' }} />
        {/* versão: dois telemóveis com o mesmo texto = mesma versão */}
        <p style={{ position: 'absolute', bottom: 'calc(22px + env(safe-area-inset-bottom, 0px))', fontSize: 12, color: 'rgba(255,255,255,0.35)', letterSpacing: 0.5, margin: 0 }}>{VERSAO}</p>
      </div>
    )
  }

  if (!firebaseUser || !user) return <Entrada />
  if (!emailOk) return <VerifyEmailGate onVerified={() => setEmailOk(true)} />

  return (
    <div className="flex flex-col h-full" style={{background:'var(--bg)'}}>
      <BetaBanner onFeedback={() => setShowFeedback(true)} />
      <ShiftBar />

      {/* Demo banner */}
      {SHOW_DEMO_BANNER && demoInfo.isDemo && (
        <div className="flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-semibold flex-shrink-0"
          style={{background:'rgba(245,158,11,0.15)',borderBottom:'1px solid rgba(245,158,11,0.2)',color:'#93c5fd'}}>
          {t('geral.demoBanner', { n: demoInfo.daysLeft })}
        </div>
      )}

      <div className="flex-1 overflow-hidden relative">
        {/* Map always fills the entire container — no z-index when on map tab so internal controls at z-[400] are above the search overlay at z-[200] */}
        <div className={`absolute inset-0 ${activeTab==='map'?'':'z-0 pointer-events-none'}`}>
          <SafeBoundary name="mapa" fallback={(reset) => (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, background: 'var(--bg, #0a0e1a)', color: 'var(--text, #fff)' }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{t('geral.mapProblem')}</div>
              <button onClick={reset} style={{ background: '#d97706', color: 'white', border: 'none', borderRadius: 12, padding: '10px 20px', fontWeight: 700 }}>{t('geral.reloadMap')}</button>
            </div>
          )}>
          <MapView
            currentUserId={firebaseUser?.uid}
            requestNavTo={searchDest}
            onNavRequested={() => setSearchDest(null)}
            onNavigationChange={setIsNavigating}
            onModeSelectorChange={setIsModeSelector}
            searchCategory={searchCategoryT}
            partnerIds={partnerIds}
            onOpenPartners={() => setActiveTab('partners' as Tab)}
            onCategorySearching={setCategoryLoading}
            onCloseCategory={() => { setActiveSearchCategory(null); setPartnerIds(null) }}
            onSOS={() => setShowSOS(true)}
            workMode={isShiftActive}
            onReport={() => { setReportLocation(currentLocation ? { ...currentLocation, timestamp: Date.now() } : null); setShowReport(true) }}
            controlsTopOffset={activeSearchCategory ? 104 : 66}
            externalReportOpen={showReport}
            isActive={activeTab === 'map'}
          />
          </SafeBoundary>
        </div>

        {/* Floating search bar + category chips — z-[500] so the MapSearchBar full-screen overlay (fixed, z=2000 within this context) paints above MapView controls at z-[400] */}
        {/* 09/12: escondida com o painel de rotas aberto (lá em cima ficam De/Para e o "Escolher no mapa", como no Google) */}
        {activeTab === 'map' && !isNavigating && !isModeSelector && (
          <div className="absolute z-[500] pointer-events-none" style={{ top: 8, left: 12, right: 12 }}>
            <div className="pointer-events-auto">
              <MapSearchBar
                onPlaceSelected={(lat, lng) => setSearchDest({ lat, lng })}
                userLocation={currentLocation ?? undefined}
              />
            </div>
            {/* Categorias agora ficam no menu lateral (☰) — aqui só aparece a busca ativa, para limpar */}
            {activeSearchCategory && (
              <div className="pointer-events-auto" style={{ marginTop: 8 }}>
                <button
                  onClick={() => { setActiveSearchCategory(null); setPartnerIds(null) }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700, background: '#f59e0b', color: '#0a0e1a', border: 'none', boxShadow: '0 2px 10px rgba(0,0,0,0.35)' }}
                >
                  {categoryLoading
                    ? <span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', border: '2px solid rgba(0,0,0,0.3)', borderTopColor: '#0a0e1a', animation: 'spin 0.7s linear infinite' }} />
                    : <span>{activeSearchCategory.icon}</span>}
                  {activeSearchCategory.key === 'partners' && partnerIds ? t(partnerIds.length === 1 ? 'geral.partnersCount1' : 'geral.partnersCountN', { n: partnerIds.length }) : t(activeSearchCategory.label)} ✕
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab==='groups' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><GroupsScreen /></SafeBoundary></div>}
        {activeTab==='services' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><ServicesScreen onMeusServicos={() => setActiveTab('my-services' as Tab)} /></SafeBoundary></div>}
        {activeTab==='safety' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><SafetyScreen /></SafeBoundary></div>}
        {activeTab==='earnings' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><EarningsScreen /></SafeBoundary></div>}
        {activeTab==='partners' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><PartnersScreen
          onBack={() => setActiveTab('map' as Tab)}
          onShowOnMap={(ids) => { setPartnerIds(ids); setActiveSearchCategory(null); setActiveTab('map' as Tab); setTimeout(() => setActiveSearchCategory(CATEGORIES.find(c => c.key === 'partners') ?? null), 0) }}
          onNavigate={(lat, lng) => { setActiveTab('map' as Tab); setSearchDest({ lat, lng }) }}
        /></SafeBoundary></div>}
        {activeTab==='service-requests' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><ServiceRequestsScreen onBack={() => setActiveTab('map' as Tab)} /></SafeBoundary></div>}
        {activeTab==='my-services' && <div className="absolute inset-0 z-10 overflow-y-auto"><SafeBoundary name="aba"><MyServicesScreen onBack={() => setActiveTab('map' as Tab)} /></SafeBoundary></div>}
      </div>

      {!isNavigating && !isModeSelector && (
        <BottomNav activeTab={activeTab}
          onTabChange={setActiveTab}
          onMenuClick={()=>setShowSideMenu(true)}
          onSOSClick={()=>setShowSOS(true)} />
      )}
      <SafeBoundary name="sobreposicoes">
      {showUpgradeScreen && <UpgradeScreen onClose={() => setShowUpgradeScreen(false)} />}
      {showReport && <ReportModal onClose={closeReport} initialLocation={reportLocation} quick={isNavigating} />}
      {user && <MechanicAlertOverlay onNavigate={(tab) => setActiveTab(tab as Tab)} />}
      {user && <GroupSosListener navegando={isNavigating} onIrAjudar={p => { setActiveTab('map' as Tab); setSearchDest({ lat: p.lat, lng: p.lng }) }} onOpenGroups={() => setActiveTab('groups' as Tab)} onShowOnMap={p => { setActiveTab('map' as Tab); setSearchDest({ lat: p.lat, lng: p.lng }) }} />}
      </SafeBoundary>
      {showSOS && <SOSModal onClose={()=>setShowSOS(false)} />}
      <SafeBoundary name="feedback-menu">
      <FeedbackButton open={showFeedback} onOpen={() => setShowFeedback(true)} onClose={() => setShowFeedback(false)} />
      <SideMenu open={showSideMenu} onClose={() => setShowSideMenu(false)}
        categories={CATEGORIES}
        activeCategoryKey={activeSearchCategory?.key ?? null}
        onCategory={(cat) => { setActiveTab('map' as Tab); setPartnerIds(null); setActiveSearchCategory(prev => prev?.key === cat.key ? null : (CATEGORIES.find(c => c.key === cat.key) ?? null)) }}
        onFeedback={() => setShowFeedback(true)}
        onNavigate={(tab) => {
        if (tab === 'upgrade') { setShowUpgradeScreen(true) } else { setActiveTab(tab as Tab) }
      }} />
      </SafeBoundary>
      {showOnboarding && (
        <OnboardingScreen onComplete={() => {
          try { localStorage.setItem(`ridershield_onboarding_${firebaseUser.uid}`, '1') } catch {}
          markOnboardingDone(firebaseUser.uid).catch(() => {})
          setShowOnboarding(false)
        }} />
      )}
    </div>
  )
}
