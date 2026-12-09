// src/components/Services/ServicesScreen.tsx
'use client'
import { useState, useEffect, useRef } from 'react'
import {
  collection, query, where, onSnapshot, addDoc, serverTimestamp, updateDoc, doc, getDoc,
} from 'firebase/firestore'
import { ref, set, onValue } from 'firebase/database'
import { db, rtdb, auth } from '@/lib/firebase'
import { useStore } from '@/lib/store'
import { useLang } from '@/contexts/LangContext'
import toast from 'react-hot-toast'
import { servicoOnline, onlineHa } from '@/lib/servicos'
import { ativarPush, pushAtivo } from '@/lib/pushCliente'
import { faltaNotaDoRider, novaMedia, PENDENTE_MAX_MS, pendentesParaFechar } from '@/lib/avaliacoes'
import dynamic from 'next/dynamic'
const AcompanharMecanico = dynamic(() => import('./AcompanharMecanico'), { ssr: false })

type ServiceFilter = 'all' | 'mechanic' | 'rescue' | 'hospitals'
type ServiceType = 'mechanic' | 'rescue'
type VehicleType = 'bike' | 'moto' | 'both'

interface Hospital {
  name: string; address: string; phone: string; mapsUrl: string
  category: 'ae' | 'urgent' | 'pharmacy'
}
const HOSPITALS: Hospital[] = [
  { name: "St James's Hospital", address: "James's St, Dublin 8", phone: '+353 1 410 3000', mapsUrl: 'https://maps.google.com/?q=St+James+Hospital+Dublin', category: 'ae' },
  { name: 'Beaumont Hospital', address: 'Beaumont Rd, Dublin 9', phone: '+353 1 809 3000', mapsUrl: 'https://maps.google.com/?q=Beaumont+Hospital+Dublin', category: 'ae' },
  { name: 'Mater University Hospital', address: 'Eccles St, Dublin 7', phone: '+353 1 803 2000', mapsUrl: 'https://maps.google.com/?q=Mater+Hospital+Dublin', category: 'ae' },
  { name: 'Tallaght University Hospital', address: 'Tallaght, Dublin 24', phone: '+353 1 414 2000', mapsUrl: 'https://maps.google.com/?q=Tallaght+University+Hospital', category: 'ae' },
  { name: "St Vincent's University Hospital", address: 'Elm Park, Dublin 4', phone: '+353 1 221 4000', mapsUrl: 'https://maps.google.com/?q=St+Vincents+University+Hospital+Dublin', category: 'ae' },
  { name: 'Connolly Hospital Blanchardstown', address: 'Mill Rd, Blanchardstown, Dublin 15', phone: '+353 1 646 5000', mapsUrl: 'https://maps.google.com/?q=Connolly+Hospital+Blanchardstown', category: 'ae' },
  { name: 'Centric Health Urgent Care — Smithfield', address: 'Smithfield, Dublin 7', phone: '+353 1 485 3500', mapsUrl: 'https://maps.google.com/?q=Centric+Health+Smithfield+Dublin', category: 'urgent' },
  { name: 'Nexus Health — City Centre', address: '14 Merrion Sq N, Dublin 2', phone: '+353 1 661 0515', mapsUrl: 'https://maps.google.com/?q=Nexus+Health+Dublin', category: 'urgent' },
  { name: 'Dublin Doc (out of hours GP)', address: 'Various locations', phone: '1800 228 333', mapsUrl: 'https://maps.google.com/?q=DublinDoc', category: 'urgent' },
  { name: 'Boots Pharmacy — Jervis Centre', address: 'Jervis St, Dublin 1', phone: '+353 1 878 5425', mapsUrl: 'https://maps.google.com/?q=Boots+Pharmacy+Jervis+Dublin', category: 'pharmacy' },
  { name: "O'Brien's Pharmacy — Baggot St", address: '55 Baggot St Lower, Dublin 2', phone: '+353 1 676 0567', mapsUrl: "https://maps.google.com/?q=OBriens+Pharmacy+Baggot+Street", category: 'pharmacy' },
  { name: "Hickey's Pharmacy — O'Connell St", address: "55 O'Connell St, Dublin 1", phone: '+353 1 873 0427', mapsUrl: 'https://maps.google.com/?q=Hickeys+Pharmacy+OConnell+Street', category: 'pharmacy' },
]
const HOSP_CATEGORY = {
  ae:       { label: '🔴 A&E 24h',       color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
  urgent:   { label: '🟡 Urgent Care',   color: '#f59e0b', bg: 'rgba(245,158,11,0.12)' },
  pharmacy: { label: '🟢 Farmácia 24h',  color: '#22c55e', bg: 'rgba(34,197,94,0.12)' },
}

interface Service {
  id: string; name: string; type: 'mechanic' | 'rescue'; vehicle: VehicleType
  phone: string; area: string; description: string; available: boolean; availableSince?: number | null
  rating: number; ratingCount?: number; responseTime: string; ownerId?: string; supportsWorkshop?: boolean
}

type ServiceRequestType = 'mechanic_local' | 'mechanic_workshop' | 'rescue' | 'accident'
const REQUEST_TYPES: Record<ServiceRequestType, { icon: string; label: string; sublabel: string; color: string; bg: string }> = {
  mechanic_local:    { icon: '🔧', label: 'Avaria / Manutenção',  sublabel: 'Mecânico local',       color: '#f59e0b', bg: 'rgba(79,142,247,0.12)'  },
  mechanic_workshop: { icon: '🏭', label: 'Preciso de oficina',   sublabel: 'Mecânico com oficina',  color: '#f59e0b', bg: 'rgba(245,158,11,0.12)'  },
  rescue:            { icon: '🚐', label: 'Resgate com van',       sublabel: 'Transportar bicicleta', color: '#22c55e', bg: 'rgba(34,197,94,0.12)'   },
  accident:          { icon: '🚨', label: 'Tive um acidente',      sublabel: 'Emergência — 112',      color: '#ef4444', bg: 'rgba(239,68,68,0.12)'   },
}

const ADMIN_WA = '353830923481'

function FullModal({ onClose, title, children }: { onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[500]" style={{ background: 'var(--surface)' }}>
      <div className="flex items-center justify-between px-5 pt-14 pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
        <h2 className="text-xl font-bold" style={{ color: 'var(--text)' }}>{title}</h2>
        <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-lg" style={{ background: 'var(--card)', color: 'var(--muted)' }}>✕</button>
      </div>
      <div className="overflow-y-auto px-5 py-4" style={{ height: 'calc(100vh - 120px)' }}>
        {children}
        <div style={{ height: '100px' }} />
      </div>
    </div>
  )
}

export default function ServicesScreen({ onMeusServicos }: { onMeusServicos?: () => void } = {}) {
  const user = useStore((s) => s.user)
  const currentLocation = useStore((s) => s.currentLocation)
  const emergencyContacts = useStore((s) => s.emergencyContacts)

  const [filter, setFilter] = useState<ServiceFilter>('all')
  const [showHelp, setShowHelp] = useState(false)
  const [showRegister, setShowRegister] = useState(false)
  const [selectedService, setSelectedService] = useState<Service | null>(null)
  // 08/12: pedido para um mecânico específico (botão do cartão) — null = todos os online
  const [alvo, setAlvo] = useState<Service | null>(null)
  const [pedidoAtivo, setPedidoAtivo] = useState<{ id: string; status: string; quem?: string; tel?: string; local?: { lat: number; lng: number } | null } | null>(null)
  // 08/12: pedido já concluído que o rider ainda não avaliou (bloqueia novo pedido)
  const [paraAvaliar, setParaAvaliar] = useState<{ id: string; respondedBy: string; quem: string } | null>(null)
  const [verMapa, setVerMapa] = useState(false)
  const [estrelas, setEstrelas] = useState(0)
  const [comentario, setComentario] = useState('')
  const [aAvaliar, setAAvaliar] = useState(false)
  const [selectedRequestType, setSelectedRequestType] = useState<ServiceRequestType | null>(null)
  const [helpDescription, setHelpDescription] = useState('')
  const [helpGps, setHelpGps] = useState<{ lat: number; lng: number } | null>(null)
  const [helpGpsLoading, setHelpGpsLoading] = useState(false)
  const [services, setServices] = useState<Service[]>([])
  const [servicePresenceMap, setServicePresenceMap] = useState<Record<string, boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState({
    type: 'mechanic' as ServiceType, vehicle: 'bike' as VehicleType,
    phone: '', area: '', description: '',
  })
  const { t } = useLang()

  // Load approved services from Firestore (includes ownerId for owner detection)
  useEffect(() => {
    const q = query(collection(db, 'services'), where('status', '==', 'approved'))
    const unsub = onSnapshot(q, (snap) => {
      setServices(
        snap.docs.map((d) => {
          const data = d.data()
          return {
            id: d.id,
            name: data.name ?? '',
            type: data.type ?? 'mechanic',
            vehicle: data.vehicle ?? 'bike',
            phone: data.phone ?? '',
            area: data.area ?? '',
            description: data.description ?? '',
            available: data.available === true,
            availableSince: data.availableSince?.toMillis?.() ?? null,
            rating: data.rating ?? 0,
            ratingCount: data.ratingCount ?? 0,
            responseTime: data.responseTime ?? 'N/A',
            ownerId: data.ownerId ?? undefined,
            supportsWorkshop: data.supportsWorkshop ?? false,
          }
        })
      )
    }, () => {})
    return () => unsub()
  }, [])

  // Subscribe to service presence for all service cards
  useEffect(() => {
    const presRef = ref(rtdb, 'servicePresence')
    const unsub = onValue(presRef, (snap) => {
      const data = snap.val() ?? {}
      const map: Record<string, boolean> = {}
      Object.entries(data).forEach(([id, val]: [string, any]) => {
        map[id] = val?.online === true
      })
      setServicePresenceMap(map)
    })
    return () => unsub()
  }, [])

  // Get GPS when help modal opens
  useEffect(() => {
    if (!showHelp) { setHelpGps(null); setHelpGpsLoading(false); return }
    setHelpGpsLoading(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHelpGps({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setHelpGpsLoading(false)
      },
      () => {
        if (currentLocation) setHelpGps(currentLocation)
        setHelpGpsLoading(false)
      },
      { timeout: 8000, maximumAge: 30000 }
    )
  }, [showHelp])

  const filtered = services.filter((s) => filter === 'all' || filter === 'hospitals' || s.type === filter)

  // 08/12 (Maurício): online = o mecânico ligou o botão no app dele (vale 12 h). Antes um serviço
  // sem o campo aparecia online e a presença do app sobrepunha-se ao botão.
  function getServiceOnline(service: Service): boolean {
    return servicoOnline(service)
  }
  const [verOffline, setVerOffline] = useState(false)
  // 08/12: o próprio mecânico liga/desliga o "online" aqui mesmo (antes só dava para chegar
  // a "Os Meus Serviços" depois de aceitar um chamado)
  const meus = services.filter(s => s.ownerId && s.ownerId === user?.id)
  const [mudando, setMudando] = useState<string | null>(null)
  async function alternarOnline(s: Service) {
    setMudando(s.id)
    try {
      const ligar = !servicoOnline(s)
      await updateDoc(doc(db, 'services', s.id), ligar ? { available: true, availableSince: serverTimestamp() } : { available: false, availableSince: null })
      if (ligar) {
        toast.success('🟢 Online: os riders já te veem. Desliga sozinho em 12 h.')
        if (user?.id && !pushAtivo()) ativarPush(user.id).then(r => r.ok && toast.success(r.msg)).catch(() => {})
      } else toast('⚪ Offline: você está invisível para os riders')
    } catch { toast.error('Não deu para mudar. Verifique a internet.') }
    setMudando(null)
  }

  // acompanha os pedidos do rider (fica mesmo saindo da tela): ativo (à espera / a caminho) e por avaliar
  const ultimoStatus = useRef<string>('')
  const [tique, setTique] = useState(0)
  useEffect(() => { const t = setInterval(() => setTique(n => n + 1), 60_000); return () => clearInterval(t) }, [])
  useEffect(() => {
    if (!user?.id) return
    const unsub = onSnapshot(query(collection(db, 'helpRequests'), where('riderId', '==', user.id)), snap => {
      const lista = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a, b) => (b.timestamp?.toMillis?.() ?? 0) - (a.timestamp?.toMillis?.() ?? 0))
      const nome = (uid?: string | null) => services.find(s => s.ownerId === uid)?.name ?? 'O mecânico'
      const tel = (uid?: string | null) => services.find(s => s.ownerId === uid)?.phone
      const idade = (x: any) => Date.now() - (x.timestamp?.toMillis?.() ?? Date.now())
      // 08/12: fecha pedidos "à espera" que ficaram para trás (ninguém aceitou em 5 min, ou já houve um
      // atendimento depois deles) — antes ficava "Aguardando…" mesmo com tudo avaliado
      const fechar = pendentesParaFechar(lista.map(x => ({ id: x.id, status: x.status, t: x.timestamp?.toMillis?.() ?? Date.now() })))
      fechar.forEach(id => updateDoc(doc(db, 'helpRequests', id), { status: 'expirado', expiradoEm: serverTimestamp() }).catch(() => {}))
      if (fechar.length && ultimoStatus.current === 'pending' && !lista.some(x => x.status === 'accepted')) toast('Ninguém aceitou a tempo. Pode pedir de novo.')
      // à espera: só os últimos 30 min (pedidos de teste que ninguém aceitou deixavam "Aguardando…" para sempre)
      const ativo = lista.find(x => (x.status === 'pending' && idade(x) < PENDENTE_MAX_MS && !fechar.includes(x.id)) || (x.status === 'accepted' && idade(x) < 3 * 3600_000))
      if (ativo) {
        if (ativo.status === 'accepted' && ultimoStatus.current === 'pending') { try { navigator.vibrate?.([200, 100, 200]) } catch {} }
        ultimoStatus.current = ativo.status
        setPedidoAtivo({ id: ativo.id, status: ativo.status, quem: ativo.status === 'accepted' ? nome(ativo.respondedBy) : (services.find(s => s.id === ativo.alvoServiceId)?.name), tel: tel(ativo.respondedBy), local: ativo.location ?? null })
      } else { setPedidoAtivo(null); setVerMapa(false) }
      const pend = lista.find(x => faltaNotaDoRider(x))
      setParaAvaliar(pend ? { id: pend.id, respondedBy: pend.respondedBy, quem: nome(pend.respondedBy) } : null)
    }, () => {})
    return () => unsub()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, services.length, tique])

  async function enviarAvaliacao() {
    if (!paraAvaliar || !estrelas || aAvaliar) return
    setAAvaliar(true)
    try {
      await updateDoc(doc(db, 'helpRequests', paraAvaliar.id), { notaDoRider: { estrelas, comentario: comentario.trim().slice(0, 300), em: serverTimestamp() } })
      const svc = services.find(s => s.ownerId === paraAvaliar.respondedBy)
      if (svc) {
        const atual = await getDoc(doc(db, 'services', svc.id))
        const m = novaMedia(atual.data()?.ratingSum, atual.data()?.ratingCount, estrelas)
        await updateDoc(doc(db, 'services', svc.id), { ratingSum: m.soma, ratingCount: m.n, rating: m.media })
      }
      toast.success('Obrigado! A sua nota ajuda os outros riders ⭐')
      setEstrelas(0); setComentario('')
    } catch { toast.error('Não deu para enviar a nota. Tente de novo.') }
    setAAvaliar(false)
  }
  function exigeAvaliacao(): boolean {
    if (!paraAvaliar) return false
    toast.error(`Avalie ${paraAvaliar.quem} antes de pedir ajuda de novo`)
    return true
  }

  function pedirAjudaA(s: Service) {
    if (exigeAvaliacao()) return
    setAlvo(s)
    setSelectedService(null)
    setSelectedRequestType(s.type === 'rescue' ? 'rescue' : 'mechanic_local')
    setShowHelp(true)
  }



  async function handleRegister() {
    if (!form.phone || !form.area) return toast.error('Preenche todos os campos obrigatórios')
    if (!user?.id) return toast.error('Não autenticado')
    const serviceName = `${form.type === 'rescue' ? 'Rescue' : 'Mecânico'} - ${user.name || user.email}`
    setSubmitting(true)
    try {
      await addDoc(collection(db, 'services'), {
        name: serviceName, type: form.type, vehicle: form.vehicle,
        phone: form.phone, area: form.area, description: form.description ?? '',
        status: 'pending', available: false, rating: 0, responseTime: 'N/A',
        submittedAt: serverTimestamp(), submittedBy: user.id, ownerId: user.id,
        approvedAt: null, approvedBy: null,
      })
      const timeStr = new Date().toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' })
      const vehicleLabel = form.vehicle === 'bike' ? 'Bike' : form.vehicle === 'moto' ? 'Moto' : 'Bike + Moto'
      const msg = [
        '📋 *Nova Solicitação de Serviço — ZIVO*', '',
        `🔧 Nome: ${serviceName}`, `🏷️ Tipo: ${form.type}`, `🚲 Veículo: ${vehicleLabel}`,
        `📍 Área: ${form.area}`, `📞 Telefone: ${form.phone}`,
        `📝 Descrição: ${form.description || 'N/A'}`, `⏰ Submetido: ${timeStr}`, '',
        '_Acede ao app para aprovar ou rejeitar_',
      ].join('\n')
      window.open(`https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(msg)}`, '_blank')
      setForm({ type: 'mechanic', vehicle: 'bike', phone: '', area: '', description: '' })
      toast.success('✅ Solicitação enviada! Aguarda aprovação.')
      setShowRegister(false)
    } catch (e) {
      console.error('[handleRegister] Error completo:', JSON.stringify(e))
      toast.error('Erro ao enviar solicitação')
    } finally {
      setSubmitting(false)
    }
  }

  function handleAccidentAlert() {
    const loc = helpGps || currentLocation
    const locationStr = loc ? `https://maps.google.com/?q=${loc.lat},${loc.lng}` : 'Localização não disponível'
    const timeStr = new Date().toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' })
    const msg = [
      '🚨 *ACIDENTE — ZIVO*', '',
      `🏍️ Rider: ${user?.name ?? 'Rider'}`,
      `📍 Localização: ${locationStr}`,
      `⏰ Hora: ${timeStr}`,
      '_Rider teve um acidente. Contactar imediatamente._',
    ].join('\n')
    window.open(`https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(msg)}`, '_blank')
  }

  async function handleSubmitHelp() {
    if (!selectedRequestType || selectedRequestType === 'accident') return
    const loc = helpGps || currentLocation
    const timeStr = new Date().toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' })
    const locationStr = loc ? `https://maps.google.com/?q=${loc.lat},${loc.lng}` : 'Localização não disponível'
    const rtCfg = REQUEST_TYPES[selectedRequestType]

    // Filter matching services by request type
    let matchingServices = services.filter((s) => servicoOnline(s) && s.ownerId !== user?.id)
    if (alvo) matchingServices = matchingServices.filter(s => s.id === alvo.id)
    if (selectedRequestType === 'mechanic_local') {
      matchingServices = matchingServices.filter((s) => s.type === 'mechanic')
    } else if (selectedRequestType === 'mechanic_workshop') {
      const workshop = matchingServices.filter((s) => s.type === 'mechanic' && s.supportsWorkshop === true)
      matchingServices = workshop.length > 0 ? workshop : matchingServices.filter((s) => s.type === 'mechanic')
    } else if (selectedRequestType === 'rescue' && !alvo) {
      matchingServices = matchingServices.filter((s) => s.type === 'rescue')
    }
    if (!matchingServices.length) { toast.error(alvo ? `${alvo.name} ficou offline. Tente outro mecânico.` : 'Nenhum mecânico online agora.'); return }

    try {
      // um pedido de cada vez: o anterior que ainda estava à espera é fechado
      if (pedidoAtivo?.status === 'pending') updateDoc(doc(db, 'helpRequests', pedidoAtivo.id), { status: 'expirado', expiradoEm: serverTimestamp() }).catch(() => {})
      const docRef = await addDoc(collection(db, 'helpRequests'), {
        riderId: user?.id ?? null,
        riderName: user?.name ?? 'Rider',
        requestType: selectedRequestType,
        description: helpDescription,
        location: loc ? { lat: loc.lat, lng: loc.lng } : null,
        status: 'pending',
        timestamp: serverTimestamp(),
        respondedBy: null,
        alvoServiceId: alvo?.id ?? null,
      })
      // Write to each matching service's dedicated RTDB node
      await Promise.all(
        matchingServices.map((service) =>
          set(ref(rtdb, `serviceAlerts/${service.id}/request`), {
            active: true,
            requestId: docRef.id,
            riderId: user?.id ?? null,
            // 09/12 (fase 2): quem pode encerrar o alerta (o dono do serviço) — usado nas regras
            donoServico: service.ownerId ?? null,
            riderName: user?.name ?? 'Rider',
            requestType: selectedRequestType,
            description: helpDescription,
            lat: loc?.lat ?? null,
            lng: loc?.lng ?? null,
            timestamp: Date.now(),
          })
        )
      )
      // push no celular dos mecânicos (mesmo com o ZIVO fechado) — não bloqueia o pedido
      auth.currentUser?.getIdToken().then(t => fetch('/api/socorro', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ requestId: docRef.id, serviceId: alvo?.id }),
      })).catch(() => {})
      // 08/12: o alerta vai só pelo ZIVO (antes abria o WhatsApp do admin)
      toast.success(alvo ? `✅ Alerta enviado para ${alvo.name}` : `✅ Pedido enviado! ${matchingServices.length} mecânico(s) alertado(s).`)
      setPedidoAtivo({ id: docRef.id, status: 'pending', quem: alvo?.name, local: loc ? { lat: loc.lat, lng: loc.lng } : null })
      ultimoStatus.current = 'pending'
      setAlvo(null)
      setShowHelp(false)
      setSelectedRequestType(null)
      setHelpDescription('')
    } catch (e) {
      console.error('[handleSubmitHelp] Error:', e)
      toast.error('Erro ao enviar pedido')
    }
  }

  return (
    <div className="flex flex-col h-full pb-20" style={{ background: 'var(--bg)' }}>
      <div className="px-5 pt-14 pb-4 border-b" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
        <div className="flex items-center justify-between mb-1">
          <h1 className="text-2xl font-bold" style={{ color: 'var(--text)' }}>{t('services_title')}</h1>
          <button onClick={() => setShowRegister(true)} className="text-xs font-semibold px-3 py-1.5 rounded-lg"
            style={{ color: '#f59e0b', border: '1px solid rgba(245,158,11,0.3)' }}>+ {t('register_service')}</button>
        </div>
        <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>{t('services_desc')}</p>
        <button onClick={() => { if (!exigeAvaliacao()) setShowHelp(true) }} className="w-full font-bold py-3 rounded-xl flex items-center justify-center gap-2"
          style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171' }}>
          <span className="text-lg">🆘</span> {t('i_need_help_now')}
        </button>
        {pedidoAtivo && (
          <div className="mt-3 rounded-2xl p-3" style={{ background: pedidoAtivo.status === 'accepted' ? 'rgba(34,197,94,0.12)' : 'rgba(245,158,11,0.12)', border: `1px solid ${pedidoAtivo.status === 'accepted' ? 'rgba(34,197,94,0.45)' : 'rgba(245,158,11,0.45)'}` }}>
            <div className="flex items-center gap-2">
              <span style={{ fontSize: 20 }}>{pedidoAtivo.status === 'accepted' ? '✅' : '⏳'}</span>
              <p className="flex-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                {pedidoAtivo.status === 'accepted' ? `${pedidoAtivo.quem} aceitou e está a caminho` : pedidoAtivo.status === 'completed' ? 'Atendimento concluído' : `Aguardando ${pedidoAtivo.quem ?? 'um mecânico'} aceitar…`}
              </p>
            </div>
            {pedidoAtivo.status === 'pending' && (
              <button onClick={() => updateDoc(doc(db, 'helpRequests', pedidoAtivo.id), { status: 'cancelled', canceladoEm: serverTimestamp() }).then(() => toast('Pedido cancelado')).catch(() => toast.error('Não deu para cancelar'))}
                className="mt-2 w-full py-2 rounded-xl text-xs font-bold" style={{ background: 'rgba(255,255,255,0.06)', color: 'var(--muted)' }}>Cancelar pedido</button>
            )}
            {pedidoAtivo.status === 'accepted' && (
              <div className="mt-2 flex gap-2">
                <button onClick={() => setVerMapa(true)} className="flex-1 py-2 rounded-xl text-sm font-bold" style={{ background: '#1a73e8', color: '#fff' }}>🗺️ Ver no mapa</button>
                {pedidoAtivo.tel && <a href={`tel:${pedidoAtivo.tel.replace(/[^\d+]/g, '')}`} className="flex-1 text-center py-2 rounded-xl text-sm font-bold" style={{ background: '#22c55e', color: '#fff', textDecoration: 'none' }}>📞 Ligar</a>}
              </div>
            )}
          </div>
        )}
        {verMapa && pedidoAtivo?.status === 'accepted' && (
          <AcompanharMecanico requestId={pedidoAtivo.id} nome={pedidoAtivo.quem ?? 'O mecânico'} tel={pedidoAtivo.tel} local={pedidoAtivo.local} onClose={() => setVerMapa(false)} />
        )}
        {paraAvaliar && (
          <div className="mt-3 rounded-2xl p-4" style={{ background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.45)' }}>
            <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>⭐ Como foi o atendimento de {paraAvaliar.quem}?</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>Avalie para poder pedir ajuda de novo. A nota aparece para os outros riders.</p>
            <div className="flex justify-center gap-2 mt-3">
              {[1, 2, 3, 4, 5].map(n => (
                <button key={n} onClick={() => setEstrelas(n)} aria-label={`${n} estrelas`} style={{ fontSize: 34, lineHeight: 1, filter: n <= estrelas ? 'none' : 'grayscale(1) opacity(0.35)' }}>⭐</button>
              ))}
            </div>
            {estrelas > 0 && (<>
              <input value={comentario} onChange={e => setComentario(e.target.value)} placeholder="Comentário (opcional)"
                className="mt-3 w-full px-3 py-2 rounded-xl text-sm" style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)' }} />
              <button onClick={enviarAvaliacao} disabled={aAvaliar} className="mt-2 w-full py-2.5 rounded-xl text-sm font-bold" style={{ background: '#f59e0b', color: '#0a0e1a' }}>{aAvaliar ? 'Enviando…' : 'Enviar nota'}</button>
            </>)}
          </div>
        )}
        {meus.map(s => {
          const on = servicoOnline(s)
          return (
            <div key={s.id} className="mt-3 rounded-2xl p-3 flex items-center gap-3"
              style={{ background: on ? 'rgba(34,197,94,0.12)' : 'var(--card)', border: `1px solid ${on ? 'rgba(34,197,94,0.45)' : 'var(--border)'}` }}>
              <span style={{ fontSize: 22 }}>{s.type === 'mechanic' ? '🔧' : '🚑'}</span>
              <div className="flex-1 min-w-0" onClick={onMeusServicos}>
                <p className="text-sm font-bold truncate" style={{ color: 'var(--text)' }}>Seu serviço: {s.name}</p>
                <p className="text-xs" style={{ color: on ? '#22c55e' : 'var(--muted)' }}>
                  {on ? `● Online ${onlineHa(s.availableSince)} — os riders te veem` : '○ Offline — invisível para os riders'}
                </p>
              </div>
              <button onClick={() => alternarOnline(s)} disabled={mudando === s.id} aria-label={on ? 'Ficar offline' : 'Ficar online'}
                className="w-14 h-8 rounded-full relative transition-colors disabled:opacity-50 flex-shrink-0"
                style={{ background: on ? '#22c55e' : '#6b7280' }}>
                <div className="w-6 h-6 bg-white rounded-full absolute top-1 transition-all shadow" style={{ left: on ? '28px' : '4px' }} />
              </button>
            </div>
          )
        })}
      </div>

      <div className="flex gap-2 px-5 py-3 border-b overflow-x-auto" style={{ borderColor: 'var(--border)' }}>
        {([
          { id: 'all', label: `🔧 ${t('all')}` },
          { id: 'mechanic', label: `🔩 ${t('mechanic')}` },
          { id: 'rescue', label: `🚑 ${t('rescue')}` },
          { id: 'hospitals', label: '🏥 Hospitais' },
        ] as { id: ServiceFilter; label: string }[]).map((f) => (
          <button key={f.id} onClick={() => setFilter(f.id)}
            className="px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors"
            style={{ background: filter === f.id ? '#d97706' : 'var(--card)', color: filter === f.id ? 'white' : 'var(--muted)', border: `1px solid ${filter === f.id ? '#d97706' : 'var(--border)'}` }}>
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">

        {/* Hospitals */}
        {filter === 'hospitals' && (
          <>
            {(['ae', 'urgent', 'pharmacy'] as const).map(cat => (
              <div key={cat}>
                <div className="flex items-center gap-2 mb-2 mt-2">
                  <span className="text-xs font-bold px-3 py-1 rounded-full"
                    style={{ background: HOSP_CATEGORY[cat].bg, color: HOSP_CATEGORY[cat].color }}>
                    {HOSP_CATEGORY[cat].label}
                  </span>
                </div>
                <div className="space-y-2">
                  {HOSPITALS.filter(h => h.category === cat).map(h => (
                    <div key={h.name} className="rounded-2xl p-4"
                      style={{ background: 'var(--card)', border: `1px solid ${HOSP_CATEGORY[cat].color}30` }}>
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <h3 className="font-bold text-sm leading-snug" style={{ color: 'var(--text)' }}>{h.name}</h3>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0"
                          style={{ background: HOSP_CATEGORY[cat].bg, color: HOSP_CATEGORY[cat].color }}>
                          {cat === 'ae' ? '🔴 A&E' : cat === 'urgent' ? '🟡 Urgent' : '🟢'}
                        </span>
                      </div>
                      <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>📍 {h.address}</p>
                      <div className="flex gap-2">
                        <a href={`tel:${h.phone}`}
                          className="flex-1 py-2.5 rounded-xl text-xs font-bold text-center"
                          style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.25)', textDecoration: 'none' }}>
                          📞 Ligar
                        </a>
                        <button onClick={() => window.open(h.mapsUrl, '_blank')}
                          className="flex-1 py-2.5 rounded-xl text-xs font-bold"
                          style={{ background: 'rgba(34,197,94,0.1)', color: '#22c55e', border: '1px solid rgba(34,197,94,0.25)' }}>
                          🗺️ Como chegar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div style={{ height: 24 }} />
          </>
        )}

        {/* Services list with dynamic online status (FEATURE 5) */}
        {filter !== 'hospitals' && (<>
          {(() => {
            const n = filtered.filter(getServiceOnline).length
            return (
              <div className="rounded-2xl px-4 py-3 flex items-center gap-2" style={{ background: n ? 'rgba(34,197,94,0.1)' : 'var(--surface)', border: `1px solid ${n ? 'rgba(34,197,94,0.35)' : 'var(--border)'}` }}>
                <span style={{ fontSize: 18 }}>{n ? '🟢' : '⚪'}</span>
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  {n ? `${n} online agora` : 'Ninguém online agora'}
                  <span className="block text-xs font-normal" style={{ color: 'var(--muted)' }}>
                    {n ? 'Só aparecem os que ligaram o botão no app deles.' : 'Tente daqui a pouco ou veja os hospitais em caso de acidente.'}
                  </span>
                </p>
              </div>
            )
          })()}
          {[...filtered].sort((a, b) => Number(getServiceOnline(b)) - Number(getServiceOnline(a)))
            .filter(s => verOffline || getServiceOnline(s))
            .map((service) => {
            const isOnline = getServiceOnline(service)
            return (
              <div key={service.id} className="rounded-2xl p-4" style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
                <div className="flex items-start gap-2 mb-2">
                  <span className="text-base">{service.type === 'mechanic' ? '🔧' : '🚑'}</span>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-sm" style={{ color: 'var(--text)' }}>{service.name}</h3>
                      <span className="text-xs px-2 py-0.5 rounded-full font-semibold"
                        style={{ background: isOnline ? 'rgba(34,197,94,0.15)' : 'var(--surface)', color: isOnline ? '#22c55e' : '#6b7280' }}>
                        {isOnline ? `● Online${service.availableSince ? ' ' + onlineHa(service.availableSince) : ''}` : '○ Offline'}
                      </span>
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>📍 {service.area}</p>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-dim)' }}>{service.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-xs text-yellow-400">★ {service.ratingCount ? `${service.rating.toFixed(1)} (${service.ratingCount})` : 'Novo'}</span>
                  <span className="text-xs" style={{ color: 'var(--text-dim)' }}>⏱ {service.responseTime}</span>
                  <span className="text-xs" style={{ color: 'var(--text-dim)' }}>{service.vehicle === 'bike' ? '🚲' : service.vehicle === 'moto' ? '🏍️' : '🚲🏍️'} {service.vehicle}</span>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => pedirAjudaA(service)} disabled={!isOnline || service.ownerId === user?.id}
                    className="flex-1 text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50"
                    style={{ background: isOnline ? 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)' : 'var(--surface)', border: isOnline ? 'none' : '1px solid var(--border)', color: isOnline ? 'white' : 'var(--muted)' }}>
                    🆘 Pedir ajuda
                  </button>
                  {isOnline && service.phone && (
                    <a href={`tel:${service.phone.replace(/[^\d+]/g, '')}`} className="px-4 py-2.5 rounded-xl text-sm font-semibold"
                      style={{ border: '1px solid rgba(34,197,94,0.4)', color: '#22c55e', textDecoration: 'none' }}>📞 Ligar</a>
                  )}
                  <button onClick={() => setSelectedService(service)}
                    className="px-4 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border)', color: 'var(--muted)' }}>
                    {t('info')}
                  </button>
                </div>
              </div>
            )
          })}

          {filtered.some(s => !getServiceOnline(s)) && (
            <button onClick={() => setVerOffline(v => !v)} className="w-full py-2 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
              {verOffline ? 'Esconder offline' : `Ver offline (${filtered.filter(s => !getServiceOnline(s)).length})`}
            </button>
          )}

          <div className="rounded-2xl p-4 text-center" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
            <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text)' }}>{t('are_you_mechanic')}</p>
            <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>{t('get_listed')}</p>
            <button onClick={() => setShowRegister(true)} className="font-semibold px-6 py-2 rounded-xl text-sm"
              style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)', color: '#f59e0b' }}>
              {t('register_service')}
            </button>
          </div>
        </>)}
      </div>

      {/* Help Modal */}
      {showHelp && (
        <FullModal onClose={() => { setShowHelp(false); setSelectedRequestType(null); setHelpDescription(''); setAlvo(null) }} title={alvo ? `🆘 Pedir ajuda a ${alvo.name}` : '🆘 Pedir Ajuda'}>
          {alvo && <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>O alerta vai só para {alvo.name}, no ZIVO (toca e vibra no celular dele).</p>}

          <p className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: 'var(--muted)' }}>Tipo de ajuda</p>
          <div className="grid grid-cols-2 gap-3 mb-5">
            {(Object.entries(REQUEST_TYPES) as [ServiceRequestType, typeof REQUEST_TYPES[ServiceRequestType]][]).map(([type, cfg]) => (
              <button key={type}
                onClick={() => setSelectedRequestType(type)}
                className="py-4 px-3 rounded-xl text-left transition-all"
                style={{
                  background: selectedRequestType === type ? cfg.bg : 'var(--card)',
                  border: `2px solid ${selectedRequestType === type ? cfg.color : 'var(--border)'}`,
                  transform: selectedRequestType === type ? 'scale(1.02)' : 'scale(1)',
                }}>
                <p className="text-lg mb-0.5">{cfg.icon}</p>
                <p className="text-xs font-bold leading-snug" style={{ color: selectedRequestType === type ? cfg.color : 'var(--text)' }}>{cfg.label}</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>{cfg.sublabel}</p>
              </button>
            ))}
          </div>

          {/* Accident: emergency panel */}
          {selectedRequestType === 'accident' && (
            <div className="space-y-3">
              <div className="rounded-xl p-4" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
                <p className="text-sm font-bold mb-3" style={{ color: '#f87171' }}>🚨 Liga imediatamente</p>
                <a href={`tel:${emergencyContacts?.guardaNumber ?? '112'}`}
                  className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl text-base font-bold mb-2"
                  style={{ background: '#dc2626', color: 'white', textDecoration: 'none' }}>
                  🚨 Ligar {emergencyContacts?.guardaNumber ?? '112'}
                </a>
                {emergencyContacts?.contact1 && (
                  <a href={`tel:${emergencyContacts.contact1.phone}`}
                    className="flex items-center justify-center gap-2 w-full py-3 rounded-xl text-sm font-semibold mb-2"
                    style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)', textDecoration: 'none' }}>
                    📞 {emergencyContacts.contact1.name} ({emergencyContacts.contact1.phone})
                  </a>
                )}
                {emergencyContacts?.contact2 && (
                  <a href={`tel:${emergencyContacts.contact2.phone}`}
                    className="flex items-center justify-center gap-2 w-full py-3 rounded-xl text-sm font-semibold"
                    style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)', textDecoration: 'none' }}>
                    📞 {emergencyContacts.contact2.name} ({emergencyContacts.contact2.phone})
                  </a>
                )}
              </div>
              <button onClick={handleAccidentAlert}
                className="w-full py-3 rounded-xl text-sm font-semibold"
                style={{ background: 'rgba(251,191,36,0.1)', color: '#fbbf24', border: '1px solid rgba(251,191,36,0.3)' }}>
                📱 Notificar ZIVO via WhatsApp
              </button>
            </div>
          )}

          {/* Normal request: description + GPS + submit */}
          {selectedRequestType && selectedRequestType !== 'accident' && (
            <>
              <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: 'var(--muted)' }}>Descrição (opcional)</p>
              <textarea
                value={helpDescription}
                onChange={(e) => setHelpDescription(e.target.value)}
                placeholder="Descreve o problema..."
                rows={3}
                className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none mb-4 resize-none"
                style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }}
              />
              <div className="rounded-xl p-3 mb-5 flex items-center gap-2"
                style={{ background: helpGps ? 'rgba(34,197,94,0.08)' : 'rgba(107,114,128,0.08)', border: `1px solid ${helpGps ? 'rgba(34,197,94,0.2)' : 'var(--border)'}` }}>
                {helpGpsLoading ? (
                  <>
                    <div className="w-3 h-3 border border-t-transparent rounded-full animate-spin flex-shrink-0" style={{ borderColor: 'var(--muted)' }} />
                    <span className="text-xs" style={{ color: 'var(--muted)' }}>⏳ A obter localização...</span>
                  </>
                ) : helpGps ? (
                  <span className="text-xs font-semibold" style={{ color: '#22c55e' }}>
                    📍 GPS: {helpGps.lat.toFixed(4)}, {helpGps.lng.toFixed(4)}
                  </span>
                ) : (
                  <span className="text-xs" style={{ color: 'var(--muted)' }}>📍 GPS não disponível</span>
                )}
              </div>
              <button onClick={handleSubmitHelp}
                className="w-full text-white font-bold py-4 rounded-xl text-base"
                style={{ background: '#dc2626' }}>
                🆘 Enviar Pedido de Ajuda
              </button>
            </>
          )}
        </FullModal>
      )}

      {/* Register Modal */}
      {showRegister && (
        <FullModal onClose={() => setShowRegister(false)} title={t('register_service')}>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--muted)' }}>{t('type')} *</label>
              <div className="flex gap-2">
                {(['mechanic', 'rescue'] as const).map((svcType) => (
                  <button key={svcType} onClick={() => setForm({ ...form, type: svcType })}
                    className="flex-1 py-3 rounded-xl border text-sm font-semibold capitalize"
                    style={{ background: form.type === svcType ? '#d97706' : 'var(--card)', color: form.type === svcType ? 'white' : 'var(--muted)', borderColor: form.type === svcType ? '#d97706' : 'var(--border)' }}>
                    {svcType === 'mechanic' ? `🔧 ${t('mechanic')}` : `🚑 ${t('rescue')}`}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--muted)' }}>{t('vehicle')} *</label>
              <div className="flex gap-2">
                {(['bike', 'moto', 'both'] as const).map((v) => (
                  <button key={v} onClick={() => setForm({ ...form, vehicle: v })}
                    className="flex-1 py-3 rounded-xl border text-xs font-semibold"
                    style={{ background: form.vehicle === v ? '#d97706' : 'var(--card)', color: form.vehicle === v ? 'white' : 'var(--muted)', borderColor: form.vehicle === v ? '#d97706' : 'var(--border)' }}>
                    {v === 'bike' ? `🚲 ${t('bike')}` : v === 'moto' ? `🏍️ ${t('moto')}` : `🚲🏍️ ${t('both')}`}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--muted)' }}>{t('phone')} *</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+353 8X XXX XXXX" type="tel"
                className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none"
                style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--muted)' }}>{t('area')} *</label>
              <input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} placeholder="e.g. Dublin City Centre"
                className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none"
                style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--muted)' }}>{t('description')}</label>
              <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What services do you offer?"
                className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none"
                style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }} />
            </div>
            <button onClick={handleRegister} disabled={submitting}
              className="w-full text-white font-bold py-4 rounded-xl text-base disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)' }}>
              {submitting ? 'A enviar…' : t('submit_registration')}
            </button>
          </div>
        </FullModal>
      )}

      {/* Service Info Modal */}
      {selectedService && (
        <FullModal onClose={() => setSelectedService(null)} title="Service Info">
          <div className="flex items-center gap-3 mb-4">
            <span className="text-3xl">{selectedService.type === 'mechanic' ? '🔧' : '🚑'}</span>
            <div>
              <h3 className="text-xl font-bold" style={{ color: 'var(--text)' }}>{selectedService.name}</h3>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>{selectedService.area}</p>
            </div>
          </div>
          <p className="text-sm mb-5" style={{ color: 'var(--text-dim)' }}>{selectedService.description}</p>
          <div className="grid grid-cols-3 gap-3 mb-6">
            {[['★ ' + selectedService.rating, 'Rating'], [selectedService.responseTime, 'Response'], [selectedService.vehicle, 'Vehicle']].map(([val, label]) => (
              <div key={label} className="rounded-xl p-3 text-center" style={{ background: 'var(--card)' }}>
                <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>{val}</p>
                <p className="text-xs" style={{ color: 'var(--muted)' }}>{label}</p>
              </div>
            ))}
          </div>
          <button onClick={() => pedirAjudaA(selectedService)} disabled={!getServiceOnline(selectedService)}
            className="w-full text-white font-bold py-4 rounded-xl text-base disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)' }}>
            🆘 Pedir ajuda a {selectedService.name}
          </button>
          {getServiceOnline(selectedService) && selectedService.phone && (
            <a href={`tel:${selectedService.phone.replace(/[^\d+]/g, '')}`} className="mt-3 block w-full text-center font-bold py-3 rounded-xl text-sm"
              style={{ border: '1px solid rgba(34,197,94,0.4)', color: '#22c55e', textDecoration: 'none' }}>📞 Ligar {selectedService.phone}</a>
          )}
        </FullModal>
      )}
    </div>
  )
}
