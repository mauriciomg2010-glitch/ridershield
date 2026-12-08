// src/lib/lugaresSalvos.ts — Casa, Trabalho e Favoritos (08/12, pedido do Maurício: "como no
// Google Maps, apertar e ir direto para casa"). Ficam só no celular, como os Recentes
// (a política de privacidade já diz que o histórico de pesquisa não sai do aparelho).

export interface Lugar { id: string; name: string; address: string; lat: number; lng: number }
export type Atalho = 'casa' | 'trabalho'
interface Dados { casa?: Lugar; trabalho?: Lugar; favoritos: Lugar[] }

const KEY = 'zivo-lugares-v1'
export const MAX_FAVORITOS = 20

function valido(l: any): l is Lugar {
  return !!l && typeof l.name === 'string' && Number.isFinite(l.lat) && Number.isFinite(l.lng)
}

export function lerLugares(): Dados {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '{}') || {}
    return {
      casa: valido(d.casa) ? d.casa : undefined,
      trabalho: valido(d.trabalho) ? d.trabalho : undefined,
      favoritos: Array.isArray(d.favoritos) ? d.favoritos.filter(valido) : [],
    }
  } catch { return { favoritos: [] } }
}

function gravar(d: Dados) {
  try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* sem armazenamento */ }
}

export function definirAtalho(qual: Atalho, l: Lugar): Dados {
  const d = lerLugares(); d[qual] = { ...l }; gravar(d); return d
}

export function apagarAtalho(qual: Atalho): Dados {
  const d = lerLugares(); delete d[qual]; gravar(d); return d
}

/** Mesmo sítio = mesmo id ou a menos de ~30 m. */
export function mesmoLugar(a: Lugar, b: Lugar): boolean {
  if (a.id && a.id === b.id) return true
  return Math.abs(a.lat - b.lat) < 0.0003 && Math.abs(a.lng - b.lng) < 0.0004
}

export function eFavorito(l: Lugar): boolean {
  return lerLugares().favoritos.some(f => mesmoLugar(f, l))
}

/** Liga/desliga favorito; devolve os dados novos. */
export function alternarFavorito(l: Lugar): Dados {
  const d = lerLugares()
  const ja = d.favoritos.some(f => mesmoLugar(f, l))
  d.favoritos = ja ? d.favoritos.filter(f => !mesmoLugar(f, l)) : [{ ...l }, ...d.favoritos].slice(0, MAX_FAVORITOS)
  gravar(d)
  return d
}
