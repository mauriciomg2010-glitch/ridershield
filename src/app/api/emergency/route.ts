import { NextRequest, NextResponse } from 'next/server'
import { getMessaging } from 'firebase-admin/messaging'
import { adminAuth, adminDb } from '@/lib/server/admin'

// 09/12 (auditoria S06): SOS de grupo → push no celular dos outros membros, mesmo com o ZIVO fechado.
// Antes: o celular de quem pedia ajuda lia os tokens dos colegas (as regras bloqueiam) e chamava a API
// antiga do FCM (desligada no projeto) sem login — o push nunca chegava.
// Agora: só com sessão; o servidor confere a emergência e o grupo, e ele próprio escolhe os destinatários.
export const runtime = 'nodejs'

const VALIDADE_MS = 10 * 60 * 1000 // emergência criada há mais de 10 min já não dispara push

export async function POST(req: NextRequest) {
  let auth, db
  try { auth = adminAuth(); db = adminDb() } catch { return NextResponse.json({ erro: 'servidor' }, { status: 503 }) }
  if (!auth || !db) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
  let uid: string
  try { uid = (await auth.verifyIdToken(token)).uid } catch { return NextResponse.json({ erro: 'sessao' }, { status: 401 }) }

  const { emergencyId } = await req.json().catch(() => ({}))
  if (typeof emergencyId !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(emergencyId)) return NextResponse.json({ erro: 'pedido' }, { status: 400 })

  const em = await db.collection('emergencies').doc(emergencyId).get()
  if (!em.exists || em.get('userId') !== uid) return NextResponse.json({ erro: 'emergencia' }, { status: 404 })
  if (em.get('pushEm')) return NextResponse.json({ ok: true, repetido: true, membros: em.get('pushMembros') ?? 0, enviados: em.get('pushEnviados') ?? 0 })
  if (em.get('status') !== 'active') return NextResponse.json({ erro: 'encerrada' }, { status: 409 })
  const criada = em.get('timestamp')?.toMillis?.() ?? 0
  if (criada && Date.now() - criada > VALIDADE_MS) return NextResponse.json({ erro: 'antiga' }, { status: 409 })

  const groupId = String(em.get('groupId') ?? '')
  const g = groupId ? await db.collection('groups').doc(groupId).get() : null
  const membros: string[] = g?.exists ? (g.get('members') ?? []) : []
  if (!membros.includes(uid)) return NextResponse.json({ erro: 'grupo' }, { status: 403 })
  const outros = membros.filter(m => m !== uid).slice(0, 100)

  const tokens: { ref: FirebaseFirestore.DocumentReference; token: string }[] = []
  for (const m of outros) {
    const snap = await db.collection('users').doc(m).collection('pushTokens').where('active', '==', true).get().catch(() => null)
    snap?.docs.forEach(t => { if (t.get('token')) tokens.push({ ref: t.ref, token: t.get('token') }) })
  }

  let enviados = 0
  if (tokens.length) {
    const nome = String(em.get('userName') ?? 'Um rider').slice(0, 40)
    const grupo = String(g?.get('name') ?? em.get('groupName') ?? 'o grupo').slice(0, 40)
    const res = await getMessaging().sendEachForMulticast({
      tokens: tokens.map(t => t.token),
      webpush: {
        headers: { Urgency: 'high', TTL: '600' },
        data: {
          tipo: 'sos-grupo', groupId, emergencyId,
          title: `🚨 SOS — ${nome}`,
          body: `${nome} pediu ajuda no grupo ${grupo}. Toque para ver no mapa.`,
          url: '/?abrir=groups',
        },
      },
    })
    enviados = res.successCount
    await Promise.all(res.responses.map((r, i) => {
      const c = r.error?.code ?? ''
      return !r.success && (c.includes('registration-token-not-registered') || c.includes('invalid-argument'))
        ? tokens[i].ref.update({ active: false }).catch(() => {}) : null
    }))
  }
  // grava o resultado na emergência: "pedido feito" ≠ "notificação entregue" ≠ "alguém respondeu"
  await em.ref.update({ pushMembros: outros.length, pushTokens: tokens.length, pushEnviados: enviados, pushEm: new Date() })
  return NextResponse.json({ ok: true, membros: outros.length, enviados })
}
