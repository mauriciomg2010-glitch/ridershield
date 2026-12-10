'use client'
// Parceiros: restaurantes/cafés com desconto para riders, mecânicos, etc.
// Para não poluir o mapa, o rider filtra (tipo, "vale agora"), escolhe os que quer e só esses
// aparecem no mapa. Cada parceiro tem o "Cartão ZIVO" para mostrar no balcão.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/lib/store'
import { useAuth } from '@/contexts/AuthContext'
import { getRiderID } from '@/lib/firestore'
import { carregarParceiros, registarAnuncio } from '@/lib/ads'
import { gerarResgate, confirmarResgate } from '@/lib/resgatesCliente'
import {
  PartnerDoc, PartnerCategory, CATEGORIAS, filtrarParceiros, textoHorario, proximaAbertura,
  textoDistancia, maisProxima, disponivelAgora, moradasDe, textoTipoOferta, diasAtivos, diasCurtos,
} from '@/lib/partners'
import { useLang } from '@/contexts/LangContext'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'

interface Props {
  onBack?: () => void
  /** mostra no mapa só os parceiros escolhidos */
  onShowOnMap?: (ids: string[]) => void
  /** abre a rota até à morada */
  onNavigate?: (lat: number, lng: number) => void
}

export default function PartnersScreen({ onBack, onShowOnMap, onNavigate }: Props) {
  const aqui = useStore(s => s.currentLocation)
  const { t, lang } = useLang()
  const [todos, setTodos] = useState<PartnerDoc[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState(false)
  const [cats, setCats] = useState<PartnerCategory[]>([])
  const [soAgora, setSoAgora] = useState(false)
  const [escolhidos, setEscolhidos] = useState<string[]>([])
  const [aberto, setAberto] = useState<PartnerDoc | null>(null)
  const [cartao, setCartao] = useState<PartnerDoc | null>(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    carregarParceiros(true)
      .then(ps => setTodos(ps.filter(p => p.active !== false)))
      .catch(() => setErro(true))
      .finally(() => setLoading(false))
    // "vale agora" muda com a hora
    const id = setInterval(() => setTick(t => t + 1), 60_000)
    return () => clearInterval(id)
  }, [])

  const lista = useMemo(() => filtrarParceiros(todos, { categorias: cats, soAgora }, aqui), [todos, cats, soAgora, aqui])
  const catsComParceiros = CATEGORIAS.filter(c => todos.some(p => (filtrarParceiros([p], { categorias: [c.key], soAgora: false }).length > 0)))

  const toggle = (id: string) => setEscolhidos(e => e.includes(id) ? e.filter(x => x !== id) : [...e, id])
  const verNoMapa = (ids: string[]) => { if (ids.length) onShowOnMap?.(ids) }

  return (
    <div className="flex flex-col min-h-full" style={{ background: 'var(--bg)', paddingBottom: escolhidos.length ? 150 : 96 }}>
      {/* Cabeçalho */}
      <div className="px-4 pt-6 pb-3" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <div className="flex items-center gap-2">
          {onBack && (
            <button onClick={onBack} className="p-2 -ml-2" style={{ color: 'var(--text)' }} aria-label={t('parceiros.voltar')}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6" /></svg>
            </button>
          )}
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold" style={{ color: 'var(--text)' }}>{t('parceiros.titulo')}</h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>{t('parceiros.subtitulo')}</p>
          </div>
        </div>

        {/* Filtros */}
        <div className="flex gap-2 mt-3 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
          <Chip on={soAgora} onClick={() => setSoAgora(v => !v)}>🟢 {t('parceiros.vale_agora')}</Chip>
          {(catsComParceiros.length ? catsComParceiros : CATEGORIAS).map(c => (
            <Chip key={c.key} on={cats.includes(c.key)} onClick={() => setCats(cs => cs.includes(c.key) ? cs.filter(x => x !== c.key) : [...cs, c.key])}>
              {c.emoji} {t(`parceiros.cat_${c.key}`)}
            </Chip>
          ))}
        </div>
      </div>

      <div className="px-4 py-3 space-y-3">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-2 rounded-full animate-spin" style={{ borderColor: '#d97706', borderTopColor: 'transparent' }} />
          </div>
        ) : erro ? (
          <Vazio titulo={t('parceiros.sem_ligacao')} texto={t('parceiros.erro_carregar')} />
        ) : !todos.length ? (
          <Vazio titulo={t('parceiros.em_breve')} texto={t('parceiros.em_breve_txt')} />
        ) : !lista.length ? (
          <Vazio titulo={t('parceiros.sem_filtro')} texto={soAgora ? t('parceiros.sem_agora') : t('parceiros.mude_filtros')} />
        ) : (
          <>
            {lista.length > 1 && (
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: 'var(--muted)' }}>{t('parceiros.n_parceiros', { n: lista.length })}</span>
                <button onClick={() => setEscolhidos(lista.map(x => x.p.id))} className="text-xs font-bold" style={{ color: '#f59e0b' }}>{t('parceiros.escolher_todos')}</button>
              </div>
            )}
            {lista.map(({ p, agora, perto }) => {
              const cor = p.color ?? '#d97706'
              const on = escolhidos.includes(p.id)
              const prox = agora ? null : proximaAbertura(p, new Date(), lang)
              return (
                <div key={p.id} className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: `1px solid ${on ? cor : 'var(--border)'}` }}>
                  <div className="flex items-stretch">
                    <button onClick={() => toggle(p.id)} aria-label={on ? t('parceiros.tirar_selecao') : t('parceiros.escolher')}
                      className="flex items-center justify-center" style={{ width: 52, flexShrink: 0, background: on ? `${cor}22` : 'transparent', border: 'none' }}>
                      <span style={{ width: 24, height: 24, borderRadius: 999, border: `2px solid ${on ? cor : 'var(--muted)'}`, background: on ? cor : 'transparent', color: '#fff', fontSize: 14, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{on ? '✓' : ''}</span>
                    </button>
                    <button onClick={() => setAberto(p)} className="flex-1 min-w-0 text-left px-3 py-3" style={{ background: 'none', border: 'none' }}>
                      <div className="flex items-center gap-2">
                        {p.foto ? <img src={p.foto} alt="" className="rounded-lg object-cover flex-shrink-0" style={{ width: 40, height: 40 }} /> : <span className="text-xl">{p.emoji ?? '🍔'}</span>}
                        <span className="font-bold text-sm truncate" style={{ color: 'var(--text)' }}>{p.name}</span>
                        {p.sponsored && <span className="text-[10px] font-bold px-1.5 rounded" style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b' }}>{t('parceiros.destaque')}</span>}
                      </div>
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-extrabold px-2 py-0.5 rounded-full" style={{ background: `${cor}22`, color: cor }}>{p.offer}</span>
                        {textoTipoOferta(p, lang) && <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>{textoTipoOferta(p, lang)}</span>}
                        {p.offerDetail && <span className="text-xs" style={{ color: 'var(--muted)' }}>{p.offerDetail}</span>}
                      </div>
                      <div className="mt-1 text-xs flex gap-2 flex-wrap" style={{ color: 'var(--muted)' }}>
                        <span style={{ color: agora ? '#10b981' : '#f87171', fontWeight: 700 }}>● {agora ? t('parceiros.vale_agora') : (prox ?? t('parceiros.fora_horario'))}</span>
                        {(p.windows?.length ?? 0) > 0 && <span>{textoHorario(p, lang)}</span>}
                        {perto?.dist != null && <span>· {textoDistancia(perto.dist)}</span>}
                        {moradasDe(p).length > 1 && <span>· {t('parceiros.n_lojas', { n: moradasDe(p).length })}</span>}
                      </div>
                    </button>
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>

      {/* Barra de ação: ver os escolhidos no mapa */}
      {escolhidos.length > 0 && (
        <div className="fixed left-0 right-0 z-[650] px-4" style={{ bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}>
          <div className="flex gap-2">
            <button onClick={() => setEscolhidos([])} className="px-4 rounded-xl text-sm font-semibold" style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }}>{t('parceiros.limpar')}</button>
            <button onClick={() => verNoMapa(escolhidos)} className="flex-1 py-3.5 rounded-xl text-sm font-extrabold" style={{ background: '#f59e0b', color: '#0a0e1a', border: 'none', boxShadow: '0 4px 16px rgba(0,0,0,0.35)' }}>
              {t('parceiros.ver_n_mapa', { n: escolhidos.length })}
            </button>
          </div>
        </div>
      )}

      {/* Detalhe do parceiro */}
      {/* 08/12: no <body> (portal). Dentro da aba (contentor que rola, z-10) a janela ficava por baixo
          da barra de baixo e, no iPhone, o dedo rolava a aba em vez da janela. */}
      {aberto && typeof document !== 'undefined' && createPortal(
        <Detalhe p={aberto} aqui={aqui}
          onClose={() => setAberto(null)}
          onCartao={() => { registarAnuncio(aberto.id, 'clique'); setCartao(aberto) }}
          onMapa={() => { const id = aberto.id; setAberto(null); verNoMapa([id]) }}
          onIr={(lat, lng) => { setAberto(null); onNavigate?.(lat, lng) }} />,
        document.body)}

      {cartao && typeof document !== 'undefined' && createPortal(<CartaoZivo p={cartao} onClose={() => setCartao(null)} />, document.body)}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap"
      style={{ background: on ? '#f59e0b' : 'var(--card)', color: on ? '#0a0e1a' : 'var(--text)', border: `1px solid ${on ? '#f59e0b' : 'var(--border)'}` }}>
      {children}
    </button>
  )
}

function Vazio({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-2xl p-8 text-center" style={{ background: 'var(--surface)', border: '1px dashed var(--border)' }}>
      <p className="text-2xl mb-2">🍔</p>
      <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{titulo}</p>
      <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{texto}</p>
    </div>
  )
}

export function Detalhe({ p, aqui, onClose, onCartao, onMapa, onIr }: {
  p: PartnerDoc; aqui: { lat: number; lng: number } | null
  onClose: () => void; onCartao: () => void; onMapa: () => void; onIr: (lat: number, lng: number) => void
}) {
  const { t, lang } = useLang()
  const cor = p.color ?? '#d97706'
  const agora = disponivelAgora(p)
  const perto = maisProxima(p, aqui)
  const temMapa = moradasDe(p).length > 0 || !!p.mapboxQuery
  const [fotos, setFotos] = useState<{ img: string; legenda?: string }[]>([])
  useEffect(() => {
    if (!p.nFotos) return
    getDoc(doc(db, 'parceiroFotos', p.id)).then(d => setFotos((d.data()?.fotos as any[]) ?? [])).catch(() => {})
  }, [p.id, p.nFotos])
  const dias = diasAtivos(p)
  const hoje = new Date().getDay()
  return (
    // 08/12: a camada inteira rola (mais firme no celular do que rolar só dentro da janela)
    <div className="fixed inset-0 z-[1050] overflow-y-auto" style={{ background: 'rgba(0,0,0,0.55)', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }} onClick={onClose}>
     <div className="min-h-full flex flex-col justify-end" style={{ paddingTop: '12dvh' }}>
      <div className="w-full rounded-t-3xl px-5 pt-4" onClick={e => e.stopPropagation()}
        style={{ background: 'var(--surface)', paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }}>
        <div style={{ width: 40, height: 4, borderRadius: 2, background: 'var(--border)', margin: '0 auto 14px' }} />
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-3xl" style={{ background: `${cor}22` }}>{p.emoji ?? '🍔'}</div>
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-bold" style={{ color: 'var(--text)' }}>{p.name}</h2>
            <span className="text-xs font-bold" style={{ color: agora ? '#10b981' : '#f87171' }}>● {agora ? t('parceiros.valido_agora') : (proximaAbertura(p, new Date(), lang) ?? t('parceiros.fora_horario'))}</span>
          </div>
        </div>
        {(fotos.length > 0 || p.foto) && (
          <div className="mt-4 -mx-5 px-5 flex gap-2 overflow-x-auto" style={{ scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}>
            {(fotos.length ? fotos : [{ img: p.foto as string, legenda: '' }]).map((f, i) => (
              <div key={i} className="flex-shrink-0 relative" style={{ width: fotos.length > 1 ? '78%' : '100%', scrollSnapAlign: 'start' }}>
                <img src={f.img} alt={f.legenda || p.name} className="w-full rounded-2xl object-cover" style={{ aspectRatio: '4 / 3' }} />
                {f.legenda && <span className="absolute left-2 bottom-2 text-xs font-bold px-2 py-1 rounded-lg" style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}>{f.legenda}</span>}
              </div>
            ))}
          </div>
        )}
        <div className="mt-4 rounded-2xl px-4 py-3 text-center" style={{ background: `${cor}18`, border: `1px solid ${cor}55` }}>
          <div className="text-2xl font-extrabold" style={{ color: cor }}>{p.offer}</div>
          {textoTipoOferta(p, lang) && <div className="text-sm font-bold mt-0.5" style={{ color: 'var(--text)' }}>{textoTipoOferta(p, lang)}</div>}
          {p.offerDetail && <div className="text-sm mt-0.5" style={{ color: 'var(--text)' }}>{p.offerDetail}</div>}
        </div>
        <div className="mt-3">
          <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--muted)' }}>{t('parceiros.dias_codigo')}</div>
          <div className="flex gap-1.5">
            {[1, 2, 3, 4, 5, 6, 0].map(d => (
              <span key={d} className="flex-1 text-center text-xs font-bold py-1.5 rounded-lg"
                style={{ background: dias[d] ? `${cor}26` : 'var(--card)', color: dias[d] ? cor : 'var(--muted)', border: `1px solid ${d === hoje ? (dias[d] ? cor : 'var(--muted)') : 'transparent'}`, opacity: dias[d] ? 1 : 0.55 }}>
                {diasCurtos(lang)[d]}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-3 space-y-1.5 text-sm" style={{ color: 'var(--muted)' }}>
          <div>🕒 {textoHorario(p, lang)}</div>
          {perto?.loc?.address && <div>📍 {perto.loc.address}{perto.dist != null && <> · {textoDistancia(perto.dist)}</>}</div>}
          {p.description && <div style={{ color: 'var(--text)' }}>{p.description}</div>}
          {/* i18n-ok (emoji) */}
          <div>ℹ️ {p.howTo || t('parceiros.como_usar')}</div>
        </div>
        <button onClick={onCartao} disabled={!agora} className="w-full mt-4 py-3.5 rounded-xl text-base font-extrabold"
          style={{ background: agora ? 'linear-gradient(135deg,#f59e0b,#d97706)' : 'var(--card)', color: agora ? '#0a0e1a' : 'var(--muted)', border: 'none' }}>
          {agora ? t('parceiros.mostrar_cartao') : t('parceiros.cartao_horario')}
        </button>
        <div className="flex gap-2 mt-2">
          {temMapa && <button onClick={onMapa} className="flex-1 py-3 rounded-xl text-sm font-bold" style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)' }}>{t('parceiros.ver_mapa')}</button>}
          {perto && <button onClick={() => onIr(perto.loc.lat, perto.loc.lng)} className="flex-1 py-3 rounded-xl text-sm font-bold" style={{ background: '#10b981', color: '#fff', border: 'none' }}>{t('parceiros.ir')}</button>}
        </div>
      </div>
     </div>
    </div>
  )
}

/** Cartão para mostrar no balcão: nome, Rider ID, oferta, código e relógio a mexer (uma captura de ecrã antiga nota-se).
 *  08/12: cada cartão vira um resgate gravado no servidor; o funcionário confirma com o PIN do restaurante. */
function CartaoZivo({ p, onClose }: { p: PartnerDoc; onClose: () => void }) {
  const user = useStore(s => s.user)
  const aqui = useStore(s => s.currentLocation)
  const { firebaseUser } = useAuth()
  const { t, lang } = useLang()
  const [riderId, setRiderId] = useState('')
  const [agora, setAgora] = useState(new Date())
  const [resgate, setResgate] = useState<{ id: string; codigo: string } | null>(null)
  const [confirmado, setConfirmado] = useState(false)
  const [abrirPin, setAbrirPin] = useState(false)
  const [pin, setPin] = useState('')
  const [valor, setValor] = useState('')
  const [msg, setMsg] = useState('')
  const [enviando, setEnviando] = useState(false)
  useEffect(() => {
    if (firebaseUser?.uid) getRiderID(firebaseUser.uid).then(setRiderId).catch(() => {})
    const id = setInterval(() => setAgora(new Date()), 1000)
    return () => clearInterval(id)
  }, [firebaseUser?.uid])
  useEffect(() => {
    gerarResgate(p.id, aqui ? { lat: aqui.lat, lng: aqui.lng } : null).then(r => { if (r) setResgate(r) }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id])
  async function confirmar() {
    if (!resgate || enviando) return
    setEnviando(true); setMsg('')
    const r = await confirmarResgate(resgate.id, pin, valor).catch(() => ({ ok: false as const, msg: t('parceiros.sem_internet') }))
    setEnviando(false)
    if (r.ok) { setConfirmado(true); setAbrirPin(false); try { navigator.vibrate?.(80) } catch {} }
    else { setMsg(r.msg); setPin('') }
  }
  const cor = p.color ?? '#d97706'
  const hora = agora.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const dia = agora.toLocaleDateString(lang, { weekday: 'long', day: '2-digit', month: 'short' })
  return (
    // 08/12: com o PIN aberto o conteúdo passa da altura da tela; centrar com justify-center cortava o topo
    // e não deixava rolar. Agora: camada que rola + bloco interno com altura mínima da tela.
    <div className="fixed inset-0 z-[1100] overflow-y-auto overscroll-contain" style={{ background: '#0a0e1a', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }} onClick={onClose}>
    <div className="min-h-full flex flex-col items-center justify-center px-6 py-8">
      {/* i18n-ok (CSS) */}
      <style>{`@keyframes zivoCard{0%{background-position:0% 50%}100%{background-position:200% 50%}}@keyframes zivoPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}`}</style>
      <div className="w-full max-w-sm rounded-3xl p-6 text-center" onClick={e => e.stopPropagation()}
        style={{ background: confirmado ? 'linear-gradient(135deg,#059669,#10b981)' : `linear-gradient(110deg, ${cor}, #7c3aed, ${cor})`, backgroundSize: '200% 100%', animation: confirmado ? undefined : 'zivoCard 4s linear infinite', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
        <div className="flex items-center justify-center gap-2">
          <img src="/icons/v2/zivo-app.svg" alt="" width={28} height={28} style={{ borderRadius: 8 }} />
          {/* i18n-ok (marca) */}
          <span className="text-white font-black tracking-wide">ZIVO RIDER</span>
        </div>
        <div className="mt-4 text-white/80 text-sm">{p.emoji ?? '🍔'} {p.name}</div>
        <div className="mt-1 text-white text-4xl font-black" style={{ animation: confirmado ? undefined : 'zivoPulse 2s ease-in-out infinite' }}>{confirmado ? t('parceiros.confirmado') : p.offer}</div>
        {!confirmado && p.offerDetail && <div className="mt-1 text-white/90 text-sm">{p.offerDetail}</div>}
        {confirmado && <div className="mt-1 text-white/90 text-sm">{t('parceiros.bom_apetite', { oferta: p.offer })}</div>}
        <div className="mt-5 rounded-2xl py-3" style={{ background: 'rgba(0,0,0,0.25)' }}>
          <div className="text-white text-lg font-bold">{user?.name ?? 'Rider'}</div>
          {riderId && <div className="text-white/90 font-mono font-bold tracking-widest">{riderId}</div>}
          {resgate && <div className="mt-2 text-white/70 text-xs">{t('parceiros.codigo')}</div>}
          {resgate && <div className="text-white font-mono font-black text-3xl tracking-[0.3em]">{resgate.codigo}</div>}
        </div>
        <div className="mt-4 text-white text-3xl font-mono font-black">{hora}</div>
        <div className="text-white/80 text-xs capitalize">{dia} · {t('parceiros.valido_agora_min')}</div>
      </div>
      {!confirmado && resgate && !abrirPin && (
        <button onClick={e => { e.stopPropagation(); setAbrirPin(true) }} className="mt-5 w-full max-w-sm py-3 rounded-xl text-sm font-bold"
          style={{ background: '#fff', color: '#0a0e1a', border: 'none' }}>{t('parceiros.funcionario_pin')}</button>
      )}
      {!confirmado && abrirPin && (
        <div className="mt-5 w-full max-w-sm rounded-2xl p-4" style={{ background: '#111827', border: '1px solid rgba(255,255,255,0.12)' }} onClick={e => e.stopPropagation()}>
          <div className="text-white font-bold text-sm text-center">{t('parceiros.pin_restaurante')}</div>
          <input onFocus={e => setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" type="password" autoFocus placeholder="••••"
            className="mt-2 w-full text-center text-2xl font-mono tracking-[0.5em] rounded-xl py-2" style={{ background: '#0a0e1a', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }} />
          <input value={valor} onChange={e => setValor(e.target.value)} inputMode="decimal" placeholder={t('parceiros.valor_conta')}
            className="mt-2 w-full text-center text-sm rounded-xl py-2" style={{ background: '#0a0e1a', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }} />
          {msg && <div className="mt-2 text-center text-xs" style={{ color: '#f87171' }}>{msg}</div>}
          <button onClick={confirmar} disabled={pin.length !== 4 || enviando} className="mt-3 w-full py-3 rounded-xl text-sm font-bold"
            style={{ background: pin.length === 4 ? '#10b981' : 'rgba(255,255,255,0.1)', color: '#fff', border: 'none' }}>{enviando ? t('parceiros.confirmando') : t('parceiros.confirmar')}</button>
        </div>
      )}
      <p className="mt-4 text-sm text-center" style={{ color: 'rgba(255,255,255,0.6)' }}>{confirmado ? t('parceiros.pedido_confirmado') : t('parceiros.mostre_tela')}</p>
      <button onClick={onClose} className="mt-3 px-8 py-3 rounded-xl text-sm font-bold" style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none' }}>{t('parceiros.fechar')}</button>
    </div>
    </div>
  )
}
