'use strict';
/* Suíte headless do modo treino.
 * Uso: node tests/run.js
 * Requisitos: Node 18+ (fetch/WebSocket) e um Chromium/Chrome instalado.
 * Se o binário não estiver no PATH, aponte CHROMIUM=/caminho/do/chromium.
 *
 * Cada cenário abre uma aba nova com o storage zerado — localStorage e
 * IndexedDB (Storage.clearDataForOrigin) — e usa um mock da API v2 em
 * memória. Sessões e registros usam UUID gerado no cliente, então os ids são
 * lidos do mock a cada cenário, nunca presumidos.
 *
 * O isolamento por usuário (ownerKey) continua valendo entre cenários. C26 é
 * a exceção deliberada: abre uma aba relacionada que compartilha o storage da
 * primeira para exercitar o BroadcastChannel entre abas. */

const path = require('path');
const fs = require('fs');
const vm = require('vm');
const {
  serveStatic,
  findChrome,
  tempProfile,
  startChrome,
  newSession,
  newRelatedSession,
  closeSession,
  evaluate,
  waitFor,
  sleep,
  makeChecker,
  CDP
} = require('./lib');
const mock = require('./mock');

const WEBAPP = path.resolve(__dirname, '..');
const APP_PORT = Number(process.env.APP_PORT || 8891);
const MOCK_PORT = Number(process.env.MOCK_PORT || 8890);
const CDP_PORT = Number(process.env.CDP_PORT || 9334);
const API_BASE = 'http://127.0.0.1:' + MOCK_PORT;
const APP_URL = 'http://127.0.0.1:' + APP_PORT + '/';

const AUTH = {
  access: 'placeholder',
  refresh: 'refresh-token',
  session: 'session-token',
  user: { username: 'teste' }
};

/* Rascunhos vivem no IndexedDB, que a limpeza de storage da sessão não
 * alcança. Um usuário por cenário muda o ownerKey e isola os rascunhos. */
let sessionSeq = 0;

function authFor(username) {
  return {
    access: AUTH.access,
    refresh: AUTH.refresh,
    session: AUTH.session,
    user: { username: username || 'teste-' + (++sessionSeq) }
  };
}

const { results, check } = makeChecker();

// ---------------------------------------------------------------- helpers

function checkEq(name, actual, expected, extra) {
  const ok = actual === expected;
  check(name, ok, ok ? extra : { esperado: expected, obtido: actual });
}

function checkIncludes(name, haystack, needle) {
  const ok = String(haystack || '').indexOf(needle) >= 0;
  check(name, ok, ok ? undefined : { esperado_conter: needle, obtido: haystack });
}

async function until(fn, timeout, label) {
  const limit = Date.now() + (timeout || 12000);
  let last = null;
  while (Date.now() < limit) {
    try {
      if (await fn()) return true;
    } catch (err) {
      last = err;
    }
    await sleep(100);
  }
  throw new Error('timeout esperando ' + (label || 'condição') + (last ? ' (' + last.message + ')' : ''));
}

async function entries() {
  const res = await fetch(API_BASE + '/__log');
  const data = await res.json();
  return data.entries;
}

async function mockToken() {
  const res = await fetch(API_BASE + '/__log');
  const data = await res.json();
  return data.token;
}

async function resetMock() {
  await fetch(API_BASE + '/__reset');
}

async function failRequest(opts) {
  await fetch(API_BASE + '/__fail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts)
  });
}

async function failNext(method, match, count, status) {
  await failRequest({ method: method, match: match, count: count || 1, status: status || 500 });
}

/* Derruba toda a API (qualquer rota) até esgotar count por método. Usado para
 * simular "sem internet" mantendo o servidor de pé: o app não vê offline de
 * rede, só respostas de erro, o que exercita o caminho de cópia preparada. */
async function failAll(count) {
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    await failRequest({ method: method, match: '', count: count || 80, status: 500 });
  }
}

async function mockState() {
  const res = await fetch(API_BASE + '/__state');
  return res.json();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

const plainPath = (entry) => entry.path.split('?')[0];

const isPost = (list, name) => list.filter((e) => e.method === 'POST' && plainPath(e) === name);
const isPatch = (list, re) => list.filter((e) => e.method === 'PATCH' && re.test(plainPath(e)));
const isDelete = (list, re) => list.filter((e) => e.method === 'DELETE' && re.test(plainPath(e)));

async function openSession(opts) {
  const o = opts || {};
  const session = await newSession({
    cdpPort: CDP_PORT,
    appPort: APP_PORT,
    apiBase: o.apiBase || API_BASE,
    isoDate: o.date || '2026-10-23',
    auth: o.auth === false ? null : authFor(o.user),
    lang: o.lang || null,
    extended: o.extended === undefined ? 'off' : o.extended
  });
  if (o.auth !== false) {
    await waitFor(session.cdp, "document.querySelectorAll('.routine-card').length > 0", 20000);
  }
  return session;
}

async function close(session) {
  await closeSession(session, CDP_PORT);
}

/* Código executado na página para fotografar o estado da UI. */
const READ = `(() => {
  const q = (sel) => document.querySelector(sel);
  const text = (node) => node ? node.textContent.trim() : null;
  const rowsOf = (ex) => Array.from(ex.querySelectorAll('.set-row:not(.set-head)')).map((row) => {
    const inputs = Array.from(row.querySelectorAll('input'));
    return {
      kg: inputs[0] ? inputs[0].value : null,
      reps: inputs[1] ? inputs[1].value : null,
      rir: inputs[2] ? inputs[2].value : null,
      done: row.classList.contains('done')
    };
  });
  const blocks = Array.from(document.querySelectorAll('#workout-list .block')).map((block) => ({
    kicker: text(block.querySelector('.block-kicker')),
    title: text(block.querySelector('.block-title')),
    meta: text(block.querySelector('.block-meta')),
    chips: Array.from(block.querySelectorAll('.badges .chip')).map((c) => c.textContent.trim()),
    exercises: Array.from(block.querySelectorAll('.exercise')).map((ex) => ({
      name: text(ex.querySelector('.exercise-name')),
      chips: Array.from(ex.querySelectorAll('.badges .chip')).map((c) => c.textContent.trim()),
      rows: rowsOf(ex)
    })),
    cardio: Array.from(block.querySelectorAll('.cardio')).map((c) => {
      const inputs = Array.from(c.querySelectorAll('input'));
      return {
        title: text(c.querySelector('.cardio-title')),
        minutes: inputs[0] ? inputs[0].value : null,
        distance: inputs[1] ? inputs[1].value : null,
        done: c.classList.contains('done'),
        button: text(c.querySelector('.btn-primary'))
      };
    })
  }));
  const rect = (sel) => {
    const node = q(sel);
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) };
  };
  const sheet = q('#cancel-sheet');
  const toast = q('#toast');
  const timer = q('#workout-timer');
  const rest = q('#rest-bar');
  const summary = q('#screen-summary');
  const loginError = q('#login-error');
  const activeScreen = q('#' + document.body.dataset.screen);
  const menuBtn = activeScreen ? activeScreen.querySelector('[data-menu-toggle]') : null;
  const menuToggle = q('[data-menu-extended]');
  const menuLinkNode = q('.menu-popover .menu-link');
  const aside = q('#workout-aside');
  const columns = (sel) => {
    const node = q(sel);
    if (!node) return null;
    return getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length;
  };
  return {
    screen: document.body.dataset.screen,
    lang: document.documentElement.lang,
    storedLang: localStorage.getItem('treino.lang.v1'),
    langButton: text(q('#screen-routines [data-lang-toggle]')),
    routines: Array.from(document.querySelectorAll('.routine-card h2')).map((h) => h.textContent.trim()),
    routinesSection: text(q('#screen-routines .section-label')),
    logout: text(q('#btn-logout')),
    empty: text(q('#workout-list .empty')),
    blocks: blocks,
    progress: text(q('#workout-progress')),
    cancelText: text(q('#btn-cancel')),
    toolsHidden: q('#workout-tools') ? q('#workout-tools').hidden : null,
    finishDisabled: q('#btn-finish') ? q('#btn-finish').disabled : null,
    timer: { hidden: timer ? timer.hidden : null, text: timer ? timer.textContent.trim() : null },
    exTimers: Array.from(document.querySelectorAll('.ex-timer')).map((n) => ({
      id: n.getAttribute('data-entry-id'), hidden: n.hidden, text: n.textContent.trim()
    })),
    rest: { hidden: rest ? rest.hidden : null, time: text(q('#rest-time')), label: text(q('#rest-label')) },
    toast: { hidden: toast ? toast.hidden : null, text: toast ? toast.textContent.trim() : null },
    sheet: {
      visible: sheet ? !sheet.hidden : null,
      title: text(q('#cancel-title')),
      body: text(q('#cancel-sheet .confirm-text')),
      dismiss: text(q('#cancel-dismiss')),
      confirm: text(q('#cancel-confirm'))
    },
    summary: {
      visible: summary ? !summary.hidden : null,
      sub: text(q('#summary-sub')),
      pairs: Array.from(document.querySelectorAll('#summary-stats > div')).map((box) => {
        const dt = box.querySelector('dt');
        return { label: dt ? dt.textContent.trim() : null, value: text(box.querySelector('dd')) };
      }),
      pendingItems: Array.from(document.querySelectorAll('.summary-pending-item')).map((p) => p.textContent.trim())
    },
    login: { error: text(q('#login-error')), errorHidden: loginError ? loginError.hidden : null },
    popover: Array.from(document.querySelectorAll('.rir-popover .rir-option')).map((n) => n.textContent.trim()),
    extended: {
      active: document.body.classList.contains('extended'),
      stored: localStorage.getItem('treino.extended.v1'),
      menuVisible: !!(menuBtn && menuBtn.offsetParent !== null),
      menuOpen: !!q('.menu-popover'),
      menuItems: Array.from(document.querySelectorAll('.menu-popover [data-popover-option]')).map((n) => {
        const label = n.querySelector('.menu-label') || n;
        return label.textContent.trim();
      }),
      checked: menuToggle ? menuToggle.getAttribute('aria-checked') : null,
      checkMark: q('.menu-popover .menu-check') ? q('.menu-popover .menu-check').textContent.trim() : null,
      link: menuLinkNode ? {
        href: menuLinkNode.getAttribute('href'),
        target: menuLinkNode.getAttribute('target'),
        rel: menuLinkNode.getAttribute('rel')
      } : null,
      aside: {
        hidden: aside ? aside.hidden : null,
        visible: aside ? aside.offsetParent !== null : null,
        rows: aside ? aside.querySelectorAll('.set-row:not(.set-head)').length : 0,
        setsInExercise: document.querySelectorAll('#workout-list .exercise .sets').length,
        clocks: aside ? aside.querySelectorAll('.aside-clock, .aside-rest').length : 0
      },
      columns: { routines: columns('.routines'), history: columns('.history'), workout: columns('#screen-workout .wrap') }
    },
    rects: { cancel: rect('#btn-cancel'), finish: rect('#btn-finish'), confirm: rect('.confirm-panel') },
    viewport: { sw: document.documentElement.scrollWidth, iw: window.innerWidth }
  };
})()`;

async function read(session) {
  return evaluate(session.cdp, READ);
}

async function click(session, selector, index) {
  const ok = await evaluate(session.cdp, `(() => {
    const nodes = document.querySelectorAll(${JSON.stringify(selector)});
    const node = nodes[${index || 0}];
    if (!node) return false;
    node.click();
    return true;
  })()`);
  if (!ok) throw new Error('elemento não encontrado: ' + selector + '[' + (index || 0) + ']');
}

async function clickInside(session, blockIdx, exIdx, rowIdx, selector) {
  const ok = await evaluate(session.cdp, `(() => {
    const block = document.querySelectorAll('#workout-list .block')[${blockIdx}];
    if (!block) return false;
    const exercise = block.querySelectorAll('.exercise')[${exIdx}];
    if (!exercise) return false;
    const row = exercise.querySelectorAll('.set-row:not(.set-head)')[${rowIdx}];
    if (!row) return false;
    const node = row.querySelector(${JSON.stringify(selector)});
    if (!node) return false;
    node.click();
    return true;
  })()`);
  if (!ok) throw new Error('elemento não encontrado: block ' + blockIdx + ' ex ' + exIdx + ' row ' + rowIdx + ' ' + selector);
}

async function fillSet(session, blockIdx, exIdx, rowIdx, field, value) {
  const inputIdx = { kg: 0, reps: 1, rir: 2 }[field];
  const ok = await evaluate(session.cdp, `(() => {
    const block = document.querySelectorAll('#workout-list .block')[${blockIdx}];
    if (!block) return false;
    const exercise = block.querySelectorAll('.exercise')[${exIdx}];
    if (!exercise) return false;
    const row = exercise.querySelectorAll('.set-row:not(.set-head)')[${rowIdx}];
    if (!row) return false;
    const input = row.querySelectorAll('input')[${inputIdx}];
    if (!input) return false;
    input.value = ${JSON.stringify(String(value))};
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error('input não encontrado: ' + field);
}

async function clickSet(session, blockIdx, exIdx, rowIdx) {
  await clickInside(session, blockIdx, exIdx, rowIdx, '.set-check');
}

async function fillCardio(session, index, field, value) {
  const ok = await evaluate(session.cdp, `(() => {
    const card = document.querySelectorAll('#workout-list .cardio')[${index}];
    if (!card) return false;
    const inputs = card.querySelectorAll('input');
    const input = inputs[${field === 'minutes' ? 0 : 1}];
    if (!input) return false;
    input.value = ${JSON.stringify(String(value))};
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error('cardio não encontrado: ' + index);
}

async function clickCardio(session, index) {
  const ok = await evaluate(session.cdp, `(() => {
    const card = document.querySelectorAll('#workout-list .cardio')[${index}];
    if (!card) return false;
    const button = card.querySelector('.btn-primary');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  if (!ok) throw new Error('botão do cardio não encontrado: ' + index);
}

async function openRoutine(session, namePart) {
  const ok = await evaluate(session.cdp, `(() => {
    const cards = Array.from(document.querySelectorAll('.routine-card'));
    const card = cards.find((c) => {
      const h = c.querySelector('h2');
      return h && h.textContent.indexOf(${JSON.stringify(namePart)}) >= 0;
    });
    if (!card) return false;
    card.click();
    return true;
  })()`);
  if (!ok) throw new Error('rotina não encontrada: ' + namePart);
  await waitFor(session.cdp,
    "document.body.dataset.screen === 'screen-workout' && " +
    "(document.querySelectorAll('#workout-list .block').length > 0 || !!document.querySelector('#workout-list .empty'))", 20000);
  await sleep(250);
}

async function backToRoutines(session) {
  await click(session, '#btn-back');
  await waitFor(session.cdp, "document.body.dataset.screen === 'screen-routines'", 15000);
  await sleep(150);
}

async function openCancelSheet(session) {
  await click(session, '#btn-cancel');
  await waitFor(session.cdp, "!document.querySelector('#cancel-sheet').hidden", 8000);
}

async function pickLang(session, code) {
  await click(session, '#screen-routines [data-lang-toggle]');
  await waitFor(session.cdp, "!!document.querySelector('.lang-popover')", 8000);
  const ok = await evaluate(session.cdp, `(() => {
    const item = document.querySelector('.lang-popover [data-lang-code=${JSON.stringify(code)}]');
    if (!item) return false;
    item.click();
    return true;
  })()`);
  if (!ok) throw new Error('idioma não encontrado no popover: ' + code);
  await waitFor(session.cdp, "!document.querySelector('.lang-popover')", 8000);
  await sleep(200);
}

async function reload(session, waitExpr) {
  await session.cdp.send('Page.reload');
  await waitFor(session.cdp, "document.readyState === 'complete'", 20000);
  if (waitExpr) await waitFor(session.cdp, waitExpr, 20000);
}

const postLogs = (list) => isPost(list, '/api/v2/workoutlog/');
const LOG_PATH = /^\/api\/v2\/workoutlog\/[^/]+\/$/;
const SESSION_PATH = /^\/api\/v2\/workoutsession\/[^/]+\/$/;
const patchLogs = (list) => isPatch(list, LOG_PATH);

async function waitPostLogs(n) {
  await until(async () => postLogs(await entries()).length >= n, 12000, n + ' POSTs de workoutlog');
}

async function waitPatchLogs(n) {
  await until(async () => patchLogs(await entries()).length >= n, 12000, n + ' PATCHes de workoutlog');
}

async function lastPatchBody(index) {
  const list = patchLogs(await entries());
  return list[index] ? list[index].body : null;
}

/* Rascunhos do dono da aba (ownerKey calculado como no app). */
async function drafts(session) {
  return evaluate(session.cdp, `(async () => {
    const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
    const owner = (new URLSearchParams(location.search).get('api') || location.origin)
      .replace(/\\/+$/, '') + '::' + auth.user.username;
    return await window.TreinoDB.listDrafts(owner);
  })()`);
}

async function draftForRoutine(session, routineId) {
  const list = await drafts(session);
  return list.find((draft) => Number(draft.routineId) === Number(routineId)) || null;
}

/* Dono do armazenamento da aba (mesma conta que o app usa no ownerKey). */
async function ownerOf(session) {
  return evaluate(session.cdp, `(new URLSearchParams(location.search).get('api') || location.origin)
    .replace(/\\/+$/, '') + '::' + JSON.parse(localStorage.getItem('treino.auth.v1')).user.username`);
}

const OFFLINE_PANEL = `(() => {
  const p = document.querySelector('#offline-panel');
  const b = document.querySelector('#offline-prepare');
  if (!p || !b) return null;
  return {
    hidden: p.hidden,
    state: p.dataset.state || '',
    status: document.querySelector('#offline-status').textContent.trim(),
    title: document.querySelector('.offline-title').textContent.trim(),
    button: b.textContent.trim(),
    disabled: b.disabled
  };
})()`;

async function offlinePanel(session) {
  return evaluate(session.cdp, OFFLINE_PANEL);
}

/* Cópias preparadas do dono do armazenamento, resumidas. */
async function preparedWorkouts(session) {
  return evaluate(session.cdp, `(async () => {
    const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
    const owner = (new URLSearchParams(location.search).get('api') || location.origin)
      .replace(/\\/+$/, '') + '::' + auth.user.username;
    const rows = await window.TreinoDB.listWorkouts(owner);
    return rows.map((row) => ({
      routineId: row.routineId,
      rest: !!row.rest,
      blocks: Array.isArray(row.blocks) ? row.blocks.length : 0,
      dayId: row.dayId,
      iteration: row.iteration,
      date: row.date,
      preparedAt: row.preparedAt
    })).sort((a, b) => a.routineId - b.routineId);
  })()`);
}

async function preparedAt(session, owner, routineId) {
  return evaluate(session.cdp,
    `window.TreinoDB.getWorkout(${JSON.stringify(owner + '|' + routineId)})
      .then((row) => (row ? row.preparedAt : null))`);
}

async function syncLabel(session) {
  return evaluate(session.cdp, `(() => {
    const box = document.querySelector('#sync-status');
    if (!box || box.hidden) return null;
    return {
      label: document.querySelector('#sync-label').textContent.trim(),
      retry: !document.querySelector('#sync-retry').hidden,
      cls: box.className
    };
  })()`);
}

async function goOffline(session) {
  await session.cdp.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
}

async function goOnline(session) {
  await session.cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
  });
}

async function rowInfo(session, rowIdx) {
  const r = await read(session);
  const row = r.blocks[0].exercises[0].rows[rowIdx];
  return row || null;
}

async function pendingEntries(draft) {
  if (!draft || !draft.sets) return [];
  const list = [];
  Object.keys(draft.sets).forEach((key) => {
    const item = draft.sets[key];
    if (!item) return;
    if (item.minutes || item.distance) {
      ['minutes', 'distance'].forEach((part) => {
        const entry = item[part];
        if (entry && (entry.deleted || !entry.serverKnown || entry.syncedRevision < entry.revision)) {
          list.push({ key: key, part: part, entry: entry });
        }
      });
    } else if (item.deleted || !item.serverKnown || item.syncedRevision < item.revision) {
      list.push({ key: key, part: null, entry: item });
    }
  });
  return list;
}

/* A API precisa morrer e voltar dentro de um cenário para simular um cold
 * start sem rede. O servidor é de main(), então o handle vive aqui. */
let mockHandle = null;

async function stopMock() {
  const server = mockHandle;
  mockHandle = null;
  if (!server) return;
  await new Promise((resolve) => {
    server.close(() => resolve());
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  });
}

async function startMock() {
  const started = await mock.start(MOCK_PORT);
  mockHandle = started.server;
}

/* Mesmo shim de relógio do tests/lib.js (lá ele não é exportado). */
function clockShim(isoDate) {
  const fixed = new Date(isoDate + 'T10:00:00Z').getTime();
  return `(function(){
    var R = Date;
    var BASE = ${fixed};
    var REAL_START = R.now();
    function now(){ return BASE + (R.now() - REAL_START); }
    function D(a,b,c,d,e,f,g){
      if (!(this instanceof D)) return new R(now()).toString();
      if (arguments.length === 0) return new R(now());
      if (arguments.length === 1) return new R(a);
      return new R(a,b,c,d||0,e||0,f||0,g||0);
    }
    D.prototype = R.prototype;
    D.now = now;
    D.parse = R.parse;
    D.UTC = R.UTC;
    window.Date = D;
    window.confirm = function(){ return true; };
  })();`;
}

/* Cold start real: NÃO limpa localStorage/IndexedDB — simula reabrir o app
 * no aparelho depois de já ter usado logado. */
async function openCold(isoDate) {
  const target = await (await fetch('http://127.0.0.1:' + CDP_PORT + '/json/new?' +
    encodeURIComponent('about:blank'), { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Sao_Paulo' });
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: clockShim(isoDate || '2026-10-23') });
  await cdp.send('Page.navigate', { url: APP_URL + '?api=' + encodeURIComponent(API_BASE) });
  await waitFor(cdp, "document.readyState === 'complete'", 20000);
  return { cdp: cdp, targetId: target.id, ws: ws };
}

/* Plano adaptativo: leituras e ações usadas por C32–C34. */

/* Mesmo formato de data do painel (weekday curto, dia, mês curto). */
function planDateLabel(iso, locale) {
  return new Intl.DateTimeFormat(locale || 'pt-BR', {
    weekday: 'short', day: '2-digit', month: 'short'
  }).format(new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));
}

/* Plano salvo no IndexedDB para um dono (padrão: o dono da aba). */
async function planRecord(session, owner) {
  return evaluate(session.cdp, `(async () => {
    const key = ${JSON.stringify(owner || '')} || (new URLSearchParams(location.search).get('api') || location.origin)
      .replace(/\\/+$/, '') + '::' + JSON.parse(localStorage.getItem('treino.auth.v1')).user.username;
    const record = await window.TreinoDB.getPlan(key);
    return { owner: key, record: record || null };
  })()`);
}

async function planDashboard(session) {
  return evaluate(session.cdp, `(() => {
    const q = (sel) => document.querySelector(sel);
    const txt = (sel) => { const n = q(sel); return n ? n.textContent.replace(/\\s+/g, ' ').trim() : null; };
    const kind = q('.plan-next .plan-kind');
    const metaList = q('.plan-next .plan-meta');
    const warmNode = q('.plan-next .plan-warmup');
    const warmText = (sel) => {
      const n = warmNode ? warmNode.querySelector(sel) : null;
      return n ? n.textContent.replace(/\\s+/g, ' ').trim() : null;
    };
    return {
      visible: !!q('#plan-dashboard') && !q('#plan-dashboard').hidden,
      title: txt('#plan-dashboard-title'),
      phaseHidden: q('#plan-phase') ? q('#plan-phase').hidden : null,
      settingsHidden: q('#plan-settings') ? q('#plan-settings').hidden : null,
      nextDate: txt('.plan-next .plan-date'),
      kind: kind ? kind.textContent.trim() : null,
      routine: txt('.plan-routine'),
      meta: metaList ? Array.from(metaList.querySelectorAll('li')).map((li) => li.textContent.replace(/\\s+/g, ' ').trim()) : [],
      warmup: warmNode ? {
        variant: warmNode.getAttribute('data-variant'),
        title: warmText('.plan-label'),
        easy: warmText('.plan-warmup-easy'),
        why: warmText('.plan-warmup-why'),
        items: Array.from(warmNode.querySelectorAll('.plan-warmup-list li')).map((li) => li.textContent.replace(/\\s+/g, ' ').trim()),
        note: warmText('.plan-hint')
      } : null,
      start: txt('#plan-start'),
      startVisible: !!q('#plan-start'),
      upcoming: Array.from(document.querySelectorAll('.plan-upcoming li')).map((li) => {
        const date = li.querySelector('.plan-upcoming-date');
        return (date ? date.textContent : li.textContent).replace(/\\s+/g, ' ').trim();
      }),
      optionalRows: document.querySelectorAll('.plan-upcoming .plan-kind-optional').length,
      preSleep: q('#plan-pre-sleep') ? q('#plan-pre-sleep').value : null,
      preEnergy: q('#plan-pre-energy') ? q('#plan-pre-energy').value : null,
      setup: txt('.plan-note'),
      sheets: document.querySelectorAll('#plan-config-sheet').length
    };
  })()`);
}

async function planAgenda(session) {
  return evaluate(session.cdp, `(() => {
    const txt = (node) => node ? node.textContent.replace(/\\s+/g, ' ').trim() : null;
    const wrap = document.querySelector('.plan-agenda-wrap');
    const rows = Array.from(document.querySelectorAll('.plan-agenda-day'));
    return {
      role: wrap ? wrap.getAttribute('role') : null,
      ariaLabel: wrap ? wrap.getAttribute('aria-label') : null,
      label: txt(document.querySelector('.plan-agenda-wrap .plan-label')),
      rows: rows.map((row) => {
        const date = row.querySelector('.plan-agenda-date');
        return {
          date: row.getAttribute('data-date'),
          datetime: date ? date.getAttribute('datetime') : null,
          dateText: txt(date),
          recovery: txt(row.querySelector('.plan-agenda-recovery')),
          items: Array.from(row.querySelectorAll('.plan-agenda-item')).map((item) => ({
            kind: txt(item.querySelector('.plan-kind')),
            routine: txt(item.querySelector('.plan-agenda-routine')),
            time: txt(item.querySelector('.plan-agenda-time'))
          }))
        };
      }),
      upcomingLabel: txt(document.querySelector('.plan-upcoming-wrap .plan-label')),
      upcomingRows: document.querySelectorAll('.plan-upcoming li').length
    };
  })()`);
}

async function planConfigSheet(session) {
  return evaluate(session.cdp, `(() => {
    const q = (sel) => document.querySelector(sel);
    const sheet = q('#plan-config-sheet');
    return {
      hidden: sheet ? sheet.hidden : null,
      count: document.querySelectorAll('#plan-config-sheet').length,
      title: q('#plan-config-title') ? q('#plan-config-title').textContent.trim() : null,
      baseOptions: q('#plan-base-routine') ? q('#plan-base-routine').options.length : -1,
      optOptions: q('#plan-optional-routine') ? q('#plan-optional-routine').options.length : -1,
      base: q('#plan-base-routine') ? q('#plan-base-routine').value : null,
      opt: q('#plan-optional-routine') ? q('#plan-optional-routine').value : null,
      baseWeekday: q('#plan-base-weekday') ? q('#plan-base-weekday').value : null,
      optWeekday: q('#plan-optional-weekday') ? q('#plan-optional-weekday').value : null,
      start: q('#plan-start-time') ? q('#plan-start-time').value : null,
      end: q('#plan-end-time') ? q('#plan-end-time').value : null,
      error: q('#plan-config-error') && !q('#plan-config-error').hidden ? q('#plan-config-error').textContent.trim() : null,
      focused: document.activeElement ? document.activeElement.id : null
    };
  })()`);
}

async function setPlanConfig(session, values) {
  await evaluate(session.cdp, `(() => {
    const v = ${JSON.stringify(values || {})};
    const set = (sel, val) => {
      const n = document.querySelector(sel);
      if (!n) return;
      n.value = String(val);
      n.dispatchEvent(new Event('change', { bubbles: true }));
    };
    if (v.base !== undefined) set('#plan-base-routine', v.base);
    if (v.opt !== undefined) set('#plan-optional-routine', v.opt);
    if (v.baseWeekday !== undefined) set('#plan-base-weekday', v.baseWeekday);
    if (v.optWeekday !== undefined) set('#plan-optional-weekday', v.optWeekday);
    if (v.start !== undefined) set('#plan-start-time', v.start);
    if (v.end !== undefined) set('#plan-end-time', v.end);
    const btn = document.querySelector('#plan-config-save');
    if (btn) btn.click();
    return 1;
  })()`);
}

async function setPlanPre(session, sleepValue, energy) {
  await evaluate(session.cdp, `(() => {
    const set = (sel, val) => {
      const n = document.querySelector(sel);
      if (!n) throw new Error('sem ' + sel);
      n.value = val;
      n.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set('#plan-pre-sleep', ${JSON.stringify(sleepValue)});
    set('#plan-pre-energy', ${JSON.stringify(energy)});
    return 1;
  })()`);
}

async function planSummary(session) {
  return evaluate(session.cdp, `(() => {
    const q = (sel) => document.querySelector(sel);
    const txt = (sel) => { const n = q(sel); return n ? n.textContent.replace(/\\s+/g, ' ').trim() : null; };
    return {
      visible: !q('#screen-summary').hidden,
      planVisible: !q('#summary-plan').hidden,
      adaptation: txt('#summary-adaptation'),
      effort: q('#summary-effort') ? q('#summary-effort').value : null,
      mood: q('#summary-mood') ? q('#summary-mood').value : null,
      clearVisible: q('#summary-clear-checkins') ? !q('#summary-clear-checkins').hidden : null
    };
  })()`);
}

async function finishWorkout(session) {
  await waitFor(session.cdp, "!document.querySelector('#btn-finish').disabled", 20000);
  await evaluate(session.cdp, 'window.confirm = function () { return true; }; 1');
  await click(session, '#btn-finish');
  try {
    await waitFor(session.cdp, "!document.querySelector('#screen-summary').hidden", 25000);
  } catch (err) {
    const dump = await evaluate(session.cdp, `(() => ({
      screen: document.body.dataset.screen,
      finishDisabled: document.querySelector('#btn-finish').disabled,
      summaryHidden: document.querySelector('#screen-summary').hidden,
      toast: document.querySelector('#toast').hidden ? null : document.querySelector('#toast').textContent.trim()
    }))()`);
    throw new Error('resumo não abriu após concluir: ' + JSON.stringify(dump));
  }
}

/* Inicia a rotina do painel e só devolve quando a lista de séries renderizou
 * (ou a tela mostrou um estado vazio/descanso). */
async function startPlanWorkout(session) {
  await click(session, '#plan-start');
  await waitFor(session.cdp,
    "document.body.dataset.screen === 'screen-workout' && " +
    "(document.querySelectorAll('#workout-list .block').length > 0 || " +
    "!!document.querySelector('#workout-list .empty'))", 20000);
  await sleep(250);
}

// ---------------------------------------------------------------- cenários

async function c0Login() {
  console.log('\n== C0 — login (allauth headless) ==');
  await resetMock();
  const s = await openSession({ auth: false });
  try {
    let r = await read(s);
    checkEq('C0 tela de login', r.screen, 'screen-login');

    await click(s, '#login-submit');
    await waitFor(s.cdp, "!document.querySelector('#login-error').hidden", 8000);
    r = await read(s);
    checkEq('C0 validação local', r.login.error, 'Preencha usuário e senha.');

    await evaluate(s.cdp, "document.querySelector('#login-user').value = 'teste'; document.querySelector('#login-pass').value = 'errada'; 1");
    await click(s, '#login-submit');
    await until(async () => {
      const st = await read(s);
      return st.login.error === 'Usuário ou senha inválidos.' && !st.screen.includes('routines');
    }, 12000, 'mensagem de credencial inválida');
    r = await read(s);
    checkEq('C0 credencial inválida', r.login.error, 'Usuário ou senha inválidos.');

    await evaluate(s.cdp, "document.querySelector('#login-user').value = 'teste'; document.querySelector('#login-pass').value = 'segredo'; 1");
    await click(s, '#login-submit');
    await waitFor(s.cdp, "document.querySelectorAll('.routine-card').length === 3", 20000);
    r = await read(s);
    checkEq('C0 entra nas rotinas', r.screen, 'screen-routines');
    checkEq('C0 nome do usuário', await evaluate(s.cdp, "document.querySelector('#user-name').textContent.trim()"), 'teste');
    checkEq('C0 três rotinas', r.routines.length, 3);
    check('C0 sem template', r.routines.every((name) => name.indexOf('Template') < 0), r.routines);

    const stored = await evaluate(s.cdp, "localStorage.getItem('treino.auth.v1')");
    check('C0 sessão salva', !!stored && JSON.parse(stored).access.length > 0);

    const list = await entries();
    const posts = isPost(list, '/allauth/app/v1/auth/login');
    checkEq('C0 POST de login', posts.length, 2);
    checkEq('C0 login com usuário teste', posts[posts.length - 1].body.username, 'teste');

    const routineGets = list.filter((e) => e.method === 'GET' && plainPath(e) === '/api/v2/routine/' &&
      e.path.indexOf('is_template=false') >= 0);
    check('C0 filtro de templates na API', routineGets.length > 0);
  } finally {
    await close(s);
  }
}

async function c0ApiAllowlist() {
  console.log('\n== C0b — allowlist de ?api= ==');
  await resetMock();
  const s = await openSession({ auth: false, apiBase: 'https://evil.tld' });
  try {
    await evaluate(s.cdp, "document.querySelector('#login-user').value = 'teste'; document.querySelector('#login-pass').value = 'segredo'; 1");
    await click(s, '#login-submit');
    await until(async () => {
      const st = await read(s);
      return st.login.errorHidden === false && !!st.login.error;
    }, 12000, 'erro de login com origem rejeitada');
    const r = await read(s);
    checkIncludes('C0b ?api= externo ignorado (fallback same-origin)', r.login.error, 'erro 404');
    checkEq('C0b continua na tela de login', r.screen, 'screen-login');
    checkEq('C0b nenhum POST no mock da API', isPost(await entries(), '/allauth/app/v1/auth/login').length, 0);
  } finally {
    await close(s);
  }
}

async function c1ForcaIteracao1() {
  console.log('\n== C1 — rotina Força, iteração 1 (dia 2026-10-23) ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    let r = await read(s);

    checkEq('C1 três blocos', r.blocks.length, 3);
    checkEq('C1 nome do primeiro exercício', r.blocks[0].exercises[0].name, 'Supino reto');
    checkEq('C1 3 séries de supino', r.blocks[0].exercises[0].rows.length, 3);
    checkEq('C1 kg prescrito', r.blocks[0].exercises[0].rows[0].kg, '50');
    checkEq('C1 reps prescritas', r.blocks[0].exercises[0].rows[0].reps, '8');
    checkEq('C1 RIR prescrito', r.blocks[0].exercises[0].rows[0].rir, '2');
    checkEq('C1 chip do esquema', r.blocks[0].exercises[0].chips[0], '3 × 8');
    checkEq('C1 kicker ausente sem comentário', r.blocks[0].kicker, null);
    checkEq('C1 título do bloco', r.blocks[0].title, 'Supino reto');
    checkEq('C1 superset com 2 exercícios', r.blocks[1].meta, '2 exercícios');
    checkEq('C1 progresso inicial', r.progress, '0/8 séries');
    checkEq('C1 tools visível', r.toolsHidden, false);
    checkEq('C1 botão cancelar traduzido', r.cancelText, 'Cancelar treino');
    check('C1 cronômetro visível', r.timer.hidden === false && !!r.timer.text, r.timer);

    await sleep(2200);
    const t2 = await read(s);
    check('C1 cronômetro avança', t2.timer.text !== r.timer.text, { antes: r.timer.text, depois: t2.timer.text });

    await openCancelSheet(s);
    r = await read(s);
    check('C1 sheet abre', r.sheet.visible === true);
    checkEq('C1 título do sheet', r.sheet.title, 'Cancelar treino?');
    checkEq('C1 corpo do sheet', r.sheet.body, 'Os registros desta sessão serão apagados.');
    checkEq('C1 dispensar', r.sheet.dismiss, 'Voltar');
    checkEq('C1 confirmar', r.sheet.confirm, 'Cancelar treino');

    await evaluate(s.cdp, "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1");
    await waitFor(s.cdp, "document.querySelector('#cancel-sheet').hidden", 8000);
    r = await read(s);
    check('C1 Escape fecha e preserva treino', !r.sheet.visible && r.blocks.length === 3);

    await clickSet(s, 0, 0, 0);
    await waitPostLogs(1);
    let list = await entries();
    let body = postLogs(list)[0].body;
    let state = await mockState();
    checkEq('C1 sessão criada no servidor', state.sessions.length, 1);
    check('C1 sessão com UUID', !!state.sessions[0] && isUuid(state.sessions[0].id), state.sessions);
    check('C1 registro com UUID', isUuid(body.id) && !!state.logs[0] && body.id === state.logs[0].id, {
      post: body.id, servidor: state.logs.map((l) => l.id)
    });
    checkEq('C1 POST iteration', body.iteration, 1);
    checkEq('C1 POST peso', body.weight, 50);
    checkEq('C1 POST reps', body.repetitions, 8);
    checkEq('C1 POST RIR', body.rir, 2);
    checkEq('C1 POST descanso', body.rest, 40);
    checkEq('C1 POST slot_entry', body.slot_entry, 500);
    checkEq('C1 POST exercício', body.exercise, 10);
    checkEq('C1 POST sessão', body.session, state.sessions[0].id);
    check('C1 POST referencia a sessão UUID', isUuid(body.session), body.session);
    checkEq('C1 POST data local', body.date, '2026-10-23');
    checkEq('C1 POST target de reps', body.repetitions_target, 8);

    r = await read(s);
    checkEq('C1 progresso após 1 série', r.progress, '1/8 séries');
    check('C1 linha marcada', r.blocks[0].exercises[0].rows[0].done === true);
    check('C1 barra de descanso visível', r.rest.hidden === false, r.rest);
    checkEq('C1 descanso 0:40', r.rest.time, '0:40');
    checkEq('C1 rótulo descanso', r.rest.label, 'Descanso');

    await sleep(2300);
    r = await read(s);
    const restSeconds = Number(r.rest.time.split(':')[0]) * 60 + Number(r.rest.time.split(':')[1]);
    check('C1 descanso regressivo', r.rest.time !== '0:40' && restSeconds < 40 && restSeconds > 30, r.rest.time);

    await click(s, '#rest-skip');
    await waitFor(s.cdp, "document.querySelector('#rest-bar').hidden", 8000);
    check('C1 pular descanso', (await read(s)).rest.hidden === true);

    await fillSet(s, 0, 0, 0, 'kg', '55');
    await waitPatchLogs(1);
    body = await lastPatchBody(0);
    checkEq('C1 PATCH de carga', body.weight, 55);
    checkEq('C1 PATCH unidade da carga', body.weight_unit, 1);
    checkEq('C1 PATCH estado completo: reps', body.repetitions, 8);
    checkEq('C1 PATCH estado completo: RIR', body.rir, 2);
    checkEq('C1 PATCH estado completo: target de RIR', body.rir_target, 2);
    checkEq('C1 PATCH estado completo: campos', Object.keys(body).sort().join(','),
      'repetitions,rir,rir_target,weight,weight_unit');

    await fillSet(s, 0, 0, 0, 'reps', '7');
    await waitPatchLogs(2);
    body = await lastPatchBody(1);
    checkEq('C1 PATCH de reps', body.repetitions, 7);
    checkEq('C1 PATCH de reps mantém a carga', body.weight, 55);
    checkEq('C1 PATCH de reps mantém o RIR', body.rir, 2);

    await fillSet(s, 0, 0, 0, 'rir', '1');
    await waitPatchLogs(3);
    body = await lastPatchBody(2);
    checkEq('C1 PATCH de RIR digitado', body.rir, 1);
    checkEq('C1 PATCH de RIR mantém reps', body.repetitions, 7);
    checkEq('C1 PATCH de RIR mantém carga', body.weight, 55);

    await clickInside(s, 0, 0, 0, '.rir-toggle');
    await waitFor(s.cdp, "!!document.querySelector('.rir-popover')", 8000);
    r = await read(s);
    checkEq('C1 popover com 4 opções', r.popover.length, 4);
    checkIncludes('C1 opção de RIR 3', r.popover.join(' | '), '3 — sobravam 3 repetições (leve)');
    const picked = await evaluate(s.cdp, `(() => {
      const items = Array.from(document.querySelectorAll('.rir-popover .rir-option'));
      const item = items.find((n) => n.textContent.trim().charAt(0) === '3');
      if (!item) return false;
      item.click();
      return true;
    })()`);
    check('C1 opção de RIR clicada', picked === true);
    await waitPatchLogs(4);
    body = await lastPatchBody(3);
    checkEq('C1 PATCH de RIR pelo seletor', body.rir, 3);
    checkEq('C1 PATCH do seletor mantém reps', body.repetitions, 7);
    checkEq('C1 input após seletor', (await read(s)).blocks[0].exercises[0].rows[0].rir, '3');

    await fillSet(s, 0, 0, 0, 'rir', '');
    await waitPatchLogs(5);
    body = await lastPatchBody(4);
    checkEq('C1 RIR vazio volta ao padrão', body.rir, 2);
    checkEq('C1 PATCH do padrão mantém carga', body.weight, 55);
    checkEq('C1 input volta ao padrão', (await read(s)).blocks[0].exercises[0].rows[0].rir, '2');

    r = await read(s);
    const runningTimer = r.exTimers.filter((t) => t.id === '500' && !t.hidden);
    check('C1 cronômetro do exercício visível', runningTimer.length === 1, r.exTimers);

    await clickSet(s, 0, 0, 1);
    await waitPostLogs(2);
    list = await entries();
    body = postLogs(list)[1].body;
    checkEq('C1 segundo POST de série', body.slot_entry, 500);
    checkEq('C1 segundo POST sessão', body.session, state.sessions[0].id);
    r = await read(s);
    checkEq('C1 progresso após 2 séries', r.progress, '2/8 séries');

    await failNext('PATCH', 'workoutlog/', 6);
    await fillSet(s, 0, 0, 0, 'kg', '60');
    await until(async () => patchLogs(await entries()).some((e) => e.body && e.body.weight === 60),
      12000, 'PATCH de carga 60 tentado');
    await click(s, '#btn-finish');
    await waitFor(s.cdp, "!document.querySelector('#screen-summary').hidden", 25000);
    await sleep(300);

    r = await read(s);
    check('C1 tela de resumo', r.summary.visible === true);
    checkIncludes('C1 pendência registrada', r.summary.pendingItems.join(' | '), 'Supino reto — série 1');
    const setsPair = r.summary.pairs.find((p) => p.label === 'Séries');
    checkEq('C1 séries no resumo', setsPair ? setsPair.value : null, '2');
    const pendingPair = r.summary.pairs.find((p) => p.label === 'Pendências');
    check('C1 bloco de pendências', !!pendingPair, r.summary.pairs);

    list = await entries();
    const sessionPatch = isPatch(list, SESSION_PATH);
    checkEq('C1 sem datetime_end enquanto há pendência', sessionPatch.length, 0);
    const pendingDraft = await draftForRoutine(s, 1);
    const pend = await pendingEntries(pendingDraft);
    check('C1 rascunho pendente preservado',
      !!pendingDraft && pendingDraft.closePending === true && pend.some((p) => p.key === '500:0'), {
        closePending: pendingDraft && pendingDraft.closePending,
        pendencias: pend.map((p) => p.key)
      });
    check('C1 rascunho guarda a carga pendente',
      !!pendingDraft && !!pendingDraft.sets['500:0'] && Number(pendingDraft.sets['500:0'].kg) === 60,
      pendingDraft && pendingDraft.sets['500:0']);
  } finally {
    await close(s);
  }
}

async function c2ForcaIteracao2() {
  console.log('\n== C2 — rotina Força, iteração 2 (dia 2026-10-24, retomada) ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-24' });
  try {
    await openRoutine(s, 'Rotina A');
    let r = await read(s);
    checkEq('C2 kg da 2ª iteração', r.blocks[0].exercises[0].rows[0].kg, '51.25');
    checkEq('C2 RIR da 2ª iteração', r.blocks[0].exercises[0].rows[0].rir, '1');

    await clickSet(s, 0, 0, 0);
    await waitPostLogs(1);
    const list = await entries();
    const body = postLogs(list)[0].body;
    checkEq('C2 POST iteration 2', body.iteration, 2);
    checkEq('C2 POST descanso 80s', body.rest, 80);
    checkEq('C2 POST data', body.date, '2026-10-24');

    r = await read(s);
    checkEq('C2 descanso 1:20', r.rest.time, '1:20');
    await click(s, '#rest-skip');
    await waitFor(s.cdp, "document.querySelector('#rest-bar').hidden", 8000);

    await until(async () => {
      const d = await draftForRoutine(s, 1);
      const e = d && d.sets ? d.sets['500:0'] : null;
      return !!(e && e.serverKnown && e.syncedRevision === e.revision);
    }, 8000, 'ack do registro no rascunho');

    const parsed = await draftForRoutine(s, 1);
    const entry = parsed && parsed.sets ? parsed.sets['500:0'] : null;
    check('C2 rascunho salvo no IndexedDB', !!parsed, parsed && parsed.key);
    checkEq('C2 iteration no rascunho', parsed ? parsed.iteration : null, 2);
    checkEq('C2 data no rascunho', parsed ? parsed.date : null, '2026-10-24');
    check('C2 registro com UUID no rascunho', !!entry && isUuid(entry.id), entry && entry.id);
    check('C2 registro sincronizado no rascunho',
      !!entry && entry.serverKnown === true && entry.syncedRevision === entry.revision, entry);

    await evaluate(s.cdp, "localStorage.removeItem('treino.rest.v1'); 1");
    await reload(s, "document.body.dataset.screen === 'screen-routines' && document.querySelectorAll('.routine-card').length === 3");
    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C2 série retomada marcada', r.blocks[0].exercises[0].rows[0].done, true);
    checkEq('C2 demais séries com kg da iteração', r.blocks[0].exercises[0].rows[1].kg, '51.25');
    checkEq('C2 progresso após retomar', r.progress, '1/8 séries');
    checkEq('C2 tools volta visível na retomada', r.toolsHidden, false);
  } finally {
    await close(s);
  }
}

async function c3Cardio() {
  console.log('\n== C3 — rotina Cardio (tempo e distância) ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina B');
    let r = await read(s);
    checkEq('C3 um bloco', r.blocks.length, 1);
    checkEq('C3 meta 10 min', r.blocks[0].meta, '10 min');
    checkEq('C3 tempo pré-preenchido', r.blocks[0].cardio[0].minutes, '10');
    checkEq('C3 distância vazia', r.blocks[0].cardio[0].distance, '');

    await fillCardio(s, 0, 'minutes', '12');
    await fillCardio(s, 0, 'distance', '2.5');
    await clickCardio(s, 0);
    await waitPostLogs(2);

    const posts = postLogs(await entries());
    const state = await mockState();
    const sessionId = state.sessions[0] ? state.sessions[0].id : null;
    check('C3 sessão com UUID', isUuid(sessionId), state.sessions);
    const minutes = posts.find((e) => e.body.repetitions_unit === 4);
    const distance = posts.find((e) => e.body.repetitions_unit === 6);
    check('C3 POST de minutos', !!minutes, posts.map((e) => e.body));
    check('C3 id do POST de minutos', !!minutes && isUuid(minutes.body.id), minutes && minutes.body.id);
    checkEq('C3 minutos', minutes ? minutes.body.repetitions : null, 12);
    checkEq('C3 meta dos minutos', minutes ? minutes.body.repetitions_target : null, 10);
    checkEq('C3 sessão dos minutos', minutes ? minutes.body.session : null, sessionId);
    checkEq('C3 iteration do cardio', minutes ? minutes.body.iteration : null, 3);
    check('C3 POST de distância', !!distance, posts.map((e) => e.body));
    check('C3 id do POST de distância', !!distance && isUuid(distance.body.id), distance && distance.body.id);
    checkEq('C3 distância', distance ? distance.body.repetitions : null, 2.5);
    checkEq('C3 sessão da distância', distance ? distance.body.session : null, sessionId);
    check('C3 logs no servidor com os mesmos ids',
      state.logs.length === 2 && posts.every((e) => state.logs.some((l) => l.id === e.body.id)),
      state.logs.map((l) => l.id));

    r = await read(s);
    check('C3 cartão marcado', r.blocks[0].cardio[0].done === true);

    await fillCardio(s, 0, 'minutes', '15');
    await waitPatchLogs(1);
    const patch = patchLogs(await entries())[0];
    checkEq('C3 PATCH do tempo no log dos minutos', plainPath(patch),
      '/api/v2/workoutlog/' + minutes.body.id + '/');
    checkEq('C3 PATCH repetitions', patch.body.repetitions, 15);

    await fillCardio(s, 0, 'distance', '');
    await until(async () => isDelete(await entries(), /^\/api\/v2\/workoutlog\/[^/]+\/$/).length === 1,
      12000, 'DELETE da distância');
    const dels = isDelete(await entries(), /^\/api\/v2\/workoutlog\/[^/]+\/$/);
    checkEq('C3 um DELETE', dels.length, 1);
    checkEq('C3 distância apagada', plainPath(dels[0]), '/api/v2/workoutlog/' + distance.body.id + '/');
  } finally {
    await close(s);
  }
}

async function c4CancelarCardio() {
  console.log('\n== C4 — cancelar treino de cardio ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina B');
    await fillCardio(s, 0, 'minutes', '12');
    await fillCardio(s, 0, 'distance', '2.5');
    await clickCardio(s, 0);
    await waitPostLogs(2);
    const state = await mockState();
    const sessionId = state.sessions[0] ? state.sessions[0].id : null;
    check('C4 sessão com UUID', isUuid(sessionId), state.sessions);

    await openCancelSheet(s);
    let r = await read(s);
    check('C4 sheet abre no cardio', r.sheet.visible === true);
    await click(s, '#cancel-confirm');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 20000);

    r = await read(s);
    checkEq('C4 volta para rotinas', r.screen, 'screen-routines');
    checkEq('C4 toast de cancelamento', r.toast.text, 'Treino cancelado');
    checkEq('C4 toast visível', r.toast.hidden, false);
    checkEq('C4 tools escondido', r.toolsHidden, true);

    const list = await entries();
    checkEq('C4 nenhum DELETE de log avulso', isDelete(list, LOG_PATH).length, 0);
    const sessionDels = isDelete(list, SESSION_PATH);
    checkEq('C4 DELETE da sessão', sessionDels.length, 1);
    checkEq('C4 sessão apagada', sessionDels.length ? plainPath(sessionDels[0]) : null,
      '/api/v2/workoutsession/' + sessionId + '/');
    checkEq('C4 sem datetime_end', isPatch(list, SESSION_PATH).length, 0);
    const after = await mockState();
    checkEq('C4 servidor cascateou os logs', after.logs.length, 0);
    checkEq('C4 servidor sem sessão', after.sessions.length, 0);
    checkEq('C4 rascunho limpo', (await drafts(s)).length, 0);
  } finally {
    await close(s);
  }
}

async function c5CancelarForca() {
  console.log('\n== C5 — cancelar treino de força (dispensar, backdrop e confirmar) ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await waitPostLogs(1);
    await clickSet(s, 0, 0, 1);
    await waitPostLogs(2);
    const state = await mockState();
    const sessionId = state.sessions[0] ? state.sessions[0].id : null;
    check('C5 sessão com UUID', isUuid(sessionId), state.sessions);

    let r = await read(s);
    checkEq('C5 duas séries registradas', r.progress, '2/8 séries');
    check('C5 descanso ativo', r.rest.hidden === false);

    await openCancelSheet(s);
    await click(s, '#cancel-dismiss');
    await waitFor(s.cdp, "document.querySelector('#cancel-sheet').hidden", 8000);
    r = await read(s);
    check('C5 dispensar mantém o treino', r.blocks.length === 3 && r.progress === '2/8 séries');
    checkEq('C5 sessão preservada', isDelete(await entries(), SESSION_PATH).length, 0);

    await openCancelSheet(s);
    await click(s, '#cancel-sheet');
    await waitFor(s.cdp, "document.querySelector('#cancel-sheet').hidden", 8000);
    r = await read(s);
    check('C5 clique no fundo fecha', !r.sheet.visible && r.blocks.length === 3);

    await openCancelSheet(s);
    await click(s, '#cancel-confirm');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 20000);

    r = await read(s);
    checkEq('C5 volta para rotinas', r.screen, 'screen-routines');
    checkEq('C5 toast', r.toast.text, 'Treino cancelado');
    checkEq('C5 timer parado', r.timer.hidden, true);
    checkEq('C5 descanso parado', r.rest.hidden, true);
    checkEq('C5 tools escondido', r.toolsHidden, true);

    const list = await entries();
    checkEq('C5 nenhum DELETE de log avulso', isDelete(list, LOG_PATH).length, 0);
    const sessionDels = isDelete(list, SESSION_PATH);
    checkEq('C5 DELETE da sessão', sessionDels.length ? plainPath(sessionDels[0]) : null,
      '/api/v2/workoutsession/' + sessionId + '/');
    checkEq('C5 sem datetime_end', isPatch(list, SESSION_PATH).length, 0);
    const after = await mockState();
    checkEq('C5 servidor cascateou os logs', after.logs.length, 0);
    checkEq('C5 servidor sem sessão', after.sessions.length, 0);
    checkEq('C5 rascunho limpo', (await drafts(s)).length, 0);
  } finally {
    await close(s);
  }
}

async function c6Descanso() {
  console.log('\n== C6 — rotina com dia de descanso ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina C');
    const r = await read(s);
    checkIncludes('C6 aviso de descanso', r.empty, 'Hoje é dia de descanso nesta rotina.');
    checkIncludes('C6 detalhe do descanso', r.empty, 'Caminhe e durma bem.');
    checkEq('C6 tools escondido', r.toolsHidden, true);
    checkEq('C6 concluir desabilitado', r.finishDisabled, true);
    checkEq('C6 sem blocos', r.blocks.length, 0);
  } finally {
    await close(s);
  }
}

async function c7Idiomas() {
  console.log('\n== C7 — idiomas (pt, en, es) e persistência ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', lang: 'pt-BR' });
  try {
    let r = await read(s);
    checkEq('C7 pt: sair', r.logout, 'Sair');
    checkEq('C7 pt: seção', r.routinesSection, 'Suas rotinas');

    await pickLang(s, 'en');
    await waitFor(s.cdp, "document.querySelector('#btn-logout').textContent.trim() === 'Sign out'", 12000);
    r = await read(s);
    checkEq('C7 en: sair', r.logout, 'Sign out');
    checkEq('C7 en: seção', r.routinesSection, 'Your routines');
    checkEq('C7 en: botão cancelar', r.cancelText, 'Cancel workout');
    checkEq('C7 en: idioma salvo', r.storedLang, 'en');
    checkEq('C7 en: <html lang>', r.lang, 'en');

    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C7 en: tradução do exercício', r.blocks[0].exercises[0].name, 'Bench Press');
    checkEq('C7 en: fallback em pt', r.blocks[1].exercises[0].name, 'Rosca direta');
    await openCancelSheet(s);
    r = await read(s);
    checkEq('C7 en: título do sheet', r.sheet.title, 'Cancel workout?');
    checkEq('C7 en: corpo do sheet', r.sheet.body, "This session's records will be deleted.");
    checkEq('C7 en: dispensar', r.sheet.dismiss, 'Back');
    await click(s, '#cancel-dismiss');
    await waitFor(s.cdp, "document.querySelector('#cancel-sheet').hidden", 8000);
    await backToRoutines(s);

    await reload(s, "document.body.dataset.screen === 'screen-routines' && document.querySelectorAll('.routine-card').length === 3");
    await waitFor(s.cdp, "document.querySelector('#btn-logout').textContent.trim() === 'Sign out'", 15000);
    r = await read(s);
    checkEq('C7 en persiste após reload', r.logout, 'Sign out');
    checkEq('C7 botão de idioma', r.langButton, 'EN');

    await pickLang(s, 'es');
    await waitFor(s.cdp, "document.querySelector('#btn-logout').textContent.trim() === 'Salir'", 12000);
    r = await read(s);
    checkEq('C7 es: sair', r.logout, 'Salir');
    checkEq('C7 es: seção', r.routinesSection, 'Tus rutinas');
    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C7 es: exercício', r.blocks[0].exercises[0].name, 'Press de banca');
    await openCancelSheet(s);
    r = await read(s);
    checkEq('C7 es: título do sheet', r.sheet.title, '¿Cancelar entrenamiento?');
    await click(s, '#cancel-dismiss');
    await waitFor(s.cdp, "document.querySelector('#cancel-sheet').hidden", 8000);
    await backToRoutines(s);

    await pickLang(s, 'pt-BR');
    await waitFor(s.cdp, "document.querySelector('#btn-logout').textContent.trim() === 'Sair'", 12000);
    r = await read(s);
    checkEq('C7 pt de volta', r.logout, 'Sair');
    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C7 pt: exercício', r.blocks[0].exercises[0].name, 'Supino reto');
    await openCancelSheet(s);
    r = await read(s);
    checkEq('C7 pt: título do sheet', r.sheet.title, 'Cancelar treino?');
    checkEq('C7 pt: dispensar', r.sheet.dismiss, 'Voltar');
  } finally {
    await close(s);
  }
}

async function c8Mobile() {
  console.log('\n== C8 — 360 px sem overflow ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await s.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360, height: 800, deviceScaleFactor: 2, mobile: true
    });
    await reload(s, "document.body.dataset.screen === 'screen-routines' && document.querySelectorAll('.routine-card').length === 3");
    await sleep(200);

    let r = await read(s);
    checkEq('C8 viewport 360', r.viewport.iw, 360);
    check('C8 rotinas sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);

    await openRoutine(s, 'Rotina A');
    r = await read(s);
    check('C8 treino sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);
    check('C8 botão cancelar dentro da tela', r.rects.cancel && r.rects.cancel.left >= 0 && r.rects.cancel.right <= r.viewport.iw, r.rects.cancel);
    check('C8 botão concluir dentro da tela', r.rects.finish && r.rects.finish.left >= 0 && r.rects.finish.right <= r.viewport.iw, r.rects.finish);

    await openCancelSheet(s);
    r = await read(s);
    check('C8 sheet sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);
    check('C8 painel do sheet dentro da tela', r.rects.confirm && r.rects.confirm.left >= 0 && r.rects.confirm.right <= r.viewport.iw,
      r.rects.confirm);

    await click(s, '#cancel-dismiss');
    await waitFor(s.cdp, "document.querySelector('#cancel-sheet').hidden", 8000);
    await s.cdp.send('Emulation.clearDeviceMetricsOverride');
  } finally {
    await close(s);
  }
}

async function c9Menu() {
  console.log('\n== C9 — menu "⋯": abrir, itens, fechar e link ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', lang: 'pt-BR' });
  try {
    let r = await read(s);
    checkEq('C9 padrão desligado', r.extended.active, false);
    checkEq('C9 escolha inicial', r.extended.stored, 'off');
    checkEq('C9 botão do menu visível', r.extended.menuVisible, true);

    await click(s, '#screen-routines [data-menu-toggle]');
    await waitFor(s.cdp, "!!document.querySelector('.menu-popover')", 8000);
    r = await read(s);
    checkEq('C9 menu abre', r.extended.menuOpen, true);
    checkEq('C9 itens do menu', JSON.stringify(r.extended.menuItems), JSON.stringify(['Modo estendido', 'Interface web completa']));
    checkEq('C9 estado do toggle', r.extended.checked, 'false');
    checkEq('C9 sem check quando desligado', r.extended.checkMark, '');
    checkEq('C9 link href', r.extended.link && r.extended.link.href, '/');
    checkEq('C9 link nova aba', r.extended.link && r.extended.link.target, '_blank');
    checkEq('C9 link sem opener', r.extended.link && r.extended.link.rel, 'noopener');

    await evaluate(s.cdp, "document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1");
    await waitFor(s.cdp, "!document.querySelector('.menu-popover')", 8000);
    check('C9 Escape fecha', true);

    await click(s, '#screen-routines [data-menu-toggle]');
    await waitFor(s.cdp, "!!document.querySelector('.menu-popover')", 8000);
    await evaluate(s.cdp, "document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1");
    await waitFor(s.cdp, "!document.querySelector('.menu-popover')", 8000);
    check('C9 clique fora fecha', true);

    await click(s, '#btn-history');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-history'", 12000);
    r = await read(s);
    checkEq('C9 menu também no histórico', r.extended.menuVisible, true);
  } finally {
    await close(s);
  }
}

async function c10Extended() {
  console.log('\n== C10 — modo estendido em 1280 px ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', lang: 'pt-BR' });
  try {
    await s.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await reload(s, "document.body.dataset.screen === 'screen-routines' && document.querySelectorAll('.routine-card').length === 3");
    await sleep(250);

    await click(s, '#screen-routines [data-menu-toggle]');
    await waitFor(s.cdp, "!!document.querySelector('.menu-popover')", 8000);
    await click(s, '.menu-popover [data-menu-extended]');
    await waitFor(s.cdp, "document.body.classList.contains('extended')", 8000);
    await sleep(250);

    let r = await read(s);
    checkEq('C10 liga a classe', r.extended.active, true);
    checkEq('C10 grava a escolha', r.extended.stored, 'on');
    checkEq('C10 popover fecha ao escolher', r.extended.menuOpen, false);
    check('C10 rotinas em 2+ colunas', r.extended.columns.routines >= 2, r.extended.columns);
    check('C10 rotinas sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);

    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C10 treino em duas colunas', r.extended.columns.workout, 2);
    checkEq('C10 coluna lateral visível', r.extended.aside.visible, true);
    check('C10 séries na coluna lateral', r.extended.aside.rows > 0, r.extended.aside);
    check('C10 coluna lateral com cronômetros', r.extended.aside.clocks >= 2, r.extended.aside);
    check('C10 treino sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);

    await reload(s, "document.body.dataset.screen === 'screen-routines' && document.querySelectorAll('.routine-card').length === 3");
    await sleep(250);
    r = await read(s);
    checkEq('C10 modo persiste após reload', r.extended.active, true);
    checkEq('C10 escolha persiste após reload', r.extended.stored, 'on');

    await click(s, '#screen-routines [data-menu-toggle]');
    await waitFor(s.cdp, "!!document.querySelector('.menu-popover')", 8000);
    r = await read(s);
    checkEq('C10 check quando ligado', r.extended.checkMark, '✓');
    checkEq('C10 aria-checked ligado', r.extended.checked, 'true');
    await click(s, '.menu-popover [data-menu-extended]');
    await waitFor(s.cdp, "!document.body.classList.contains('extended')", 8000);
    r = await read(s);
    checkEq('C10 desliga a classe', r.extended.active, false);
    checkEq('C10 grava desligado', r.extended.stored, 'off');

    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C10 sem duas colunas ao desligar', r.extended.columns.workout, 1);
    check('C10 séries de volta ao cartão', r.extended.aside.setsInExercise > 0, r.extended.aside);

    await s.cdp.send('Emulation.clearDeviceMetricsOverride');
  } finally {
    await close(s);
  }
}

async function c11ExtendedMobile() {
  console.log('\n== C11 — modo estendido ligado em 360 px continua mobile ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', lang: 'pt-BR', extended: 'on' });
  try {
    await s.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360, height: 800, deviceScaleFactor: 2, mobile: true
    });
    await reload(s, "document.body.dataset.screen === 'screen-routines' && document.querySelectorAll('.routine-card').length === 3");
    await sleep(250);

    let r = await read(s);
    checkEq('C11 classe ligada', r.extended.active, true);
    checkEq('C11 rotinas em 1 coluna', r.extended.columns.routines, 1);
    check('C11 rotinas sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);
    checkEq('C11 menu oculto no mobile', r.extended.menuVisible, false);

    await openRoutine(s, 'Rotina A');
    r = await read(s);
    checkEq('C11 treino em 1 coluna', r.extended.columns.workout, 1);
    checkEq('C11 coluna lateral oculta', r.extended.aside.hidden, true);
    check('C11 séries dentro do exercício', r.extended.aside.setsInExercise > 0, r.extended.aside);
    check('C11 treino sem overflow', r.viewport.sw <= r.viewport.iw, r.viewport);

    await s.cdp.send('Emulation.clearDeviceMetricsOverride');
  } finally {
    await close(s);
  }
}

async function c12CancelarComFalha() {
  console.log('\n== C12 — cancelar com falha no DELETE da sessão ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await waitPostLogs(1);
    const state = await mockState();
    const sessionId = state.sessions[0] ? state.sessions[0].id : null;
    check('C12 sessão com UUID', isUuid(sessionId), state.sessions);

    await failNext('DELETE', 'workoutsession/', 1, 500);
    await openCancelSheet(s);
    await click(s, '#cancel-confirm');

    await until(async () => isDelete(await entries(), SESSION_PATH).length >= 1,
      12000, 'DELETE da sessão');
    await sleep(1000);

    const list = await entries();
    const dels = isDelete(list, SESSION_PATH);
    checkEq('C12 DELETE da sessão tentado', dels.length >= 1 ? plainPath(dels[0]) : null,
      '/api/v2/workoutsession/' + sessionId + '/');
    checkEq('C12 nenhum DELETE de log avulso', isDelete(list, LOG_PATH).length, 0);

    const r = await read(s);
    const draft = await draftForRoutine(s, 1);

    checkEq('C12 permanece no treino', r.screen, 'screen-workout');
    check('C12 treino ainda renderizado', r.blocks.length === 3 && r.progress === '1/8 séries',
      { blocks: r.blocks.length, progress: r.progress });
    check('C12 rascunho preservado', !!draft, draft);
    checkEq('C12 toast de erro',
      !r.toast.hidden ? r.toast.text : null,
      'Não foi possível apagar todos os registros. O treino foi mantido; tente cancelar novamente.');

    const still = await mockState();
    checkEq('C12 sessão ainda no servidor', still.sessions.length, 1);
    checkEq('C12 log ainda no servidor', still.logs.length, 1);
  } finally {
    await close(s);
  }
}

async function c13EdicaoFalhaPreservaSujeira() {
  console.log('\n== C13 — edição que falha não é esquecida por edição seguinte ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await waitPostLogs(1);

    const state = await mockState();
    const logId = state.logs[0] ? state.logs[0].id : null;
    check('C13 registro com UUID no servidor', isUuid(logId), state.logs);

    await until(async () => {
      const d = await draftForRoutine(s, 1);
      const e = d && d.sets ? d.sets['500:0'] : null;
      return !!(e && e.serverKnown && e.syncedRevision === e.revision);
    }, 8000, 'ack do registro no rascunho');
    const base = (await draftForRoutine(s, 1)).sets['500:0'];
    checkEq('C13 revisão inicial sincronizada', base.syncedRevision, base.revision);

    await failNext('PATCH', 'workoutlog/', 1, 500);
    await fillSet(s, 0, 0, 0, 'kg', '60');
    await until(async () => patchLogs(await entries()).some((e) => e.body && e.body.weight === 60),
      12000, 'PATCH de carga 60');
    await until(async () => {
      const d = await draftForRoutine(s, 1);
      const e = d && d.sets ? d.sets['500:0'] : null;
      return !!(e && Number(e.kg) === 60 && e.syncedRevision < e.revision);
    }, 8000, 'edição pendente no rascunho');

    const afterFail = (await draftForRoutine(s, 1)).sets['500:0'];
    check('C13 rascunho guarda kg digitado', Number(afterFail.kg) === 60, afterFail);
    check('C13 edição pendente marcada',
      afterFail.revision > afterFail.syncedRevision,
      { revision: afterFail.revision, synced: afterFail.syncedRevision });

    await fillSet(s, 0, 0, 0, 'reps', '7');
    await until(async () => patchLogs(await entries())
      .some((e) => e.body && e.body.repetitions === 7), 12000, 'PATCH de reps 7');

    const patches = patchLogs(await entries());
    check('C13 PATCH de reps enviado', patches.some((e) => e.body && e.body.repetitions === 7),
      patches.map((e) => e.body));

    const failedWeightIdx = patches.findIndex((e) => e.body && e.body.weight === 60 &&
      e.body.repetitions !== 7);
    const lateWeight = patches.slice(Math.max(failedWeightIdx, 0))
      .filter((e) => e.body && e.body.weight === 60 && e.body.repetitions === 7);
    check('C13 reenvio reconcilia carga e reps', lateWeight.length >= 1,
      { patches: patches.map((e) => e.body) });
    if (lateWeight.length) {
      checkEq('C13 reenvio com estado completo', Object.keys(lateWeight[0].body).sort().join(','),
        'repetitions,rir,rir_target,weight,weight_unit');
      checkEq('C13 reenvio aponta o log UUID', plainPath(lateWeight[0]),
        '/api/v2/workoutlog/' + logId + '/');
    }

    await until(async () => (await pendingEntries(await draftForRoutine(s, 1))).length === 0,
      12000, 'rascunho sem pendências');

    const settled = await mockState();
    checkEq('C13 nenhum log duplicado', settled.logs.length, 1);
    checkEq('C13 carga reconciliada no servidor', settled.logs[0].weight, 60);
    checkEq('C13 reps reconciliadas no servidor', settled.logs[0].repetitions, 7);

    await click(s, '#btn-finish');
    await waitFor(s.cdp, "!document.querySelector('#screen-summary').hidden", 25000);
    await until(async () => (await drafts(s)).length === 0, 12000, 'rascunho apagado após concluir');

    const r = await read(s);
    check('C13 resumo aberto', r.summary.visible === true);
    checkEq('C13 resumo sem pendências', r.summary.pendingItems.length, 0);
    check('C13 resumo conta a série', r.summary.pairs.some((p) => p.label === 'Séries' && p.value === '1'),
      r.summary.pairs);
    check('C13 sem bloco de pendências no resumo',
      !r.summary.pairs.some((p) => p.label === 'Pendências'), r.summary.pairs);

    const list = await entries();
    const sessionPatches = isPatch(list, SESSION_PATH);
    checkEq('C13 um PATCH de sessão', sessionPatches.length, 1);
    check('C13 datetime_end presente',
      sessionPatches.length === 1 && !!sessionPatches[0].body.datetime_end,
      sessionPatches.length ? sessionPatches[0].body : null);
    checkEq('C13 rascunho apagado', (await drafts(s)).length, 0);
  } finally {
    await close(s);
  }
}

async function c15LocalFirst() {
  console.log('\n== C15 — criação local-first com UUID e retomada ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');

    let st = await mockState();
    check('C15 sessão com UUID', st.sessions.length === 1 && isUuid(st.sessions[0].id), st.sessions);
    check('C15 log com UUID', isUuid(st.logs[0].id), st.logs);
    checkEq('C15 log aponta para a sessão UUID', st.logs[0].session, st.sessions[0].id);

    let ds = await drafts(s);
    checkEq('C15 um rascunho no IndexedDB', ds.length, 1);
    const entry = ds[0] && ds[0].sets ? ds[0].sets['500:0'] : null;
    check('C15 entrada sincronizada no rascunho',
      !!(entry && entry.serverKnown === true && entry.syncedRevision === entry.revision &&
        isUuid(entry.id) && entry.id === st.logs[0].id), entry);
    checkEq('C15 rascunho guarda o id da sessão', ds[0] ? ds[0].sessionId : null, st.sessions[0].id);

    const lbl = await syncLabel(s);
    check('C15 indicador de sync visível', !!lbl, lbl);
    check('C15 indicador sem erro', !!lbl && !/erro/i.test(lbl.label), lbl);

    await reload(s, "document.body.dataset.screen === 'screen-routines' && " +
      "document.querySelectorAll('.routine-card').length === 3");
    await openRoutine(s, 'Rotina A');
    const resumed = await rowInfo(s, 0);
    check('C15 série retomada do IDB após reload',
      !!resumed && resumed.done === true && resumed.kg === '50', resumed);

    st = await mockState();
    check('C15 sem duplicar sessão/log após reload',
      st.sessions.length === 1 && st.logs.length === 1, st);
  } finally {
    await close(s);
  }
}

async function c16EdicaoConverge() {
  console.log('\n== C16 — edição que falha fica pendente e converge sem duplicar ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');
    const st = await mockState();
    const logId = st.logs[0] ? st.logs[0].id : null;
    check('C16 log com UUID', isUuid(logId), st.logs);

    await failNext('PATCH', 'workoutlog/', 2, 500);
    await fillSet(s, 0, 0, 0, 'kg', '60');
    await until(async () => patchLogs(await entries()).length >= 1, 12000, 'PATCH de carga tentado');
    await until(async () => {
      const d = await draftForRoutine(s, 1);
      const e = d && d.sets ? d.sets['500:0'] : null;
      return !!(e && Number(e.kg) === 60 && e.syncedRevision < e.revision);
    }, 8000, 'edição pendente no rascunho');

    const pending = (await draftForRoutine(s, 1)).sets['500:0'];
    check('C16 edição pendente no rascunho',
      Number(pending.kg) === 60 && pending.syncedRevision < pending.revision, pending);
    const lbl = await syncLabel(s);
    check('C16 indicador mostra erro ou pendência',
      !!lbl && (lbl.retry || /pendente|erro/i.test(lbl.label)), lbl);

    await reload(s, "document.body.dataset.screen === 'screen-routines' && " +
      "document.querySelectorAll('.routine-card').length === 3");
    await openRoutine(s, 'Rotina A');
    const after = await rowInfo(s, 0);
    check('C16 kg 60 sobrevive ao reload', !!after && after.done === true && after.kg === '60', after);

    await until(async () => {
      const cur = await mockState();
      return cur.logs.length === 1 && Number(cur.logs[0].weight) === 60 &&
        (await pendingEntries(await draftForRoutine(s, 1))).length === 0;
    }, 20000, 'convergência do kg 60');

    const settled = await mockState();
    check('C16 convergiu sem duplicar', settled.logs.length === 1 && settled.logs[0].id === logId,
      settled.logs);
    checkEq('C16 carga no servidor', settled.logs[0].weight, 60);
    checkEq('C16 rascunho sem pendências',
      (await pendingEntries(await draftForRoutine(s, 1))).length, 0);
    const finalLbl = await syncLabel(s);
    check('C16 indicador volta a sincronizado',
      !!finalLbl && !/erro/i.test(finalLbl.label) && !finalLbl.retry, finalLbl);
  } finally {
    await close(s);
  }
}

async function c17CommitSemResposta() {
  console.log('\n== C17 — commit sem resposta é recuperado por GET, sem duplicata ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, 'primeiro log');

    await failRequest({ method: 'POST', match: 'workoutlog/', count: 1, status: 500, after: true });
    await clickSet(s, 0, 0, 1);
    await until(async () => {
      const cur = await mockState();
      return cur.logs.length === 2 &&
        (await pendingEntries(await draftForRoutine(s, 1))).length === 0;
    }, 20000, 'segundo log convergido');

    const st = await mockState();
    checkEq('C17 exatamente 2 logs (sem duplicata)', st.logs.length, 2);
    const ids = st.logs.map((l) => l.id);
    check('C17 UUIDs distintos', ids[0] !== ids[1] && ids.every(isUuid), ids);

    const draft = await draftForRoutine(s, 1);
    checkEq('C17 rascunho sem pendências após read-back', (await pendingEntries(draft)).length, 0);
    checkEq('C17 rascunho com os dois slots',
      draft && draft.sets ? Object.keys(draft.sets).sort().join(',') : null, '500:0,500:1');
    check('C17 entrada do segundo slot usa o id do servidor',
      !!draft && !!draft.sets['500:1'] && ids.indexOf(draft.sets['500:1'].id) >= 0, draft && draft.sets['500:1']);

    const requests = postLogs(await entries());
    checkEq('C17 dois POSTs tentados', requests.length, 2);
  } finally {
    await close(s);
  }
}

async function c18ConcluirTreino() {
  console.log('\n== C18 — concluir drena a fila, fecha a sessão e apaga o rascunho ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, 'primeiro log');
    await clickSet(s, 0, 0, 1);
    await until(async () => (await mockState()).logs.length === 2, 12000, 'segundo log');

    await click(s, '#btn-finish');
    await waitFor(s.cdp, "!document.querySelector('#screen-summary').hidden", 25000);
    await until(async () => {
      const cur = await mockState();
      return cur.sessions[0] && !!cur.sessions[0].datetime_end && (await drafts(s)).length === 0;
    }, 20000, 'datetime_end e rascunho apagado');

    const st = await mockState();
    check('C18 datetime_end gravado', !!st.sessions[0].datetime_end, st.sessions[0]);
    checkEq('C18 sessão fechada com PATCH', isPatch(await entries(), SESSION_PATH).length, 1);
    checkEq('C18 logs mantidos', st.logs.length, 2);
    checkEq('C18 rascunho apagado após sucesso total', (await drafts(s)).length, 0);

    const r = await read(s);
    check('C18 resumo aberto', r.summary.visible === true);
    checkEq('C18 resumo sem pendências', r.summary.pendingItems.length, 0);
    const setsPair = r.summary.pairs.find((p) => p.label === 'Séries');
    checkEq('C18 séries no resumo', setsPair ? setsPair.value : null, '2');

    await click(s, '#btn-summary-ok');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 10000);
    checkEq('C18 volta para rotinas', (await read(s)).screen, 'screen-routines');
    checkEq('C18 nenhum DELETE de sessão', isDelete(await entries(), SESSION_PATH).length, 0);
  } finally {
    await close(s);
  }
}

async function c19CancelarCascata() {
  console.log('\n== C19 — cancelar apaga a sessão e o servidor cascateia os logs ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');
    const st = await mockState();
    const sessionId = st.sessions[0] ? st.sessions[0].id : null;
    check('C19 sessão com UUID', isUuid(sessionId), st.sessions);

    await openCancelSheet(s);
    await click(s, '#cancel-confirm');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 20000);
    await until(async () => {
      const cur = await mockState();
      return cur.sessions.length === 0 && cur.logs.length === 0;
    }, 12000, 'cascata do DELETE');

    const list = await entries();
    checkEq('C19 nenhum DELETE de log avulso', isDelete(list, LOG_PATH).length, 0);
    const dels = isDelete(list, SESSION_PATH);
    checkEq('C19 um DELETE de sessão', dels.length, 1);
    checkEq('C19 DELETE com o UUID da sessão', dels.length ? plainPath(dels[0]) : null,
      '/api/v2/workoutsession/' + sessionId + '/');
    checkEq('C19 rascunho apagado', (await drafts(s)).length, 0);
    checkEq('C19 volta para rotinas', (await read(s)).screen, 'screen-routines');
  } finally {
    await close(s);
  }
}

async function c20MigracaoLegada() {
  console.log('\n== C20 — migração do rascunho legado em localStorage ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await evaluate(s.cdp, `localStorage.setItem('treino.workout.1', JSON.stringify({
      sessionId: 4242, startedAt: Date.now(), iteration: 1, date: '2026-10-23',
      sets: { '500:0': { logId: 1000, kg: 50, reps: 8, rir: 2 } }, exTimes: {}
    })); 1`);
    await openRoutine(s, 'Rotina A');

    const row = await rowInfo(s, 0);
    check('C20 série legada restaurada', !!row && row.done === true && row.kg === '50', row);

    const ds = await drafts(s);
    const entry = ds[0] && ds[0].sets ? ds[0].sets['500:0'] : null;
    check('C20 rascunho migrado para o IndexedDB',
      !!(ds[0] && String(ds[0].sessionId) === '4242' && entry && String(entry.id) === '1000' && entry.serverKnown),
      ds[0] && { sessionId: ds[0].sessionId, entry: entry });
    checkEq('C20 cópia legada removida após gravar no IDB',
      await evaluate(s.cdp, "localStorage.getItem('treino.workout.1')"), null);
    checkEq('C20 nenhum POST disparado pela migração', postLogs(await entries()).length, 0);

    await openCancelSheet(s);
    await click(s, '#cancel-confirm');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 20000);
    const dels = isDelete(await entries(), SESSION_PATH);
    checkEq('C20 cancel do rascunho migrado usa a sessão legada',
      dels.length ? plainPath(dels[0]) : null, '/api/v2/workoutsession/4242/');
    await until(async () => (await drafts(s)).length === 0, 8000, 'IDB limpo após cancelar');
    checkEq('C20 cancel do rascunho migrado limpa o IDB', (await drafts(s)).length, 0);
  } finally {
    await close(s);
  }
}

async function c21CardioTombstone() {
  console.log('\n== C21 — cardio: UUID por parte e tombstone da distância ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina B');
    await fillCardio(s, 0, 'minutes', '12');
    await fillCardio(s, 0, 'distance', '2.5');
    await clickCardio(s, 0);
    await until(async () => (await mockState()).logs.length === 2, 12000, '2 logs de cardio');

    const st = await mockState();
    check('C21 minutos e distância com UUIDs próprios',
      st.logs.every((l) => isUuid(l.id)) && st.logs[0].id !== st.logs[1].id,
      st.logs.map((l) => [l.id, l.repetitions_unit]));
    checkEq('C21 unidades 4 e 6',
      st.logs.map((l) => l.repetitions_unit).sort().join(','), '4,6');

    const draft = await draftForRoutine(s, 2);
    const cardio = draft && draft.sets ? draft.sets['600:0'] : null;
    check('C21 rascunho guarda as duas partes',
      !!(cardio && cardio.minutes && cardio.distance), cardio);

    await fillCardio(s, 0, 'distance', '');
    await until(async () => (await mockState()).logs.length === 1, 12000, 'DELETE da distância');
    const after = await mockState();
    checkEq('C21 distância apagada no servidor', after.logs[0].repetitions_unit, 4);
    const dels = isDelete(await entries(), LOG_PATH);
    checkEq('C21 um DELETE de log', dels.length, 1);
    checkEq('C21 DELETE do UUID da distância', dels.length ? plainPath(dels[0]) : null,
      '/api/v2/workoutlog/' + cardio.distance.id + '/');

    await until(async () => {
      const d = await draftForRoutine(s, 2);
      const item = d && d.sets ? d.sets['600:0'] : null;
      return !!(item && !item.distance && item.minutes);
    }, 8000, 'tombstone removido do rascunho');
    const cleaned = (await draftForRoutine(s, 2)).sets['600:0'];
    check('C21 tombstone removido após DELETE', !cleaned.distance && !!cleaned.minutes, cleaned);
    checkEq('C21 minutos preservados', cleaned.minutes.value, 12);
  } finally {
    await close(s);
  }
}

async function c22ConcluirOffline() {
  console.log('\n== C22 — concluir offline preserva o rascunho e converge ao voltar ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, 'primeiro log online');
    const st = await mockState();
    const sessionId = st.sessions[0] ? st.sessions[0].id : null;
    check('C22 sessão com UUID', isUuid(sessionId), st.sessions);

    await goOffline(s);
    await clickSet(s, 0, 0, 1);
    const row = await rowInfo(s, 1);
    check('C22 série registrada localmente offline', !!row && row.done === true, row);
    await until(async () => (await draftForRoutine(s, 1)).sets['500:1'] !== undefined,
      8000, 'segunda série no rascunho');

    await click(s, '#btn-finish');
    await waitFor(s.cdp, "!document.querySelector('#screen-summary').hidden", 20000);
    await sleep(400);

    const off = await mockState();
    check('C22 datetime_end NÃO enviado com pendência', !off.sessions[0].datetime_end, off.sessions[0]);
    checkEq('C22 só 1 log no servidor', off.logs.length, 1);
    const preserved = await draftForRoutine(s, 1);
    check('C22 rascunho preservado com closePending',
      !!preserved && preserved.closePending === true, preserved && preserved.closePending);
    check('C22 rascunho ainda com pendência',
      (await pendingEntries(preserved)).length >= 1,
      (await pendingEntries(preserved)).map((p) => p.key));

    const r = await read(s);
    check('C22 resumo aberto', r.summary.visible === true);
    check('C22 resumo lista pendências', r.summary.pendingItems.length >= 1, r.summary.pendingItems);

    await goOnline(s);
    await until(async () => {
      const cur = await mockState();
      return cur.logs.length === 2 && !!cur.sessions[0].datetime_end && (await drafts(s)).length === 0;
    }, 25000, 'convergência pós-reconexão');

    const on = await mockState();
    checkEq('C22 dois logs após reconectar', on.logs.length, 2);
    checkEq('C22 um único datetime_end', isPatch(await entries(), SESSION_PATH).length, 1);
    checkEq('C22 rascunho apagado após convergir', (await drafts(s)).length, 0);
  } finally {
    await close(s);
  }
}

async function c23CancelarFalhaRetry() {
  console.log('\n== C23 — cancelar com falha preserva e o retry cancela ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');
    const st = await mockState();
    const sessionId = st.sessions[0] ? st.sessions[0].id : null;
    check('C23 sessão com UUID', isUuid(sessionId), st.sessions);

    await failNext('DELETE', 'workoutsession/', 1, 500);
    await openCancelSheet(s);
    await click(s, '#cancel-confirm');
    await until(async () => isDelete(await entries(), SESSION_PATH).length >= 1, 12000, 'DELETE tentado');
    await sleep(1000);

    const still = await read(s);
    checkEq('C23 treino mantido após falha', still.screen, 'screen-workout');
    check('C23 toast de erro de cancelamento',
      !still.toast.hidden && still.toast.text.indexOf('Não foi possível apagar todos os registros') === 0,
      still.toast);
    checkEq('C23 rascunho preservado', (await draftForRoutine(s, 1)) !== null, true);

    let cur = await mockState();
    checkEq('C23 sessão ainda no servidor', cur.sessions.length, 1);
    checkEq('C23 log ainda no servidor', cur.logs.length, 1);

    await openCancelSheet(s);
    await click(s, '#cancel-confirm');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 20000);
    await until(async () => {
      const now = await mockState();
      return now.sessions.length === 0 && now.logs.length === 0;
    }, 12000, 'retry cancela');
    cur = await mockState();
    check('C23 retry cancela com cascata', cur.sessions.length === 0 && cur.logs.length === 0, cur);
    checkEq('C23 rascunho apagado no retry', (await drafts(s)).length, 0);
  } finally {
    await close(s);
  }
}

async function c24RecuperacaoOffline() {
  console.log('\n== C24 — cold start offline recupera catálogo e rascunho ==');
  await resetMock();
  let s = await openSession({ date: '2026-10-23' });
  try {
    await waitFor(s.cdp, "document.querySelectorAll('.routine-card').length === 3", 20000);
    checkEq('C24 catálogo gravado por dono', await evaluate(s.cdp,
      "Object.keys(localStorage).filter((k) => k.indexOf('treino.routines.v1.') === 0).length"), 1);

    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');
    const start = await mockState();
    const firstLogId = start.logs[0] ? start.logs[0].id : null;
    check('C24 log criado online com UUID', isUuid(firstLogId), start.logs);

    // Rascunho de uma rotina que NÃO está no catálogo (só metadados do draft).
    await evaluate(s.cdp, `(async () => {
      const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
      const owner = (new URLSearchParams(location.search).get('api') || location.origin).replace(/\\/+$/, '')
        + '::' + auth.user.username;
      await window.TreinoDB.putDraft(owner + '|99|1|1', {
        ownerKey: owner, routineId: 99, routineName: 'Rotina Z — só rascunho',
        dayId: 1, iteration: 1, date: '2026-10-23', revision: 1,
        sessionId: 'sess-z', sessionKnown: true, closePending: false,
        startedAt: Date.now(),
        sets: { '1:0': { id: 'log-z-1', slotEntry: 1, exerciseId: 1, repUnit: 1, name: 'X',
          kg: 10, reps: 8, rir: 2, revision: 1, syncedRevision: 1, serverKnown: true, deleted: false } },
        exTimes: {}, blocks: []
      });
      return true;
    })()`);
    await evaluate(s.cdp, "window.dispatchEvent(new Event('online')); 1");
    await sleep(600);
    await close(s);
    s = null;

    // API morre de vez; cold start sem limpar nada.
    await stopMock();
    s = await openCold('2026-10-23');
    await waitFor(s.cdp, "document.querySelectorAll('.routine-card').length > 0", 20000);
    await sleep(300);
    const names = await evaluate(s.cdp,
      "Array.from(document.querySelectorAll('.routine-card h2')).map((h) => h.textContent.trim())");
    check('C24 catálogo do cache no cold start offline',
      names.length === 4 && names.some((n) => n.indexOf('Rotina A') === 0), names);
    check('C24 rotina só-rascunho aparece (merge)',
      names.some((n) => n === 'Rotina Z — só rascunho'), names);
    const chips = await evaluate(s.cdp,
      "Array.from(document.querySelectorAll('.routine-chip')).map((c) => c.textContent.trim())");
    check('C24 chip de treino em andamento',
      chips.length === 2 && chips[0] === 'Em andamento', chips);

    await openRoutine(s, 'Rotina A');
    const r = await read(s);
    checkEq('C24 blocos renderizados sem rede', r.blocks.length, 3);
    const row = r.blocks[0].exercises[0].rows[0];
    check('C24 série restaurada do rascunho', !!row && row.done === true && row.kg === '50', row);
    check('C24 dia recuperado explícito no toast',
      !!r.toast.text && r.toast.text.indexOf('Sem conexão') === 0 && r.toast.text.indexOf('2026-10-23') > 0,
      r.toast);
    checkEq('C24 progresso offline', r.progress, '1/8 séries');

    await fillSet(s, 0, 0, 0, 'kg', '55');
    await sleep(600);
    const draft = await draftForRoutine(s, 1);
    const entry = draft && draft.sets ? draft.sets['500:0'] : null;
    check('C24 edição offline persistida no IDB',
      !!(entry && Number(entry.kg) === 55 && entry.syncedRevision < entry.revision), entry);

    // API volta: converge com o mesmo UUID, sem duplicar.
    await startMock();
    await evaluate(s.cdp, "window.dispatchEvent(new Event('online')); 1");
    await until(async () => {
      const cur = await mockState();
      return cur.logs.length === 1 && Number(cur.logs[0].weight) === 55;
    }, 20000, 'convergência kg 55');
    const st = await mockState();
    check('C24 convergiu sem duplicar e com o mesmo UUID',
      st.logs.length === 1 && st.logs[0].id === firstLogId && st.sessions.length === 1, st);
  } finally {
    if (s) await close(s);
    if (!mockHandle) await startMock();
  }
}

async function c25ReabrirClosePending() {
  console.log('\n== C25 — reabrir treino concluído offline exige novo finish ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');

    // Offline, edita e conclui: o fechamento fica pendente.
    await goOffline(s);
    await fillSet(s, 0, 0, 0, 'kg', '60');
    await sleep(300);
    await click(s, '#btn-finish');
    await waitFor(s.cdp, "!document.querySelector('#screen-summary').hidden", 20000);
    let draft = await draftForRoutine(s, 1);
    check('C25 finish offline deixa closePending',
      !!draft && draft.closePending === true, draft && draft.closePending);

    await click(s, '#btn-summary-ok');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 10000);

    // Reabrir antes de o fechamento drenar descarta o closePending — mesmo
    // offline, sem depender da API.
    await openRoutine(s, 'Rotina A');
    await until(async () => {
      const cur = await draftForRoutine(s, 1);
      return !!cur && cur.closePending === false;
    }, 8000, 'closePending limpo ao reabrir');
    draft = await draftForRoutine(s, 1);
    check('C25 reabrir limpa closePending',
      !!draft && draft.closePending === false, draft && draft.closePending);
    await goOnline(s);

    // Edição posterior sincroniza, mas não pode fechar nem apagar o rascunho.
    await fillSet(s, 0, 0, 0, 'reps', '7');
    await until(async () => {
      const cur = await mockState();
      return cur.logs.length === 1 && Number(cur.logs[0].weight) === 60 &&
        Number(cur.logs[0].repetitions) === 7;
    }, 20000, 'convergência pós-reabertura');
    await sleep(800);
    const st = await mockState();
    check('C25 sessão NÃO recebeu datetime_end',
      !st.sessions[0] || !st.sessions[0].datetime_end, st.sessions[0]);
    checkEq('C25 rascunho continua no aparelho', (await drafts(s)).length, 1);
    const row = await rowInfo(s, 0);
    check('C25 série continua marcada na tela', !!row && row.done === true && row.reps === '7', row);

    // Finish explícito agora fecha e apaga.
    await click(s, '#btn-finish');
    await waitFor(s.cdp, "!document.querySelector('#screen-summary').hidden", 20000);
    await until(async () => {
      const cur = await mockState();
      return !!cur.sessions[0] && !!cur.sessions[0].datetime_end && (await drafts(s)).length === 0;
    }, 20000, 'finish explícito fecha e apaga');
    const fin = await mockState();
    check('C25 finish explícito fecha sessão e apaga rascunho',
      !!fin.sessions[0] && !!fin.sessions[0].datetime_end && (await drafts(s)).length === 0, fin);
  } finally {
    await close(s);
  }
}

async function c26MultiAba() {
  console.log('\n== C26 — duas abas na mesma rotina sincronizam pelo BroadcastChannel ==');
  await resetMock();
  const a = await openSession({ date: '2026-10-23' });
  let b = null;
  try {
    // Aba relacionada: NÃO limpa storage, então herda auth, catálogo e rascunhos.
    b = await newRelatedSession({
      cdpPort: CDP_PORT,
      appPort: APP_PORT,
      apiBase: API_BASE,
      isoDate: '2026-10-23'
    });
    await waitFor(b.cdp, "document.querySelectorAll('.routine-card').length === 3", 20000);

    await openRoutine(a, 'Rotina A');
    await openRoutine(b, 'Rotina A');

    // Aba A registra a série; a aba B tem que refletir sem reload manual.
    await clickSet(a, 0, 0, 0);
    await until(async () => {
      const row = await rowInfo(b, 0);
      return !!row && row.done === true;
    }, 15000, 'aba B ver a série marcada em A');
    const rowB = await rowInfo(b, 0);
    check('C26 aba B recebe a série marcada em A', !!rowB && rowB.done === true, rowB);
    const toastB = (await read(b)).toast;
    checkIncludes('C26 aba B avisa que o treino mudou em outra aba', toastB && toastB.text, 'outra aba');

    await until(async () => (await mockState()).logs.length === 1, 12000, '1 log no servidor');
    const firstLogId = (await mockState()).logs[0].id;
    check('C26 log criado na aba A tem UUID', isUuid(firstLogId), firstLogId);

    // Aba B edita o kg da mesma série; a aba A tem que refletir.
    await fillSet(b, 0, 0, 0, 'kg', '55');
    await until(async () => {
      const row = await rowInfo(a, 0);
      return !!row && row.kg === '55';
    }, 15000, 'aba A ver o kg editado em B');
    const rowA = await rowInfo(a, 0);
    checkEq('C26 aba A reflete o kg editado na aba B', rowA && rowA.kg, '55');
    const toastA = (await read(a)).toast;
    checkIncludes('C26 aba A avisa que o treino mudou em outra aba', toastA && toastA.text, 'outra aba');

    // As duas abas chamaram queueSync do mesmo rascunho: o servidor não pode
    // ganhar um segundo log nem regredir o kg para o valor antigo.
    await until(async () => {
      const st = await mockState();
      return st.logs.length === 1 && Number(st.logs[0].weight) === 55;
    }, 20000, 'convergência do kg entre as abas');
    await sleep(600);
    const st = await mockState();
    checkEq('C26 servidor guarda 1 log depois do sync das duas abas', st.logs.length, 1);
    check('C26 log mantém o UUID e converge para kg 55',
      !!st.logs[0] && st.logs[0].id === firstLogId && Number(st.logs[0].weight) === 55, st.logs[0]);
    checkEq('C26 servidor guarda 1 sessão', st.sessions.length, 1);
    const draft = await draftForRoutine(a, 1);
    const keys = draft && draft.sets ? Object.keys(draft.sets) : [];
    check('C26 rascunho tem 1 entrada sincronizada',
      keys.length === 1 && draft.sets[keys[0]].serverKnown === true, draft && draft.sets);
  } finally {
    if (b) await close(b);
    await close(a);
  }
}

async function c27RefreshToken() {
  console.log('\n== C27 — refresh de token expirado preserva o treino aberto ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    await clickSet(s, 0, 0, 0);
    await until(async () => {
      const cur = await draftForRoutine(s, 1);
      const entry = cur && cur.sets ? cur.sets['500:0'] : null;
      return !!entry && entry.serverKnown === true && entry.syncedRevision === entry.revision;
    }, 15000, 'série confirmada no servidor');
    const firstLogId = (await mockState()).logs[0].id;

    // Troca só o access por um JWT vencido; refresh/session/user continuam.
    const expired = await evaluate(s.cdp, `(() => {
      const b64 = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, '');
      const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
      auth.access = b64({ alg: 'none', typ: 'JWT' }) + '.' +
        b64({ exp: 1000000000, user_id: 1 }) + '.assinatura';
      localStorage.setItem('treino.auth.v1', JSON.stringify(auth));
      return auth.access;
    })()`);
    check('C27 token salvo fica vencido antes do reload',
      typeof expired === 'string' && expired.split('.').length === 3, expired);

    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    checkEq('C27 rotinas recarregam com token vencido', (await read(s)).routines.length, 3);

    // O reload volta para a lista de rotinas; abrir de novo retoma o rascunho.
    await openRoutine(s, 'Rotina A');

    const refreshes = isPost(await entries(), '/allauth/app/v1/tokens/refresh');
    checkEq('C27 exatamente 1 pedido de refresh', refreshes.length, 1);
    checkEq('C27 refresh usa o refresh token salvo',
      refreshes[0] && refreshes[0].body && refreshes[0].body.refresh_token, 'refresh-token');
    const stored = await evaluate(s.cdp, "JSON.parse(localStorage.getItem('treino.auth.v1')).access");
    checkEq('C27 access salvo vira o token novo', stored, await mockToken());

    const kept = await evaluate(s.cdp, `(() => {
      const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
      return {
        refresh: auth.refresh,
        session: auth.session,
        user: auth.user && auth.user.username
      };
    })()`);
    check('C27 refresh preserva refresh, session e user',
      !!kept && kept.refresh === 'refresh-token' && kept.session === 'session-token' && !!kept.user, kept);

    const draft = await draftForRoutine(s, 1);
    const entry = draft && draft.sets ? draft.sets['500:0'] : null;
    check('C27 rascunho e série sobrevivem ao refresh',
      !!entry && entry.serverKnown === true && entry.syncedRevision === entry.revision &&
      Number(entry.kg) === 50, entry);

    await fillSet(s, 0, 0, 0, 'reps', '7');
    await until(async () => {
      const cur = await mockState();
      return cur.logs.length === 1 && Number(cur.logs[0].weight) === 50 &&
        Number(cur.logs[0].repetitions) === 7;
    }, 20000, 'edição sincroniza depois do refresh');
    const st = await mockState();
    check('C27 edição reusa o mesmo log', st.logs.length === 1 && st.logs[0].id === firstLogId, st.logs);
    checkEq('C27 servidor guarda 1 sessão', st.sessions.length, 1);
    checkEq('C27 edição não pede outro refresh',
      isPost(await entries(), '/allauth/app/v1/tokens/refresh').length, 1);
  } finally {
    await close(s);
  }
}

/* C28–C31 cobrem o modo offline: cópias preparadas das rotinas, transição
 * one-shot de "sincronizado", abertura de treino preparado com a API fora e
 * tradução/largura do painel. */

async function c28OfflinePreparacao() {
  console.log('\n== C28 — painel offline: preparação, registros, dono e falha parcial ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    const owner = await ownerOf(s);

    let p = await offlinePanel(s);
    check('C28 painel offline visível na lista de rotinas', !!p && p.hidden === false, p);
    checkEq('C28 painel começa no estado "none"', p && p.state, 'none', p);
    checkIncludes('C28 texto inicial pede preparação', p && p.status, 'Nada preparado');

    // O clique roda prepareOffline de forma síncrona até o primeiro await, então
    // o estado "preparing" pode ser lido na mesma volta da página.
    const mid = await evaluate(s.cdp, `(() => {
      const b = document.querySelector('#offline-prepare');
      b.click();
      const panel = document.querySelector('#offline-panel');
      return { state: panel.dataset.state || '', disabled: b.disabled };
    })()`);
    check('C28 preparação em andamento mostra "preparing" e desabilita o botão',
      mid && mid.state === 'preparing' && mid.disabled === true, mid);

    await waitFor(s.cdp, "document.querySelector('#offline-panel').dataset.state === 'ready'", 25000);
    p = await offlinePanel(s);
    checkIncludes('C28 ao terminar o painel mostra 3/3', p && p.status, '3/3');

    const rows = await preparedWorkouts(s);
    checkEq('C28 três rotinas preparadas para o dono', rows.length, 3, rows);
    const r1 = rows[0] || {};
    check('C28 força: 3 blocos, dia 11, iteração 1 e data de hoje',
      r1.blocks === 3 && r1.dayId === 11 && r1.iteration === 1 && r1.date === '2026-10-23', r1);
    const r2 = rows[1] || {};
    check('C28 cardio: 1 bloco e não é descanso', r2.blocks === 1 && r2.rest === false, r2);
    const r3 = rows[2] || {};
    check('C28 descanso: registro rest sem blocos', r3.rest === true && r3.blocks === 0, r3);

    const foreign = await evaluate(s.cdp,
      'window.TreinoDB.listWorkouts("http://outro::alguem").then((rs) => rs.length)');
    checkEq('C28 cópias ficam isoladas por dono (API + usuário)', foreign, 0);

    // Falha parcial: a rotina que falha não conta como pronta nem perde a cópia
    // antiga; as demais são substituídas normalmente.
    const before = await preparedAt(s, owner, 2);
    await failNext('GET', 'routine/2/date-sequence-gym', 1);
    await evaluate(s.cdp, "document.querySelector('#offline-prepare').click(); 1");
    await waitFor(s.cdp, "document.querySelector('#offline-panel').dataset.state === 'partial'", 25000);
    p = await offlinePanel(s);
    check('C28 falha parcial mostra 2/3 e "falha em 1"',
      p.status.indexOf('2/3') >= 0 && p.status.indexOf('falha em 1') >= 0, p.status);

    const after = await preparedAt(s, owner, 2);
    check('C28 falha preserva a cópia antiga da rotina',
      after === before && after > 0, { antes: before, depois: after });
    const replaced = await preparedAt(s, owner, 1);
    check('C28 rotina preparada com sucesso é substituída',
      replaced >= before && replaced > 0, { antes: before, depois: replaced });
  } finally {
    await close(s);
  }
}

async function c29SyncComplete() {
  console.log('\n== C29 — "sync-complete" é one-shot: só depois de syncing ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await openRoutine(s, 'Rotina A');
    const initial = await evaluate(s.cdp, `(() => {
      const box = document.querySelector('#sync-status');
      return {
        state: box.dataset.state || '',
        complete: box.classList.contains('sync-complete')
      };
    })()`);
    // Rotina recém-aberta ainda não criou a sessão no servidor, então o
    // indicador começa em "pending" (comportamento anterior a este trabalho).
    // O que importa aqui: o primeiro render nunca anima sync-complete.
    check('C29 primeiro render do indicador não anima sync-complete',
      !!initial && initial.complete === false && initial.state !== 'syncing', initial);

    await evaluate(s.cdp, `(() => {
      window.__syncLog = [];
      const box = document.querySelector('#sync-status');
      new MutationObserver(() => { window.__syncLog.push(box.className); })
        .observe(box, { attributes: true, attributeFilter: ['class'] });
      document.querySelector('#workout-list .set-row:not(.set-head) .set-check').click();
      return 1;
    })()`);
    await waitFor(s.cdp, "document.querySelector('#sync-status').classList.contains('sync-complete')", 15000);
    check('C29 syncing -> ok liga a animação de sincronizado', true);

    await sleep(1700);
    const stillThere = await evaluate(s.cdp,
      "document.querySelector('#sync-status').classList.contains('sync-complete')");
    checkEq('C29 classe some sozinha depois da animação', stillThere, false);

    // visibilitychange reenfileira um sync; o ok repetido não pode reanimar a
    // classe e todo sync-complete tem que vir logo depois de is-syncing.
    await evaluate(s.cdp, "document.dispatchEvent(new Event('visibilitychange')); 1");
    await sleep(1200);
    const log = await evaluate(s.cdp, 'window.__syncLog') || [];
    let completes = 0;
    let badOrder = false;
    log.forEach((cls, i) => {
      if (cls.indexOf('sync-complete') < 0) return;
      completes += 1;
      if (i === 0 || log[i - 1].indexOf('is-syncing') < 0) badOrder = true;
    });
    check('C29 sync-complete só após is-syncing; ok repetido não reanima',
      completes >= 1 && !badOrder, log);
  } finally {
    await close(s);
  }
}

async function c30OfflinePreparado() {
  console.log('\n== C30 — treino preparado abre e registra com a API fora ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    const owner = await ownerOf(s);
    await click(s, '#offline-prepare');
    await waitFor(s.cdp, "document.querySelector('#offline-panel').dataset.state === 'ready'", 25000);

    // Sem rascunho da rotina 1: a cópia preparada é a única fonte do treino.
    await evaluate(s.cdp, `window.TreinoDB.deleteDraft(${JSON.stringify(owner + '|1|11|1')})`);
    await failAll(80);
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");

    const p = await offlinePanel(s);
    checkIncludes('C30 readiness sobrevive ao cold start sem rede', p && p.status, '3/3');

    await openRoutine(s, 'Rotina A');
    const w = await read(s);
    checkEq('C30 força preparada abre sem rascunho', w.blocks.length, 3);
    checkIncludes('C30 toast avisa que o treino foi recuperado', w.toast && w.toast.text, 'recuperado');

    await clickSet(s, 0, 0, 0);
    await until(async () => !!(await draftForRoutine(s, 1)), 12000, 'rascunho criado offline');
    const d1 = await draftForRoutine(s, 1);
    const d1sum = d1 && {
      dayId: d1.dayId,
      iteration: d1.iteration,
      date: d1.date,
      sets: Object.keys(d1.sets || {}).length,
      blocks: (d1.blocks || []).length
    };
    check('C30 logging local grava no dia preparado, sem inventar dia',
      !!d1sum && d1sum.dayId === 11 && d1sum.iteration === 1 &&
      d1sum.date === '2026-10-23' && d1sum.sets === 1 && d1sum.blocks === 3, d1sum);

    await failAll(80);
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    await openRoutine(s, 'Cardio');
    await clickCardio(s, 0);
    await until(async () => !!(await draftForRoutine(s, 2)), 12000, 'rascunho do cardio offline');
    const d2 = await draftForRoutine(s, 2);
    const d2sum = d2 && {
      dayId: d2.dayId,
      iteration: d2.iteration,
      date: d2.date,
      blocks: (d2.blocks || []).length
    };
    check('C30 cardio preparado abre e registra no dia preparado',
      !!d2sum && d2sum.dayId === 30 && d2sum.iteration === 3 &&
      d2sum.date === '2026-10-23' && d2sum.blocks === 1, d2sum);

    await failAll(80);
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    await openRoutine(s, 'Descanso');
    const rest = await read(s);
    checkIncludes('C30 dia de descanso preparado renderiza sem treino', rest.empty, 'descanso');
  } finally {
    await close(s);
  }
}

async function c31OfflineI18nLayout() {
  console.log('\n== C31 — painel offline em en/es e sem overflow a 360 px ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23' });
  try {
    await click(s, '#offline-prepare');
    await waitFor(s.cdp, "document.querySelector('#offline-panel').dataset.state === 'ready'", 25000);

    await evaluate(s.cdp, 'localStorage.setItem("treino.lang.v1", "en"); 1');
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    let p = await offlinePanel(s);
    check('C31 painel traduzido para inglês',
      p.title === 'Offline mode' && p.status.indexOf('Ready: 3/3 routines') >= 0, p);

    await evaluate(s.cdp, 'localStorage.setItem("treino.lang.v1", "es"); 1');
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    p = await offlinePanel(s);
    check('C31 painel traduzido para espanhol',
      p.title === 'Modo sin conexión' && p.status.indexOf('Listo: 3/3 rutinas') >= 0, p);

    await s.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360, height: 740, deviceScaleFactor: 2, mobile: true
    });
    await sleep(400);
    const layout = await evaluate(s.cdp, `(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      panelRight: Math.round(document.querySelector('#offline-panel').getBoundingClientRect().right)
    }))()`);
    check('C31 painel cabe em 360 px sem rolagem horizontal',
      layout.scrollW <= 360 && layout.panelRight <= 360, layout);
  } finally {
    await close(s);
  }
}

/* Troca o usuário logado no mesmo aparelho sem abrir outra sessão (abrir
 * sessão nova limparia o IndexedDB; aqui o que interessa é o plano por dono). */
async function switchOwner(session, username) {
  await evaluate(session.cdp, `(() => {
    const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
    auth.user.username = ${JSON.stringify(username)};
    localStorage.setItem('treino.auth.v1', JSON.stringify(auth));
    return 1;
  })()`);
  await reload(session, "document.querySelectorAll('.routine-card').length === 3");
}

async function c32PlanoAdaptativo() {
  console.log('\n== C32 — plano adaptativo: auto-configuração, datas, aquecimento e cardio ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', user: 'plano-c32' });
  const ownerBase = API_BASE.replace(/\/+$/, '');
  try {
    await waitFor(s.cdp, "!document.querySelector('#plan-dashboard').hidden", 20000);
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);

    let d = await planDashboard(s);
    let sheet = await planConfigSheet(s);
    check('C32 painel do plano visível no primeiro uso', d.visible === true, d);
    checkEq('C32 folha de configuração não abre sozinha', sheet.hidden, true);

    const auto = await planRecord(s);
    checkEq('C32 auto-configuração grava sob o dono da conta', auto.owner, ownerBase + '::plano-c32');
    check('C32 auto-configuração escolhe a base e o cardio pelo catálogo',
      !!auto.record && auto.record.configured === true &&
      String(auto.record.config.baseRoutineId) === '1' &&
      String(auto.record.config.optionalRoutineId) === '2', auto.record && auto.record.config);

    await click(s, '#plan-settings');
    await waitFor(s.cdp, "!document.querySelector('#plan-config-sheet').hidden", 10000);
    sheet = await planConfigSheet(s);
    checkEq('C32 título da folha', sheet.title, 'Configurar seu plano');
    checkEq('C32 catálogo de rotinas na folha', sheet.baseOptions, 4);
    check('C32 padrões terça/sábado 20:15–21:45',
      sheet.baseWeekday === '2' && sheet.optWeekday === '6' &&
      sheet.start === '20:15' && sheet.end === '21:45', sheet);
    check('C32 folha já vem com a escolha inferida', sheet.base === '1' && sheet.opt === '2', sheet);
    checkEq('C32 foco no seletor de rotina base', sheet.focused, 'plan-base-routine');

    await setPlanConfig(s, { base: '1', opt: '' });
    await until(async () => (await planConfigSheet(s)).hidden === true, 10000, 'folha fecha ao salvar');
    await until(async () => {
      const cur = await planRecord(s);
      return !!(cur.record && cur.record.configured === true);
    }, 12000, 'plano configurado persistido');

    const rec = await planRecord(s);
    checkEq('C32 plano gravado sob o dono da conta', rec.owner, ownerBase + '::plano-c32');
    check('C32 configuração salva com rotina base e sem cardio',
      rec.record.configured === true && String(rec.record.config.baseRoutineId) === '1' &&
      rec.record.config.optionalRoutineId === null, rec.record.config);

    d = await planDashboard(s);
    checkEq('C32 próxima sessão é a terça seguinte', d.nextDate, planDateLabel('2026-10-27'));
    checkEq('C32 tipo da próxima sessão', d.kind, 'Rotina base');
    checkEq('C32 rotina da próxima sessão', d.routine, 'Rotina A — Força');
    check('C32 janela e cardio no painel',
      d.meta.length === 2 && d.meta[0] === 'Janela 20:15–21:45' &&
      /até 10 min/.test(d.meta[1] || ''), d.meta);
    check('C32 aquecimento rotativo começa na variante A',
      !!d.warmup && d.warmup.variant === 'a' && d.warmup.title === 'Aquecimento' &&
      /5–8 min de esteira/.test(d.warmup.easy || '') &&
      d.warmup.items.length === 3 && d.warmup.items[0] === 'Gato-vaca — 8 repetições lentas' &&
      /^Movimentos leves/.test(d.warmup.note || ''), d.warmup);
    checkEq('C32 botão de iniciar rotina', d.start, 'Iniciar rotina');
    check('C32 painel configurado mostra fase, ajustes e início',
      d.phaseHidden === false && d.settingsHidden === false && d.startVisible === true, d);
    check('C32 lista as próximas datas',
      d.upcoming.length === 3 &&
      d.upcoming.join(' | ') === [planDateLabel('2026-11-03'), planDateLabel('2026-11-10'),
        planDateLabel('2026-11-17')].join(' | '), d.upcoming);
    checkEq('C32 sem linha de cardio opcional', d.optionalRows, 0);

    // Outro usuário no mesmo aparelho não herda o plano configurado: recomeça
    // do zero e passa pela mesma auto-configuração, sem abrir a folha.
    await switchOwner(s, 'plano-c32-outro');
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    d = await planDashboard(s);
    checkEq('C32 outro dono não vê a folha de configuração',
      (await planConfigSheet(s)).hidden, true);
    check('C32 outro dono recebe plano inferido do catálogo',
      d.nextDate === planDateLabel('2026-10-24') && d.settingsHidden === false, d);
    const outro = await planRecord(s, ownerBase + '::plano-c32-outro');
    check('C32 plano não vaza para outro dono',
      !!outro.record && outro.record.configured === true &&
      String(outro.record.config.baseRoutineId) === '1' &&
      String(outro.record.config.optionalRoutineId) === '2',
      outro.record && outro.record.config);

    await switchOwner(s, 'plano-c32');
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    d = await planDashboard(s);
    check('C32 plano configurado volta ao dono original',
      d.nextDate === planDateLabel('2026-10-27') && d.settingsHidden === false, d);
    checkEq('C32 escolha base-only do dono é preservada', d.optionalRows, 0);
    checkEq('C32 folha não reabre com plano pronto', (await planConfigSheet(s)).hidden, true);

    await setPlanPre(s, 'poor', 'tired');
    d = await planDashboard(s);
    check('C32 bem-estar de pré-treino na tela',
      d.preSleep === 'poor' && d.preEnergy === 'tired', { preSleep: d.preSleep, preEnergy: d.preEnergy });

    await startPlanWorkout(s);
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, 'primeiro log do plano');
    await finishWorkout(s);

    const sum = await planSummary(s);
    check('C32 resumo mostra o bloco do plano', sum.visible === true && sum.planVisible === true, sum);
    check('C32 resumo marca a conclusão atrasada',
      /depois de/.test(sum.adaptation || '') &&
      (sum.adaptation || '').indexOf(planDateLabel('2026-10-20').replace(/\.$/, '')) >= 0, sum.adaptation);
    checkEq('C32 esforço ainda não informado', sum.effort, '');

    let item = (await planRecord(s)).record.completions;
    check('C32 conclusão única com data planejada e pré-sono/energia',
      item.length === 1 && item[0].kind === 'base' && item[0].plannedDate === '2026-10-20' &&
      item[0].date === '2026-10-23' && item[0].pending === false &&
      !!item[0].pre && item[0].pre.sleep === 'poor' && item[0].pre.energy === 'tired', item);

    await evaluate(s.cdp, `(() => {
      const eff = document.querySelector('#summary-effort');
      eff.value = 'intense';
      eff.dispatchEvent(new Event('change', { bubbles: true }));
      const mood = document.querySelector('#summary-mood');
      mood.value = 'worse';
      mood.dispatchEvent(new Event('change', { bubbles: true }));
      return 1;
    })()`);
    await until(async () => {
      const cur = await planRecord(s);
      const first = cur.record && cur.record.completions[0];
      return !!(first && first.effort === 'intense' && first.mood === 'worse');
    }, 12000, 'esforço e humor salvos');
    item = (await planRecord(s)).record.completions;
    checkEq('C32 esforço e humor na mesma conclusão', item.length, 1);

    await click(s, '#btn-summary-ok');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 10000);
    d = await planDashboard(s);
    checkEq('C32 próxima base conta da data real', d.nextDate, planDateLabel('2026-10-30'));
    check('C32 aquecimento gira para a variante B após uma base',
      !!d.warmup && d.warmup.variant === 'b' &&
      d.warmup.items[0] === 'Rotação externa isométrica na parede — 20 s por lado', d.warmup);
    check('C32 cardio não progride com esforço intenso e sono ruim',
      /até 10 min/.test(d.meta[1] || ''), d.meta[1]);
    const target = await evaluate(s.cdp, `(async () => {
      const auth = JSON.parse(localStorage.getItem('treino.auth.v1'));
      const owner = (new URLSearchParams(location.search).get('api') || location.origin)
        .replace(/\\/+$/, '') + '::' + auth.user.username;
      const record = await window.TreinoDB.getPlan(owner);
      return window.TreinoPlan.cardioTarget(record, 'base');
    })()`);
    checkEq('C32 alvo de cardio do motor', target, 10);

    // Reabrir o mesmo treino e concluir de novo não cria segunda conclusão.
    await startPlanWorkout(s);
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 2, 12000, 'segundo log do plano');
    await finishWorkout(s);
    const sum2 = await planSummary(s);
    check('C32 reabrir preserva os check-ins salvos',
      sum2.effort === 'intense' && sum2.mood === 'worse' && sum2.clearVisible === true, sum2);
    item = (await planRecord(s)).record.completions;
    check('C32 conclusão idempotente ao reabrir o mesmo treino',
      item.length === 1 && item[0].effort === 'intense' &&
      !!item[0].pre && item[0].pre.sleep === 'poor', item);

    await click(s, '#summary-clear-checkins');
    await until(async () => {
      const cur = await planRecord(s);
      const first = cur.record && cur.record.completions[0];
      return !!(first && first.pre === null && first.effort === null && first.mood === null);
    }, 12000, 'check-ins apagados');
    item = (await planRecord(s)).record.completions;
    checkEq('C32 limpar bem-estar preserva a conclusão', item.length, 1);
    const sum3 = await planSummary(s);
    check('C32 check-ins limpos somem do resumo',
      sum3.clearVisible === false && sum3.effort === '' && sum3.mood === '', sum3);

    await click(s, '#btn-summary-ok');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 10000);
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    d = await planDashboard(s);
    check('C32 plano sobrevive ao reload',
      d.nextDate === planDateLabel('2026-10-30') && /até 10 min/.test(d.meta[1] || '') &&
      d.settingsHidden === false, d);
  } finally {
    await close(s);
  }
}

async function c33PlanoAdiantadoOffline() {
  console.log('\n== C33 — conclusão adiantada e painel/config offline ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', user: 'plano-c33' });
  try {
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    checkEq('C33 plano nasce configurado pelo catálogo',
      (await planConfigSheet(s)).hidden, true);
    await click(s, '#plan-settings');
    await waitFor(s.cdp, "!document.querySelector('#plan-config-sheet').hidden", 10000);
    await setPlanConfig(s, { base: '1', opt: '', baseWeekday: '1' });
    await until(async () => (await planConfigSheet(s)).hidden === true, 10000, 'folha fecha ao salvar');

    let d = await planDashboard(s);
    checkEq('C33 próxima base é a segunda planejada', d.nextDate, planDateLabel('2026-10-26'));

    await startPlanWorkout(s);
    await clickSet(s, 0, 0, 0);
    await until(async () => (await mockState()).logs.length === 1, 12000, 'primeiro log do plano');
    await finishWorkout(s);

    const sum = await planSummary(s);
    check('C33 resumo marca a conclusão adiantada',
      /Adiantado em relação a/.test(sum.adaptation || '') &&
      (sum.adaptation || '').indexOf(planDateLabel('2026-10-26').replace(/\.$/, '')) >= 0, sum.adaptation);
    let item = (await planRecord(s)).record.completions;
    check('C33 conclusão consome a data planejada',
      item.length === 1 && item[0].plannedDate === '2026-10-26' && item[0].date === '2026-10-23', item);

    await click(s, '#btn-summary-ok');
    await waitFor(s.cdp, "document.body.dataset.screen === 'screen-routines'", 10000);
    d = await planDashboard(s);
    checkEq('C33 próxima base reinicia pela data real + 7', d.nextDate, planDateLabel('2026-10-30'));
    checkEq('C33 sem linha de cardio opcional', d.optionalRows, 0);
    checkEq('C33 rascunho apagado após concluir', (await drafts(s)).length, 0);

    await click(s, '#offline-prepare');
    await waitFor(s.cdp, "document.querySelector('#offline-panel').dataset.state === 'ready'", 25000);
    await reload(s, "document.querySelectorAll('.routine-card').length === 3");
    await until(async () => evaluate(s.cdp, '!!navigator.serviceWorker.controller'), 15000, 'SW controlando a aba');

    await goOffline(s);
    try {
      await reload(s, "document.querySelectorAll('.routine-card').length === 3");
      await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
      d = await planDashboard(s);
      check('C33 dashboard abre offline após reload',
        d.visible === true && d.nextDate === planDateLabel('2026-10-30') &&
        d.routine === 'Rotina A — Força' && d.meta[0] === 'Janela 20:15–21:45', d);
      checkEq('C33 catálogo local no offline',
        await evaluate(s.cdp, "document.querySelectorAll('.routine-card').length"), 3);
      checkEq('C33 sem erro de armazenamento',
        await evaluate(s.cdp, "document.querySelector('#storage-error').hidden"), true);

      await click(s, '#plan-settings');
      const sheet = await planConfigSheet(s);
      check('C33 configuração abre offline com o plano salvo',
        sheet.hidden === false && sheet.base === '1' && sheet.opt === '' &&
        sheet.baseWeekday === '1' && sheet.start === '20:15' && sheet.end === '21:45' &&
        sheet.baseOptions === 4, sheet);

      await setPlanConfig(s, { end: '22:00' });
      await until(async () => (await planConfigSheet(s)).hidden === true, 10000, 'folha fecha offline');
      d = await planDashboard(s);
      check('C33 salvar offline atualiza o painel', d.meta[0] === 'Janela 20:15–22:00', d.meta[0]);
    } finally {
      await goOnline(s);
    }
  } finally {
    await close(s);
  }
}

async function c34PlanoLayoutI18n() {
  console.log('\n== C34 — painel do plano a 360 px e em en/es ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', user: 'plano-c34' });
  try {
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    checkEq('C34 plano nasce configurado pelo catálogo',
      (await planConfigSheet(s)).hidden, true);
    await click(s, '#plan-settings');
    await waitFor(s.cdp, "!document.querySelector('#plan-config-sheet').hidden", 10000);
    await setPlanConfig(s, { base: '1', opt: '2', baseWeekday: '3', optWeekday: '6' });
    await until(async () => (await planConfigSheet(s)).hidden === true, 10000, 'folha fecha ao salvar');

    let d = await planDashboard(s);
    checkEq('C34 próxima sessão é o cardio opcional do sábado',
      d.nextDate, planDateLabel('2026-10-24'));
    checkEq('C34 tipo da próxima sessão', d.kind, 'Cardio opcional · meta flexível de 50%');
    checkEq('C34 rotina opcional na próxima sessão', d.routine, 'Rotina B — Cardio');

    await s.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360, height: 740, deviceScaleFactor: 2, mobile: true
    });
    await sleep(400);
    const layout = await evaluate(s.cdp, `(() => {
      const dash = document.querySelector('#plan-dashboard').getBoundingClientRect();
      const measured = {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        dashLeft: Math.round(dash.left),
        dashRight: Math.round(dash.right)
      };
      document.querySelector('#plan-settings').click();
      const panel = document.querySelector('.plan-config-panel').getBoundingClientRect();
      measured.panelLeft = Math.round(panel.left);
      measured.panelRight = Math.round(panel.right);
      measured.sheetOpen = !document.querySelector('#plan-config-sheet').hidden;
      return measured;
    })()`);
    check('C34 painel cabe em 360 px sem rolagem horizontal',
      layout.scrollW <= layout.innerW && layout.innerW <= 360 &&
      layout.dashLeft >= 0 && layout.dashRight <= layout.innerW, layout);
    check('C34 folha de configuração cabe em 360 px',
      layout.sheetOpen === true && layout.panelLeft >= 0 && layout.panelRight <= 360, layout);

    await evaluate(s.cdp, "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1");
    await waitFor(s.cdp, "document.querySelector('#plan-config-sheet').hidden", 8000);
    check('C34 Escape fecha a folha de configuração', true);

    await pickLang(s, 'en');
    d = await planDashboard(s);
    check('C34 painel do plano em inglês',
      d.title === 'Your plan' && d.start === 'Start routine' &&
      /up to \d+ min/.test(d.meta[1] || '') &&
      !!d.warmup && d.warmup.title === 'Warm-up' && /easy treadmill/.test(d.warmup.easy || '') &&
      d.nextDate === planDateLabel('2026-10-24', 'en-US'), d);

    await pickLang(s, 'es');
    d = await planDashboard(s);
    check('C34 painel do plano em espanhol',
      d.title === 'Tu plan' && d.start === 'Iniciar rutina' &&
      /hasta \d+ min/.test(d.meta[1] || '') &&
      !!d.warmup && d.warmup.title === 'Calentamiento' &&
      d.nextDate === planDateLabel('2026-10-24', 'es-ES'), d);

    await s.cdp.send('Emulation.clearDeviceMetricsOverride');
  } finally {
    await close(s);
  }
}

async function c35AgendaDiaria() {
  console.log('\n== C35 — agenda dos próximos 7 dias ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-27', user: 'plano-c35' });
  try {
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    const c35rec = await planRecord(s);
    check('C35 auto-configuração entrega os padrões esperados pela agenda',
      !!c35rec.record && c35rec.record.configured === true &&
      String(c35rec.record.config.baseRoutineId) === '1' &&
      String(c35rec.record.config.optionalRoutineId) === '2' &&
      String(c35rec.record.config.baseWeekday) === '2' &&
      String(c35rec.record.config.optionalWeekday) === '6', c35rec.record && c35rec.record.config);
    checkEq('C35 folha de configuração fica fechada', (await planConfigSheet(s)).hidden, true);

    let a = await planAgenda(s);
    const dates = a.rows.map((row) => row.date);
    checkEq('C35 agenda começa hoje e cobre sete dias locais', dates.join(','),
      '2026-10-27,2026-10-28,2026-10-29,2026-10-30,2026-10-31,2026-11-01,2026-11-02');
    check('C35 cada dia mostra a data local legível',
      a.rows.every((row) => row.datetime === row.date && row.dateText === planDateLabel(row.date)), a.rows);
    check('C35 agenda rotulada e agrupada para leitores de tela',
      a.label === 'Próximos 7 dias' && a.role === 'group' && a.ariaLabel === 'Próximos 7 dias', a);

    const base = a.rows.filter((row) => row.date === '2026-10-27')[0];
    check('C35 27/10 mostra a rotina base com horário',
      !!base && base.recovery === null && base.items.length === 1 &&
      base.items[0].kind === 'Rotina base' && base.items[0].routine === 'Rotina A — Força' &&
      base.items[0].time === 'Início 20:15', base);

    const recovery = a.rows.filter((row) => row.date === '2026-10-28')[0];
    check('C35 28/10 mostra recuperação sem treino',
      !!recovery && recovery.recovery === 'Recuperação / sem treino' && recovery.items.length === 0, recovery);
    checkEq('C35 dias sem treino somam cinco',
      a.rows.filter((row) => row.recovery === 'Recuperação / sem treino').length, 5);

    const saturday = a.rows.filter((row) => row.date === '2026-10-31')[0];
    check('C35 sábado 31/10 mostra cardio opcional com rotina e horário',
      !!saturday && saturday.items.length === 1 &&
      saturday.items[0].kind === 'Cardio opcional · meta flexível de 50%' &&
      saturday.items[0].routine === 'Rotina B — Cardio' &&
      saturday.items[0].time === 'Início 20:15', saturday);

    check('C35 lista de 4 semanas continua abaixo da agenda',
      a.upcomingLabel === 'Próximas 4 semanas' && a.upcomingRows >= 4, a);

    await s.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360, height: 740, deviceScaleFactor: 2, mobile: true
    });
    await sleep(400);
    const layout = await evaluate(s.cdp, `(() => {
      const rows = Array.from(document.querySelectorAll('.plan-agenda-day')).map((row) => {
        const r = row.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right) };
      });
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        rowsIn: rows.length === 7 && rows.every((r) => r.left >= 0 && r.right <= window.innerWidth),
        rows: rows
      };
    })()`);
    check('C35 agenda cabe em 360 px sem overflow horizontal',
      layout.scrollW <= layout.innerW && layout.innerW <= 360 && layout.rowsIn, layout);

    await pickLang(s, 'en');
    a = await planAgenda(s);
    const enBase = a.rows.filter((row) => row.date === '2026-10-27')[0];
    const enRecovery = a.rows.filter((row) => row.date === '2026-10-28')[0];
    check('C35 agenda em inglês',
      a.label === 'Next 7 days' && !!enBase && enBase.items.length === 1 &&
      enBase.items[0].kind === 'Base routine' && enBase.items[0].time === 'Start 20:15' &&
      !!enRecovery && enRecovery.recovery === 'Recovery / no workout',
      { a: a, base: enBase, recovery: enRecovery });

    await pickLang(s, 'es');
    a = await planAgenda(s);
    const esBase = a.rows.filter((row) => row.date === '2026-10-27')[0];
    const esRecovery = a.rows.filter((row) => row.date === '2026-10-28')[0];
    check('C35 agenda em espanhol',
      a.label === 'Próximos 7 días' && !!esBase && esBase.items.length === 1 &&
      esBase.items[0].kind === 'Rutina base' && esBase.items[0].time === 'Inicio 20:15' &&
      !!esRecovery && esRecovery.recovery === 'Recuperación / sin entrenamiento',
      { a: a, base: esBase, recovery: esRecovery });

    await s.cdp.send('Emulation.clearDeviceMetricsOverride');
  } finally {
    await close(s);
  }
}

/* O plano só vale depois que o IndexedDB confirma a gravação, e o auto-default
 * passa pelo mesmo caminho: se putPlan rejeitar (quota, outra aba presa no
 * upgrade, etc.), o painel volta ao primeiro uso com o aviso de falha, sem
 * abrir a folha e sem "Plano salvo". Com o putPlan bom o plano se resolve
 * sozinho no reload; no salvamento manual a folha fica aberta com o erro até
 * um retry dar certo. */
async function c36PlanoFalhaAoSalvar() {
  console.log('\n== C36 — falha ao gravar o plano não trava o onboarding ==');
  const SAVE_ERROR = 'Não consegui salvar o plano neste aparelho. ' +
    'Feche outras abas ou janelas do Treino e tente de novo.';
  await resetMock();
  const s = await openSession({ date: '2026-10-23', user: 'plano-c36' });
  // Intercepta a publicação do TreinoDB (db.js faz window.TreinoDB = {...})
  // só quando a flag manda falhar, para derrubar também a gravação automática.
  const failScript = `(() => {
    if (localStorage.getItem('treino.test.failPlanSave') !== '1') return;
    try {
      let current = null;
      Object.defineProperty(window, 'TreinoDB', {
        configurable: true,
        get: function () { return current; },
        set: function (value) {
          try {
            if (value && typeof value.putPlan === 'function') {
              value.__c36RealPutPlan = value.putPlan;
              value.putPlan = function () {
                return Promise.reject(new Error('falha simulada de gravação'));
              };
              value.putPlan.__c36Stub = true;
            }
          } catch (err) { /* objeto travado: segue sem stub */ }
          current = value;
        }
      });
    } catch (err) { /* sem defineProperty: o app grava normalmente */ }
  })();`;
  try {
    // Primeira volta: o plano nasce sozinho, sem folha aberta e sem prompt.
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);
    const first = await planRecord(s);
    check('C36 auto-configuração inicial grava plano válido',
      !!first.record && first.record.configured === true &&
      String(first.record.config.baseRoutineId) === '1' &&
      String(first.record.config.optionalRoutineId) === '2', first.record && first.record.config);
    checkEq('C36 primeira volta termina com a folha fechada', (await planConfigSheet(s)).hidden, true);

    // A partir daqui toda gravação do plano falha, inclusive a automática.
    await s.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: failScript });
    await evaluate(s.cdp, `(async () => {
      const key = (new URLSearchParams(location.search).get('api') || location.origin)
        .replace(/\\/+$/, '') + '::' + JSON.parse(localStorage.getItem('treino.auth.v1')).user.username;
      await window.TreinoDB.deletePlan(key);
      localStorage.setItem('treino.test.failPlanSave', '1');
      return 1;
    })()`);
    await reload(s, "!document.querySelector('#plan-dashboard').hidden");
    await until(async () => evaluate(s.cdp,
      "!document.querySelector('#storage-error').hidden"), 20000, 'aviso de armazenamento visível');

    const failedDash = await planDashboard(s);
    checkEq('C36 falha não abre a folha de configuração', (await planConfigSheet(s)).hidden, true);
    checkIncludes('C36 falha deixa o painel em primeiro uso', failedDash.setup, 'Escolha a rotina base');
    checkEq('C36 falha não mostra iniciar rotina', failedDash.startVisible, false);
    checkEq('C36 falha não grava plano no IndexedDB', (await planRecord(s)).record, null);

    const toastFailed = await evaluate(s.cdp, `(() => {
      const node = document.querySelector('#toast');
      return { hidden: node.hidden, text: node.textContent.trim() };
    })()`);
    checkEq('C36 falha avisa que não conseguiu salvar', toastFailed.text, SAVE_ERROR);
    check('C36 falha nunca diz plano salvo', toastFailed.text !== 'Plano salvo', toastFailed);

    // Flag desligada: o app volta a gravar e o plano se resolve sozinho.
    await evaluate(s.cdp, "localStorage.setItem('treino.test.failPlanSave', '0'); 1");
    await reload(s, "!!document.querySelector('#plan-start')");
    const healed = await planRecord(s);
    check('C36 sem falha o plano volta a ser gravado',
      !!healed.record && healed.record.configured === true &&
      String(healed.record.config.baseRoutineId) === '1' &&
      String(healed.record.config.optionalRoutineId) === '2', healed.record && healed.record.config);
    checkEq('C36 sem falha o aviso de armazenamento some',
      await evaluate(s.cdp, "document.querySelector('#storage-error').hidden"), true);

    // Falha no salvamento manual: a folha fica aberta com o erro e um novo
    // salvamento, já com o putPlan bom, configura de verdade.
    await evaluate(s.cdp, `(() => {
      window.__c36RealPutPlan = window.TreinoDB.putPlan;
      window.TreinoDB.putPlan = function () {
        return Promise.reject(new Error('falha simulada de gravação'));
      };
      return 1;
    })()`);
    await click(s, '#plan-settings');
    await waitFor(s.cdp, "!document.querySelector('#plan-config-sheet').hidden", 10000);
    await setPlanConfig(s, { end: '22:00' });
    await until(async () => (await planConfigSheet(s)).error !== null, 10000, 'erro de gravação na folha');

    const failed = await planConfigSheet(s);
    checkEq('C36 folha continua aberta após falha ao gravar', failed.hidden, false);
    checkEq('C36 folha mostra o erro de gravação', failed.error, SAVE_ERROR);
    checkEq('C36 foco volta para a rotina base', failed.focused, 'plan-base-routine');
    const kept = await planRecord(s);
    check('C36 falha manual não altera o plano gravado',
      kept.record.config.endTime === '21:45', kept.record.config);

    const restored = await evaluate(s.cdp, `(() => {
      window.TreinoDB.putPlan = window.__c36RealPutPlan;
      return !window.TreinoDB.putPlan.__c36Stub;
    })()`);
    checkEq('C36 putPlan original restaurado', restored, true);

    await setPlanConfig(s, { end: '22:00' });
    await until(async () => (await planConfigSheet(s)).hidden === true, 10000, 'folha fecha no salvamento');
    const toastSaved = await evaluate(s.cdp, `(() => {
      const node = document.querySelector('#toast');
      return { hidden: node.hidden, text: node.textContent.trim() };
    })()`);
    check('C36 novo salvamento mostra toast de plano salvo',
      toastSaved.hidden === false && toastSaved.text === 'Plano salvo', toastSaved);

    await until(async () => {
      const cur = await planRecord(s);
      return !!(cur.record && cur.record.configured === true);
    }, 12000, 'plano configurado persistido');
    const saved = await planRecord(s);
    checkEq('C36 retry grava sob o dono da conta', saved.owner,
      API_BASE.replace(/\/+$/, '') + '::plano-c36');
    check('C36 retry grava a configuração do plano',
      saved.record.configured === true && String(saved.record.config.baseRoutineId) === '1' &&
      saved.record.config.endTime === '22:00', saved.record.config);

    let d = await planDashboard(s);
    check('C36 retry configura o painel',
      d.startVisible === true && d.start === 'Iniciar rotina' &&
      d.nextDate === planDateLabel('2026-10-24') && d.settingsHidden === false &&
      d.meta[0] === 'Janela 20:15–22:00', d);

    await reload(s, "!!document.querySelector('#plan-start')");
    d = await planDashboard(s);
    check('C36 plano salvo sobrevive ao reload',
      d.nextDate === planDateLabel('2026-10-24') && d.settingsHidden === false &&
      d.meta[0] === 'Janela 20:15–22:00', d);
    checkEq('C36 folha não reabre com o plano salvo', (await planConfigSheet(s)).hidden, true);
  } finally {
    await close(s);
  }
}

async function c37AquecimentoAdaptativo() {
  console.log('\n== C37 — aquecimento adaptativo pelo check-in de sono e energia ==');
  await resetMock();
  const s = await openSession({ date: '2026-10-23', user: 'plano-c37' });
  try {
    await waitFor(s.cdp, "!!document.querySelector('#plan-start')", 20000);

    let d = await planDashboard(s);
    check('C37 sem check-in o aquecimento começa na variante A',
      !!d.warmup && d.warmup.variant === 'a' &&
      d.warmup.items[0] === 'Gato-vaca — 8 repetições lentas' &&
      d.warmup.why === null, d.warmup);

    await setPlanPre(s, 'poor', '');
    d = await planDashboard(s);
    check('C37 dormi mal troca o aquecimento para a variante leve',
      !!d.warmup && d.warmup.variant === 'd' && d.warmup.items.length === 3 &&
      d.warmup.items[0] === 'Caminhada bem leve, respirando fundo — 2 min' &&
      d.warmup.items[1] === 'Gato-vaca bem lento — 5 repetições' &&
      d.warmup.items[2] === 'Alongamento de quadril em pé, apoiado na parede — 20 s por lado', d.warmup);
    check('C37 variante leve mostra o motivo sem perder o lead e a nota',
      /dormiu mal/.test(d.warmup.why || '') &&
      !/cansado/.test(d.warmup.why || '') &&
      /5–8 min de esteira/.test(d.warmup.easy || '') &&
      /^Movimentos leves/.test(d.warmup.note || ''), d.warmup);
    check('C37 selects mantêm as respostas após o re-render',
      d.preSleep === 'poor' && d.preEnergy === '', { preSleep: d.preSleep, preEnergy: d.preEnergy });

    await setPlanPre(s, 'good', 'good');
    d = await planDashboard(s);
    check('C37 dormindo bem e disposto volta à variante A sem reload',
      !!d.warmup && d.warmup.variant === 'a' &&
      d.warmup.items[0] === 'Gato-vaca — 8 repetições lentas' &&
      d.warmup.why === null, d.warmup);

    await setPlanPre(s, 'good', 'tired');
    d = await planDashboard(s);
    check('C37 cansado troca para a variante leve',
      !!d.warmup && d.warmup.variant === 'd' &&
      d.warmup.items[1] === 'Gato-vaca bem lento — 5 repetições' &&
      /está cansado/.test(d.warmup.why || '') &&
      !/dormiu mal/.test(d.warmup.why || ''), d.warmup);

    await setPlanPre(s, 'poor', 'tired');
    d = await planDashboard(s);
    check('C37 dormi mal e cansado cita os dois motivos',
      !!d.warmup && d.warmup.variant === 'd' &&
      /dormiu mal e está cansado/.test(d.warmup.why || ''), d.warmup);

    await setPlanPre(s, 'good', 'okay');
    d = await planDashboard(s);
    check('C37 energia okay mantém a rotação sem motivo de leve',
      !!d.warmup && d.warmup.variant === 'a' && d.warmup.why === null &&
      d.preEnergy === 'okay', d.warmup);

    const rec = await planRecord(s);
    check('C37 check-in do painel não grava no plano sem treino',
      !!rec.record && rec.record.completions.length === 0, rec.record && rec.record.completions);
  } finally {
    await close(s);
  }
}

async function c14CacheIsolation() {
  console.log('\n== C14 — ativação do SW isola caches do app ==');
  const source = fs.readFileSync(path.join(WEBAPP, 'sw.js'), 'utf8');
  const currentMatch = /const CACHE = '([^']+)'/.exec(source);
  const current = currentMatch ? currentMatch[1] : null;
  const alive = new Set(['treino-static-v1', current, 'wger-static-v1'].filter(Boolean));
  const deleted = [];
  const listeners = {};

  const sandbox = {
    URL,
    self: {
      location: { href: APP_URL },
      clients: { claim: () => Promise.resolve() },
      skipWaiting: () => Promise.resolve(),
      addEventListener: (type, fn) => { listeners[type] = fn; }
    },
    caches: {
      keys: () => Promise.resolve(Array.from(alive)),
      delete: (key) => { deleted.push(key); alive.delete(key); return Promise.resolve(true); }
    }
  };

  vm.runInNewContext(source, sandbox, { filename: 'sw.js' });
  const activate = listeners.activate;
  check('C14 listener de activate registrado', typeof activate === 'function');
  if (typeof activate !== 'function') return;

  let wait = null;
  activate({ waitUntil: (promise) => { wait = promise; } });
  if (!wait) throw new Error('activate não chamou waitUntil');
  await wait;

  const state = { caches: Array.from(alive), apagados: deleted };
  check('C14 cache antigo do treino apagado', !alive.has('treino-static-v1'), state);
  check('C14 cache atual do treino preservado', !!current && alive.has(current), state);
  check('C14 cache de outro app preservado', alive.has('wger-static-v1'), state);
}

// ---------------------------------------------------------------- execução

async function main() {
  const chromeBin = findChrome();
  if (!chromeBin) {
    console.error('Chromium/Chrome não encontrado no PATH. Defina CHROMIUM=/caminho/do/binário.');
    process.exit(1);
  }

  const profile = tempProfile();
  let staticServer = null;
  let chrome = null;

  try {
    staticServer = await serveStatic(WEBAPP, APP_PORT);
    const started = await mock.start(MOCK_PORT);
    mockHandle = started.server;
    AUTH.access = started.token;

    chrome = await startChrome(chromeBin, CDP_PORT, profile);
    console.log('Chromium: ' + chromeBin);
    console.log('App: ' + APP_URL + '  API mock: ' + API_BASE);

    await c0Login();
    await c0ApiAllowlist();
    await c1ForcaIteracao1();
    await c2ForcaIteracao2();
    await c3Cardio();
    await c4CancelarCardio();
    await c5CancelarForca();
    await c6Descanso();
    await c7Idiomas();
    await c8Mobile();
    await c9Menu();
    await c10Extended();
    await c11ExtendedMobile();
    await c12CancelarComFalha();
    await c13EdicaoFalhaPreservaSujeira();
    await c14CacheIsolation();
    await c15LocalFirst();
    await c16EdicaoConverge();
    await c17CommitSemResposta();
    await c18ConcluirTreino();
    await c19CancelarCascata();
    await c20MigracaoLegada();
    await c21CardioTombstone();
    await c22ConcluirOffline();
    await c23CancelarFalhaRetry();
    await c24RecuperacaoOffline();
    await c25ReabrirClosePending();
    await c26MultiAba();
    await c27RefreshToken();
    await c28OfflinePreparacao();
    await c29SyncComplete();
    await c30OfflinePreparado();
    await c31OfflineI18nLayout();
    await c32PlanoAdaptativo();
    await c33PlanoAdiantadoOffline();
    await c34PlanoLayoutI18n();
    await c35AgendaDiaria();
    await c36PlanoFalhaAoSalvar();
    await c37AquecimentoAdaptativo();
  } finally {
    if (chrome) {
      try { chrome.kill('SIGKILL'); } catch (err) { /* noop */ }
    }
    if (mockHandle) mockHandle.close();
    if (staticServer) staticServer.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (err) { /* noop */ }
  }

  const failed = results.filter((item) => !item.ok);
  const total = results.length;
  console.log('\n' + (total - failed.length) + '/' + total + ' verificações OK');
  if (failed.length) {
    console.log('Falhas:');
    failed.forEach((item) => console.log(' - ' + item.name + '  -> ' + JSON.stringify(item.detail)));
  }
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('\nERRO FATAL:', err && err.stack ? err.stack : err);
  process.exit(2);
});
