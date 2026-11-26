# Guia de instalação e uso — app Treino (PWA)

O app de treino é um **PWA** (Progressive Web App): não está na Play Store/App Store —
você o "instala" a partir do navegador. Depois de instalado, ele abre em tela cheia,
com ícone próprio, como um app nativo.

Endereço: **https://SEU-DOMINIO/treino/**

> Troque `SEU-DOMINIO` pelo endereço onde o app está publicado (o mesmo host do wger).

---

## 1. Instalar no Android (Chrome)

1. Abra o **Chrome** e acesse `https://SEU-DOMINIO/treino/`
2. Faça login com seu usuário e senha
3. Toque no menu **⋮** (canto superior direito)
4. Toque em **"Instalar app"** ou **"Adicionar à tela inicial"**
5. Confirme — o ícone **Treino** aparece na sua tela inicial

> Observação: no Firefox para Android a instalação de PWA não é suportada — use o Chrome.

## 2. Instalar no iPhone/iPad (Safari)

1. Abra o **Safari** e acesse `https://SEU-DOMINIO/treino/`
2. Faça login com seu usuário e senha
3. Toque no botão **Compartilhar** (o quadrado com a seta para cima, na barra inferior)
4. Role a lista e toque em **"Adicionar à Tela de Início"**
5. Toque em **Adicionar** — o ícone **Treino** aparece na sua tela inicial

> No iOS, só o Safari faz a instalação correta do PWA.

---

## 3. Uso básico

### Tela inicial
- Lista dos seus treinos (cards). Toque no treino do dia para abrir.
- **Modo offline**: quando estiver online, toque em **Preparar** para baixar os
  exercícios e as séries das suas rotinas. O painel mostra quantas ficaram prontas
  e permite tentar de novo as que falharam. Depois disso, você pode abrir essas
  rotinas mesmo sem internet, ainda que nunca tenha iniciado um rascunho.
- Se o dia salvo para offline for diferente de hoje, o app mostra a data ao abrir.
  Use **Atualizar** no painel quando sua ficha mudar; uma atualização que falha
  não apaga a cópia offline anterior.

### Durante o treino
- **Começar treino**: inicia o cronômetro geral (visível no topo).
- **Vídeo**: cada exercício mostra a execução — toque para dar play.
- **Marcar série (✓)**: confirma a série e dispara o **descanso regressivo**
  (barra inferior, em segundos). O cronômetro do exercício começa no primeiro ✓.
- **KG e REPS**: editáveis sempre — mesmo depois do ✓, é só corrigir o valor.
- **RIR**: quantas repetições "sobraram" (RIR 2 = podia fazer mais 2). Digite o
  número ou toque no **▾** para escolher na lista com descrições. Vazio = padrão 2.
  Toque no chip "RIR" ou no **ⓘ** do topo para ver a explicação completa.
- **Cardio (esteira)**: registre **tempo (min)** e **distância (km)**.
- **Sincronização**: o indicador mostra se está tudo salvo, quantas alterações
  estão pendentes ou se houve erro. Sem internet, você pode continuar registrando:
  os dados ficam no aparelho e são enviados quando a conexão voltar. Toque em
  **Tentar de novo** se quiser repetir manualmente.

### Finalizar
- Toque em **Concluir**: o app tenta sincronizar tudo antes de fechar a sessão e
  mostra o resumo (duração, séries, volume).
- Se algo ficar pendente por falta de rede, o resumo avisa, o rascunho continua
  no aparelho e a sessão permanece aberta. Abra o treino novamente para revisar
  os dados e conclua depois que a conexão voltar.

### Histórico
- A tela de histórico mostra os treinos anteriores, série por série.

---

## 4. Plano adaptativo (rotina viva)

- **Configuração automática**: o app escolhe sozinho a rotina **Full Body** como
  base de terça e **Cardio — Esteira** como opcional de sábado, 20h15–21h45. Use
  **Configurar** só se quiser mudar. A opcional tem alvo flexível de ~50% — na
  prática, a cada duas semanas; é uma meta, não uma obrigação.
- **Próximas datas**: a agenda dos **próximos 7 dias** mostra cada dia, com a
  rotina e o horário nos dias agendados e **Recuperação / sem treino** nos demais.
  Abaixo dela, a lista das próximas 4 semanas mostra o planejamento mais longo.
- **Começar antes ou depois**: se você treinar em outro dia ou horário, conclua
  normalmente. A próxima data base passa a contar 7 dias depois do dia em que
  você realmente treinou; a opcional, 14 dias. Não existe "sequência perdida"
  nem penalidade. Um treino muito fora da data prevista é registrado como extra
  e não altera o plano.
- **Check-ins opcionais**: antes do treino (sono e energia) e depois (esforço e
  humor). Pode pular qualquer um — servem para você acompanhar como o plano está
  encaixando na sua rotina, não para liberar ou bloquear treinos.
- **Limpar dados de bem-estar**: use **Limpar check-ins** para apagar
  sono/energia/esforço/humor registrados no plano. A configuração do plano e o
  histórico de treinos no wger não são alterados.
- **Offline**: configuração, datas e check-ins ficam no aparelho (IndexedDB),
  separados por conta. Dá para consultar o plano e registrar offline; os dados
  são sincronizados quando a conexão voltar.

---

## 5. Aquecimento, alimentação e recuperação

- **Antes do treino**: o plano sugere 5–8 minutos de esteira leve e alterna
  três grupos de mobilidade/ativação — quadril e core, ombros e postura, ou
  ativação global — para o aquecimento não ficar repetitivo. Em dias de sono
  ruim ou cansaço (check-in do painel), o bloco troca por uma variante leve,
  só de mobilidade suave, e avisa o motivo. Use as primeiras séries com carga
  mais leve.
- **Comida**: uma refeição leve 1–2 horas antes costuma ajudar; beba água durante
  o treino e, depois, faça uma refeição normal com proteína e carboidrato. O app
  não conta calorias nem prescreve dieta — são orientações gerais.
- **Sono e bem-estar**: durma bem e respeite os dias de descanso. Se sentir dor
  aguda, tontura ou mal-estar, pare o treino e procure orientação profissional.
  O app não substitui médico, nutricionista ou educador físico.

---

## 6. Dicas

- Online, as alterações são enviadas ao servidor automaticamente. Offline, elas
  ficam pendentes no aparelho até a conexão voltar — confira o indicador de sync.
- Não apague os dados do navegador nem remova o app enquanto houver pendências.
  Ao sair da conta, os rascunhos ficam preservados e separados por usuário.
- Para atualizar o app quando houver novidades: basta abrir/recarregar — ele se
  atualiza sozinho.
