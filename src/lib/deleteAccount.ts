// src/lib/deleteAccount.ts
// Exclusão de conta feita pelo próprio utilizador (exigência da Google Play e do GDPR).
// Não depende de Cloud Functions: confirma quem é (o Firebase exige login recente) — senha ou
// Google, conforme a conta —, apaga os dados pessoais e por fim a conta de acesso.
// 09/12 (auditoria S08): antes pedia sempre senha (quem entrou com Google não conseguia excluir)
// e apagava a conta mesmo se o perfil não tivesse sido apagado.
import { EmailAuthProvider, GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, deleteUser, User } from 'firebase/auth'
import {
  collection, getDocs, getDoc, doc, query, where, deleteDoc, updateDoc, arrayRemove,
} from 'firebase/firestore'
import { ref, remove } from 'firebase/database'
import { auth, db, rtdb } from './firebase'

export type DeleteStep = 'auth' | 'groups' | 'reports' | 'profile' | 'account'

/** Cada passo de limpeza é independente: um erro num não impede os outros nem a exclusão. */
async function tryStep(label: string, fn: () => Promise<unknown>) {
  try { await fn() } catch (e) { console.warn(`[deleteAccount] ${label} falhou:`, e) }
}

/** Como esta conta confirma quem é: com senha (email) ou com o Google. */
export function modoConfirmacao(user: User | null = auth.currentUser): 'senha' | 'google' {
  const ps = user?.providerData.map(p => p.providerId) ?? []
  return ps.includes('password') ? 'senha' : ps.includes('google.com') ? 'google' : 'senha'
}

export async function deleteOwnAccount(password: string, onStep?: (s: DeleteStep) => void): Promise<void> {
  const user = auth.currentUser
  if (!user) throw new Error('Sessão expirada. Entre outra vez e tente de novo.')
  const uid = user.uid

  // 1) Confirma quem é ANTES de apagar qualquer coisa (evita exclusão pela metade)
  onStep?.('auth')
  if (modoConfirmacao(user) === 'google') {
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      await reauthenticateWithPopup(user, provider)
    } catch (e: any) {
      const c = e?.code ?? ''
      if (c.includes('user-mismatch')) throw new Error('Escolha a mesma conta Google com que entrou no ZIVO.')
      if (c.includes('popup-blocked')) throw new Error('O celular bloqueou a janela do Google. Permita pop-ups e tente de novo.')
      if (c.includes('popup-closed') || c.includes('cancelled')) throw new Error('Confirmação com o Google cancelada.')
      throw new Error('Não foi possível confirmar com o Google. Verifique a internet.')
    }
  } else {
    if (!user.email) throw new Error('Conta sem email. Fale com o suporte: zivo.app.ie@gmail.com')
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password))
    } catch (e: any) {
      const c = e?.code ?? ''
      if (c.includes('wrong-password') || c.includes('invalid-credential')) throw new Error('Senha incorreta.')
      if (c.includes('too-many-requests')) throw new Error('Muitas tentativas. Espere uns minutos.')
      throw new Error('Não foi possível confirmar a senha. Verifique a internet.')
    }
  }

  // 2) Sai dos grupos e apaga a localização partilhada
  onStep?.('groups')
  await tryStep('grupos', async () => {
    const snap = await getDocs(query(collection(db, 'groups'), where('members', 'array-contains', uid)))
    await Promise.all(snap.docs.map(async g => {
      const members: string[] = g.data().members ?? []
      if (members.length <= 1) {
        await deleteDoc(g.ref)                       // era o único membro: apaga o grupo
      } else {
        await updateDoc(g.ref, { members: arrayRemove(uid), memberCount: members.length - 1 })
      }
      await remove(ref(rtdb, `groupLocations/${g.id}/${uid}`)).catch(() => {})
    }))
  })
  await tryStep('presença', () => remove(ref(rtdb, `riderPresence/${uid}`)))

  // 3) Reports ficam no mapa (são dados da comunidade), mas sem nome nem ligação à pessoa
  onStep?.('reports')
  await tryStep('reports', async () => {
    const snap = await getDocs(query(collection(db, 'incidents'), where('userId', '==', uid)))
    await Promise.all(snap.docs.map(d => updateDoc(d.ref, { userName: 'Rider', userAnonymized: true })))
  })

  // 4) Perfil, código de indicação e tokens de notificação
  onStep?.('profile')
  await tryStep('tokens', async () => {
    const snap = await getDocs(collection(db, 'users', uid, 'pushTokens'))
    await Promise.all(snap.docs.map(d => deleteDoc(d.ref)))
  })
  await tryStep('nome público', () => deleteDoc(doc(db, 'perfis', uid)))
  // o perfil (email, contatos de emergência) TEM de sair: se falhar, a conta fica e o rider tenta de novo
  try {
    const direct = await getDoc(doc(db, 'users', uid))
    const code = direct.exists() ? (direct.data() as any).referralCode : undefined
    if (code) await deleteDoc(doc(db, 'referralCodes', code)).catch(() => {})
    if (direct.exists()) await deleteDoc(direct.ref)
    const legacy = await getDocs(query(collection(db, 'users'), where('id', '==', uid)))
    await Promise.all(legacy.docs.map(d => deleteDoc(d.ref)))
  } catch (e) {
    console.warn('[deleteAccount] perfil falhou:', e)
    throw new Error('Não consegui apagar o seu perfil (sem internet?). Nada foi perdido: tente de novo.')
  }
  try { localStorage.clear() } catch {}   // inclui ganhos, diagnóstico e preferências deste aparelho

  // 5) Por último a conta de acesso
  onStep?.('account')
  await deleteUser(user)
}
