'use client'
// Painel admin → Parceiros: registar restaurantes/cafés com desconto para riders.
// Cada parceiro: nome, tipo, oferta (+ condições), dias/horas do desconto, uma ou várias moradas,
// como usar, ativo e "destaque pago" (anúncio no mapa e no fim da entrega, só plano Free).
import { paisAtual } from '@/lib/pais'
import { useEffect, useState } from 'react'
import { collection, getDocs, getDoc, setDoc, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useStore } from '@/lib/store'
import QRCode from 'qrcode'
import { novoTokenTag, linkDaTag } from '@/lib/resgates'
import { comprimirImagem, miniatura } from '@/lib/imagem'
import { limparCacheParceiros } from '@/lib/ads'
import { PartnerDoc, PartnerWindow, PartnerLocation, CATEGORIAS, DIAS_CURTO, textoHorario, disponivelAgora } from '@/lib/partners'

const VAZIO: Omit<PartnerDoc, 'id'> = {
  name: '', category: 'restaurante', emoji: '🍔', color: '#f59e0b', offer: '', offerType: 'percent',
  offerDetail: '', description: '', howTo: '', locations: [], windows: [], active: true, sponsored: false,
}

const cartao: React.CSSProperties = { background: '#111827', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 12, padding: 14, marginBottom: 10 }
const inp: React.CSSProperties = { width: '100%', padding: '9px 12px', background: '#0a0e1a', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 8, color: '#fff', fontSize: 13, boxSizing: 'border-box' }
const lbl: React.CSSProperties = { fontSize: 11, color: '#9ca3af', fontWeight: 700, margin: '10px 0 4px', display: 'block' }
const btn = (bg: string, color = '#fff'): React.CSSProperties => ({ padding: '9px 14px', background: bg, border: 'none', color, borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: 'pointer' })

export default function PartnersAdmin({ aviso }: { aviso: (msg: string) => void }) {
  const [lista, setLista] = useState<PartnerDoc[]>([])
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState<(Omit<PartnerDoc, 'id'> & { id?: string }) | null>(null)
  const [busca, setBusca] = useState('')
  const [achados, setAchados] = useState<PartnerLocation[]>([])
  const [aBuscar, setABuscar] = useState(false)
  const [aGravar, setAGravar] = useState(false)
  // 08/12: PIN do restaurante (só admin lê — coleção parceirosPrivado) e números dos resgates
  const [pin, setPin] = useState('')
  const [tag, setTag] = useState('')
  // 08/12: fotos do prato/restaurante (até 4, comprimidas) em parceiroFotos/{id}
  const [fotos, setFotos] = useState<{ img: string; legenda: string }[]>([])
  const [aCarregarFoto, setACarregarFoto] = useState(false)
  const [qr, setQr] = useState('')
  const [stats, setStats] = useState<Record<string, { gerados: number; confirmados: number; tag: number; pin: number; suspeitos: number; perto: number; valor: number }>>({})
  const aqui = useStore(s => s.currentLocation)

  async function carregarStats() {
    try {
      const snap = await getDocs(collection(db, 'resgates'))
      const out: typeof stats = {}
      snap.forEach(d => {
        const x = d.data() as any
        const o = (out[x.partnerId] ??= { gerados: 0, confirmados: 0, tag: 0, pin: 0, suspeitos: 0, perto: 0, valor: 0 })
        if (x.status === 'suspeito') { o.suspeitos++; return }
        o.gerados++
        if (x.status === 'confirmado') { o.confirmados++; o.valor += Number(x.valor) || 0; if (x.metodo === 'tag') o.tag++; else o.pin++ }
        if (x.perto) o.perto++
      })
      setStats(out)
    } catch { /* regras ainda não publicadas */ }
  }
  useEffect(() => { carregarStats() }, [])

  async function abrirEdicao(p: (Omit<PartnerDoc, 'id'> & { id?: string })) {
    setEdit(p); setPin(''); setTag(''); setFotos([])
    if (p.id) getDoc(doc(db, 'parceirosPrivado', p.id)).then(d => { setPin(String(d.data()?.pin ?? '')); setTag(String(d.data()?.tag ?? '')) }).catch(() => {})
    if (p.id) getDoc(doc(db, 'parceiroFotos', p.id)).then(d => setFotos((d.data()?.fotos as any[]) ?? [])).catch(() => {})
  }
  useEffect(() => {
    if (!tag) { setQr(''); return }
    QRCode.toDataURL(linkDaTag(tag), { width: 360, margin: 1 }).then(setQr).catch(() => setQr(''))
  }, [tag])

  async function adicionarFotos(files: FileList | null) {
    if (!files?.length) return
    setACarregarFoto(true)
    try {
      const novas: { img: string; legenda: string }[] = []
      for (const f of Array.from(files).slice(0, 4 - fotos.length)) novas.push({ img: await comprimirImagem(f), legenda: '' })
      setFotos(fs => [...fs, ...novas].slice(0, 4))
    } catch { aviso('Não deu para ler a foto') }
    setACarregarFoto(false)
  }

  async function gravarNfc() {
    const NDEF = (window as any).NDEFReader
    if (!NDEF) { aviso('Gravar tag só funciona no Chrome do Android. No iPhone use o app NFC Tools e cole o link.'); return }
    try {
      aviso('📲 Encoste o adesivo NFC atrás do celular…')
      await new NDEF().write({ records: [{ recordType: 'url', data: linkDaTag(tag) }] })
      aviso('✅ Tag gravada! Teste encostando um celular.')
    } catch (e: any) { aviso('Não gravou: ' + (e?.message ?? 'tente de novo')) }
  }

  const carregar = async () => {
    setLoading(true)
    try {
      const snap = await getDocs(collection(db, 'partners'))
      setLista(snap.docs.map(d => ({ id: d.id, ...d.data() } as PartnerDoc)).sort((a, b) => a.name.localeCompare(b.name)))
    } catch { aviso('Erro a carregar parceiros') }
    setLoading(false)
  }
  useEffect(() => { carregar() }, [])

  const set = (k: string, v: any) => setEdit(e => (e ? { ...e, [k]: v } : e))

  async function procurarMorada() {
    const q = busca.trim()
    if (!q) return
    setABuscar(true); setAchados([])
    try {
      const out: PartnerLocation[] = []
      // Eircode (ex.: D08 X2Y3) → coordenadas exatas pelo nosso /api/eircode
      if (/^[A-Za-z]\d{2}\s?[A-Za-z0-9]{4}$/.test(q)) {
        const r = await fetch(`/api/eircode?code=${encodeURIComponent(q)}`).then(r => r.json()).catch(() => null)
        if (r?.lat && r?.lng) out.push({ lat: r.lat, lng: r.lng, address: r.label || q.toUpperCase() })
      }
      const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?country=${paisAtual()}&limit=5&types=poi,address${aqui ? `&proximity=${aqui.lng},${aqui.lat}` : '&proximity=-6.26,53.35'}&access_token=${token}`
      const g = await fetch(url).then(r => r.json()).catch(() => null)
      for (const f of g?.features ?? []) out.push({ lng: f.center[0], lat: f.center[1], address: f.place_name })
      setAchados(out)
      if (!out.length) aviso('Nada encontrado — tenta com o Eircode')
    } finally { setABuscar(false) }
  }

  async function gravar() {
    if (!edit) return
    if (!edit.name.trim() || !edit.offer.trim()) { aviso('Nome e oferta são obrigatórios'); return }
    if (edit.offerType === 'item' && !(edit.prato ?? '').trim()) { aviso('Escreva qual é o prato do desconto'); return }
    const janelas = (edit.windows ?? []).filter(w => w.days.length && /^\d{1,2}:\d{2}$/.test(w.from) && /^\d{1,2}:\d{2}$/.test(w.to))
    const dados: any = {
      ...edit, name: edit.name.trim(), offer: edit.offer.trim(), windows: janelas,
      locations: (edit.locations ?? []).filter(l => isFinite(l.lat) && isFinite(l.lng)),
      updatedAt: serverTimestamp(),
    }
    delete dados.id
    // moradas fixas substituem a pesquisa antiga por nome
    if (dados.locations.length) { dados.mapboxQuery = null; dados.lat = null; dados.lng = null }
    if (pin && !/^\d{4}$/.test(pin)) { aviso('O PIN tem 4 números'); return }
    setAGravar(true)
    try {
      let id = edit.id
      if (id) await updateDoc(doc(db, 'partners', id), dados)
      else id = (await addDoc(collection(db, 'partners'), { ...dados, impressoes: 0, cliques: 0, createdAt: serverTimestamp() })).id
      // fotos: miniatura da 1.ª no parceiro (lista), todas em parceiroFotos (só se abre ao tocar)
      const thumb = fotos[0] ? await miniatura(fotos[0].img).catch(() => null) : null
      await updateDoc(doc(db, 'partners', id), { foto: thumb, nFotos: fotos.length })
      await setDoc(doc(db, 'parceiroFotos', id), { fotos, updatedAt: serverTimestamp() })
      if (pin || tag) await setDoc(doc(db, 'parceirosPrivado', id), { ...(pin ? { pin } : {}), ...(tag ? { tag } : {}), updatedAt: serverTimestamp() }, { merge: true })
      limparCacheParceiros()
      aviso('✅ Parceiro guardado')
      setEdit(null); setAchados([]); setBusca(''); setPin(''); setTag(''); setFotos([])
      carregar()
    } catch { aviso('Erro a guardar') }
    setAGravar(false)
  }

  async function apagar(p: PartnerDoc) {
    if (!confirm(`Apagar ${p.name}? Não dá para desfazer.`)) return
    try { await deleteDoc(doc(db, 'partners', p.id)); limparCacheParceiros(); aviso('Parceiro apagado'); carregar() } catch { aviso('Erro a apagar') }
  }

  if (edit) {
    const ws = edit.windows ?? []
    const ls = edit.locations ?? []
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <button onClick={() => setEdit(null)} style={btn('rgba(255,255,255,0.08)')}>← Voltar</button>
          <span style={{ fontWeight: 800 }}>{edit.id ? 'Editar parceiro' : 'Novo parceiro'}</span>
        </div>
        <div style={cartao}>
          <label style={lbl}>Nome *</label>
          <input style={inp} value={edit.name} onChange={e => set('name', e.target.value)} placeholder="Ex.: Burrito Bros Camden St" />
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <label style={lbl}>Tipo</label>
              <select style={inp} value={String(edit.category)} onChange={e => { const c = CATEGORIAS.find(x => x.key === e.target.value); set('category', e.target.value); if (c && (!edit.emoji || CATEGORIAS.some(x => x.emoji === edit.emoji))) set('emoji', c.emoji) }}>
                {CATEGORIAS.map(c => <option key={c.key} value={c.key}>{c.emoji} {c.label}</option>)}
              </select>
            </div>
            <div style={{ width: 80 }}>
              <label style={lbl}>Ícone</label>
              <input style={{ ...inp, textAlign: 'center', fontSize: 18 }} value={edit.emoji ?? ''} onChange={e => set('emoji', e.target.value.slice(0, 4))} />
            </div>
            <div style={{ width: 70 }}>
              <label style={lbl}>Cor</label>
              <input type="color" style={{ ...inp, padding: 2, height: 38 }} value={edit.color ?? '#f59e0b'} onChange={e => set('color', e.target.value)} />
            </div>
          </div>
        </div>

        <div style={cartao}>
          <div style={{ fontWeight: 800, color: '#f59e0b' }}>🎁 Desconto</div>
          <label style={lbl}>Tipo de desconto</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {([['percent', '% em todo o menu'], ['item', 'Só um prato'], ['gratis', 'Grátis'], ['outro', 'Outro']] as const).map(([k, t]) => (
              <button key={k} onClick={() => set('offerType', k)} style={btn(edit.offerType === k ? '#f59e0b' : 'rgba(255,255,255,0.08)', edit.offerType === k ? '#0a0e1a' : '#fff')}>{t}</button>
            ))}
          </div>
          <label style={lbl}>Oferta (curta, aparece em destaque) *</label>
          <input style={inp} value={edit.offer} onChange={e => set('offer', e.target.value)} placeholder={edit.offerType === 'item' ? 'Ex.: Menu rider €6' : edit.offerType === 'gratis' ? 'Ex.: Café grátis' : 'Ex.: 15% OFF'} />
          {(edit.offerType === 'item' || edit.offerType === 'gratis') && (<>
            <label style={lbl}>Qual prato? *</label>
            <input style={inp} value={edit.prato ?? ''} onChange={e => set('prato', e.target.value)} placeholder="Ex.: Hot dog completo + lata" />
          </>)}
          <label style={lbl}>Condições (opcional)</label>
          <input style={inp} value={edit.offerDetail ?? ''} onChange={e => set('offerDetail', e.target.value)} placeholder="Ex.: Só no Burrito Clássico · não acumula" />
          <label style={lbl}>Como usar (opcional)</label>
          <input style={inp} value={edit.howTo ?? ''} onChange={e => set('howTo', e.target.value)} placeholder="Padrão: Mostra o Cartão ZIVO no balcão antes de pagar." />
          <label style={lbl}>Descrição (opcional)</label>
          <textarea style={{ ...inp, minHeight: 60 }} value={edit.description ?? ''} onChange={e => set('description', e.target.value)} />
        </div>

        <div style={cartao}>
          <div style={{ fontWeight: 800, color: '#f59e0b' }}>📸 Fotos ({fotos.length}/4)</div>
          <p style={{ fontSize: 12, color: '#9ca3af', margin: '4px 0 8px' }}>Foto do prato do desconto primeiro (vira a capa na lista). Depois fachada, balcão…</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {fotos.map((f, i) => (
              <div key={i} style={{ width: 120 }}>
                <div style={{ position: 'relative' }}>
                  <img src={f.img} alt="" style={{ width: 120, height: 90, objectFit: 'cover', borderRadius: 8, display: 'block' }} />
                  <button onClick={() => setFotos(fs => fs.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 4, right: 4, ...btn('rgba(0,0,0,0.7)'), padding: '2px 7px' }}>✕</button>
                  {i > 0 && <button onClick={() => setFotos(fs => { const c = [...fs]; [c[0], c[i]] = [c[i], c[0]]; return c })} style={{ position: 'absolute', bottom: 4, left: 4, ...btn('rgba(0,0,0,0.7)'), padding: '2px 6px', fontSize: 10 }}>★ capa</button>}
                </div>
                <input style={{ ...inp, marginTop: 4, padding: '5px 8px', fontSize: 11 }} value={f.legenda} placeholder="Legenda (ex.: Hot dog)"
                  onChange={e => setFotos(fs => fs.map((x, j) => j === i ? { ...x, legenda: e.target.value.slice(0, 60) } : x))} />
              </div>
            ))}
            {fotos.length < 4 && (
              <label style={{ width: 120, height: 90, borderRadius: 8, border: '2px dashed rgba(245,158,11,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f59e0b', fontSize: 12, fontWeight: 700, cursor: 'pointer', textAlign: 'center' }}>
                {aCarregarFoto ? '…' : '+ Adicionar foto'}
                <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { adicionarFotos(e.target.files); e.target.value = '' }} />
              </label>
            )}
          </div>
        </div>

        <div style={cartao}>
          <div style={{ fontWeight: 800, color: '#f59e0b' }}>🕒 Quando vale (dias que liberam o código)</div>
          <p style={{ fontSize: 12, color: '#9ca3af', margin: '4px 0 8px' }}>Sem horários = vale sempre que o restaurante está aberto. Para "horas menos movimentadas", adiciona os dias e horas.</p>
          {ws.map((w, i) => (
            <div key={i} style={{ background: '#0a0e1a', borderRadius: 10, padding: 10, marginBottom: 8 }}>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {DIAS_CURTO.map((d, di) => {
                  const on = w.days.includes(di)
                  return <button key={d} onClick={() => set('windows', ws.map((x, xi) => xi !== i ? x : { ...x, days: on ? x.days.filter(y => y !== di) : [...x.days, di] }))}
                    style={{ ...btn(on ? '#f59e0b' : 'rgba(255,255,255,0.08)', on ? '#0a0e1a' : '#fff'), padding: '6px 9px' }}>{d}</button>
                })}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                <input type="time" style={{ ...inp, width: 'auto' }} value={w.from} onChange={e => set('windows', ws.map((x, xi) => xi !== i ? x : { ...x, from: e.target.value }))} />
                <span>até</span>
                <input type="time" style={{ ...inp, width: 'auto' }} value={w.to} onChange={e => set('windows', ws.map((x, xi) => xi !== i ? x : { ...x, to: e.target.value }))} />
                <button onClick={() => set('windows', ws.filter((_, xi) => xi !== i))} style={btn('rgba(239,68,68,0.2)', '#f87171')}>✕</button>
              </div>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button onClick={() => set('windows', [...ws, { days: [1, 2, 3, 4, 5], from: '14:30', to: '17:00' } as PartnerWindow])} style={btn('rgba(255,255,255,0.08)')}>+ Seg–Sex tarde</button>
            <button onClick={() => set('windows', [...ws, { days: [1, 2, 3], from: '11:00', to: '22:00' } as PartnerWindow])} style={btn('rgba(255,255,255,0.08)')}>+ Seg–Qua</button>
            <button onClick={() => set('windows', [...ws, { days: [0, 1, 2, 3, 4, 5, 6], from: '11:00', to: '22:00' } as PartnerWindow])} style={btn('rgba(255,255,255,0.08)')}>+ Todos os dias</button>
          </div>
          <p style={{ fontSize: 12, color: '#d1d5db', marginTop: 8 }}>Fica: <b>{textoHorario({ ...(edit as any), windows: ws })}</b></p>
        </div>

        <div style={cartao}>
          <div style={{ fontWeight: 800, color: '#f59e0b' }}>📍 Moradas ({ls.length})</div>
          {ls.map((l, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
              <span style={{ flex: 1, fontSize: 12 }}>{l.address || `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}`}</span>
              <button onClick={() => set('locations', ls.filter((_, xi) => xi !== i))} style={btn('rgba(239,68,68,0.2)', '#f87171')}>✕</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <input style={inp} value={busca} onChange={e => setBusca(e.target.value)} onKeyDown={e => e.key === 'Enter' && procurarMorada()} placeholder="Eircode, morada ou nome do sítio" />
            <button onClick={procurarMorada} disabled={aBuscar} style={btn('#2563eb')}>{aBuscar ? '…' : 'Procurar'}</button>
          </div>
          <button disabled={!aqui} onClick={() => aqui && set('locations', [...ls, { lat: aqui.lat, lng: aqui.lng, address: 'Minha localização atual' }])}
            style={{ ...btn('rgba(255,255,255,0.08)'), marginTop: 8, width: '100%', opacity: aqui ? 1 : 0.5 }}>📍 Usar minha localização atual{aqui ? '' : ' (ligue o GPS no mapa)'}</button>
          {achados.map((a, i) => (
            <button key={i} onClick={() => { set('locations', [...ls, a]); setAchados([]); setBusca('') }}
              style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 6, padding: '8px 10px', background: 'rgba(37,99,235,0.12)', border: '1px solid rgba(37,99,235,0.35)', borderRadius: 8, color: '#fff', fontSize: 12 }}>
              + {a.address}
            </button>
          ))}
        </div>

        <div style={cartao}>
          <div style={{ fontWeight: 800, color: '#f59e0b' }}>🔑 PIN do restaurante</div>
          <p style={{ fontSize: 12, color: '#9ca3af', margin: '4px 0 8px' }}>4 números. O funcionário digita no celular do rider para confirmar o pedido. Só você vê este PIN.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input style={{ ...inp, fontFamily: 'monospace', fontSize: 18, letterSpacing: 6, textAlign: 'center' }} value={pin} inputMode="numeric"
              onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="0000" />
            <button onClick={() => setPin(String(Math.floor(1000 + Math.random() * 9000)))} style={btn('rgba(255,255,255,0.08)')}>🎲 Gerar</button>
          </div>
        </div>

        <div style={cartao}>
          <div style={{ fontWeight: 800, color: '#f59e0b' }}>📲 Tag NFC / QR do balcão</div>
          <p style={{ fontSize: 12, color: '#9ca3af', margin: '4px 0 8px' }}>O rider encosta o celular no adesivo (ou lê o QR) e o desconto fica confirmado. Só vale a menos de 150 m do restaurante.</p>
          {!tag ? (
            <button onClick={() => setTag(novoTokenTag())} style={{ ...btn('#2563eb'), width: '100%' }}>Criar link da tag</button>
          ) : (
            <div>
              <div style={{ fontSize: 11, color: '#d1d5db', wordBreak: 'break-all', background: '#0a0e1a', borderRadius: 8, padding: 8 }}>{linkDaTag(tag)}</div>
              {qr && <img src={qr} alt="QR da tag" style={{ display: 'block', width: 180, height: 180, margin: '10px auto', borderRadius: 8, background: '#fff' }} />}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button onClick={gravarNfc} style={{ ...btn('#10b981'), flex: 1 }}>📲 Gravar tag NFC</button>
                <button onClick={() => navigator.clipboard?.writeText(linkDaTag(tag)).then(() => aviso('Link copiado'))} style={btn('rgba(255,255,255,0.08)')}>Copiar link</button>
                {qr && <a href={qr} download={`tag-${(edit.name || 'parceiro').replace(/[^\w-]+/g, '-')}.png`} style={{ ...btn('rgba(255,255,255,0.08)'), textDecoration: 'none' }}>Baixar QR</a>}
              </div>
              <button onClick={() => { if (confirm('Trocar o link? As tags antigas deste restaurante deixam de funcionar.')) setTag(novoTokenTag()) }}
                style={{ ...btn('transparent', '#f87171'), marginTop: 6, fontSize: 11 }}>Trocar link (se a tag for copiada)</button>
              <p style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>Toque em 💾 Guardar parceiro para ativar o link.</p>
            </div>
          )}
        </div>

        <div style={cartao}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
            <input type="checkbox" checked={edit.active !== false} onChange={e => set('active', e.target.checked)} /> Ativo (aparece na app)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, marginTop: 10 }}>
            <input type="checkbox" checked={!!edit.sponsored} onChange={e => set('sponsored', e.target.checked)} /> ⭐ Destaque pago — pin no mapa e cartão no fim da entrega (só plano Free)
          </label>
        </div>

        <button onClick={gravar} disabled={aGravar} style={{ ...btn('#10b981'), width: '100%', padding: 14, fontSize: 15 }}>{aGravar ? 'A guardar…' : '💾 Guardar parceiro'}</button>
      </div>
    )
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#f59e0b' }}>🍔 Parceiros ({lista.length})</div>
          <div style={{ fontSize: 12, color: '#9ca3af' }}>Restaurantes com desconto para riders. "Destaque" = anúncio pago.</div>
          {Object.keys(stats).length > 0 && (() => {
            const t = Object.values(stats).reduce((a, x) => ({ g: a.g + x.gerados, c: a.c + x.confirmados }), { g: 0, c: 0 })
            return <div style={{ fontSize: 12, color: '#10b981', fontWeight: 700, marginTop: 2 }}>Total: 🎫 {t.g} códigos · ✅ {t.c} confirmados pelos restaurantes</div>
          })()}
        </div>
        <button onClick={() => abrirEdicao({ ...VAZIO })} style={btn('#10b981')}>+ Novo</button>
      </div>
      {loading ? <p style={{ color: '#9ca3af' }}>A carregar…</p> : lista.map(p => (
        <div key={p.id} style={{ ...cartao, opacity: p.active === false ? 0.5 : 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {p.foto ? <img src={p.foto} alt="" style={{ width: 44, height: 44, borderRadius: 10, objectFit: 'cover' }} /> : <span style={{ fontSize: 24 }}>{p.emoji ?? '🍔'}</span>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800 }}>{p.name} {p.sponsored && <span style={{ fontSize: 10, background: '#f59e0b', color: '#0a0e1a', borderRadius: 6, padding: '1px 6px' }}>DESTAQUE</span>} {p.active === false && <span style={{ fontSize: 10, color: '#f87171' }}>inativo</span>}</div>
              <div style={{ fontSize: 12, color: p.color ?? '#f59e0b', fontWeight: 700 }}>{p.offer}{p.offerDetail ? ` · ${p.offerDetail}` : ''}</div>
              <div style={{ fontSize: 11, color: '#9ca3af' }}>
                {textoHorario(p)} · {disponivelAgora(p) ? '🟢 vale agora' : '🔴 fora do horário'} · {(p.locations?.length ?? 0) || (p.mapboxQuery ? 'pesquisa por nome' : 0)} morada(s)
                {(p.impressoes || p.cliques) ? ` · 👁 ${p.impressoes ?? 0} · 👆 ${p.cliques ?? 0}` : ''}
              </div>
              {stats[p.id] && (
                <div style={{ fontSize: 12, color: '#d1d5db', marginTop: 3 }}>
                  🎫 {stats[p.id].gerados} códigos · <b style={{ color: '#10b981' }}>✅ {stats[p.id].confirmados} confirmados</b>
                  {stats[p.id].gerados > 0 ? ` (${Math.round(100 * stats[p.id].confirmados / stats[p.id].gerados)}%)` : ''}
                  {' '}· 📲 {stats[p.id].tag} tag · 🔑 {stats[p.id].pin} PIN · 📍 {stats[p.id].perto} no local
                  {stats[p.id].valor > 0 ? ` · €${stats[p.id].valor.toFixed(2)}` : ''}
                  {stats[p.id].suspeitos > 0 && <span style={{ color: '#f87171' }}> · ⚠️ {stats[p.id].suspeitos} fora do local</span>}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={() => abrirEdicao({ ...VAZIO, ...p })} style={{ ...btn('rgba(255,255,255,0.08)'), flex: 1 }}>✏️ Editar</button>
            <button onClick={() => apagar(p)} style={btn('rgba(239,68,68,0.2)', '#f87171')}>🗑</button>
          </div>
        </div>
      ))}
    </div>
  )
}
