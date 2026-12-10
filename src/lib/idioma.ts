// src/lib/idioma.ts — idioma atual fora dos componentes (toasts em src/lib, mensagens de erro, voz).
// O LangProvider mantém este valor em dia; nos componentes use useLang().t.
import { Lang, t as traduzir } from '@/lib/i18n'

let atual: Lang = 'en'
export function setIdiomaAtual(l: Lang) { atual = l }
export function idiomaAtual(): Lang { return atual }
/** Tradução com o idioma atual (para código fora do React). */
export function tx(key: string, vars?: Record<string, string | number>): string { return traduzir(atual, key, vars) }
