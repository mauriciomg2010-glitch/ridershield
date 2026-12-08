// Mecânicos / resgates: só aparecem "online" para os riders se ligaram o botão no app
// e há menos de 12 h (se esquecerem ligado, o ZIVO desliga sozinho). Função pura → testada.
export const ONLINE_MAX_MS = 12 * 60 * 60_000

export function servicoOnline(s: { available?: boolean | null; availableSince?: number | null }, agora = Date.now()): boolean {
  if (s.available !== true) return false
  if (!s.availableSince) return true // ligados antes desta regra: valem até alguém desligar
  return agora - s.availableSince < ONLINE_MAX_MS
}

/** "há 5 min", "há 2 h" — desde quando está online */
export function onlineHa(since: number | null | undefined, agora = Date.now()): string {
  if (!since) return ''
  const m = Math.max(0, Math.round((agora - since) / 60000))
  return m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h`
}
