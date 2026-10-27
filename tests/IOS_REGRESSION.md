# Regressão manual no iPhone — rascunhos locais (IndexedDB) e outbox

Checklist para validar, em um **iPhone físico**, o PWA Treino instalado contra uma
instância de teste do wger, com o novo armazenamento local-first: rascunho do
treino e fila de saída (outbox) em IndexedDB, sincronização idempotente por UUID.

> **WebKit de desktop não é substituto.** Safari/WebKit no macOS, Chromium
> headless, simulador de iPhone ou "modo responsivo" não reproduzem o ciclo de
> vida do PWA instalado no iOS (suspensão do processo, despejo de armazenamento,
> atualização do service worker, abertura standalone e IndexedDB no dispositivo).
> Esses testes podem complementar, mas **não assinam** esta regressão.

> **Exige um build de teste aprovado e implantado.** A instância existente só
> pode ser usada com aprovação explícita e conta/dados exclusivos de teste.
> Sem ambiente e conta identificados, a execução é inválida.

> **Não use credenciais reais nem dados pessoais de produção.** Use conta(s)
> dedicada(s) de teste; senha fica no cofre aprovado, nunca neste documento.
> Não registre tokens, cookies, nomes, e-mails ou treinos reais em evidências.

## 1. Pré-requisitos e aprovação

Preencha antes de começar. Se qualquer item obrigatório não estiver atendido,
**pare** e devolva ao responsável pelo build.

- [ ] Build de teste aprovado: referência da aprovação: `________________`
- [ ] URL do PWA de teste (HTTPS): `________________`
- [ ] Instância wger aprovada para teste: `________________`
- [ ] Revisão implantada (SHA/build): `________________`
- [ ] Aprovação para usar a conta de teste e consultar os registros no wger:
      `________________`
- [ ] Conta A dedicada (usuário): `________________` — senha no cofre
- [ ] Conta B dedicada (usuário): `________________` — senha no cofre
- [ ] Rotina de teste com força e cardio; se possível, uma rotina com 2 dias
- [ ] Acesso de leitura aos registros do wger (admin, API ou consulta aprovada)
- [ ] Recurso aprovado para simular falhas de rede/servidor (proxy ou flag do
      build), se disponível; sem ele, T6 será N/A
- [ ] iPhone com armazenamento livre (≥ 1 GB) e bateria (≥ 50%)

**Ferramentas opcionais:** Mac com Safari + Web Inspector para inspecionar
IndexedDB (`treino.pwa.v1` → store `drafts`) e localStorage. Se não houver Mac,
valide pelo comportamento visível e pelos registros no wger; anote a limitação.

**Legenda dos resultados:** **P** = passou · **F** = falhou · **N/A** = não se
aplica (justificar). Cada passo tem seu próprio P/F/N/A.

## 2. Identificação da execução

| Campo | Valor |
|---|---|
| Data da execução | `____/____/______` |
| Início / fim | `______` / `______` |
| Testador | `________________` |
| Modelo do iPhone | `________________` |
| Versão do iOS | `________________` |
| Versão do Safari (se exposta) | `________________` |
| Modo de execução | `[ ] PWA instalado (standalone)` `[ ] Aba do Safari` `[ ] Ambos` |
| Revisão do app (SHA/build) | `________________` |
| Build anterior usado no upgrade | `________________` |
| Instância wger de teste | `________________` |
| Conta A / Conta B | `________` / `________` |
| Fuso horário do aparelho | `________________` |
| Rede usada | `[ ] Wi-Fi` `[ ] Celular` |
| Injeção de falhas disponível | `[ ] Sim` `[ ] Não` |
| Observações do ambiente | `________________` |

## 3. Preparação

1. Confirme que o iPhone está com data/hora **automáticas** e no fuso esperado.
   **Esperado:** hora do aparelho coerente com a instância de teste.
2. Confirme que a conta A não tem treinos/sessões de execuções anteriores.
   **Esperado:** estado inicial limpo no wger de teste.
3. Abra o PWA em pt-BR e confirme a revisão do build (marcador visível ou SHA do
   deploy). **Esperado:** a revisão registrada na seção 2 é a que está em execução.
4. Deixe a rede instável desligada; não use "Reduzir Dados" nem VPN não
   documentada. **Esperado:** rede conhecida e reproduzível.
5. Registre a linha de base de sessões/logs da conta A antes de cada caso. Não
   limpe entre T4 e T5 (o T5 depende do estado do T4); nos demais, remova apenas
   dados de teste da execução anterior (seção 8).
   **Esperado:** as contagens de cada caso são atribuíveis apenas aos registros
   criados nele.

## 4. Casos de teste

### T1 — Instalação limpa e abertura offline

**Objetivo:** provar que a instalação standalone mantém a sessão e abre o app
sem rede, sem tela branca.

1. No Safari, abra a URL de teste e faça login com a conta A.
   **Esperado:** lista de rotinas da conta A; nenhuma rotina modelo/template.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Toque em Compartilhar → **Adicionar à Tela de Início** e abra pelo ícone.
   **Esperado:** abre em modo standalone (sem barra de endereço do Safari),
   com ícone e nome do app; sessão já autenticada.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Ative o modo avião, force o encerramento (app switcher → deslizar para cima)
   e abra novamente pelo ícone.
   **Esperado:** o shell do app abre (não fica em branco); a sessão continua
   válida; há indicação clara de offline/erro de rede. Sem rascunho, a lista de
   rotinas pode falhar, mas o app não pode travar.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Desative o modo avião e recarregue/volte ao app.
   **Esperado:** lista de rotinas volta a carregar; nenhum dado local é perdido.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T2 — Atualização de build com rascunho antigo

**Objetivo:** provar que um rascunho criado no build anterior sobrevive à
atualização e é migrado **uma única vez** para IndexedDB, sem duplicar registros.

Pré-condição: build anterior aprovado já instalado; build novo aprovado,
implantado na mesma URL. No build antigo, o rascunho fica em localStorage na
chave `treino.workout.<idDaRotina>`.

1. No build antigo, abra uma rotina de força e registre a série 1 com rede.
   **Esperado:** série confirmada; sessão/log criados no wger de teste.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Ainda no build antigo, ative o modo avião, registre/edite a série 2 e deixe
   uma alteração pendente. Anote os valores exatos (kg, reps, RIR) e o estado
   visível. Feche o app.
   **Esperado:** rascunho antigo salvo localmente com a pendência.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Implante o build novo e registre a nova revisão. Force o encerramento do PWA
   instalado, abra, feche e abra de novo (duas aberturas para o service worker
   atualizar).
   **Esperado:** o marcador/revisão do build novo está ativo; o app não apaga o
   rascunho antes de migrar.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Abra a mesma rotina/dia.
   **Esperado:** o rascunho antigo é restaurado com os mesmos valores; a série
   pendente continua pendente; existe **um único** rascunho para aquele
   dia/usuário, sem séries duplicadas.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Se houver Mac + Web Inspector, inspecione IndexedDB
   `treino.pwa.v1` → store `drafts` e o localStorage.
   **Esperado:** um registro migrado com a chave do dia/usuário; a chave legada
   `treino.workout.<id>` foi removida apenas após a migração bem-sucedida (ou
   permanece inofensiva, sem ser reaplicada).
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Confira no wger de teste se a migração criou requisições/registros extras.
   **Esperado:** a série já sincronizada continua com **um** log; a pendente não
   foi enviada em duplicidade; nenhuma sessão nova foi criada pela migração.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T3 — Login e renovação de token

**Objetivo:** validar login, persistência da sessão, refresh automático e
recuperação após expiração sem perder rascunho.

1. Na tela de login, informe usuário válido e senha **incorreta**.
   **Esperado:** mensagem de credencial inválida; nenhuma sessão autenticada;
   nenhum dado local criado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Faça login com a conta A.
   **Esperado:** rotinas carregam; a senha não aparece na interface nem é
   armazenada em texto claro (confira no Web Inspector, se disponível).
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Force o encerramento e reabra o PWA.
   **Esperado:** continua autenticado, sem pedir login de novo.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Force a expiração do token de acesso no ambiente de teste (TTL curto
   aprovado ou espera documentada; **não edite tokens manualmente**) e execute
   uma ação autenticada, como abrir uma rotina.
   **Esperado:** o app renova o token automaticamente e a ação funciona; não há
   logout nem perda do rascunho; o refresh acontece uma vez por expiração.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Faça o refresh falhar (revogar o refresh token na conta de teste ou bloquear
   `/allauth/app/v1/tokens/refresh` pelo recurso aprovado) e execute uma ação.
   **Esperado:** mensagem explícita de sessão expirada e tela de login; o
   rascunho/pendências continuam locais. Ao entrar de novo na mesma conta, o
   rascunho reaparece.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Restaure o token/refresh e recarregue.
   **Esperado:** login normal; nenhum registro duplicado e nenhuma pendência
   perdida.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T4 — Offline: série de força, edições e cardio

**Objetivo:** provar que registrar e editar offline grava localmente e enfileira
a outbox, sem falso sucesso e sem duplicar séries/partes.

Pré-condição: rotinas abertas ao menos uma vez com rede; depois ative o modo
avião. Use a rotina de força e a de cardio.

1. Abra a rotina de força offline.
   **Esperado:** a tela do treino abre com os dados já carregados; há indicação
   de offline; não há tela em branco.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Registre a série 1 com kg, reps e RIR.
   **Esperado:** a série fica marcada localmente e como pendente; o descanso
   inicia; o app **não** afirma que o servidor recebeu.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Edite kg, reps e RIR da série 1.
   **Esperado:** os valores finais permanecem na tela e no rascunho; a outbox
   contém a atualização lógica dessa série; não surge uma segunda série/linha.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Saia do treino (confirme "Sair do treino?") e abra a mesma rotina offline.
   **Esperado:** "Treino retomado"; valores editados preservados; a pendência
   continua visível; uma única entrada de rascunho.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Abra a rotina de cardio offline, informe tempo (ex.: 12 min) e distância
   (ex.: 2,5 km) e registre.
   **Esperado:** tempo e distância ficam salvos localmente como duas partes
   pendentes; nenhuma chamada bem-sucedida é inventada.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Edite o tempo para 15 min e limpe a distância.
   **Esperado:** o tempo final é 15 min; a distância desaparece localmente; a
   outbox registra a atualização do tempo e a remoção da distância, sem criar
   partes extras.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
7. Force o encerramento do PWA, ainda em modo avião, e abra pelo ícone.
   **Esperado:** o shell abre offline; login preservado; força e cardio voltam
   com todos os valores e pendências; nenhum registro local duplicado; um único
   rascunho por dia/usuário.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
8. Repita o encerramento e a abertura uma segunda vez, ainda offline.
   **Esperado:** restauração idempotente; os mesmos valores e as mesmas
   pendências, sem duplicação.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T5 — Reconexão e exatamente um registro por UUID no wger

**Objetivo:** provar que a outbox drena com idempotência: **uma** sessão e
**um** log por série/parte, identificados pelo UUID do cliente, mesmo com
retentativas e reconexões.

Pré-condição: estado do T4 com força e cardio pendentes. Anote a quantidade
esperada: `N` séries de força confirmadas e `M` partes de cardio (tempo e/ou
distância). Se a interface ou o Web Inspector expuserem os UUIDs, registre-os
na seção 5; caso contrário, peça ao responsável do build o caminho de consulta
no wger (admin/API/consulta somente leitura).

1. Desative o modo avião e traga o app para primeiro plano (ou abra pelo ícone).
   **Esperado:** a sincronização começa automaticamente ou há ação explícita de
   retentativa; o estado "pendente" só some após confirmação do servidor.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Consulte o wger de teste.
   **Esperado:** **exatamente uma** `workoutsession` para o treino e
   **exatamente um** `workoutlog` por série confirmada; para cardio, um log por
   parte (tempo e distância). Nenhum UUID repetido, nenhum log extra de
   retentativa.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Confira os valores no servidor.
   **Esperado:** kg/reps/RIR e tempo finais são os últimos editados; a distância
   removida não tem log; nenhuma retentativa sobrescreveu com valor antigo.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Alterne modo avião ligado/desligado rapidamente (ou use "Tentar de novo"
   repetidamente) durante a sincronização.
   **Esperado:** o mesmo UUID é reutilizado; ao final continua havendo um único
   registro por UUID, sem duplicatas.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Force o encerramento durante a sincronização e reabra online.
   **Esperado:** a outbox retoma os mesmos UUIDs; nenhuma sessão/log duplicado;
   o estado final é consistente.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Volte às rotinas e reabra o mesmo dia.
   **Esperado:** não há rascunho órfão nem pendência; se algo falhou, a lista de
   pendências é explícita e o rascunho permanece — nunca sucesso falso.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T6 — Interrupção depois do commit no servidor (se possível)

**Objetivo:** cobrir o caso em que o wger gravou o registro, mas a resposta se
perdeu. Só é válido com injeção de falha aprovada (proxy ou flag do build). Um
simples "modo avião" não garante que o commit ocorreu.

1. Configure o recurso aprovado para **executar o POST e depois** responder
   erro/timeout em um único `POST /api/v2/workoutlog/` (falha "after commit").
   **Esperado:** configuração registrada e restrita ao ambiente de teste.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Registre uma série com a falha ativa.
   **Esperado:** o app mostra erro/pendência, mantém o mesmo UUID e não cria
   uma segunda série lógica.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Remova a falha e sincronize (reconecte ou use Concluir/retentativa).
   **Esperado:** a resposta de duplicidade (ex.: 409/400) é tratada como "já
   gravado" ou reconciliada por GET; o item sai da outbox.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Confira no wger.
   **Esperado:** exatamente um log para aquele UUID, com os valores corretos, e
   uma única sessão; nenhum segundo POST com UUID novo.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Se não houver injeção aprovada, marque este caso como **N/A** e registre o
   motivo. **Não** considere aprovado por analogia com o modo avião.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T7 — Concluir offline, retomar e fechar

**Objetivo:** provar que "Concluir" offline não finge sincronização, mantém o
treino retomável e, após reconectar, fecha exatamente uma sessão.

1. Offline, com séries pendentes, toque em **Concluir** e confirme.
   **Esperado:** nenhuma mensagem de sucesso sincronizado; o resumo mostra
   **Pendências** (ou aviso offline explícito); rascunho e outbox continuam.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Volte às rotinas (se disponível) e abra o mesmo treino ainda offline.
   **Esperado:** o treino é retomável, com os mesmos valores e pendências; não
   há sessão "concluída" fantasma no servidor.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Force o encerramento do app e abra de novo, ainda offline.
   **Esperado:** rascunho restaurado, login preservado, pendências intactas;
   nenhum registro duplicado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Reconecte e conclua novamente (ou aguarde a drenagem automática).
   **Esperado:** a sessão é encerrada com `datetime_end`; cada série tem um log;
   o resumo deixa de mostrar pendências.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Saia do resumo, feche e reabra o app online.
   **Esperado:** nenhum rascunho reaparece; o treino aparece uma única vez no
   histórico/servidor, sem duplicata.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T8 — Cancelamento com falha não pode declarar sucesso

**Objetivo:** provar que uma falha de DELETE mantém o treino e os dados, mostra
erro e **não** exibe "Treino cancelado".

Pré-condição: sessão online com pelo menos uma série de força e uma parte de
cardio já sincronizadas; recurso aprovado para forçar falha em `DELETE`.

1. Ative a falha para `DELETE /api/v2/workoutsession/<uuid>/` e toque em
   **Cancelar treino** → confirme.
   **Esperado:** mensagem de erro; permanece na tela do treino; **não** aparece
   "Treino cancelado"; rascunho e pendências continuam; cronômetros voltam a
   andar.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Confira o estado no wger.
   **Esperado:** a sessão e seus logs continuam presentes; o cliente não marca
   o cancelamento como concluído nem remove o rascunho.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Repita o cancelamento com a falha ainda ativa.
   **Esperado:** mesmo comportamento; nenhum dado local perdido; nenhuma
   duplicação.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Remova a falha e cancele novamente.
   **Esperado:** agora sim há sucesso: sessão e logs são apagados; 404 em uma
   retentativa é tratado como já removido; rascunho/outbox limpos; toast de
   sucesso; volta às rotinas.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Force o encerramento e reabra o app.
   **Esperado:** o treino cancelado não ressuscita; não há rascunho nem registros
   órfãos no wger.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T9 — Cancelamento bem-sucedido remove a sessão

**Objetivo:** confirmar a limpeza completa no caminho feliz.

1. Crie uma sessão nova e sincronizada com 2 séries de força e tempo + distância
   de cardio. Toque em **Cancelar treino** → confirme.
   **Esperado:** toast "Treino cancelado"; volta às rotinas; rascunho e outbox
   removidos; nenhuma pendência.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Consulte o wger de teste.
   **Esperado:** a sessão e **todos** os logs dela não existem mais; nenhum
   registro órfão; o histórico do app não mostra o treino.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Reabra o app e a mesma rotina.
   **Esperado:** treino novo/limpo, sem ressuscitar o cancelado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T10 — Descanso e cronômetro após bloqueio de tela/suspensão

**Objetivo:** provar que os tempos usam relógio absoluto e sobrevivem à
suspensão do iOS, sem reiniciar nem "congelar" o descanso.

1. Inicie um treino, registre uma série com descanso de 40 s ou 80 s e anote o
   horário de término. Bloqueie a tela por mais tempo que o descanso (ex.: 90 s).
   **Esperado:** ao desbloquear, o descanso está expirado/zerado — não reinicia
   os 40/80 s; o cronômetro da sessão avançou aproximadamente o tempo real; a
   série continua única.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Inicie outro descanso e troque para outro app por 2–3 min; volte.
   **Esperado:** o descanso recupera o tempo real (restante correto ou expirado);
   não reinicia; nenhuma série duplicada.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Force o encerramento durante o descanso e abra de novo.
   **Esperado:** o cronômetro da sessão reflete o tempo desde o início; o
   descanso é recuperado pelo timestamp final (restante ou expirado); sem
   números negativos/NaN; rascunho intacto.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Repita com a tela bloqueada durante o treino, sem descanso ativo.
   **Esperado:** o cronômetro da sessão continua pelo relógio real após
   desbloquear, sem salto para trás.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Opcional: repita com **Modo de Baixo Consumo** ativo.
   **Esperado:** mesmo comportamento; se não testado, marque N/A.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T11 — Isolamento por dia do treino e por usuário

**Objetivo:** provar que rascunhos/outbox são escopados por dia (day/iteration)
e por usuário; um não contamina o outro.

**Dia do treino.** Use uma rotina com 2 dias/iterações. Se o build tiver override
de data aprovado, use-o; senão, altere a data do aparelho **com a rede
desligada** e restaure a data automática antes de reconectar.

1. Na conta A, crie um rascunho no dia 1 com valores distintos (ex.: 61 kg) e
   feche o app.
   **Esperado:** rascunho do dia 1 salvo com os valores.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Abra o mesmo treino no dia 2.
   **Esperado:** o dia 2 começa sem as séries/valores do dia 1; o rascunho do
   dia 1 continua armazenado; nenhum UUID de sessão é reutilizado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Volte ao dia 1.
   **Esperado:** o rascunho do dia 1 reaparece exatamente; o dia 2 não foi
   alterado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Sincronize o dia 2.
   **Esperado:** logs/sessão do dia 2 com a iteração correta; dia 1 intacto.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

**Usuário.**

5. Na conta A, deixe uma pendência offline. Saia (veja T12) preservando os dados
   e entre na conta B.
   **Esperado:** a conta B não vê rascunho, pendências, valores nem UUIDs da
   conta A; a mesma rotina abre vazia para B.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Crie um rascunho na conta B, saia e volte para a conta A.
   **Esperado:** o rascunho da conta A reaparece; o da conta B não aparece; não
   há envio de UUID da conta A com o token da conta B.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
7. Confira no wger que os registros pertencem ao usuário correto.
   **Esperado:** nenhuma escrita cruzada entre contas.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T12 — Logout não pode descartar pendências em silêncio

**Objetivo:** garantir que sair da conta com dados não sincronizados exige aviso
explícito ou preserva os dados; descarte só com confirmação clara.

Critério de aprovação deste caso: **PASS** se o app avisar/bloquear o logout ou
preservar o rascunho para o próximo login; **FAIL** se apagar pendências sem
aviso.

1. Offline, registre uma série pendente e toque em **Sair**.
   **Esperado:** aviso explícito de que há dados não sincronizados; o logout não
   acontece em silêncio; há opção de cancelar/permanecer logado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Cancele o logout.
   **Esperado:** continua logado; rascunho/outbox intactos; a série continua
   visível e pendente.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Se houver opção de descartar, escolha-a apenas se o texto deixar claro que os
   dados serão perdidos.
   **Esperado:** descarte somente após confirmação explícita; nunca por padrão.
   Se houver opção de sincronizar antes de sair, online, valide que ela sincroniza
   primeiro.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Online, com uma pendência simulada (falha de sync), toque em **Sair**.
   **Esperado:** o app tenta sincronizar ou avisa sobre a pendência; não descarta
   silenciosamente.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Após o logout, confirme a tela de login e a remoção dos tokens do aparelho.
   **Esperado:** não há token/sessão ativa; a política escolhida (preservar ou
   descartar) é respeitada.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Entre novamente na mesma conta.
   **Esperado:** se preservado, o rascunho volta e sincroniza uma única vez; se
   descartado explicitamente, não ressuscita; sem duplicatas no wger.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

## 5. Registro de UUIDs e contagens

Preencha com os identificadores observados (não invente; se não houver acesso,
registre "não exposto" e marque a verificação como bloqueada, não como P).

| Caso | UUID da sessão | UUIDs dos logs (séries/partes) | Qtd. esperada | Qtd. no wger | Confere? |
|---|---|---|---|---|---|
| T5 força | `____________` | `____________________________` | `____` | `____` | `[ ] S` `[ ] N` |
| T5 cardio | `____________` | `____________________________` | `____` | `____` | `[ ] S` `[ ] N` |
| T6 pós-commit | `____________` | `____________________________` | `____` | `____` | `[ ] S` `[ ] N` |
| T2 migração | `____________` | `____________________________` | `____` | `____` | `[ ] S` `[ ] N` |
| T14 base adiantada | `____________` | `____________________________` | `____` | `____` | `[ ] S` `[ ] N` |

### T13 — Preparação explícita do Modo offline

**Objetivo:** abrir offline uma rotina preparada que nunca teve rascunho, sem
inventar dia/iteração nem depender do servidor.

1. Online, na tela inicial, toque em **Modo offline → Preparar**.
   **Esperado:** progresso `x/y` visível; navegação continua utilizável; cada
   rotina preparada fica pronta sem criar sessão/log no wger.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Simule falha em uma rotina e repita a preparação.
   **Esperado:** painel informa a falha e quantas ficaram prontas; as demais são
   atualizadas; a cópia anterior da rotina que falhou é preservada.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Escolha uma rotina pronta que nunca foi aberta e não tem rascunho. Ative modo
   avião, force o encerramento e abra o PWA pelo ícone.
   **Esperado:** rotinas e estado de preparação aparecem pelo cache; a rotina
   abre com todos os exercícios/séries e data explícita, sem tela branca.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Ainda offline, registre uma série e depois cardio em outra rotina preparada.
   **Esperado:** rascunhos locais são criados no dia/iteração preparados, com
   pendência visível; nenhum dia novo é inventado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Reconecte e aguarde/tente a sincronização.
   **Esperado:** cada ação gera exatamente um log com UUID estável; nenhuma
   duplicata. A animação de **Sincronizando → Sincronizado** ocorre uma vez e
   respeita a configuração de reduzir movimento do iOS.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

### T14 — Plano adaptativo: base terça, opcional sábado e reancoragem

**Objetivo:** provar que o plano local (base na terça, opcional no sábado com
alvo flexível de ~50%) mostra as próximas datas corretas, reancora a base a
partir do dia em que o treino foi **realmente** concluído (sem duplicar a data
planejada), persiste por conta após fechar/reabrir o PWA instalado, mantém
check-ins opcionais e preserva o histórico de treinos ao limpar o bem-estar.

> **Somente dados de teste.** Use a conta de teste aprovada (seção 1) e rotinas
> de teste; não configure o plano na conta pessoal nem altere rotinas reais.
> Não registre nomes, e-mails, valores pessoais de sono/energia/esforço/humor
> nem datas reais de treino nas evidências — use só o necessário para P/F/N/A.

Pré-condição: conta A de teste sem plano configurado e sem treinos/sessões de
execuções anteriores; duas rotinas de teste distintas (uma para a base, outra
para a opcional). Para não esperar dias reais, o override de data aprovado do
build pode ser usado; se não houver, altere a data do aparelho **com a rede
desligada** e restaure data/hora **automáticas antes de reconectar** (mesmo
procedimento do T11). Anote na seção 2 que o override foi usado.

1. Abra o **Plano** e configure a rotina base na **terça**, a opcional no
   **sábado**, o horário usual de início/fim e confirme o alvo flexível de
   ~50% (na prática, a cada duas semanas).
   **Esperado:** configuração salva com base = terça e opcional = sábado; o
   alvo aparece como meta flexível (~50%), não como obrigação ou penalidade;
   nenhuma sessão/log é criado no wger só por configurar.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
2. Abra **Próximas datas**.
   **Esperado:** a próxima base é a próxima terça e a próxima opcional é o
   próximo sábado, cada uma com a rotina e o horário configurados; as datas
   seguintes aparecem (base a cada 7 dias, opcional a cada 14); nenhuma data
   inventada e nenhum registro no wger.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
3. Conclua a rotina **base** adiantada, numa **segunda-feira** (data real ou
   override aprovado), com uma série de teste e rede disponível.
   **Esperado:** a conclusão é registrada na vaga da base; a terça planejada é
   **consumida** — não aparece como outra pendência nem gera segunda conclusão;
   a próxima base passa a ser a **segunda seguinte**, isto é, ~7 dias depois da
   data **real** (não a terça imediatamente seguinte).
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
4. Ainda na conta A, force o encerramento do PWA instalado (app switcher) e
   abra pelo ícone; repita a abertura uma segunda vez.
   **Esperado:** configuração, próximas datas e a conclusão adiantada continuam
   iguais, escopadas à conta A; a terça consumida **não** ressuscita; nenhuma
   conclusão/sessão/log duplicado no app nem no wger.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
5. Se houver conta B de teste, entre nela e abra o **Plano**.
   **Esperado:** a conta B não vê configuração, datas, conclusões nem check-ins
   da conta A; ao voltar para a conta A, tudo reaparece como estava.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
6. Com o treino da base, registre o **check-in antes** (sono e energia) e, ao
   concluir, o **check-in depois** (esforço e humor); depois force o
   encerramento e reabra.
   **Esperado:** os check-ins ficam associados à conclusão e persistem após
   reabrir; pular qualquer um deles é permitido e **não** bloqueia iniciar ou
   concluir o treino; os valores são os informados, sem inventar defaults.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
7. Use **Limpar check-ins** e confirme.
   **Esperado:** sono/energia/esforço/humor são apagados; a configuração do
   plano, as próximas datas e a lista de conclusões **permanecem**; o histórico
   de treinos no wger não muda (mesmas sessões/logs e contagens da seção 5); após
   fechar e reabrir, os check-ins continuam limpos e nada mais foi apagado.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A
8. Ative o modo avião, force o encerramento e abra o PWA pelo ícone.
   **Esperado:** a agenda do plano (próximas datas, rotina e horário de cada
   vaga) abre offline, sem tela branca e sem inventar data; uma conclusão
   registrada offline fica pendente e é enviada **uma única vez** ao reconectar,
   reancorando a base a partir da data real.
   **P/F/N/A:** ☐ P ☐ F ☐ N/A

## 6. Resultados

| ID | Caso | P | F | N/A | Evidência / observação |
|---|---|---|---|---|---|
| T1 | Instalação limpa e abertura offline | ☐ | ☐ | ☐ | |
| T2 | Atualização com rascunho antigo | ☐ | ☐ | ☐ | |
| T3 | Login e refresh de token | ☐ | ☐ | ☐ | |
| T4 | Offline: força, edições e cardio | ☐ | ☐ | ☐ | |
| T5 | Reconexão e um registro por UUID | ☐ | ☐ | ☐ | |
| T6 | Interrupção após commit | ☐ | ☐ | ☐ | |
| T7 | Concluir offline, retomar e fechar | ☐ | ☐ | ☐ | |
| T8 | Cancelamento com falha | ☐ | ☐ | ☐ | |
| T9 | Cancelamento bem-sucedido | ☐ | ☐ | ☐ | |
| T10 | Timers após bloqueio/suspensão | ☐ | ☐ | ☐ | |
| T11 | Isolamento por dia/usuário | ☐ | ☐ | ☐ | |
| T12 | Logout com pendências | ☐ | ☐ | ☐ | |
| T13 | Preparação do Modo offline | ☐ | ☐ | ☐ | |
| T14 | Plano adaptativo: terça/sábado e reancoragem | ☐ | ☐ | ☐ | |

**Resumo:** `____` P · `____` F · `____` N/A · Bloqueios: `________________`

## 7. Critério de aprovação

Aprovar somente se:

- T2, T4, T5, T7, T8, T9, T11, T12, T13 e T14 estiverem **P** (ou N/A aprovado por escrito
  pelo responsável, quando o caso não for aplicável ao build);
- T6 estiver **P** ou **N/A justificado** (sem injeção de falha aprovada);
- não houver perda de dados, falso sucesso, duplicidade de sessão/log, mistura
  entre dias/usuários ou pendência descartada em silêncio;
- as contagens da seção 5 conferirem com o wger para todos os UUIDs.

Qualquer **F** em perda de dados, duplicidade, falso sucesso de sincronização ou
isolamento **bloqueia o release**, mesmo que os demais casos passem.

## 8. Limpeza (somente dados de teste)

1. Antes de apagar, exporte as evidências e a lista de UUIDs desta execução.
   **Esperado:** resultados registrados sem dados pessoais ou segredos.
2. No wger de teste, apague **somente** as sessões/logs criados nesta execução,
   identificados pelos UUIDs da seção 5, usando a interface/API aprovada.
   **Esperado:** contagens zeradas para esses UUIDs; nada além deles é tocado.
3. Não apague rotinas, exercícios, traduções, a conta de teste nem dados de
   outros testadores/usuários. **Esperado:** ambiente de teste preservado.
4. Remova o PWA da Tela de Início (toque longo → Remover App). Se precisar limpar
   o site, use Ajustes → Safari → Avançado → Dados de Sites e remova **apenas** o
   domínio de teste; nunca "Limpar Histórico e Dados".
   **Esperado:** somente o PWA/origem de teste é afetado.
5. Restaure data/hora automáticas, modo avião desligado, rede normal, Modo de
   Baixo Consumo e o proxy/flag de falhas desativado.
   **Esperado:** aparelho no estado original.
6. Se algum token/senha apareceu em log ou captura, revogue/rotacione pelo
   processo aprovado. **Esperado:** nenhum segredo permanece em evidências.
7. Se a conta de teste for descartável, remova-a somente com aprovação.
   **Esperado:** política de dados do ambiente respeitada.
8. Confirme que nenhum dado de produção foi acessado, copiado ou apagado.
   **Esperado:** limpeza restrita ao ambiente e aos dados de teste.
