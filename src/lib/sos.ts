// src/lib/sos.ts — S1 "SOS rápido": mensagem imediata ao contacto de emergência.
// Funções puras (sem React nem Firebase) para poderem ser testadas em tests/sos.test.ts.

import { t as traduzir, Lang } from './i18n'

export interface SosPoint { lat: number; lng: number; accuracy?: number }

// Números guardados como o rider os escreve ("087 123 4567", "+353 87…", "00353 87…").
// wa.me e sms precisam do indicativo; sem ele o WhatsApp abria "número inválido".
export function toInternational(raw: string, defaultCountry = '353'): string {
  const s = (raw || '').trim()
  const digits = s.replace(/[^0-9]/g, '')
  if (!digits) return ''
  if (s.startsWith('+')) return digits
  if (digits.startsWith('00')) return digits.slice(2)
  if (digits.startsWith('0')) return defaultCountry + digits.slice(1)
  return digits
}

export function mapsLink(p: SosPoint | null): string | null {
  if (!p) return null
  return `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`
}

export function buildSosText(opts: {
  name: string
  point: SosPoint | null
  ref: string
  time: Date
  emergencyNumber: string
  /** idioma da mensagem (o do app); sem ele fica em português, como antes */
  lang?: Lang
}): string {
  const { name, point, ref, time, emergencyNumber } = opts
  const t = (k: string, v?: Record<string, string | number>) => traduzir(opts.lang ?? 'pt', k, v)
  const hh = String(time.getHours()).padStart(2, '0')
  const mm = String(time.getMinutes()).padStart(2, '0')
  const link = mapsLink(point)
  const lines = [
    t('geral.smsHelp', { name }),
    link ? `📍 ${link}` : t('geral.smsNoLocation'),
  ]
  if (point?.accuracy != null && isFinite(point.accuracy)) lines.push(t('geral.smsAccuracy', { m: Math.round(point.accuracy) }))
  lines.push(`⏰ ${hh}:${mm} · Ref ${ref}`)
  lines.push(t('geral.smsCallIfNoAnswer', { n: emergencyNumber }))
  return lines.join('\n')
}

// Um só toque para todos os contactos por SMS (funciona sem dados móveis).
// Android: sms:a,b?body=  ·  iOS: sms:/open?addresses=a,b&body=
export function smsHref(numbers: string[], text: string, isIOS: boolean): string {
  const list = numbers.filter(Boolean).map((n) => '+' + n).join(',')
  const body = encodeURIComponent(text)
  return isIOS ? `sms:/open?addresses=${list}&body=${body}` : `sms:${list}?body=${body}`
}

export function whatsappHref(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}
