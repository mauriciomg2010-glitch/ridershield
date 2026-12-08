# ZIVO — decisões recentes (lido por todas as skills)

- 29/11/2026: Recrutamento de testers e teste fechado EM ESPERA até o Maurício dizer **"APP PRONTO PARA USO"**. Antes disso: zonas de risco de Dublin completas (Z1), menu 100% (M1), bugs de navegação (N2), SOS rápido (S1).
- 29/11/2026: O Maurício quer acompanhar o trabalho de cada skill: atualizar o separador "Equipa" do Gantt (arrays EQUIPA e LOG em docs/zivo-gantt.html) a cada tarefa e dizer no chat o que cada skill fez.
- Zonas de risco: vêm todas do Firestore (`risk_zones`), desenhadas no Painel Admin > Editor de zonas. Leitura exige login; Claude não as vê diretamente.
- 01/12/2026: Link de navegação oficial do ZIVO: `https://ridershield.vercel.app/?dest=<Eircode | lat,lng | morada>`. O diário de bordo CUCO passa a mandar a rota do dia também neste formato (teste diário real).
- 07/12/2026: O Maurício é **brasileiro**: escrever em português do Brasil (tela, celular, contato — nunca "ecrã", "telemóvel").
- 07/12/2026: SOS simplificado a 3 ações (Avisar contatos por SMS, Ligar 112, Estou bem); WhatsApp/outro app só como atalhos pequenos.
- 07/12/2026: "Sugestões da comunidade" removidas do Centro de segurança (eram exemplos fixos). Locais perigosos entram por Report.
- 07/12/2026: Oficinas/categorias no mapa somem sozinhas ao sair do mapa, escolher destino ou navegar.
- 07/12/2026: Seguradoras = fonte de receita por link/comissão. Na Irlanda, distribuir seguro exige registro no Central Bank (IDR 2018); começar por programas de afiliado/indicação das próprias seguradoras (Bikmo via Webgains, Zego, RideSure/NFP) ou anúncio pago fixo, e confirmar com cada uma o que é permitido.
- 08/12/2026: Referência de UX = Google Maps. Feito: atalhos Casa/Trabalho + Favoritos (localStorage `zivo-lugares-v1`), alternativa "por dentro" (moto/carro pede também `exclude=motorway`; entra se ≤1,6× mais lenta e diferente — `src/lib/navigation/altRotas.ts`), report com Desfazer/Pronto (5 s) e confirmação, botão visão geral na navegação.
- 08/12/2026: Simulação A→B: `store.simulando` liga o simulador (src/lib/navigation/simulador.ts, 30 km/h moto, 17,5 bike). Enquanto ligado: GPS real em pausa, nada publicado em grupos/presença, sem reports, viagem não vira "caminho habitual", SOS só usa GPS fresco.
- Ideia guardada (não agora): lugares para estacionar, como no Google.
- 08/12/2026: Login com Google ativo no código (Firebase: ligar o provedor Google). Perfil criado na 1.ª entrada em AuthContext. Apple só quando houver app iPhone; Facebook adiado.
- 08/12/2026: Emails do Firebase: modelos com botão em docs/emails (colar na consola). Maurício vai comprar domínio próprio para o ZIVO.
