# Segurança do ZIVO — auditoria 08/12/2026

## Achados (antes)
| Área | Problema | Risco |
|---|---|---|
| users | Qualquer conta logada lia todos os perfis (email, contatos de emergência com telefone, PRO) | Alto |
| helpRequests | Qualquer conta lia/alterava todos os pedidos de ajuda (nome e localização do rider) | Alto |
| services | Qualquer conta podia aprovar, editar ou apagar qualquer serviço | Médio |
| emergencies (Firestore) | Qualquer conta lê/escreve emergências de todos | Alto — fase 2 (precisa testar com grupos) |
| groups | Qualquer conta lê todos os grupos (membros) | Médio — fase 2 (entrada por código depende disto) |
| RTDB serviceAlerts / servicePresence | Qualquer conta pode escrever alertas para qualquer mecânico | Médio — fase 2 |
| migrations | Qualquer conta escreve | Baixo — fase 2 |
| Contas | Vercel e Google sem 2FA confirmado | Alto (acesso total) |
| App Check | Não ativo (robôs podem usar a API do Firebase) | Médio |

## Fase 1 — publicada 08/12/2026 21h45
- users: leitura só do dono e do admin. Nomes públicos em `perfis/{uid}` (só `nome`).
- helpRequests: leitura/alteração só do rider, do mecânico que aceitou e do admin; aceitar só se pondo como quem respondeu.
- services: criar só como dono e "pending"; dono não se aprova nem mexe na nota; rider só grava os campos da nota.
- Código já preparado: perfis públicos (AuthContext + preenchimento pelo painel admin), grupos leem `perfis`, indicação não quebra.
- Teste com emulador não foi possível (download do emulador bloqueado nesta máquina) — testar no app logo após publicar; regras antigas ficam no histórico do Firebase para voltar em 1 clique.

## Fase 2
emergencies, groups, RTDB, migrations, App Check, backups (exportação agendada do Firestore exige plano Blaze), 2FA.

## Auditoria externa SyntaxLab (Thales, 08/12) — Prioridade 0 feita a 09/12
- Dados pessoais fora do código público: contatos de emergência do admin (seed) e e-mails de admin removidos (menu e indicação usam só UID + isAdmin/isSuperAdmin do perfil). Verificado: o build já não contém esses textos.
- Seeds e migrações já não correm no celular de todos (funções apagadas; ficam no histórico do git).
- Regras (no repo, **por publicar**): service_providers só admin escreve; migrations só admin; perfis: o dono pode apagar o seu nome público.
- Excluir conta: quem entrou com Google confirma com o Google; o perfil tem de ser apagado antes da conta (senão para e pede para tentar de novo); apaga também perfis/{uid}.
- Localização ao vivo começa desligada (escolha explícita no menu ou no grupo); quem ficou ligado por padrão volta a desligado. Presença com só o primeiro nome.
- Links /map, /emergency, /groups… redirecionam para /?abrir=…; atalho SOS só abre a tela (não dispara alerta).
- Botão "🧪 Teste admin" (dar PRO/€3) e a função removidos.
- Prioridade 1 (por fazer): reputação/zonas e PRO/indicação no servidor, SOS de grupo com id único e API autenticada, textos honestos (SOS "aberto" vs "enviado", tela offline), ganhos e diagnóstico por conta, ofertas iguais (15 vs 30 dias, link zivoriders.com nos convites).
- 09/12 20h: S06 SOS de grupo — push pelo servidor com login e destinatários escolhidos no servidor (feito). Pendente fase 2: groupAlerts/{grupo}/{uid} e regras de emergencies (qualquer conta ainda pode alterar emergências de outros, ex.: marcar pushEm).
