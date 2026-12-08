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

## Fase 1 (preparada, aguarda OK do Maurício para publicar)
- users: leitura só do dono e do admin. Nomes públicos em `perfis/{uid}` (só `nome`).
- helpRequests: leitura/alteração só do rider, do mecânico que aceitou e do admin; aceitar só se pondo como quem respondeu.
- services: criar só como dono e "pending"; dono não se aprova nem mexe na nota; rider só grava os campos da nota.
- Código já preparado: perfis públicos (AuthContext + preenchimento pelo painel admin), grupos leem `perfis`, indicação não quebra.
- Teste com emulador não foi possível (download do emulador bloqueado nesta máquina) — testar no app logo após publicar; regras antigas ficam no histórico do Firebase para voltar em 1 clique.

## Fase 2
emergencies, groups, RTDB, migrations, App Check, backups (exportação agendada do Firestore exige plano Blaze), 2FA.
