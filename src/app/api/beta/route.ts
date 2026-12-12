import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/server/admin'

// 12/12: inscrições de testers (página /beta). Só o servidor grava; ninguém lê pelo app (só no console/admin).
// Um documento por e-mail (repetir a inscrição só atualiza), sem guardar IP.
export const runtime = 'nodejs'

const OPCOES: Record<string, string[]> = {
  cidade: ['dublin', 'florianopolis', 'outra'], celular: ['android', 'iphone'], entregas: ['sim', 'nao'],
  veiculo: ['bike', 'ebike', 'moto', 'carro'], idioma: ['en', 'pt', 'es'],
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  if (!b || typeof b !== 'object') return NextResponse.json({ erro: 'pedido' }, { status: 400 })
  if (b.site) return NextResponse.json({ ok: true })   // armadilha preenchida → robô; finge que deu certo
  const nome = String(b.nome ?? '').trim().slice(0, 40)
  const email = String(b.email ?? '').trim().toLowerCase().slice(0, 120)
  if (!nome || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || b.consent !== true) return NextResponse.json({ erro: 'dados' }, { status: 400 })
  const extra: Record<string, string> = {}
  for (const [k, ops] of Object.entries(OPCOES)) extra[k] = ops.includes(b[k]) ? b[k] : ops[0]

  let db
  try { db = adminDb() } catch { db = null }
  if (!db) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const id = createHash('sha256').update(email).digest('hex').slice(0, 32)
  try {
    const ref = db.collection('betaTesters').doc(id)
    const antes = await ref.get()
    await ref.set({
      nome, email, ...extra, consentimento: true, atualizadoEm: FieldValue.serverTimestamp(),
      ...(antes.exists ? {} : { criadoEm: FieldValue.serverTimestamp(), estado: 'inscrito' }),
    }, { merge: true })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('api/beta', e)
    return NextResponse.json({ erro: 'servidor' }, { status: 500 })
  }
}
