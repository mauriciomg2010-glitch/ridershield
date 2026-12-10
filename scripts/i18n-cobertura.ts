// scripts/i18n-cobertura.ts — quantas chaves de cada idioma ainda estão em inglês (iguais ao base)
import { T, LANGUAGES } from '../src/lib/i18n'
const en = T.en
const chaves = Object.keys(en)
for (const { code } of LANGUAGES) {
  if (code === 'en') continue
  const iguais = chaves.filter(k => T[code][k] === en[k] && /\p{L}{3}/u.test(en[k]))
  console.log(code, 'traduzidas', chaves.length - iguais.length, '/', chaves.length, iguais.length ? '· em inglês: ' + iguais.slice(0, 12).join(', ') + (iguais.length > 12 ? '…' : '') : '')
}
