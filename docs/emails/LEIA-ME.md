# Emails do ZIVO

O Firebase não deixa editar os modelos deste projeto. Por isso, os emails de confirmação e de senha nova saem do servidor do ZIVO (`/api/email`), com o modelo destes HTML e o link `https://zivoriders.com/acao`.
Se o servidor não estiver configurado, o app usa o envio normal do Firebase (nada quebra).

## Configurar (uma vez)
1. **Resend** (resend.com, grátis até 3000/mês): criar conta → Domains → Add `zivoriders.com` → copiar os registos DNS para Vercel → Domains → zivoriders.com → DNS Records → Verify.
2. Resend → API Keys → criar chave "zivo-vercel" (Sending access).
3. Firebase → ⚙️ Configurações do projeto → Contas de serviço → Gerar nova chave privada (arquivo JSON).
4. Vercel → projeto ridershield → Settings → Environment Variables (Production):
   - `RESEND_API_KEY` = a chave do passo 2
   - `FIREBASE_SERVICE_ACCOUNT` = o conteúdo inteiro do JSON do passo 3
5. Vercel → Deployments → Redeploy.

Os `.ts` em `src/lib/emails/` são cópias destes HTML: se mudar o HTML, mudar também o `.ts`.
