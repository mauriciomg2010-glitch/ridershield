# ZIVO — relatório das execuções (mais recente em cima)

## 31/12/2026 — marketing (execução semanal)
- 📣 Tema: "2027 começa no guidão — saiba o seu turno e escolha o seu caminho". Kit em docs/marketing/2026-12-31.md: 3 posts (feliz 2027, ganhos €/hora, alternativas de rota), mensagem PT/EN/ES para grupos, ação de rua "Qual foi a sua melhor hora?", 5 perfis públicos novos (mídia/instituições). Nada publicado nem enviado.
- Resultados da semana anterior: sem dados (sem acesso ao Painel Admin).

## 29/12/2026 — parcerias (execução semanal)
- 🤝 8 leads novos em docs/comercial/LEADS.md (Two Pups Café; 7 lojas/oficinas: Shaka, CycleBike, Lifty Electric, Extreme Ebikes, Sona Bikes, BR Motorcycle, Frontline). Proper Order: horário 8h–16h confirmado.
- 1 rascunho no Gmail (Two Pups); resto por telefone/Instagram em docs/comercial/rascunhos/2026-12-29.md. Nada enviado.
- Limite: sites oficiais das lojas novas bloqueados nesta execução; dados de diretório (marcados "dir.") — confirmar antes de enviar. Sem leads "contatado" → sem lembretes.

## 24/12/2026 — marketing (execução semanal)
- 📣 Tema: "Noite de inverno, rua escura". Kit em docs/marketing/2026-12-24.md: 3 posts (checklist de luz para o Natal, zonas por horário, SOS), mensagem PT/EN/ES para grupos, ação de rua "Luz de Natal" (27–30/12), 5 perfis públicos novos (campanha Light Up Your Bike, TU Dublin, The City, Dublin Inquirer, Totally Dublin). Nada publicado nem enviado.
- Resultados da semana anterior: sem dados (nada publicado até agora; sem acesso ao Painel Admin).

## 22/12/2026 — parcerias (execução semanal)
- 🤝 7 leads novos em docs/comercial/LEADS.md (3 oficinas/lojas com e-mail público: Rothar, Inner City Scooters, Duke Motorcycle; Bike Fixer Delivery; cafés Social Fabric, Proper Order, The Fumbally). Atualizadas 360 Cycles, Brother Hubbard e Reliable Bikes com dados dos sites.
- 4 rascunhos criados no Gmail (nada enviado) + mensagens de Instagram/WhatsApp em docs/comercial/rascunhos/2026-12-22.md.
- Sem leads "contatado" → sem lembretes. Natal: Rothar fecha 23/12–6/1; 360 Cycles horário reduzido.

## 17/12/2026 — marketing (execução semanal)
- 📣 Tema: "A rua conta a verdade — a comunidade avisa". Kit em docs/marketing/2026-12-17.md: 3 posts (report de 1 toque, ajuda de mecânico, mapa claro/escuro automático), mensagem PT/EN/ES para grupos, ação de rua em oficinas, 4 perfis públicos novos. Nada publicado nem enviado.
- Resultados da semana anterior: sem dados (nada publicado até agora; sem acesso ao Painel Admin).
- Gantt: a lista FEITO tinha aspas quebradas e o script da página não rodava; corrigido no arquivo. Falta republicar o artifact se não foi feito (ver commit).

## 15/12/2026 — parcerias (execução semanal)
- 🤝 7 leads novos em docs/comercial/LEADS.md (5 oficinas/lojas de bike, 2 cafés). Rascunhos prontos em docs/comercial/rascunhos/2026-12-15.md; nada enviado (nenhum e-mail geral legível).
- Limite: sites oficiais de vários negócios foram bloqueados nesta execução; os leads de oficina vêm de diretório e precisam de confirmação. Cafés de D8 (Bibi's, Fumbally etc.) ficam como candidatos.
- Sem leads "contatado" → sem lembretes.

## 13/12/2026 14h30 — trocar de rota na navegação volta a avisar a zona
- Maurício (simulação no canal): aviso vermelho e voz ok; "Rota segura" saiu do canal; ao voltar para "Rota mais rápida" a rota cruzava a zona e não mostrou nada. Duas hipóteses: (1) o `ZoneAlertGuide` herdava o que já tinha falado (`adoptFrom`), então a zona já "avisada" ficava calada ao reentrar — corrigido: trocar de rota por escolha (rápida / segura / alternativa cinza) zera o guia; (2) a rota só CORTA a zona (≤ 120 m, ex.: ponte) → por desenho não avisa (diag `zona-so-passagem`). Falta confirmar qual no .json.

## 13/12/2026 14h — cor da rota segue o estado (pré-visualização)
- Pedido do Maurício: a rota mais rápida com zona não pode ser verde. Agora: rota escolhida com zona = linha laranja; o trecho dentro da zona = vermelho forte com tracejado branco (`rota-trechos-zona`, calculado com `zoneSpansOnRoute` + `sliceRoute`); rota livre = verde; a "segura" continua verde por cima. Só visual (MapView + TransportModeSelector), navegação intacta.

## 13/12/2026 14h — canal (2.º teste) + estado de cada rota
- Vídeo: navegação pela ciclovia do Royal Canal, 1 km+ por dentro da zona (a 5–10 m da borda), sem aviso. Causa: pontos a menos de 15 m da borda não contavam → a rota "entrava e saía" em pedaços curtos → tratada como travessia. Correção em `zones.ts`: zonas finas (espessura ≤ 80 m, 2·área/perímetro) medem os pedaços contínuos com margem de 5 m e um pedaço ≥ 80 m conta como "passa pela zona" (`LONG_RUN_M`, `RUN_MARGIN_M`); `entryExitAlong` também. Zonas compactas ficam como estavam. Teste novo (canal 60 m, zigue-zague a 8 m da borda; avenida por fora e travessia de lado não contam).
- Painel de rotas (prints Brasileirinho → Dolphin Road): o texto "Passa por 1 zona (402 m)" era sempre da 1.ª rota com zona, e "Rápida" era qualquer alternativa tocada (apareceu "Rápida 15 min" a seguir à "Segura 14 min", sem zona nenhuma). Agora: `analiseRotas` guarda zonas + metros de CADA rota; "Rápida" = só a de menor duração (se estiver limpa → sem escolha); as outras são "Alternativa" com ✓ livre / ⚠ zona e o seu próprio texto; no mapa a alternativa livre selecionada fica verde, com zona laranja (⚠ na etiqueta).

## 13/12/2026 13h20 — Royal Canal sem aviso (causa encontrada)
- Vídeo do Maurício + quadro de diagnóstico: "Royal canal (high) 16 m dentro, a 0 m · não/não/não". A zona é uma faixa de ~35 m e a ciclovia corre junto à borda; `pointInZone` exigia 15 m para dentro da borda (EDGE_TOL_M), então quase nada contava como dentro, e o pouco que contava (16 m) era "travessia curta".
- Correção: `edgeTolFor(ring)` em `zones.ts` — margem = 25% da espessura (≈ 2·área/perímetro), entre 3 m e 15 m, guardada em `AvoidZone.tolM`; `pointInZone` usa `z.tolM` por defeito. Zonas grandes mantêm 15 m. Teste novo (faixa de 35 m: ao longo conta, cruzar de lado não). 107 testes ok.
- Também vale para os avisos durante a navegação (usam `pointInZone`).

## 13/12/2026 12h25 — bipes ao voltar ao mapa (iPhone)
- Hipótese principal: o desbloqueio do áudio (1.º toque depois de cada carregamento da página, ex.: voltar do painel admin) fazia `play()` da própria sirene; no iPhone a promessa resolve tarde e ouvem-se os bipes. Agora o elemento <audio> nasce com um WAV silencioso (`silentWavUrl`), é desbloqueado com ele, e a sirene (`carregarSirene`) só é carregada quando há alarme de verdade.
- `GroupSosListener`: `RING_MS` 30 → 10 min (SOS antigo esquecido já não toca; o cartão vermelho continua).
- Diagnóstico: eventos `som` com `origem-sirene` (pilha de chamadas) e `origem-bip-mecanico`, para identificar a fonte se o bipe continuar.
- Não confirmado no aparelho; o PWA pode demorar a atualizar (fechar o app por completo e abrir de novo).

## 13/12/2026 12h00 — editar zonas já guardadas
- `ZoneEditor.tsx`: botão ✏️ na lista de zonas guardadas → modo edição (`EditingZone`): pontos arrastáveis (polígono e trecho de rua), "+" no meio de cada lado cria ponto, "Apagar ponto selecionado" (mín. 3 pts polígono / 2 trecho), centro arrastável + raio para zonas de ponto; nome, nível, horas, "só nestas horas" e notas. Guardar = `updateDoc` (recalcula centro e h3Index, `updatedAt`); a zona em edição some do mapa normal para não duplicar. Mesmas permissões do apagar (super admin ou criador nas 48 h). Admin continua só PT (auditoria i18n sobe).
- Não testado no celular (arrastar marcadores em tela de toque).

## 13/12/2026 10h20 — textos da indicação: 2 meses de PRO
- `textos/indicacao.ts` e `textos/upgrade.ts` (9 idiomas): subtítulo, passos 3 e 4, regras, aviso para quem não é PRO, "confirmados", "creditados em" e o cartão da tela PRO. Fim de "1 mês PRO + €3" e do mínimo de €5.
- `ReferralPanel`: cartão de saldo em € → "meses de PRO ganhos" (= confirmados × 2); botão de saque e mínimo removidos. `ReferralsListScreen`: bloco "Pendente de saque" removido.
- ATENÇÃO: o código ainda NÃO concede os 2 meses sozinho (o botão do admin "Mês 2 pago" ainda soma €3 em referralCredits). Dar os meses = campo de validade do PRO, junto com C5. Até lá, quem merecer recebe PRO manual pelo painel admin.

## 13/12/2026 09h50 — painel de rotas, botões do topo, barra roxa, bipe do iPhone
- TransportModeSelector: `handleDragStart` só arrasta se o toque começa nos 56 px de cima (pega/abas). Antes, deslizar nas pastilhas minimizava o painel ("Deslize para ver a rota") e o Iniciar sumia. Altura normal 46vh → 54vh (a pastilha "Evitar autoestradas" aparecia cortada).
- MapView: com o seletor de rota aberto, a fila Trânsito/Zonas/Auto/online/bússola vai para o topo (12 px) e volta a `controlsTopOffset` depois.
- NavigationScreen: barra roxa aberta fica com z-index 700 (cobre velocidade, report, etc.).
- emergencySound.ts: o desbloqueio do áudio (1.º toque) tocava a sirene por um instante → agora com `muted = true` durante o desbloqueio. Causa NÃO confirmada (os vídeos não têm áudio); se o bipe continuar, pedir o diagnóstico .json (eventos `som`).

## 13/12/2026 09h20 — mais opções de rota + barra roxa de risco
- `TransportModeSelector.tsx`: moto/carro pedem em paralelo (1) rotas normais, (2) sem autoestrada com alternativas, (3) o traçado que a bike faria como pontos de passagem para o perfil de moto (`_viaBike`, etiqueta "por dentro"). Máx. 5 opções (`MAX_ROTAS`). Novo botão "Evitar autoestradas" (guardado no aparelho, chave `zivo_evitar_autoestradas`; texto `mapa.evitarAuto` em 9 idiomas).
- Bug: com destino em zona de risco as pastilhas de alternativas ficavam escondidas (condição `tipoAnalise !== 'destino_em_zona'`); agora aparecem quando não há rota segura separada.
- Navegação: o aviso "Entrega dentro de zona de risco" saiu de cima do mapa; a barra de baixo fica roxa e, ao tocar, abre o detalhe (zona, distância, atenção redobrada). Só para o destino em zona; os avisos de zona no caminho continuam na faixa (têm o botão "Rota segura").
- Testes 106 ok, i18n 251, build ok. Não testado na rua.

## 13/12/2026 08h40 — navegação: alternativas sempre visíveis + recálculo que respeita o rider
- Antes: as alternativas ficavam escondidas e só apareciam ao afastar o zoom; depois de um recálculo sumiam. Agora (`useNavigationCore.ts`) há uma lista `altList` (até 2 rotas cinzentas, tocáveis, com "+X min / X min mais rápida / ⚠️ zona") carregada 2 s depois de cada rota nova (início, recálculo, troca) e de 2 em 2 min. Trechos curtos (<600 m ou <90 s) não mostram.
- Recálculo: se a rota segura manda VOLTAR mas existe uma rota na direção em que o rider já vai e ≥30 s mais rápida, o ZIVO segue o rider (função `rotaNaDirecaoDoRider` em `riderChoice.ts`) e deixa a segura como alternativa cinzenta.
- Testes: 106 passam; i18n 251; build ok. NÃO testado na rua — pedir ao Maurício diagnóstico (.json) com eventos `alternativas` e `segue-rider-retorno`.

## 12/12/2026 22h40 — App Check (monitor) + kit da indicação
- Google Cloud ridershield-dfe8b: API reCAPTCHA Enterprise ativada (sem pedir cartão; 10 mil avaliações/mês grátis, acima ~US$1/mil). Chave de site "ZIVO web" (web, pontuação) para zivoriders.com e ridershield.vercel.app.
- Firebase App Check: app web registrado com Fraud Defense (reCAPTCHA Enterprise), TTL 7 dias (menos avaliações = custo ~0). NENHUMA API com imposição: só monitor.
- Vercel: NEXT_PUBLIC_RECAPTCHA_SITE_KEY (Config, só Production). src/lib/firebase.ts já liga o App Check quando a variável existe.
- Falta: conferir no console (App Check → APIs) que chegam pedidos verificados antes de pensar em impor; testar no Android e no iPhone. Android TWA usa o mesmo site.
- docs/marketing/kit-indicacao.md: kit pronto (PT/EN/ES), marcado como NÃO PUBLICAR até G0 + C5 + decisão da recompensa.

## 12/12/2026 22h00 — segurança fase 4 (reports/zonas no servidor) + indicação de teste
- Novo POST /api/report: valida o tipo (tabela do servidor), limita 12 reports/10 min por rider (limitesReports/{uid}), calcula confidenceScore e estado a partir do riderScore guardado, grava o report (Admin SDK), +2 de riderScore com teto de 12/dia, e cria/atualiza/reduz zonas automáticas (src/lib/server/clusteringAdmin.ts). Ação `agrupar` para o "ainda está". O app (reportIncident/voteIncident) chama a rota; votos continuam no Firestore (regras já validam).
- Regras Firestore publicadas às 21h55 (ficheiro firestore.rules): incidents.create só admin; risk_zones só admin. Antes de publicar conferi que o editor tinha o mesmo texto do repositório (tamanho e soma iguais).
- Painel admin → Indicados → "Todas as indicações": Mês 1 pago / Mês 2 pago ✓ (POST /api/admin/indicacao, só super admin, transação; mês 2 confirma e soma commissionAmount em referralCredits do indicador, uma vez). Soma de comissões do painel usa o valor real (antes €5 fixo).
- Testes: 103 passam (novo tests/reportScore.test.ts). Auditoria i18n 251 (o painel admin cresceu, é só em português).
- Não testado por mim com login: report novo depois do fecho das regras e os botões Mês 1/2.
- App Check: código pronto (liga só com NEXT_PUBLIC_RECAPTCHA_SITE_KEY), falta ativar a API reCAPTCHA Enterprise (pode pedir faturamento) — à espera do Maurício.

## 12/12/2026 21h15 — 2FA das contas
- Maurício ativou a verificação em 2 passos. Conferido nas abas: Vercel = Active; GitHub = app autenticador configurado + códigos de recuperação vistos; Google zivo.app.ie = passkeys, autenticador, telefone e 10 códigos de segurança. Nada digitado por mim.
- Falta (segurança): App Check (modo monitor), lógica no servidor (pontuação de reports, zonas automáticas, PRO, indicação), backups (Blaze), Next 16.

## 12/12/2026 20h20 — indicação e apagar usuário
- Indicação do teste (Google, e-mail novo) foi gravada em referrals (status signed_up). O cartão só mostrava "confirmadas"; agora mostra também as pendentes (reusa indicacao.resumo).
- Painel admin: o 🗑️ só apagava users/{doc}; ficavam Auth, perfis, referralCodes, referrals (duplicava ao voltar), tokens, presença, grupos. Novo POST /api/admin/apagar-usuario (só super admin, verificado no servidor; recusa apagar a si mesmo ou outro super admin).
- Limpeza manual (com OK do Maurício) no console do Firebase do usuário de teste PpjmUd… (mauricio.cucocoffee): Auth, users, perfis, referrals e referralCodes apagados.
- Erro no iPhone ao "Ativar alertas": messaging/token-subscribe-failed — ainda por investigar.

## 12/12/2026 19h50 — correções do teste no iPhone + Instagram + /beta
- SOS: a animação de entrada anulava o translate(-50%,-50%) e o cartão aparecia cortado à direita antes de pular para o meio. Agora o centro é por contentor flex.
- Menu: o toggle "Compartilhar localização" encolhia (texto comprido) e a bolinha saía; agora o botão não encolhe (como o do Modo escuro).
- Mapa: botão 🟢 N (quantos online) ao lado do tema; só para admin; toca e abre a lista do painel (componente BotaoOnline).
- Bip ao abrir (iPhone): a fonte provável é o aviso do mecânico (bip 880 Hz curto) com pedido antigo no Realtime. Agora só toca com pedido de até 30 s e uma vez por pedido; novo diag `som mecanico-pedido`. Não confirmado: pedir diagnóstico se repetir.
- Dicas de segurança: em PT usa vídeo em português no guia 1 (EpVrlPc5FbI). Não deu para verificar canal e se permite incorporar (limite do WebFetch): o Maurício confirma no celular.
- /beta (inscrição de testers) no ar; o teste de textos fixos foi corrigido (markers i18n-ok em Beta.tsx).
- Instagram @zivoriders: 3 artes EN/PT-BR com logo novo; 1.º post publicado pelo Maurício.

## 12/12/2026 17h40 — segurança fase 3 (grupos)
- Novo /api/grupo (servidor): `entrar` (código) e `sincronizar` (copia members do Firestore para groupMembers/{grupo} no Realtime; só o servidor escreve).
- O app sincroniza ao abrir os grupos e quando a lista de membros muda; sair/remover/fechar/excluir conta também.
- Regras do Realtime: groupLocations, emergencies, groupAlerts, groupChats e groupMembers só para membros. Firestore: grupo só legível por membros/admin; entrar com código saiu das regras (é do servidor).
- Publicadas pelo Claude no console (Realtime 17:3x; Firestore 17:36/17:37) depois de conferir groupMembers preenchido. O Maurício testou SOS e mecânico antes da publicação.
- Vercel: FIREBASE_SERVICE_ACCOUNT conferida (existe).
- Atenção: grupos de quem ainda não abriu o app novo só ganham a lista quando algum membro abrir.

## 12/12/2026 15h35 — Next.js atualizado
- next e eslint-config-next 14.2.0 → 14.2.35 (último da 14). tsc OK, 98/98, build OK, deploy Vercel OK.
- npm audit ainda lista avisos que só fecham no Next 16 (React 19). O app não usa next/image, Server Actions nem middleware, por isso a maioria não se aplica. Migração para o 16 fica como tarefa à parte.

## 12/12/2026 14h20 — testes do Maurício depois das regras da fase 2
- OK: entrar em grupo com código; SOS laptop⇄iPhone e cancelar; mecânico recebe o pedido.
- Corrigido: o próprio autor era avisado (voz + cartão) do seu report → agora fica de fora. Parado em cima de um report na navegação o cartão dizia "0 m à frente" sem perguntar → agora pergunta "ainda está aí?" (< 20 m). Fechar a lista de mecânicos (✕) fecha também o chip e os pinos.
- iPhone a receber SOS sem som: o diagnóstico mostra o alerta a chegar e a fechar sem a fase "tocar". Novo diag `sos recebido` (idade, silenciado, visível) para descobrir no próximo teste.
- Avaliação: aparece depois de o mecânico tocar em Concluído (Meus serviços), não pela chegada.
- Erros React 418/423/425 no iPhone (hidratação, ao reabrir) — sem efeito visível, a ver.
- tsc OK, 98/98, build OK. Não testado no celular.

## 12/12/2026 13h40 — regras da fase 2 publicadas (A3)
- O Maurício publicou firestore.rules e database.rules.json no console; conferido pelo Claude no Chrome (Firestore: versão de hoje 13:34/13:35; Realtime: 69 linhas com as validações novas).
- Falta: testar no app com 2 aparelhos — criar/entrar/sair de grupo, SOS de grupo e cancelar, report + voto, pedir ajuda a mecânico, chat. Se algo falhar, voltar à versão de 9/12 no histórico do Firebase.

## 10/12/2026 — zivo-marketing: kit semanal (pré-lançamento)
- Tema: "Na sua língua, pelo caminho mais seguro" (9 idiomas + rota segura; apoio: SOS de grupo).
- Peças em docs/marketing/2026-12-10.md: 3 posts com roteiro, mensagem PT/EN/ES com zivoriders.com, ação de rua "Café do rider", 5 perfis públicos de Dublin com convite.
- Resultados da semana anterior: primeiro kit, sem dados (falta o nº de riders/cadastros do Painel Admin).
- Nada publicado nem enviado.

## 10/12/2026 — idioma muda o app inteiro (pedido do Maurício)
- Auditoria: só ~14 das 64 telas usavam tradução; ~1.100 textos fixos em PT (menu, mapa, rotas, serviços, grupos, report, indicação, parceiros, PRO, onboarding, conta). es/pl/ro/hi/ar/yo/bn com metade em inglês; apresentação/login só EN/PT; navegação e voz sempre PT.
- Agora: textos por área em src/lib/textos/*.ts (9 idiomas obrigatórios pelo TypeScript), t('area.chave', {vars}) nos componentes e tx() fora deles (src/lib/idioma.ts). Dicionário antigo completado nos 9 idiomas e passado a pt-BR.
- Navegação: instruções, voz, avisos de zona e distâncias no idioma do app; Mapbox/Valhalla pedem o idioma quando suportam (senão inglês do servidor + nossos textos). Em pt igual ao de antes (comparado com o código antigo).
- Tipos de report traduzidos por getters em incidentTypes.ts (ids no banco iguais). SMS do SOS e convite de indicação saem no idioma de quem envia. Erros do Firebase no login viram mensagens traduzidas. Idioma do celular detectado para os 9 (antes só PT).
- Teste novo tests/i18n.test.ts + scripts/i18n-audit.mjs: falha se aparecer texto fixo nas telas dos riders, chave inexistente, idioma incompleto ou PT copiado noutro idioma. tsc OK, 98/98, build OK. Apresentação vista em en/es/pl/ar no Chromium.
- Fica em PT/EN: telas de Admin, Privacidade/Termos (EN+PT), dados do Firestore (nomes de zonas, ofertas), tempo da OpenWeather, árabe sem layout da direita para a esquerda.
- Não testado: telas com login (menu, mapa, navegação) — o login do Google é bloqueado aqui; conferir no celular.

## 09/12/2026 19h — teste PRO 14/30 e segurança fase 2 (OK do Maurício)
- Teste PRO: 14 dias; 30 com código de convite (antes 15 para todos, apesar de o convite prometer 30). Convite com link zivoriders.com e texto em PT-BR.
- Fase 2: regras do Firestore (incidents, groups, alerts, emergencies) e do RTDB (riderPresence, servicePresence, serviceAlerts, groupChats) no repo — por publicar. App preparado antes (donoServico, userId na presença, limites de texto, score ≤ 100) e compatível com as regras antigas.
- Testes: tsc, 89/89, build OK. Regras não testadas em emulador (download bloqueado aqui) → testar no app logo após publicar: criar/entrar/sair de grupo, SOS de grupo e cancelar, report + votar, pedir ajuda a mecânico, chat.

## 09/12/2026 18h40 — teste do Maurício: SOS de grupo laptop ⇄ iPhone
- Resultado: alerta chega nos dois sentidos ✓; aviso "ninguém ativou os alertas" correto ✓. Falha: iPhone que recebe ficava calado; ao tocar em EMERGENCY no iPhone, o alarme do Laptop (que estava na fila) começou a tocar.
- Causa: no iPhone o som só toca depois de um toque. O <audio> desbloqueado trocava de src (silêncio → sirene) e o alarme caía no Web Audio suspenso, que disparava no 1.º toque seguinte.
- Correção: sirene com 0,6 s de silêncio no início; o desbloqueio toca e pára esse mesmo som (sem trocar src). Se o iPhone recusar (NotAllowedError), o alarme fica pendente e toca no próximo toque; o cartão vermelho mostra "🔇 Toque em qualquer lugar da tela para ouvir o alarme". Sem Web Audio "na fila". O listener já não cria o AudioContext.
- Diagnóstico novo: `som` (desbloqueado, desbloqueio-falhou, alarme-a-tocar, alarme-recusado).
- Não testado no iPhone (o Chromium daqui não bloqueia o som como o iPhone).
- Nome "zaZ94Z" no grupo: o perfil público do Laptop grava-se ao abrir o app; recarregar o Laptop e reabrir o grupo no iPhone.

## 09/12/2026 20h30 — SOS de grupo (auditoria S06)
- Descoberto: o push do SOS de grupo nunca chegava (cliente lia tokens dos colegas — regras bloqueiam — e /api/emergency usava a API legada do FCM, desligada). Só via o alerta quem tinha o app aberto.
- Agora: emergência gravada primeiro (id) → /api/emergency com Bearer; servidor confere dono, validade (10 min), membro do grupo, lê tokens dos outros e envia FCM V1 (tipo sos-grupo, urgente, abre /?abrir=groups); grava pushMembros/pushTokens/pushEnviados/pushEm (idempotente). Etapas pin/chat/alerta independentes.
- Tela: "Alerta enviado: quem está com o ZIVO aberto já vê" + depois "Notificação enviada a N aparelhos" ou aviso de que ninguém ativou alertas. Grupo mostra "🔔 Ativar alertas" quando o celular não tem; com permissão, renova o token ao abrir o grupo. SW v7.
- Testes: tsc, 89/89, build OK; API sem sessão recusada. Não testado: push real entre 2 celulares (precisa da chave na Vercel + 2 aparelhos).
- Fica para a fase 2 (regra RTDB nova, precisa OK): groupAlerts por pessoa (dois SOS ao mesmo tempo no mesmo grupo ainda se substituem no banner) e regras de emergencies.

## 09/12/2026 19h30 — regras publicadas, apresentação EN/PT, auditoria P1 (parte)
- A1: Maurício publicou as regras e conferiu o app ("Tudo okay").
- L1: zivoriders.com abre numa apresentação (o que é, 5 funções com textos honestos, como funciona, Criar conta / Já tenho conta), EN ou PT pelo idioma do celular + botão EN|PT. Login/cadastro todo traduzido. Quem já entrou neste aparelho ou vem com ?ref= vai direto ao login/cadastro. <html lang> acompanha o idioma. Botão roxo "Install" do iPhone escondido nestas telas.
- A2 (parte): offline.html só promete o que é verdade (112, SMS) e em PT/EN; service worker v6 deixa de pedir /map, /emergency… (o addAll falhava inteiro e nem a página offline ficava guardada). Ganhos guardados por conta (rs-earnings:uid; os antigos passam para a 1.ª conta). Sair da conta limpa diagnóstico e turno. Diag `sos-enviado` → `sos-canal-aberto`.
- Testes: tsc OK, 89/89, build OK; apresentação e login vistos em Chromium iPhone (pt-BR e en-IE).
- Por decidir (Maurício): teste PRO é de 15 dias no app, mas o convite promete 30 dias.

## 09/12/2026 18h — auditoria SyntaxLab: Prioridade 0 (OK do Maurício: "Podemos")
- Feito: contatos/e-mails pessoais fora do bundle; seeds/migrações fora do app; botão Teste admin removido; links diretos e atalho SOS sem 404; excluir conta com Google; partilha de localização desligada por padrão (+ botão Compartilhar no grupo) e só primeiro nome na presença; política atualizada.
- Regras do Firestore alteradas no repo (service_providers, migrations, perfis delete) — **falta publicar no console do Firebase** (Maurício).
- Testes: tsc OK, 89/89, build OK; /emergency, /map, /groups, /report, /safety-hub → 307 para /?abrir=…; busca no .next/static sem telefones nem e-mails pessoais.
- Não testado: excluir conta com Google no celular (precisa de conta descartável), partilha no grupo com 2 celulares.

## 09/12/2026 12h40 — pedidos do Maurício (vídeo do Google Maps + rua)
- Rotas como no Google: no painel, linhas De/Para tocáveis e ⇅. Tocar em "De" abre: Sua localização, Escolher no mapa (pino fixo no centro, arrastar o mapa, Ok), Casa/Trabalho, recentes e pesquisa. "Para" igual. Partida fora do GPS = botão Simular (aviso roxo + "Usar minha localização"). A barra "Para onde vai?" some com o painel aberto.
- Painel Admin → 🟢 Online: nº de riders com o app aberto agora (sinal a cada 60 s; some ao ir para segundo plano ou 2,5 min sem sinal), quantos navegando, por aparelho, e quem abriu nas últimas 24 h. Grava em users/{doc}.presenca (sem localização) — sem mudar regras do Firebase. Só conta quem abrir a versão nova.
- Seta presa na rotatória: a seta ficava encaixada na rota antiga até 40 m; agora solta logo que o rider começa a sair (afastando) ou enquanto recalcula, e segue o GPS. Diag novo `seta-solta`, `rota-ponto`, `rota-inverter`.
- Testes: tsc OK, 89/89 (novos: seta solta antes do recálculo; ruído mantém a seta; online), next build OK. Painel De/Para e pesquisa vistos em Chromium iPhone com rotas simuladas.
- Não testado: Escolher no mapa e seta na rua (precisa de Mapbox/WebGL e GPS real). Câmara maior/mais clara: à espera da gravação do Google Maps.

## 08/12/2026 13h40 — pedidos a partir da comparação com o Google Maps
- Pesquisa: Casa/Trabalho (tocar = ir direto, ✏️ = mudar), Favoritos, ⭐ nos recentes.
- Rotas: opção "por dentro" (sem autoestrada) junto das alternativas de moto/carro.
- Simulação: "De: Escolher no mapa" no painel de rotas → botão Simular; na navegação aparece 🧪 Simulação, ⏩ 1×/3×/6× e ■ Parar.
- Report: grade de ícones grandes (Polícia, Assalto, Roubo de bike…), janela pequena Desfazer/Pronto (envia sozinho em 5 s), confirmação "X reportado — obrigado".
- Navegação: botão visão geral (por cima do report) → norte para cima, vista de cima do resto da rota; Recentralizar volta.
- Testes: tsc OK, 69/69, build OK. Pesquisa, rotas e report testados em Chromium iPhone com respostas Mapbox simuladas.
- Não testado: visão geral e simulação no mapa real (precisa de Mapbox/WebGL, bloqueado aqui) — testar no celular.

## 07/12/2026 20h30 — pendentes S1, N2, N3 + testes (pedido do Maurício)
- S1 SOS rápido: GPS fresco ao abrir; 1 toque = SMS a todos os contactos (sem dados); WhatsApp por contacto com +353 automático (antes "087…" dava inválido e o 2.º contacto era bloqueado pelo browser); Partilhar como plano B; diag `sos-aberto` / `sos-enviado`.
- N2: mapa noturno com ruas realçadas (contraste 1,3 → 2,5; principais 3,8), fundo mais escuro.
- N3: Eircodes encontrados guardados no telemóvel (300); sessão Mapbox renovada após cada escolha. Nota: a pesquisa antiga dentro do MapView é código morto (nunca abre).
- Testes: tsc OK, 59/59 (novos tests/sos.test.ts e tests/eircode.test.ts), next build OK, todas as páginas 200, ecrã SOS visto em Chromium 375 px com GPS simulado.
- Não testado: SMS com 2 contactos no iPhone (formato sms:/open?addresses=), mapa noturno real (precisa de token Mapbox/rua).
- Pendente: mudanças de layout — o Maurício ainda não disse quais.

## 01/12/2026 — link de navegação direto (pedido do Maurício)
- Novo: `https://ridershield.vercel.app/?dest=EIRCODE` (também `?q=`, "lat,lng" ou morada) abre o ZIVO no destino com a escolha rota segura/rápida. Usa o mesmo caminho do Partilhar/`?address=`.
- No Android a TWA já abre os links do domínio (intent-filter autoVerify + assetlinks.json).
- Diag `link-navegacao` regista quando o link é usado.
- tsc OK, testes 53/53. Falta: teste real no telemóvel com a rota CUCO de hoje.

## 29/11/2026 14h30 — pedidos da rua
- Confirmado pelo Maurício: áudio do WhatsApp já não é interrompido.
- Diagnóstico 13:49–14:07 (2b837c3): 2 navegações, 0 recálculos, máx. 20 m fora da rota, sem erros.
- Bike igual ao Google (Stocking Lane, 11 vs 12 min).
- Feito: SOS 58 px vermelho; modoRota segura/rapida com botão de troca (rapida = segue o rider nos recálculos); _perfil cycling → linha verde.

## 29/11/2026 14h — diagnóstico iOS 12:58–13:41 (811d034 → c5d7511)
- Zoom: 13:31 rider escolheu 16,14 com auto 16,1 (bias 0,04) → padrão novo certo. Antes da atualização afastava até ao limite (−1,5).
- Recálculo: deteção a 14 m e 22 m; pedidos 1033 ms, 116 ms e 2842 ms (este com zona na rota rápida). Correção: rota rápida provisória se a segura passar de 1,2 s (diag recalculo-provisorio / recalculo-seguro-ms).

## 29/11/2026 13h — vídeo e capturas ZIVO vs Google
- Câmara: zoomPorVelocidade −0,3 a −0,5; aproximação só < 130 m da manobra (+0,7 / rotunda +0,85); inclinação mínima 32°. Bias do rider recomeça (v5).
- Bike: fetchMapboxRoutes(cycling) junta cycling + driving sem motorway, retime a 17,5 km/h, sem congestion; Valhalla bicycle use_roads 0.7. Custo: 2 pedidos Mapbox por rota de bike.
- Moto já bate com o Google (12 vs 13 min; 8 vs 9 min).
- Testes 53/53, build OK.

## 29/11/2026 — N1/N2 (pedido do Maurício antes do teste de rua)
- Áudio: AudioContext deixou de ser ativado a cada toque (pausava o WhatsApp); suspende-se depois de cada som. Voz desligada guardada no aparelho (também nos avisos fora da navegação).
- Recálculo: transversal com GPS bom a ~14 m; espera 4 s (saída clara) em vez de 8 s; diag `recalculo-ms` mede a demora do pedido.
- Linha azul: alternativas com beforeId da rota (estavam por cima → pedaços cinza).
- Câmara: zoom +0,85/+1 e inclinação 48°→22° ao abrandar perto de viragens.
- Testes 51/51, tsc OK, next build OK. Falta: teste de rua.

## 29/11/2026 — sessão com o Maurício
- Skills base gravadas (contexto, orquestrador, skill-forge).
- Gantt sincronizado com o GitHub; fase 5 (skills), marco G0 "APP PRONTO PARA USO", tarefa Z1 e separador Equipa.
- Auditoria: 48/48 testes de navegação OK, `tsc` OK. Menu: só as Dicas de segurança têm "em construção".
- A seguir: M1 (Dicas de segurança), Z1 (cobertura de Dublin no admin), N2 (ruas no mapa noturno).

## 17/12/2026 — conversa com o Maurício (caso "bike roubada")
- `zivo-contexto`: carregou o contexto e orientou a resposta (como o ZIVO supera o grupo de WhatsApp).
- `zivo-marketing`: rascunho `docs/marketing/bike-roubada-caso-real.md` (2 posts, mensagem para grupos, dica de segurança). Nada publicado; sem print, nomes ou telefones.
- BACKLOG: nova seção "Ideia 2026-12-17 — Alerta de bike roubada" (fora do Gantt; não entra antes de Z1, M1, N2, S1). Não mexi em código, regras nem Gantt de tarefas.

