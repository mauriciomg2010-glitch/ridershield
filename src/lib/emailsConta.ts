import { sendEmailVerification, sendPasswordResetEmail, type User } from 'firebase/auth'
import { auth } from '@/lib/firebase'

// Emails de conta: primeiro pelo ZIVO (modelo bonito, link zivoriders.com).
// Se o servidor não estiver configurado ou falhar, usa o envio normal do Firebase.

export async function enviarConfirmacaoEmail(u: User) {
  try {
    const token = await u.getIdToken()
    const r = await fetch('/api/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ tipo: 'verificar' }),
    })
    if (r.ok) return
  } catch {}
  auth.languageCode = 'pt'
  await sendEmailVerification(u)
}

export async function enviarSenhaNova(email: string) {
  try {
    const r = await fetch('/api/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo: 'senha', email }),
    })
    if (r.ok) return
    if (r.status === 404 || r.status === 400) {
      const j = await r.json().catch(() => ({}))
      if (j?.erro?.startsWith('auth/')) throw Object.assign(new Error(j.erro), { code: j.erro })
    }
  } catch (e: any) {
    if (e?.code) throw e
  }
  auth.languageCode = 'pt'
  await sendPasswordResetEmail(auth, email)
}
