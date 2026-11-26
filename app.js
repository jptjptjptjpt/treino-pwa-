/* Modo treino — PWA sem dependências.
 * Fala com a API v2 do wger e com o allauth headless (app client) da mesma origem.
 */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);

  /* O login envia credenciais para a origem da API: ?api= só vale para
   * origens https conhecidas (mais loopback, usado no desenvolvimento e nos
   * testes). Qualquer outro valor é ignorado. */
  var TRUSTED_API_ORIGINS = ['https://fit.jptails.com'];

  function apiBaseFromParam(value) {
    if (!value) return location.origin;
    var url;
    try { url = new URL(value); } catch (e) { return location.origin; }
    var loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    var trusted = url.protocol === 'https:' && TRUSTED_API_ORIGINS.indexOf(url.origin) >= 0;
    if (trusted || (loopback && (url.protocol === 'http:' || url.protocol === 'https:'))) {
      return url.origin;
    }
    return location.origin;
  }

  var API_BASE = apiBaseFromParam(qs.get('api')).replace(/\/+$/, '');
  var LS_AUTH = 'treino.auth.v1';
  var LS_REST = 'treino.rest.v1';
  var LS_WORKOUT = 'treino.workout.'; // só para migrar rascunhos legados
  var NAME_LANGUAGE_ID = 7; // pt-br
  var LS_LANG = 'treino.lang.v1';
  var LS_EXTENDED = 'treino.extended.v1';
  var LS_ROUTINES = 'treino.routines.v1.'; // catálogo por dono (ownerKey no sufixo)

  var LANGS = [
    { code: 'pt-BR', short: 'PT', label: 'Português', api: 7, locale: 'pt-BR' },
    { code: 'en', short: 'EN', label: 'English', api: 2, locale: 'en-US' },
    { code: 'es', short: 'ES', label: 'Español', api: 4, locale: 'es-ES' }
  ];

  var I18N = {
    'pt-BR': {
      'app.title': 'Treino',
      'app.description': 'Modo treino para as rotinas do wger',
      'app.subtitle': 'Entre com sua conta do wger para carregar as rotinas.',
      'login.user': 'Usuário',
      'login.pass': 'Senha',
      'login.submit': 'Entrar',
      'login.submitting': 'Entrando…',
      'login.note': 'A sessão fica salva neste aparelho. Toque em “Sair” para apagar.',
      'login.missing': 'Preencha usuário e senha.',
      'login.bad': 'Usuário ou senha inválidos.',
      'login.rate': 'Muitas tentativas de login. Aguarde um minuto.',
      'login.failStatus': 'Não foi possível entrar (erro {status}).',
      'login.unexpected': 'Resposta de login inesperada.',
      'session.expired': 'Sua sessão expirou. Entre novamente.',
      'error.connect': 'Não foi possível conectar.',
      'error.server': 'Não foi possível conectar ao servidor.',
      'error.status': 'Erro {status}',
      'nav.help': 'Ajuda',
      'nav.back': 'Voltar',
      'nav.history': 'Histórico',
      'nav.logout': 'Sair',
      'nav.finish': 'Concluir',
      'nav.language': 'Idioma',
      'nav.menu': 'Menu',
      'menu.title': 'Menu',
      'menu.extended': 'Modo estendido',
      'menu.web': 'Interface web completa',
      'aside.title': 'Séries em andamento',
      'aside.elapsed': 'Tempo de treino',
      'aside.empty': 'Abra um bloco para ver as séries aqui.',
      'routines.section': 'Suas rotinas',
      'routines.empty': 'Nenhuma rotina encontrada nesta conta.',
      'routines.load': 'Não foi possível carregar as rotinas.',
      'routines.retry': 'Tentar de novo',
      'routines.inProgress': 'Em andamento',
      'routines.fallback': 'Rotina',
      'offlineMode.title': 'Modo offline',
      'offlineMode.prepare': 'Preparar',
      'offlineMode.refresh': 'Atualizar',
      'offlineMode.preparing': 'Preparando {done}/{total}…',
      'offlineMode.none': 'Nada preparado para usar sem internet',
      'offlineMode.ready': 'Pronto: {ready}/{total} rotinas',
      'offlineMode.partial': 'Pronto: {ready}/{total} · falha em {failed}',
      'offlineMode.unavailable': 'Sem conexão',
      'offlineMode.done': 'Rotinas prontas para uso offline',
      'offlineMode.donePartial': 'Preparação concluída com falhas',
      'history.sub': 'Últimos registros',
      'history.empty': 'Nenhuma série registrada ainda.',
      'history.load': 'Não foi possível carregar o histórico.',
      'history.today': 'Hoje',
      'history.yesterday': 'Ontem',
      'workout.title': 'Treino',
      'workout.day': 'Dia',
      'workout.noDay': 'Esta rotina não tem um dia de treino.',
      'workout.noExercises': 'Esta rotina não tem exercícios cadastrados.',
      'workout.open': 'Não foi possível abrir o treino.',
      'workout.resumed': 'Treino retomado',
      'workout.offlineDay': 'Sem conexão — treino de {date} recuperado neste aparelho.',
      'workout.restDay': 'Hoje é dia de descanso nesta rotina.',
      'workout.closed': 'Treino fechado',
      'workout.progress': '{done}/{total} séries',
      'workout.exerciseCount': '{n} exercícios',
      'exercise.fallback': 'Exercício #{id}',
      'warmup': 'Aquecimento',
      'superset': 'Superset {n}',
      'cardio': 'Cardio',
      'summary.title': 'Treino concluído',
      'summary.duration': 'Duração',
      'summary.sets': 'Séries',
      'summary.volume': 'Volume',
      'summary.pending': 'Pendências',
      'summary.back': 'Voltar às rotinas',
      'summary.sessionEnd': 'Encerramento da sessão',
      'summary.setPart': '{name} — série {n}',
      'summary.part': '{name} — {part}',
      'finish.confirm': 'Concluir treino? As séries já estão salvas.',
      'finish.confirmEmpty': 'Nenhuma série registrada. Concluir o treino mesmo assim?',
      'leave.confirm': 'Sair do treino? As séries registradas ficam salvas e você pode retomar depois.',
      'cancel.action': 'Cancelar treino',
      'cancel.title': 'Cancelar treino?',
      'cancel.body': 'Os registros desta sessão serão apagados.',
      'cancel.confirm': 'Cancelar treino',
      'cancel.done': 'Treino cancelado',
      'cancel.error': 'Não foi possível apagar todos os registros. O treino foi mantido; tente cancelar novamente.',
      'logout.confirm': 'Sair da conta neste aparelho? Rascunhos de treino não sincronizados ficam salvos neste aparelho.',
      'sync.synced': 'Sincronizado',
      'sync.syncing': 'Sincronizando…',
      'sync.pending': '{n} pendente(s)',
      'sync.error': 'Erro ao sincronizar',
      'sync.retry': 'Tentar de novo',
      'storage.error': 'Armazenamento local indisponível — os rascunhos deste treino não serão salvos neste aparelho.',
      'workout.stale': 'O treino foi alterado em outra aba e foi recarregado.',
      'set.header': 'Série',
      'set.reps': 'reps',
      'set.seconds': 'seg',
      'set.rir': 'RIR',
      'set.rirAria': 'RIR da série {n}',
      'set.rirChoose': 'Escolher RIR',
      'set.rirOptions': 'Opções de RIR',
      'set.register': 'Registrar série',
      'set.unregister': 'Desfazer série',
      'set.updated': 'Série atualizada',
      'set.removed': 'Série removida',
      'set.removeConfirm': 'Remover esta série do histórico?',
      'set.removeError': 'Não foi possível remover a série.',
      'set.needReps': 'Informe as repetições',
      'set.needSeconds': 'Informe os segundos',
      'set.rirRange': 'O RIR vai de 0 a 4',
      'rir.what': 'O que é RIR?',
      'rir.aria': 'RIR da série',
      'rir.option0': '0 — até a falha',
      'rir.option1': '1 — sobrava 1 repetição',
      'rir.option2': '2 — sobravam 2 repetições (padrão)',
      'rir.option3': '3 — sobravam 3 repetições (leve)',
      'cardio.sub': 'Registre tempo e distância do cardio.',
      'cardio.minutes': 'Tempo (min)',
      'cardio.distance': 'Distância (km)',
      'cardio.register': 'Registrar',
      'cardio.registered': 'Registrado ✓',
      'cardio.removed': 'Cardio removido',
      'cardio.removeConfirm': 'Remover este cardio do histórico?',
      'cardio.removeError': 'Não foi possível remover o cardio.',
      'cardio.needTime': 'Informe o tempo',
      'cardio.needEither': 'Informe o tempo ou a distância',
      'cardio.time': 'tempo',
      'cardio.distanceWord': 'distância',
      'cardio.timeUpdated': 'Tempo atualizado',
      'cardio.distanceUpdated': 'Distância atualizada',
      'cardio.distanceRemoved': 'Distância removida',
      'cardio.removePart': 'Não foi possível remover {part}.',
      'rest.label': 'Descanso',
      'rest.done': 'Descanso concluído',
      'rest.add': '+15s',
      'rest.skip': 'Pular',
      'online': 'Conexão restabelecida',
      'offline': 'Sem conexão — as alterações ficam pendentes neste aparelho',
      'help.title': 'Como ler a tabela',
      'help.rir.title': 'O que é RIR',
      'help.rir.intro': 'RIR — Repetições na Reserva (Reps in Reserve): quantas repetições você ainda conseguiria fazer com boa técnica antes de falhar.',
      'help.rir.li1': '<strong>RIR 2</strong> — parou podendo fazer mais 2 (esforço moderado — padrão das suas séries)',
      'help.rir.li2': '<strong>RIR 1</strong> — só mais 1 (pesado)',
      'help.rir.li3': '<strong>RIR 0</strong> — até a falha (máximo — só na última série de cada exercício)',
      'help.rir.note': 'O RIR de cada série é ajustável: digite um valor de 0 a 4 no campo ou toque no botão ▾ para escolher a opção. A alteração vale inclusive para séries já registradas.',
      'help.cols.title': 'Colunas da tabela de séries',
      'help.cols.num': '<strong>#</strong> — número da série',
      'help.cols.kg': '<strong>KG</strong> — carga usada (peso)',
      'help.cols.reps': '<strong>REPS</strong> — repetições feitas',
      'help.cols.check': '<strong>✓</strong> — confirma a série e inicia o descanso',
      'help.screen.title': 'Na tela do treino',
      'help.screen.timer': 'O cronômetro no topo é o tempo total do treino.',
      'help.screen.ex': 'O chip no exercício é o tempo daquele exercício.',
      'help.screen.rest': 'A barra inferior é o descanso regressivo.',
      'plan.title': 'Seu plano',
      'plan.phase': 'Agora: condicionamento e saúde · Depois: emagrecimento · Futuro: definição',
      'plan.settings': 'Configurar',
      'plan.loading': 'Carregando plano…',
      'plan.setupTitle': 'Configure seu plano',
      'plan.setupBody': 'Escolha a rotina base, o cardio opcional e os dias da semana para ver a próxima sessão aqui.',
      'plan.setupAction': 'Configurar plano',
      'plan.next': 'Próxima sessão',
      'plan.kind.base': 'Rotina base',
      'plan.kind.optional': 'Cardio opcional · meta flexível de 50%',
      'plan.kind.extra': 'Fora do plano',
      'plan.window': 'Janela {start}–{end}',
      'plan.warmup.title': 'Aquecimento',
      'plan.warmup.easy': 'Comece com 5–8 min de esteira em ritmo fácil. Depois:',
      'plan.warmup.a1': 'Gato-vaca — 8 repetições lentas',
      'plan.warmup.a2': 'Círculos de quadril — 5 por lado',
      'plan.warmup.a3': 'Bird dog — 6 por lado',
      'plan.warmup.b1': 'Rotação externa isométrica na parede — 20 s por lado',
      'plan.warmup.b2': 'Prone Y-T-W — 5 repetições de cada letra',
      'plan.warmup.b3': 'Mobilidade torácica / gato-vaca — 6 repetições',
      'plan.warmup.c1': 'Agachamento com peso corporal — 10 repetições',
      'plan.warmup.c2': 'Ponte de glúteos — 10 repetições',
      'plan.warmup.c3': 'Elevação de joelho no degrau — 8 por lado',
      'plan.warmup.d1': 'Caminhada bem leve, respirando fundo — 2 min',
      'plan.warmup.d2': 'Gato-vaca bem lento — 5 repetições',
      'plan.warmup.d3': 'Alongamento de quadril em pé, apoiado na parede — 20 s por lado',
      'plan.warmup.whyLight.sleep': 'Hoje o aquecimento está mais leve porque você dormiu mal.',
      'plan.warmup.whyLight.energy': 'Hoje o aquecimento está mais leve porque você está cansado.',
      'plan.warmup.whyLight.both': 'Hoje o aquecimento está mais leve porque você dormiu mal e está cansado.',
      'plan.warmup.note': 'Movimentos leves e controlados para preparar o corpo. Pare se sentir dor ou desconforto.',
      'plan.cardio': 'Cardio alvo: até {min} min em ritmo confortável.',
      'plan.preTitle': 'Como você está hoje?',
      'plan.sleep': 'Sono',
      'plan.sleep.good': 'Bem dormido',
      'plan.sleep.poor': 'Dormi mal',
      'plan.energy': 'Energia',
      'plan.energy.good': 'Disposto',
      'plan.energy.okay': 'Ok',
      'plan.energy.tired': 'Cansado',
      'plan.preNone': 'Prefiro não responder',
      'plan.preNote': 'Opcional. Sono ruim ou cansaço intenso impedem a progressão automática do alvo de cardio.',
      'plan.guide.title': 'Antes de treinar',
      'plan.guide.meal': 'Com 1–2 h de antecedência, faça uma refeição leve e habitual com carboidrato e proteína.',
      'plan.guide.snack': 'Com pouco tempo e fome, um lanche pequeno e bem tolerado, como banana ou iogurte, já ajuda.',
      'plan.guide.water': 'Beba água antes, durante e depois do treino.',
      'plan.guide.sleep': 'Durma de 7 a 9 horas por noite.',
      'plan.guide.note': 'Orientação geral, não individual. Pare se sentir tontura ou mal-estar e procure um profissional quando precisar.',
      'plan.start': 'Iniciar rotina',
      'plan.missingRoutine': 'A rotina deste plano não está disponível. Abra as configurações e escolha outra.',
      'plan.upcoming': 'Próximas 4 semanas',
      'plan.agenda': 'Próximos 7 dias',
      'plan.agenda.recovery': 'Recuperação / sem treino',
      'plan.agenda.time': 'Início {time}',
      'plan.clearCheckins': 'Limpar check-ins de bem-estar',
      'plan.clearCheckinsConfirm': 'Apagar sono, energia, esforço e humor de todos os treinos? As conclusões dos treinos são mantidas.',
      'plan.clearCheckinsDone': 'Check-ins apagados. Conclusões mantidas.',
      'plan.saveError': 'Não consegui salvar o plano neste aparelho. Feche outras abas ou janelas do Treino e tente de novo.',
      'plan.configTitle': 'Configurar seu plano',
      'plan.configIntro': 'Escolha a rotina base, o cardio opcional e os dias da semana. Você pode mudar isso depois.',
      'plan.baseRoutine': 'Rotina base',
      'plan.optionalRoutine': 'Cardio opcional',
      'plan.optionalNone': 'Nenhum',
      'plan.baseWeekday': 'Dia da rotina base',
      'plan.optionalWeekday': 'Dia do cardio opcional',
      'plan.startTime': 'Início',
      'plan.endTime': 'Fim',
      'plan.configLater': 'Agora não',
      'plan.configSave': 'Salvar plano',
      'plan.configSaved': 'Plano salvo',
      'plan.sameRoutine': 'Escolha rotinas diferentes para base e cardio.',
      'plan.badWindow': 'O fim precisa ser depois do início.',
      'plan.needBase': 'Escolha a rotina base.',
      'plan.noRoutines': 'Nenhuma rotina disponível. Conecte-se para carregar suas rotinas.',
      'plan.recovery.title': 'Depois do treino',
      'plan.recovery.cooldown': 'Faça 5 min de desaceleração e alongamento leve.',
      'plan.recovery.hydration': 'Beba água ao longo das próximas horas.',
      'plan.recovery.meal': 'Faça uma refeição normal com proteína e carboidrato.',
      'plan.recovery.sleep': 'Durma de 7 a 9 horas.',
      'plan.recovery.safety': 'Pare se sentir dor no peito, tontura ou falta de ar e procure orientação.',
      'summary.plan.title': 'Depois do treino',
      'summary.effort': 'Esforço percebido',
      'summary.effort.none': 'Prefiro não responder',
      'summary.effort.light': 'Leve',
      'summary.effort.adequate': 'Adequado',
      'summary.effort.intense': 'Intenso',
      'summary.mood': 'Humor depois',
      'summary.mood.none': 'Prefiro não responder',
      'summary.mood.better': 'Melhor',
      'summary.mood.same': 'Igual',
      'summary.mood.worse': 'Pior',
      'summary.adapt.extra': 'Este treino não estava na cadência do plano; nada muda nas próximas datas.',
      'summary.adapt.onTime': 'No plano: próxima sessão em {next}.',
      'summary.adapt.early': 'Adiantado em relação a {planned}. O plano segue a partir de hoje; próxima sessão em {next}.',
      'summary.adapt.late': 'Feito depois de {planned}. O plano se ajusta; próxima sessão em {next}.',
      'summary.plan.saved': 'Check-in salvo',
      'help.close': 'Fechar'
    },
    en: {
      'app.title': 'Workout',
      'app.description': 'Workout mode for your wger routines',
      'app.subtitle': 'Sign in with your wger account to load your routines.',
      'login.user': 'Username',
      'login.pass': 'Password',
      'login.submit': 'Sign in',
      'login.submitting': 'Signing in…',
      'login.note': 'Your session stays saved on this device. Tap “Sign out” to erase it.',
      'login.missing': 'Enter your username and password.',
      'login.bad': 'Invalid username or password.',
      'login.rate': 'Too many login attempts. Wait a minute.',
      'login.failStatus': 'Could not sign in (error {status}).',
      'login.unexpected': 'Unexpected login response.',
      'session.expired': 'Your session expired. Sign in again.',
      'error.connect': 'Could not connect.',
      'error.server': 'Could not connect to the server.',
      'error.status': 'Error {status}',
      'nav.help': 'Help',
      'nav.back': 'Back',
      'nav.history': 'History',
      'nav.logout': 'Sign out',
      'nav.finish': 'Finish',
      'nav.language': 'Language',
      'nav.menu': 'Menu',
      'menu.title': 'Menu',
      'menu.extended': 'Extended mode',
      'menu.web': 'Full web interface',
      'aside.title': 'Sets in progress',
      'aside.elapsed': 'Workout time',
      'aside.empty': 'Open a block to see its sets here.',
      'routines.section': 'Your routines',
      'routines.empty': 'No routines found in this account.',
      'routines.load': 'Could not load your routines.',
      'routines.retry': 'Try again',
      'routines.inProgress': 'In progress',
      'routines.fallback': 'Routine',
      'offlineMode.title': 'Offline mode',
      'offlineMode.prepare': 'Prepare',
      'offlineMode.refresh': 'Refresh',
      'offlineMode.preparing': 'Preparing {done}/{total}…',
      'offlineMode.none': 'Nothing prepared for offline use',
      'offlineMode.ready': 'Ready: {ready}/{total} routines',
      'offlineMode.partial': 'Ready: {ready}/{total} · {failed} failed',
      'offlineMode.unavailable': 'No connection',
      'offlineMode.done': 'Routines ready for offline use',
      'offlineMode.donePartial': 'Preparation finished with failures',
      'history.sub': 'Latest entries',
      'history.empty': 'No sets logged yet.',
      'history.load': 'Could not load the history.',
      'history.today': 'Today',
      'history.yesterday': 'Yesterday',
      'workout.title': 'Workout',
      'workout.day': 'Day',
      'workout.noDay': 'This routine has no workout day.',
      'workout.noExercises': 'This routine has no exercises.',
      'workout.open': 'Could not open the workout.',
      'workout.resumed': 'Workout resumed',
      'workout.offlineDay': 'Offline — workout from {date} recovered on this device.',
      'workout.restDay': 'Today is a rest day in this routine.',
      'workout.closed': 'Workout closed',
      'workout.progress': '{done}/{total} sets',
      'workout.exerciseCount': '{n} exercises',
      'exercise.fallback': 'Exercise #{id}',
      'warmup': 'Warm-up',
      'superset': 'Superset {n}',
      'cardio': 'Cardio',
      'summary.title': 'Workout complete',
      'summary.duration': 'Duration',
      'summary.sets': 'Sets',
      'summary.volume': 'Volume',
      'summary.pending': 'Pending',
      'summary.back': 'Back to routines',
      'summary.sessionEnd': 'Session close',
      'summary.setPart': '{name} — set {n}',
      'summary.part': '{name} — {part}',
      'finish.confirm': 'Finish workout? Your sets are already saved.',
      'finish.confirmEmpty': 'No sets logged. Finish the workout anyway?',
      'leave.confirm': 'Leave the workout? Logged sets stay saved and you can resume later.',
      'cancel.action': 'Cancel workout',
      'cancel.title': 'Cancel workout?',
      'cancel.body': "This session's records will be deleted.",
      'cancel.confirm': 'Cancel workout',
      'cancel.done': 'Workout cancelled',
      'cancel.error': 'Could not delete every record. The workout was kept; try cancelling again.',
      'logout.confirm': 'Sign out of this device? Unsynced workout drafts stay saved on this device.',
      'sync.synced': 'Synced',
      'sync.syncing': 'Syncing…',
      'sync.pending': '{n} pending',
      'sync.error': 'Sync error',
      'sync.retry': 'Retry',
      'storage.error': 'Local storage unavailable — workout drafts will not be saved on this device.',
      'workout.stale': 'The workout was changed in another tab and was reloaded.',
      'set.header': 'Set',
      'set.reps': 'reps',
      'set.seconds': 'sec',
      'set.rir': 'RIR',
      'set.rirAria': 'Set {n} RIR',
      'set.rirChoose': 'Choose RIR',
      'set.rirOptions': 'RIR options',
      'set.register': 'Log set',
      'set.unregister': 'Undo set',
      'set.updated': 'Set updated',
      'set.removed': 'Set removed',
      'set.removeConfirm': 'Remove this set from the history?',
      'set.removeError': 'Could not remove the set.',
      'set.needReps': 'Enter the repetitions',
      'set.needSeconds': 'Enter the seconds',
      'set.rirRange': 'RIR ranges from 0 to 4',
      'rir.what': 'What is RIR?',
      'rir.aria': 'Set RIR',
      'rir.option0': '0 — to failure',
      'rir.option1': '1 — 1 rep left',
      'rir.option2': '2 — 2 reps left (default)',
      'rir.option3': '3 — 3 reps left (light)',
      'cardio.sub': 'Log cardio time and distance.',
      'cardio.minutes': 'Time (min)',
      'cardio.distance': 'Distance (km)',
      'cardio.register': 'Log',
      'cardio.registered': 'Logged ✓',
      'cardio.removed': 'Cardio removed',
      'cardio.removeConfirm': 'Remove this cardio from the history?',
      'cardio.removeError': 'Could not remove the cardio.',
      'cardio.needTime': 'Enter the time',
      'cardio.needEither': 'Enter the time or the distance',
      'cardio.time': 'time',
      'cardio.distanceWord': 'distance',
      'cardio.timeUpdated': 'Time updated',
      'cardio.distanceUpdated': 'Distance updated',
      'cardio.distanceRemoved': 'Distance removed',
      'cardio.removePart': 'Could not remove {part}.',
      'rest.label': 'Rest',
      'rest.done': 'Rest complete',
      'rest.add': '+15s',
      'rest.skip': 'Skip',
      'online': 'Connection restored',
      'offline': 'No connection — changes stay pending on this device',
      'help.title': 'How to read the table',
      'help.rir.title': 'What RIR means',
      'help.rir.intro': 'RIR — Reps in Reserve: how many more reps you could still do with good form before failing.',
      'help.rir.li1': '<strong>RIR 2</strong> — stopped with 2 more in the tank (moderate effort — the default for your sets)',
      'help.rir.li2': '<strong>RIR 1</strong> — just 1 more left (heavy)',
      'help.rir.li3': '<strong>RIR 0</strong> — to failure (maximum — only on the last set of each exercise)',
      'help.rir.note': 'The RIR of each set is adjustable: type a value from 0 to 4 in the field or tap the ▾ button to pick an option. The change also applies to sets already logged.',
      'help.cols.title': 'Set table columns',
      'help.cols.num': '<strong>#</strong> — set number',
      'help.cols.kg': '<strong>KG</strong> — load used (weight)',
      'help.cols.reps': '<strong>REPS</strong> — reps performed',
      'help.cols.check': '<strong>✓</strong> — confirms the set and starts the rest timer',
      'help.screen.title': 'On the workout screen',
      'help.screen.timer': 'The timer at the top is the total workout time.',
      'help.screen.ex': 'The chip on the exercise is that exercise’s time.',
      'help.screen.rest': 'The bottom bar is the countdown rest timer.',
      'plan.title': 'Your plan',
      'plan.phase': 'Now: conditioning and health · Next: weight loss · Later: definition',
      'plan.settings': 'Set up',
      'plan.loading': 'Loading plan…',
      'plan.setupTitle': 'Set up your plan',
      'plan.setupBody': 'Pick the base routine, the optional cardio and the weekdays to see your next session here.',
      'plan.setupAction': 'Set up plan',
      'plan.next': 'Next session',
      'plan.kind.base': 'Base routine',
      'plan.kind.optional': 'Optional cardio · flexible 50% target',
      'plan.kind.extra': 'Off plan',
      'plan.window': 'Window {start}–{end}',
      'plan.warmup.title': 'Warm-up',
      'plan.warmup.easy': 'Start with 5–8 min of easy treadmill. Then:',
      'plan.warmup.a1': 'Cat-cow — 8 slow reps',
      'plan.warmup.a2': 'Hip circles — 5 per side',
      'plan.warmup.a3': 'Bird dog — 6 per side',
      'plan.warmup.b1': 'Wall isometric external rotation — 20 s per side',
      'plan.warmup.b2': 'Prone Y-T-W — 5 reps of each letter',
      'plan.warmup.b3': 'Thoracic mobility / cat-cow — 6 reps',
      'plan.warmup.c1': 'Bodyweight squat — 10 reps',
      'plan.warmup.c2': 'Glute bridge — 10 reps',
      'plan.warmup.c3': 'Step-up knee raise — 8 per side',
      'plan.warmup.d1': 'Very easy walk, breathing deeply — 2 min',
      'plan.warmup.d2': 'Slow cat-cow — 5 reps',
      'plan.warmup.d3': 'Standing hip stretch, hand on the wall — 20 s per side',
      'plan.warmup.whyLight.sleep': 'Today the warm-up is lighter because you slept badly.',
      'plan.warmup.whyLight.energy': 'Today the warm-up is lighter because you are tired.',
      'plan.warmup.whyLight.both': 'Today the warm-up is lighter because you slept badly and are tired.',
      'plan.warmup.note': 'Light, controlled movements to prepare the body. Stop if you feel pain or discomfort.',
      'plan.cardio': 'Cardio target: up to {min} min at a comfortable pace; keep breathing easy enough to talk.',
      'plan.preTitle': 'How are you today?',
      'plan.sleep': 'Sleep',
      'plan.sleep.good': 'Slept well',
      'plan.sleep.poor': 'Slept badly',
      'plan.energy': 'Energy',
      'plan.energy.good': 'Fresh',
      'plan.energy.okay': 'Okay',
      'plan.energy.tired': 'Tired',
      'plan.preNone': 'Rather not say',
      'plan.preNote': 'Optional. Poor sleep or heavy fatigue prevent the cardio target from progressing automatically.',
      'plan.guide.title': 'Before you train',
      'plan.guide.meal': 'With 1–2 h to spare, have a light, familiar meal with carbohydrate and protein.',
      'plan.guide.snack': 'Short on time and hungry? A small snack you tolerate well, like a banana or yogurt, is enough.',
      'plan.guide.water': 'Drink water before, during and after the session.',
      'plan.guide.sleep': 'Sleep 7 to 9 hours a night.',
      'plan.guide.note': 'General guidance, not individual advice. Stop if you feel dizzy or unwell and seek a professional when needed.',
      'plan.start': 'Start routine',
      'plan.missingRoutine': 'This plan’s routine is not available. Open the settings and pick another one.',
      'plan.upcoming': 'Next 4 weeks',
      'plan.agenda': 'Next 7 days',
      'plan.agenda.recovery': 'Recovery / no workout',
      'plan.agenda.time': 'Start {time}',
      'plan.clearCheckins': 'Clear wellness check-ins',
      'plan.clearCheckinsConfirm': 'Erase sleep, energy, effort and mood from all workouts? Workout completions are kept.',
      'plan.clearCheckinsDone': 'Check-ins cleared. Completions kept.',
      'plan.saveError': 'I could not save the plan on this device. Close other Workout tabs or windows and try again.',
      'plan.configTitle': 'Configure your plan',
      'plan.configIntro': 'Pick the base routine, the optional cardio and the weekdays. You can change this later.',
      'plan.baseRoutine': 'Base routine',
      'plan.optionalRoutine': 'Optional cardio',
      'plan.optionalNone': 'None',
      'plan.baseWeekday': 'Base routine day',
      'plan.optionalWeekday': 'Optional cardio day',
      'plan.startTime': 'Start',
      'plan.endTime': 'End',
      'plan.configLater': 'Not now',
      'plan.configSave': 'Save plan',
      'plan.configSaved': 'Plan saved',
      'plan.sameRoutine': 'Pick different routines for base and cardio.',
      'plan.badWindow': 'The end must be after the start.',
      'plan.needBase': 'Pick the base routine.',
      'plan.noRoutines': 'No routines available. Sign in to load your routines.',
      'plan.recovery.title': 'After the workout',
      'plan.recovery.cooldown': 'Do 5 min of easy cool-down and light stretching.',
      'plan.recovery.hydration': 'Drink water over the next few hours.',
      'plan.recovery.meal': 'Have a normal meal with protein and carbs.',
      'plan.recovery.sleep': 'Sleep 7 to 9 hours.',
      'plan.recovery.safety': 'Stop if you feel chest pain, dizziness or shortness of breath and seek guidance.',
      'summary.plan.title': 'After the workout',
      'summary.effort': 'Perceived effort',
      'summary.effort.none': 'Rather not say',
      'summary.effort.light': 'Light',
      'summary.effort.adequate': 'Adequate',
      'summary.effort.intense': 'Intense',
      'summary.mood': 'Mood afterwards',
      'summary.mood.none': 'Rather not say',
      'summary.mood.better': 'Better',
      'summary.mood.same': 'Same',
      'summary.mood.worse': 'Worse',
      'summary.adapt.extra': 'This workout was outside the plan cadence; nothing changes in the next dates.',
      'summary.adapt.onTime': 'On plan: next session on {next}.',
      'summary.adapt.early': 'Ahead of {planned}. The plan continues from today; next session on {next}.',
      'summary.adapt.late': 'Done after {planned}. The plan adjusts; next session on {next}.',
      'summary.plan.saved': 'Check-in saved',
      'help.close': 'Close'
    },
    es: {
      'app.title': 'Entrenamiento',
      'app.description': 'Modo entrenamiento para tus rutinas de wger',
      'app.subtitle': 'Inicia sesión con tu cuenta de wger para cargar tus rutinas.',
      'login.user': 'Usuario',
      'login.pass': 'Contraseña',
      'login.submit': 'Entrar',
      'login.submitting': 'Entrando…',
      'login.note': 'La sesión se guarda en este dispositivo. Toca “Salir” para borrarla.',
      'login.missing': 'Completa usuario y contraseña.',
      'login.bad': 'Usuario o contraseña incorrectos.',
      'login.rate': 'Demasiados intentos de inicio de sesión. Espera un minuto.',
      'login.failStatus': 'No se pudo entrar (error {status}).',
      'login.unexpected': 'Respuesta de inicio de sesión inesperada.',
      'session.expired': 'Tu sesión expiró. Inicia sesión de nuevo.',
      'error.connect': 'No se pudo conectar.',
      'error.server': 'No se pudo conectar al servidor.',
      'error.status': 'Error {status}',
      'nav.help': 'Ayuda',
      'nav.back': 'Volver',
      'nav.history': 'Historial',
      'nav.logout': 'Salir',
      'nav.finish': 'Terminar',
      'nav.language': 'Idioma',
      'nav.menu': 'Menú',
      'menu.title': 'Menú',
      'menu.extended': 'Modo extendido',
      'menu.web': 'Interfaz web completa',
      'aside.title': 'Series en curso',
      'aside.elapsed': 'Tiempo de entrenamiento',
      'aside.empty': 'Abre un bloque para ver sus series aquí.',
      'routines.section': 'Tus rutinas',
      'routines.empty': 'No se encontraron rutinas en esta cuenta.',
      'routines.load': 'No se pudieron cargar las rutinas.',
      'routines.retry': 'Reintentar',
      'routines.inProgress': 'En curso',
      'routines.fallback': 'Rutina',
      'offlineMode.title': 'Modo sin conexión',
      'offlineMode.prepare': 'Preparar',
      'offlineMode.refresh': 'Actualizar',
      'offlineMode.preparing': 'Preparando {done}/{total}…',
      'offlineMode.none': 'Nada preparado para usar sin internet',
      'offlineMode.ready': 'Listo: {ready}/{total} rutinas',
      'offlineMode.partial': 'Listo: {ready}/{total} · fallaron {failed}',
      'offlineMode.unavailable': 'Sin conexión',
      'offlineMode.done': 'Rutinas listas para usar sin conexión',
      'offlineMode.donePartial': 'Preparación terminada con fallos',
      'history.sub': 'Últimos registros',
      'history.empty': 'Aún no hay series registradas.',
      'history.load': 'No se pudo cargar el historial.',
      'history.today': 'Hoy',
      'history.yesterday': 'Ayer',
      'workout.title': 'Entrenamiento',
      'workout.day': 'Día',
      'workout.noDay': 'Esta rutina no tiene un día de entrenamiento.',
      'workout.noExercises': 'Esta rutina no tiene ejercicios registrados.',
      'workout.open': 'No se pudo abrir el entrenamiento.',
      'workout.resumed': 'Entrenamiento reanudado',
      'workout.offlineDay': 'Sin conexión — entrenamiento del {date} recuperado en este dispositivo.',
      'workout.restDay': 'Hoy es día de descanso en esta rutina.',
      'workout.closed': 'Entrenamiento cerrado',
      'workout.progress': '{done}/{total} series',
      'workout.exerciseCount': '{n} ejercicios',
      'exercise.fallback': 'Ejercicio #{id}',
      'warmup': 'Calentamiento',
      'superset': 'Superserie {n}',
      'cardio': 'Cardio',
      'summary.title': 'Entrenamiento completado',
      'summary.duration': 'Duración',
      'summary.sets': 'Series',
      'summary.volume': 'Volumen',
      'summary.pending': 'Pendientes',
      'summary.back': 'Volver a las rutinas',
      'summary.sessionEnd': 'Cierre de la sesión',
      'summary.setPart': '{name} — serie {n}',
      'summary.part': '{name} — {part}',
      'finish.confirm': '¿Terminar el entrenamiento? Las series ya están guardadas.',
      'finish.confirmEmpty': 'No hay series registradas. ¿Terminar el entrenamiento igual?',
      'leave.confirm': '¿Salir del entrenamiento? Las series registradas quedan guardadas y puedes reanudar después.',
      'cancel.action': 'Cancelar entrenamiento',
      'cancel.title': '¿Cancelar entrenamiento?',
      'cancel.body': 'Los registros de esta sesión se borrarán.',
      'cancel.confirm': 'Cancelar entrenamiento',
      'cancel.done': 'Entrenamiento cancelado',
      'cancel.error': 'No se pudieron borrar todos los registros. El entrenamiento se mantuvo; intenta cancelarlo de nuevo.',
      'logout.confirm': '¿Salir de la cuenta en este dispositivo? Los borradores no sincronizados quedan guardados en este dispositivo.',
      'sync.synced': 'Sincronizado',
      'sync.syncing': 'Sincronizando…',
      'sync.pending': '{n} pendiente(s)',
      'sync.error': 'Error al sincronizar',
      'sync.retry': 'Reintentar',
      'storage.error': 'Almacenamiento local no disponible — los borradores de este entrenamiento no se guardarán en este dispositivo.',
      'workout.stale': 'El entrenamiento cambió en otra pestaña y se recargó.',
      'set.header': 'Serie',
      'set.reps': 'reps',
      'set.seconds': 'seg',
      'set.rir': 'RIR',
      'set.rirAria': 'RIR de la serie {n}',
      'set.rirChoose': 'Elegir RIR',
      'set.rirOptions': 'Opciones de RIR',
      'set.register': 'Registrar serie',
      'set.unregister': 'Deshacer serie',
      'set.updated': 'Serie actualizada',
      'set.removed': 'Serie eliminada',
      'set.removeConfirm': '¿Eliminar esta serie del historial?',
      'set.removeError': 'No se pudo eliminar la serie.',
      'set.needReps': 'Indica las repeticiones',
      'set.needSeconds': 'Indica los segundos',
      'set.rirRange': 'El RIR va de 0 a 4',
      'rir.what': '¿Qué es el RIR?',
      'rir.aria': 'RIR de la serie',
      'rir.option0': '0 — hasta el fallo',
      'rir.option1': '1 — quedaba 1 repetición',
      'rir.option2': '2 — quedaban 2 repeticiones (predeterminado)',
      'rir.option3': '3 — quedaban 3 repeticiones (ligero)',
      'cardio.sub': 'Registra tiempo y distancia del cardio.',
      'cardio.minutes': 'Tiempo (min)',
      'cardio.distance': 'Distancia (km)',
      'cardio.register': 'Registrar',
      'cardio.registered': 'Registrado ✓',
      'cardio.removed': 'Cardio eliminado',
      'cardio.removeConfirm': '¿Eliminar este cardio del historial?',
      'cardio.removeError': 'No se pudo eliminar el cardio.',
      'cardio.needTime': 'Indica el tiempo',
      'cardio.needEither': 'Indica el tiempo o la distancia',
      'cardio.time': 'tiempo',
      'cardio.distanceWord': 'distancia',
      'cardio.timeUpdated': 'Tiempo actualizado',
      'cardio.distanceUpdated': 'Distancia actualizada',
      'cardio.distanceRemoved': 'Distancia eliminada',
      'cardio.removePart': 'No se pudo eliminar {part}.',
      'rest.label': 'Descanso',
      'rest.done': 'Descanso terminado',
      'rest.add': '+15s',
      'rest.skip': 'Saltar',
      'online': 'Conexión restablecida',
      'offline': 'Sin conexión — los cambios quedan pendientes en este dispositivo',
      'help.title': 'Cómo leer la tabla',
      'help.rir.title': 'Qué es el RIR',
      'help.rir.intro': 'RIR — Repeticiones en Reserva (Reps in Reserve): cuántas repeticiones más podrías hacer con buena técnica antes del fallo.',
      'help.rir.li1': '<strong>RIR 2</strong> — paraste pudiendo hacer 2 más (esfuerzo moderado — predeterminado de tus series)',
      'help.rir.li2': '<strong>RIR 1</strong> — solo 1 más (pesado)',
      'help.rir.li3': '<strong>RIR 0</strong> — hasta el fallo (máximo — solo en la última serie de cada ejercicio)',
      'help.rir.note': 'El RIR de cada serie es ajustable: escribe un valor de 0 a 4 en el campo o toca el botón ▾ para elegir la opción. El cambio también aplica a series ya registradas.',
      'help.cols.title': 'Columnas de la tabla de series',
      'help.cols.num': '<strong>#</strong> — número de la serie',
      'help.cols.kg': '<strong>KG</strong> — carga usada (peso)',
      'help.cols.reps': '<strong>REPS</strong> — repeticiones hechas',
      'help.cols.check': '<strong>✓</strong> — confirma la serie e inicia el descanso',
      'help.screen.title': 'En la pantalla del entrenamiento',
      'help.screen.timer': 'El cronómetro de arriba es el tiempo total del entrenamiento.',
      'help.screen.ex': 'El chip del ejercicio es el tiempo de ese ejercicio.',
      'help.screen.rest': 'La barra inferior es el descanso regresivo.',
      'plan.title': 'Tu plan',
      'plan.phase': 'Ahora: acondicionamiento y salud · Después: adelgazar · Futuro: definición',
      'plan.settings': 'Configurar',
      'plan.loading': 'Cargando plan…',
      'plan.setupTitle': 'Configura tu plan',
      'plan.setupBody': 'Elige la rutina base, el cardio opcional y los días de la semana para ver la próxima sesión aquí.',
      'plan.setupAction': 'Configurar plan',
      'plan.next': 'Próxima sesión',
      'plan.kind.base': 'Rutina base',
      'plan.kind.optional': 'Cardio opcional · meta flexible del 50%',
      'plan.kind.extra': 'Fuera del plan',
      'plan.window': 'Ventana {start}–{end}',
      'plan.warmup.title': 'Calentamiento',
      'plan.warmup.easy': 'Empieza con 5–8 min de cinta a ritmo fácil. Luego:',
      'plan.warmup.a1': 'Gato-vaca — 8 repeticiones lentas',
      'plan.warmup.a2': 'Círculos de cadera — 5 por lado',
      'plan.warmup.a3': 'Bird dog — 6 por lado',
      'plan.warmup.b1': 'Rotación externa isométrica en la pared — 20 s por lado',
      'plan.warmup.b2': 'Prone Y-T-W — 5 repeticiones de cada letra',
      'plan.warmup.b3': 'Movilidad torácica / gato-vaca — 6 repeticiones',
      'plan.warmup.c1': 'Sentadilla con peso corporal — 10 repeticiones',
      'plan.warmup.c2': 'Puente de glúteos — 10 repeticiones',
      'plan.warmup.c3': 'Elevación de rodilla en el escalón — 8 por lado',
      'plan.warmup.d1': 'Caminata muy suave, respirando profundo — 2 min',
      'plan.warmup.d2': 'Gato-vaca bien lento — 5 repeticiones',
      'plan.warmup.d3': 'Estiramiento de cadera de pie, apoyado en la pared — 20 s por lado',
      'plan.warmup.whyLight.sleep': 'Hoy el calentamiento es más suave porque dormiste mal.',
      'plan.warmup.whyLight.energy': 'Hoy el calentamiento es más suave porque estás cansado.',
      'plan.warmup.whyLight.both': 'Hoy el calentamiento es más suave porque dormiste mal y estás cansado.',
      'plan.warmup.note': 'Movimientos suaves y controlados para preparar el cuerpo. Detente si sientes dolor o molestia.',
      'plan.cardio': 'Cardio objetivo: hasta {min} min a ritmo cómodo.',
      'plan.preTitle': '¿Cómo estás hoy?',
      'plan.sleep': 'Sueño',
      'plan.sleep.good': 'Dormí bien',
      'plan.sleep.poor': 'Dormí mal',
      'plan.energy': 'Energía',
      'plan.energy.good': 'Con ganas',
      'plan.energy.okay': 'Normal',
      'plan.energy.tired': 'Cansado',
      'plan.preNone': 'Prefiero no responder',
      'plan.preNote': 'Opcional. Dormir mal o mucho cansancio impiden que el objetivo de cardio avance automáticamente.',
      'plan.guide.title': 'Antes de entrenar',
      'plan.guide.meal': 'Con 1–2 h de margen, haz una comida ligera y habitual con carbohidrato y proteína.',
      'plan.guide.snack': 'Si tienes poco tiempo y hambre, un tentempié pequeño que toleres bien, como plátano o yogur, basta.',
      'plan.guide.water': 'Bebe agua antes, durante y después del entrenamiento.',
      'plan.guide.sleep': 'Duerme de 7 a 9 horas por noche.',
      'plan.guide.note': 'Orientación general, no individual. Detente si sientes mareo o malestar y busca a un profesional cuando lo necesites.',
      'plan.start': 'Iniciar rutina',
      'plan.missingRoutine': 'La rutina de este plan no está disponible. Abre la configuración y elige otra.',
      'plan.upcoming': 'Próximas 4 semanas',
      'plan.agenda': 'Próximos 7 días',
      'plan.agenda.recovery': 'Recuperación / sin entrenamiento',
      'plan.agenda.time': 'Inicio {time}',
      'plan.clearCheckins': 'Borrar check-ins de bienestar',
      'plan.clearCheckinsConfirm': '¿Borrar sueño, energía, esfuerzo y humor de todos los entrenamientos? Las conclusiones se mantienen.',
      'plan.clearCheckinsDone': 'Check-ins borrados. Conclusiones mantenidas.',
      'plan.saveError': 'No pude guardar el plan en este dispositivo. Cierra otras pestañas o ventanas de Entrenamiento e inténtalo de nuevo.',
      'plan.configTitle': 'Configurar tu plan',
      'plan.configIntro': 'Elige la rutina base, el cardio opcional y los días de la semana. Puedes cambiarlo después.',
      'plan.baseRoutine': 'Rutina base',
      'plan.optionalRoutine': 'Cardio opcional',
      'plan.optionalNone': 'Ninguno',
      'plan.baseWeekday': 'Día de la rutina base',
      'plan.optionalWeekday': 'Día del cardio opcional',
      'plan.startTime': 'Inicio',
      'plan.endTime': 'Fin',
      'plan.configLater': 'Ahora no',
      'plan.configSave': 'Guardar plan',
      'plan.configSaved': 'Plan guardado',
      'plan.sameRoutine': 'Elige rutinas diferentes para base y cardio.',
      'plan.badWindow': 'El fin debe ser posterior al inicio.',
      'plan.needBase': 'Elige la rutina base.',
      'plan.noRoutines': 'No hay rutinas disponibles. Inicia sesión para cargar tus rutinas.',
      'plan.recovery.title': 'Después del entrenamiento',
      'plan.recovery.cooldown': 'Haz 5 min de enfriamiento y estiramientos suaves.',
      'plan.recovery.hydration': 'Bebe agua durante las próximas horas.',
      'plan.recovery.meal': 'Haz una comida normal con proteína y carbohidratos.',
      'plan.recovery.sleep': 'Duerme de 7 a 9 horas.',
      'plan.recovery.safety': 'Detente si sientes dolor en el pecho, mareo o falta de aire y busca orientación.',
      'summary.plan.title': 'Después del entrenamiento',
      'summary.effort': 'Esfuerzo percibido',
      'summary.effort.none': 'Prefiero no responder',
      'summary.effort.light': 'Ligero',
      'summary.effort.adequate': 'Adecuado',
      'summary.effort.intense': 'Intenso',
      'summary.mood': 'Humor después',
      'summary.mood.none': 'Prefiero no responder',
      'summary.mood.better': 'Mejor',
      'summary.mood.same': 'Igual',
      'summary.mood.worse': 'Peor',
      'summary.adapt.extra': 'Este entrenamiento no seguía la cadencia del plan; nada cambia en las próximas fechas.',
      'summary.adapt.onTime': 'En el plan: próxima sesión el {next}.',
      'summary.adapt.early': 'Adelantado respecto a {planned}. El plan sigue desde hoy; próxima sesión el {next}.',
      'summary.adapt.late': 'Hecho después de {planned}. El plan se ajusta; próxima sesión el {next}.',
      'summary.plan.saved': 'Check-in guardado',
      'help.close': 'Cerrar'
    }
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };

  function langByCode(code) {
    for (var i = 0; i < LANGS.length; i++) {
      if (LANGS[i].code === code) return LANGS[i];
    }
    return null;
  }

  function storedLang() {
    var code = null;
    try { code = localStorage.getItem(LS_LANG); } catch (e) { code = null; }
    return langByCode(code) ? code : LANGS[0].code;
  }

  var currentLangCode = storedLang();

  function currentLang() {
    return langByCode(currentLangCode) || LANGS[0];
  }

  function uiLocale() {
    return currentLang().locale;
  }

  function t(key, vars) {
    var table = I18N[currentLang().code] || I18N['pt-BR'];
    var text = table[key];
    if (text == null) text = I18N['pt-BR'][key];
    if (text == null) return key;
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, function (match, name) {
      return vars[name] != null ? String(vars[name]) : match;
    });
  }

  function updateLangButtons() {
    var buttons = document.querySelectorAll('[data-lang-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].textContent = currentLang().short;
      buttons[i].setAttribute('aria-label', t('nav.language'));
      buttons[i].setAttribute('title', t('nav.language'));
    }
  }

  function applyTranslations() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    nodes = document.querySelectorAll('[data-i18n-html]');
    for (var j = 0; j < nodes.length; j++) {
      nodes[j].innerHTML = t(nodes[j].getAttribute('data-i18n-html'));
    }
    nodes = document.querySelectorAll('[data-i18n-title]');
    for (var k = 0; k < nodes.length; k++) {
      nodes[k].setAttribute('title', t(nodes[k].getAttribute('data-i18n-title')));
    }
    nodes = document.querySelectorAll('[data-i18n-aria-label]');
    for (var m = 0; m < nodes.length; m++) {
      nodes[m].setAttribute('aria-label', t(nodes[m].getAttribute('data-i18n-aria-label')));
    }
    nodes = document.querySelectorAll('[data-i18n-content]');
    for (var n = 0; n < nodes.length; n++) {
      nodes[n].setAttribute('content', t(nodes[n].getAttribute('data-i18n-content')));
    }
    document.documentElement.lang = currentLang().code;
    updateLangButtons();
    // O dashboard e o resumo são montados em JS: refaz com o novo idioma.
    if (auth && window.TreinoPlan) {
      if (document.body.dataset.screen === 'screen-routines') renderPlanDashboard();
      if (lastPlanCompletionId) renderSummaryPlan(lastPlanCompletionId);
    }
  }

  function setLanguage(code) {
    var next = langByCode(code);
    if (!next) return;
    var changed = next.code !== currentLang().code;
    currentLangCode = next.code;
    try { localStorage.setItem(LS_LANG, next.code); } catch (e) { /* modo privado */ }
    applyTranslations();
    if (!changed) return;

    var screen = document.body.dataset.screen;
    if (screen === 'screen-workout' && view) {
      startWorkout(view.routine, { pre: view.pre || null });
    } else if (screen === 'screen-history') {
      showHistory();
    } else if (screen === 'screen-routines') {
      renderRoutines();
    }
  }

  // ---------- modo estendido ----------

  function storedExtendedChoice() {
    var value = null;
    try { value = localStorage.getItem(LS_EXTENDED); } catch (e) { value = null; }
    return value === 'on' || value === 'off' ? value : null;
  }

  function wideViewport() {
    return !!(window.matchMedia && window.matchMedia('(min-width: 900px)').matches);
  }

  function extendedWanted() {
    var choice = storedExtendedChoice();
    if (choice) return choice === 'on';
    return wideViewport();
  }

  function applyExtendedMode() {
    document.body.classList.toggle('extended', extendedWanted());
  }

  function setExtendedMode(on) {
    try { localStorage.setItem(LS_EXTENDED, on ? 'on' : 'off'); } catch (e) { /* modo privado */ }
    applyExtendedMode();
    syncWorkoutAside();
  }

  var auth = readJSON(LS_AUTH);
  var refreshing = null;
  var nameMaps = {};
  var routinesCache = [];
  var view = null;
  var toastTimer = null;
  var wakeLock = null;
  var restState = { endAt: 0, total: 0, timer: null, hideTimer: null };
  var workoutClock = { timer: null };

  function AuthError(message) {
    this.name = 'AuthError';
    this.message = message || t('session.expired');
  }
  AuthError.prototype = Object.create(Error.prototype);
  AuthError.prototype.constructor = AuthError;

  function readJSON(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* modo privado */ }
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function parseNum(value) {
    if (value == null) return null;
    var raw = String(value).trim().replace(',', '.');
    if (!raw) return null;
    var n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  function fmtNum(value) {
    var n = Number(value);
    if (!Number.isFinite(n)) return '';
    if (Number.isInteger(n)) return String(n);
    var text = String(Math.round(n * 100) / 100);
    return uiLocale() === 'en-US' ? text : text.replace('.', ',');
  }

  function fmtClock(ms) {
    var total = Math.max(0, Math.ceil(ms / 1000));
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes + ':' + String(seconds).padStart(2, '0');
  }

  function fmtElapsed(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  }

  function fmtDuration(ms) {
    var minutes = Math.max(1, Math.round(ms / 60000));
    if (minutes < 60) return minutes + ' min';
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '');
  }

  function localDateISO(date) {
    var d = date || new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function dateLabel(iso) {
    var parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return iso || '';
    var date = new Date(parts[0], parts[1] - 1, parts[2]);
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var diff = Math.round((today - date) / 86400000);
    if (diff === 0) return t('history.today');
    if (diff === 1) return t('history.yesterday');
    return new Intl.DateTimeFormat(uiLocale(), { weekday: 'short', day: '2-digit', month: 'short' }).format(date);
  }

  // ---------- sessão / tokens ----------

  function saveAuth(next) {
    auth = next;
    if (next) writeJSON(LS_AUTH, next);
    else localStorage.removeItem(LS_AUTH);
  }

  function tokenExpMs(token) {
    try {
      var part = token.split('.')[1];
      var padded = part.replace(/-/g, '+').replace(/_/g, '/');
      padded += '='.repeat((4 - (padded.length % 4)) % 4);
      var payload = JSON.parse(atob(padded));
      return payload.exp ? payload.exp * 1000 : 0;
    } catch (e) { return 0; }
  }

  async function doRefresh() {
    if (!auth || !auth.refresh) throw new AuthError('Sem refresh token');
    var res = await fetch(API_BASE + '/allauth/app/v1/tokens/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: auth.refresh })
    });
    if (!res.ok) throw new AuthError('Refresh recusado');
    var body = await res.json().catch(function () { return {}; });
    var data = body.data || body;
    if (!data || !data.access_token) throw new AuthError('Refresh sem token');
    auth.access = data.access_token;
    if (data.refresh_token) auth.refresh = data.refresh_token;
    saveAuth(auth);
    return auth.access;
  }

  function refreshTokens() {
    if (!refreshing) {
      refreshing = doRefresh().finally(function () { refreshing = null; });
    }
    return refreshing;
  }

  async function api(path, opts) {
    if (!auth) throw new AuthError('Deslogado');
    if (auth.access && tokenExpMs(auth.access) - Date.now() < 90000) {
      try {
        await refreshTokens();
      } catch (err) {
        if (err instanceof AuthError) throw err;
        // falha de rede: segue com o token atual
      }
    }

    var options = opts || {};
    var headers = new Headers(options.headers || {});
    if (auth.access) headers.set('Authorization', 'Bearer ' + auth.access);
    var body = options.body;
    if (body && typeof body !== 'string') {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }

    var res = await fetch(API_BASE + path, {
      method: options.method || 'GET',
      headers: headers,
      body: body
    });

    if (res.status === 401 && !options._retry) {
      await refreshTokens();
      return api(path, Object.assign({}, options, { _retry: true }));
    }
    return res;
  }

  async function apiJSON(path, opts) {
    var res = await api(path, opts);
    if (!res.ok) {
      var text = await res.text().catch(function () { return ''; });
      var message = '';
      try { message = extractApiError(JSON.parse(text)); } catch (e) { /* texto puro */ }
      if (!message) message = text ? text.slice(0, 160) : t('error.status', { status: res.status });
      var error = new Error(message);
      error.status = res.status;
      throw error;
    }
    if (res.status === 204) return null;
    return res.json();
  }

  function extractApiError(body) {
    if (!body) return '';
    if (typeof body === 'string') return body;
    if (typeof body.detail === 'string') return body.detail;
    if (Array.isArray(body.errors) && body.errors[0]) return body.errors[0].message || '';
    if (Array.isArray(body.non_field_errors)) return body.non_field_errors.join(' ');
    var keys = Object.keys(body);
    for (var i = 0; i < keys.length; i++) {
      var value = body[keys[i]];
      if (Array.isArray(value) && value.length) return keys[i] + ': ' + value.join(' ');
      if (typeof value === 'string' && value) return keys[i] + ': ' + value;
    }
    return '';
  }

  function loginMessage(body, status) {
    if (status === 429) return t('login.rate');
    var raw = (body && body.errors && body.errors[0] && body.errors[0].message) || '';
    var known = {
      'Unable to log in with provided credentials.': t('login.bad'),
      'This field is required.': t('login.missing')
    };
    if (known[raw]) return known[raw];
    if (raw) return raw;
    if (status === 400) return t('login.bad');
    return t('login.failStatus', { status: status });
  }

  // ---------- rascunhos duráveis (IndexedDB via db.js) ----------

  var storageOk = false;
  var storageReady = Promise.resolve();
  var storageErrorShown = false;
  var draftsCache = {}; // routineId -> rascunho do dono atual (para os chips)
  // Cópias preparadas para uso offline (store "workouts" do db.js), sempre
  // filtradas pelo ownerKey atual: routineId -> registro preparado.
  var offlinePrep = { running: false, progress: { done: 0, total: 0 }, records: {}, failures: [] };

  function showStorageError(err) {
    console.error('Armazenamento de rascunhos:', err);
    var box = $('#storage-error');
    if (!box) return;
    box.textContent = t('storage.error');
    box.hidden = false;
    storageErrorShown = true;
  }

  function hideStorageError() {
    var box = $('#storage-error');
    if (box) box.hidden = true;
    storageErrorShown = false;
  }

  function ownerKey() {
    var user = auth && auth.user ? auth.user : {};
    var name = user.username || user.email || user.id || 'anon';
    return API_BASE + '::' + name;
  }

  function draftKeyFor(routineId, dayId, iteration) {
    return ownerKey() + '|' + routineId + '|' + (dayId || 0) + '|' + (iteration || 1);
  }

  function loadDraftsCache() {
    draftsCache = {};
    if (!storageOk || !auth) return Promise.resolve();
    return TreinoDB.listDrafts(ownerKey()).then(function (drafts) {
      drafts.forEach(function (draft) {
        if (draft && draft.routineId != null && draftHasVisibleEntries(draft)) {
          draftsCache[draft.routineId] = draft;
        }
      });
    }).catch(function (err) {
      console.warn('Não foi possível listar os rascunhos.', err);
    });
  }

  function updateDraftsCache(draft) {
    if (!draft || draft.routineId == null) return;
    if (draft.ownerKey !== ownerKey()) return;
    if (draftHasVisibleEntries(draft)) draftsCache[draft.routineId] = draft;
    else delete draftsCache[draft.routineId];
  }

  function removeDraftFromCache(routineId) {
    delete draftsCache[routineId];
  }

  // UUID estável para sessões e registros: crypto.randomUUID quando existe,
  // getRandomValues como fallback e aleatório simples como último recurso.
  function uuid() {
    var c = window.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    var bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') {
      c.getRandomValues(bytes);
    } else {
      for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = [];
    for (var j = 0; j < 16; j++) hex.push(bytes[j].toString(16).padStart(2, '0'));
    return hex[0] + hex[1] + hex[2] + hex[3] + '-' + hex[4] + hex[5] + '-' +
      hex[6] + hex[7] + '-' + hex[8] + hex[9] + '-' +
      hex[10] + hex[11] + hex[12] + hex[13] + hex[14] + hex[15];
  }

  var TAB_ID = uuid();
  var broadcast = null;
  try {
    if (typeof BroadcastChannel === 'function') broadcast = new BroadcastChannel('treino.drafts.v1');
  } catch (e) { broadcast = null; }

  function notifyDraftChange(key, owner) {
    if (!broadcast) return;
    try { broadcast.postMessage({ tab: TAB_ID, key: key, ownerKey: owner }); } catch (e) { /* ignorado */ }
  }

  function entryIsPending(entry) {
    return !!entry && (entry.deleted || !entry.serverKnown || entry.syncedRevision < entry.revision);
  }

  function eachDraftEntry(draft, fn) {
    var sets = draft && draft.sets ? draft.sets : {};
    Object.keys(sets).forEach(function (key) {
      var item = sets[key];
      if (!item) return;
      if (item.minutes || item.distance) {
        if (item.minutes) fn(item.minutes, key, 'minutes', item);
        if (item.distance) fn(item.distance, key, 'distance', item);
      } else {
        fn(item, key, null, null);
      }
    });
  }

  function draftHasPendingEntries(draft) {
    var pending = false;
    eachDraftEntry(draft, function (entry) {
      if (entryIsPending(entry)) pending = true;
    });
    return pending;
  }

  function draftHasVisibleEntries(draft) {
    var visible = false;
    eachDraftEntry(draft, function (entry) {
      if (!entry.deleted) visible = true;
    });
    return visible;
  }

  function draftHasPendingWork(draft) {
    return draftHasPendingEntries(draft) ||
      !!(draft.sessionId && !draft.sessionKnown) ||
      !!(draft.closePending && draft.sessionId && draft.sessionKnown);
  }

  function draftFromView(w) {
    return {
      ownerKey: w.ownerKey,
      routineId: w.routine.id,
      routineName: w.routine.name || '',
      dayId: w.dayId,
      iteration: w.iteration,
      date: w.date,
      revision: w.revision || 0,
      sessionId: w.sessionId,
      sessionKnown: !!w.sessionKnown,
      closePending: !!w.closePending,
      startedAt: w.startedAt,
      sets: w.sets,
      exTimes: w.exTimes,
      // Check-in pré-treino do plano, para sobreviver a reabrir o rascunho.
      pre: w.pre || null,
      // Blocos interpretados do dia: permitem renderizar o rascunho sem rede.
      blocks: w.blocks
    };
  }

  function persistWorkout() {
    if (!view || !storageOk) {
      if (view && !storageOk) showStorageError(new Error('IndexedDB indisponível'));
      return Promise.resolve();
    }
    var key = view.draftKey;
    var draft = draftFromView(view);
    return TreinoDB.putDraft(key, draft).then(function (record) {
      notifyDraftChange(key, draft.ownerKey);
      updateDraftsCache(record);
    }).catch(function (err) {
      showStorageError(err);
    });
  }

  // Catálogo de rotinas por dono (base da API + usuário): permite listar as
  // rotinas já vistas depois de um cold start sem conexão.
  function saveRoutineCatalog(routines) {
    if (!auth) return;
    writeJSON(LS_ROUTINES + ownerKey(), routines.map(function (routine) {
      return { id: routine.id, name: routine.name, description: routine.description || '' };
    }));
  }

  function loadRoutineCatalog() {
    var catalog = readJSON(LS_ROUTINES + ownerKey());
    catalog = Array.isArray(catalog) ? catalog.slice() : [];
    var byId = {};
    catalog.forEach(function (routine) { byId[String(routine.id)] = routine; });
    // Rotinas que só existem como rascunho local também aparecem.
    Object.keys(draftsCache).forEach(function (key) {
      var draft = draftsCache[key];
      if (!draft) return;
      var id = String(draft.routineId);
      if (!byId[id]) {
        byId[id] = { id: draft.routineId, name: draft.routineName || '', description: '' };
        catalog.push(byId[id]);
      }
      if (!byId[id].name && draft.routineName) byId[id].name = draft.routineName;
    });
    return catalog;
  }

  // ---------- plano adaptativo ----------

  // O plano vive no aparelho (store "plans" do db.js, um registro por
  // ownerKey). TreinoPlan é o motor puro; aqui só se lê, grava, renderiza e
  // liga os eventos. Nada de plano na API: conclusão de treino é a única
  // entrada, e o resto são datas calculadas a partir dela.

  var planState = null;
  var planOwner = null;
  var planLoadedOwner = null;
  var planLoading = null; // { owner, promise }
  var planInference = null; // promise do auto-default em andamento
  var planSheetDismissed = false;
  var planSheetAutoOpened = false;
  var planPre = { sleep: '', energy: '' };
  var lastPlanCompletionId = null;

  function planApi() {
    return window.TreinoPlan || null;
  }

  function ensurePlan() {
    var api = planApi();
    if (!api) return null;
    var owner = planOwner || ownerKey();
    if (!planState) {
      planState = api.create(owner);
      planOwner = owner;
    }
    return planState;
  }

  function planReady() {
    return !!(planState && planLoadedOwner && planLoadedOwner === ownerKey());
  }

  function loadPlan(force) {
    var api = planApi();
    if (!api || !auth) return Promise.resolve(null);
    var owner = ownerKey();
    if (!force && planState && planLoadedOwner === owner) return Promise.resolve(planState);
    if (planLoading && planLoading.owner === owner) return planLoading.promise;

    var promise = storageReady.then(function () {
      if (!storageOk || !window.TreinoDB) return api.normalize(null, owner);
      return TreinoDB.getPlan(owner).then(function (record) {
        return api.normalize(record, owner);
      }).catch(function (err) {
        console.warn('Não foi possível ler o plano salvo.', err);
        return api.normalize(planLoadedOwner === owner ? planState : null, owner);
      });
    }).then(function (plan) {
      if (planLoading && planLoading.owner === owner) planLoading = null;
      if (!plan || !auth || ownerKey() !== owner) return null;
      planState = plan;
      planOwner = owner;
      planLoadedOwner = owner;
      renderPlanDashboard();
      // Só depois de tentar o auto-default: se ele resolver o plano, a folha
      // de configuração não precisa abrir.
      return applyInferredPlanDefaults().then(function (outcome) {
        if (outcome !== 'applied' && outcome !== 'failed') maybeOpenPlanConfig();
        return plan;
      });
    }).catch(function (err) {
      if (planLoading && planLoading.owner === owner) planLoading = null;
      console.warn('Não foi possível carregar o plano.', err);
      return null;
    });

    planLoading = { owner: owner, promise: promise };
    return promise;
  }

  function savePlan() {
    if (!planApi() || !planState) return Promise.resolve();
    if (!storageOk || !auth || !window.TreinoDB) {
      return Promise.reject(new Error(t('plan.saveError')));
    }
    var owner = planOwner || ownerKey();
    return TreinoDB.putPlan(owner, planState).catch(function (err) {
      showStorageError(err);
      throw err;
    });
  }

  // Catálogo efetivo: o que veio da API nesta sessão ou, sem rede, o que já
  // foi visto neste aparelho.
  function routinePool() {
    return (routinesCache.length ? routinesCache : loadRoutineCatalog()).slice();
  }

  // Onboarding sem prompt obrigatório: quando o aparelho já conhece o
  // catálogo, o plano nasce apontando para a rotina base e o cardio opcional
  // mais prováveis. Só mexe num plano cru; escolha do usuário (mesmo a que
  // falhou ao salvar) nunca é sobrescrita.
  //
  // Resolve 'applied' | 'skipped' | 'empty' | 'failed'.
  function applyInferredPlanDefaults() {
    var api = planApi();
    if (!api || !auth || !planReady() || !planState) return Promise.resolve('skipped');
    if (planState.configured) return Promise.resolve('skipped');
    var config = planState.config || {};
    if (config.baseRoutineId != null || config.optionalRoutineId != null) return Promise.resolve('skipped');
    if (planInference) return planInference;

    var pool = routinePool();
    if (!pool.length || typeof api.inferConfig !== 'function') return Promise.resolve('empty');
    var inferred = api.inferConfig(pool);
    if (!inferred) return Promise.resolve('empty');

    var owner = planOwner || ownerKey();
    var plan = planState;
    plan.config = inferred;
    plan.configured = true;

    var promise = savePlan().then(function () {
      if (planInference === promise) planInference = null;
      // Trocou de conta no meio do caminho: o registro foi para o dono certo,
      // mas a tela agora é de outro plano.
      if (planOwner !== owner || planState !== plan) return 'skipped';
      renderPlanDashboard();
      closePlanConfig(false);
      return 'applied';
    }).catch(function () {
      if (planInference === promise) planInference = null;
      if (planOwner === owner && planState === plan) {
        plan.configured = false;
        renderPlanDashboard();
        toast(t('plan.saveError'));
      }
      return 'failed';
    });
    planInference = promise;
    return promise;
  }

  // Chamado nos dois caminhos de carga (plano e catálogo): o que chegar por
  // último tenta o auto-default; se nem isso nem a inferência resolverem,
  // aí sim a folha pode abrir.
  function syncPlanDefaults() {
    return applyInferredPlanDefaults().then(function (outcome) {
      if (outcome !== 'applied' && outcome !== 'failed') maybeOpenPlanConfig();
      return outcome;
    });
  }

  // Outra aba ou o retorno ao app: relê só se este dono já tinha plano em tela.
  function refreshPlan() {
    if (!auth || !planApi() || planLoadedOwner !== ownerKey()) return;
    loadPlan(true);
  }

  function routineById(id) {
    if (id == null) return null;
    var pool = routinesCache.length ? routinesCache : loadRoutineCatalog();
    for (var i = 0; i < pool.length; i++) {
      if (String(pool[i].id) === String(id)) return pool[i];
    }
    return null;
  }

  function planDateLabel(isoDate) {
    if (!isoDate) return '';
    var parts = String(isoDate).split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return String(isoDate);
    var date = new Date(parts[0], parts[1] - 1, parts[2]);
    return new Intl.DateTimeFormat(uiLocale(), { weekday: 'short', day: '2-digit', month: 'short' }).format(date);
  }

  function hasPlanCheckins(plan) {
    if (!plan || !Array.isArray(plan.completions)) return false;
    return plan.completions.some(function (item) {
      if (!item) return false;
      return !!(item.effort || item.mood || (item.pre && (item.pre.sleep || item.pre.energy)));
    });
  }

  function currentPlanPre() {
    if (!planPre.sleep && !planPre.energy) return null;
    return { sleep: planPre.sleep || null, energy: planPre.energy || null };
  }

  function planPreSelect(id, label, options, current) {
    var field = el('label', 'field field-compact');
    field.appendChild(el('span', null, label));
    var select = el('select');
    select.id = id;
    var none = el('option', null, t('plan.preNone'));
    none.value = '';
    select.appendChild(none);
    options.forEach(function (entry) {
      var node = el('option', null, entry.label);
      node.value = entry.value;
      select.appendChild(node);
    });
    select.value = current || '';
    select.addEventListener('change', function () {
      if (id === 'plan-pre-sleep') planPre.sleep = select.value;
      else planPre.energy = select.value;
      // O check-in decide a variante do aquecimento: o painel reflete a
      // resposta na hora e recria os selects já com os valores salvos.
      renderPlanDashboard();
    });
    field.appendChild(select);
    return field;
  }

  function renderPlanDashboard() {
    var box = $('#plan-dashboard');
    if (!box) return;
    var api = planApi();
    if (!auth || !api) {
      box.hidden = true;
      var stale = $('#plan-body');
      if (stale) stale.innerHTML = '';
      return;
    }
    box.hidden = false;

    var ready = planReady();
    var configured = !!(ready && planState.configured);

    var phase = $('#plan-phase');
    if (phase) {
      phase.textContent = t('plan.phase');
      phase.hidden = !configured;
    }
    var settings = $('#plan-settings');
    if (settings) settings.hidden = !configured;

    var body = $('#plan-body');
    if (!body) return;
    body.innerHTML = '';

    if (!ready) {
      body.appendChild(el('p', 'plan-note', t('plan.loading')));
      return;
    }

    var plan = planState;
    if (!plan.configured) {
      body.appendChild(el('p', 'plan-note', t('plan.setupBody')));
      var setup = el('button', 'btn btn-primary btn-sm', t('plan.setupAction'));
      setup.type = 'button';
      setup.addEventListener('click', openPlanConfig);
      body.appendChild(setup);
      return;
    }

    var today = localDateISO();
    var next = api.occurrence(plan, 'base', today);
    if (plan.config.optionalRoutineId != null) {
      var optional = api.occurrence(plan, 'optional', today);
      if (optional.date < next.date) next = optional;
    }

    var nextRoutine = routineById(next.routineId);
    var nextBox = el('div', 'plan-next');
    nextBox.appendChild(el('span', 'plan-label', t('plan.next')));

    var head = el('div', 'plan-next-head');
    head.appendChild(el('span', 'plan-date', planDateLabel(next.date)));
    head.appendChild(el('span', 'plan-kind plan-kind-' + next.kind, t('plan.kind.' + next.kind)));
    nextBox.appendChild(head);
    nextBox.appendChild(el('p', 'plan-routine', nextRoutine
      ? (nextRoutine.name || t('routines.fallback'))
      : t('plan.missingRoutine')));

    var meta = el('ul', 'plan-meta');
    meta.appendChild(el('li', null, t('plan.window', { start: plan.config.startTime, end: plan.config.endTime })));
    meta.appendChild(el('li', null, t('plan.cardio', { min: api.cardioTarget(plan, next.kind) })));
    nextBox.appendChild(meta);

    // Aquecimento adaptativo: sono ruim ou cansaço pedem a variante leve (d);
    // nos outros dias cada sessão base concluída gira A→B→C, para o mesmo
    // bloco não virar rotina fixa. O lead de esteira é sempre igual.
    var variant = api.warmupVariant(plan, currentPlanPre());
    var warm = el('div', 'plan-warmup');
    warm.dataset.variant = variant;
    warm.appendChild(el('span', 'plan-label', t('plan.warmup.title')));
    warm.appendChild(el('p', 'plan-warmup-easy', t('plan.warmup.easy')));
    if (variant === 'd') {
      // O motivo nomeia o gatilho real: sono ruim, cansaço ou os dois.
      var whyKey = 'plan.warmup.whyLight.both';
      if (planPre.sleep !== 'poor') whyKey = 'plan.warmup.whyLight.energy';
      else if (planPre.energy !== 'tired') whyKey = 'plan.warmup.whyLight.sleep';
      warm.appendChild(el('p', 'plan-warmup-why', t(whyKey)));
    }
    var warmList = el('ul', 'plan-warmup-list');
    warmList.appendChild(el('li', null, t('plan.warmup.' + variant + '1')));
    warmList.appendChild(el('li', null, t('plan.warmup.' + variant + '2')));
    warmList.appendChild(el('li', null, t('plan.warmup.' + variant + '3')));
    warm.appendChild(warmList);
    warm.appendChild(el('p', 'plan-hint', t('plan.warmup.note')));
    nextBox.appendChild(warm);

    var preBox = el('div', 'plan-pre');
    preBox.appendChild(el('span', 'plan-label', t('plan.preTitle')));
    var preFields = el('div', 'plan-pre-fields');
    preFields.appendChild(planPreSelect('plan-pre-sleep', t('plan.sleep'), [
      { value: 'good', label: t('plan.sleep.good') },
      { value: 'poor', label: t('plan.sleep.poor') }
    ], planPre.sleep));
    preFields.appendChild(planPreSelect('plan-pre-energy', t('plan.energy'), [
      { value: 'good', label: t('plan.energy.good') },
      { value: 'okay', label: t('plan.energy.okay') },
      { value: 'tired', label: t('plan.energy.tired') }
    ], planPre.energy));
    preBox.appendChild(preFields);
    preBox.appendChild(el('p', 'plan-hint', t('plan.preNote')));
    nextBox.appendChild(preBox);

    var guide = el('div', 'plan-guide');
    guide.appendChild(el('span', 'plan-label', t('plan.guide.title')));
    var guideList = el('ul', 'plan-meta');
    guideList.appendChild(el('li', null, t('plan.guide.meal')));
    guideList.appendChild(el('li', null, t('plan.guide.snack')));
    guideList.appendChild(el('li', null, t('plan.guide.water')));
    guideList.appendChild(el('li', null, t('plan.guide.sleep')));
    guide.appendChild(guideList);
    guide.appendChild(el('p', 'plan-hint', t('plan.guide.note')));
    nextBox.appendChild(guide);

    var nextKind = next.kind;
    var start = el('button', 'btn btn-primary btn-block', t('plan.start'));
    start.type = 'button';
    start.id = 'plan-start';
    start.addEventListener('click', function () { planStart(nextKind); });
    nextBox.appendChild(start);
    body.appendChild(nextBox);

    var agenda = el('div', 'plan-agenda-wrap');
    agenda.setAttribute('role', 'group');
    agenda.setAttribute('aria-label', t('plan.agenda'));
    agenda.appendChild(el('span', 'plan-label', t('plan.agenda')));
    var agendaList = el('ul', 'plan-agenda');
    var scheduled = api.upcoming(plan, today, 4).filter(function (item) {
      return !(item.kind === 'optional' && plan.config.optionalRoutineId == null);
    });
    for (var dayOffset = 0; dayOffset < 7; dayOffset++) {
      var agendaDate = api.addDays(today, dayOffset);
      var dayItems = scheduled.filter(function (item) { return item.date === agendaDate; });
      var dayRow = el('li', 'plan-agenda-day');
      dayRow.setAttribute('data-date', agendaDate);
      var dateNode = el('time', 'plan-agenda-date', planDateLabel(agendaDate));
      dateNode.setAttribute('datetime', agendaDate);
      dayRow.appendChild(dateNode);
      var dayBody = el('div', 'plan-agenda-items');
      if (!dayItems.length) {
        dayBody.appendChild(el('span', 'plan-agenda-recovery', t('plan.agenda.recovery')));
      } else {
        dayItems.forEach(function (item) {
          var line = el('div', 'plan-agenda-item');
          line.appendChild(el('span', 'plan-kind plan-kind-' + item.kind, t('plan.kind.' + item.kind)));
          var routine = routineById(item.routineId);
          if (routine && routine.name) line.appendChild(el('span', 'plan-agenda-routine', routine.name));
          line.appendChild(el('span', 'plan-agenda-time', t('plan.agenda.time', { time: item.startTime })));
          dayBody.appendChild(line);
        });
      }
      dayRow.appendChild(dayBody);
      agendaList.appendChild(dayRow);
    }
    agenda.appendChild(agendaList);
    body.appendChild(agenda);

    var upcoming = api.upcoming(plan, today, 4).filter(function (item) {
      if (item.kind === 'optional' && plan.config.optionalRoutineId == null) return false;
      if (item.kind === nextKind && item.date === next.date) return false;
      var diff = api.diffDays(item.date, today);
      return diff >= 0 && diff <= 28;
    });
    if (upcoming.length) {
      var wrap = el('div', 'plan-upcoming-wrap');
      wrap.appendChild(el('span', 'plan-label', t('plan.upcoming')));
      var list = el('ul', 'plan-upcoming');
      upcoming.forEach(function (item) {
        var row = el('li');
        row.appendChild(el('span', 'plan-upcoming-date', planDateLabel(item.date)));
        row.appendChild(el('span', 'plan-kind plan-kind-' + item.kind, t('plan.kind.' + item.kind)));
        var routine = routineById(item.routineId);
        if (routine && routine.name) row.appendChild(el('span', 'plan-upcoming-name', routine.name));
        list.appendChild(row);
      });
      wrap.appendChild(list);
      body.appendChild(wrap);
    }

    if (hasPlanCheckins(plan)) {
      var clear = el('button', 'btn btn-ghost btn-sm', t('plan.clearCheckins'));
      clear.type = 'button';
      clear.addEventListener('click', clearPlanCheckins);
      body.appendChild(clear);
    }
  }

  function weekdayLabel(index) {
    var probe = new Date(2024, 0, 7); // 2024-01-07 é domingo
    probe.setDate(probe.getDate() + index);
    try {
      return new Intl.DateTimeFormat(uiLocale(), { weekday: 'long' }).format(probe);
    } catch (e) {
      return String(index);
    }
  }

  function fillWeekdayOptions(select, current) {
    if (!select) return;
    select.innerHTML = '';
    for (var i = 0; i < 7; i++) {
      var option = el('option', null, weekdayLabel(i));
      option.value = String(i);
      select.appendChild(option);
    }
    var value = current == null ? 0 : Number(current);
    select.value = String(Number.isFinite(value) ? value : 0);
  }

  function routineOptions() {
    var pool = (routinesCache.length ? routinesCache : loadRoutineCatalog()).slice();
    pool.sort(function (a, b) {
      return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
    });
    return pool;
  }

  // O catálogo pode ter ids numéricos; o <select> sempre devolve texto.
  function routineIdFromValue(value) {
    if (value == null || value === '') return null;
    var pool = routineOptions();
    for (var i = 0; i < pool.length; i++) {
      if (String(pool[i].id) === String(value)) return pool[i].id;
    }
    return value;
  }

  function fillRoutineOptions() {
    var baseSel = $('#plan-base-routine');
    var optSel = $('#plan-optional-routine');
    if (!baseSel || !optSel) return;
    var prevBase = baseSel.value;
    var prevOpt = optSel.value;
    var plan = ensurePlan();
    var config = plan ? plan.config : {};

    baseSel.innerHTML = '';
    optSel.innerHTML = '';
    var none = el('option', null, t('plan.optionalNone'));
    none.value = '';
    optSel.appendChild(none);

    var pool = routineOptions();
    if (!pool.length) {
      var empty = el('option', null, t('plan.noRoutines'));
      empty.value = '';
      baseSel.appendChild(empty);
      baseSel.value = '';
      optSel.value = '';
      return;
    }

    var placeholder = el('option', null, '—');
    placeholder.value = '';
    baseSel.appendChild(placeholder);

    pool.forEach(function (routine) {
      var label = routine.name || t('routines.fallback');
      var baseOption = el('option', null, label);
      baseOption.value = String(routine.id);
      baseSel.appendChild(baseOption);
      var optOption = el('option', null, label);
      optOption.value = String(routine.id);
      optSel.appendChild(optOption);
    });

    var baseValue = prevBase || (config.baseRoutineId != null ? String(config.baseRoutineId) : '');
    var optValue = prevOpt || (config.optionalRoutineId != null ? String(config.optionalRoutineId) : '');
    baseSel.value = baseValue;
    optSel.value = optValue;
    // Ids que saíram do catálogo não voltam como valor fantasma.
    if (baseSel.value !== baseValue) baseSel.value = '';
    if (optSel.value !== optValue) optSel.value = '';
  }

  function openPlanConfig() {
    var plan = ensurePlan();
    if (!plan) return;
    var error = $('#plan-config-error');
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
    fillRoutineOptions();
    var config = plan.config || {};
    var baseSel = $('#plan-base-routine');
    var optSel = $('#plan-optional-routine');
    if (baseSel) baseSel.value = config.baseRoutineId != null ? String(config.baseRoutineId) : '';
    if (optSel) optSel.value = config.optionalRoutineId != null ? String(config.optionalRoutineId) : '';
    fillWeekdayOptions($('#plan-base-weekday'), config.baseWeekday);
    fillWeekdayOptions($('#plan-optional-weekday'), config.optionalWeekday);
    var startInput = $('#plan-start-time');
    if (startInput) startInput.value = config.startTime || '20:15';
    var endInput = $('#plan-end-time');
    if (endInput) endInput.value = config.endTime || '21:45';
    var sheet = $('#plan-config-sheet');
    if (sheet) sheet.hidden = false;
    planSheetDismissed = false;
    if (baseSel) baseSel.focus();
  }

  function closePlanConfig(dismissed) {
    var sheet = $('#plan-config-sheet');
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    if (dismissed) planSheetDismissed = true;
  }

  function maybeOpenPlanConfig() {
    if (!auth || !planApi()) return;
    if (!planReady() || !planState || planState.configured) return;
    if (planSheetDismissed || planSheetAutoOpened) return;
    if (document.body.dataset.screen !== 'screen-routines') return;
    // Sem catálogo não há o que escolher: esperar loadRoutines chamar
    // syncPlanDefaults de novo. E se a inferência ainda acha uma base, o
    // plano se resolve sozinho — não vale interromper o usuário.
    var pool = routinePool();
    if (!pool.length) return;
    if (typeof planApi().inferConfig === 'function' && planApi().inferConfig(pool)) return;
    var sheet = $('#plan-config-sheet');
    if (!sheet || !sheet.hidden) return;
    planSheetAutoOpened = true;
    openPlanConfig();
  }

  function planConfigError(message) {
    var error = $('#plan-config-error');
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
    var baseSel = $('#plan-base-routine');
    if (baseSel) baseSel.focus();
  }

  async function savePlanConfig(ev) {
    if (ev) ev.preventDefault();
    var plan = ensurePlan();
    if (!plan) return;

    var baseSel = $('#plan-base-routine');
    var optSel = $('#plan-optional-routine');
    var baseValue = baseSel ? baseSel.value : '';
    var optValue = optSel ? optSel.value : '';
    var startInput = $('#plan-start-time');
    var endInput = $('#plan-end-time');
    var startTime = startInput ? startInput.value : '';
    var endTime = endInput ? endInput.value : '';

    if (!routineOptions().length) return planConfigError(t('plan.noRoutines'));
    if (!baseValue) return planConfigError(t('plan.needBase'));
    if (optValue && String(optValue) === String(baseValue)) return planConfigError(t('plan.sameRoutine'));
    if (!startTime || !endTime || startTime >= endTime) return planConfigError(t('plan.badWindow'));

    var baseDay = $('#plan-base-weekday');
    var optDay = $('#plan-optional-weekday');
    plan.config.baseRoutineId = routineIdFromValue(baseValue);
    plan.config.optionalRoutineId = optValue ? routineIdFromValue(optValue) : null;
    plan.config.baseWeekday = baseDay ? Number(baseDay.value) : 2;
    plan.config.optionalWeekday = optDay ? Number(optDay.value) : 6;
    if (!Number.isFinite(plan.config.baseWeekday)) plan.config.baseWeekday = 2;
    if (!Number.isFinite(plan.config.optionalWeekday)) plan.config.optionalWeekday = 6;
    plan.config.startTime = startTime;
    plan.config.endTime = endTime;
    plan.configured = true;
    planSheetAutoOpened = true;

    var error = $('#plan-config-error');
    if (error) error.hidden = true;

    try {
      await savePlan();
    } catch (err) {
      plan.configured = false;
      planConfigError(t('plan.saveError'));
      return;
    }
    closePlanConfig(false);
    renderPlanDashboard();
    toast(t('plan.configSaved'));
  }

  function planStart(kind) {
    var api = planApi();
    var plan = ensurePlan();
    if (!api || !plan) return;
    var item = api.occurrence(plan, kind, localDateISO());
    if (item.routineId == null) {
      toast(t('plan.missingRoutine'));
      return;
    }
    var routine = routineById(item.routineId);
    if (!routine) {
      toast(t('plan.missingRoutine'));
      return;
    }
    startWorkout(routine, { pre: currentPlanPre() }).catch(function (err) {
      if (err instanceof AuthError) handleError(err);
      else console.warn('Não foi possível iniciar a rotina do plano.', err);
    });
  }

  function renderSummaryPlan(id) {
    var box = $('#summary-plan');
    if (!box) return;
    var api = planApi();
    if (!id || !api || !planReady()) {
      box.hidden = true;
      if (!id || !api) {
        var adaptNode = $('#summary-adaptation');
        if (adaptNode) adaptNode.textContent = '';
        var effortNode = $('#summary-effort');
        if (effortNode) effortNode.value = '';
        var moodNode = $('#summary-mood');
        if (moodNode) moodNode.value = '';
        var clearNode = $('#summary-clear-checkins');
        if (clearNode) clearNode.hidden = true;
      }
      return;
    }
    var plan = planState;
    var item = null;
    for (var i = 0; i < plan.completions.length; i++) {
      if (plan.completions[i] && plan.completions[i].id === id) {
        item = plan.completions[i];
        break;
      }
    }
    if (!item) {
      box.hidden = true;
      return;
    }
    box.hidden = false;

    var adapt = api.adaptation(plan, id);
    var text;
    if (!adapt || !adapt.plannedDate) {
      text = t('summary.adapt.extra');
    } else {
      var nextDate = adapt.next || api.occurrence(plan, item.kind, localDateISO()).date;
      // Rótulos pt/es terminam em ponto de abreviação ("out."); sem remover,
      // a frase fecha com dois pontos.
      var noTailDot = function (label) { return String(label).replace(/\.$/, ''); };
      var vars = { planned: noTailDot(planDateLabel(adapt.plannedDate)), next: noTailDot(planDateLabel(nextDate)) };
      if (adapt.early) text = t('summary.adapt.early', vars);
      else if (adapt.late) text = t('summary.adapt.late', vars);
      else text = t('summary.adapt.onTime', vars);
    }
    var adaptation = $('#summary-adaptation');
    if (adaptation) adaptation.textContent = text;

    var effort = $('#summary-effort');
    if (effort) effort.value = item.effort || '';
    var mood = $('#summary-mood');
    if (mood) mood.value = item.mood || '';
    var clear = $('#summary-clear-checkins');
    if (clear) clear.hidden = !hasPlanCheckins(plan);
  }

  async function saveSummaryCheckin(field, value) {
    var api = planApi();
    if (!api || !lastPlanCompletionId || !planReady()) return;
    var values = {};
    values[field] = value || null;
    api.updateCheckin(planState, lastPlanCompletionId, values);
    try {
      await savePlan();
    } catch (err) {
      toast(t('plan.saveError'));
      return;
    }
    renderSummaryPlan(lastPlanCompletionId);
  }

  async function clearPlanCheckins() {
    var api = planApi();
    if (!api || !planReady()) return;
    if (!confirm(t('plan.clearCheckinsConfirm'))) return;
    api.clearCheckins(planState);
    planPre = { sleep: '', energy: '' };
    try {
      await savePlan();
    } catch (err) {
      toast(t('plan.saveError'));
      return;
    }
    renderPlanDashboard();
    renderSummaryPlan(lastPlanCompletionId);
    toast(t('plan.clearCheckinsDone'));
  }

  // Converte um rascunho legado (localStorage treino.workout.<routineId>) para
  // o esquema versionado, usando os dados do dia já interpretado. Só migra
  // quando a data e a iteração salvas batem com o dia selecionado; a cópia
  // legada só é apagada depois da gravação no IndexedDB.
  function buildMigratedDraft(routine, dayItem, parsed, saved) {
    var byEntry = {};
    parsed.blocks.forEach(function (block) {
      block.entries.forEach(function (entry) {
        byEntry[String(entry.id)] = { entry: entry, kind: block.kind };
      });
    });

    function meta(key) {
      var entryId = String(key).split(':')[0];
      var found = byEntry[entryId];
      if (!found) return null;
      var index = Number(String(key).split(':')[1]) || 0;
      return { entry: found.entry, kind: found.kind, prescription: entryPrescription(found.entry, index) };
    }

    function baseFields(key, m) {
      return {
        slotEntry: m.entry.id,
        exerciseId: m.entry.exerciseId,
        repUnit: m.entry.repUnit || 1,
        name: m.entry.name
      };
    }

    var sets = {};
    Object.keys(saved.sets || {}).forEach(function (key) {
      var item = saved.sets[key];
      if (!item) return;
      var m = meta(key);
      if (!m) return;
      if (item.minutes || item.distance) {
        var state = { minutes: null, distance: null };
        ['minutes', 'distance'].forEach(function (which) {
          var part = item[which];
          if (!part) return;
          var fields = baseFields(key, m);
          state[which] = {
            id: part.logId != null ? String(part.logId) : uuid(),
            slotEntry: fields.slotEntry,
            exerciseId: fields.exerciseId,
            unit: cardioUnit(which),
            name: fields.name,
            value: part.value != null ? Number(part.value) : null,
            target: which === 'minutes' ? (m.entry.targetReps != null ? m.entry.targetReps : 10) : null,
            revision: part.dirty ? 2 : 1,
            syncedRevision: 1,
            serverKnown: part.logId != null,
            deleted: false
          };
          if (part.logId == null) state[which].syncedRevision = 0;
        });
        if (state.minutes || state.distance) sets[key] = state;
        return;
      }
      if (item.logId == null && item.minutes == null && item.distance == null && item.reps == null) return;
      var fields2 = baseFields(key, m);
      sets[key] = {
        id: item.logId != null ? String(item.logId) : uuid(),
        slotEntry: fields2.slotEntry,
        exerciseId: fields2.exerciseId,
        repUnit: fields2.repUnit,
        name: fields2.name,
        kg: item.kg != null ? Number(item.kg) : null,
        reps: item.reps != null ? Number(item.reps) : null,
        rir: item.rir != null ? Number(item.rir) : null,
        target: {
          reps: m.prescription.reps,
          rir: m.prescription.rir != null ? m.prescription.rir : m.entry.targetRir,
          rest: m.prescription.rest || 0
        },
        revision: item.dirty ? 2 : 1,
        syncedRevision: item.logId != null ? 1 : 0,
        serverKnown: item.logId != null,
        deleted: false
      };
    });

    return {
      ownerKey: ownerKey(),
      routineId: routine.id,
      routineName: routine.name || '',
      dayId: dayItem.day.id,
      iteration: dayItem.iteration,
      date: dayItem.date,
      revision: 2,
      sessionId: saved.sessionId != null ? String(saved.sessionId) : uuid(),
      sessionKnown: saved.sessionId != null,
      closePending: false,
      startedAt: saved.startedAt || Date.now(),
      sets: sets,
      exTimes: saved.exTimes || {},
      blocks: parsed.blocks
    };
  }

  async function migrateLegacyDraft(routine, dayItem, parsed, key) {
    var saved = readJSON(LS_WORKOUT + routine.id);
    if (!saved || !saved.startedAt) return null;
    if (saved.date !== dayItem.date || saved.iteration !== dayItem.iteration) return null;
    var draft = buildMigratedDraft(routine, dayItem, parsed, saved);
    await TreinoDB.putDraft(key, draft);
    try { localStorage.removeItem(LS_WORKOUT + routine.id); } catch (e) { /* modo privado */ }
    notifyDraftChange(key, draft.ownerKey);
    return draft;
  }

  function gotoLogin(message) {
    saveAuth(null);
    view = null;
    renderOfflinePanel();
    stopRest();
    releaseWakeLock();
    show('screen-login');
    var box = $('#login-error');
    if (message) {
      box.textContent = message;
      box.hidden = false;
    } else {
      box.hidden = true;
    }
    var input = $('#login-user');
    if (input) setTimeout(function () { input.focus(); }, 60);
  }

  function handleError(err) {
    if (err instanceof AuthError) {
      gotoLogin(t('session.expired'));
      return;
    }
    console.error(err);
    var message = err && err.message ? err.message : t('error.connect');
    if (err instanceof TypeError) message = t('error.server');
    toast(message);
  }

  // ---------- login / logout ----------

  async function submitLogin(event) {
    event.preventDefault();
    var username = $('#login-user').value.trim();
    var password = $('#login-pass').value;
    var errorBox = $('#login-error');
    var button = $('#login-submit');

    if (!username || !password) {
      errorBox.textContent = t('login.missing');
      errorBox.hidden = false;
      return;
    }

    errorBox.hidden = true;
    button.disabled = true;
    button.textContent = t('login.submitting');

    try {
      var res = await fetch(API_BASE + '/allauth/app/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username, password: password })
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(loginMessage(body, res.status));
      var meta = body.meta || {};
      if (!meta.access_token) throw new Error(t('login.unexpected'));
      saveAuth({
        access: meta.access_token,
        refresh: meta.refresh_token || null,
        session: meta.session_token || null,
        user: (body.data && body.data.user) || { username: username }
      });
      $('#login-pass').value = '';
      enterApp();
    } catch (err) {
      var message = err instanceof TypeError ? t('error.server') : err.message;
      errorBox.textContent = message;
      errorBox.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = t('login.submit');
    }
  }

  function logout() {
    if (!confirm(t('logout.confirm'))) return;
    saveAuth(null);
    // Rascunhos no IndexedDB são do dono da conta e NÃO são apagados aqui:
    // pendências de sincronização sobrevivem ao logout e retomam no próximo
    // login do mesmo usuário neste aparelho.
    localStorage.removeItem(LS_REST);
    draftsCache = {};
    offlinePrep.records = {};
    offlinePrep.failures = [];
    renderOfflinePanel();
    view = null;
    stopRest();
    releaseWakeLock();

    // O plano pertence ao dono da conta: nada dele fica na tela nem em memória.
    planState = null;
    planOwner = null;
    planLoadedOwner = null;
    planLoading = null;
    planInference = null;
    planSheetDismissed = false;
    planSheetAutoOpened = false;
    planPre = { sleep: '', energy: '' };
    lastPlanCompletionId = null;
    closePlanConfig(false);
    renderPlanDashboard();
    renderSummaryPlan(null);

    show('screen-login');
    $('#login-error').hidden = true;

    // Não há revogação server-side para tokens do allauth headless: DELETE
    // /allauth/app/v1/auth/session só aceita sessão por cookie e responde 401
    // com Bearer e/ou X-Session-Token. O refresh token continua válido até
    // expirar (120 dias); apagar do aparelho é o que dá para fazer daqui.
  }

  // ---------- screens ----------

  function show(id) {
    closePopover();
    closePlanConfig(false);
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) {
      screens[i].hidden = screens[i].id !== id;
    }
    document.body.dataset.screen = id;
    window.scrollTo(0, 0);
  }

  function toast(message) {
    var node = $('#toast');
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.hidden = true; }, 3200);
  }

  function enterApp() {
    show('screen-routines');
    var user = auth && auth.user;
    var name = user && (user.username || user.email) ? (user.username || user.email) : '';
    $('#user-name').textContent = name;
    storageReady.then(loadDraftsCache).then(loadPreparedCache).then(function () {
      loadPlan();
      loadRoutines();
      resumePendingSyncs();
    });
  }

  function renderRoutines() {
    renderOfflinePanel();
    renderPlanDashboard();
    var list = $('#routines-list');
    list.innerHTML = '';

    if (!routinesCache.length) {
      list.appendChild(el('p', 'empty', t('routines.empty')));
      return;
    }

    routinesCache.slice().sort(function (a, b) { return a.id - b.id; }).forEach(function (routine) {
      var card = el('button', 'routine-card');
      card.type = 'button';

      var match = /Rotina\s+([A-Za-z0-9]+)/i.exec(routine.name || '');
      var letter = match ? match[1] : ((routine.name || '?').trim().charAt(0) || '?');
      card.appendChild(el('span', 'routine-badge', letter.toUpperCase()));

      var info = el('div', 'routine-info');
      info.appendChild(el('h2', null, routine.name || t('routines.fallback')));
      if (routine.description) info.appendChild(el('p', null, routine.description));

      if (draftsCache[routine.id]) {
        info.appendChild(el('span', 'routine-chip', t('routines.inProgress')));
      }
      card.appendChild(info);
      card.appendChild(el('span', 'routine-arrow', '›'));

      card.addEventListener('click', function () { startWorkout(routine); });
      list.appendChild(card);
    });
  }

  async function loadRoutines() {
    var list = $('#routines-list');
    list.innerHTML = '<div class="spinner"></div>';
    try {
      var data = await apiJSON('/api/v2/routine/?limit=100&is_template=false');
      routinesCache = data.results || [];
      saveRoutineCatalog(routinesCache);
      fillRoutineOptions();
      renderRoutines();
      syncPlanDefaults();
    } catch (err) {
      if (err instanceof AuthError) {
        handleError(err);
        return;
      }
      var cached = loadRoutineCatalog();
      if (cached.length) {
        routinesCache = cached;
        fillRoutineOptions();
        renderRoutines();
        syncPlanDefaults();
        return;
      }
      list.innerHTML = '';
      var box = el('div', 'empty');
      box.appendChild(el('p', null, t('routines.load')));
      var retry = el('button', 'btn btn-ghost btn-sm', t('routines.retry'));
      retry.type = 'button';
      retry.style.marginTop = '12px';
      retry.addEventListener('click', loadRoutines);
      box.appendChild(retry);
      list.appendChild(box);
      handleError(err);
    }
  }

  // ---------- dados auxiliares ----------

  function nameMapFor(languageId) {
    if (!nameMaps[languageId]) {
      nameMaps[languageId] = apiJSON('/api/v2/exercise-translation/?language=' + languageId + '&limit=1000')
        .then(function (data) {
          var map = new Map();
          (data.results || []).forEach(function (item) {
            if (item.name) map.set(item.exercise, item.name);
          });
          return map;
        })
        .catch(function (err) {
          delete nameMaps[languageId];
          throw err;
        });
    }
    return nameMaps[languageId];
  }

  async function preloadNames() {
    var langId = currentLang().api;
    if (langId === NAME_LANGUAGE_ID) return nameMapFor(NAME_LANGUAGE_ID);
    var base = await nameMapFor(NAME_LANGUAGE_ID).catch(function () { return new Map(); });
    var current = await nameMapFor(langId).catch(function () { return new Map(); });
    if (!current.size) return base;
    var merged = new Map(base);
    current.forEach(function (name, id) { merged.set(id, name); });
    return merged;
  }

  async function loadVideos() {
    var data = await apiJSON('/api/v2/video/?limit=500');
    var map = new Map();
    (data.results || []).forEach(function (item) {
      if (!item.video) return;
      var url;
      try {
        url = API_BASE + new URL(item.video, API_BASE).pathname;
      } catch (e) { return; }
      var current = map.get(item.exercise);
      if (!current || (item.is_main && !current.isMain)) {
        map.set(item.exercise, { url: url, isMain: !!item.is_main });
      }
    });
    var plain = new Map();
    map.forEach(function (value, key) { plain.set(key, value.url); });
    return plain;
  }

  async function loadPreviousWeights(exerciseIds) {
    if (!exerciseIds.length) return new Map();
    var data = await apiJSON('/api/v2/workoutlog/?exercise__in=' + exerciseIds.join(',') + '&ordering=-date&limit=100');
    var map = new Map();
    (data.results || []).forEach(function (log) {
      if (log.weight == null || map.has(log.exercise)) return;
      map.set(log.exercise, { date: log.date, weight: Number(log.weight) });
    });
    return map;
  }

  function splitComment(comment) {
    var text = String(comment || '').trim();
    var match = /^([^—–]+?)\s*[—–]\s*(.+)$/.exec(text);
    if (match) return { kicker: match[1].trim(), detail: match[2].trim() };
    return { kicker: '', detail: text };
  }

  // A sequência diária cobre o intervalo inteiro da rotina (70 itens hoje).
  // A tela usa só a entrada de hoje; fora do intervalo cai no dia anterior
  // mais próximo e, se não houver nenhum, no primeiro.
  function pickDay(sequence) {
    if (!Array.isArray(sequence) || !sequence.length) return null;
    var today = localDateISO();
    var past = null;
    for (var i = 0; i < sequence.length; i++) {
      var item = sequence[i];
      if (!item || !item.date) continue;
      if (item.date === today) return item;
      if (item.date < today && (!past || item.date > past.date)) past = item;
    }
    return past || sequence[0];
  }

  function prescriptionOf(set) {
    var reps = set.repetitions;
    return {
      weight: set.weight == null ? null : Number(set.weight),
      reps: reps == null || reps === '' ? null : Number(reps),
      rir: set.rir == null || set.rir === '' ? null : Number(set.rir),
      rest: Number(set.rest) || 0,
      type: set.type
    };
  }

  function entryPrescription(entry, index) {
    var list = entry.prescriptions || [];
    return list[index] || list[0] || { weight: null, reps: null, rir: null, rest: 0 };
  }

  // O modo gym devolve um item por série (superset intercalado A, B, A, B...),
  // já com peso, repetições, RIR e descanso calculados para a iteração do dia.
  function parseDay(dayItem, nameMap, videoMap, prevWeights) {
    var blocks = [];
    var ssCounter = 0;
    var day = dayItem.day || {};

    (dayItem.slots || []).forEach(function (slot, slotIndex) {
      var groups = new Map();
      var order = [];
      (slot.sets || []).forEach(function (set) {
        if (set.slot_entry_id == null) return;
        if (!groups.has(set.slot_entry_id)) {
          groups.set(set.slot_entry_id, []);
          order.push(set.slot_entry_id);
        }
        groups.get(set.slot_entry_id).push(set);
      });

      var entries = order.map(function (entryId) {
        var sets = groups.get(entryId);
        var first = sets[0];
        var prescriptions = sets.map(prescriptionOf);
        var targetReps = null;
        var targetRir = null;
        var rest = 0;
        prescriptions.forEach(function (prescription) {
          if (targetReps == null) targetReps = prescription.reps;
          if (targetRir == null) targetRir = prescription.rir;
          if (!rest) rest = prescription.rest;
        });
        var previous = prevWeights.get(first.exercise);
        return {
          id: first.slot_entry_id,
          exerciseId: first.exercise,
          name: nameMap.get(first.exercise) || t('exercise.fallback', { id: first.exercise }),
          video: videoMap.get(first.exercise) || null,
          comment: first.comment || '',
          type: first.type,
          repUnit: first.repetitions_unit || 1,
          weightUnit: first.weight_unit || 1,
          targetReps: targetReps,
          setCount: Math.max(1, prescriptions.length),
          targetRir: targetRir,
          rest: rest,
          previous: previous || null,
          prescriptions: prescriptions
        };
      });

      if (!entries.length) return;

      var isCardio = entries.every(function (entry) { return entry.repUnit === 4; });
      var parts = splitComment(slot.comment);
      var label = parts.kicker;
      var title = entries.map(function (entry) { return entry.name; }).join(' + ');
      var kind = 'single';

      if (isCardio) {
        kind = 'cardio';
        label = t('cardio');
        title = parts.detail || title;
        title = title.charAt(0).toUpperCase() + title.slice(1);
      } else if (entries.length >= 2) {
        kind = 'superset';
        var m = /^SS\s*(\d+)/i.exec(label);
        if (m) ssCounter = parseInt(m[1], 10);
        else ssCounter += 1;
        label = t('superset', { n: ssCounter });
      }

      blocks.push({
        key: 'slot-' + slotIndex,
        dayId: day.id,
        dayName: day.name || '',
        kind: kind,
        label: label,
        title: title,
        entries: entries
      });
    });

    return { blocks: blocks };
  }

  // ---------- treino ----------

  function renderRestDay(dayItem) {
    view = null;
    $('#workout-tools').hidden = true;
    stopWorkoutClock();
    stopRest();
    var list = $('#workout-list');
    list.innerHTML = '';
    var box = el('div', 'empty');
    box.appendChild(el('p', null, t('workout.restDay')));
    var day = dayItem.day || {};
    if (day.description) box.appendChild(el('p', null, day.description));
    var back = el('button', 'btn btn-ghost btn-sm', t('nav.back'));
    back.type = 'button';
    back.style.marginTop = '12px';
    back.addEventListener('click', leaveWorkout);
    box.appendChild(back);
    list.appendChild(box);
    $('#workout-progress').textContent = '';
    $('#btn-finish').disabled = true;
  }

  async function startWorkout(routine, opts) {
    opts = opts || {};
    show('screen-workout');
    $('#workout-tools').hidden = true;
    $('#workout-name').textContent = routine.name || t('workout.title');
    $('#workout-progress').textContent = '';
    $('#workout-list').innerHTML = '<div class="spinner"></div>';
    $('#btn-finish').disabled = true;
    closePopover();

    try {
      var results = await Promise.all([
        apiJSON('/api/v2/routine/' + routine.id + '/date-sequence-gym/'),
        preloadNames().catch(function () { return new Map(); }),
        loadVideos().catch(function () { return new Map(); })
      ]);

      var dayItem = pickDay(results[0]);
      if (!dayItem || !dayItem.day) {
        $('#workout-list').innerHTML = '';
        $('#workout-list').appendChild(el('p', 'empty', t('workout.noDay')));
        return;
      }

      if (dayItem.day.is_rest) {
        renderRestDay(dayItem);
        return;
      }

      var nameMap = results[1];
      var videoMap = results[2];

      var exerciseIds = [];
      (dayItem.slots || []).forEach(function (slot) {
        (slot.sets || []).forEach(function (set) {
          if (set.exercise != null && exerciseIds.indexOf(set.exercise) === -1) {
            exerciseIds.push(set.exercise);
          }
        });
      });

      var prevWeights = await loadPreviousWeights(exerciseIds).catch(function () { return new Map(); });
      var parsed = parseDay(dayItem, nameMap, videoMap, prevWeights);

      if (!parsed.blocks.length) {
        $('#workout-list').innerHTML = '';
        $('#workout-list').appendChild(el('p', 'empty', t('workout.noExercises')));
        return;
      }

      await openWorkoutFromParsed(routine, dayItem, parsed, opts);
    } catch (err) {
      if (err instanceof AuthError) {
        handleError(err);
        return;
      }
      // Sem a API: 1) rascunho salvo desta rotina (blocos guardados nele);
      // 2) cópia preparada pelo modo offline; 3) o erro de sempre.
      var recovered = null;
      try {
        recovered = await recoverOfflineWorkout(routine);
      } catch (err2) {
        console.warn('Recuperação offline falhou.', err2);
      }
      if (recovered) {
        try {
          await openWorkoutFromParsed(routine, {
            day: { id: recovered.dayId, name: '' },
            iteration: recovered.iteration,
            date: recovered.date
          }, { blocks: recovered.blocks }, Object.assign({ draft: recovered, recovered: true }, opts));
          return;
        } catch (err3) {
          console.warn('Não foi possível reabrir o rascunho offline.', err3);
        }
      }
      var prepared = null;
      try {
        prepared = await recoverPreparedWorkout(routine);
      } catch (err4) {
        console.warn('Recuperação da cópia offline falhou.', err4);
      }
      if (prepared) {
        try {
          if (prepared.rest) {
            renderRestDay({
              day: {
                id: prepared.dayId,
                name: prepared.dayName || '',
                description: prepared.dayDescription || ''
              }
            });
            toast(t('workout.offlineDay', { date: prepared.date }));
            return;
          }
          await openWorkoutFromParsed(routine, {
            day: { id: prepared.dayId, name: prepared.dayName || '' },
            iteration: prepared.iteration,
            date: prepared.date
          }, { blocks: prepared.blocks }, Object.assign({ prepared: true }, opts));
          return;
        } catch (err5) {
          console.warn('Não foi possível abrir a cópia offline.', err5);
        }
      }
      $('#workout-list').innerHTML = '';
      $('#workout-tools').hidden = true;
      var box = el('div', 'empty');
      box.appendChild(el('p', null, t('workout.open')));
      var back = el('button', 'btn btn-ghost btn-sm', t('nav.back'));
      back.type = 'button';
      back.style.marginTop = '12px';
      back.addEventListener('click', leaveWorkout);
      box.appendChild(back);
      $('#workout-list').appendChild(box);
      handleError(err);
    }
  }

  // Sem rede: reabre o rascunho do dia atual (preferência) ou o mais recente
  // desta rotina, com os blocos guardados no próprio rascunho. Nunca inventa
  // dia/iteração nova nem anexa o rascunho a um dia diferente do salvo.
  async function recoverOfflineWorkout(routine) {
    if (!storageOk || !auth) return null;
    var drafts = await TreinoDB.listDrafts(ownerKey());
    var today = localDateISO();
    var candidates = drafts.filter(function (draft) {
      return draft && draft.routineId === routine.id &&
        Array.isArray(draft.blocks) && draft.blocks.length;
    });
    if (!candidates.length) return null;
    candidates.sort(function (a, b) {
      var at = a.date === today ? 0 : 1;
      var bt = b.date === today ? 0 : 1;
      if (at !== bt) return at - bt;
      if (a.date !== b.date) return String(b.date).localeCompare(String(a.date));
      return (b.storedAt || 0) - (a.storedAt || 0);
    });
    return candidates[0];
  }

  // ---------- modo offline (cópias preparadas das rotinas) ----------

  function offlineKeyFor(routineId) {
    return ownerKey() + '|' + routineId;
  }

  // Leitura do catálogo preparado, sempre do dono atual (API base + usuário).
  function loadPreparedCache() {
    offlinePrep.records = {};
    offlinePrep.failures = [];
    if (!storageOk || !auth) return Promise.resolve();
    var owner = ownerKey();
    return TreinoDB.listWorkouts(owner).then(function (rows) {
      if (ownerKey() !== owner) return;
      rows.forEach(function (row) {
        if (row && row.routineId != null) offlinePrep.records[row.routineId] = row;
      });
    }).catch(function (err) {
      console.warn('Não foi possível listar as cópias offline.', err);
    });
  }

  function renderOfflinePanel() {
    var panel = $('#offline-panel');
    if (!panel) return;
    panel.hidden = !auth;
    if (!auth) return;

    var total = routinesCache.length;
    var ready = 0;
    routinesCache.forEach(function (routine) {
      // Rotina que falhou na última preparação não conta como pronta, mesmo
      // que uma cópia antiga continue guardada para uso offline.
      if (offlinePrep.records[routine.id] && offlinePrep.failures.indexOf(routine.id) === -1) ready += 1;
    });

    var button = $('#offline-prepare');
    var status = $('#offline-status');
    var state;
    var text;
    if (offlinePrep.running) {
      state = 'preparing';
      text = t('offlineMode.preparing', offlinePrep.progress);
      button.disabled = true;
      button.textContent = t('offlineMode.preparing', offlinePrep.progress);
    } else if (!navigator.onLine) {
      state = 'offline';
      text = t('offlineMode.unavailable') +
        (ready ? ' · ' + t('offlineMode.ready', { ready: ready, total: total }) : '');
      button.disabled = true;
      button.textContent = ready ? t('offlineMode.refresh') : t('offlineMode.prepare');
    } else if (total > 0 && ready >= total) {
      state = 'ready';
      text = t('offlineMode.ready', { ready: ready, total: total });
      button.disabled = false;
      button.textContent = t('offlineMode.refresh');
    } else if (ready > 0) {
      state = 'partial';
      text = offlinePrep.failures.length
        ? t('offlineMode.partial', { ready: ready, total: total, failed: offlinePrep.failures.length })
        : t('offlineMode.ready', { ready: ready, total: total });
      button.disabled = false;
      button.textContent = t('offlineMode.refresh');
    } else {
      state = 'none';
      text = t('offlineMode.none');
      button.disabled = false;
      button.textContent = t('offlineMode.prepare');
    }
    panel.dataset.state = state;
    status.textContent = text;
  }

  // Baixa uma cópia autocontida de cada rotina (dia atual, já com nomes,
  // vídeos e pesos anteriores interpretados) para abrir o treino sem rede.
  // Falha de uma rotina não apaga nem impede as demais; só um registro
  // completo substitui o cache anterior da mesma rotina.
  async function prepareOffline() {
    if (offlinePrep.running || !auth || !storageOk || !navigator.onLine) return;
    var routines = routinesCache.slice().sort(function (a, b) { return a.id - b.id; });
    if (!routines.length) return;
    var preparationOwner = ownerKey();

    offlinePrep.running = true;
    offlinePrep.failures = [];
    offlinePrep.progress = { done: 0, total: routines.length };
    renderOfflinePanel();

    try {
      var nameMap = await preloadNames().catch(function () { return new Map(); });
      var videoMap = await loadVideos().catch(function () { return new Map(); });
      if (ownerKey() !== preparationOwner) return;

      for (var i = 0; i < routines.length; i++) {
        if (ownerKey() !== preparationOwner) return;
        var routine = routines[i];
        try {
          var sequence = await apiJSON('/api/v2/routine/' + routine.id + '/date-sequence-gym/');
          var dayItem = pickDay(sequence);
          if (!dayItem || !dayItem.day) throw new Error(t('workout.noDay'));
          if (ownerKey() !== preparationOwner) return;

          var record = {
            ownerKey: preparationOwner,
            routineId: routine.id,
            routineName: routine.name || '',
            dayId: dayItem.day.id,
            dayName: dayItem.day.name || '',
            dayDescription: dayItem.day.description || '',
            iteration: dayItem.iteration,
            date: dayItem.date,
            rest: !!dayItem.day.is_rest,
            blocks: []
          };

          if (!record.rest) {
            var exerciseIds = [];
            (dayItem.slots || []).forEach(function (slot) {
              (slot.sets || []).forEach(function (set) {
                if (set.exercise != null && exerciseIds.indexOf(set.exercise) === -1) {
                  exerciseIds.push(set.exercise);
                }
              });
            });
            var prevWeights = await loadPreviousWeights(exerciseIds).catch(function () { return new Map(); });
            var parsed = parseDay(dayItem, nameMap, videoMap, prevWeights);
            if (!parsed.blocks.length) throw new Error(t('workout.noExercises'));
            record.blocks = parsed.blocks;
          }

          if (ownerKey() !== preparationOwner) return;
          await TreinoDB.putWorkout(preparationOwner + '|' + routine.id, record);
          if (ownerKey() === preparationOwner) offlinePrep.records[routine.id] = record;
        } catch (err) {
          if (err instanceof AuthError) throw err;
          if (ownerKey() !== preparationOwner) return;
          console.warn('Falha ao preparar a rotina ' + routine.id + '.', err);
          offlinePrep.failures.push(routine.id);
        }
        offlinePrep.progress.done += 1;
        renderOfflinePanel();
      }
    } finally {
      offlinePrep.running = false;
      renderOfflinePanel();
    }
    if (ownerKey() === preparationOwner) {
      toast(t(offlinePrep.failures.length ? 'offlineMode.donePartial' : 'offlineMode.done'));
    }
  }

  // Cópia preparada pelo modo offline: mesma rotina e mesmo dono; prefere a
  // data de hoje e, fora isso, a preparada mais recentemente. Nunca inventa
  // dia nem iteração — o registro guarda o que foi selecionado na preparação.
  async function recoverPreparedWorkout(routine) {
    if (!storageOk || !auth) return null;
    var rows = await TreinoDB.listWorkouts(ownerKey());
    var today = localDateISO();
    var candidates = rows.filter(function (row) {
      return row && row.routineId === routine.id &&
        (row.rest || (Array.isArray(row.blocks) && row.blocks.length));
    });
    if (!candidates.length) return null;
    candidates.sort(function (a, b) {
      var at = a.date === today ? 0 : 1;
      var bt = b.date === today ? 0 : 1;
      if (at !== bt) return at - bt;
      return (b.preparedAt || 0) - (a.preparedAt || 0);
    });
    return candidates[0];
  }

  async function openWorkoutFromParsed(routine, dayItem, parsed, opts) {
    opts = opts || {};
    var draftKey = draftKeyFor(routine.id, dayItem.day.id, dayItem.iteration);
    var draft = opts.draft || null;
    await storageReady;
    if (storageOk && !draft) {
      try {
        draft = await TreinoDB.getDraft(draftKey);
        if (!draft && !opts.recovered && !opts.prepared) {
          draft = await migrateLegacyDraft(routine, dayItem, parsed, draftKey);
        }
      } catch (err) {
        showStorageError(err);
        draft = null;
      }
    }
    // Recuperação offline nunca sobrescreve o rascunho com dados vazios.
    if (opts.recovered && !draft) throw new Error(t('workout.open'));

    var sets = draft && draft.sets ? draft.sets : {};
    var exTimes = draft && draft.exTimes ? draft.exTimes : {};

    var validKeys = new Set();
    var validEntryIds = new Set();
    parsed.blocks.forEach(function (block) {
      block.entries.forEach(function (entry) {
        if (block.kind !== 'cardio') validEntryIds.add(String(entry.id));
        var count = block.kind === 'cardio' ? 1 : entry.setCount;
        for (var i = 0; i < count; i++) validKeys.add(entry.id + ':' + i);
      });
    });
    Object.keys(sets).forEach(function (key) {
      if (validKeys.has(key)) return;
      // Chaves que sumiram da rotina só ficam se ainda há algo a sincronizar.
      var item = sets[key];
      var keep = false;
      if (item) {
        if (item.minutes || item.distance) {
          keep = !!(item.minutes && entryIsPending(item.minutes)) ||
            !!(item.distance && entryIsPending(item.distance));
        } else {
          keep = entryIsPending(item);
        }
      }
      if (!keep) delete sets[key];
    });
    Object.keys(exTimes).forEach(function (id) {
      if (!validEntryIds.has(String(id))) delete exTimes[id];
    });

    // Um rascunho com closePending reaberto volta a ser rascunho comum: o
    // encerramento da sessão exige um novo "Concluir" explícito, para que
    // edições feitas após reabrir não sejam fechadas/apagadas por baixo.
    var reopeningFinished = !!(draft && draft.closePending);
    var needsEnrich = !!(draft && (!draft.routineName ||
      !Array.isArray(draft.blocks) || !draft.blocks.length));
    // Check-in pré-treino: o do plano tem prioridade, depois o do rascunho.
    var draftPre = opts.pre || (draft && draft.pre) || null;

    view = {
      routine: routine,
      blocks: parsed.blocks,
      dayCount: 1,
      dayId: dayItem.day.id,
      iteration: dayItem.iteration,
      date: dayItem.date,
      draftKey: draftKey,
      ownerKey: ownerKey(),
      open: new Set(),
      sets: sets,
      exTimes: exTimes,
      sessionId: draft && draft.sessionId ? draft.sessionId : uuid(),
      sessionKnown: draft ? !!draft.sessionKnown : false,
      closePending: false,
      revision: draft && draft.revision ? draft.revision : 0,
      startedAt: draft && draft.startedAt ? draft.startedAt : Date.now(),
      pre: draftPre,
      busy: false
    };

    var firstOpen = firstIncompleteBlock();
    if (firstOpen) view.open.add(firstOpen);

    renderWorkout();
    $('#workout-tools').hidden = false;
    updateProgress();
    updateSyncStatus();
    startWorkoutClock();
    maybeResumeRest();
    requestWakeLock();
    $('#btn-finish').disabled = false;
    if (draft) queueSync(draftKey);
    if (draft && (reopeningFinished || needsEnrich)) persistWorkout();
    // O check-in vem do plano e precisa sobreviver a um reload no meio da sessão.
    if (view.pre && !(draft && draft.pre)) persistWorkout();

    if (opts.recovered || opts.prepared) toast(t('workout.offlineDay', { date: dayItem.date }));
    else if (draft && draftHasVisibleEntries(view)) toast(t('workout.resumed'));
  }

  function slotDone(block, entry, index) {
    var item = view.sets[entry.id + ':' + index];
    if (block.kind === 'cardio') return !!cardioState(item);
    return !!(item && !item.deleted);
  }

  function firstIncompleteBlock() {
    if (!view) return null;
    for (var b = 0; b < view.blocks.length; b++) {
      var block = view.blocks[b];
      for (var e = 0; e < block.entries.length; e++) {
        var count = block.kind === 'cardio' ? 1 : block.entries[e].setCount;
        for (var i = 0; i < count; i++) {
          if (!slotDone(block, block.entries[e], i)) return block.key;
        }
      }
    }
    return view.blocks.length ? view.blocks[view.blocks.length - 1].key : null;
  }

  function progress() {
    var total = 0;
    var done = 0;
    if (!view) return { total: total, done: done };
    view.blocks.forEach(function (block) {
      block.entries.forEach(function (entry) {
        var count = block.kind === 'cardio' ? 1 : entry.setCount;
        total += count;
        for (var i = 0; i < count; i++) {
          if (slotDone(block, entry, i)) done += 1;
        }
      });
    });
    return { total: total, done: done };
  }

  function updateProgress() {
    var stats = progress();
    $('#workout-progress').textContent = stats.total
      ? t('workout.progress', { done: stats.done, total: stats.total })
      : '';
  }

  // ---------- cronômetros ----------

  function renderWorkoutClock() {
    var node = $('#workout-timer');
    var asideClock = $('#aside-clock');
    if (!view) {
      if (node) node.hidden = true;
      if (asideClock) asideClock.textContent = '00:00';
      return;
    }
    var text = fmtElapsed(Date.now() - view.startedAt);
    if (node) {
      node.hidden = false;
      node.textContent = text;
    }
    if (asideClock) asideClock.textContent = text;
  }

  function renderExerciseTimers() {
    if (!view) return;
    var nodes = document.querySelectorAll('.ex-timer');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var timer = view.exTimes ? view.exTimes[node.getAttribute('data-entry-id')] : null;
      if (!timer) {
        node.hidden = true;
        continue;
      }
      node.hidden = false;
      node.classList.toggle('is-running', !timer.end);
      node.textContent = fmtElapsed((timer.end || Date.now()) - timer.start);
    }
  }

  function tickWorkoutClock() {
    renderWorkoutClock();
    renderExerciseTimers();
  }

  function startWorkoutClock() {
    stopWorkoutClock();
    tickWorkoutClock();
    workoutClock.timer = setInterval(tickWorkoutClock, 1000);
  }

  function stopWorkoutClock() {
    clearInterval(workoutClock.timer);
    workoutClock.timer = null;
    var node = $('#workout-timer');
    if (node) node.hidden = true;
  }

  function entryHasSets(entry) {
    for (var i = 0; i < entry.setCount; i++) {
      if (liveSetValue(entry.id + ':' + i)) return true;
    }
    return false;
  }

  function entryAllSetsDone(entry) {
    for (var i = 0; i < entry.setCount; i++) {
      if (!liveSetValue(entry.id + ':' + i)) return false;
    }
    return true;
  }

  function trackEntryTimer(entry) {
    if (!view.exTimes) view.exTimes = {};
    var timer = view.exTimes[entry.id];
    if (!timer) timer = view.exTimes[entry.id] = { start: Date.now(), end: null };
    timer.end = entryAllSetsDone(entry) ? Date.now() : null;
    renderExerciseTimers();
  }

  function untrackEntryTimer(entry) {
    if (!view.exTimes || !view.exTimes[entry.id]) return;
    if (!entryHasSets(entry)) {
      delete view.exTimes[entry.id];
    } else {
      view.exTimes[entry.id].end = entryAllSetsDone(entry) ? Date.now() : null;
    }
    renderExerciseTimers();
  }

  // ---------- coluna lateral do treino (modo estendido) ----------

  var asideMoves = [];
  var asideTimers = [];

  function restoreAsideNodes() {
    asideMoves.forEach(function (move) { move.parent.appendChild(move.sets); });
    asideMoves = [];
    asideTimers.forEach(function (node) { if (node.parentNode) node.parentNode.removeChild(node); });
    asideTimers = [];
  }

  function resetWorkoutAside() {
    asideMoves = [];
    asideTimers = [];
    var aside = $('#workout-aside');
    if (!aside) return;
    aside.innerHTML = '';
    aside.hidden = true;
  }

  function updateAsideRest() {
    var node = $('#aside-rest');
    if (!node) return;
    var running = restState.endAt > Date.now();
    node.hidden = !running;
    if (running) node.textContent = fmtClock(restState.endAt - Date.now());
  }

  function syncWorkoutAside() {
    var aside = $('#workout-aside');
    if (!aside) return;
    restoreAsideNodes();
    aside.innerHTML = '';
    aside.hidden = true;
    if (!view || !document.body.classList.contains('extended') || !wideViewport()) return;

    var card = el('div', 'aside-card');

    var clocks = el('div', 'aside-clocks');
    var clockRow = el('div', 'aside-clock-row');
    clockRow.appendChild(el('span', 'aside-clock-label', t('aside.elapsed')));
    var clock = el('strong', 'aside-clock', '00:00');
    clock.id = 'aside-clock';
    clockRow.appendChild(clock);
    clocks.appendChild(clockRow);

    var restRow = el('div', 'aside-clock-row');
    restRow.appendChild(el('span', 'aside-clock-label', t('rest.label')));
    var rest = el('strong', 'aside-rest');
    rest.id = 'aside-rest';
    rest.hidden = true;
    restRow.appendChild(rest);
    clocks.appendChild(restRow);
    card.appendChild(clocks);

    card.appendChild(el('p', 'section-label', t('aside.title')));

    var any = false;
    view.blocks.forEach(function (block) {
      if (!view.open.has(block.key)) return;
      any = true;
      if (block.kind === 'cardio') {
        var cardioBox = el('div', 'aside-exercise');
        cardioBox.appendChild(el('h3', 'aside-exercise-name', block.title));
        cardioBox.appendChild(el('span', 'chip', t('cardio')));
        card.appendChild(cardioBox);
        return;
      }
      block.entries.forEach(function (entry) {
        var exercise = document.querySelector('#workout-list .exercise[data-entry-id="' + entry.id + '"]');
        if (!exercise) return;
        var box = el('div', 'aside-exercise');
        var head = el('div', 'aside-exercise-head');
        head.appendChild(el('h3', 'aside-exercise-name', entry.name));
        var badges = el('div', 'badges');
        badges.appendChild(el('span', 'chip', schemeText(entry)));
        var timer = exercise.querySelector('.ex-timer');
        if (timer) {
          var clone = timer.cloneNode(true);
          asideTimers.push(clone);
          badges.appendChild(clone);
        }
        head.appendChild(badges);
        box.appendChild(head);
        var sets = exercise.querySelector('.sets');
        if (sets) {
          asideMoves.push({ sets: sets, parent: exercise });
          box.appendChild(sets);
        }
        card.appendChild(box);
      });
    });

    if (!any) card.appendChild(el('p', 'aside-hint', t('aside.empty')));

    aside.appendChild(card);
    aside.hidden = false;
    $('#aside-clock').textContent = fmtElapsed(Date.now() - view.startedAt);
    renderExerciseTimers();
    updateAsideRest();
  }

  function renderWorkout() {
    closePopover();
    var list = $('#workout-list');
    list.innerHTML = '';
    resetWorkoutAside();
    if (!view) return;

    var lastDayId = null;
    view.blocks.forEach(function (block) {
      if (view.dayCount > 1 && block.dayId !== lastDayId) {
        list.appendChild(el('p', 'section-label', block.dayName || t('workout.day')));
        lastDayId = block.dayId;
      }

      var isOpen = view.open.has(block.key);
      var card = el('section', 'block' + (isOpen ? ' open' : ''));

      var head = el('button', 'block-head');
      head.type = 'button';
      head.setAttribute('aria-expanded', String(isOpen));

      var text = el('div', 'block-head-text');
      if (block.label) text.appendChild(el('span', 'block-kicker', block.label));
      text.appendChild(el('span', 'block-title', block.title));
      head.appendChild(text);

      if (block.kind === 'cardio') {
        var target = block.entries[0] && block.entries[0].targetReps;
        if (target) head.appendChild(el('span', 'block-meta', fmtNum(target) + ' min'));
      } else if (block.kind === 'superset') {
        head.appendChild(el('span', 'block-meta', t('workout.exerciseCount', { n: block.entries.length })));
      }
      head.appendChild(el('span', 'chev', '›'));
      card.appendChild(head);

      var body = el('div', 'block-body');
      body.hidden = !isOpen;

      if (block.kind === 'cardio') {
        block.entries.forEach(function (entry) { body.appendChild(buildCardio(entry)); });
      } else {
        block.entries.forEach(function (entry, index) {
          body.appendChild(buildExercise(block, entry, index));
        });
      }

      head.addEventListener('click', function () {
        var opening = body.hidden;
        body.hidden = !opening;
        card.classList.toggle('open', opening);
        head.setAttribute('aria-expanded', String(opening));
        if (opening) view.open.add(block.key);
        else view.open.delete(block.key);
        syncWorkoutAside();
      });

      card.appendChild(body);
      list.appendChild(card);
    });
    syncWorkoutAside();
  }

  function schemeText(entry) {
    var reps = entry.targetReps == null ? '—' : fmtNum(entry.targetReps);
    var suffix = entry.repUnit === 3 ? ' s' : '';
    return entry.setCount + ' × ' + reps + suffix;
  }

  function buildRirChip(text) {
    var chip = el('button', 'chip chip-rir', text);
    chip.type = 'button';
    chip.setAttribute('aria-haspopup', 'dialog');
    chip.title = t('rir.what');
    chip.addEventListener('click', function () { openHelp('help-rir'); });
    return chip;
  }

  function rirOptions() {
    return [0, 1, 2, 3].map(function (value) {
      return { value: value, label: t('rir.option' + value) };
    });
  }

  var popover = null;
  var popoverOwner = null;

  function closePopover() {
    if (!popover) return;
    var owner = popoverOwner;
    popover.remove();
    popover = null;
    popoverOwner = null;
    if (owner) owner.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onPopoverDocumentPointer, true);
    document.removeEventListener('keydown', onPopoverDocumentKey, true);
    window.removeEventListener('resize', closePopover);
    window.removeEventListener('scroll', closePopover, true);
  }

  function onPopoverDocumentPointer(ev) {
    if (!popover) return;
    if (popover.contains(ev.target)) return;
    if (popoverOwner && popoverOwner.contains(ev.target)) return;
    closePopover();
  }

  function onPopoverDocumentKey(ev) {
    if (!popover) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      var owner = popoverOwner;
      closePopover();
      if (owner) owner.focus({ preventScroll: true });
      return;
    }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    var options = Array.prototype.slice.call(popover.querySelectorAll('[data-popover-option]'));
    if (!options.length) return;
    ev.preventDefault();
    var index = options.indexOf(document.activeElement);
    index += ev.key === 'ArrowDown' ? 1 : -1;
    if (index < 0) index = options.length - 1;
    if (index >= options.length) index = 0;
    options[index].focus();
  }

  function positionPopover(panel, anchor, maxWidth) {
    var margin = 8;
    var rect = anchor.getBoundingClientRect();
    var width = Math.min(maxWidth || 240, window.innerWidth - margin * 2);
    panel.style.width = width + 'px';
    var height = panel.offsetHeight;
    var left = rect.right - width;
    if (left < margin) left = margin;
    if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
    var top = rect.bottom + 6;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, rect.top - height - 6);
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
  }

  function showPopover(panel, anchor, focusSelector, maxWidth) {
    document.body.appendChild(panel);
    popover = panel;
    popoverOwner = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    positionPopover(panel, anchor, maxWidth);

    document.addEventListener('pointerdown', onPopoverDocumentPointer, true);
    document.addEventListener('keydown', onPopoverDocumentKey, true);
    window.addEventListener('resize', closePopover);
    window.addEventListener('scroll', closePopover, true);

    var focused = (focusSelector && panel.querySelector(focusSelector)) ||
      panel.querySelector('.is-selected') ||
      panel.querySelector('[data-popover-option]');
    if (focused) focused.focus({ preventScroll: true });
  }

  function openRirPopover(anchor, input) {
    if (popover && popoverOwner === anchor) {
      closePopover();
      return;
    }
    closePopover();

    var current = parseNum(input.value);
    var panel = el('div', 'rir-popover');
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', t('rir.aria'));

    rirOptions().forEach(function (option) {
      var selected = current != null && current === option.value;
      var item = el('button', 'rir-option' + (selected ? ' is-selected' : ''), option.label);
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(selected));
      item.setAttribute('data-popover-option', '');
      item.addEventListener('click', function () {
        closePopover();
        input.value = String(option.value);
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.focus({ preventScroll: true });
      });
      panel.appendChild(item);
    });

    showPopover(panel, anchor, '.rir-option.is-selected', 240);
  }

  function openLangPopover(anchor) {
    if (popover && popoverOwner === anchor) {
      closePopover();
      return;
    }
    closePopover();

    var panel = el('div', 'rir-popover lang-popover');
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', t('nav.language'));

    LANGS.forEach(function (language) {
      var selected = language.code === currentLangCode;
      var item = el('button', 'rir-option lang-option' + (selected ? ' is-selected' : ''), language.label);
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(selected));
      item.setAttribute('data-popover-option', '');
      item.setAttribute('lang', language.code);
      item.setAttribute('data-lang-code', language.code);
      item.addEventListener('click', function () {
        closePopover();
        setLanguage(language.code);
        anchor.focus({ preventScroll: true });
      });
      panel.appendChild(item);
    });

    showPopover(panel, anchor, '.lang-option.is-selected', 200);
  }

  function openMenuPopover(anchor) {
    if (popover && popoverOwner === anchor) {
      closePopover();
      return;
    }
    closePopover();

    var enabled = document.body.classList.contains('extended');
    var panel = el('div', 'rir-popover menu-popover');
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', t('menu.title'));

    var toggle = el('button', 'rir-option menu-option');
    toggle.type = 'button';
    toggle.setAttribute('role', 'menuitemcheckbox');
    toggle.setAttribute('aria-checked', String(enabled));
    toggle.setAttribute('data-popover-option', '');
    toggle.setAttribute('data-menu-extended', '');
    var mark = el('span', 'menu-check', enabled ? '✓' : '');
    mark.setAttribute('aria-hidden', 'true');
    toggle.appendChild(mark);
    toggle.appendChild(el('span', 'menu-label', t('menu.extended')));
    toggle.addEventListener('click', function () {
      setExtendedMode(!document.body.classList.contains('extended'));
      closePopover();
      anchor.focus({ preventScroll: true });
    });
    panel.appendChild(toggle);

    var link = el('a', 'rir-option menu-option menu-link');
    link.href = '/';
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('role', 'menuitem');
    link.setAttribute('data-popover-option', '');
    var spacer = el('span', 'menu-check', '');
    spacer.setAttribute('aria-hidden', 'true');
    link.appendChild(spacer);
    link.appendChild(el('span', 'menu-label', t('menu.web')));
    link.addEventListener('click', function () { closePopover(); });
    panel.appendChild(link);

    showPopover(panel, anchor, '[data-menu-extended]', 240);
  }

  function buildExercise(block, entry, index) {
    var card = el('div', 'exercise');
    card.setAttribute('data-entry-id', String(entry.id));

    var head = el('div', 'exercise-head');
    head.appendChild(el('h3', 'exercise-name', entry.name));

    var badges = el('div', 'badges');
    if (block.kind === 'superset') {
      badges.appendChild(el('span', 'chip chip-accent', String.fromCharCode(65 + index)));
    }
    if (entry.type === 'warmup') badges.appendChild(el('span', 'chip chip-warn', t('warmup')));
    badges.appendChild(el('span', 'chip', schemeText(entry)));
    var rirValue = /\bRIR\s*(\d+(?:[.,]\d+)?)/i.exec(entry.comment || '');
    if (rirValue) badges.appendChild(buildRirChip('RIR ' + rirValue[1].replace(',', '.')));
    var timer = el('span', 'ex-timer');
    timer.hidden = true;
    timer.setAttribute('data-entry-id', String(entry.id));
    badges.appendChild(timer);
    head.appendChild(badges);

    if (entry.comment) head.appendChild(el('p', 'exercise-comment', entry.comment));
    card.appendChild(head);

    if (entry.video) {
      var wrap = el('div', 'video-wrap');
      var video = document.createElement('video');
      video.className = 'ex-video';
      video.src = entry.video;
      video.muted = true;
      video.loop = true;
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.setAttribute('playsinline', '');
      video.addEventListener('loadedmetadata', function () {
        if (!video.videoWidth || !video.videoHeight) return;
        wrap.style.aspectRatio = video.videoWidth + ' / ' + video.videoHeight;
      });
      wrap.appendChild(video);
      card.appendChild(wrap);
    }

    var sets = el('div', 'sets');
    var header = el('div', 'set-row set-head');
    header.appendChild(el('span', null, t('set.header')));
    header.appendChild(el('span', null, 'kg'));
    header.appendChild(el('span', null, entry.repUnit === 3 ? t('set.seconds') : t('set.reps')));
    header.appendChild(el('span', null, t('set.rir')));
    header.appendChild(el('span', null, ''));
    sets.appendChild(header);

    for (var i = 0; i < entry.setCount; i++) {
      (function (index2) {
        var key = entry.id + ':' + index2;
        var saved = liveSetValue(key);
        var prescription = entryPrescription(entry, index2);
        var defaultWeight = prescription.weight != null
          ? prescription.weight
          : (entry.previous && entry.previous.weight != null ? entry.previous.weight : '');
        var row = el('div', 'set-row' + (saved ? ' done' : ''));

        row.appendChild(el('span', 'set-num', String(index2 + 1)));

        var kg = numberInput(saved ? saved.kg : defaultWeight, '0.5');
        kg.placeholder = '—';
        var reps = numberInput(saved ? saved.reps : prescription.reps, '1');
        var rir = numberInput(saved ? saved.rir : prescription.rir, '1');
        rir.placeholder = '—';
        rir.setAttribute('aria-label', t('set.rirAria', { n: index2 + 1 }));
        rir.min = '0';
        rir.max = '4';

        var rirField = el('div', 'rir-field');
        rirField.appendChild(rir);
        var rirToggle = el('button', 'rir-toggle', '▾');
        rirToggle.type = 'button';
        rirToggle.title = t('set.rirChoose');
        rirToggle.setAttribute('aria-label', t('set.rirOptions'));
        rirToggle.setAttribute('aria-haspopup', 'listbox');
        rirToggle.setAttribute('aria-expanded', 'false');
        rirToggle.addEventListener('click', function () {
          openRirPopover(rirToggle, rir);
        });
        rirField.appendChild(rirToggle);

        row.appendChild(kg);
        row.appendChild(reps);
        row.appendChild(rirField);

        var check = el('button', 'set-check' + (saved ? ' is-done' : ''), '✓');
        check.type = 'button';
        check.title = saved ? t('set.unregister') : t('set.register');
        check.addEventListener('click', function () {
          toggleSet(entry, key, row, { kg: kg, reps: reps, rir: rir }, check);
        });

        kg.addEventListener('change', function () {
          updateSetLog(entry, key, { kg: kg, reps: reps, rir: rir });
        });
        reps.addEventListener('change', function () {
          updateSetLog(entry, key, { kg: kg, reps: reps, rir: rir });
        });
        rir.addEventListener('change', function () {
          updateSetLog(entry, key, { kg: kg, reps: reps, rir: rir });
        });

        row.appendChild(check);
        sets.appendChild(row);
      })(i);
    }

    card.appendChild(sets);
    return card;
  }

  function numberInput(value, step) {
    var input = document.createElement('input');
    input.type = 'number';
    input.className = 'set-input';
    input.inputMode = 'decimal';
    input.min = '0';
    input.step = step || '1';
    input.value = value == null || value === '' ? '' : String(value);
    return input;
  }

  function setRowDone(row, inputs, button, done) {
    row.classList.toggle('done', done);
    inputs.kg.readOnly = false;
    inputs.reps.readOnly = false;
    inputs.rir.readOnly = false;
    button.classList.toggle('is-done', done);
    button.title = done ? t('set.unregister') : t('set.register');
  }

  function rirFallback(entry, prescription) {
    var rir = prescription && prescription.rir != null ? prescription.rir : entry.targetRir;
    return rir != null ? Number(rir) : 2;
  }

  function nextRevision() {
    if (!view) return 1;
    view.revision = (view.revision || 0) + 1;
    return view.revision;
  }

  function liveSetValue(key) {
    var item = view && view.sets ? view.sets[key] : null;
    return item && !item.deleted ? item : null;
  }

  // Local-first: a edição vale na hora (UI + IndexedDB); a sincronização vai
  // atrás em segundo plano. Nada aqui espera a rede.
  function updateSetLog(entry, key, inputs) {
    if (!view) return;
    var saved = view.sets[key];
    if (!saved || saved.deleted) return;

    var kgValue = parseNum(inputs.kg.value);
    var repsValue = parseNum(inputs.reps.value);
    var rirValue = parseNum(inputs.rir.value);
    var prescription = entryPrescription(entry, Number(String(key).split(':')[1]) || 0);

    if (repsValue == null || repsValue <= 0) {
      toast(entry.repUnit === 3 ? t('set.needSeconds') : t('set.needReps'));
      inputs.reps.value = saved.reps == null ? '' : String(saved.reps);
      return;
    }

    if (kgValue != null && kgValue < 0) {
      inputs.kg.value = saved.kg == null ? '' : String(saved.kg);
      return;
    }

    if (kgValue == null && saved.kg != null) {
      inputs.kg.value = String(saved.kg);
      return;
    }

    if (rirValue != null && (rirValue < 0 || rirValue > 4)) {
      toast(t('set.rirRange'));
      inputs.rir.value = saved.rir == null ? '' : String(saved.rir);
      return;
    }

    if (rirValue == null) {
      rirValue = rirFallback(entry, prescription);
      inputs.rir.value = String(rirValue);
    }

    var savedRir = saved.rir == null ? null : Number(saved.rir);
    var savedKg = saved.kg == null ? null : Number(saved.kg);
    if (repsValue === Number(saved.reps) && kgValue === savedKg && rirValue === savedRir) return;

    saved.kg = kgValue;
    saved.reps = repsValue;
    saved.rir = rirValue;
    saved.revision = nextRevision();
    persistWorkout();
    queueSync(view.draftKey);
    toast(t('set.updated'));
  }

  function toggleSet(entry, key, row, inputs, button) {
    if (!view || view.busy) return;
    var current = view.sets[key];

    if (current && !current.deleted) {
      if (!confirm(t('set.removeConfirm'))) return;
      current.deleted = true;
      current.revision = nextRevision();
      untrackEntryTimer(entry);
      persistWorkout();
      setRowDone(row, inputs, button, false);
      updateProgress();
      toast(t('set.removed'));
      queueSync(view.draftKey);
      return;
    }

    var kgValue = parseNum(inputs.kg.value);
    var repsValue = parseNum(inputs.reps.value);
    var rirValue = parseNum(inputs.rir.value);
    var prescription = entryPrescription(entry, Number(String(key).split(':')[1]) || 0);

    if (repsValue == null || repsValue <= 0) {
      toast(entry.repUnit === 3 ? t('set.needSeconds') : t('set.needReps'));
      inputs.reps.focus();
      return;
    }

    if (rirValue == null) {
      rirValue = rirFallback(entry, prescription);
      inputs.rir.value = String(rirValue);
    }

    if (current && current.deleted) {
      // Marcar de novo uma entrada com tombstone ressuscita o mesmo UUID:
      // o sync vira PATCH (se já existia no servidor) ou POST pendente.
      current.deleted = false;
      current.kg = kgValue;
      current.reps = repsValue;
      current.rir = rirValue;
      current.revision = nextRevision();
    } else {
      view.sets[key] = {
        id: uuid(),
        slotEntry: entry.id,
        exerciseId: entry.exerciseId,
        repUnit: entry.repUnit || 1,
        name: entry.name,
        kg: kgValue,
        reps: repsValue,
        rir: rirValue,
        target: {
          reps: prescription.reps,
          rir: prescription.rir != null ? prescription.rir : entry.targetRir,
          rest: prescription.rest || 0
        },
        revision: nextRevision(),
        syncedRevision: 0,
        serverKnown: false,
        deleted: false
      };
    }

    trackEntryTimer(entry);
    persistWorkout();
    setRowDone(row, inputs, button, true);
    updateProgress();
    if (prescription.rest) startRest(prescription.rest);
    queueSync(view.draftKey);
  }

  // Estado visível do cardio: ignora tombstones (minutos/distância apagados
  // localmente continuam no rascunho até o servidor confirmar o DELETE).
  function cardioState(saved) {
    if (!saved || (!saved.minutes && !saved.distance)) return null;
    var minutes = saved.minutes && !saved.minutes.deleted ? saved.minutes : null;
    var distance = saved.distance && !saved.distance.deleted ? saved.distance : null;
    if (!minutes && !distance) return null;
    return { minutes: minutes, distance: distance };
  }

  function setCardioDone(card, inputs, button, done) {
    card.classList.toggle('done', done);
    inputs.minutes.readOnly = false;
    inputs.distance.readOnly = false;
    button.textContent = done ? t('cardio.registered') : t('cardio.register');
  }

  function buildCardio(entry) {
    var key = entry.id + ':0';
    var saved = cardioState(view.sets[key]);

    var card = el('div', 'cardio' + (saved ? ' done' : ''));
    card.appendChild(el('p', 'cardio-title', entry.name));
    card.appendChild(el('p', 'cardio-sub', entry.comment || t('cardio.sub')));

    var row = el('div', 'cardio-row');

    var timeField = el('label', 'field');
    timeField.appendChild(el('span', null, t('cardio.minutes')));
    var minutes = numberInput(saved && saved.minutes ? saved.minutes.value : entry.targetReps, '1');
    minutes.min = '1';
    timeField.appendChild(minutes);
    row.appendChild(timeField);

    var distField = el('label', 'field');
    distField.appendChild(el('span', null, t('cardio.distance')));
    var distance = numberInput(saved && saved.distance ? saved.distance.value : '', '0.1');
    distance.min = '0';
    distance.placeholder = '—';
    distField.appendChild(distance);
    row.appendChild(distField);

    var button = el('button', 'btn btn-primary', saved ? t('cardio.registered') : t('cardio.register'));
    button.type = 'button';
    row.appendChild(button);
    card.appendChild(row);

    var inputs = { minutes: minutes, distance: distance };
    setCardioDone(card, inputs, button, !!saved);

    button.addEventListener('click', function () {
      toggleCardio(entry, key, card, inputs, button);
    });

    minutes.addEventListener('change', function () {
      updateCardioLog(entry, key, inputs, 'minutes');
    });
    distance.addEventListener('change', function () {
      updateCardioLog(entry, key, inputs, 'distance');
    });

    return card;
  }

  function cardioUnit(which) {
    return which === 'minutes' ? 4 : 6;
  }

  function cardioLabel(which) {
    return which === 'minutes' ? t('cardio.time') : t('cardio.distanceWord');
  }

  function newCardioPart(entry, which, value) {
    return {
      id: uuid(),
      slotEntry: entry.id,
      exerciseId: entry.exerciseId,
      unit: cardioUnit(which),
      name: entry.name,
      value: value,
      target: which === 'minutes' ? (entry.targetReps != null ? entry.targetReps : 10) : null,
      revision: nextRevision(),
      syncedRevision: 0,
      serverKnown: false,
      deleted: false
    };
  }

  function updateCardioLog(entry, key, inputs, which) {
    if (!view) return;
    var saved = cardioState(view.sets[key]);
    if (!saved) return;

    var input = inputs[which];
    var value = parseNum(input.value);
    if (value != null && value <= 0) value = null;

    if (which === 'minutes' && value == null) {
      toast(t('cardio.needTime'));
      input.value = saved.minutes && saved.minutes.value != null ? String(saved.minutes.value) : '';
      return;
    }

    var part = saved[which];
    var previous = part && part.value != null ? Number(part.value) : null;
    if (!part && value == null) return;
    if (part && previous === value) return;

    if (part) {
      if (value == null) {
        if (part.serverKnown) {
          part.deleted = true;
          part.revision = nextRevision();
        } else {
          view.sets[key][which] = null;
          if (!view.sets[key].minutes && !view.sets[key].distance) delete view.sets[key];
        }
      } else {
        part.value = value;
        part.revision = nextRevision();
      }
    } else {
      var state = view.sets[key] || (view.sets[key] = { minutes: null, distance: null });
      var tomb = state[which];
      if (tomb && tomb.deleted) {
        tomb.deleted = false;
        tomb.value = value;
        tomb.revision = nextRevision();
      } else {
        state[which] = newCardioPart(entry, which, value);
      }
    }

    persistWorkout();
    updateProgress();
    queueSync(view.draftKey);
    toast(value == null ? t('cardio.distanceRemoved')
      : (which === 'minutes' ? t('cardio.timeUpdated') : t('cardio.distanceUpdated')));
  }

  function toggleCardio(entry, key, card, inputs, button) {
    if (!view || view.busy) return;
    var current = cardioState(view.sets[key]);

    if (current) {
      if (!confirm(t('cardio.removeConfirm'))) return;
      var state = view.sets[key];
      ['minutes', 'distance'].forEach(function (which) {
        var part = state[which];
        if (!part || part.deleted) return;
        if (part.serverKnown) {
          part.deleted = true;
          part.revision = nextRevision();
        } else {
          state[which] = null;
        }
      });
      if (!state.minutes && !state.distance) delete view.sets[key];
      persistWorkout();
      setCardioDone(card, inputs, button, false);
      updateProgress();
      toast(t('cardio.removed'));
      queueSync(view.draftKey);
      return;
    }

    var minutes = parseNum(inputs.minutes.value);
    var distance = parseNum(inputs.distance.value);
    if (minutes != null && minutes <= 0) minutes = null;
    if (distance != null && distance <= 0) distance = null;

    if (minutes == null && distance == null) {
      toast(t('cardio.needEither'));
      inputs.minutes.focus();
      return;
    }

    var draft = view.sets[key] || (view.sets[key] = { minutes: null, distance: null });
    if (minutes != null) {
      if (draft.minutes) {
        draft.minutes.deleted = false;
        draft.minutes.value = minutes;
        draft.minutes.revision = nextRevision();
      } else {
        draft.minutes = newCardioPart(entry, 'minutes', minutes);
      }
    }
    if (distance != null) {
      if (draft.distance) {
        draft.distance.deleted = false;
        draft.distance.value = distance;
        draft.distance.revision = nextRevision();
      } else {
        draft.distance = newCardioPart(entry, 'distance', distance);
      }
    }

    persistWorkout();
    setCardioDone(card, inputs, button, true);
    updateProgress();
    toast(t('cardio.registered'));
    queueSync(view.draftKey);
  }

  function liveSetCount() {
    var count = 0;
    eachDraftEntry(view, function (entry) {
      if (!entry.deleted) count += 1;
    });
    return count;
  }

  function leaveWorkout() {
    if (view) {
      if (liveSetCount() && !confirm(t('leave.confirm'))) {
        return;
      }
    }
    closePopover();
    stopRest();
    stopWorkoutClock();
    releaseWakeLock();
    view = null;
    $('#workout-tools').hidden = true;
    show('screen-routines');
    renderRoutines();
  }

  function pendingLabels(workout) {
    var labels = [];
    workout.blocks.forEach(function (block) {
      block.entries.forEach(function (entry) {
        if (block.kind === 'cardio') {
          var state = workout.sets[entry.id + ':0'];
          ['minutes', 'distance'].forEach(function (which) {
            var part = state && state[which];
            if (part && entryIsPending(part)) {
              labels.push(t('summary.part', { name: entry.name, part: cardioLabel(which) }));
            }
          });
          return;
        }
        for (var i = 0; i < entry.setCount; i++) {
          var item = workout.sets[entry.id + ':' + i];
          if (item && entryIsPending(item)) {
            labels.push(t('summary.setPart', { name: entry.name, n: i + 1 }));
          }
        }
      });
    });
    return labels;
  }

  async function finishWorkout() {
    if (!view) return;
    var stats = progress();
    var message = stats.done
      ? t('finish.confirm')
      : t('finish.confirmEmpty');
    if (!confirm(message)) return;

    closePopover();
    stopRest();
    stopWorkoutClock();
    releaseWakeLock();

    var finished = view;
    $('#btn-finish').disabled = true;

    finished.closePending = true;
    await persistWorkout();

    // Drena a fila deste rascunho: sessão, registros e só depois o
    // datetime_end. Se sobrar pendência, o rascunho fica guardado e a
    // sessão segue aberta no servidor para uma nova tentativa depois.
    await drainSync(finished.draftKey);
    if (!view) {
      $('#btn-finish').disabled = false;
      return;
    }

    var volume = 0;
    eachDraftEntry(finished, function (entry) {
      if (entry.deleted || entry.unit) return;
      volume += (Number(entry.kg) || 0) * (Number(entry.reps) || 0);
    });
    var duration = Date.now() - (finished.startedAt || Date.now());

    var pending = pendingLabels(finished);
    var closeMissing = !!(finished.closePending && finished.sessionId && finished.sessionKnown);
    if (!pending.length && closeMissing) pending.push(t('summary.sessionEnd'));

    if (!pending.length && !closeMissing) {
      if (storageOk) {
        try {
          await TreinoDB.deleteDraft(finished.draftKey);
          notifyDraftChange(finished.draftKey, finished.ownerKey);
        } catch (err) {
          showStorageError(err);
        }
      }
      removeDraftFromCache(finished.routine.id);
    } else {
      updateDraftsCache(draftFromView(finished));
    }

    var setCount = 0;
    eachDraftEntry(finished, function (entry) {
      if (!entry.deleted) setCount += 1;
    });

    // Plano adaptativo: a conclusão desta sessão entra no plano uma única vez
    // (o id deriva do rascunho, então reabrir e concluir de novo não duplica).
    var completionId = null;
    try {
      var plan = await loadPlan();
      if (plan && planApi()) {
        completionId = 'plan:' + finished.draftKey;
        planApi().complete(plan, {
          id: completionId,
          date: localDateISO(),
          routineId: finished.routine ? finished.routine.id : null,
          duration: Math.round(duration / 1000),
          pending: pending.length > 0,
          pre: finished.pre || null
        });
        lastPlanCompletionId = completionId;
        planPre = { sleep: '', energy: '' };
        await savePlan();
      }
    } catch (err) {
      console.warn('Não foi possível registrar a conclusão no plano.', err);
    }

    view = null;
    showSummary(finished.routine, {
      sets: setCount,
      volume: volume,
      duration: duration,
      pending: pending,
      completionId: completionId
    });
    updateSyncStatus();
    $('#btn-finish').disabled = false;
  }

  // ---------- cancelar treino ----------

  function serverLogIds(workout) {
    var ids = [];
    var seen = new Set();
    eachDraftEntry(workout, function (entry) {
      if (entry.serverKnown && !seen.has(String(entry.id))) {
        seen.add(String(entry.id));
        ids.push(entry.id);
      }
    });
    return ids;
  }

  // Rascunhos antigos (migrados) sem sessão no servidor: apaga um a um.
  async function discardLegacyLogs(workout) {
    var ids = serverLogIds(workout);
    await Promise.all(ids.map(async function (id) {
      var res = await api('/api/v2/workoutlog/' + id + '/', { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error(t('cancel.error'));
    }));
  }

  function openCancelSheet() {
    if (!view) return;
    $('#cancel-sheet').hidden = false;
    $('#cancel-dismiss').focus();
  }

  function closeCancelSheet() {
    $('#cancel-sheet').hidden = true;
  }

  async function cancelWorkout() {
    if (!view || view.busy) return;
    var workout = view;
    var confirmBtn = $('#cancel-confirm');
    view.busy = true;
    confirmBtn.disabled = true;

    closeCancelSheet();
    closePopover();
    stopRest();
    stopWorkoutClock();
    releaseWakeLock();

    try {
      // Espera uma sincronização em andamento assentar antes de apagar.
      await settleSync(workout.draftKey);

      if (workout.sessionId) {
        // Um único DELETE: o wger apaga os logs da sessão em cascata.
        var res = await api('/api/v2/workoutsession/' + workout.sessionId + '/', { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error(t('cancel.error'));
      } else {
        await discardLegacyLogs(workout);
      }
    } catch (err) {
      console.warn('Cancelamento falhou.', err);
      if (err instanceof AuthError) {
        handleError(err);
        return;
      }
      toast(t('cancel.error'));
      if (view === workout) {
        workout.busy = false;
        confirmBtn.disabled = false;
        startWorkoutClock();
        requestWakeLock();
      }
      return;
    }

    if (storageOk) {
      try {
        await TreinoDB.deleteDraft(workout.draftKey);
        notifyDraftChange(workout.draftKey, workout.ownerKey);
      } catch (err) {
        showStorageError(err);
      }
    }
    removeDraftFromCache(workout.routine.id);
    if (syncRuns[workout.draftKey]) {
      clearTimeout(syncRuns[workout.draftKey].timer);
      delete syncRuns[workout.draftKey];
    }

    view = null;
    $('#workout-tools').hidden = true;
    $('#workout-list').innerHTML = '';
    $('#workout-progress').textContent = '';
    $('#btn-finish').disabled = true;
    confirmBtn.disabled = false;
    updateSyncStatus();
    show('screen-routines');
    renderRoutines();
    toast(t('cancel.done'));
  }

  // ---------- sincronização (outbox sequencial por rascunho) ----------

  var syncRuns = {}; // draftKey -> { running, queued, failures, timer, error }

  function syncStateFor(key) {
    if (!syncRuns[key]) {
      syncRuns[key] = { running: null, queued: false, failures: 0, timer: null, error: null };
    }
    return syncRuns[key];
  }

  function isNetworkError(err) {
    return err instanceof TypeError;
  }

  function queueSync(key) {
    if (!key || !storageOk || !auth) return Promise.resolve();
    var st = syncStateFor(key);
    if (st.running) {
      st.queued = true;
      updateSyncStatus();
      return st.running;
    }
    clearTimeout(st.timer);
    st.timer = null;
    var run = syncLoop(key, st).then(function () {
      st.running = null;
      updateSyncStatus();
    }, function (err) {
      st.running = null;
      updateSyncStatus();
      if (err instanceof AuthError) handleError(err);
      else console.error('Sincronização abortada:', err);
    });
    st.running = run;
    updateSyncStatus();
    return run;
  }

  async function syncLoop(key, st) {
    do {
      st.queued = false;
      await syncPass(key, st);
    } while (st.queued);
  }

  // Uma passada por rascunho; navigator.locks (quando existe) impede que
  // duas abas sincronizem o mesmo rascunho ao mesmo tempo.
  async function syncPass(key, st) {
    st.error = null;
    if (navigator.locks && typeof navigator.locks.request === 'function') {
      var ran = false;
      try {
        await navigator.locks.request('treino.sync.' + key, { ifAvailable: true }, async function (lock) {
          if (!lock) return; // outra aba está sincronizando este rascunho
          ran = true;
          await syncPassBody(key, st);
        });
      } catch (err) {
        if (ran) throw err;
        await syncPassBody(key, st); // locks falhou: segue sem trava
      }
      return;
    }
    await syncPassBody(key, st);
  }

  async function syncPassBody(key, st) {
    var draft = await TreinoDB.getDraft(key);
    if (!draft) return;

    // 1) sessão antes dos registros
    if (draft.sessionId && !draft.sessionKnown) {
      try {
        await createSessionOnServer(draft);
        await ackDraft(key, function (target) { target.sessionKnown = true; });
        draft.sessionKnown = true;
      } catch (err) {
        if (err instanceof AuthError) throw err;
        st.error = err;
        scheduleRetry(key, st);
        return; // sem sessão não adianta tentar os registros
      }
    }

    // 2) registros, um de cada vez, na ordem do rascunho
    var refs = [];
    eachDraftEntry(draft, function (entry, entryKey, part) {
      refs.push({ key: entryKey, part: part, entry: entry });
    });

    for (var i = 0; i < refs.length; i++) {
      var ref = refs[i];
      var entry = ref.entry;
      var kind = ref.part ? 'cardio' : 'set';

      if (entry.deleted) {
        if (!entry.serverKnown) {
          await ackEntryRemoved(key, ref, entry.revision);
          continue;
        }
        try {
          await deleteLogRequest(entry.id);
          await ackEntryRemoved(key, ref, entry.revision);
        } catch (err) {
          if (err instanceof AuthError) throw err;
          st.error = err;
          if (isNetworkError(err)) { scheduleRetry(key, st); return; }
        }
        continue;
      }

      if (!entry.serverKnown) {
        var rev = entry.revision;
        try {
          await createLogOnServer(draft, kind, entry);
          await ackEntry(key, ref, rev, function (target) {
            target.serverKnown = true;
            if (target.syncedRevision < rev) target.syncedRevision = rev;
          });
        } catch (err) {
          if (err instanceof AuthError) throw err;
          st.error = err;
          if (isNetworkError(err)) { scheduleRetry(key, st); return; }
        }
        continue;
      }

      if (entry.syncedRevision < entry.revision) {
        var rev2 = entry.revision;
        try {
          await patchLogOnServer(draft, kind, entry);
          await ackEntry(key, ref, rev2, function (target) {
            if (target.syncedRevision < rev2) target.syncedRevision = rev2;
          });
        } catch (err) {
          if (err instanceof AuthError) throw err;
          st.error = err;
          if (isNetworkError(err)) { scheduleRetry(key, st); return; }
        }
      }
    }

    // 3) datetime_end só depois de todos os registros sincronizados — e só
    // se o fechamento continua pedido (reabrir o treino limpa closePending).
    if (draft.closePending && draft.sessionId && draft.sessionKnown) {
      var fresh = await TreinoDB.getDraft(key);
      if (fresh && fresh.closePending && !draftHasPendingEntries(fresh)) {
        try {
          await apiJSON('/api/v2/workoutsession/' + draft.sessionId + '/', {
            method: 'PATCH',
            body: { datetime_end: new Date().toISOString() }
          });
          await ackDraft(key, function (target) { target.closePending = false; });
          // datetime_end encerra o treino: sem mais pendências, o rascunho
          // cumpriu seu papel e pode sair do aparelho.
          var done = await TreinoDB.getDraft(key);
          if (done && !draftHasPendingEntries(done)) {
            await TreinoDB.deleteDraft(key);
            removeDraftFromCache(done.routineId);
            notifyDraftChange(key, done.ownerKey);
          }
        } catch (err) {
          if (err instanceof AuthError) throw err;
          st.error = err;
          scheduleRetry(key, st);
          return;
        }
      }
    }

    if (st.error) scheduleRetry(key, st);
    else st.failures = 0;
  }

  function scheduleRetry(key, st) {
    st = st || syncStateFor(key);
    st.failures += 1;
    var delay = Math.min(60000, 4000 * Math.pow(2, st.failures - 1));
    clearTimeout(st.timer);
    st.timer = setTimeout(function () { queueSync(key); }, delay);
  }

  function drainSync(key) {
    return queueSync(key);
  }

  function settleSync(key) {
    var st = syncRuns[key];
    if (!st) return Promise.resolve();
    clearTimeout(st.timer);
    st.timer = null;
    return st.running || Promise.resolve();
  }

  // Retenta rascunhos com pendências (abertura do app, volta de conexão,
  // pageshow/BFCache, retorno de visibilidade).
  function resumePendingSyncs() {
    if (!storageOk || !auth) return;
    TreinoDB.listDrafts(ownerKey()).then(function (drafts) {
      drafts.forEach(function (draft) {
        if (draft && draftHasPendingWork(draft)) queueSync(draft.key);
      });
    }).catch(function (err) {
      console.warn('Não foi possível varrer os rascunhos.', err);
    });
  }

  // ---------- confirmações: relê o rascunho e aplica só o delta ----------

  async function ackDraft(key, mutate) {
    if (!storageOk) return;
    try {
      var draft = await TreinoDB.getDraft(key);
      if (!draft) return;
      mutate(draft);
      await TreinoDB.putDraft(key, draft);
      notifyDraftChange(key, draft.ownerKey);
      updateDraftsCache(draft);
      if (view && view.draftKey === key) mutate(view);
    } catch (err) {
      showStorageError(err);
    }
  }

  function findDraftEntry(draft, ref) {
    var item = draft.sets ? draft.sets[ref.key] : null;
    if (!item) return null;
    return ref.part ? (item[ref.part] || null) : item;
  }

  async function ackEntry(key, ref, rev, mutate) {
    if (!storageOk) return;
    try {
      var draft = await TreinoDB.getDraft(key);
      if (!draft) return;
      var entry = findDraftEntry(draft, ref);
      if (entry) {
        mutate(entry);
        await TreinoDB.putDraft(key, draft);
        notifyDraftChange(key, draft.ownerKey);
        updateDraftsCache(draft);
      }
      if (view && view.draftKey === key) {
        var live = findDraftEntry(view, ref);
        if (live) mutate(live);
      }
    } catch (err) {
      showStorageError(err);
    }
  }

  // Remove um tombstone confirmado, mas só se a entrada não mudou desde a
  // leitura da passada (ressuscitar marca deleted=false e sobe a revisão).
  async function ackEntryRemoved(key, ref, rev) {
    if (!storageOk) return;
    try {
      var draft = await TreinoDB.getDraft(key);
      if (!draft) return;
      var removed = false;
      var item = draft.sets ? draft.sets[ref.key] : null;
      if (ref.part) {
        var part = item && item[ref.part];
        if (part && part.deleted && part.revision === rev) {
          item[ref.part] = null;
          removed = true;
          if (!item.minutes && !item.distance) delete draft.sets[ref.key];
        }
      } else if (item && item.deleted && item.revision === rev) {
        delete draft.sets[ref.key];
        removed = true;
      }
      if (removed) {
        await TreinoDB.putDraft(key, draft);
        notifyDraftChange(key, draft.ownerKey);
        updateDraftsCache(draft);
      }
      if (removed && view && view.draftKey === key) {
        var vitem = view.sets[ref.key];
        if (ref.part) {
          if (vitem) {
            vitem[ref.part] = null;
            if (!vitem.minutes && !vitem.distance) delete view.sets[ref.key];
          }
        } else {
          delete view.sets[ref.key];
        }
      }
    } catch (err) {
      showStorageError(err);
    }
  }

  // ---------- payloads e operações no servidor ----------

  function setLogPayload(draft, entry) {
    var target = entry.target || {};
    var payload = {
      date: draft.date || localDateISO(),
      session: draft.sessionId,
      routine: draft.routineId,
      iteration: draft.iteration || 1,
      slot_entry: entry.slotEntry,
      exercise: entry.exerciseId,
      repetitions_unit: entry.repUnit || 1,
      repetitions: entry.reps
    };
    if (target.reps != null) payload.repetitions_target = target.reps;
    if (entry.kg != null) {
      payload.weight = entry.kg;
      payload.weight_unit = 1;
    }
    if (entry.rir != null) {
      payload.rir = entry.rir;
      if (target.rir != null) payload.rir_target = target.rir;
    }
    if (target.rest) {
      payload.rest = target.rest;
      payload.rest_target = target.rest;
    }
    return payload;
  }

  function setLogPatchBody(entry) {
    var body = { repetitions: entry.reps };
    if (entry.kg != null) {
      body.weight = entry.kg;
      body.weight_unit = 1;
    }
    if (entry.rir != null) {
      body.rir = entry.rir;
      if (entry.target && entry.target.rir != null) body.rir_target = entry.target.rir;
    }
    return body;
  }

  function cardioPayload(draft, part) {
    var payload = {
      date: draft.date || localDateISO(),
      session: draft.sessionId,
      routine: draft.routineId,
      iteration: draft.iteration || 1,
      slot_entry: part.slotEntry,
      exercise: part.exerciseId,
      repetitions_unit: part.unit,
      repetitions: part.value,
      rest: 0,
      rest_target: 0
    };
    if (part.target != null) payload.repetitions_target = part.target;
    return payload;
  }

  async function getLog(id) {
    try {
      return await apiJSON('/api/v2/workoutlog/' + id + '/');
    } catch (err) {
      if (err && err.status === 404) return null;
      throw err;
    }
  }

  async function getSession(id) {
    try {
      return await apiJSON('/api/v2/workoutsession/' + id + '/');
    } catch (err) {
      if (err && err.status === 404) return null;
      throw err;
    }
  }

  async function deleteLogRequest(id) {
    var res = await api('/api/v2/workoutlog/' + id + '/', { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      var err = new Error(t('error.status', { status: res.status }));
      err.status = res.status;
      throw err;
    }
  }

  async function createSessionOnServer(draft) {
    var payload = {
      id: draft.sessionId,
      routine: draft.routineId,
      datetime_start: new Date(draft.startedAt || Date.now()).toISOString()
    };
    if (draft.dayId) payload.day = draft.dayId;
    try {
      await apiJSON('/api/v2/workoutsession/', { method: 'POST', body: payload });
    } catch (err) {
      if (err instanceof AuthError) throw err;
      // Qualquer falha ambígua (duplicado, 5xx, resposta perdida após
      // gravar): lê de volta pelo UUID antes de concluir que falhou —
      // nunca cria sessão duplicada.
      var existing = await getSession(draft.sessionId).catch(function () { return null; });
      if (existing) return;
      throw err;
    }
  }

  async function createLogOnServer(draft, kind, entry) {
    var body = kind === 'cardio' ? cardioPayload(draft, entry) : setLogPayload(draft, entry);
    body.id = entry.id;
    try {
      await apiJSON('/api/v2/workoutlog/', { method: 'POST', body: body });
    } catch (err) {
      if (err instanceof AuthError) throw err;
      // Falha ambígua (duplicado, 5xx, commit sem resposta): lê o UUID de
      // volta e converge o estado atual com PATCH em vez de criar de novo.
      var existing = await getLog(entry.id).catch(function () { return null; });
      if (existing) {
        await patchLogOnServer(draft, kind, entry);
        return;
      }
      throw err;
    }
  }

  // PATCH sempre com o estado atual completo: repetição e coalescência de
  // edições rápidas são seguras; 404 recria com o mesmo UUID.
  async function patchLogOnServer(draft, kind, entry) {
    var body = kind === 'cardio' ? { repetitions: entry.value } : setLogPatchBody(entry);
    try {
      await apiJSON('/api/v2/workoutlog/' + entry.id + '/', { method: 'PATCH', body: body });
    } catch (err) {
      if (err && err.status === 404) {
        await createLogOnServer(draft, kind, entry);
        return;
      }
      throw err;
    }
  }

  // ---------- indicador de sincronização ----------

  function pendingCountFor(workout) {
    var n = 0;
    if (!workout) return 0;
    if (workout.sessionId && !workout.sessionKnown) n += 1;
    eachDraftEntry(workout, function (entry) {
      if (entryIsPending(entry)) n += 1;
    });
    if (n === 0 && workout.closePending && workout.sessionId && workout.sessionKnown) n += 1;
    return n;
  }

  var syncCompleteTimer = null;

  // O estado anterior fica em dataset.state: a classe one-shot de
  // "sincronizado" só entra na transição real syncing -> ok, nunca no
  // primeiro ok nem em atualizações repetidas do mesmo estado.
  function updateSyncStatus() {
    var box = $('#sync-status');
    if (!box) return;
    if (!view) {
      box.hidden = true;
      box.classList.remove('sync-complete');
      delete box.dataset.state;
      return;
    }
    var st = syncStateFor(view.draftKey);
    var running = !!st.running;
    var failed = !!st.error && !running;
    var pending = pendingCountFor(view);
    box.hidden = false;
    var label;
    var state;
    if (running) {
      state = 'syncing';
      label = t('sync.syncing');
    } else if (failed) {
      state = 'error';
      label = t('sync.error') + (pending ? ' · ' + t('sync.pending', { n: pending }) : '');
    } else if (pending) {
      state = 'pending';
      label = t('sync.pending', { n: pending });
    } else {
      state = 'ok';
      label = t('sync.synced');
    }
    var previous = box.dataset.state || '';
    if (previous !== state) {
      box.classList.remove('is-ok', 'is-pending', 'is-syncing', 'is-error', 'sync-complete');
      box.classList.add('is-' + state);
      if (previous === 'syncing' && state === 'ok') {
        // reflow para a animação poder reiniciar
        void box.offsetWidth;
        box.classList.add('sync-complete');
        clearTimeout(syncCompleteTimer);
        syncCompleteTimer = setTimeout(function () {
          box.classList.remove('sync-complete');
        }, 1400);
      }
      box.dataset.state = state;
    }
    $('#sync-label').textContent = label;
    $('#sync-retry').hidden = !failed;
  }

  function showSummary(routine, stats) {
    $('#summary-sub').textContent = routine.name || '';
    var list = $('#summary-stats');
    list.innerHTML = '';

    function add(label, value) {
      var box = el('div');
      box.appendChild(el('dt', null, label));
      box.appendChild(el('dd', null, value));
      list.appendChild(box);
    }

    add(t('summary.duration'), fmtDuration(stats.duration));
    add(t('summary.sets'), String(stats.sets));
    if (stats.volume > 0) {
      add(t('summary.volume'), Math.round(stats.volume).toLocaleString(uiLocale()) + ' kg');
    } else {
      add(t('summary.volume'), '—');
    }

    if (stats.pending && stats.pending.length) {
      var pendingBox = el('div', 'summary-pending');
      pendingBox.appendChild(el('dt', null, t('summary.pending')));
      var detail = el('dd');
      stats.pending.forEach(function (text) {
        detail.appendChild(el('p', 'summary-pending-item', text));
      });
      pendingBox.appendChild(detail);
      list.appendChild(pendingBox);
    }

    lastPlanCompletionId = stats && stats.completionId ? stats.completionId : null;
    renderSummaryPlan(lastPlanCompletionId);
    show('screen-summary');
  }

  // ---------- histórico ----------

  async function showHistory() {
    show('screen-history');
    var list = $('#history-list');
    list.innerHTML = '<div class="spinner"></div>';

    try {
      var results = await Promise.all([
        apiJSON('/api/v2/workoutlog/?ordering=-date&limit=100'),
        preloadNames().catch(function () { return new Map(); })
      ]);

      var logs = results[0].results || [];
      var names = results[1];

      if (!logs.length) {
        list.innerHTML = '';
        list.appendChild(el('p', 'empty', t('history.empty')));
        return;
      }

      var groups = new Map();
      logs.forEach(function (log) {
        var key = log.date || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(log);
      });

      list.innerHTML = '';
      groups.forEach(function (items, date) {
        var day = el('section', 'history-day');
        day.appendChild(el('h2', 'history-date', dateLabel(date)));

        var byExercise = new Map();
        items.forEach(function (log) {
          var cardio = log.repetitions_unit === 4 || log.repetitions_unit === 6;
          var key = cardio ? log.exercise + '|' + String(log.session || '') : String(log.exercise);
          if (!byExercise.has(key)) byExercise.set(key, []);
          byExercise.get(key).push(log);
        });

        byExercise.forEach(function (sets) {
          var exerciseId = sets[0].exercise;
          var cardio = sets[0].repetitions_unit === 4 || sets[0].repetitions_unit === 6;
          if (cardio) {
            sets.sort(function (a, b) {
              return (a.repetitions_unit === 4 ? 0 : 1) - (b.repetitions_unit === 4 ? 0 : 1);
            });
          }
          var row = el('div', 'history-row');
          row.appendChild(el('span', 'history-name',
            names.get(exerciseId) || t('exercise.fallback', { id: exerciseId })));
          var text = sets.map(logSummary).filter(Boolean).join(' · ');
          row.appendChild(el('span', 'history-sets', text || '—'));
          day.appendChild(row);
        });

        list.appendChild(day);
      });
    } catch (err) {
      if (err instanceof AuthError) {
        handleError(err);
        return;
      }
      list.innerHTML = '';
      list.appendChild(el('p', 'empty', t('history.load')));
      handleError(err);
    }
  }

  function logSummary(log) {
    var reps = '';
    if (log.repetitions != null) {
      var suffix = log.repetitions_unit === 4 ? ' min'
        : (log.repetitions_unit === 3 ? ' s' : (log.repetitions_unit === 6 ? ' km' : ''));
      reps = fmtNum(log.repetitions) + suffix;
    }
    var weight = log.weight != null ? fmtNum(log.weight) + ' kg' : '';
    if (weight && reps) return weight + ' × ' + reps;
    return weight || reps;
  }

  // ---------- descanso ----------

  function writeRest() {
    writeJSON(LS_REST, { endAt: restState.endAt, total: restState.total });
  }

  function renderRest() {
    var left = Math.max(0, restState.endAt - Date.now());
    $('#rest-time').textContent = fmtClock(left);
    var pct = restState.total ? (left / restState.total) * 100 : 0;
    $('#rest-fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    updateAsideRest();
  }

  function vibrate() {
    if (navigator.vibrate) {
      try { navigator.vibrate([240, 120, 240]); } catch (e) { /* ignorado */ }
    }
  }

  function startRest(seconds) {
    if (!seconds || seconds <= 0) return;
    restState.endAt = Date.now() + seconds * 1000;
    restState.total = seconds * 1000;
    writeRest();
    runRest();
  }

  function runRest() {
    clearInterval(restState.timer);
    clearTimeout(restState.hideTimer);
    restState.hideTimer = null;

    var bar = $('#rest-bar');
    bar.hidden = false;
    $('#rest-label').textContent = t('rest.label');
    renderRest();

    restState.timer = setInterval(function () {
      if (Date.now() >= restState.endAt) {
        clearInterval(restState.timer);
        restState.timer = null;
        restState.endAt = 0;
        restState.total = 0;
        localStorage.removeItem(LS_REST);
        $('#rest-label').textContent = t('rest.done');
        $('#rest-time').textContent = '0:00';
        $('#rest-fill').style.width = '0%';
        updateAsideRest();
        vibrate();
        restState.hideTimer = setTimeout(function () {
          if (!restState.timer) bar.hidden = true;
        }, 5000);
        return;
      }
      renderRest();
    }, 200);
  }

  function stopRest() {
    clearInterval(restState.timer);
    clearTimeout(restState.hideTimer);
    restState.timer = null;
    restState.hideTimer = null;
    restState.endAt = 0;
    restState.total = 0;
    localStorage.removeItem(LS_REST);
    $('#rest-bar').hidden = true;
    updateAsideRest();
  }

  function addRest(seconds) {
    if (!restState.endAt || restState.endAt <= Date.now()) return;
    restState.endAt += seconds * 1000;
    restState.total += seconds * 1000;
    writeRest();
    renderRest();
  }

  function maybeResumeRest() {
    var saved = readJSON(LS_REST);
    if (saved && saved.endAt && saved.endAt > Date.now()) {
      restState.endAt = saved.endAt;
      restState.total = saved.total || (saved.endAt - Date.now());
      runRest();
    } else if (saved) {
      localStorage.removeItem(LS_REST);
    }
  }

  // ---------- wake lock ----------

  async function requestWakeLock() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', function () { wakeLock = null; });
    } catch (e) { /* sem permissão ou sem suporte */ }
  }

  function releaseWakeLock() {
    if (wakeLock) {
      try { wakeLock.release(); } catch (e) { /* ignorado */ }
      wakeLock = null;
    }
  }

  // ---------- service worker ----------

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    var secure = location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
    if (!secure) return;
    navigator.serviceWorker.register('sw.js').catch(function (err) {
      console.warn('Service worker não registrado:', err);
    });
  }

  // ---------- ajuda ----------

  var helpFocusTimer = null;

  function openHelp(sectionId) {
    if (typeof sectionId !== 'string') sectionId = null;
    var sheet = $('#help-sheet');
    sheet.hidden = false;
    if (helpFocusTimer) { clearTimeout(helpFocusTimer); helpFocusTimer = null; }
    var section = sectionId ? $('#' + sectionId) : null;
    if (section) {
      section.classList.add('help-focus');
      section.setAttribute('tabindex', '-1');
      if (section.focus) section.focus({ preventScroll: true });
      if (section.scrollIntoView) section.scrollIntoView({ block: 'start' });
      helpFocusTimer = setTimeout(function () {
        section.classList.remove('help-focus');
        helpFocusTimer = null;
      }, 1600);
    } else {
      $('#help-close').focus();
    }
  }

  function closeHelp() {
    $('#help-sheet').hidden = true;
    var focused = $('.help-focus');
    if (focused) focused.classList.remove('help-focus');
    if (helpFocusTimer) { clearTimeout(helpFocusTimer); helpFocusTimer = null; }
  }

  // ---------- boot ----------

  function initStorage() {
    if (!window.TreinoDB) {
      showStorageError(new Error('db.js não carregou'));
      return Promise.resolve();
    }
    return TreinoDB.open().then(function () {
      storageOk = true;
      hideStorageError();
      // Armazenamento durável é um pedido, nunca uma exigência.
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        navigator.storage.persist().catch(function () { /* sem garantia */ });
      }
    }).catch(function (err) {
      storageOk = false;
      showStorageError(err);
    });
  }

  function onExternalDraft(msg) {
    if (!msg || msg.tab === TAB_ID) return;
    if (msg.ownerKey && msg.ownerKey !== ownerKey()) return;
    loadDraftsCache().then(function () {
      if (document.body.dataset.screen === 'screen-routines') renderRoutines();
    });
    if (view && msg.key === view.draftKey) {
      reloadOpenDraft();
    }
  }

  // Outra aba gravou o rascunho aberto: recarrega do IndexedDB em vez de
  // continuar editando um estado velho por cima.
  async function reloadOpenDraft() {
    if (!view || !storageOk) return;
    try {
      var draft = await TreinoDB.getDraft(view.draftKey);
      if (!draft || !view) return;
      view.sets = draft.sets || {};
      view.exTimes = draft.exTimes || {};
      view.sessionKnown = !!draft.sessionKnown;
      view.closePending = !!draft.closePending;
      view.revision = draft.revision || view.revision;
      renderWorkout();
      updateProgress();
      updateSyncStatus();
      queueSync(view.draftKey);
      toast(t('workout.stale'));
    } catch (err) {
      showStorageError(err);
    }
  }

  function init() {
    $('#login-form').addEventListener('submit', submitLogin);
    $('#btn-logout').addEventListener('click', logout);
    $('#btn-history').addEventListener('click', showHistory);
    $('#btn-history-back').addEventListener('click', function () { show('screen-routines'); });
    $('#btn-back').addEventListener('click', leaveWorkout);
    $('#btn-finish').addEventListener('click', finishWorkout);
    $('#btn-cancel').addEventListener('click', openCancelSheet);
    $('#cancel-dismiss').addEventListener('click', closeCancelSheet);
    $('#cancel-confirm').addEventListener('click', cancelWorkout);
    $('#cancel-sheet').addEventListener('click', function (ev) {
      if (ev.target === this) closeCancelSheet();
    });
    $('#btn-help').addEventListener('click', openHelp);
    $('#btn-help-routines').addEventListener('click', openHelp);
    $('#help-close').addEventListener('click', closeHelp);
    $('#help-sheet').addEventListener('click', function (ev) {
      if (ev.target === this) closeHelp();
    });
    $('#plan-settings').addEventListener('click', openPlanConfig);
    $('#plan-config-form').addEventListener('submit', savePlanConfig);
    $('#plan-config-close').addEventListener('click', function () { closePlanConfig(true); });
    $('#plan-config-sheet').addEventListener('click', function (ev) {
      if (ev.target === this) closePlanConfig(true);
    });
    $('#summary-effort').addEventListener('change', function () {
      saveSummaryCheckin('effort', this.value);
    });
    $('#summary-mood').addEventListener('change', function () {
      saveSummaryCheckin('mood', this.value);
    });
    $('#summary-clear-checkins').addEventListener('click', clearPlanCheckins);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (!$('#cancel-sheet').hidden) {
          closeCancelSheet();
          return;
        }
        if (!$('#plan-config-sheet').hidden) {
          closePlanConfig(true);
          return;
        }
        closeHelp();
      }
    });
    $('#btn-summary-ok').addEventListener('click', function () {
      show('screen-routines');
      renderRoutines();
    });
    $('#rest-add').addEventListener('click', function () { addRest(15); });
    $('#rest-skip').addEventListener('click', function () { stopRest(); });
    $('#sync-retry').addEventListener('click', function () {
      if (view) queueSync(view.draftKey);
      else resumePendingSyncs();
    });
    $('#offline-prepare').addEventListener('click', function () {
      prepareOffline().catch(function (err) {
        if (err instanceof AuthError) handleError(err);
        else console.warn('Preparação offline falhou.', err);
      });
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        if (view) {
          requestWakeLock();
          if (restState.endAt) renderRest();
          tickWorkoutClock();
          queueSync(view.draftKey);
        }
        refreshPlan();
        resumePendingSyncs();
      }
    });

    // pageshow cobre restauração do BFCache (iOS congela a página inteira).
    window.addEventListener('pageshow', function () {
      if (view) {
        tickWorkoutClock();
        if (restState.endAt) renderRest();
        queueSync(view.draftKey);
      }
      refreshPlan();
      resumePendingSyncs();
    });

    window.addEventListener('online', function () {
      toast(t('online'));
      renderOfflinePanel();
      if (view) queueSync(view.draftKey);
      resumePendingSyncs();
    });
    window.addEventListener('offline', function () {
      toast(t('offline'));
      renderOfflinePanel();
    });

    if (broadcast) {
      broadcast.addEventListener('message', function (event) { onExternalDraft(event.data); });
    }

    applyTranslations();

    var langToggles = document.querySelectorAll('[data-lang-toggle]');
    for (var i = 0; i < langToggles.length; i++) {
      langToggles[i].addEventListener('click', function () { openLangPopover(this); });
    }

    applyExtendedMode();

    var menuToggles = document.querySelectorAll('[data-menu-toggle]');
    for (var m = 0; m < menuToggles.length; m++) {
      menuToggles[m].addEventListener('click', function () { openMenuPopover(this); });
    }

    if (window.matchMedia) {
      var wideQuery = window.matchMedia('(min-width: 900px)');
      var onWideChange = function () {
        if (!storedExtendedChoice()) applyExtendedMode();
        syncWorkoutAside();
      };
      if (wideQuery.addEventListener) wideQuery.addEventListener('change', onWideChange);
      else if (wideQuery.addListener) wideQuery.addListener(onWideChange);
    }

    // O IndexedDB inicializa sem bloquear o login: se falhar, o app segue
    // com o aviso persistente de armazenamento indisponível.
    storageReady = initStorage();
    storageReady.then(function () {
      if (auth && auth.access) {
        enterApp();
      } else {
        show('screen-login');
      }

      registerServiceWorker();
    });
  }

  init();
})();
