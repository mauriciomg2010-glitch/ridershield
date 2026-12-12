import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb, adminRtdb } from '@/lib/server/admin'
import { ADMIN_UID } from '@/lib/admin'

// 12/12 (Maurício: "o botão apagar tem de apagar tudo"): o 🗑️ do painel admin só apagava o perfil (users).
// Ficavam a conta de acesso (o login Google continuava a funcionar e criava um perfil novo), o nome público,
// o código de indicação, a indicação (duplicava ao voltar), os tokens de push, a presença e os grupos.
// Só o super admin chama; o servidor refaz a verificação (não basta o botão estar escondido).
export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let auth
  try { auth = adminAuth() } catch { return NextResponse.json({ erro: 'servidor' }, { status: 503 }) }
  const db = adminDb(), rtdb = adminRtdb()
  if (!auth || !db || !rtdb) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
  let quem: string
  try { quem = (await auth.verifyIdToken(token)).uid } catch { return NextResponse.json({ erro: 'sessao' }, { status: 401 }) }

  // só super admin (UID fixo ou marcado no perfil)
  let superAdmin = quem === ADMIN_UID
  if (!superAdmin) {
    const meu = await db.collection('users').where('id', '==', quem).limit(1).get()
    const doc = meu.empty ? await db.collection('users').doc(quem).get() : meu.docs[0]
    superAdmin = !!doc.get('isSuperAdmin')
  }
  if (!superAdmin) return NextResponse.json({ erro: 'sem-permissao' }, { status: 403 })

  const corpo = await req.json().catch(() => ({}))
  const docId = String(corpo.docId ?? '')
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(docId)) return NextResponse.json({ erro: 'pedido' }, { status: 400 })

  const perfil = await db.collection('users').doc(docId).get()
  if (!perfil.exists) return NextResponse.json({ erro: 'nao-encontrado' }, { status: 404 })
  const uid: string = perfil.get('id') || docId
  if (uid === quem || docId === quem) return NextResponse.json({ erro: 'proprio' }, { status: 400 })
  if (uid === ADMIN_UID || perfil.get('isSuperAdmin')) return NextResponse.json({ erro: 'admin' }, { status: 400 })

  const feito: Record<string, string> = {}
  const passo = async (nome: string, f: () => Promise<unknown>) => {
    try { await f(); feito[nome] = 'ok' } catch (e) { feito[nome] = 'falhou: ' + String((e as Error)?.message ?? e).slice(0, 80) }
  }

  // grupos: sai da lista; se era o único membro o grupo acaba; a cópia dos membros no Realtime acompanha
  await passo('grupos', async () => {
    const gs = await db.collection('groups').where('members', 'array-contains', uid).get()
    for (const g of gs.docs) {
      await rtdb.ref(`groupLocations/${g.id}/${uid}`).remove()
      const membros: string[] = g.get('members') ?? []
      if (membros.length <= 1) {
        await g.ref.delete()
        await rtdb.ref(`groupMembers/${g.id}`).remove()
      } else {
        const resto = membros.filter(m => m !== uid)
        await g.ref.update({ members: FieldValue.arrayRemove(uid), memberCount: resto.length })
        await rtdb.ref(`groupMembers/${g.id}/${uid}`).remove()
      }
    }
  })
  await passo('presenca', () => rtdb.ref(`riderPresence/${uid}`).remove())

  // reports ficam no mapa, sem nome nem ligação à pessoa
  await passo('reports', async () => {
    const r = await db.collection('incidents').where('userId', '==', uid).get()
    await Promise.all(r.docs.map(d => d.ref.update({ userName: 'Rider', userAnonymized: true })))
  })

  // indicação: o código dele e a indicação em que ele foi o indicado (evita duplicar ao voltar com o mesmo email)
  await passo('indicacoes', async () => {
    const codigo = perfil.get('referralCode')
    if (codigo) await db.collection('referralCodes').doc(String(codigo)).delete()
    const cs = await db.collection('referralCodes').where('uid', '==', uid).get()
    await Promise.all(cs.docs.map(d => d.ref.delete()))
    const rs = await db.collection('referrals').where('referredId', '==', uid).get()
    await Promise.all(rs.docs.map(d => d.ref.delete()))
  })

  await passo('nome-publico', () => db.collection('perfis').doc(uid).delete())
  // perfil (inclui tokens de push e outras subcoleções) — também perfis antigos com id aleatório
  await passo('perfil', async () => {
    await db.recursiveDelete(perfil.ref)
    const outros = await db.collection('users').where('id', '==', uid).get()
    for (const d of outros.docs) await db.recursiveDelete(d.ref)
    if (docId !== uid) { const d2 = db.collection('users').doc(uid); if ((await d2.get()).exists) await db.recursiveDelete(d2) }
  })
  // conta de acesso (login): sem isto o mesmo e-mail Google entra de novo e cria perfil novo
  await passo('conta-acesso', async () => {
    try { await auth.deleteUser(uid) } catch (e) { if ((e as { code?: string })?.code !== 'auth/user-not-found') throw e }
  })

  const falhas = Object.values(feito).filter(v => v !== 'ok').length
  return NextResponse.json({ ok: falhas === 0, feito })
}
