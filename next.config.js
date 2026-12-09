/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['mapbox-gl', 'react-map-gl'],
  env: {
    // versão desta build (commit no Vercel) — a app compara com /api/version e atualiza-se sozinha
    NEXT_PUBLIC_BUILD_SHA: process.env.VERCEL_GIT_COMMIT_SHA || 'dev',
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
    NEXT_PUBLIC_FIREBASE_API_KEY: 'AIzaSyCSZbbxxdJF6F5N4dDISkp1QQIbW9lNNW8',
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'ridershield-dfe8b.firebaseapp.com',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'ridershield-dfe8b',
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'ridershield-dfe8b.firebasestorage.app',
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '237570293718',
    NEXT_PUBLIC_FIREBASE_APP_ID: '1:237570293718:web:0ba2953b1f013d2958ee77',
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: 'https://ridershield-dfe8b-default-rtdb.europe-west1.firebasedatabase.app',
  },
  // 08/12: login com Google pelo domínio próprio — o Firebase recomenda servir /__/auth e
  // /__/firebase a partir do domínio do app (evita o "ridershield-dfe8b.firebaseapp.com" na tela
  // do Google e problemas de cookies de terceiros no Safari/iPhone).
  // 09/12 (auditoria E01): links diretos davam 404 (/map, /emergency…). Agora levam à app com ?abrir=
  // (o SOS só ABRE a tela de ajuda; nunca dispara alerta sozinho).
  async redirects() {
    const m = { map: 'map', mapa: 'map', report: 'report', groups: 'groups', grupos: 'groups', earnings: 'earnings', ganhos: 'earnings',
      'safety-hub': 'safety', safety: 'safety', services: 'services', emergency: 'sos', sos: 'sos', partners: 'partners', parceiros: 'partners' }
    return Object.entries(m).map(([de, abrir]) => ({ source: `/${de}`, destination: `/?abrir=${abrir}`, permanent: false }))
  },
  async rewrites() {
    return [
      { source: '/__/auth/:path*', destination: 'https://ridershield-dfe8b.firebaseapp.com/__/auth/:path*' },
      { source: '/__/firebase/:path*', destination: 'https://ridershield-dfe8b.firebaseapp.com/__/firebase/:path*' },
    ]
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.json',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
        ],
      },
      {
        source: '/icons/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/offline.html',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        source: '/firebase-messaging-sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ]
  },
}

module.exports = nextConfig
