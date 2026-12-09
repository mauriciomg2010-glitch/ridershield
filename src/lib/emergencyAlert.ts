// src/lib/emergencyAlert.ts
import { ref, set, push, remove } from 'firebase/database'
import { rtdb, db, auth } from './firebase'
import { sendEmergencyAlert } from './firestore'
import { collection, addDoc, serverTimestamp } from 'firebase/firestore'

/** Resultado do push aos colegas (para o rider saber o que de facto aconteceu). */
export interface ResultadoPushSos { ok: boolean; membros: number; enviados: number; erro?: string }

/** 09/12 (auditoria S06): o servidor escolhe os destinatários e manda o push (FCM V1). */
async function pedirPushAoGrupo(emergencyId: string): Promise<ResultadoPushSos> {
  try {
    const t = await auth.currentUser?.getIdToken()
    if (!t) return { ok: false, membros: 0, enviados: 0, erro: 'sem-sessao' }
    const r = await fetch('/api/emergency', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: JSON.stringify({ emergencyId }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) return { ok: false, membros: 0, enviados: 0, erro: j?.erro ?? String(r.status) }
    return { ok: true, membros: Number(j.membros ?? 0), enviados: Number(j.enviados ?? 0) }
  } catch {
    return { ok: false, membros: 0, enviados: 0, erro: 'rede' }
  }
}

export async function triggerEmergencyAlert({
  userId,
  userName,
  groupId,
  groupName,
  location,
}: {
  userId: string
  userName: string
  groupId: string
  groupName?: string
  location: { lat: number; lng: number } | null
}) {
  const timeStr = new Date().toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' })
  const locationStr = location
    ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`
    : 'Location unavailable'

  // 09/12: cada etapa é independente — uma falha (ex.: chat) já não impede o push aos colegas
  const etapa = async (nome: string, f: () => Promise<unknown>) => { try { await f() } catch (e) { console.warn(`[Emergency] ${nome} falhou`, e) } }

  // 1. Write emergency pin to RTDB (map marker + triggers real-time overlay on other devices)
  await etapa('pin', () => set(ref(rtdb, `emergencies/${groupId}/${userId}`), {
    userName,
    lat: location?.lat ?? null,
    lng: location?.lng ?? null,
    timestamp: Date.now(),
    active: true,
  }))

  // 2. Emergency message in group chat
  await etapa('chat', async () => { await push(ref(rtdb, `groupChats/${groupId}/messages`), {
    userId: 'system',
    userName: 'Alerta ZIVO',
    text: `🚨 EMERGENCY ALERT\n${userName} needs immediate help!\n📍 ${locationStr}\n⏰ ${timeStr}`,
    timestamp: Date.now(),
    emergency: true,
    type: 'emergency',
  }) })

  // 3. Firestore alert (history panel)
  if (location) {
    await etapa('alerta', () => sendEmergencyAlert(userId, userName, groupId, location.lat, location.lng))
  }

  // 4. Histórico da emergência (Firestore) — o id serve para o servidor conferir e não repetir o push
  let emergencyId: string | null = null
  try {
    const d = await addDoc(collection(db, 'emergencies'), {
      userId,
      userName,
      groupId,
      groupName: groupName ?? groupId,
      lat: location?.lat ?? null,
      lng: location?.lng ?? null,
      timestamp: serverTimestamp(),
      status: 'active',
      resolvedAt: null,
      resolvedBy: null,
    })
    emergencyId = d.id
  } catch (e) {
    console.warn('[Emergency] Firestore history write failed:', e)
  }

  // 5. Push no celular dos colegas (pelo servidor). O resultado volta para a tela.
  const resultadoPush: ResultadoPushSos = emergencyId ? await pedirPushAoGrupo(emergencyId) : { ok: false, membros: 0, enviados: 0, erro: 'historico' }

  // 6. Auto-clear the RTDB pin after 30 minutes (os outros também ignoram SOS com mais de 30 min)
  setTimeout(() => clearEmergencyPin(groupId, userId), 30 * 60 * 1000)
  return resultadoPush
}

export async function clearEmergencyPin(groupId: string, userId: string) {
  try {
    await remove(ref(rtdb, `emergencies/${groupId}/${userId}`))
  } catch {}
}
