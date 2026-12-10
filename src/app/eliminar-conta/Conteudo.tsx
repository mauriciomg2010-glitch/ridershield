'use client'
// Conteúdo da página pública "Eliminar a conta" (exigida pela Google Play) no idioma do usuário.
// Textos: área "seguranca" (chaves del_*). Mesmo visual do LegalPage.
import Link from 'next/link'
import { useLang } from '@/contexts/LangContext'
import { CONTACTO } from '@/components/Legal/LegalPage'

// seções: [título, itens da lista] ou [título, parágrafo]
const SECOES: { t: string; lista?: string[]; p?: string }[] = [
  { t: 'del_s1_t', lista: ['del_s1_1', 'del_s1_2', 'del_s1_3'] },
  { t: 'del_s2_t', lista: ['del_s2_1', 'del_s2_2', 'del_s2_3', 'del_s2_4'] },
  { t: 'del_s3_t', p: 'del_s3_p' },
  { t: 'del_s4_t', lista: ['del_s4_1', 'del_s4_2', 'del_s4_3'] },
  { t: 'del_s5_t', lista: ['del_s5_1', 'del_s5_2'] },
]
const ATUALIZADO = new Date(2026, 11, 8)

export default function EliminarContaConteudo() {
  const { t, lang } = useLang()
  const tr = (k: string) => t(`seguranca.${k}`, { email: CONTACTO })
  return (
    <div style={{ position: 'fixed', inset: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain', background: '#fff' } as React.CSSProperties}>
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '28px 18px 60px', fontFamily: 'system-ui, sans-serif', fontSize: 15, lineHeight: 1.6, color: '#333', background: '#fff', minHeight: '100vh' }}>
        {/* i18n-ok (marca) */}
        <Link href="/" style={{ color: '#b8860b', fontWeight: 700, textDecoration: 'none' }}>← ZIVO</Link>
        <h1 style={{ fontSize: 26, margin: '14px 0 2px', color: '#111' }}>{tr('del_titulo')}</h1>
        <p style={{ color: '#777', margin: 0 }}>{t('seguranca.del_atualizado', { data: ATUALIZADO.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
        {SECOES.map((s, i) => (
          <section key={i} style={{ marginTop: 22 }}>
            <h2 style={{ fontSize: 17, margin: '0 0 6px', color: '#111' }}>{tr(s.t)}</h2>
            {s.lista && (
              <ul style={{ margin: '6px 0', paddingLeft: 22, listStyle: 'disc' }}>
                {s.lista.map(k => <li key={k} style={{ margin: '4px 0' }}>{tr(k)}</li>)}
              </ul>
            )}
            {s.p && <p style={{ margin: '6px 0' }}>{tr(s.p)}</p>}
          </section>
        ))}
      </main>
    </div>
  )
}
