// Reduz uma foto do celular para guardar no Firestore (sem Storage): JPEG pequeno em dataURL.
export async function comprimirImagem(file: File, lado = 900, qualidade = 0.72): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
    const k = Math.min(1, lado / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', qualidade)
  } finally { URL.revokeObjectURL(url) }
}

/** miniatura quadrada (corte ao centro) para a lista */
export async function miniatura(dataUrl: string, lado = 220): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl })
  const s = Math.min(img.width, img.height)
  const c = document.createElement('canvas'); c.width = lado; c.height = lado
  c.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, lado, lado)
  return c.toDataURL('image/jpeg', 0.7)
}
