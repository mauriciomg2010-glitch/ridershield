import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb } from '@/lib/server/admin'
import type { PartnerDoc } from '@/lib/partners'
import {
  RAIO_PERTO_M, REUSO_MS, MAX_TENTATIVAS, pinValido, gerarCodigo,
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
      status: 'confirmado', confirmadoEm: FieldValue.serverTimestamp(), valor: lerValor(c.valor),
    })
    return NextResponse.json({ status: 'confirmado' })
  }

  return erro('acao')
}
