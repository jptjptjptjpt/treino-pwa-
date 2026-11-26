# Suíte headless do modo treino

Testes de ponta a ponta do PWA (`index.html` + `app.js`) rodando em um Chromium
headless de verdade, contra um mock em memória da API v2 do wger e do allauth
headless. Sem dependências npm: só Node 18+ e um Chromium/Chrome instalado.

O objetivo é cobrir o que dá errado com mais frequência no uso na academia —
prescrição por iteração, edição de série já registrada, RIR, cardio, descanso,
cronômetros, consolidação no "Concluir", cancelamento do treino, idiomas e
layout em 360 px — e falhar com `exit != 0` quando algo regride.

## Rodar

```sh
cd treino-pwa
node tests/run.js
```

Saída: uma linha `PASS`/`FAIL` por verificação, o resumo `N/M verificações OK`
e, em caso de falha, a lista de verificações quebradas com o valor esperado e o
obtido. Código de saída `0` quando tudo passa, `1` quando alguma verificação
falha e `2` quando um cenário quebra por exceção (timeout, elemento ausente).

Requisitos:

- Node 18 ou mais novo (`fetch` e `WebSocket` nativos; testado no 22).
- Chromium ou Chrome. O binário é procurado no `PATH` (`chromium`,
  `chromium-browser`, `google-chrome`, `google-chrome-stable`); para apontar
  outro, use `CHROMIUM=/caminho/do/binário node tests/run.js`.

Portas (todas em `127.0.0.1`, sobrescrevíveis por variável de ambiente):

| Variável | Padrão | Para quê |
|---|---|---|
| `APP_PORT` | `8891` | servidor estático que serve a raiz do repo |
| `MOCK_PORT` | `8890` | mock da API v2 + allauth |
| `CDP_PORT` | `9334` | porta de depuração do Chromium |

O perfil do Chromium é um diretório temporário criado a cada execução e apagado
no `finally`, junto com o processo do navegador e os dois servidores. Uma
execução completa leva cerca de 1 min.

## Como está organizado

| Arquivo | Papel |
|---|---|
| `lib.js` | infraestrutura: servidor estático, descoberta e subida do Chromium, cliente CDP mínimo, relógio fixo, criação/fechamento de aba, `evaluate`/`waitFor` e o contador de verificações |
| `mock.js` | mock da API: rotinas, sequências computadas, traduções, logs e endpoints de controle (`/__log`, `/__reset`, `/__fail`) |
| `run.js` | os cenários (`c0Login` … `c37AquecimentoAdaptativo`), os helpers de interação e o `main()` que sobe tudo, roda na ordem e decide o código de saída |

### Mock da API

Dados fixos, pensados para os cenários:

- **Rotinas**: `1 Rotina A — Força`, `2 Rotina B — Cardio`, `3 Rotina C —
  Descanso`, mais `9 Template — Full Body` com `is_template: true` — que só
  aparece na listagem quando o app **não** manda `is_template=false`. O cenário
  de login usa isso para provar que o filtro foi aplicado.
- **Sequência da rotina 1**: dois dias. `2026-10-23` (iteração 1, dia 11):
  3×8 de supino a 50 kg, descanso 40 s, RIR 2, superset rosca 30 kg + tríceps
  20 kg e um aquecimento com peso nulo. `2026-10-24` (iteração 2, dia 12):
  51,25 kg, descanso 80 s, RIR 1.
- **Sequência da rotina 2**: um dia de cardio (iteração 3, dia 30), slot 600,
  exercício 20, alvo de 10 min, unidade 4 (minutos).
- **Sequência da rotina 3**: um dia `is_rest`.
- **Traduções**: pt-BR para os exercícios 10–13 e 20; inglês (`language=2`) e
  espanhol (`language=4`) só para o 10 — é assim que o cenário de idiomas
  confere o fallback pt-BR dos demais.
- **Último log**: `GET /workoutlog/?exercise__in=...` devolve um log antigo de
  45 kg no exercício 10, para provar que a prescrição da iteração vence o
  histórico.
- **Escrita**: `POST /workoutlog/` devolve ids a partir de `1000`;
  `POST /workoutsession/` devolve `900`; `PATCH`/`DELETE` respondem 200/204.
- **Login**: aceita `teste`/`segredo` e devolve um token no formato do allauth
  headless; qualquer outra credencial recebe 400 com a mensagem real do allauth.

Endpoints de controle (fora de `/api`):

| Rota | Efeito |
|---|---|
| `GET /__log` | `{ entries, token }`: todas as requisições vistas, na ordem, com método, caminho (com query) e corpo JSON |
| `GET /__state` | `{ sessions, logs }`: registros persistidos pelo mock, com seus UUIDs/ids |
| `GET /__reset` | limpa o log, as falhas programadas, sessões/logs e reinicia os ids |
| `POST /__fail` | programa falhas: `{ method, match, count, status }` — as próximas `count` requisições cujo caminho contenha `match` respondem `status` antes de gravar; com `after: true`, a gravação acontece e só a resposta falha |

### Plano adaptativo no mock

O onboarding não pede nada: quando o catálogo chega, `TreinoPlan.inferConfig`
escolhe a rotina base e o cardio opcional, e o plano é gravado e fechado
sozinho. Com as rotinas do mock isso significa **base `1 Rotina A — Força`**
(primeira rotina, nenhuma casa com `full body`/`superiores`) e **opcional
`2 Rotina B — Cardio`** (única cujo *nome* casa com `/cardio|esteira|caminhada|treadmill/i`;
descrição nunca conta). Templates (`9 Template — Full Body`) são ignorados, e a
opcional nunca repete a base. Na produção o mesmo motor acha `Treino 2 — Full
Body` e `Cardio — Esteira`.

Consequências para escrever cenários:

- Não espere a folha de configuração abrir no primeiro uso — ela só aparece
  quando não há como inferir a base (catálogo vazio ou ilegível). Para mexer na
  configuração, clique em `#plan-settings`.
- `C34`/`C35` contam com os padrões inferidos (terça/sábado, 20:15–21:45); quem
  precisa de outro dia abre a folha e salva.
- O aquecimento do dashboard gira por `baseDone % 3`: variante A sem conclusão
  base, B depois da primeira, C depois da segunda. Com sono ruim ou energia
  "cansado" no check-in (`#plan-pre-sleep`/`#plan-pre-energy`) o bloco troca
  para a variante leve `d` e mostra o motivo em `.plan-warmup-why`; as demais
  respostas mantêm a rotação. Todas as variantes começam com 5–8 min de
  esteira fácil (`.plan-warmup-easy`) e trazem três itens em
  `.plan-warmup-list`.
- `C36` simula falha de gravação com uma flag de `localStorage`
  (`treino.test.failPlanSave`) que um script de `Page.addScriptToEvaluateOnNewDocument`
  lê para trocar `TreinoDB.putPlan` por uma rejeição — assim a falha atinge
  também o auto-default.

### Determinismo

Cada aba recebe, via `Page.addScriptToEvaluateOnNewDocument`, um `Date`
substituído por um relógio **fixo no dia do cenário** (`isoDate + T10:00:00Z`)
que avança em tempo real. Assim a tela sempre abre na mesma data da sequência
do mock (as datas são conferidas em horário local) sem congelar cronômetros e
descanso — o teste de descanso regressivo depende de o tempo andar. O fuso do
navegador é fixado em `America/Sao_Paulo` via
`Emulation.setTimezoneOverride`, então a suíte roda igual em qualquer máquina.
O mesmo script força `window.confirm` a responder `true`.

Cada cenário abre uma **aba nova** (`/json/new`) e limpa
`service_workers,cache_storage,local_storage,indexed_db` para a origem do app,
então service worker, preferências e rascunhos começam limpos. Para testar
retomada, o reload acontece dentro da mesma aba; cenários de múltiplas abas usam
uma aba relacionada sem limpar o armazenamento compartilhado.

## Cenários

| Cenário | Cobre |
|---|---|
| `C0` | login: validação local sem requisição, credencial inválida com a mensagem traduzida, login válido, lista sem templates, `POST` de login e filtro `is_template=false` na API |
| `C1` | rotina de força na iteração 1: valores por série (kg, reps, RIR), chip do esquema, superset, progresso, cronômetro que avança, confirmação de série (`POST` com `iteration`, alvos e `rir`), descanso 40 s, edições com `PATCH`, retomada após reload e preservação do rascunho quando uma sincronização fica pendente |
| `C2` | iteração 2 em sessão nova (`2026-10-24`): peso 51,25, descanso 1:20, RIR 1, `iteration: 2` no `POST` |
| `C3` | cardio: tempo e distância, `POST` por parte, `PATCH` ao editar, `DELETE` ao limpar, `iteration` do dia |
| `C4` | cancelar treino de cardio: um `DELETE` da sessão remove os logs em cascata e limpa o rascunho |
| `C5` | cancelar treino de força: "Voltar" e clique no fundo mantêm a sessão; confirmar apaga a sessão e os logs em cascata, limpa o rascunho, para cronômetro e descanso, esconde as ferramentas e mostra o toast |
| `C6` | dia de descanso: aviso, sem blocos, "Concluir" desabilitado e ferramentas escondidas |
| `C7` | idiomas: pt-BR → inglês → espanhol → pt-BR no seletor das rotinas, com tela de treino, nomes traduzidos, fallback pt-BR, `<html lang>`, `localStorage` e persistência após reload |
| `C8` | viewport 360×800: sem overflow horizontal nas rotinas, no treino e na folha de cancelamento; botões "Cancelar treino", "Concluir" e o painel do sheet dentro da tela |
| `C9` | menu "⋯": abre no toque, itens e estados do toggle, link para a interface web completa em nova aba sem `opener`, fecha com Escape e com clique fora, presente também no histórico |
| `C10` | modo estendido em 1280×900: persiste a escolha, rotinas em 2+ colunas, treino em duas colunas com a coluna lateral (séries e cronômetros), sem overflow, desliga e volta ao cartão |
| `C11` | modo estendido ligado em 360×800 continua mobile: menu oculto, uma coluna, coluna lateral oculta e séries dentro do exercício |
| `C12` | falha de `DELETE` ao cancelar: mantém a tela e o rascunho do treino e mostra erro em vez de confirmar o cancelamento |
| `C13` | falha de `PATCH` seguida por outra edição bem-sucedida: preserva a pendência e reconcilia todos os valores ao concluir |
| `C14` | ativação do service worker: remove caches antigos do Treino sem apagar caches de outras aplicações na mesma origem |
| `C15` | criação local-first com UUID nativo, rascunho no IndexedDB e retomada após reload sem duplicar sessão/log |
| `C16` | edição com falha: revisão pendente e indicador de erro sobrevivem ao reload e convergem sem duplicar |
| `C17` | `POST` que grava no servidor mas cuja resposta falha (`after:true`): recuperação por `GET` do UUID sem duplicata |
| `C18` | concluir drena a fila, envia `datetime_end`, preserva os logs e apaga o rascunho |
| `C19` | cancelar faz um único `DELETE` da sessão e o servidor remove os logs em cascata |
| `C20` | migração de rascunho legado de `localStorage` para IndexedDB, preservando ids numéricos e removendo a cópia antiga só após gravar |
| `C21` | cardio com UUIDs separados para tempo/distância e remoção do tombstone após o `DELETE` |
| `C22` | concluir offline mantém `closePending` e a sessão aberta; reconexão sincroniza, fecha e apaga o rascunho |
| `C23` | falha no `DELETE` da sessão preserva treino/rascunho; retry cancela em cascata |
| `C24` | cold start sem API: catálogo por usuário e blocos do rascunho renderizam offline; edição persiste e converge com o mesmo UUID quando a API volta |
| `C25` | reabrir um treino com `closePending` cancela o fechamento automático; nova edição exige um "Concluir" explícito para fechar e apagar o rascunho |
| `C26` | duas abas relacionadas recebem criações/edições via `BroadcastChannel` e convergem para um único log/UUID |
| `C27` | token de acesso expirado é renovado uma vez; rascunho, sessão e log permanecem intactos e a edição reutiliza o mesmo UUID |
| `C28` | preparação offline: estados do painel, cópias de força/cardio/descanso, isolamento por dono e falha parcial preservando cache antigo |
| `C29` | animação `sync-complete` só na transição `syncing → ok`, com remoção automática e sem reexecução em updates repetidos |
| `C30` | cold start sem API: abrir força/cardio/descanso preparados sem rascunho e registrar no dia/iteração corretos |
| `C31` | painel offline em inglês/espanhol e sem overflow em 360 px |
| `C32` | plano adaptativo: onboarding sem prompt (a inferência escolhe `Rotina A — Força` como base e `Rotina B — Cardio` como opcional, grava e fecha a folha sozinha), folha só abre em "Configurar" já com a escolha inferida, plano persistido por dono (sem vazar para outro usuário, e sem sobrescrever a escolha base-only do dono), próximas datas, aquecimento rotativo (variante A → B conforme as sessões base concluídas), check-ins de pré-sono/energia e esforço/humor em uma única conclusão idempotente ao reabrir, cardio que não progride com treino intenso e sono ruim, limpar bem-estar preservando a conclusão, e painel após reload |
| `C33` | conclusão adiantada consome a data planejada e a próxima base conta da data real + 7; plano nasce configurado (folha fechada), dashboard e folha de configuração abrem offline após reload, com salvamento local refletido no painel |
| `C34` | painel do plano a 360 px (dashboard e folha sem overflow) e renderização em inglês e espanhol, incluindo a sessão opcional de cardio e o título do aquecimento traduzido |
| `C35` | agenda "Próximos 7 dias" acima da lista de 4 semanas: auto-configuração entrega os dias que a agenda espera, sete dias locais consecutivos, base de 27/10 e opcional de sábado com rotina e horário, dias livres como "Recuperação / sem treino", traduções pt-BR/en/es, semântica de lista e ausência de overflow a 360 px |
| `C36` | falha ao gravar o plano (`putPlan` rejeitando, inclusive no auto-default): o painel volta ao primeiro uso com o aviso de armazenamento e o toast de erro, sem abrir a folha, sem "Plano salvo" e sem nada no IndexedDB; desligada a falha, o reload auto-configura de novo; no salvamento manual a folha fica aberta com o erro de gravação e o foco na rotina base, e com o `putPlan` original restaurado o retry fecha a folha, mostra o toast, persiste sob o dono da conta e configura o painel, sobrevivendo ao reload |
| `C37` | aquecimento adaptativo: sem check-in começa em A; "Dormi mal" troca o bloco para a variante leve `d` (três itens novos e o motivo em `.plan-warmup-why`) mantendo o lead de esteira e a nota, e os selects preservam as respostas após o re-render; "disposto" volta à variante A sem reload, "Cansado" volta à leve e energia "okay" mantém a rotação; o check-in do painel não grava conclusões no plano |

## WebKit e iPhone

O preflight opcional em Playwright WebKit usa ferramenta de desenvolvimento
isolada da suíte principal:

```sh
npm ci
npx playwright install webkit
npm run test:webkit
```

Ele cobre o motor WebKit no Linux, não o ciclo de vida real de um PWA no iOS.
Neste servidor, se a validação de bibliotecas do host falhar após instalar as
dependências de sistema, use o workaround já validado:
`PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 npm run test:webkit`.
A regressão física no iPhone está em [`IOS_REGRESSION.md`](IOS_REGRESSION.md).

## Adicionar um cenário

1. Se precisar de dados novos, acrescente-os em `mock.js` (sequências, rotinas,
   traduções). Prefira reutilizar as rotinas existentes: os ids e as datas já
   são referência nos outros cenários.
2. Escreva `async function c9Algo()` em `run.js` seguindo os existentes:
   `await resetMock()`, `const s = await openSession({ date: '2026-10-23' })`,
   corpo com `read(s)`/`click`/`fillSet`/`clickSet`/`waitFor`, e `finally { await
   close(s) }`.
3. Use `check(nome, condição, detalhe)` para verificações pontuais e
   `checkEq`/`checkIncludes` para comparações; o nome deve começar pelo id do
   cenário (`C9 ...`).
4. Chame a função nova em `main()`, depois dos cenários existentes.
5. Rode `node tests/run.js` até `N/N verificações OK`.

Para esperar a rede, prefira `waitPostLogs(n)`/`waitPatchLogs(n)` (contam
requisições no `/__log`) a `sleep` fixo; `sleep` fica para animações e para o
relógio andar (`C1` espera 2,2 s para ver o cronômetro mudar).
