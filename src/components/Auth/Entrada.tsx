// src/components/Auth/Entrada.tsx
// 09/12: quem chega pela 1.ª vez vê a apresentação do ZIVO; quem já entrou neste aparelho
// ou vem por um link de convite (?ref=) vai direto ao login/cadastro.
'use client'
import { useEffect, useState } from 'react'
import Apresentacao from './Apresentacao'
import AuthScreen from './AuthScreen'

export const MARCA_JA_ENTROU = 'zivo-ja-entrou'

export default function Entrada() {
  const [tela, setTela] = useState<'apresentacao' | 'login' | 'signup' | null>(null)
  useEffect(() => {
    let jaEntrou = false, convite = false
    try {
      jaEntrou = localStorage.getItem(MARCA_JA_ENTROU) === '1'
      convite = new URLSearchParams(window.location.search).has('ref')
    } catch {}
    setTela(convite ? 'signup' : jaEntrou ? 'login' : 'apresentacao')
  }, [])
  // o botão flutuante "Install" do iPhone tapava o "Criar conta" — fica só dentro do app
  // i18n-ok (CSS, não é texto)
  const esconderInstalar = <style>{'.pwa-ios-btn{display:none!important}'}</style>
  if (tela === null) return <div className="fixed inset-0 bg-shield-bg" />
  if (tela === 'apresentacao') return <>{esconderInstalar}<Apresentacao onCriar={() => setTela('signup')} onEntrar={() => setTela('login')} /></>
  return <>{esconderInstalar}<AuthScreen key={tela} modoInicial={tela} onVoltar={() => setTela('apresentacao')} /></>
}
