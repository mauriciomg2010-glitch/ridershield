import { diag } from '@/lib/diagnostics'

declare global {
  interface Window { __audioCtx?: AudioContext }
}

// 09/12 (teste do Maurício, laptop → iPhone): o iPhone que recebia o SOS ficava calado; o alarme
// ficava "na fila" (Web Audio suspenso) e disparava mais tarde no 1.º toque — inclusive ao tocar
// em EMERGENCY no próprio iPhone. Agora: a sirene começa com 0,6 s de silêncio e o desbloqueio toca
// ESSE MESMO som (sem trocar o src, que podia perder a autorização do iPhone); se ainda assim o
// iPhone recusar, o alarme fica pendente e toca no próximo toque na tela, enquanto o SOS durar.
const SILENCIO_INICIAL_S = 0.6

// ── Alarme por <audio> (iPhone) ─────────────────────────────────────────────
// No iPhone o Web Audio fica MUDO com o botão de silêncio ligado e só toca depois de um toque
// no ecrã. Um elemento <audio> desbloqueado no 1º toque do utilizador toca mesmo com o silêncio
// ligado e pode voltar a tocar mais tarde sem novo toque. Gera-se o som (WAV) no próprio aparelho.
let sosAudio: HTMLAudioElement | null = null
let audioUnlocked = false

let sirenUrl: string | null = null
const sirenSrc = () => (sirenUrl ??= sirenWavUrl())

function sirenWavUrl(): string {
  const rate = 16000, secs = 4.5 + SILENCIO_INICIAL_S, n = Math.floor(rate * secs)
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
  const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) }
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  w(36, 'data'); v.setUint32(40, n * 2, true)
  // mesmo padrão do Web Audio: 3 curtos (880 Hz), 3 longos (660 Hz), 3 curtos
  const bips: [number, number, number][] = [
    [0, 0.15, 880], [0.25, 0.15, 880], [0.5, 0.15, 880],
    [0.95, 0.45, 660], [1.5, 0.45, 660], [2.05, 0.45, 660],
    [2.7, 0.15, 880], [2.95, 0.15, 880], [3.2, 0.15, 880],
  ]
  for (let i = 0; i < n; i++) {
    const t = i / rate - SILENCIO_INICIAL_S
    let val = 0
    for (const [st, du, f] of bips) {
      if (t >= st && t < st + du) {
        const env = Math.min(1, (t - st) / 0.01, (st + du - t) / 0.01)
        val = (Math.sin(2 * Math.PI * f * t) >= 0 ? 1 : -1) * 0.55 * env   // onda quadrada
        break
      }
    }
    v.setInt16(44 + i * 2, Math.round(val * 32767), true)
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
}

// 13/12: o desbloqueio usa um WAV SILENCIOSO (0,4 s de zeros) em vez da sirene — no iPhone o play() da
// sirene demorava a resolver e ouviam-se bipes ao tocar na tela depois do painel/ao abrir o app.
let silentUrl: string | null = null
function silentWavUrl(): string {
  if (silentUrl) return silentUrl
  const rate = 8000, n = rate * 0.4
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
  const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) }
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  w(36, 'data'); v.setUint32(40, n * 2, true)
  return (silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })))
}
let sirenLoaded = false
function carregarSirene(a: HTMLAudioElement) {
  if (sirenLoaded) return
  a.src = sirenSrc(); a.loop = true; a.load(); sirenLoaded = true
}

function getSosAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null
  if (!sosAudio) {
    try {
      sosAudio = new Audio(silentWavUrl())
      sosAudio.loop = false
      sosAudio.preload = 'auto'
      ;(sosAudio as any).playsInline = true
    } catch { sosAudio = null }
  }
  return sosAudio
}

/** Desbloqueia o som no 1º toque/clique em qualquer parte do app (exigência do iPhone/Chrome). */
export function installAudioUnlock() {
  if (typeof window === 'undefined' || (window as any).__zivoAudioUnlock) return
  ;(window as any).__zivoAudioUnlock = true
  const unlock = () => {
    // alarme à espera de um toque (o iPhone recusou tocar sozinho): este toque liga-o já
    if (alarmePendente) { alarmePendente = false; avisarBloqueio(false); tocarHtml(true); return }
    const a = getSosAudio()
    if (a && !audioUnlocked && !isEmergencySoundPlaying()) {
      // toca a própria sirene e pára logo (ainda no silêncio inicial): fica autorizada sem se ouvir nada
      // 13/12: no iPhone ouvia-se 1 bipe ao abrir o app (o desbloqueio tocava a sirene por um instante):
      // desbloqueia com o elemento SILENCIADO (muted) e só "desmuta" depois de parar
      a.currentTime = 0
      a.muted = true
      a.play().then(() => {
        a.pause(); a.currentTime = 0; a.muted = false
        audioUnlocked = true
        diag('som', { fase: 'desbloqueado' })
        window.removeEventListener('pointerdown', unlock, true)
        window.removeEventListener('touchend', unlock, true)
      }).catch((e) => { a.muted = false; diag('som', { fase: 'desbloqueio-falhou', erro: String(e?.name ?? e) }) })
    }
    // NÃO criar/retomar o AudioContext aqui: um contexto ativo fica com o "foco de áudio" do
    // telemóvel e pausa o WhatsApp/Spotify sempre que o rider toca no ecrã. Só se cria no alarme.
  }
  ;(window as any).__zivoUnlockFn = unlock
  window.addEventListener('pointerdown', unlock, true)
  window.addEventListener('touchend', unlock, true)
}

// alarme que o iPhone não deixou tocar sozinho → toca no próximo toque na tela
let alarmePendente = false
const ouvintesBloqueio = new Set<(b: boolean) => void>()
function avisarBloqueio(b: boolean) { ouvintesBloqueio.forEach(f => { try { f(b) } catch {} }) }
/** A tela pode mostrar "toque para ouvir o alarme" enquanto o som estiver bloqueado. */
export function onSomBloqueado(f: (bloqueado: boolean) => void) { ouvintesBloqueio.add(f); f(alarmePendente); return () => { ouvintesBloqueio.delete(f) } }
function esperarToque() {
  alarmePendente = true
  avisarBloqueio(true)
  const f = (window as any).__zivoUnlockFn
  if (f) { window.addEventListener('pointerdown', f, true); window.addEventListener('touchend', f, true) }
}

if (typeof window !== 'undefined') installAudioUnlock()

let soundInterval: ReturnType<typeof setInterval> | null = null
let soundTimeout: ReturnType<typeof setTimeout> | null = null
// osciladores agendados — para conseguir parar o som na hora sem suspender o AudioContext
const liveNodes = new Set<OscillatorNode>()
// alarme toca no máximo 2 minutos se ninguém parar
const MAX_ALARM_MS = 2 * 60 * 1000

// Depois de cada som, o contexto é SUSPENSO para devolver o áudio às outras apps
// (WhatsApp, Spotify). Só se suspende quando já não há nenhum bip agendado.
let idleTimer: ReturnType<typeof setTimeout> | null = null
function suspendWhenIdle(delayMs = 1500) {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = null
    const ctx = typeof window !== 'undefined' ? window.__audioCtx : undefined
    if (!ctx || ctx.state !== 'running') return
    if (soundInterval || liveNodes.size > 0) { suspendWhenIdle(delayMs); return }
    ctx.suspend().catch(() => {})
  }, delayMs)
}

function getCtx(): AudioContext | null {
  try {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null }
    if (!window.__audioCtx || window.__audioCtx.state === 'closed') {
      const AC = window.AudioContext || (window as any).webkitAudioContext
      if (!AC) return null
      window.__audioCtx = new AC()
    }
    if (window.__audioCtx.state === 'suspended') {
      window.__audioCtx.resume()
    }
    return window.__audioCtx
  } catch {
    return null
  }
}

export function initAudioContext() {
  getCtx()
}

function beep(ctx: AudioContext, freq: number, start: number, duration: number, volume = 0.4) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.type = 'square'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(volume, start + 0.01)
  gain.gain.setValueAtTime(volume, start + duration - 0.01)
  gain.gain.linearRampToValueAtTime(0, start + duration)
  osc.start(start)
  osc.stop(start + duration + 0.05)
  liveNodes.add(osc)
  osc.onended = () => { liveNodes.delete(osc); if (liveNodes.size === 0 && !soundInterval) suspendWhenIdle() }
}

function playCycle() {
  const ctx = getCtx()
  if (!ctx) return
  try {
    const t = ctx.currentTime
    // SOS: 3 short, 3 long, 3 short
    beep(ctx, 880, t + 0.0,  0.15)
    beep(ctx, 880, t + 0.25, 0.15)
    beep(ctx, 880, t + 0.50, 0.15)
    beep(ctx, 660, t + 0.95, 0.45)
    beep(ctx, 660, t + 1.50, 0.45)
    beep(ctx, 660, t + 2.05, 0.45)
    beep(ctx, 880, t + 2.70, 0.15)
    beep(ctx, 880, t + 2.95, 0.15)
    beep(ctx, 880, t + 3.20, 0.15)
  } catch (e) {
    console.warn('[Sound] Playback failed:', e)
  }
}

let htmlPlaying = false

function tocarHtml(porToque = false) {
  const a = getSosAudio()
  if (!a) { playWebAudio(); return }
  carregarSirene(a)
  a.loop = true
  a.currentTime = 0
  a.muted = false
  a.play().then(() => {
    htmlPlaying = true
    diag('som', { fase: 'alarme-a-tocar', porToque })
    if (soundTimeout) clearTimeout(soundTimeout)
    soundTimeout = setTimeout(stopEmergencySound, MAX_ALARM_MS)
  }).catch((e) => {
    const nome = String(e?.name ?? e)
    diag('som', { fase: 'alarme-recusado', erro: nome, desbloqueado: audioUnlocked })
    // bloqueio do navegador (sem toque na tela): espera o próximo toque — não deixa nada "na fila"
    if (nome === 'NotAllowedError') esperarToque()
    else playWebAudio()
  })
}

export function playEmergencySound() {
  diag('som', { fase: 'origem-sirene', pilha: String(new Error().stack ?? '').split('\n').slice(2, 4).join(' | ').slice(0, 220) })
  if (soundInterval || htmlPlaying) return
  // 1º o <audio> (funciona no iPhone em modo silêncio); Web Audio só se o <audio> não existir/avariar
  tocarHtml()
}

function playWebAudio() {
  if (soundInterval) return
  const ctx = getCtx()
  // se o contexto ainda estiver retomando, espera ele ficar ativo antes de agendar os bipes
  if (ctx && ctx.state !== 'running') ctx.resume().then(playCycle).catch(() => {})
  else playCycle()
  soundInterval = setInterval(playCycle, 4500)
  soundTimeout = setTimeout(stopEmergencySound, MAX_ALARM_MS)
}

export function isEmergencySoundPlaying() {
  return soundInterval !== null || htmlPlaying
}

export async function ensureAudioUnlocked() {
  getCtx()
  if (window.__audioCtx?.state === 'suspended') {
    await window.__audioCtx.resume()
  }
}

// BUG CORRIGIDO: antes esta função SUSPENDIA o AudioContext. Como o alarme chamava
// stop() logo antes de play(), o contexto era suspenso por cima dos bipes recém-agendados
// e o som não tocava. Agora só interrompe os bipes; o contexto continua ativo.
export function stopEmergencySound() {
  if (alarmePendente) { alarmePendente = false; avisarBloqueio(false) }
  if (sosAudio) { try { sosAudio.pause(); sosAudio.currentTime = 0 } catch {} }
  htmlPlaying = false
  if (soundInterval) {
    clearInterval(soundInterval)
    soundInterval = null
  }
  if (soundTimeout) {
    clearTimeout(soundTimeout)
    soundTimeout = null
  }
  liveNodes.forEach(o => { try { o.stop() } catch {} })
  liveNodes.clear()
  suspendWhenIdle(300)
  try { navigator.vibrate?.(0) } catch {}
}

export function playEmergencyConfirmSound() {
  try {
    const ctx = getCtx()
    if (!ctx) return
    const play = () => {
      const t = ctx.currentTime
      beep(ctx, 1000, t + 0.0,  0.1)
      beep(ctx, 1000, t + 0.15, 0.1)
      beep(ctx, 1000, t + 0.30, 0.3)
    }
    if (ctx.state !== 'running') ctx.resume().then(play).catch(() => {})
    else play()
  } catch {}
}

export function vibrateEmergency() {
  if ('vibrate' in navigator) {
    navigator.vibrate([
      200, 100, 200, 100, 200, 300,
      500, 100, 500, 100, 500, 300,
      200, 100, 200, 100, 200,
    ])
  }
}
