import { auth } from '@/lib/firebase'

// Cliente do /api/resgate. O rider nunca lê a coleção: só recebe o código e o estado.
async function chamar(corpo: object): Promise<{ ok: boolean; status: number; dados: any }> {
  const u = auth.currentUser
  if (!u) return { ok: false, status: 401, dados: { erro: 'sem-sessao' } }
  const token = await u.getIdToken()
  const r = await fetch('/api/resgate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo),
  })
  return { ok: r.ok, status: r.status, dados: await r.json().catch(() => ({})) }
}

export async function gerarResgate(partnerId: string, aqui: { lat: number; lng: number } | null) {
  const r = await chamar({ acao: 'gerar', partnerId, lat: aqui?.lat, lng: aqui?.lng })
  return r.ok ? (r.dados as { id: string; codigo: string; status: string }) : null
}

export async function confirmarResgate(id: string, pin: string, valor?: string) {
  const r = await chamar({ acao: 'confirmar', id, pin, valor })
  if (r.ok) return { ok: true as const }
  const e = r.dados?.erro as string
  const msg = e === 'pin-errado' ? 'PIN errado. Tente de novo.'
    : e === 'bloqueado' ? 'Muitas tentativas. Gere um código novo mais tarde.'
    : e === 'sem-pin' ? 'Este restaurante ainda não tem PIN. Fale com o ZIVO.'
    : e === 'pin-formato' ? 'O PIN tem 4 números.'
    : 'Não deu para confirmar. Verifique a internet.'
  return { ok: false as const, msg }
}

export async function confirmarTag(token: string, aqui: { lat: number; lng: number } | null) {
  const r = await chamar({ acao: 'tag', token, lat: aqui?.lat, lng: aqui?.lng })
  return { ok: r.ok, status: r.status, dados: r.dados as { status?: string; erro?: string; codigo?: string; partnerName?: string; emoji?: string; oferta?: string; distM?: number | null } }
}
