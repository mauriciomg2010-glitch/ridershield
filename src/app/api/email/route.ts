import { NextRequest, NextResponse } from 'next/server'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { CONFIRMAR } from '@/lib/emails/confirmar-email'
import { NOVA_SENHA } from '@/lib/emails/nova-senha'
import { linkProprio } from '@/lib/emails/linkProprio'

// Emails de conta do ZIVO (confirmar email / senha nova) enviados por nós,
// com o modelo bonito e o link em zivoriders.com/acao.
// Precisa no Vercel: FIREBASE_SERVICE_ACCOUNT (JSON da conta de serviço) e RESEND_API_KEY.
// Se faltar algo, responde 503 e o app usa o envio normal do Firebase.

export const runtime = 'nodejs'

const SITE = 'https://zivoriders.com'
const REMETENTE = process.env.EMAIL_FROM || 'ZIVO <noreply@zivoriders.com>'

function adminAuth() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) return null
  if (!getApps().length) {
    // aceita o JSON colado com espaços/aspas a mais, ou com \\n literais na chave
    let txt = raw.trim()
    if ((txt.startsWith("'") && txt.endsWith("'")) || (txt.startsWith('"') && txt.endsWith('"') && !txt.startsWith('"{'))) txt = txt.slice(1, -1)
    if (txt.startsWith('"{')) txt = JSON.parse(txt)
    const conta = JSON.parse(txt)
    if (typeof conta.private_key === 'string') conta.private_key = conta.private_key.replace(/\\n/g, '\n')
    initializeApp({ credential: cert(conta) })
  }
  return getAuth()
}

// Limite simples por IP (por instância): 5 pedidos / 10 min
const pedidos = new Map<string, number[]>()
function excedeu(ip: string) {
  const agora = Date.now()
  const lista = (pedidos.get(ip) ?? []).filter((t) => agora - t < 600_000)
  lista.push(agora)
  pedidos.set(ip, lista)
  return lista.length > 5
}

function escapar(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export async function POST(req: NextRequest) {
  let auth: ReturnType<typeof adminAuth>
  try { auth = adminAuth() } catch (e: any) {
    // nunca devolve o conteúdo da chave, só o tipo do problema
    console.warn('[email] conta de serviço inválida', e?.name, String(e?.message ?? '').slice(0, 80))
    return NextResponse.json({ erro: 'conta-servico-invalida', tipo: e?.name ?? 'Erro', comeco: (process.env.FIREBASE_SERVICE_ACCOUNT ?? '').trim().slice(0, 1) }, { status: 503 })
  }
  const chave = process.env.RESEND_API_KEY
  if (!auth || !chave) return NextResponse.json({ erro: 'nao-configurado' }, { status: 503 })

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'x'
  if (excedeu(ip)) return NextResponse.json({ erro: 'muitos-pedidos' }, { status: 429 })

  let corpo: any
  try { corpo = await req.json() } catch { return NextResponse.json({ erro: 'pedido' }, { status: 400 }) }

  let email: string
  let link: string
  let assunto: string
  let modelo: string
  const settings = { url: `${SITE}/acao`, handleCodeInApp: false }

  try {
    if (corpo?.tipo === 'verificar') {
      // Só o próprio rider (com sessão) pede a confirmação do seu email
      const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
      if (!token) return NextResponse.json({ erro: 'sem-sessao' }, { status: 401 })
      const dec = await auth.verifyIdToken(token)
      if (!dec.email) return NextResponse.json({ erro: 'sem-email' }, { status: 400 })
      email = dec.email
      link = await auth.generateEmailVerificationLink(email, settings)
      assunto = 'Confirme seu email no ZIVO'
      modelo = CONFIRMAR
    } else if (corpo?.tipo === 'senha') {
      email = String(corpo.email ?? '').trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
        return NextResponse.json({ erro: 'auth/invalid-email' }, { status: 400 })
      }
      link = await auth.generatePasswordResetLink(email, settings)
      assunto = 'Criar uma senha nova no ZIVO'
      modelo = NOVA_SENHA
    } else {
      return NextResponse.json({ erro: 'tipo' }, { status: 400 })
    }
  } catch (e: any) {
    console.warn('[email] link falhou', e?.code ?? e?.errorInfo?.code, String(e?.message ?? '').slice(0, 120))
    const code = e?.code === 'auth/user-not-found' || e?.errorInfo?.code === 'auth/user-not-found' ? 'auth/user-not-found' : 'link'
    return NextResponse.json({ erro: code }, { status: code === 'link' ? 500 : 404 })
  }

  const html = modelo.split('%LINK%').join(linkProprio(link)).split('%EMAIL%').join(escapar(email))
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: REMETENTE, to: [email], subject: assunto, html }),
  })
  if (!r.ok) {
    console.warn('[email] Resend falhou', r.status, await r.text().catch(() => ''))
    return NextResponse.json({ erro: 'envio' }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}
