import { NextRequest, NextResponse } from 'next/server'
import { getMessaging } from 'firebase-admin/messaging'
import { adminAuth, adminDb } from '@/lib/server/admin'
import { servicoOnline } from '@/lib/servicos'

// Pedido de ajuda → push no celular dos mecânicos/resgates disponíveis (Firebase Cloud Messaging V1),
// mesmo com o ZIVO fechado. O alerta dentro do app (RTDB) continua igual.
export const runtime = 'nodejs'

const TIPOS: Record<string, string> = {
  mechanic_local: '🔧 Avaria / manutenção',
  mechanic_workshop: '🏭 Precisa de oficina',
  rescue: '🚐 Resgate com van',
}

export async function POST(req: NextRequest) {
  let auth, db
  try { auth = adminAuth(); db = adminDb() } catch { return NextResponse.json({ erro: 'servidor' }, { status: 503 }) }
  if (!auth || !db) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
  let uid: string
  try { uid = (await auth.verifyIdToken(token)).uid } catch { return NextResponse.json({ erro: 'sessao' }, { status: 401 }) }

  const { requestId, serviceId } = await req.json().catch(() => ({}))
  if (typeof requestId !== 'string' || requestId.length > 60) return NextResponse.json({ erro: 'pedido' }, { status: 400 })
  const hr = await db.collection('helpRequests').doc(requestId).get()
  if (!hr.exists || hr.get('riderId') !== uid) return NextResponse.json({ erro: 'pedido' }, { status: 404 })
  if (hr.get('pushEm')) return NextResponse.json({ ok: true, repetido: true })

  const tipo = String(hr.get('requestType') ?? '')
  const svcs = await db.collection('services').where('status', '==', 'approved').get()
  const alvo = svcs.docs.filter(d => {
    const s = d.data()
    if (!servicoOnline({ available: s.available, availableSince: s.availableSince?.toMillis?.() ?? null }) || !s.ownerId || s.ownerId === uid) return false
    if (typeof serviceId === 'string' && serviceId) return d.id === serviceId // pedido para um mecânico escolhido
    if (tipo === 'rescue') return s.type === 'rescue'
    return s.type === 'mechanic'
  })

  const tokens: { ref: FirebaseFirestore.DocumentReference; token: string }[] = []
  for (const s of alvo) {
    // mecânico que ainda não avaliou o último rider não recebe chamado novo
    const feitos = await db.collection('helpRequests').where('respondedBy', '==', s.get('ownerId')).where('status', '==', 'completed').get().catch(() => null)
    if (feitos?.docs.some(d => d.get('concluidoEm') && !d.get('notaDoMecanico'))) continue
    const snap = await db.collection('users').doc(s.get('ownerId')).collection('pushTokens').where('active', '==', true).get().catch(() => null)
    snap?.docs.forEach(t => { if (t.get('token')) tokens.push({ ref: t.ref, token: t.get('token') }) })
  }

  let enviados = 0
  if (tokens.length) {
    const nome = String(hr.get('riderName') ?? 'Um rider')
    const res = await getMessaging().sendEachForMulticast({
      tokens: tokens.map(t => t.token),
      webpush: {
        headers: { Urgency: 'high', TTL: '300' },
        data: {
          tipo: 'socorro', requestId,
          title: '🆘 Rider precisa de ajuda',
          body: `${nome} · ${TIPOS[tipo] ?? 'Ajuda'} — toque para ver no ZIVO`,
          url: '/',
        },
      },
    })
    enviados = res.successCount
    // tokens que já não existem (app desinstalado, permissão tirada) → desativa
    await Promise.all(res.responses.map((r, i) => {
      const c = r.error?.code ?? ''
      return !r.success && (c.includes('registration-token-not-registered') || c.includes('invalid-argument'))
        ? tokens[i].ref.update({ active: false }).catch(() => {}) : null
    }))
  }
  await hr.ref.update({ alertados: alvo.length, pushTokens: tokens.length, pushEnviados: enviados, pushEm: new Date() })
  return NextResponse.json({ ok: true, alertados: alvo.length, enviados })
}
