import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb } from '@/lib/server/admin'
import type { PartnerDoc } from '@/lib/partners'
import {
  RAIO_PERTO_M, REUSO_MS, MAX_TENTATIVAS, TAG_INTERVALO_MS, pinValido, gerarCodigo, tokenValido,
  distanciaAoParceiro, dentroDoHorario, lerValor,
} from '@/lib/resgates'

// Cartão ZIVO com prova: cada cartão aberto vira um "resgate" (pendente) e o restaurante confirma
// com o seu PIN no telemóvel do rider. Tudo gravado só aqui no servidor: os riders não leem nada
// da coleção `resgates` (regras: só admin lê). O PIN fica em `parceirosPrivado` (só admin).

export const runtime = 'nodejs'

const erro = (e: string, status = 400) => NextResponse.json({ erro: e }, { status })

export async function POST(req: NextRequest) {
  let auth, db
  try { auth = adminAuth(); db = adminDb() } catch { return erro('servidor', 503) }
  if (!auth || !db) return erro('nao-configurado', 503)

  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return erro('sem-sessao', 401)
  let uid: string, nome: string
  try {
    const dec = await auth.verifyIdToken(token)
    uid = dec.uid
    nome = (dec.name as string) || ''
  } catch { return erro('sessao-invalida', 401) }

  let c: any
  try { c = await req.json() } catch { return erro('pedido') }

  // ── Rider abre o Cartão ZIVO → cria (ou reaproveita) o resgate pendente ──
  if (c?.acao === 'gerar') {
    const partnerId = String(c.partnerId ?? '')
    if (!partnerId || partnerId.length > 60) return erro('parceiro')
    const ps = await db.collection('partners').doc(partnerId).get()
    if (!ps.exists) return erro('parceiro', 404)
    const p = { id: ps.id, ...ps.data() } as PartnerDoc
    if (p.active === false) return erro('inativo', 409)
    // o código só é liberado nos dias/horas do desconto (hora de Dublin)
    if (!dentroDoHorario(p)) return erro('fora-horario', 409)

    const aqui = isFinite(c.lat) && isFinite(c.lng) ? { lat: Number(c.lat), lng: Number(c.lng) } : null
    const dist = distanciaAoParceiro(p, aqui)

    // reaproveita o código pendente recente (abrir o cartão várias vezes não conta várias vezes)
    // (só igualdades → não precisa de índice composto no Firestore)
    const ant = await db.collection('resgates').where('uid', '==', uid).where('partnerId', '==', partnerId)
      .where('status', '==', 'pendente').get().catch(() => null)
    const d0 = ant?.docs.sort((x, y) => (y.get('criadoEm')?.toMillis?.() ?? 0) - (x.get('criadoEm')?.toMillis?.() ?? 0))[0]
    if (d0 && Date.now() - (d0.get('criadoEm')?.toMillis?.() ?? 0) < REUSO_MS) {
      await d0.ref.update({ aberturas: FieldValue.increment(1), ...(dist != null ? { distM: dist, perto: dist <= RAIO_PERTO_M } : {}) })
      return NextResponse.json({ id: d0.id, codigo: d0.get('codigo'), status: 'pendente' })
    }

    // perfis antigos não têm o uid como id do documento → procura pelo campo id
    let user: FirebaseFirestore.DocumentSnapshot | null = await db.collection('users').doc(uid).get().catch(() => null)
    if (!user?.exists) user = (await db.collection('users').where('id', '==', uid).limit(1).get().catch(() => null))?.docs[0] ?? null
    const codigo = gerarCodigo()
    const ref = await db.collection('resgates').add({
      partnerId, partnerName: p.name, categoria: p.category ?? 'restaurante', oferta: p.offer ?? '',
      uid, riderName: user?.get('name') || nome || 'Rider', riderId: user?.get('riderId') ?? null,
      codigo, status: 'pendente', criadoEm: FieldValue.serverTimestamp(),
      lat: aqui?.lat ?? null, lng: aqui?.lng ?? null, distM: dist, perto: dist != null && dist <= RAIO_PERTO_M,
      noHorario: dentroDoHorario(p), aberturas: 1, tentativas: 0,
    })
    return NextResponse.json({ id: ref.id, codigo, status: 'pendente' })
  }

  // ── Funcionário digita o PIN do restaurante no telemóvel do rider ──
  if (c?.acao === 'confirmar') {
    const id = String(c.id ?? '')
    if (!id || id.length > 60) return erro('resgate')
    if (!pinValido(c.pin)) return erro('pin-formato')
    const ref = db.collection('resgates').doc(id)
    const r = await ref.get()
    if (!r.exists || r.get('uid') !== uid) return erro('resgate', 404)
    if (r.get('status') === 'confirmado') return NextResponse.json({ status: 'confirmado' })
    if ((r.get('tentativas') ?? 0) >= MAX_TENTATIVAS) return erro('bloqueado', 429)

    const priv = await db.collection('parceirosPrivado').doc(r.get('partnerId')).get()
    const pin = priv.exists ? String(priv.get('pin') ?? '') : ''
    if (!pin) return erro('sem-pin', 409)
    if (pin !== c.pin) {
      await ref.update({ tentativas: FieldValue.increment(1) })
      return erro('pin-errado', 403)
    }
    await ref.update({
      status: 'confirmado', confirmadoEm: FieldValue.serverTimestamp(), valor: lerValor(c.valor), metodo: 'pin',
    })
    return NextResponse.json({ status: 'confirmado' })
  }

  // ── Rider encosta o celular na tag NFC (ou lê o QR) do restaurante ──
  // Gera e confirma num passo. Proteções: GPS a ≤150 m, 1 por rider/restaurante a cada 3 h.
  if (c?.acao === 'tag') {
    if (!tokenValido(c.token)) return erro('tag', 404)
    const priv = await db.collection('parceirosPrivado').where('tag', '==', c.token).limit(1).get()
    const pd = priv.docs[0]
    if (!pd) return erro('tag', 404)
    const partnerId = pd.id
    const ps = await db.collection('partners').doc(partnerId).get()
    if (!ps.exists) return erro('tag', 404)
    const p = { id: ps.id, ...ps.data() } as PartnerDoc
    if (p.active === false) return erro('inativo', 409)

    if (!dentroDoHorario(p)) return NextResponse.json({ erro: 'fora-horario', partnerName: p.name, emoji: p.emoji ?? '🍔' }, { status: 409 })
    const aqui = isFinite(c.lat) && isFinite(c.lng) ? { lat: Number(c.lat), lng: Number(c.lng) } : null
    if (!aqui) return erro('sem-gps', 400)
    const dist = distanciaAoParceiro(p, aqui)
    const base = { partnerName: p.name, emoji: p.emoji ?? '🍔', oferta: p.offer ?? '' }

    const meus = await db.collection('resgates').where('uid', '==', uid).where('partnerId', '==', partnerId).get().catch(() => null)
    const docs = meus?.docs ?? []
    const ms = (d: FirebaseFirestore.QueryDocumentSnapshot, k: string) => d.get(k)?.toMillis?.() ?? 0
    const recente = docs.find(d => d.get('status') === 'confirmado' && Date.now() - ms(d, 'confirmadoEm') < TAG_INTERVALO_MS)
    if (recente) return NextResponse.json({ status: 'ja-confirmado', codigo: recente.get('codigo'), ...base })

    if (dist == null || dist > RAIO_PERTO_M) {
      // fora do restaurante (ex.: foto do QR em casa) → fica registado como suspeito, não confirma
      await db.collection('resgates').add({
        partnerId, partnerName: p.name, uid, status: 'suspeito', metodo: 'tag', criadoEm: FieldValue.serverTimestamp(),
        lat: aqui.lat, lng: aqui.lng, distM: dist, perto: false,
      })
      return NextResponse.json({ erro: 'longe', distM: dist, ...base }, { status: 403 })
    }

    const pendente = docs.filter(d => d.get('status') === 'pendente' && Date.now() - ms(d, 'criadoEm') < REUSO_MS)
      .sort((x, y) => ms(y, 'criadoEm') - ms(x, 'criadoEm'))[0]
    const conf = { status: 'confirmado', metodo: 'tag', confirmadoEm: FieldValue.serverTimestamp(), lat: aqui.lat, lng: aqui.lng, distM: dist, perto: true }
    if (pendente) {
      await pendente.ref.update(conf)
      return NextResponse.json({ status: 'confirmado', codigo: pendente.get('codigo'), ...base })
    }
    let user: FirebaseFirestore.DocumentSnapshot | null = await db.collection('users').doc(uid).get().catch(() => null)
    if (!user?.exists) user = (await db.collection('users').where('id', '==', uid).limit(1).get().catch(() => null))?.docs[0] ?? null
    const codigo = gerarCodigo()
    await db.collection('resgates').add({
      partnerId, partnerName: p.name, categoria: p.category ?? 'restaurante', oferta: p.offer ?? '',
      uid, riderName: user?.get('name') || nome || 'Rider', riderId: user?.get('riderId') ?? null,
      codigo, criadoEm: FieldValue.serverTimestamp(), noHorario: dentroDoHorario(p), aberturas: 0, tentativas: 0, ...conf,
    })
    return NextResponse.json({ status: 'confirmado', codigo, ...base })
  }

  return erro('acao')
}
