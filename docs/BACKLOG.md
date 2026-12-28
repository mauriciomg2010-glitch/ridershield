# ZIVO — backlog fora do Gantt

Ideias e tarefas novas (do radar, dos testes de rua ou da conversa). O orquestrador promove para o Gantt quando entram no plano.

- [x] Dicas de segurança: trocar o bloco "vídeos em construção" por conteúdo que funciona (M1).
- [x] Painel Admin: vista "Cobertura de Dublin" por distrito postal (Z1).
- [ ] Mapa noturno: realçar ruas (N2).
- [ ] Domínio próprio (ex.: zivo.ie) → Vercel + domínio de envio no Firebase (emails de noreply@zivo…, link sem "ridershield").
- [ ] Distribuição/pré-venda (sugestão do primo do Maurício): lista "Riders Fundadores" com preço Pro garantido, sem cobrança antes da Play Store. Só depois do G0, se o Maurício quiser antes, avisar.
- [ ] iPhone "Undo Paste" ao abanar na navegação: procurar solução que não parta a colagem de links do Google Maps (tentativa de 29/11 revertida).
- [x] Link de navegação direto `/?dest=EIRCODE` para abrir o ZIVO a partir de links (rota diária do Maurício na CUCO) — 01/12.
- [ ] Se o link abrir no Chrome em vez da app instalada pela Play Store: juntar ao `assetlinks.json` a impressão digital da chave de assinatura da Play (App signing), além da chave de upload.
- [ ] Seguradoras parceiras com link de comissão: falar com Bikmo (e-bike, afiliado Webgains), Zego (scooter/moto delivery), RideSure/NFP Ireland (delivery), Qover. Trocar os cards fixos do Centro de segurança por links rastreados quando houver acordo.
- [x] Dicas de segurança: 1 vídeo do YouTube por guia (07/12).
- [ ] Trocar vídeos por influencers de Dublin (em PT/EN): basta mudar `video.id` em src/app/safety-tips/page.tsx.
- [ ] Revisar Zonas (tela): lista e filtros 6h/12h/24h + Calor; decidir se fica só o mapa de calor de reports.
- [ ] Paradas na rota (Adicionar parada A/B/C, arrastar para reordenar, tempo total) como no Google Maps — vídeo do Maurício 09/12.
- [ ] Câmara da navegação maior/mais clara como o Google — o Maurício vai mandar gravação do Google Maps a navegar.
- [ ] Recálculo na rotatória: comparar com o Google com diagnóstico (o Maurício vai gravar os dois). A seta já não fica presa (09/12).
- [ ] Segurança: riderPresence (RTDB) guarda nome + localização legível por qualquer conta logada — rever na fase 2.

- Logo ZIVO 120x120 na tela de login do Google (Google Auth Platform → Branding): pronto para subir (gerado de public/icons/v2/zivo-512.png), mas pede nova verificação (2–5 dias). Maurício decidiu esperar (09/12) — fazer perto da Play Store.

## Radar 2026-12-14
Fontes abertas nesta execução (nada aqui toca em código ou regras):
- [radar] Custo da busca de moradas no Mapbox: relato de terceiro (usagepricing.com, 06/12) diz que o Search Box passou a cobrar a taxa "preview" (US$3/1.000 sessões após 500 grátis; US$1/1.000 requisições após 50.000 grátis; antes US$11,50 após 2.500 grátis). Confirmar em mapbox.com/pricing e na conta do ZIVO; depois rever cache/debounce da busca (meta ~€0–60/mês com 1000 riders).
- [radar] Play: política de 15/07/2026 exigia target API level até 31/08/2026. Conferir o target do TWA `app.zivo.rider` antes de gerar o .aab de teste fechado.
- [radar] Concorrência: Waze lançou (10/11/2026) alertas de ciclistas para motoristas via Garmin LiveTrack, com opt-in; e modo moto (13/07/2026) só em AR/BR/CO/MY/MX/PE/PH, não na Irlanda. Ideia: mensagem "o rider avisa o motorista" só como estudo depois do lançamento.
- [ ] Paradas na rota (já pedida em 09/12) sobe de prioridade: é o pedido que mais se repete nos vídeos do Maurício.
- [ ] Fechar a série "zonas finas / canal": pedir .json do próximo teste no Royal Canal para confirmar a hipótese 2 (`zona-so-passagem`) antes de mexer mais.

## Ideia 2026-12-17 — Alerta de bike roubada (caso real no grupo "Riders Mundo Afora")
Origem: um rider teve a bike roubada em Dublin; o AirTag apontava Usher Street e o grupo de WhatsApp virou caos (pedidos de "loc tempo real", descrição solta, 35 online do mundo todo, tudo enterrado no chat).
- [ ] **Alerta de bike roubada (versão mínima, junto do S1/SOS):** rider toca "Roubaram minha bike" → foto, cor/modelo, última posição → push só para riders num raio de 2–3 km (opt-in) → botão **"Avistei"** (ponto + hora + foto) → o dono vê o rastro de avistamentos → botão **"Recuperada"** fecha o alerta. Alerta fixo no topo, nunca enterrado.
- [ ] Localização ao vivo **com prazo** (ex.: 1 h) e só para os riders do alerta; expira sozinha.
- [ ] Aviso de segurança na tela: não confrontar o ladrão; ligar 999/112 e passar a posição à Garda; guardar nº de série e fotos da bike.
- [ ] Mapa de roubos de bike por zona e horário → alimenta as zonas de risco (Z1) e é dado valioso para seguradoras (ligar com `zivo-parcerias`).
- ⚠️ Antes de construir: **não mexer em regras do Firebase / dados de utilizadores sem aprovação do Maurício**. O alerta precisa de coleção nova + regras; privacidade (localização de terceiros, fotos) revista pela `zivo-seguranca`. Não entra antes de Z1, M1, N2 e S1.
- [ ] Marketing: caso real anonimizado → `docs/marketing/bike-roubada-caso-real.md` (rascunho, nada publicado).
- [ ] **Conceito "Caça-bike" (ideia do Maurício, 17/12, estilo Pokémon Go):** quando há alerta de bike roubada, riders interessados tocam em "Entrar na busca" → vêem no mapa o ponto/rastro da bike e **todos os outros riders que entraram** (contador de quantos estão na busca). Regras de segurança a desenhar ANTES de construir: (1) modo **observar e avisar, nunca abordar** (sem botão de "ir buscar"); (2) alerta só vira "busca" com **verificação** (foto da bike, conta com tempo de uso, nº de série/ocorrência Garda opcional) para ninguém criar alerta falso para atrair riders; (3) posições dos participantes só visíveis para quem está na busca e **expiram** (ex.: 1 h); (4) limite de participantes e raio; (5) o dono controla início/fim; (6) botão para ligar 999/112 / avisar a Garda sempre à vista; (7) a posição da bike pode revelar a casa do ladrão ou de um inocente — evitar acusações públicas, mostrar "bike avistada aqui", não "ladrão mora aqui". Posição do AirTag: o ZIVO não lê o Find My; o dono compartilha por link/ponto manual (confirmar com `zivo-radar` como o iPhone permite). Revisão obrigatória da `zivo-seguranca` (RGPD/localização de terceiros). Nome para marketing: avaliar "Resgate" em vez de "Caça".


## Radar 2026-12-21
Melhorias propostas (nada muda código nem regras; não passam à frente de Z1, M1, N2 e S1):
- [ ] [radar] Dica de segurança "Sua e-bike é legal?": pedal assistido, 250 W contínuos, corta a 25 km/h, sem acelerador (https://irishcycle.com/2026/10/12/with-pedals-or-not-gardai-deliver-warning-on-bicycle-shaped-objects-counted-as-mopeds, baseado no Departamento de Transportes). Motivo: a Garda apreende bikes fora disso. Conferir em fonte oficial antes de publicar.
- [ ] [radar] Pontos de risco de TRÂNSITO (cruzamentos, camiões) separados das zonas de crime, começando em modo estudo. Motivo: ciclista morreu em colisão com camião em Kimmage Road West, D12, em 15/12 (https://irishcycle.com/2026/12/15/man-in-his-40s-died-after-rush-hour-crash-involving-truck-driver-in-dublin-this-morning). Causa não apurada: não marcar o local como perigoso só por isso.
- [ ] [radar] Uma ronda única de teste na rua com roteiro (canal, alternativas, cor da rota, SOS no iPhone). Motivo: várias entregas de 13/12 estão "falta testar".

Alertas e verificações:
- Play: anúncio de 09/12/2026 cria limites de memória e de otimização DEX (apps com mais de 10 MB de DEX) a partir de 15/02/2027 (https://support.google.com/googleplay/android-developer/answer/19029379). Conferir no Android vitals quando houver teste fechado.
- Play: `android/app/build.gradle` já usa targetSdk 36 (item do radar de 14/12 sobre target API: conferido no código).
- Diretiva europeia do trabalho em plataformas: prazo de 02/12/2026; a Irlanda não tinha transposto em 03/12 (https://www.adarehrm.ie/trending-news/platform-work-directive-transposition-deadline-missed).
- npm: mapbox-gl 3.37.1 (15/12) e firebase 13.5.1 (14/12); o package.json pede firebase ^10. Notas de versão não foram lidas; sem mudança agora.

Sugestões e problemas repetidos (BACKLOG + RELATORIO):
- Navegação como o Google: paradas na rota, câmara maior, recálculo na rotatória, mapa noturno.
- Avisos de zona junto ao canal (3 correções em 13/12; falta confirmar na rua).
- iPhone: bipes e som do SOS (falta confirmar no aparelho).
- Bike roubada: alerta aos riders próximos (ideia de 17/12).

## Radar 2026-12-28
Fontes abertas nesta execução (nada muda código nem regras; não passam à frente de Z1, M1, N2 e S1). Semana calma: nenhuma das páginas lidas é de 14–28/12. A página dos riders da Deliveroo Irlanda (right-to-ride-safely) não foi lida (redirecionamento bloqueado).
- [ ] [radar] Paradas na rota (A/B/C, reordenar, tempo total): continua o pedido que mais se repete (vídeo de 09/12) e é o que o Google Maps já faz. Manter no topo da fila de navegação.
- [ ] [radar] Estudo de comando por voz mãos-livres (ETA e próxima curva) para a bike: o Google Maps levou o Gemini à navegação a pé e de bike em 29/01/2026 (https://blog.google/products-and-platforms/products/maps/gemini-navigation-biking-walking/). Só estudo; custo de API a medir.
- [ ] [radar] Preparar o texto da declaração de localização (precisa vs aproximada) do Data safety do Play antes do teste fechado. Motivo: política de 15/07/2026 pede mais clareza nisso (https://support.google.com/googleplay/android-developer/answer/17134731). Ligar com `zivo-seguranca`.
- Já registado antes e confirmado: Waze alerta de ciclistas via Garmin (10/11/2026, https://9to5google.com/2026/11/10/waze-cyclist-alerts-rolling-out/), só para motoristas e com opt-in.
- Sem números: riders ativos e cadastros não estão acessíveis a esta execução (meta 5.000).
