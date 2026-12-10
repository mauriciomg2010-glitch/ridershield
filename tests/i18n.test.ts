// tests/i18n.test.ts — o idioma escolhido tem de mudar o app inteiro.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { T, LANGUAGES, t } from '../src/lib/i18n'
import { AREAS } from '../src/lib/textos'

const ROOT = path.resolve(__dirname, '..')
// telas só do Maurício (admin) ficam em português por enquanto; páginas legais são EN + PT revistas à mão
const SO_ADMIN = /src\/(app\/painel-admin|components\/Admin|app\/privacidade|app\/termos|components\/Legal)\//

test('cada área tem os 9 idiomas com as mesmas chaves e sem texto vazio', () => {
  for (const [nome, d] of Object.entries(AREAS)) {
    const en = Object.keys((d as any).en).sort()
    for (const { code } of LANGUAGES) {
      const tr = (d as any)[code]
      assert.ok(tr, `${nome}: falta ${code}`)
      assert.deepEqual(Object.keys(tr).sort(), en, `${nome}.${code}: chaves diferentes do inglês`)
      for (const k of en) assert.ok(String(tr[k]).trim(), `${nome}.${k} vazio em ${code}`)
    }
  }
})

test('nenhum idioma (fora pt) ficou com o texto em português', () => {
  const erros: string[] = []
  for (const [nome, d] of Object.entries(AREAS)) {
    const pt = (d as any).pt, en = (d as any).en
    for (const { code } of LANGUAGES) {
      if (code === 'pt' || code === 'en') continue
      for (const k of Object.keys(en)) {
        const v = (d as any)[code][k]
        if (v === pt[k] && v !== en[k] && /\p{L}{4}/u.test(v)) erros.push(`${code} ${nome}.${k}: "${v}"`)
      }
    }
  }
  assert.deepEqual(erros, [])
})

test('as chaves usadas no código existem no dicionário', () => {
  const faltam: string[] = []
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name)
    return e.isDirectory() ? walk(p) : /\.(tsx?|mjs)$/.test(e.name) ? [p] : []
  })
  for (const f of walk(path.join(ROOT, 'src'))) {
    const src = fs.readFileSync(f, 'utf8')
    for (const m of src.matchAll(/\b(?:t|tx)\(\s*'([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)?)'/g)) {
      if (!(m[1] in T.en)) faltam.push(`${path.relative(ROOT, f)}: ${m[1]}`)
    }
  }
  assert.deepEqual(faltam, [])
})

test('substitui {valores}', () => {
  T.en['__teste'] = 'Hi {nome}, {n} new'
  assert.equal(t('es', '__teste', { nome: 'Ana', n: 2 }), 'Hi Ana, 2 new') // sem tradução → inglês
  delete T.en['__teste']
})

test('não há textos fixos (sem tradução) nas telas dos riders', () => {
  const json = execFileSync('node', [path.join(ROOT, 'scripts/i18n-audit.mjs'), '--json'], { encoding: 'utf8', maxBuffer: 50e6 })
  const r = (JSON.parse(json) as { file: string; achados: { line: number; txt: string }[] }[])
    .filter(f => !SO_ADMIN.test(f.file))
    .flatMap(f => f.achados.map(a => `${f.file}:${a.line} ${a.txt}`))
  assert.deepEqual(r, [])
})
