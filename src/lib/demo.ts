// src/lib/demo.ts
// Teste PRO grátis a contar da 1.ª abertura neste aparelho.
// 09/12 (decisão do Maurício): 14 dias para todos, 30 dias para quem entrou com código de convite.
// Nota: ainda é contado no celular (apagar os dados recomeça) — passa para o servidor com o PRO (A2).

const DEMO_START_KEY = 'rs-demo-start'
export const TESTE_DIAS = 14
export const TESTE_DIAS_CONVITE = 30

export function getDemoInfo(convidado = false): { isDemo: boolean; daysLeft: number; startDate: Date } {
    const DEMO_DAYS = convidado ? TESTE_DIAS_CONVITE : TESTE_DIAS
    if (typeof window === 'undefined') return { isDemo: true, daysLeft: DEMO_DAYS, startDate: new Date() }

    let startStr = localStorage.getItem(DEMO_START_KEY)
    if (!startStr) {
        const now = new Date().toISOString()
        localStorage.setItem(DEMO_START_KEY, now)
        startStr = now
    }

    const startDate = new Date(startStr)
    const now = new Date()
    const daysPassed = Math.floor((now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
    const daysLeft = Math.max(0, DEMO_DAYS - daysPassed)

    return { isDemo: daysLeft > 0, daysLeft, startDate }
}

export function isDemoPremium(): boolean {
    const { isDemo } = getDemoInfo()
    return isDemo
}
