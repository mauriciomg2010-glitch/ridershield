// src/components/Layout/SOSModal.tsx
'use client'
import { useMemo, useEffect, useState } from 'react'
import { useStore } from '@/lib/store'
import { useLang } from '@/contexts/LangContext'
import { toInternational, buildSosText, smsHref, whatsappHref, SosPoint } from '@/lib/sos'
import { diag } from '@/lib/diagnostics'

interface Props {
  onClose: () => void
}

// S1 (07/12): o SOS tem de chegar ao contacto o mais depressa possível.
// Antes: 1 toque para abrir o modal + 1 toque em "Notificar", o 2.º contacto abria por
// setTimeout (bloqueado pelo browser) e números sem +353 davam "inválido" no WhatsApp.
// Agora: GPS fresco pedido ao abrir, SMS para todos os contactos num só toque (funciona sem
// dados), WhatsApp por contacto (cada um é um toque real) e Partilhar como plano B.
export default function SOSModal({ onClose }: Props) {
  const { t, lang } = useLang()
  const user = useStore((s) => s.user)
  const currentLocation = useStore((s) => s.currentLocation)
  const emergencyContacts = useStore((s) => s.emergencyContacts)

  const refNumber = useMemo(() => `RS-${Math.floor(1000 + Math.random() * 9000)}`, [])
  const openedAt = useMemo(() => new Date(), [])
  const isIOS = useMemo(() => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent), [])

  const [fresh, setFresh] = useState<SosPoint | null>(null)
  const [gpsState, setGpsState] = useState<'a-procurar' | 'ok' | 'falhou'>('a-procurar')
  const [sent, setSent] = useState<Record<string, boolean>>({})

  useEffect(() => {
    diag('sos-aberto', { temLocal: !!currentLocation, contactos: emergencyContacts?.contact2 ? 2 : emergencyContacts?.contact1 ? 1 : 0 })
    if (typeof navigator === 'undefined' || !navigator.geolocation) { setGpsState('falhou'); return }
    navigator.geolocation.getCurrentPosition(
      (p) => { setFresh({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); setGpsState('ok') },
      () => setGpsState('falhou'),
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // em simulação a posição guardada é falsa: só vale o GPS fresco
  const simulando = useStore((s) => s.simulando)
  const point: SosPoint | null = fresh ?? (currentLocation && !simulando ? { lat: currentLocation.lat, lng: currentLocation.lng } : null)
  const guardaNumber = emergencyContacts?.guardaNumber ?? '112'
  const text = buildSosText({ name: user?.name ?? 'Rider', point, ref: refNumber, time: openedAt, emergencyNumber: guardaNumber, lang })

  const contacts = [emergencyContacts?.contact1, emergencyContacts?.contact2]
    .filter((c): c is { name: string; phone: string } => !!c?.phone)
    .map((c) => ({ ...c, intl: toInternational(c.phone) }))
  const sms = smsHref(contacts.map((c) => c.intl), text, isIOS)
  const canShare = typeof navigator !== 'undefined' && !!(navigator as any).share

  function mark(key: string) {
    setSent((s) => ({ ...s, [key]: true }))
    diag('sos-canal-aberto', { via: key, temLocal: !!point, gps: gpsState })
  }

  async function share() {
    try { await (navigator as any).share({ title: 'SOS ZIVO', text }); mark('partilhar') } catch {} // i18n-ok
  }

  function handleCancel() {
    onClose()
  }

  const nomes = contacts.map((c) => c.name).join(t('geral.sosAnd'))
  const btn = (bg: string, color: string): React.CSSProperties => ({
    display: 'block', width: '100%', textAlign: 'center', textDecoration: 'none', border: 'none',
    background: bg, color, borderRadius: 14, padding: '17px 12px', fontSize: 17, fontWeight: 800, cursor: 'pointer',
  })
  const chip: React.CSSProperties = {
    fontSize: 13, fontWeight: 700, padding: '8px 12px', borderRadius: 20, textDecoration: 'none',
    background: 'rgba(255,255,255,0.08)', color: '#e5e7eb', border: 'none', cursor: 'pointer',
  }

  // 07/12 (Maurício: "muita informação no SOS"): só 3 ações grandes — avisar contactos, ligar 112,
  // estou bem. WhatsApp e outras apps ficam como atalhos pequenos. A referência vai só na mensagem.
  return (
    <>
      {/* i18n-ok */}
      <style>{`
        @keyframes sosIn { from { transform: translateY(16px); opacity: 0 } to { transform: none; opacity: 1 } }
        .sos-card { animation: sosIn 0.18s ease-out }
      `}</style>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 8000 }} />
      {/* 12/12 (vídeo do Maurício): a animação trocava o translate(-50%,-50%) e o cartão aparecia cortado à direita
          antes de saltar para o meio. Agora o centro é feito por um contentor flex e só o cartão anima. */}
      <div style={{ position: 'fixed', inset: 0, zIndex: 8001, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
      <div className="sos-card" style={{
        pointerEvents: 'auto', width: 'min(360px, 92vw)', maxHeight: '92vh', overflowY: 'auto', background: '#16112b', borderRadius: 20, padding: '20px 18px 16px',
        border: '1px solid rgba(220,53,69,0.4)',
      }}>
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <div style={{ fontSize: 24, fontWeight: 900, color: '#ff5a67' }}>{/* i18n-ok */}🚨 SOS</div>
          <div style={{ fontSize: 13, color: '#9ca3af', marginTop: 4 }}>
            {gpsState === 'a-procurar' ? t('geral.sosGettingLocation') : point ? t('geral.sosLocationIncluded') : t('geral.sosNoGps')}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {contacts.length > 0 ? (
            <a href={sms} onClick={() => mark('sms')} style={btn(sent.sms ? 'rgba(16,185,129,0.2)' : '#f59e0b', sent.sms ? '#10b981' : '#111')}>
              {sent.sms ? t('geral.sosNowTapSend') : t('geral.sosAlert', { nomes })}
            </a>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: '#9ca3af', textAlign: 'center' }}>
              {t('geral.sosNoContact')}
            </p>
          )}

          {/* i18n-ok */}
          <a href={`tel:${guardaNumber}`} style={btn('#dc3545', 'white')}>{t('geral.sosCall', { n: guardaNumber })}</a>

          {(contacts.length > 0 || canShare) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginTop: 2 }}>
              {contacts.map((c) => (
                <a key={c.intl} href={whatsappHref(c.intl, text)} target="_blank" rel="noopener"
                  onClick={() => mark('wa-' + c.intl)} style={chip}>
                  {sent['wa-' + c.intl] ? '✅' : '💬'} WhatsApp {c.name}
                </a>
              ))}
              {canShare && <button onClick={share} style={chip}>{t('geral.sosOtherApp')}</button>}
            </div>
          )}

          <button onClick={handleCancel} style={{ background: 'none', border: 'none', color: '#9ca3af', fontSize: 14, fontWeight: 600, padding: '10px', cursor: 'pointer' }}>
            {t('geral.sosImOk')}
          </button>
        </div>
      </div>
      </div>
    </>
  )
}
