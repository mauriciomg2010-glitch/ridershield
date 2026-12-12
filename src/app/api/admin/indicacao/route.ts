import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb } from '@/lib/server/admin'
import { ADMIN_UID } from '@/lib/admin'

// 12/12: confirmação manual da indicação, só para o super admin — serve para testar o fluxo inteiro e
// para cobrar à mão até o pagamento real (Google Play Billing, tarefa C5) existir. Esse pagamento vai
// chamar a mesma lógica: mês 1 pago → mês 2 pago → indicação confirmada e crédito para quem indicou.
export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let auth
  try { auth = adminAuth() } catch { return NextResponse.json({ erro: 'servidor' }, { status: 503 }) }
  const db = adminDb()
  if (!auth || !db) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
  let quem: string
  try { quem = (await auth.verifyIdToken(token)).uid } catch { return NextResponse.json({ erro: 'sessao' }, { status: 401 }) }

  let superAdmin = quem === ADMIN_UID
  if (!superAdmin) {
    const meu = await db.collection('users').where('id', '==', quem).limit(1).get()
    const doc = meu.empty ? await db.collection('users').doc(quem).get() : meu.docs[0]
    superAdmin = !!doc.get('isSuperAdmin')
  }
  if (!superAdmin) return NextResponse.json({ erro: 'sem-permissao' }, { status: 403 })

  const corpo = await req.json().catch(() => ({}))
  const id = String(corpo.referralId ?? '')
  const acao = String(corpo.acao ?? '')
  if (!/^[A-Za-z0-9]{10,40}$/.test(id) || !['mes1', 'mes2'].includes(acao)) return NextResponse.json({ erro: 'pedido' }, { status: 400 })

  const ref = db.collection('referrals').doc(id)
  try {
    const r = await db.runTransaction(async tx => {
      const s = await tx.get(ref)
      if (!s.exists) return { erro: 'nao-encontrado', status: 404 }
      const d = s.data()!
      if (['confirmed', 'credited', 'paid', 'cancelled', 'invalid'].includes(d.status)) return { erro: 'ja-fechada', status: 409 }
      const comissao = Number(d.commissionAmount ?? 3)
      if (acao === 'mes1') {
        if (d.month1PaidAt) return { erro: 'ja-marcado', status: 409 }
        tx.update(ref, { month1PaidAt: FieldValue.serverTimestamp() })
        return { ok: true, estado: 'mes1' }
      }
      // mês 2: confirma e dá o crédito a quem indicou (uma única vez, dentro da transação)
      const qRef = await db.collection('users').where('id', '==', d.referrerId).limit(1).get()
      const referrer = qRef.docs[0]?.ref ?? db.collection('users').doc(String(d.referrerId))
      tx.update(ref, {
        ...(d.month1PaidAt ? {} : { month1PaidAt: FieldValue.serverTimestamp() }),
        month2PaidAt: FieldValue.serverTimestamp(),
        status: 'confirmed',
        confirmedBy: quem,
      })
      tx.set(referrer, { referralCredits: FieldValue.increment(comissao) }, { merge: true })
      return { ok: true, estado: 'confirmada', credito: comissao }
    })
    if ('erro' in r) return NextResponse.json({ erro: r.erro }, { status: r.status })
    return NextResponse.json(r)
  } catch (e) {
    console.error('[indicacao]', e)
    return NextResponse.json({ erro: 'falhou' }, { status: 500 })
  }
}
