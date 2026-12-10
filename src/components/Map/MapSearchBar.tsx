// src/components/Map/MapSearchBar.tsx
'use client'
import { paisAtual, idiomaPesquisa } from '@/lib/pais'
import { destinoParaPonto, pareceDestinoExterno } from '@/lib/sharedDestination'
import { normalizeEircode, lookupEircode } from '@/lib/eircode'
import { useState, useRef, useCallback, useEffect } from 'react'
import toast from 'react-hot-toast'
import { useLang } from '@/contexts/LangContext'
import { tx } from '@/lib/idioma'
import { lerLugares, definirAtalho, apagarAtalho, alternarFavorito, mesmoLugar, Lugar, Atalho } from '@/lib/lugaresSalvos'

interface HistoryItem {
  id: string
  name: string
  address: string
  lat: number
  lng: number
}

function loadHistory(): HistoryItem[] {
  if (typeof window === 'undefined') return []
  try { return JSON.parse(localStorage.getItem('searchHistory') || '[]') } catch { return [] }
}

function saveToHistory(item: HistoryItem) {
  const hist = loadHistory()
  const filtered = hist.filter(h => h.id !== item.id)
  localStorage.setItem('searchHistory', JSON.stringify([item, ...filtered].slice(0, 8)))
}

function haversineDist(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000
  const dLat = (b.lat - a.lat) * Math.PI / 180
  const dLng = (b.lng - a.lng) * Math.PI / 180
  const aa = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa))
}

function fmtDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`
}

function getSearchIcon(featureType: string): string {
  if (featureType === 'poi') return '🏢'
  if (featureType === 'address') return '📍'
  if (featureType === 'street') return '🛣️'
  if (featureType === 'neighborhood' || featureType === 'place') return '🏙️'
  return '📍'
}

/** 09/12: opção fixa no topo da lista (ex.: "Sua localização", "Escolher no mapa") */
export interface OpcaoExtra { icone: string; texto: string; sub?: string; onClick: () => void }

interface Props {
  onPlaceSelected: (lat: number, lng: number, name?: string) => void
  userLocation?: { lat: number; lng: number }
  /** 09/12: modo controlado (painel de rotas: escolher partida/destino como no Google Maps) — sem a barra "Para onde vai?" */
  controlado?: { aberto: boolean; onFechar: () => void; titulo: string; extras?: OpcaoExtra[] }
}

export default function MapSearchBar({ onPlaceSelected, userLocation, controlado }: Props) {
  const { t } = useLang()
  const [openInterno, setOpenInterno] = useState(false)
  const open = controlado ? controlado.aberto : openInterno
  const onFecharRef = useRef(controlado?.onFechar)
  onFecharRef.current = controlado?.onFechar
  const setOpen = useCallback((v: boolean) => {
    if (onFecharRef.current) { if (!v) onFecharRef.current() } else setOpenInterno(v)
  }, [])
  // modo controlado: ao abrir, nova sessão de pesquisa e caixa limpa
  useEffect(() => {
    if (controlado && controlado.aberto) { try { sessionTokenRef.current = crypto.randomUUID() } catch {} ; setText(''); setSuggestions([]) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlado?.aberto])
  const [text, setText] = useState('')
  const [suggestions, setSuggestions] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const sessionTokenRef = useRef('')
  // 08/12: Casa / Trabalho / Favoritos (como no Google Maps)
  const [lugares, setLugares] = useState(() => ({ favoritos: [] as Lugar[] } as ReturnType<typeof lerLugares>))
  // a definir Casa ou Trabalho: a próxima escolha grava o atalho em vez de navegar
  const [definindo, setDefinindo] = useState<Atalho | null>(null)
  const definindoRef = useRef<Atalho | null>(null)
  definindoRef.current = definindo

  // Load history when overlay opens
  useEffect(() => {
    if (open) { setHistory(loadHistory()); setLugares(lerLugares()) }
    else setDefinindo(null)
  }, [open])

  /** Fim de qualquer escolha (sugestão, Eircode, link, recente, favorito). */
  const concluir = useCallback((l: Lugar, guardarNoHistorico = true) => {
    const qual = definindoRef.current
    if (qual) {
      setLugares(definirAtalho(qual, l))
      setDefinindo(null); setText(''); setSuggestions([])
      toast.success(qual === 'casa' ? tx('mapa.busca_casaSalva') : tx('mapa.busca_trabalhoSalvo'))
      return
    }
    if (guardarNoHistorico) saveToHistory(l)
    setOpen(false); setText(''); setSuggestions([])
    onPlaceSelected(l.lat, l.lng, l.name)
  }, [onPlaceSelected, setOpen])

  const suggestPlaces = useCallback(async (q: string) => {
    if (q.length < 2) { setSuggestions([]); return }
    // Eircode completo → vai direto ao endereço exato
    if (normalizeEircode(q)) {
      try {
        const r = await lookupEircode(q)
        if (r) { setSuggestions([{ __eircode: r, name: r.eircode, full_address: r.label, feature_type: 'address' }]); return }
        setSuggestions([{ __eircodeMissing: true, name: normalizeEircode(q), full_address: tx('mapa.busca_eircodeNaoEncontrado') }])
        return
      } catch {
        // serviço ainda não configurado: segue para a pesquisa normal (encontra a zona do Eircode)
      }
    }
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    const prox = userLocation ? `&proximity=${userLocation.lng},${userLocation.lat}` : ''
    const url = `https://api.mapbox.com/search/searchbox/v1/suggest?q=${encodeURIComponent(q)}&language=${idiomaPesquisa()}&country=${paisAtual()}${prox}&types=poi,address,place,neighborhood,street&limit=6&session_token=${sessionTokenRef.current}&access_token=${token}`
    try {
      const res = await fetch(url)
      const data = await res.json()
      setSuggestions(data.suggestions ?? [])
    } catch { setSuggestions([]) }
  }, [userLocation])

  const retrievePlace = useCallback(async (mapboxId: string) => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    const url = `https://api.mapbox.com/search/searchbox/v1/retrieve/${mapboxId}?session_token=${sessionTokenRef.current}&access_token=${token}`
    const res = await fetch(url)
    const data = await res.json()
    return data.features?.[0] ?? null
  }, [])

  const selectSuggestion = useCallback(async (s: any) => {
    if (s.__eircodeMissing) return
    if (s.__eircode) {
      const r = s.__eircode
      concluir({ id: `eircode-${r.eircode}`, name: r.eircode, address: r.label, lat: r.lat, lng: r.lng })
      return
    }
    setLoading(true)
    setSuggestions([])
    try {
      const feat = await retrievePlace(s.mapbox_id)
      // N3: o retrieve fecha a sessão da Mapbox; uma pesquisa nova sem fechar a caixa abre outra
      // (reutilizar o token gastaria pedidos fora de sessão)
      try { sessionTokenRef.current = crypto.randomUUID() } catch { /* browser antigo */ }
      if (!feat) { setLoading(false); return }
      const [lng, lat] = feat.geometry.coordinates
      const address = feat.properties?.full_address || feat.properties?.place_formatted || s.full_address || ''
      setLoading(false)
      concluir({ id: s.mapbox_id, name: s.name, address, lat, lng })
    } catch {
      setLoading(false)
    }
  }, [retrievePlace, concluir])

  const selectHistory = useCallback((item: HistoryItem) => {
    concluir(item, false)
  }, [concluir])

  // Link do Google Maps / coordenadas (Deliveroo → Google Maps → Partilhar → Copiar) → vai direto ao destino
  const [lendo, setLendo] = useState(false)
  const [erroLink, setErroLink] = useState<string | null>(null)
  const abrirExterno = useCallback(async (txt: string) => {
    setLendo(true); setErroLink(null); setSuggestions([])
    try {
      const p = await destinoParaPonto(txt, userLocation ?? null)
      if (p) concluir({ id: `link-${p.lat.toFixed(5)},${p.lng.toFixed(5)}`, name: p.label?.split(',')[0] || tx('mapa.busca_destinoCopiado'), address: p.label || '', lat: p.lat, lng: p.lng })
      else setErroLink(tx('mapa.busca_erroLink'))
    } catch { setErroLink(tx('mapa.busca_erroLink')) }
    finally { setLendo(false) }
  }, [userLocation, concluir])

  const colar = useCallback(async () => {
    try {
      const txt = await navigator.clipboard.readText()
      if (txt?.trim()) { setText(txt.trim()); return }
      setErroLink(tx('mapa.busca_nadaCopiado'))
    } catch { setErroLink(tx('mapa.busca_semAcessoClipboard')) }
  }, [])

  useEffect(() => {
    if (!open || !text) { if (!text) { setSuggestions([]); setErroLink(null) }; return }
    if (pareceDestinoExterno(text)) {
      const timer = setTimeout(() => abrirExterno(text), 120)
      return () => clearTimeout(timer)
    }
    const timer = setTimeout(() => suggestPlaces(text), 250)
    return () => clearTimeout(timer)
  }, [text, open, suggestPlaces, abrirExterno])

  return (
    <>
      {/* Pill bar */}
      {!controlado && <button
        onClick={() => {
          sessionTokenRef.current = crypto.randomUUID()
          setText('')
          setSuggestions([])
          setOpen(true)
        }}
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          background: 'white', borderRadius: 26, height: 52,
          padding: '0 20px', boxShadow: '0 2px 16px rgba(0,0,0,0.3)',
          border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left',
        }}
      >
        <span style={{ fontSize: 18, flexShrink: 0 }}>🔍</span>
        <span style={{ flex: 1, fontSize: 15, color: '#9ca3af', fontWeight: 500 }}>{t('mapa.busca_paraOnde')}</span>
      </button>}

      {/* Full-screen overlay */}
      {open && (
        <div style={{
          // 09/12: no painel de rotas fica por cima dele (o painel usa 9999)
          position: 'fixed', inset: 0, zIndex: controlado ? 10001 : 2000,
          background: 'var(--surface)', display: 'flex', flexDirection: 'column',
        }}>
          {/* Input row */}
          <div style={{ display: 'flex', gap: 8, padding: '12px 12px 10px', alignItems: 'center', borderBottom: '1px solid var(--border)' }}>
            <span style={{ fontSize: 16, flexShrink: 0, color: 'var(--muted)' }}>🔍</span>
            <input
              autoFocus
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && pareceDestinoExterno(text)) { abrirExterno(text); return }
                if (e.key === 'Enter' && suggestions.length > 0) selectSuggestion(suggestions[0])
                if ((e.metaKey || e.ctrlKey) && e.key === 'z') e.preventDefault()
              }}
              placeholder={controlado?.titulo ?? t('mapa.busca_paraOnde')}
              style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 15, outline: 'none', fontWeight: 500 }}
            />
            {text && (
              <button onClick={() => { setText(''); setSuggestions([]) }}
                style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 8px', color: 'var(--muted)', cursor: 'pointer', fontSize: 12 }}>
                ✕
              </button>
            )}
            <button
              onClick={() => { setOpen(false); setText(''); setSuggestions([]) }}
              style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', color: 'var(--muted)', cursor: 'pointer', fontSize: 13 }}>
              {t('cancel')}
            </button>
          </div>

          {/* Content area */}
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {/* link do Google Maps / coordenadas: a ler, ou erro */}
            {(lendo || erroLink) && (
              <div style={{ padding: '14px 16px', fontSize: 14, fontWeight: 600, color: erroLink ? '#d93025' : 'var(--text)' }}>
                {lendo ? t('mapa.busca_lendoLink') : erroLink}
              </div>
            )}
            {/* 08/12: a definir Casa/Trabalho */}
            {definindo && (
              <div style={{ padding: '12px 16px', background: '#e8f0fe', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 20 }}>{definindo === 'casa' ? '🏠' : '💼'}</span>
                <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: '#1a3d8f' }}>
                  {definindo === 'casa' ? t('mapa.busca_definirCasa') : t('mapa.busca_definirTrabalho')}
                </span>
                {lugares[definindo] && (
                  <button onClick={() => { setLugares(apagarAtalho(definindo)); setDefinindo(null) }}
                    style={{ background: 'none', border: 'none', color: '#d93025', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 6 }}>{t('mapa.remover')}</button>
                )}
                <button onClick={() => setDefinindo(null)}
                  style={{ background: 'none', border: 'none', color: '#1a3d8f', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 6 }}>{t('cancel')}</button>
              </div>
            )}
            {/* 09/12: opções fixas do painel de rotas (Sua localização / Escolher no mapa) */}
            {!text && !definindo && controlado?.extras?.map((o) => (
              <button key={o.texto} onClick={o.onClick}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '13px 16px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ fontSize: 20, width: 24, textAlign: 'center' }}>{o.icone}</span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{o.texto}</span>
                  {o.sub && <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{o.sub}</span>}
                </span>
              </button>
            ))}
            {/* 08/12: atalhos Casa / Trabalho (tocar = ir direto; ✏️ = mudar) */}
            {!text && !definindo && (
              <div style={{ display: 'flex', gap: 8, padding: '12px 12px 10px', borderBottom: '1px solid var(--border)' }}>
                {(['casa', 'trabalho'] as const).map((q) => {
                  const l = lugares[q]
                  return (
                    <div key={q} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 14 }}>
                      <button onClick={() => (l ? concluir(l, false) : setDefinindo(q))}
                        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 4px 10px 10px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                        <span style={{ fontSize: 20, flexShrink: 0 }}>{q === 'casa' ? '🏠' : '💼'}</span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{q === 'casa' ? t('mapa.busca_casa') : t('mapa.busca_trabalho')}</span>
                          <span style={{ display: 'block', fontSize: 11, color: l ? 'var(--muted)' : '#1a73e8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {l ? (l.address || l.name) : t('mapa.busca_definirLocal')}
                          </span>
                        </span>
                      </button>
                      {l && (
                        <button onClick={() => setDefinindo(q)} aria-label={q === 'casa' ? t('mapa.busca_mudarCasa') : t('mapa.busca_mudarTrabalho')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, padding: '10px 10px 10px 4px', color: 'var(--muted)' }}>✏️</button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {/* Colar destino copiado no Google Maps (Deliveroo/Uber → Google Maps → Partilhar → Copiar) */}
            {!text && (
              <button onClick={colar}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '13px 16px', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ fontSize: 20 }}>📋</span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{t('mapa.busca_colarDestino')}</span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{t('mapa.busca_colarDestinoSub')}</span>
                </span>
              </button>
            )}
            {/* Live suggestions when typing */}
            {pareceDestinoExterno(text) ? null : text.length >= 2 ? (
              <>
                {suggestions.map((s, i) => (
                  <button key={i} onClick={() => selectSuggestion(s)}
                    style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                    <span style={{ fontSize: 20, flexShrink: 0 }}>{getSearchIcon(s.feature_type)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                        {s.full_address || s.place_formatted || s.address || ''}
                      </div>
                    </div>
                  </button>
                ))}
                {loading && <div style={{ padding: 16, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>{t('mapa.busca_pesquisando')}</div>}
                {!loading && suggestions.length === 0 && text.length >= 2 && (
                  <div style={{ padding: 16, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>{t('mapa.busca_semResultados')}</div>
                )}
              </>
            ) : (
              /* History when idle */
              <>
                {lugares.favoritos.length > 0 && (
                  <>
                    <div style={{ padding: '12px 16px 4px', fontSize: 11, fontWeight: 700, color: 'var(--muted)', letterSpacing: 0.5, textTransform: 'uppercase' }}>
                      {t('mapa.busca_favoritos')}
                    </div>
                    {lugares.favoritos.map((f) => (
                      <div key={f.id + f.lat} style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <button onClick={() => concluir(f, false)}
                          style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 4px 10px 16px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                          <span style={{ fontSize: 18, flexShrink: 0 }}>⭐</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</div>
                            <div style={{ fontSize: 11, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                              {f.address}{/* i18n-ok */}{userLocation ? ` · ${fmtDist(haversineDist(userLocation, f))}` : ''}
                            </div>
                          </div>
                        </button>
                        <button onClick={() => setLugares(alternarFavorito(f))} aria-label={t('mapa.busca_tirarFavoritos')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, padding: '10px 16px', color: 'var(--muted)' }}>✕</button>
                      </div>
                    ))}
                  </>
                )}
                {history.length > 0 && (
                  <>
                    <div style={{ padding: '12px 16px 4px', fontSize: 11, fontWeight: 700, color: 'var(--muted)', letterSpacing: 0.5, textTransform: 'uppercase' }}>
                      {t('mapa.busca_recentes')}
                    </div>
                    {history.map((item) => {
                      const fav = lugares.favoritos.some(f => mesmoLugar(f, item))
                      return (
                      <div key={item.id} style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                      <button onClick={() => selectHistory(item)}
                        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 4px 10px 16px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                        <span style={{ fontSize: 18, flexShrink: 0, color: 'var(--muted)' }}>🕐</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                            {item.address}
                            {/* i18n-ok */}{userLocation ? ` · ${fmtDist(haversineDist(userLocation, item))}` : ''}
                          </div>
                        </div>
                      </button>
                      {!definindo && (
                        <button onClick={() => { setLugares(alternarFavorito(item)); if (!fav) toast(t('mapa.busca_adicionadoFavoritos'), { duration: 1500 }) }}
                          aria-label={fav ? t('mapa.busca_tirarFavoritos') : t('mapa.busca_adicionarFavoritos')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, padding: '10px 16px', color: fav ? '#f59e0b' : 'var(--muted)' }}>
                          {fav ? '★' : '☆'}
                        </button>
                      )}
                      </div>
                      )
                    })}
                    <button
                      onClick={() => { localStorage.setItem('searchHistory', '[]'); setHistory([]) }}
                      style={{ width: '100%', padding: '10px 16px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'center', fontSize: 11, color: 'var(--muted)' }}>
                      {t('mapa.busca_limparHistorico')}
                    </button>
                  </>
                )}
                {history.length === 0 && (
                  <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
                    {t('mapa.busca_comeceEscrever')}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
