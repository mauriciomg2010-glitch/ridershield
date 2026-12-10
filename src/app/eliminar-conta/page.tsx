import EliminarContaConteudo from './Conteudo'
// i18n-ok (título da aba no servidor, bilíngue de propósito)
export const metadata = { title: 'ZIVO — Delete your account / Eliminar a conta' }

// Página pública exigida pela Google Play (link na secção "Segurança dos dados").
// O texto aparece no idioma do usuário (9 idiomas): ver ./Conteudo.tsx e src/lib/textos/seguranca.ts (del_*).
export default function Page() { return <EliminarContaConteudo /> }
