import 'server-only'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

// Firebase Admin no servidor (chave em FIREBASE_SERVICE_ACCOUNT no Vercel). Nunca importar no cliente.
function iniciar(): boolean {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) return false
  if (!getApps().length) {
    // aceita o JSON colado com espaços/aspas a mais, ou com \\n literais na chave
    let txt = raw.trim()
    if ((txt.startsWith("'") && txt.endsWith("'")) || (txt.startsWith('"') && txt.endsWith('"') && !txt.startsWith('"{'))) txt = txt.slice(1, -1)
    if (txt.startsWith('"{')) txt = JSON.parse(txt)
    const conta = JSON.parse(txt)
    if (typeof conta.private_key === 'string') conta.private_key = conta.private_key.replace(/\\n/g, '\n')
    initializeApp({ credential: cert(conta) })
  }
  return true
}

export function adminAuth() { return iniciar() ? getAuth() : null }
export function adminDb() { return iniciar() ? getFirestore() : null }
