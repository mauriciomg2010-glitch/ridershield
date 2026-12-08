// País onde o rider está (pelo GPS), para as pesquisas de morada procurarem no país certo
// (antes: sempre Irlanda). Guardado no celular; só volta a perguntar ao Mapbox se o rider
// se mexer mais de ~50 km. Sem GPS → Irlanda.
const CHAVE = 'zivo-pais-v1'
const PADRAO = 'ie'

type Cache = { code: string; lat: number; lng: number }

function ler(): Cache | null {
  try { const c = JSON.parse(localStorage.getItem(CHAVE) || 'null'); return c && typeof c.code === 'string' ? c : null } catch { return null }
}

/** código do país em minúsculas (ie, br, it…) — síncrono, para montar o URL da pesquisa */
export function paisAtual(): string {
  if (typeof window === 'undefined') return PADRAO
  return ler()?.code || PADRAO
}

/** distância aproximada em km (suficiente para "mudou de região") */
function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), y = b.lat - a.lat
  return Math.sqrt(x * x + y * y) * 111
}

let aPerguntar = false
export async function atualizarPais(lat: number, lng: number): Promise<string> {
  const c = ler()
  if (c && km(c, { lat, lng }) < 50) return c.code
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  if (!token || aPerguntar) return c?.code || PADRAO
  aPerguntar = true
  try {
    const r = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=country&limit=1&access_token=${token}`)
    const f = (await r.json()).features?.[0]
    const code = String(f?.properties?.short_code ?? '').toLowerCase().slice(0, 2)
    if (code) { try { localStorage.setItem(CHAVE, JSON.stringify({ code, lat, lng })) } catch {} ; return code }
  } catch {} finally { aPerguntar = false }
  return c?.code || PADRAO
}

/** idioma das pesquisas: o do celular quando o Mapbox o conhece, senão português */
export function idiomaPesquisa(): string {
  if (typeof navigator === 'undefined') return 'pt'
  const l = (navigator.language || 'pt').slice(0, 2).toLowerCase()
  return ['pt', 'en', 'it', 'es', 'fr', 'de'].includes(l) ? l : 'pt'
}
