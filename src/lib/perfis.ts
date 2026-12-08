// Perfil público (só o nome) em perfis/{uid}: é o que os outros riders podem ler (nomes nos grupos).
// O documento users/{uid} (email, contatos de emergência, PRO…) fica visível só ao dono e ao admin.
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'

export async function gravarPerfilPublico(uid: string, nome: string | undefined | null) {
  const n = (nome ?? '').trim().slice(0, 60)
  if (!uid || !n) return
  await setDoc(doc(db, 'perfis', uid), { nome: n, atualizadoEm: serverTimestamp() }, { merge: true })
}

export async function lerNomePublico(uid: string): Promise<string | null> {
  try {
    const d = await getDoc(doc(db, 'perfis', uid))
    const n = d.exists() ? (d.data().nome as string) : ''
    return n || null
  } catch { return null }
}
