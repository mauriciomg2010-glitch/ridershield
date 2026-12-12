import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminAuth, adminDb } from '@/lib/server/admin'
import { calcularScoreReporte, horaDePico } from '@/lib/reportScore'
import { getIncidentType } from '@/data/incidentTypes'
import { processarClusteringServidor, reduzirScoreZonaServidor } from '@/lib/server/clusteringAdmin'

// 12/12 (segurança, "lógica no servidor"): o report deixa de ser gravado pelo app de cada rider.
// O servidor valida o tipo, limita quantos reports cada rider faz, calcula a pontuação de confiança
// e o estado (a partir do riderScore guardado, não do que o app diz), grava o report, atualiza a
// pontuação do rider (com teto diário) e cria/atualiza as zonas automáticas.
export const runtime = 'nodejs'

const MAX_POR_JANELA = 12          // reports por rider em 10 min
const JANELA_MS = 10 * 60 * 1000
const MAX_GANHO_DIA = 12           // pontos de riderScore que um rider ganha por dia

async function snapParaEstrada(lat: number, lng: number) {
  try {
    const url = `https://api.mapbox.com/matching/v5/mapbox/cycling/${lng},${lat}?geometries=geojson&radiuses=25&access_token=${process.env.NEXT_PUBLIC_MAPBOX_TOKEN}`
    const data = await (await fetch(url, { signal: AbortSignal.timeout(4000) })).json()
    const m = data.matchings?.[0]
    if (m?.geometry?.coordinates?.[0]) {
      const [sLng, sLat] = m.geometry.coordinates[0]
      return { lat: sLat as number, lng: sLng as number, segmentName: (data.tracepoints?.[0]?.name ?? null) as string | null, snapConfidence: (m.confidence ?? 0) as number, snapped: true }
    }
  } catch { /* usa o GPS cru */ }
  return { lat, lng, segmentName: null, snapConfidence: 0, snapped: false }
}

export async function POST(req: NextRequest) {
  let auth
  try { auth = adminAuth() } catch { return NextResponse.json({ erro: 'servidor' }, { status: 503 }) }
  const db = adminDb()
  if (!auth || !db) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
  let uid: string
  try { uid = (await auth.verifyIdToken(token)).uid } catch { return NextResponse.json({ erro: 'sessao' }, { status: 401 }) }

  const corpo = await req.json().catch(() => ({}))
  try {
    // ── "ainda está" de outro rider: reavalia a zona a partir do report guardado ──
    if (corpo.acao === 'agrupar') {
      const id = String(corpo.incidentId ?? '')
      if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return NextResponse.json({ erro: 'pedido' }, { status: 400 })
      const inc = await db.collection('incidents').doc(id).get()
      const loc = inc.data()?.location
      if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) await processarClusteringServidor(loc.lat, loc.lng)
      return NextResponse.json({ ok: true })
    }

    // ── novo report ──
    const tipo = getIncidentType(String(corpo.type ?? ''))
    const lat = Number(corpo.lat), lng = Number(corpo.lng)
    if (!tipo || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return NextResponse.json({ erro: 'pedido' }, { status: 400 })
    }

    // limite de reports por rider (janela de 10 min) e teto diário de pontos
    const limRef = db.collection('limitesReports').doc(uid)
    const agora = Date.now()
    const dia = new Date(agora).toISOString().slice(0, 10)
    const permitido = await db.runTransaction(async tx => {
      const s = await tx.get(limRef)
      const d = s.data() ?? {}
      const dentro = typeof d.inicio === 'number' && agora - d.inicio < JANELA_MS
      const n = dentro ? (d.n ?? 0) : 0
      if (n >= MAX_POR_JANELA) return null
      const ganhoHoje = d.dia === dia ? (d.ganho ?? 0) : 0
      tx.set(limRef, { inicio: dentro ? d.inicio : agora, n: n + 1, dia, ganho: ganhoHoje }, { merge: true })
      return { ganhoHoje }
    })
    if (!permitido) return NextResponse.json({ erro: 'muitos-reports' }, { status: 429 })

    // pontuação do rider e nome: do servidor, não do app
    const perfilQ = await db.collection('users').where('id', '==', uid).limit(1).get()
    const perfilDoc = perfilQ.docs[0]
    const riderScore = Math.min(100, Math.max(0, Number(perfilDoc?.get('riderScore') ?? 50)))
    const nomePub = await db.collection('perfis').doc(uid).get()
    const userName = String(nomePub.get('nome') ?? perfilDoc?.get('name') ?? 'Rider').slice(0, 60)

    const description = String(corpo.description ?? '').slice(0, 500)
    const subcategory = typeof corpo.subcategory === 'string' ? corpo.subcategory.slice(0, 40) : null
    const heading = corpo.heading != null && Number.isFinite(Number(corpo.heading)) ? Math.round(Number(corpo.heading)) : null

    const snap = await snapParaEstrada(lat, lng)
    const { latLngToCell } = await import('h3-js')
    const h3Index = latLngToCell(snap.lat, snap.lng, 9)
    const h3IndexRes10 = latLngToCell(snap.lat, snap.lng, 10)
    // hora e dia da semana são locais (do telemóvel do rider); o servidor só aceita valores válidos
    const hora = Number(corpo.hora)
    const hour = Number.isInteger(hora) && hora >= 0 && hora <= 23 ? hora : new Date().getUTCHours()
    const dsem = Number(corpo.diaSemana)
    const dayOfWeek = Number.isInteger(dsem) && dsem >= 0 && dsem <= 6 ? dsem : new Date().getUTCDay()

    const confidenceScore = calcularScoreReporte({
      riderTrustScore: riderScore,
      initialScore: tipo.initialScore,
      hasPhoto: false,
      hasDescription: description.length >= 10,
      gpsSnapped: snap.snapped,
      isPeakHour: horaDePico(hour),
    })

    const ref = await db.collection('incidents').add({
      type: tipo.id,
      location: { lat: snap.lat, lng: snap.lng },
      originalLocation: { lat, lng },
      description,
      subcategory,
      timestamp: FieldValue.serverTimestamp(),
      userId: uid,
      userName,
      upvotes: 0,
      h3Index, h3IndexRes10,
      roadSegment: snap.segmentName,
      snapConfidence: snap.snapConfidence,
      wasSnapped: snap.snapped,
      hour, dayOfWeek,
      riderScore,
      confidenceScore,
      hasPhoto: false,
      affectsMap: tipo.affectsMap,
      mapWeight: tipo.mapWeight,
      status: confidenceScore >= 70 ? 'confirmed' : 'pending',
      confirmations: 0,
      denials: 0,
      voters: [],
      heading,
    })

    // pontuação do rider: +2 por report, com teto diário (impede inflar a confiança com reports em série)
    if (perfilDoc && permitido.ganhoHoje + 2 <= MAX_GANHO_DIA && riderScore < 100) {
      await perfilDoc.ref.update({ riderScore: Math.min(100, riderScore + 2) })
      await limRef.set({ ganho: permitido.ganhoHoje + 2 }, { merge: true })
    }

    // zonas automáticas (não bloqueia a resposta se falhar)
    try {
      if (tipo.id === 'confirmed_safe') await reduzirScoreZonaServidor(h3Index, -10)
      else if (tipo.affectsMap) await processarClusteringServidor(snap.lat, snap.lng)
    } catch (e) { console.warn('[report] zona automática falhou:', e) }

    return NextResponse.json({ ok: true, id: ref.id })
  } catch (e) {
    console.error('[report]', e)
    return NextResponse.json({ erro: 'falhou' }, { status: 500 })
  }
}
