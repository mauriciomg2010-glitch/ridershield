import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb, adminRtdb } from '@/lib/server/admin'

// 12/12 (auditoria, fase 3): os membros de cada grupo passam a ter uma cópia no Realtime Database
// (groupMembers/{grupo}/{uid}), escrita só por este servidor a partir do Firestore. As regras do
// Realtime usam essa lista: só membros veem a localização ao vivo, o SOS, as emergências e o chat.
// Entrar com o código também passa por aqui, para a lista de grupos deixar de ser legível por todos.
export const runtime = 'nodejs'

type Grupo = { id: string; name: string; ownerId?: string; adminId?: string; inviteCode?: string; members: string[]; createdAt?: number }

async function sincronizar(groupId: string): Promise<string[] | null> {
  const db = adminDb()!, rtdb = adminRtdb()!
  const g = await db.collection('groups').doc(groupId).get()
  if (!g.exists) { await rtdb.ref(`groupMembers/${groupId}`).remove(); return null }
  const membros: string[] = (g.get('members') ?? []).filter((m: unknown) => typeof m === 'string' && m)
  const mapa: Record<string, true> = {}
  for (const m of membros.slice(0, 200)) mapa[m] = true
  await rtdb.ref(`groupMembers/${groupId}`).set(membros.length ? mapa : null)
  return membros
}

export async function POST(req: NextRequest) {
  let auth
  try { auth = adminAuth() } catch { return NextResponse.json({ erro: 'servidor' }, { status: 503 }) }
  if (!auth || !adminDb() || !adminRtdb()) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
  let uid: string
  try { uid = (await auth.verifyIdToken(token)).uid } catch { return NextResponse.json({ erro: 'sessao' }, { status: 401 }) }

  const corpo = await req.json().catch(() => ({}))
  try {
    if (corpo.acao === 'sincronizar') {
      const ids: unknown[] = Array.isArray(corpo.grupos) ? corpo.grupos.slice(0, 20) : [corpo.groupId]
      const validos = ids.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x))
      if (!validos.length) return NextResponse.json({ erro: 'pedido' }, { status: 400 })
      await Promise.all(validos.map(sincronizar))
      return NextResponse.json({ ok: true })
    }

    if (corpo.acao === 'entrar') {
      const codigo = String(corpo.codigo ?? '').trim().toUpperCase()
      if (!/^[A-Z0-9_-]{4,16}$/.test(codigo)) return NextResponse.json({ erro: 'codigo' }, { status: 400 })
      const db = adminDb()!
      const snap = await db.collection('groups').where('inviteCode', '==', codigo).limit(1).get()
      if (snap.empty) return NextResponse.json({ erro: 'nao-encontrado' }, { status: 404 })
      const doc = snap.docs[0]
      const antes: string[] = doc.get('members') ?? []
      if (!antes.includes(uid)) {
        if (antes.length >= 100) return NextResponse.json({ erro: 'cheio' }, { status: 409 })
        await doc.ref.update({ members: FieldValue.arrayUnion(uid), memberCount: antes.length + 1 })
      }
      const membros = (await sincronizar(doc.id)) ?? [...antes, uid]
      const grupo: Grupo = {
        id: doc.id, name: doc.get('name'), ownerId: doc.get('ownerId') ?? doc.get('createdBy'),
        adminId: doc.get('adminId') ?? doc.get('ownerId') ?? doc.get('admin') ?? doc.get('createdBy'),
        inviteCode: doc.get('inviteCode'), members: membros, createdAt: doc.get('createdAt')?.toMillis?.() ?? Date.now(),
      }
      return NextResponse.json({ ok: true, grupo })
    }
  } catch (e) {
    console.error('api/grupo', e)
    return NextResponse.json({ erro: 'servidor' }, { status: 500 })
  }
  return NextResponse.json({ erro: 'acao' }, { status: 400 })
}
