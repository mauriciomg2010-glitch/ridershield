# Emails do ZIVO (Firebase)

1. Firebase → Authentication → **Templates**.
2. **Verificação de endereço de email** → lápis ✏️:
   - Nome do remetente: `ZIVO`
   - Assunto: `Confirme seu email no ZIVO`
   - Mensagem: colar todo o `confirmar-email.html`.
   - **Personalizar URL de ação** → `https://ridershield.vercel.app/acao` (quando houver domínio próprio: `https://SEU-DOMINIO/acao`).
3. **Redefinição de senha** → mesmo processo com `nova-senha.html` (assunto: `Criar uma senha nova no ZIVO`).
4. Idioma dos modelos: Português.

Domínio próprio (depois de comprar): Vercel → Domains (adicionar) · Firebase → Authentication → Settings → Authorized domains (adicionar) · Templates → "Personalizar domínio" para o email sair de `noreply@SEU-DOMINIO` (o Firebase mostra os registos DNS a criar).
