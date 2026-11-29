// Preferência "voz desligada" guardada no aparelho: vale para todas as navegações e também
// para os avisos fora da navegação. Com a voz desligada o ZIVO não usa o áudio do telemóvel,
// para não interromper o WhatsApp/Spotify.
const KEY = 'zivo-voz-mudo'

export function isVoiceMuted(): boolean {
  try { return typeof window !== 'undefined' && localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setVoiceMuted(v: boolean) {
  try { localStorage.setItem(KEY, v ? '1' : '0') } catch {}
}
