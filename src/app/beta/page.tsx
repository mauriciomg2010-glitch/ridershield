import type { Metadata } from 'next'
import Beta from './Beta'

// 12/12: página de inscrição de testers (link da bio do Instagram @zivoriders)
// i18n-ok — metadata do <head> fica em inglês
export const metadata: Metadata = {
  title: 'ZIVO — Become a beta tester', // i18n-ok
  description: 'Safety-first navigation for delivery riders in Dublin. Join the ZIVO beta test.', // i18n-ok
  openGraph: { title: 'ZIVO — Become a beta tester', description: 'Safety-first navigation for delivery riders. Join the beta.', url: 'https://zivoriders.com/beta', images: ['/icons/v2/zivo-512.png'] }, // i18n-ok
}

export default function Page() { return <Beta /> }
