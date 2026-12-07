// N3: Eircodes guardados no telemóvel não voltam a ir à API
import { test } from 'node:test'
import assert from 'node:assert/strict'

const store: Record<string, string> = {}
;(globalThis as any).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => { store[k] = v },
}
let chamadas = 0
;(globalThis as any).fetch = async () => {
  chamadas++
  return { status: 200, ok: true, json: async () => ({ eircode: 'D08 X2Y3', lat: 53.34, lng: -6.28, label: 'Teste' }) }
}

test('Eircode encontrado fica guardado e a 2.ª pesquisa não chama a API', async () => {
  const { lookupEircode, normalizeEircode } = await import('../src/lib/eircode')
  const code = normalizeEircode('d08x2y3')!
  const r1 = await lookupEircode('d08x2y3')
  assert.equal(chamadas, 1)
  assert.ok(r1)
  const saved = JSON.parse(store['zivo-eircodes-v1'])
  assert.ok(saved[code] || saved['D08 X2Y3'])
  await lookupEircode('D08 X2Y3')
  assert.equal(chamadas, 1)
})
