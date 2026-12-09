// 09/12 (Maurício): saber quem está com o ZIVO aberto agora.
// Cada aparelho grava no próprio perfil (users/{doc}.presenca) a cada 60 s enquanto a tela está visível,
// e marca ativo:false ao ir para segundo plano. Só o admin lê os perfis de todos (regras da fase 1),
// por isso não foi preciso mudar regras do Firebase. Sem localização: só "aberto/fechado", hora e aparelho.
import { doc, updateDoc, getDocs, query, collection, where, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'

import { PRESENCA_INTERVALO_MS, detetarPlataforma } from './presencaEstado'
export * from './presencaEstado'

/** Começa a enviar a presença deste aparelho. Devolve a função que para. */
export function iniciarPresenca(uid: string, navegando: () => boolean): () => void {
  let ref: ReturnType<typeof doc> | null = doc(db, 'users', uid)
  let parado = false
  let timer: ReturnType<typeof setInterval> | null = null
  const plataforma = detetarPlataforma()

  const gravar = async (ativo: boolean) => {
    if (parado && ativo) return
    const dados = { presenca: { ativo, em: serverTimestamp(), plataforma, navegando: ativo && navegando() } }
    try {
      if (ref) { await updateDoc(ref, dados); return }
    } catch {
      // conta antiga com id aleatório: procura o documento pelo campo id (uma vez)
      try {
        const s = await getDocs(query(collection(db, 'users'), where('id', '==', uid)))
        ref = s.empty ? null : s.docs[0].ref
        if (ref) await updateDoc(ref, dados)
      } catch { /* sem rede: tenta no próximo sinal */ }
    }
  }

  const ligar = () => {
    if (timer) return
    gravar(true)
    timer = setInterval(() => gravar(true), PRESENCA_INTERVALO_MS)
  }
  const desligar = () => {
    if (timer) { clearInterval(timer); timer = null }
    gravar(false)
  }
  const onVis = () => (document.visibilityState === 'visible' ? ligar() : desligar())

  if (document.visibilityState === 'visible') ligar()
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('pagehide', desligar)

  return () => {
    document.removeEventListener('visibilitychange', onVis)
    window.removeEventListener('pagehide', desligar)
    desligar()
    parado = true
  }
}
