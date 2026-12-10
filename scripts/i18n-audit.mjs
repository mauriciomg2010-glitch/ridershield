// scripts/i18n-audit.mjs — lista textos visíveis que não passam pela tradução (t(...)).
// Uso: node scripts/i18n-audit.mjs [--json] [arquivo...]
// Conta: texto JSX, atributos de texto (placeholder, title, aria-label, alt) e
// strings em toast/alert/confirm e em propriedades de texto (label, sub, titulo...).
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const args = process.argv.slice(2)
const asJson = args.includes('--json')
let files = args.filter(a => !a.startsWith('--'))
if (!files.length) {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name)
    if (e.isDirectory()) return e.name === 'api' ? [] : walk(p)
    return /\.tsx$/.test(e.name) ? [p] : []
  })
  files = walk(path.join(ROOT, 'src'))
}

const ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt', 'label'])
const PROPS = new Set(['label', 'sub', 'titulo', 'title', 'desc', 'description', 'texto', 'text', 'nome', 'name', 'msg', 'message', 'hint', 'placeholder', 'subtitle', 'cta', 'botao'])
const CALLS = new Set(['toast', 'toast.success', 'toast.error', 'toast.loading', 'alert', 'confirm', 'window.alert', 'window.confirm', 'prompt'])
// palavras que indicam texto humano (tem letra e espaço ou acento, não é classe CSS/rota/cor)
const pareceTexto = s => {
  const v = s.trim()
  if (v.length < 2) return false
  if (!/\p{L}/u.test(v)) return false
  if (/^(https?:|\/|#|rgba?\(|var\(|[a-z-]+:[a-z]|[\w-]+\.(png|svg|jpg|json|mp3))/i.test(v)) return false
  if (/^[a-z0-9_.:-]+$/.test(v) && !/[áéíóúãõç]/i.test(v)) return false // chaves, ids, classes
  if (/^(flex|grid|px-|py-|text-|w-|h-|rounded|absolute|relative|fixed|inline|block|hidden)/.test(v)) return false
  return true
}

// textos iguais em todos os idiomas
const IGUAIS = new Set(['ZIVO', 'ZIVO Pro', 'Pro', 'SOS', 'PRO', 'OK', 'Ok', 'Google', 'Google Maps', 'WhatsApp', 'Eircode', 'Deliveroo', 'Uber Eats', 'Just Eat', 'Bolt', 'Garda', 'Admin', 'GPS', 'km', 'km/h', 'min', 'h'])

const out = []
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const achados = []
  const linhas = src.split('\n')
  const add = (node, txt, kind) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart())
    // marcação para textos iguais em todos os idiomas (marcas, números): // i18n-ok na linha ou na anterior
    if (/i18n-ok/.test(linhas[line] ?? '') || /i18n-ok/.test(linhas[line - 1] ?? '')) return
    if (IGUAIS.has(txt.trim())) return
    achados.push({ line: line + 1, kind, txt: txt.trim().replace(/\s+/g, ' ').slice(0, 90) })
  }
  const visit = n => {
    if (ts.isJsxText(n)) { if (pareceTexto(n.text)) add(n, n.text, 'jsx') }
    else if (ts.isJsxAttribute(n) && n.initializer) {
      const nome = n.name.getText()
      const ini = n.initializer
      if (ATTRS.has(nome)) {
        if (ts.isStringLiteral(ini) && pareceTexto(ini.text)) add(n, ini.text, 'attr:' + nome)
      }
    } else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n))) {
      const txt = ts.isTemplateExpression(n) ? n.getText().slice(1, -1) : n.text
      const p = n.parent
      let kind = null
      if (p && ts.isPropertyAssignment(p) && p.initializer === n && PROPS.has(p.name.getText())) kind = 'prop:' + p.name.getText()
      else if (p && ts.isCallExpression(p) && CALLS.has(p.expression.getText())) kind = 'call:' + p.expression.getText()
      else if (p && ts.isJsxExpression(p)) kind = 'jsxexpr'
      else if (p && ts.isConditionalExpression(p) && (p.whenTrue === n || p.whenFalse === n)) {
        // ternário dentro de JSX/toast: cond ? 'A' : 'B'
        let q = p.parent; while (q && ts.isParenthesizedExpression(q)) q = q.parent
        if (q && (ts.isJsxExpression(q) || (ts.isCallExpression(q) && CALLS.has(q.expression.getText())) || ts.isJsxAttribute(q?.parent ?? q))) kind = 'ternario'
      } else if (p && ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
        let q = p.parent; if (q && ts.isJsxExpression(q)) kind = 'fallback'
      }
      if (kind && pareceTexto(txt)) add(n, txt, kind)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  if (achados.length) out.push({ file: path.relative(ROOT, f), n: achados.length, achados })
}
out.sort((a, b) => b.n - a.n)
if (asJson) { console.log(JSON.stringify(out, null, 1)); process.exit(0) }
let total = 0
for (const o of out) { total += o.n; console.log(String(o.n).padStart(4), o.file) }
console.log('TOTAL', total, 'textos fixos em', out.length, 'arquivos')
