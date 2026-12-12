// src/lib/reportScore.ts — pontuação de confiança de um report (função pura).
// 12/12: usada pelo servidor (/api/report), que é quem decide a pontuação e o estado do report.

export function calcularScoreReporte(opts: {
  riderTrustScore: number
  initialScore: number
  hasPhoto: boolean
  hasDescription: boolean
  gpsSnapped: boolean
  isPeakHour: boolean
}): number {
  const { riderTrustScore, initialScore, hasPhoto, hasDescription, gpsSnapped, isPeakHour } = opts
  // limitado a 0–100 (o riderScore sobe +2/+3 por report e passava de 100)
  return Math.min(100, Math.round(
    (Math.min(100, Math.max(0, riderTrustScore)) / 100) * 35 +
    (Math.min(100, Math.max(0, initialScore)) / 100) * 35 +
    (hasPhoto ? 10 : 0) +
    (hasDescription ? 5 : 0) +
    (gpsSnapped ? 5 : 0) +
    (isPeakHour ? 5 : 0)
  ))
}

export function horaDePico(hour: number): boolean {
  return (hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 20) || (hour >= 22 || hour <= 2)
}
