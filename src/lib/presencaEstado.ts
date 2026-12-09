// 09/12: regras puras do "online agora" (sem Firebase, para testar)
export const PRESENCA_INTERVALO_MS = 60_000
/** Sem sinal há mais do que isto = já não conta como online (o celular pode ter fechado o app sem avisar). */
export const PRESENCA_ONLINE_MS = 150_000

export type Plataforma = 'android-app' | 'iphone' | 'android-web' | 'web'

export function detetarPlataforma(): Plataforma {
  if (typeof window === 'undefined') return 'web'
  const ua = navigator.userAgent || ''
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone
  if (/android/i.test(ua)) return document.referrer.startsWith('android-app://') || standalone ? 'android-app' : 'android-web'
  if (/iphone|ipad|ipod/i.test(ua)) return 'iphone'
  return 'web'
}

export const NOME_PLATAFORMA: Record<string, string> = {
  'android-app': '🤖 App Android',
  'android-web': '🤖 Android (navegador)',
  iphone: '🍎 iPhone',
  web: '💻 Computador',
}

/** Online = app aberto e último sinal recente. */
export function estaOnline(p: { ativo?: boolean; em?: Date | null } | null | undefined, agora = Date.now()): boolean {
  if (!p?.ativo || !p.em) return false
  return agora - p.em.getTime() <= PRESENCA_ONLINE_MS
}

