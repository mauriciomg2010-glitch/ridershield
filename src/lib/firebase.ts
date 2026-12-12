// src/lib/firebase.ts
import { initializeApp, getApps, getApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import { getDatabase } from 'firebase/database'

/** Domínios do ZIVO com proxy de login (/__/auth). */
export const DOMINIOS_PROPRIOS = ['zivoriders.com']

const firebaseConfig = {
  apiKey:            (process.env.NEXT_PUBLIC_FIREBASE_API_KEY             ?? '').trim(),
  // 08/12: no domínio próprio o login Google passa pelo próprio zivoriders.com (proxy /__/auth no
  // next.config). Noutros endereços (ridershield.vercel.app, app Android) fica o do Firebase.
  authDomain:        (typeof window !== 'undefined' && DOMINIOS_PROPRIOS.includes(window.location.hostname))
                       ? window.location.hostname
                       : (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '').trim(),
  projectId:         (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID          ?? '').trim(),
  storageBucket:     (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET      ?? '').trim(),
  messagingSenderId: (process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
  appId:             (process.env.NEXT_PUBLIC_FIREBASE_APP_ID              ?? '').trim(),
  databaseURL:       (process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL        ?? '').trim(),
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp()

// App Check (12/12): só liga se existir a chave pública do reCAPTCHA. Em modo monitor no console
// do Firebase não bloqueia ninguém; só mede quantos pedidos vêm do app verdadeiro.
if (typeof window !== 'undefined' && getApps().length > 0) {
  const siteKey = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ?? '').trim()
  if (siteKey && !(window as unknown as { __zivoAppCheck?: boolean }).__zivoAppCheck) {
    try {
      ;(window as unknown as { __zivoAppCheck?: boolean }).__zivoAppCheck = true
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true })
    } catch { /* App Check nunca pode impedir o app de abrir */ }
  }
}

export const auth = getAuth(app)
export const db = getFirestore(app)
export const rtdb = getDatabase(app)
export default app
