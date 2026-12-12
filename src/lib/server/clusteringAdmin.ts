import 'server-only'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from './admin'
import { avaliarCluster, ClusterReport } from '../clusterRules'

// 12/12: zonas automáticas geradas pelo SERVIDOR (antes o app de cada rider escrevia em risk_zones).
// Mesma regra de src/lib/clustering.ts (que passa a não ser usado): 2+ riders ou 1 confirmação.
const DIAS = 7

async function detectarCidade(lat: number, lng: number): Promise<string> {
  try {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    const res = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?types=place&access_token=${token}`, { signal: AbortSignal.timeout(3000) })
    const data = await res.json()
    return String(data.features?.[0]?.text ?? 'unknown').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
  } catch { return 'unknown' }
}

export async function processarClusteringServidor(lat: number, lng: number): Promise<void> {
  const db = adminDb(); if (!db) return
  const { latLngToCell, gridDisk, cellToLatLng } = await import('h3-js')
  const disco = gridDisk(latLngToCell(lat, lng, 9), 1)

  const snap = await db.collection('incidents').where('h3Index', 'in', disco).get()
  const all: ClusterReport[] = snap.docs.map(d => {
    const x = d.data()
    const loc = x.location ?? {}
    return {
      lat: Number(loc.lat), lng: Number(loc.lng),
      userId: String(x.userId ?? ''),
      type: String(x.type ?? ''),
      hour: x.hour ?? null,
      confirmations: x.confirmations ?? 0,
      denials: x.denials ?? 0,
      timestampMs: x.timestamp?.toMillis?.() ?? 0,
      roadSegment: x.roadSegment ?? null,
    }
  })

  const r = avaliarCluster(lat, lng, all)
  if (!r) return

  let h3Index = latLngToCell(r.center.lat, r.center.lng, 9)
  let existe = false
  for (const h of disco) {
    const ex = await db.collection('risk_zones').doc(`AUTO-${h}`).get()
    if (ex.exists) {
      // nunca mexe numa zona manual/permanente com o mesmo id
      const d = ex.data()!
      if (d.isPermanent || d.source !== 'auto_clustering') continue
      h3Index = h; existe = true; break
    }
  }
  const [hLat, hLng] = cellToLatLng(h3Index)
  const zoneId = `AUTO-${h3Index}`
  const city = await detectarCidade(hLat, hLng)

  await db.collection('risk_zones').doc(zoneId).set({
    zoneId, h3Index,
    zoneType: 'auto',
    areaName: r.dominantSegment ? `Reports: ${r.dominantSegment}` : 'Zona reportada por riders',
    city,
    lat: r.center.lat, lng: r.center.lng,
    radius: r.radius,
    riskLevel: r.riskLevel,
    riskScore: r.riskLevel === 'critical' ? 90 : r.riskLevel === 'high' ? 70 : r.riskLevel === 'medium' ? 45 : 25,
    incidentCount: r.reports,
    riderCount: r.riders,
    confirmationCount: r.confirmations,
    dominantType: r.dominantType,
    dominantSegment: r.dominantSegment,
    peakHours: r.peakHours,
    source: 'auto_clustering',
    isPermanent: false,
    canBeRemovedByReports: true,
    autoExpireAt: Timestamp.fromDate(new Date(Date.now() + DIAS * 24 * 3600 * 1000)),
    lastIncidentAt: FieldValue.serverTimestamp(),
    ...(existe ? {} : { createdAt: FieldValue.serverTimestamp() }),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true })
}

/** "Zona segura": baixa a pontuação da zona automática do hexágono; apaga se chegar a 0. */
export async function reduzirScoreZonaServidor(h3Index: string, delta: number): Promise<void> {
  const db = adminDb(); if (!db) return
  const ref = db.collection('risk_zones').doc(`AUTO-${h3Index}`)
  const snap = await ref.get()
  if (!snap.exists) return
  const d = snap.data()!
  if (d.isPermanent || d.source !== 'auto_clustering') return
  const novo = ((d.riskScore as number) ?? 50) + delta
  if (novo <= 0) await ref.delete()
  else await ref.update({ riskScore: novo, updatedAt: FieldValue.serverTimestamp() })
}
