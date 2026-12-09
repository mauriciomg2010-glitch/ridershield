// src/contexts/LangContext.tsx
'use client'
import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { Lang, LANGUAGES, t as translate } from '@/lib/i18n'

interface LangContextType {
    lang: Lang
    setLang: (l: Lang) => void
    t: (key: string) => string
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
        } else if (/^pt/i.test(navigator.language || '')) {
            // 09/12: sem escolha guardada, celular em português abre em PT; o resto em inglês
            setLangState('pt')
        }
    }, [])

    function setLang(l: Lang) {
        setLangState(l)
        if (typeof window !== 'undefined') localStorage.setItem('rs-lang', l)
    }

    // 09/12 (auditoria E03): o <html lang> acompanha o idioma (leitores de tela, tradutor do navegador)
    useEffect(() => { try { document.documentElement.lang = lang } catch {} }, [lang])

    function t(key: string) { return translate(lang, key) }

    return (
        <LangContext.Provider value={{ lang, setLang, t }}>
            {children}
        </LangContext.Provider>
    )
}

export function useLang() { return useContext(LangContext) }
