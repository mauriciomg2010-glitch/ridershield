// src/lib/textos/def.ts — formato dos dicionários por área do app.
// Cada área tem um arquivo com os 9 idiomas; o TypeScript obriga a que todos tenham as mesmas chaves.
// Use {nome} para valores, ex.: chave 'geral.saldo' = 'Saldo {valor}' e no código passar { valor: '€3' }.
export type Lang = 'en' | 'pt' | 'es' | 'pl' | 'ro' | 'hi' | 'ar' | 'yo' | 'bn'

export type Area<K extends string> = { en: Record<K, string> } & Record<Exclude<Lang, 'en'>, Record<K, string>>

/** Define os textos de uma área: o inglês dá as chaves, os outros 8 idiomas têm de ter exatamente as mesmas. */
export function area<K extends string>(d: Area<K>): Area<K> { return d }
