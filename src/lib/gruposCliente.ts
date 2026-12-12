import { auth } from '@/lib/firebase'

// Cliente do /api/grupo (12/12): entrar com código e manter a lista de membros do Realtime em dia.
async function chamar(corpo: object): Promise<{ ok: boolean; status: number; dados: any }> {
  const u = auth.currentUser
  if (!u) return { ok: false, status: 401, dados: { erro: 'sem-sessao' } }
  const token = await u.getIdToken()
  const r = await fetch('/api/grupo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo),
  })
  return { ok: r.ok, status: r.status, dados: await r.json().catch(() => ({})) }
}

/** Copia os membros do Firestore para o Realtime (só o servidor escreve). Nunca lança erro. */
export async function sincronizarGrupos(ids: string[]): Promise<boolean> {
  if (!ids.length) return true
  try { return (await chamar({ acao: 'sincronizar', grupos: ids.slice(0, 20) })).ok } catch { return false }
}

export async function entrarComCodigo(codigo: string) {
  return chamar({ acao: 'entrar', codigo })
}

// sincroniza cada grupo quando a lista de membros muda (ou na 1.ª vez nesta sessão)
const ultimo = new Map<string, string>()
export function sincronizarSeMudou(grupos: Array<{ id: string; members: string[] }>) {
  const mudou = grupos.filter(g => {
    const k = [...(g.members ?? [])].sort().join(',')
    if (ultimo.get(g.id) === k) return false
    ultimo.set(g.id, k); return true
  }).map(g => g.id)
  if (mudou.length) sincronizarGrupos(mudou).then(ok => { if (!ok) mudou.forEach(id => ultimo.delete(id)) })
}
