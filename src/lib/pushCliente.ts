// Push no celular (Firebase Cloud Messaging) — para o mecânico receber o chamado
// mesmo com o ZIVO fechado. Usa o nosso service worker (public/sw.js).
import { getMessaging, getToken } from 'firebase/messaging'
import { doc, setDoc, serverTimestamp } from 'firebase/firestore'
import app, { db } from '@/lib/firebase'

// chave pública do Firebase → Cloud Messaging → Certificados push da Web (não é segredo)
export const VAPID = (process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ?? '').trim()
  || 'BENYKcddRHN3EcQrqDSqqMDU6pKQUWI4j81PBjpRj60fvsTS5175yasEj4PD8vKBUoeSfT13wDQcRRJFtwN_cFQ'

export function pushSuportado(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window
}

export function pushAtivo(): boolean {
  return pushSuportado() && Notification.permission === 'granted'
}

/** Pede permissão, gera o token e grava em users/{uid}/pushTokens. Devolve uma mensagem para o toast. */
export async function ativarPush(uid: string): Promise<{ ok: boolean; msg: string }> {
  if (!pushSuportado()) return { ok: false, msg: 'Este celular/navegador não aceita notificações. No iPhone: adicione o ZIVO à tela inicial.' }
  if (!VAPID) return { ok: false, msg: 'Alertas ainda não configurados no servidor.' }
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return { ok: false, msg: 'Permita as notificações do ZIVO nas definições do celular.' }
  try {
    const reg = await navigator.serviceWorker.ready
    const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg })
    if (!token) return { ok: false, msg: 'Não deu para ativar. Tente de novo.' }
    const id = token.slice(-40).replace(/[^A-Za-z0-9_-]/g, '_')
    await setDoc(doc(db, 'users', uid, 'pushTokens', id), {
      token, active: true, plataforma: navigator.userAgent.slice(0, 120), atualizadoEm: serverTimestamp(),
    }, { merge: true })
    try { localStorage.setItem('zivo-push-ok', '1') } catch {}
    return { ok: true, msg: '🔔 Alertas ativados neste celular' }
  } catch (e: any) {
    console.warn('[push]', e)
    return { ok: false, msg: 'Não deu para ativar os alertas: ' + (e?.code ?? e?.message ?? 'erro') }
  }
}

/** Notificação local (app aberto mas em segundo plano / tela apagada). */
export async function notificarLocal(titulo: string, corpo: string, url = '/') {
  try {
    if (!pushAtivo()) return
    const reg = await navigator.serviceWorker.ready
    await reg.showNotification(titulo, {
      body: corpo, icon: '/icons/v2/zivo-192.png', badge: '/icons/v2/zivo-96.png',
      tag: 'zivo-socorro', requireInteraction: true, data: { url },
      // @ts-expect-error vibrate existe nas notificações do Android
      vibrate: [500, 200, 500, 200, 500], renotify: true,
    })
  } catch {}
}
