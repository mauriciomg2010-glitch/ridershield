// src/contexts/LangContext.tsx
'use client'
import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { Lang, LANGUAGES, t as translate } from '@/lib/i18n'
import { setIdiomaAtual } from '@/lib/idioma'

interface LangContextType {
    lang: Lang
    setLang: (l: Lang) => void
    t: (key: string, vars?: Record<string, string | number>) => string
}

const LangContext = createContext<LangContextType>({ lang: 'en', setLang: () => { }, t: (k) => k })

export function LangProvider({ children }: { children: ReactNode }) {
    const [lang, setLangState] = useState<Lang>('en')
    const [mounted, setMounted] = useState(false)

    useEffect(() => {
        setMounted(true)
        const saved = localStorage.getItem('rs-lang') as Lang
        if (saved && LANGUAGES.find((l) => l.code === saved)) {
            setLangState(saved)
        } else {
            // sem escolha guardada: abre no idioma do celular se for um dos 9; senão inglês
            const cel = (navigator.language || '').slice(0, 2).toLowerCase()
            const achado = LANGUAGES.find((l) => l.code === cel)
            if (achado) setLangState(achado.code)
        }
    }, [])

    function setLang(l: Lang) {
        setLangState(l)
        if (typeof window !== 'undefined') localStorage.setItem('rs-lang', l)
    }

    // 09/12 (auditoria E03): o <html lang> acompanha o idioma (leitores de tela, tradutor do navegador)
    useEffect(() => { try { document.documentElement.lang = lang } catch {} }, [lang])
    setIdiomaAtual(lang) // para toasts e textos fora dos componentes (src/lib/idioma.ts)

    function t(key: string, vars?: Record<string, string | number>) { return translate(lang, key, vars) }

    return (
        <LangContext.Provider value={{ lang, setLang, t }}>
            {children}
        </LangContext.Provider>
    )
}

export function useLang() { return useContext(LangContext) }
