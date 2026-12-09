// src/contexts/AuthContext.tsx
'use client'
import { clearDiag } from '@/lib/diagnostics'
import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  User as FirebaseUser,
} from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { createUserProfile, getUserProfile, applyReferral, ensureReferralIndexed, validateReferralCode } from '@/lib/firestore'
import { enviarConfirmacaoEmail } from '@/lib/emailsConta'
import { gravarPerfilPublico } from '@/lib/perfis'
import { getPendingReferral, clearPendingReferral } from '@/lib/referralLink'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useStore } from '@/lib/store'
import { User } from '@/types'

interface AuthContextType {
  firebaseUser: FirebaseUser | null
  loading: boolean
  signUp: (email: string, password: string, name: string, referrerId?: string, referralCode?: string) => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  /** 08/12: entrar com a conta Google do telemóvel (email já vem confirmado — sem link) */
  signInWithGoogle: (codigoIndicacao?: string) => Promise<void>
  signOut: () => Promise<void>
}

// código de indicação escrito no registo antes de tocar em "Continuar com Google"
let codigoGoogle: string | null = null

/** Conta Google nova: cria o perfil ZIVO (nome e email do Google) e aplica a indicação, se houver. */
async function criarPerfilGoogle(fb: FirebaseUser) {
  const nome = (fb.displayName || fb.email?.split('@')[0] || 'Rider').trim()
  await createUserProfile(fb.uid, nome, fb.email ?? '')
  const codigo = (codigoGoogle || getPendingReferral() || '').trim().toUpperCase()
  codigoGoogle = null
  if (codigo) {
    try {
      const ref = await validateReferralCode(codigo)
      if (ref && ref !== fb.uid) await applyReferral(ref, fb.uid, nome, codigo)
    } catch (err) { console.error('[Referral Google] falhou:', err) }
    clearPendingReferral()
  }
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null)
  const [loading, setLoading] = useState(true)
  const setUser = useStore((s) => s.setUser)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser)
      if (fbUser) {
        // Check if account is disabled before allowing access
        try {
          const q = query(collection(db, 'users'), where('id', '==', fbUser.uid))
          const snap = await getDocs(q)
          if (!snap.empty) {
            const data = snap.docs[0].data()
            if (data.isDisabled || data.isDeleted) {
              await firebaseSignOut(auth)
              setUser(null)
              setLoading(false)
              alert('O teu acesso foi desativado.\nContacta o administrador para mais informações.')
              return
            }
          }
        } catch { /* non-blocking */ }
        let profile = await getUserProfile(fbUser.uid)
        // 08/12: primeira entrada com Google → cria o perfil aqui (um só sítio, sem corridas)
        if (!profile && fbUser.providerData.some(p => p.providerId === 'google.com')) {
          try { await criarPerfilGoogle(fbUser); profile = await getUserProfile(fbUser.uid) }
          catch (e) { console.error('[Auth] perfil Google não criado', e) }
        }
        setUser(profile)
        // perfil público (só o nome) para os grupos — o resto do perfil fica privado
        gravarPerfilPublico(fbUser.uid, profile?.name).catch(() => {})
        // Contas antigas: indexa o código para o link de indicação funcionar (não bloqueia)
        ensureReferralIndexed(fbUser.uid, (profile as any)?.referralCode).catch(() => {})
      } else {
        setUser(null)
      }
      setLoading(false)
    })
    return unsub
  }, [setUser])

  async function signUp(email: string, password: string, name: string, referrerId?: string, referralCode?: string) {
    const cred = await createUserWithEmailAndPassword(auth, email, password)
    const uid = cred.user.uid
    // verificação de email (evita contas falsas e reports fantasma) — não bloqueia o uso
    try { await enviarConfirmacaoEmail(cred.user) } catch (e) { console.warn('[Auth] verificação de email não enviada', e) }
    await createUserProfile(uid, name, email)
    if (referrerId && referralCode) {
      try {
        await applyReferral(referrerId, uid, name.trim(), referralCode)
      } catch (err) {
        console.error('[Referral] falhou:', err)
      }
    }
    const profile = await getUserProfile(uid)
    setUser(profile)
  }

  async function signIn(email: string, password: string) {
    await signInWithEmailAndPassword(auth, email, password)
  }

  // volta de um login por redirecionamento (quando o pop-up foi bloqueado): só mostra erros
  useEffect(() => { getRedirectResult(auth).catch((e) => console.warn('[Auth] Google redirect', e?.code)) }, [])

  async function signInWithGoogle(codigoIndicacao?: string) {
    codigoGoogle = codigoIndicacao?.trim() || null
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    auth.languageCode = 'pt'
    try {
      await signInWithPopup(auth, provider)
    } catch (e: any) {
      const c = String(e?.code || '')
      if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, provider)
        return
      }
      throw e
    }
  }

  async function signOut() {
    await firebaseSignOut(auth)
    setUser(null)
    // 09/12 (auditoria E05/S08): dados desta pessoa não ficam para a próxima conta neste aparelho
    try { clearDiag(); localStorage.removeItem('turnoActivo'); localStorage.removeItem('turnoInicio') } catch {}
  }

  return (
    <AuthContext.Provider value={{ firebaseUser, loading, signUp, signIn, signInWithGoogle, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
