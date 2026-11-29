// iPhone: um "colar" normal fica na lista de desfazer do iOS, e o abanar da bike/mota durante a
// navegação abria o aviso "Undo Paste" por cima do mapa (vídeo de 29/11). Inserimos o texto à mão,
// sem a colagem nativa, para não haver nada para desfazer.
import type React from 'react'

export function colarSemUndo(e: React.ClipboardEvent<HTMLInputElement>, atual: string, set: (v: string) => void): string {
  const texto = e.clipboardData.getData('text')
  e.preventDefault()
  const el = e.currentTarget
  const ini = el.selectionStart ?? atual.length
  const fim = el.selectionEnd ?? atual.length
  const novo = atual.slice(0, ini) + texto + atual.slice(fim)
  set(novo)
  const pos = ini + texto.length
  requestAnimationFrame(() => { try { el.setSelectionRange(pos, pos) } catch {} })
  return novo
}
