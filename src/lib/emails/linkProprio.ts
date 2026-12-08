const SITE = 'https://zivoriders.com'

// Troca o link do Firebase pelo nosso: zivoriders.com/acao?mode=…&oobCode=…
export function linkProprio(linkFirebase: string) {
  const u = new URL(linkFirebase)
  const p = new URLSearchParams()
  for (const k of ['mode', 'oobCode', 'lang']) {
    const v = u.searchParams.get(k)
    if (v) p.set(k, v)
  }
  return `${SITE}/acao?${p.toString()}`
}

