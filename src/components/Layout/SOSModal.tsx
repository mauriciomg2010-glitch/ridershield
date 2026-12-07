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
  useLang()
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

  const point: SosPoint | null = fresh ?? (currentLocation ? { lat: currentLocation.lat, lng: currentLocation.lng } : null)
  const guardaNumber = emergencyContacts?.guardaNumber ?? '112'
  const text = buildSosText({ name: user?.name ?? 'Rider', point, ref: refNumber, time: openedAt, emergencyNumber: guardaNumber })

  const contacts = [emergencyContacts?.contact1, emergencyContacts?.contact2]
    .filter((c): c is { name: string; phone: string } => !!c?.phone)
    .map((c) => ({ ...c, intl: toInternational(c.phone) }))
  const sms = smsHref(contacts.map((c) => c.intl), text, isIOS)
  const canShare = typeof navigator !== 'undefined' && !!(navigator as any).share

  function mark(key: string) {
    setSent((s) => ({ ...s, [key]: true }))
    diag('sos-enviado', { via: key, temLocal: !!point, gps: gpsState })
  }

  async function share() {
    try { await (navigator as any).share({ title: 'SOS ZIVO', text }); mark('partilhar') } catch {}
  }

  function handleCancel() {
    onClose()
  }

  return (
    <>
      <style>{`
        @keyframes sosScale {
          from { transform: translate(-50%, -50%) scale(0.9); opacity: 0; }
          to   { transform: translate(-50%, -50%) scale(1);   opacity: 1; }
        }
        @keyframes sosPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(220,53,69,0.5); }
          50%       { box-shadow: 0 0 0 14px rgba(220,53,69,0); }
        }
        .sos-modal { animation: sosScale 0.2s ease-out forwards; }
        .sos-pulse { animation: sosPulse 1.8s ease-in-out infinite; }
      `}</style>

      {/* Overlay */}
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', zIndex: 8000 }} />

      {/* Modal card */}
      <div className="sos-modal" style={{
        position: 'fixed', top: '50%', left: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 8001, width: 'min(380px, 92vw)',
        background: '#1a1035', borderRadius: 20,
        overflow: 'hidden', border: '1px solid rgba(220,53,69,0.35)',
      }}>
        {/* Red header */}
        <div style={{ background: '#dc3545', padding: '28px 24px 22px', textAlign: 'center' }}>
          <div className="sos-pulse" style={{
            width: 64, height: 64, borderRadius: '50%',
            background: 'rgba(255,255,255,0.2)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 14px', fontSize: 32,
          }}>🚨</div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'white', letterSpacing: 0.5 }}>
            SOS Activado
          </h2>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>
            {gpsState === 'a-procurar' ? '📡 A obter a tua posição…' : point ? '📍 Posição pronta para enviar' : '⚠️ Sem GPS — envia na mesma e liga'}
          </p>
        </div>

        {/* Body */}
        <div style={{ padding: '16px 20px 22px' }}>

          {/* Referência (compacta: os botões de envio ficam visíveis em ecrãs pequenos) */}
          <p style={{ textAlign: 'center', margin: '0 0 14px', fontSize: 12, color: '#9ca3af' }}>
            Ref <b style={{ color: '#a78bfa', letterSpacing: 1 }}>{refNumber}</b>
          </p>

          {/* Contactos + envio imediato */}
          <div style={{ marginBottom: 14 }}>
            {contacts.length === 0 ? (
              <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: '14px 16px' }}>
                <p style={{ margin: 0, fontSize: 13, color: '#9ca3af', textAlign: 'center' }}>
                  Sem contacto de emergência. Adiciona em Menu → Conta. Por agora, partilha a posição abaixo.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {contacts.map((c) => (
                  <ContactRow key={c.intl} name={c.name} phone={c.phone}
                    href={whatsappHref(c.intl, text)} sent={!!sent['wa-' + c.intl] || !!sent.sms}
                    onSend={() => mark('wa-' + c.intl)} />
                ))}
              </div>
            )}
          </div>

          {/* Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {contacts.length > 0 && (
              <a href={sms} onClick={() => mark('sms')} style={{
                display: 'block', width: '100%', textAlign: 'center', textDecoration: 'none',
                background: sent.sms ? 'rgba(16,185,129,0.2)' : '#f59e0b',
                color: sent.sms ? '#10b981' : '#111',
                borderRadius: 12, padding: '16px', fontSize: 16, fontWeight: 800,
              }}>
                {sent.sms ? '✅ SMS aberto — carrega Enviar' : `📩 SMS a ${contacts.length > 1 ? 'todos os contactos' : contacts[0].name}`}
              </a>
            )}
            {canShare && (
              <button onClick={share} style={{
                width: '100%', background: 'rgba(255,255,255,0.07)', color: '#e5e7eb',
                border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, padding: '13px',
                fontSize: 14, fontWeight: 700, cursor: 'pointer',
              }}>
                📤 Partilhar posição (outra app)
              </button>
            )}
            <a
              href={`tel:${guardaNumber}`}
              style={{
                display: 'block', width: '100%', textAlign: 'center',
                background: '#dc3545', color: 'white',
                borderRadius: 12, padding: '14px', fontSize: 15, fontWeight: 700,
                textDecoration: 'none', boxShadow: '0 4px 14px rgba(220,53,69,0.4)',
              }}
            >
              📞 Ligar Garda — {guardaNumber}
            </a>
            <button
              onClick={handleCancel}
              style={{
                width: '100%', background: 'rgba(255,255,255,0.07)',
                color: '#9ca3af', border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 12, padding: '13px', fontSize: 14, fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              ✅ Estou bem — Cancelar
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

function ContactRow({ name, phone, sent, href, onSend }: { name: string; phone: string; sent: boolean; href: string; onSend: () => void }) {
  return (
    <div style={{
      background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)',
      borderRadius: 12, padding: '10px 12px',
      display: 'flex', alignItems: 'center', gap: 10,
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: '#e5e7eb' }}>{name}</p>
        <p style={{ margin: 0, fontSize: 11, color: '#9ca3af' }}>{phone}</p>
      </div>
      <a href={href} target="_blank" rel="noopener" onClick={onSend} style={{
        fontSize: 13, fontWeight: 800, padding: '10px 12px', borderRadius: 10, textDecoration: 'none',
        background: sent ? 'rgba(16,185,129,0.15)' : '#25d366', color: sent ? '#10b981' : '#062',
        whiteSpace: 'nowrap',
      }}>
        {sent ? 'Aberto ✅' : 'WhatsApp'}
      </a>
    </div>
  )
}
