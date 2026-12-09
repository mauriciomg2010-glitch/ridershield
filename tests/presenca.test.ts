// "Online agora" no Painel Admin (09/12)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estaOnline, PRESENCA_ONLINE_MS, PRESENCA_INTERVALO_MS } from '../src/lib/presencaEstado'

test('online = app aberto e sinal recente', () => {
  const agora = 1_000_000_000
  assert.equal(estaOnline({ ativo: true, em: new Date(agora - 30_000) }, agora), true)
  assert.equal(estaOnline({ ativo: true, em: new Date(agora - PRESENCA_ONLINE_MS - 1) }, agora), false) // celular fechou sem avisar
  assert.equal(estaOnline({ ativo: false, em: new Date(agora - 1000) }, agora), false) // foi para segundo plano
  assert.equal(estaOnline({ ativo: true, em: null }, agora), false)
  assert.equal(estaOnline(null, agora), false)
})

test('a janela de online aguenta um sinal atrasado', () => {
  assert.ok(PRESENCA_ONLINE_MS >= 2 * PRESENCA_INTERVALO_MS)
})
