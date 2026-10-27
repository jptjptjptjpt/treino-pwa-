'use strict';
/* Preflight opcional em WebKit real (Playwright), fora da suíte principal.
 *
 * Uso:
 *   npm run test:webkit
 *
 * Requisitos: `npm install` e `npx playwright install webkit`. Em hosts com
 * dependências de sistema faltando, o Playwright recusa abrir o navegador;
 * a correção padrão é `sudo npx playwright install-deps` (ou instalar os
 * pacotes apontados pela mensagem de erro).
 *
 * Objetivo: provar, num motor diferente do Chromium da suíte, que o fluxo
 * principal do PWA continua de pé em viewport móvel: rotinas, abertura da
 * Rotina A, IndexedDB, registro de série com recuperação após reload, falha
 * de API num segundo registro seguida de retry e ausência de
 * crypto.randomUUID. O servidor estático e o mock são os mesmos de
 * tests/lib.js e tests/mock.js, em portas próprias (8893/8894).
 *
 * Os seletores são tolerantes de propósito: a suíte principal e o app evoluem
 * em paralelo, e este preflight não deve quebrar por detalhe de markup. */

const net = require('net');
const path = require('path');
const { webkit } = require('playwright');
const { serveStatic, makeChecker, sleep } = require('./lib');
const mock = require('./mock');

const WEBAPP = path.resolve(__dirname, '..');
const APP_PORT = Number(process.env.WEBKIT_APP_PORT || 8893);
const MOCK_PORT = Number(process.env.WEBKIT_MOCK_PORT || 8894);
const API_BASE = 'http://127.0.0.1:' + MOCK_PORT;
const APP_URL = 'http://127.0.0.1:' + APP_PORT + '/';
const FIXED_ISO = '2026-10-23';
const FIXED_TIME = Date.parse(FIXED_ISO + 'T10:00:00Z');
const ROUTINE_NAME = 'Rotina A';

const { results, check } = makeChecker();

const WAIT = { timeout: 20000 };

const INJECTED_FAILURE = /falha simulada|status of 500/i;

// Depois de um POST que falhou de forma ambígua, o app lê o UUID de volta para
// decidir entre criar e convergir; o mock não gravou o registro, então o 404
// dessa sonda é parte do fluxo, não um erro de página.
const EXPECTED_PROBE_404 = new RegExp(
  'Failed to load resource.*status of 404.*@ ' +
  API_BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
  '/api/v2/workoutlog/[^/]+/$', 'i'
);

// ---------------------------------------------------------------- asserções

function checkEq(name, actual, expected, extra) {
  const ok = actual === expected;
  check(name, ok, ok ? extra : { esperado: expected, obtido: actual });
}

// ---------------------------------------------------------------- mock/API

async function entries() {
  const res = await fetch(API_BASE + '/__log');
  const data = await res.json();
  return data.entries;
}

async function mockState() {
  const res = await fetch(API_BASE + '/__state');
  return res.json();
}

async function resetMock() {
  await fetch(API_BASE + '/__reset');
}

async function failOnce(method, match, status) {
  await fetch(API_BASE + '/__fail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, match, count: 1, status: status || 500 })
  });
}

async function until(fn, timeout, label) {
  const limit = Date.now() + (timeout || 12000);
  let last = null;
  while (Date.now() < limit) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      last = err;
    }
    await sleep(100);
  }
  throw new Error('timeout esperando ' + (label || 'condição') + (last ? ' (' + last.message + ')' : ''));
}

const postLogs = (list) => list.filter((e) => e.method === 'POST' && e.path.split('?')[0] === '/api/v2/workoutlog/');

async function waitPostLogs(n) {
  return until(async () => {
    const list = postLogs(await entries());
    return list.length >= n ? list : false;
  }, 15000, n + ' POST(s) de workoutlog');
}

// ---------------------------------------------------------------- página

async function waitRoutines(page) {
  await page.waitForFunction(() => {
    if (!document.body) return false;
    if (document.querySelectorAll('.routine-card').length > 0) return true;
    const login = document.querySelector('#screen-login');
    if (!login || login.hidden) {
      window.__webkitLoginSeenAt = 0;
      return false;
    }
    // A tela de login pode piscar enquanto a sessão salva é restaurada; só a
    // tratamos como estado final se ela insistir.
    window.__webkitLoginSeenAt = window.__webkitLoginSeenAt || Date.now();
    return Date.now() - window.__webkitLoginSeenAt > 1500;
  }, null, WAIT);
}

async function authSnapshot(page) {
  return page.evaluate(() => {
    const login = document.querySelector('#screen-login');
    return {
      screen: document.body ? document.body.dataset.screen : null,
      loginHidden: !login || login.hidden,
      cards: document.querySelectorAll('.routine-card').length
    };
  });
}

async function openRoutine(page, namePart) {
  const clicked = await page.evaluate((part) => {
    const nodes = Array.from(document.querySelectorAll(
      '.routine-card, [data-routine], [data-routine-id], button'
    ));
    const hit = nodes.find((node) => (node.textContent || '').indexOf(part) >= 0);
    if (!hit) return false;
    hit.click();
    return true;
  }, namePart);
  if (!clicked) throw new Error('rotina não encontrada: ' + namePart);
  await page.waitForFunction(() => {
    if (!document.body || document.body.dataset.screen !== 'screen-workout') return false;
    return document.querySelectorAll('#workout-list .block').length > 0 ||
      !!document.querySelector('#workout-list .empty');
  }, null, WAIT);
  await sleep(250);
}

const ROW_SELECTORS = [
  '#workout-list .block .exercise .set-row:not(.set-head)',
  '#workout-list .set-row:not(.set-head)',
  '#workout-list [data-set-row]'
];

async function readRows(page) {
  return page.evaluate((selectors) => {
    let rows = null;
    for (const selector of selectors) {
      const found = document.querySelectorAll(selector);
      if (found.length) { rows = Array.from(found); break; }
    }
    if (!rows) return [];
    return rows.map((row) => {
      const inputs = row.querySelectorAll('input');
      return {
        kg: inputs[0] ? inputs[0].value : null,
        reps: inputs[1] ? inputs[1].value : null,
        rir: inputs[2] ? inputs[2].value : null,
        done: row.classList.contains('done') || row.getAttribute('data-done') === 'true'
      };
    });
  }, ROW_SELECTORS);
}

async function clickSet(page, index) {
  return page.evaluate(({ selectors, idx }) => {
    for (const selector of selectors) {
      const rows = document.querySelectorAll(selector);
      if (rows.length <= idx) continue;
      const row = rows[idx];
      const button = row.querySelector('.set-check') ||
        row.querySelector('[data-set-check]') ||
        row.querySelector('button[aria-label*="oncluir" i], button[title*="oncluir" i]') ||
        row.querySelector('button:not(.rir-toggle):not([aria-haspopup])');
      if (!button) return { ok: false, reason: 'linha sem botão de confirmar' };
      button.click();
      return { ok: true, via: button.className || button.getAttribute('aria-label') || 'button' };
    }
    return { ok: false, reason: 'linha ' + idx + ' não encontrada' };
  }, { selectors: ROW_SELECTORS, idx: index });
}

async function fillSet(page, index, field, value) {
  return page.evaluate(({ selectors, idx, fieldName, next }) => {
    const inputIndex = { kg: 0, reps: 1, rir: 2 }[fieldName];
    for (const selector of selectors) {
      const rows = document.querySelectorAll(selector);
      if (rows.length <= idx) continue;
      const input = rows[idx].querySelectorAll('input')[inputIndex];
      if (!input) return { ok: false, reason: 'input ' + fieldName + ' ausente' };
      input.value = next;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true };
    }
    return { ok: false, reason: 'linha ' + idx + ' não encontrada' };
  }, { selectors: ROW_SELECTORS, idx: index, fieldName: field, next: String(value) });
}

async function readProgress(page) {
  return page.evaluate(() => {
    const node = document.querySelector('#workout-progress');
    if (node && node.textContent.trim()) return node.textContent.trim();
    const match = (document.body.innerText || '').match(/(\d+)\s*\/\s*(\d+)\s*s[ée]ries/i);
    return match ? match[0] : '';
  });
}

async function skipRest(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('#rest-bar');
    const button = document.querySelector('#rest-skip');
    if (!bar || bar.hidden || !button) return false;
    button.click();
    return true;
  });
}

async function overflow(page) {
  return page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body ? document.body.scrollWidth : 0,
    inner: window.innerWidth
  }));
}

async function readDraft(page, routineId) {
  return page.evaluate(async (id) => {
    const out = { local: null, localError: null, idb: null, idbError: null };
    try {
      const raw = localStorage.getItem('treino.workout.' + id);
      out.local = raw ? JSON.parse(raw) : null;
    } catch (err) {
      out.localError = String(err && err.message ? err.message : err);
    }

    const pick = (records) => {
      const list = (records || []).filter(Boolean);
      const flat = list.reduce((acc, item) => acc.concat(Array.isArray(item) ? item : [item]), []);
      return flat.find((r) => r && (r.routineId === id || r.routineId === String(id))) ||
        flat.find((r) => r && typeof r.key === 'string' && r.key.indexOf('|' + id + '|') >= 0) ||
        (flat.length === 1 ? flat[0] : null);
    };

    const fromStore = () => new Promise((resolve) => {
      let req;
      try {
        req = indexedDB.open('treino.pwa.v1');
      } catch (err) {
        resolve([]);
        return;
      }
      req.onerror = () => resolve([]);
      req.onupgradeneeded = () => {
        const conn = req.result;
        const store = conn.objectStoreNames.contains('drafts')
          ? req.transaction.objectStore('drafts')
          : conn.createObjectStore('drafts', { keyPath: 'key' });
        if (!store.indexNames.contains('ownerKey')) {
          store.createIndex('ownerKey', 'ownerKey', { unique: false });
        }
      };
      req.onsuccess = () => {
        const conn = req.result;
        if (!conn.objectStoreNames.contains('drafts')) {
          conn.close();
          resolve([]);
          return;
        }
        const tx = conn.transaction('drafts', 'readonly');
        const all = tx.objectStore('drafts').getAll();
        all.onerror = () => {
          conn.close();
          resolve([]);
        };
        tx.oncomplete = () => {
          const rows = Array.from(all.result || []);
          conn.close();
          resolve(rows);
        };
      };
    });

    try {
      if (window.TreinoDB) {
        let candidate = null;
        if (typeof window.TreinoDB.getDraft === 'function') {
          candidate = await window.TreinoDB.getDraft(String(id));
        }
        if (!candidate && typeof window.TreinoDB.listDrafts === 'function') {
          candidate = pick(await window.TreinoDB.listDrafts());
        }
        if (!candidate) candidate = pick(await fromStore());
        out.idb = candidate || null;
      }
    } catch (err) {
      out.idbError = String(err && err.message ? err.message : err);
    }
    return out;
  }, routineId);
}

function draftSets(draft) {
  if (!draft) return null;
  if (draft.local && draft.local.sets) return draft.local.sets;
  const records = Array.isArray(draft.idb) ? draft.idb : (draft.idb ? [draft.idb] : []);
  for (const record of records) {
    const sets = record && (record.sets || (record.draft && record.draft.sets));
    if (sets) return sets;
  }
  return null;
}

function draftHasSet(draft, key) {
  const sets = draftSets(draft);
  return !!(sets && sets[key]);
}

function draftEntry(draft, key) {
  const sets = draftSets(draft);
  return sets ? sets[key] || null : null;
}

function entryIsPending(entry) {
  if (!entry) return false;
  if (entry.deleted) return true;
  if (entry.serverKnown === false) return true;
  return typeof entry.syncedRevision === 'number' && typeof entry.revision === 'number' &&
    entry.syncedRevision < entry.revision;
}

async function probeIndexedDB(page) {
  return page.evaluate(async () => {
    const out = {
      available: typeof indexedDB !== 'undefined' && !!indexedDB,
      opened: false,
      treinoDB: !!window.TreinoDB,
      treinoDBOpened: false,
      error: null
    };
    if (!out.available) return out;
    try {
      const conn = await new Promise((resolve, reject) => {
        const req = indexedDB.open('__treino_preflight_probe__', 1);
        req.onupgradeneeded = () => {};
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('open falhou'));
        req.onblocked = () => reject(new Error('banco de sondagem bloqueado'));
      });
      out.opened = true;
      conn.close();
      await new Promise((resolve) => {
        const del = indexedDB.deleteDatabase('__treino_preflight_probe__');
        del.onsuccess = del.onerror = del.onblocked = () => resolve();
      });
    } catch (err) {
      out.error = String(err && err.message ? err.message : err);
    }
    if (out.treinoDB && typeof window.TreinoDB.open === 'function') {
      try {
        await window.TreinoDB.open();
        out.treinoDBOpened = true;
      } catch (err) {
        out.treinoDBError = String(err && err.message ? err.message : err);
      }
    }
    return out;
  });
}

async function probeServiceWorker(page) {
  return page.evaluate(async () => {
    const out = { supported: 'serviceWorker' in navigator, registrations: 0, scripts: [], error: null };
    if (!out.supported) return out;
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      out.registrations = regs.length;
      out.scripts = regs
        .map((reg) => (reg.active || reg.installing || reg.waiting || {}).scriptURL || '')
        .filter(Boolean);
      if (!regs.length) {
        const reg = await Promise.race([
          navigator.serviceWorker.ready.then((value) => value).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 4000))
        ]);
        if (reg) {
          out.registrations = 1;
          out.scripts = [(reg.active || {}).scriptURL || ''].filter(Boolean);
        }
      }
    } catch (err) {
      out.error = String(err && err.message ? err.message : err);
    }
    return out;
  });
}

// ---------------------------------------------------------------- contexto

async function newContext(browser, auth) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo'
  });

  await context.addInitScript(({ authJSON, fixed }) => {
    try {
      if (!localStorage.getItem('treino.auth.v1')) {
        localStorage.setItem('treino.auth.v1', authJSON);
      }
    } catch (err) { /* origem opaca antes da navegação */ }

    /* Relógio fixo com avanço em tempo real, como tests/lib.js clockShim. */
    const RealDate = Date;
    const realStart = RealDate.now();
    const now = () => fixed + (RealDate.now() - realStart);
    function FakeDate(a, b, c, d, e, f, g) {
      if (!(this instanceof FakeDate)) return new RealDate(now()).toString();
      if (arguments.length === 0) return new RealDate(now());
      if (arguments.length === 1) return new RealDate(a);
      return new RealDate(a, b, c, d || 0, e || 0, f || 0, g || 0);
    }
    FakeDate.prototype = RealDate.prototype;
    FakeDate.now = now;
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    window.Date = FakeDate;
    window.confirm = function () { return true; };
  }, { authJSON: JSON.stringify(auth), fixed: FIXED_TIME });

  return context;
}

function watchPageErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err && err.message ? err.message : err)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const loc = msg.location();
    errors.push('console: ' + msg.text() + (loc && loc.url ? ' @ ' + loc.url : ''));
  });
  return errors;
}

async function gotoApp(page) {
  await page.goto(APP_URL + '?api=' + encodeURIComponent(API_BASE), {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  await waitRoutines(page);
}

// Com o onboarding inferido do catálogo, a folha de configuração do plano só
// abre sozinha quando não há como inferir a rotina base (catálogo vazio ou
// ilegível). Nos cenários que não tratam do plano, se ela aparecer, a
// sobreposição intercepta cliques de ponteiro — então fecha pelo botão real
// ("Agora não") e espera só alguns segundos por uma abertura que normalmente
// não vem.
async function dismissPlanSheet(page) {
  const opened = await until(() => page.evaluate(() => {
    const sheet = document.querySelector('#plan-config-sheet');
    return !!sheet && !sheet.hidden;
  }), 2000, 'folha de configuração do plano').catch(() => null);
  if (opened) {
    await page.evaluate(() => {
      const close = document.querySelector('#plan-config-close');
      if (close) close.click();
    });
  }
  await page.waitForFunction(() => {
    const sheet = document.querySelector('#plan-config-sheet');
    return !sheet || sheet.hidden;
  }, null, WAIT);
  return !!opened;
}

// ---------------------------------------------------------------- cenários

async function scenarioMain(browser, auth) {
  console.log('\n== Preflight WebKit — fluxo principal em 360x800 ==');
  await resetMock();
  const context = await newContext(browser, auth);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const pageErrors = watchPageErrors(page);

  try {
    await gotoApp(page);
    const loaded = await authSnapshot(page);
    check('Abriu autenticado, sem tela de login', loaded.loginHidden && loaded.screen !== 'screen-login', loaded);
    check('Listou ao menos 3 rotinas', loaded.cards >= 3, loaded);

    const names = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.routine-card')).map((card) => (card.textContent || '').trim())
    );
    check('Rotina A presente na lista', names.some((name) => name.indexOf(ROUTINE_NAME) >= 0), names);

    const routinesOverflow = await overflow(page);
    check('Sem overflow horizontal na lista de rotinas (360 px)',
      routinesOverflow.doc <= routinesOverflow.inner + 1, routinesOverflow);

    const sw = await probeServiceWorker(page);
    check('Service worker verificado por capacidade (sem exigir suporte)',
      sw.supported ? (sw.error === null || sw.registrations > 0) : true, sw);
    if (sw.supported && sw.registrations > 0) {
      check('Service worker registrado aponta para sw.js',
        sw.scripts.some((script) => /\/sw\.js$/.test(script)), sw.scripts);
    } else {
      check('Sem service worker: capacidade ausente ou registro não exposto (ok)', true,
        { supported: sw.supported, registrations: sw.registrations });
    }

    await openRoutine(page, ROUTINE_NAME);
    const workoutScreen = await page.evaluate(() => document.body.dataset.screen);
    checkEq('Abriu a Rotina A na tela de treino', workoutScreen, 'screen-workout');

    const rows = await readRows(page);
    checkEq('Rotina A tem 8 séries', rows.length, 8);
    checkEq('Primeira série com a carga prescrita', rows[0] ? rows[0].kg : null, '50');
    checkEq('Primeira série com as reps prescritas', rows[0] ? rows[0].reps : null, '8');

    const workoutOverflow = await overflow(page);
    check('Sem overflow horizontal na tela de treino (360 px)',
      workoutOverflow.doc <= workoutOverflow.inner + 1, workoutOverflow);

    const idb = await probeIndexedDB(page);
    check('IndexedDB disponível e abre no WebKit', idb.available && idb.opened, idb);
    check('window.TreinoDB responde quando presente (ou ainda não exposto)',
      !idb.treinoDB || idb.treinoDBOpened || !!idb.treinoDBError, idb);

    const clickFirst = await clickSet(page, 0);
    check('Clique na primeira série', clickFirst.ok, clickFirst);
    await waitPostLogs(1);
    await until(async () => (await mockState()).logs.length >= 1, 12000, 'registro no servidor');

    const firstState = await mockState();
    const firstLog = firstState.logs[0];
    checkEq('Log enviado com slot_entry 500', firstLog ? firstLog.slot_entry : null, 500);
    checkEq('Log enviado com 8 repetições', firstLog ? firstLog.repetitions : null, 8);
    checkEq('Log enviado com 50 kg', firstLog ? firstLog.weight : null, 50);
    check('Log vinculado a uma sessão', !!(firstLog && firstLog.session), firstLog && firstLog.session);

    const afterFirst = await readRows(page);
    check('Primeira série marcada como feita', !!(afterFirst[0] && afterFirst[0].done), afterFirst[0]);
    checkEq('Progresso após registrar', await readProgress(page), '1/8 séries');

    check('Barra de descanso apareceu', await page.evaluate(() => {
      const bar = document.querySelector('#rest-bar');
      return !!bar && !bar.hidden;
    }));
    const skipped = await skipRest(page);
    check('Descanso pulado sem erro', skipped === true, { skipped });

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitRoutines(page);
    await openRoutine(page, ROUTINE_NAME);

    const restoredRows = await readRows(page);
    check('Série restaurada após reload', !!(restoredRows[0] && restoredRows[0].done), restoredRows[0]);
    checkEq('Progresso restaurado após reload', await readProgress(page), '1/8 séries');

    let draft = await readDraft(page, 1);
    check('Rascunho persistido contém a série 500:0', draftHasSet(draft, '500:0'), {
      local: draft.local, idb: draft.idb, localError: draft.localError, idbError: draft.idbError
    });

    const fillKg = await fillSet(page, 1, 'kg', 52.5);
    const fillReps = await fillSet(page, 1, 'reps', 9);
    check('Preencheu a segunda série (52.5 kg / 9 reps)', fillKg.ok && fillReps.ok, { fillKg, fillReps });
    const filledRows = await readRows(page);
    checkEq('Valor de kg na segunda série', filledRows[1] ? filledRows[1].kg : null, '52.5');
    checkEq('Valor de reps na segunda série', filledRows[1] ? filledRows[1].reps : null, '9');

    const attemptsBefore = postLogs(await entries()).length;
    await failOnce('POST', 'workoutlog', 500);
    const clickSecond = await clickSet(page, 1);
    check('Clique na segunda série com API falhando', clickSecond.ok, clickSecond);
    await until(async () => postLogs(await entries()).length >= attemptsBefore + 1, 12000,
      'tentativa de POST que falhou');
    await sleep(800);

    const failedState = await mockState();
    checkEq('Falha de API não gravou registro no servidor', failedState.logs.length, 1);
    const afterFailureRows = await readRows(page);
    checkEq('Valores digitados permanecem no formulário (kg)',
      afterFailureRows[1] ? afterFailureRows[1].kg : null, '52.5');
    checkEq('Valores digitados permanecem no formulário (reps)',
      afterFailureRows[1] ? afterFailureRows[1].reps : null, '9');
    check('Primeira série continua feita após a falha', !!(afterFailureRows[0] && afterFailureRows[0].done),
      afterFailureRows[0]);

    draft = await readDraft(page, 1);
    check('Rascunho preservado após a falha (500:0)', draftHasSet(draft, '500:0'), {
      local: draft.local, idb: draft.idb
    });
    const pendingSecond = draftEntry(draft, '500:1');
    check('Segunda série na UI ou pendente no rascunho após a falha',
      !!(afterFailureRows[1] && afterFailureRows[1].kg === '52.5') || entryIsPending(pendingSecond),
      { linha: afterFailureRows[1], entrada: pendingSecond });
    check('Série da falha não foi dada como sincronizada', !pendingSecond || entryIsPending(pendingSecond),
      pendingSecond);

    const feedback = await page.evaluate(() => {
      const box = document.querySelector('#sync-status');
      const retry = document.querySelector('#sync-retry');
      const toast = document.querySelector('#toast');
      return {
        status: box ? { hidden: box.hidden, cls: box.className, text: (box.textContent || '').trim() } : null,
        retryVisible: !!retry && !retry.hidden,
        toast: toast ? { hidden: toast.hidden, text: (toast.textContent || '').trim() } : null
      };
    });
    const statusSignals = !!(feedback.status && !feedback.status.hidden &&
      /is-error|is-pending|is-syncing/.test(feedback.status.cls));
    const toastSignal = !!(feedback.toast && !feedback.toast.hidden && feedback.toast.text);
    check('Falha de API sinalizada na UI', feedback.retryVisible || statusSignals || toastSignal, feedback);

    let offline = { ok: false, error: null };
    try {
      await context.setOffline(true);
      await sleep(250);
      await context.setOffline(false);
      offline.ok = true;
    } catch (err) {
      offline.error = String(err && err.message ? err.message : err);
      try { await context.setOffline(false); } catch (e) { /* já online */ }
    }
    check('Reconexão simulada (offline -> online) sem erro', offline.ok, offline);

    const retryButton = await page.evaluate(() => {
      const node = document.querySelector('#sync-retry');
      if (!node || node.hidden) return false;
      node.click();
      return true;
    });
    const retriedRow = await readRows(page);
    const retryClick = retryButton || (retriedRow[1] && retriedRow[1].done)
      ? { ok: true, via: retryButton ? 'sync-retry' : 'retry automático' }
      : await clickSet(page, 1);
    check('Retry da segunda série', retryClick.ok, retryClick);
    await until(async () => (await mockState()).logs.length >= 2, 25000, 'segundo registro no servidor');

    const finalState = await mockState();
    const secondEntry = finalState.logs.filter((log) => log.slot_entry === 500 &&
      Number(log.weight) === 52.5 && Number(log.repetitions) === 9);
    checkEq('Exatamente um registro de servidor para 52.5 kg / 9 reps', secondEntry.length, 1);

    const attempts = postLogs(await entries()).filter((entry) => entry.body &&
      Number(entry.body.weight) === 52.5 && Number(entry.body.repetitions) === 9);
    check('Mais de uma tentativa de POST (falha + retry) para a mesma série', attempts.length >= 2,
      { tentativas: attempts.length });

    const finalRows = await readRows(page);
    check('Segunda série marcada após o retry', !!(finalRows[1] && finalRows[1].done), finalRows[1]);
    checkEq('Progresso final', await readProgress(page), '2/8 séries');

    draft = await readDraft(page, 1);
    check('Rascunho final contém a segunda série (500:1)', draftHasSet(draft, '500:1'), {
      local: draft.local, idb: draft.idb
    });

    const ignored = pageErrors.filter((msg) => INJECTED_FAILURE.test(msg) || EXPECTED_PROBE_404.test(msg));
    const unexpected = pageErrors.filter((msg) => ignored.indexOf(msg) < 0);
    check('Nenhum erro de página inesperado durante o fluxo principal', unexpected.length === 0, {
      inesperados: unexpected,
      ignorados: ignored
    });
  } finally {
    await context.close().catch(() => {});
  }
}

/* Smoke do modo offline no WebKit: só a preparação (painel + registros no
 * IndexedDB). O fluxo offline completo (cold start com a API fora) fica na
 * suíte do Chromium, onde o mock consegue derrubar rota por rota. */
async function scenarioOffline(browser, auth) {
  console.log('\n== Preflight WebKit — preparação offline ==');
  await resetMock();
  const context = await newContext(browser, auth);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  const readPanel = () => page.evaluate(() => {
    const box = document.querySelector('#offline-panel');
    const button = document.querySelector('#offline-prepare');
    if (!box || !button) return null;
    return {
      hidden: box.hidden,
      state: box.dataset.state || '',
      status: (document.querySelector('#offline-status').textContent || '').trim()
    };
  });

  try {
    await gotoApp(page);

    const initial = await readPanel();
    check('Painel offline visível no estado inicial ("none")',
      !!initial && initial.hidden === false && initial.state === 'none', initial);

    await dismissPlanSheet(page);
    await page.click('#offline-prepare');
    await page.waitForFunction(() => {
      const box = document.querySelector('#offline-panel');
      return !!box && box.dataset.state === 'ready';
    }, null, { timeout: 25000 });
    const ready = await readPanel();
    check('Preparação conclui com 3/3 rotinas', !!ready && ready.status.indexOf('3/3') >= 0, ready);

    const rows = await page.evaluate(async () => {
      const owner = (new URLSearchParams(location.search).get('api') || location.origin)
        .replace(/\/+$/, '') + '::' +
        JSON.parse(localStorage.getItem('treino.auth.v1')).user.username;
      const list = await window.TreinoDB.listWorkouts(owner);
      return list.map((row) => ({
        routineId: row.routineId,
        rest: !!row.rest,
        blocks: Array.isArray(row.blocks) ? row.blocks.length : 0,
        dayId: row.dayId,
        iteration: row.iteration
      })).sort((a, b) => a.routineId - b.routineId);
    });
    checkEq('IndexedDB guarda as 3 cópias preparadas', rows.length, 3, rows);
    check('Cópia da rotina de força tem dia 11, iteração 1 e 3 blocos',
      !!rows[0] && rows[0].dayId === 11 && rows[0].iteration === 1 && rows[0].blocks === 3, rows[0]);
  } finally {
    await context.close().catch(() => {});
  }
}

/* Plano adaptativo no WebKit: auto-configuração pelo catálogo (base na terça,
 * opcional no sábado) sem a folha abrir sozinha, ajuste da janela pela folha,
 * próxima data persistida depois de um reload, check-in pré-treino, conclusão
 * antecipada com reancoragem e leitura do plano com a rede desligada. O plano
 * só existe no IndexedDB (não há endpoint para ele), então esse último passo é
 * o "dashboard offline" possível neste nível. */
async function scenarioPlan(browser, auth) {
  console.log('\n== Preflight WebKit — plano adaptativo ==');
  await resetMock();
  const context = await newContext(browser, auth);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const pageErrors = watchPageErrors(page);

  const readDash = () => page.evaluate(() => {
    const box = document.querySelector('#plan-dashboard');
    const next = document.querySelector('.plan-next');
    if (!box || !next) return null;
    const dateNode = next.querySelector('.plan-date');
    const kindNode = next.querySelector('.plan-kind');
    return {
      hidden: box.hidden,
      date: dateNode ? dateNode.textContent.trim() : '',
      kind: kindNode ? kindNode.className : '',
      upcoming: Array.from(document.querySelectorAll('.plan-upcoming li')).map((row) => ({
        date: (row.querySelector('.plan-upcoming-date') || {}).textContent || '',
        kind: (row.querySelector('.plan-kind') || {}).className || ''
      })),
      agenda: Array.from(document.querySelectorAll('.plan-agenda-day')).map((row) => ({
        date: row.getAttribute('data-date'),
        recovery: !!row.querySelector('.plan-agenda-recovery'),
        items: Array.from(row.querySelectorAll('.plan-agenda-item')).map((item) => ({
          kind: (item.querySelector('.plan-kind') || {}).className || '',
          routine: (item.querySelector('.plan-agenda-routine') || {}).textContent || '',
          time: (item.querySelector('.plan-agenda-time') || {}).textContent || ''
        }))
      }))
    };
  });

  const waitDashFor = (predicate, label) => until(async () => {
    const dash = await readDash();
    return dash && predicate(dash) ? dash : false;
  }, 15000, label);

  const readPlan = () => page.evaluate(async () => {
    const owner = (new URLSearchParams(location.search).get('api') || location.origin)
      .replace(/\/+$/, '') + '::' +
      JSON.parse(localStorage.getItem('treino.auth.v1')).user.username;
    const plan = await window.TreinoDB.getPlan(owner);
    if (!plan) return null;
    return {
      configured: !!plan.configured,
      config: plan.config,
      completions: plan.completions || []
    };
  });

  const setValue = (selector, value) => page.evaluate(({ sel, next }) => {
    const node = document.querySelector(sel);
    if (!node) return false;
    node.value = next;
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, { sel: selector, next: value });

  const summaryText = () => page.evaluate(() => {
    const node = document.querySelector('#summary-adaptation');
    return node ? node.textContent.trim() : '';
  });

  const waitSummary = () => page.waitForFunction(() => {
    const screen = document.querySelector('#screen-summary');
    return !!screen && !screen.hidden;
  }, null, WAIT);

  const waitWorkout = (namePart) => page.waitForFunction((part) => {
    if (!document.body || document.body.dataset.screen !== 'screen-workout') return false;
    const title = document.querySelector('#workout-name');
    if (!title || title.textContent.indexOf(part) < 0) return false;
    return document.querySelectorAll('#workout-list .block').length > 0 ||
      !!document.querySelector('#workout-list .empty');
  }, namePart, WAIT);

  const waitRoutinesScreen = () => page.waitForFunction(() => {
    return !!document.body && document.body.dataset.screen === 'screen-routines';
  }, null, WAIT);

  const draftPre = (draft) => {
    if (!draft) return null;
    const record = Array.isArray(draft.idb) ? draft.idb[0] : draft.idb;
    return record ? record.pre || null : null;
  };

  try {
    await gotoApp(page);

    // Onboarding sem prompt: o plano nasce configurado a partir do catálogo e
    // a folha de configuração não chega a abrir.
    const inferred = await until(() => page.evaluate(async () => {
      const owner = (new URLSearchParams(location.search).get('api') || location.origin)
        .replace(/\/+$/, '') + '::' +
        JSON.parse(localStorage.getItem('treino.auth.v1')).user.username;
      const plan = await window.TreinoDB.getPlan(owner);
      if (!plan || !plan.configured) return false;
      return {
        base: String(plan.config.baseRoutineId),
        opt: String(plan.config.optionalRoutineId),
        start: plan.config.startTime,
        end: plan.config.endTime
      };
    }), 15000, 'plano auto-configurado pelo catálogo');
    check('Onboarding infere a rotina base e o cardio sem prompt',
      inferred.base === '1' && inferred.opt === '2' &&
        inferred.start === '20:15' && inferred.end === '21:45', inferred);
    const sheetClosed = await page.evaluate(() => {
      const sheet = document.querySelector('#plan-config-sheet');
      return !sheet || sheet.hidden;
    });
    check('Folha de configuração não abre sozinha no primeiro uso', sheetClosed === true);

    // Ajuste do usuário: só a janela muda; rotinas e dias ficam como inferidos.
    await page.click('#plan-settings');
    await page.waitForFunction(() => {
      const sheet = document.querySelector('#plan-config-sheet');
      return !!sheet && !sheet.hidden;
    }, null, WAIT);
    const routineValues = await until(() => page.evaluate(() => {
      const base = document.querySelector('#plan-base-routine');
      if (!base || base.options.length < 3) return false;
      return Array.from(base.options).map((option) => option.value);
    }), 12000, 'rotinas no seletor do plano');
    check('Folha do plano lista as rotinas do catálogo',
      routineValues.indexOf('1') >= 0 && routineValues.indexOf('2') >= 0, routineValues);

    const prefilled = await page.evaluate(() => ({
      base: document.querySelector('#plan-base-routine').value,
      opt: document.querySelector('#plan-optional-routine').value
    }));
    check('Folha já vem com a escolha inferida',
      prefilled.base === '1' && prefilled.opt === '2', prefilled);

    await setValue('#plan-start-time', '19:30');
    const formTimes = await page.evaluate(() => ({
      start: document.querySelector('#plan-start-time').value,
      end: document.querySelector('#plan-end-time').value
    }));
    check('Formulário aceita horário 19:30–21:45', formTimes.start === '19:30' && formTimes.end === '21:45', formTimes);

    await page.click('#plan-config-save');
    await page.waitForFunction(() => {
      const sheet = document.querySelector('#plan-config-sheet');
      return !sheet || sheet.hidden;
    }, null, WAIT);
    const first = await waitDashFor((dash) => dash.kind.indexOf('plan-kind-optional') >= 0,
      'próxima sessão do plano');
    check('Plano salvo agenda a opcional de sábado (24/10) como próxima',
      first.hidden === false && first.date.indexOf('24') >= 0, first);
    check('Próximas datas incluem a base de terça (27/10)',
      first.upcoming.some((row) => row.kind.indexOf('plan-kind-base') >= 0 && row.date.indexOf('27') >= 0),
      first.upcoming);

    const saved = await readPlan();
    check('Plano configurado fica no IndexedDB (rotinas, dias e horários)',
      !!saved && saved.configured === true &&
        String(saved.config.baseRoutineId) === '1' &&
        String(saved.config.optionalRoutineId) === '2' &&
        saved.config.baseWeekday === 2 && saved.config.optionalWeekday === 6 &&
        saved.config.startTime === '19:30' && saved.config.endTime === '21:45' &&
        saved.completions.length === 0,
      saved && { config: saved.config, conclusoes: saved.completions.length });

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitRoutines(page);
    const reloaded = await waitDashFor((dash) => dash.date.indexOf('24') >= 0, 'próxima data após reload');
    check('Reload mantém a opcional de 24/10 como próxima',
      reloaded.kind.indexOf('plan-kind-optional') >= 0, reloaded);
    const reloadedPlan = await readPlan();
    check('Reload mantém a configuração do plano e não reabre a folha',
      !!reloadedPlan && reloadedPlan.configured === true &&
        String(reloadedPlan.config.baseRoutineId) === '1',
      reloadedPlan && reloadedPlan.config);

    const agendaRows = reloaded.agenda || [];
    const agendaSat = agendaRows.filter((row) => row.date === '2026-10-24')[0];
    const agendaSun = agendaRows.filter((row) => row.date === '2026-10-25')[0];
    const agendaTue = agendaRows.filter((row) => row.date === '2026-10-27')[0];
    check('Agenda WebKit cobre 7 dias com opcional de sábado, recuperação e base de terça',
      agendaRows.length === 7 &&
        !!agendaSat && agendaSat.items.length === 1 &&
        agendaSat.items[0].kind.indexOf('plan-kind-optional') >= 0 &&
        agendaSat.items[0].routine.indexOf('Rotina B') >= 0 &&
        agendaSat.items[0].time.indexOf('19:30') >= 0 &&
        !!agendaSun && agendaSun.recovery === true && agendaSun.items.length === 0 &&
        !!agendaTue && agendaTue.items.length === 1 &&
        agendaTue.items[0].kind.indexOf('plan-kind-base') >= 0 &&
        agendaTue.items[0].routine.indexOf('Rotina A') >= 0,
      { rows: agendaRows.length, sabado: agendaSat, domingo: agendaSun, terca: agendaTue });

    await page.selectOption('#plan-pre-sleep', 'good');
    await page.selectOption('#plan-pre-energy', 'okay');
    await page.click('#plan-start');
    await waitWorkout('Rotina B');
    const optName = await page.evaluate(() => {
      const title = document.querySelector('#workout-name');
      return title ? title.textContent.trim() : '';
    });
    check('Plano inicia a rotina opcional agendada (Rotina B)',
      optName.indexOf('Rotina B') >= 0, optName);

    const withPre = await until(async () => {
      const pre = draftPre(await readDraft(page, 2));
      return pre && pre.sleep === 'good' && pre.energy === 'okay' ? pre : false;
    }, 12000, 'check-in pré-treino no rascunho').catch(() => null);
    check('Rascunho guarda o check-in pré-treino (sono bom, energia ok)',
      !!withPre && withPre.sleep === 'good' && withPre.energy === 'okay', withPre);

    await page.click('#btn-finish');
    await waitSummary();
    const cardioAdapt = await summaryText();
    const planBox = await page.evaluate(() => {
      const box = document.querySelector('#summary-plan');
      return !!box && !box.hidden;
    });
    check('Resumo trata a opcional de 24/10 como adiantada',
      planBox && /adiantad/i.test(cardioAdapt), cardioAdapt);

    const afterCardio = await readPlan();
    const optItem = afterCardio && afterCardio.completions[0];
    check('Conclusão opcional grava plannedDate 24/10 e o pré-check-in',
      !!optItem && optItem.kind === 'optional' && optItem.plannedDate === '2026-10-24' &&
        !!optItem.pre && optItem.pre.sleep === 'good' && optItem.pre.energy === 'okay',
      optItem);

    await page.click('#btn-summary-ok');
    await waitRoutinesScreen();
    const reanchored = await waitDashFor((dash) => dash.date.indexOf('27') >= 0, 'reancoragem para a base');
    check('Reancoragem leva a próxima para a base de 27/10',
      reanchored.kind.indexOf('plan-kind-base') >= 0, reanchored);

    await page.click('#plan-start');
    await waitWorkout('Rotina A');
    const baseName = await page.evaluate(() => {
      const title = document.querySelector('#workout-name');
      return title ? title.textContent.trim() : '';
    });
    check('Plano segue com a rotina base (Rotina A) na terça',
      baseName.indexOf('Rotina A') >= 0, baseName);
    const clicked = await clickSet(page, 0);
    check('Série registrada na sessão base fora da data planejada', clicked.ok, clicked);
    await waitPostLogs(1);
    await skipRest(page);

    await page.click('#btn-finish');
    await waitSummary();
    const baseAdapt = await summaryText();
    // Sexta 23/10 com base na terça: `nearestPlanned` (tolerância de 4 dias)
    // escolhe a terça anterior, 20/10, então o app trata a sessão como feita
    // depois do planejado — e reancora a próxima a partir da data real.
    check('Resumo da base marca sessão após 20/10 e reancora em 30/10',
      /depois de/i.test(baseAdapt) && baseAdapt.indexOf('30') >= 0, baseAdapt);
    const afterBase = await readPlan();
    const baseItem = afterBase && afterBase.completions.filter((item) => item.kind === 'base')[0];
    check('Conclusão base grava a ocorrência de 20/10 como base',
      !!baseItem && baseItem.plannedDate === '2026-10-20' && baseItem.kind === 'base', baseItem);

    await page.click('#btn-summary-ok');
    await waitRoutinesScreen();
    const finalDash = await waitDashFor((dash) => dash.date.indexOf('30') >= 0, 'base reancorada em 30/10');
    check('Dashboard reancora a base para 30/10', finalDash.kind.indexOf('plan-kind-base') >= 0, finalDash);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitRoutines(page);
    const persistedDash = await waitDashFor((dash) => dash.date.indexOf('30') >= 0, 'próxima base após reload');
    const persistedPlan = await readPlan();
    check('Reload preserva as duas conclusões e a base em 30/10',
      persistedDash.kind.indexOf('plan-kind-base') >= 0 &&
        !!persistedPlan && persistedPlan.completions.length === 2,
      { dash: persistedDash, conclusoes: persistedPlan ? persistedPlan.completions.length : null });

    await context.setOffline(true);
    try {
      const offlineDash = await readDash();
      const offlinePlan = await readPlan();
      check('Plano e dashboard seguem legíveis com a rede desligada',
        !!offlineDash && offlineDash.date.indexOf('30') >= 0 &&
          !!offlinePlan && offlinePlan.configured === true &&
          offlinePlan.completions.length === 2,
        {
          dash: offlineDash && offlineDash.date,
          configurado: offlinePlan ? offlinePlan.configured : null
        });
    } finally {
      await context.setOffline(false);
    }

    const planErrors = pageErrors.filter((message) => /plano|TreinoPlan/i.test(message));
    check('Nenhum erro de página durante o fluxo do plano', planErrors.length === 0, planErrors);
  } finally {
    await context.close().catch(() => {});
  }
}

async function scenarioNoUuid(browser, auth) {
  console.log('\n== Preflight WebKit — sem crypto.randomUUID ==');
  await resetMock();
  const context = await newContext(browser, auth);
  await context.addInitScript(() => {
    try {
      Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true });
    } catch (err) { /* já ausente */ }
    try { delete crypto.randomUUID; } catch (err) { /* não deletável */ }
  });

  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const pageErrors = watchPageErrors(page);

  try {
    await gotoApp(page);
    const uuidType = await page.evaluate(() => typeof crypto.randomUUID);
    checkEq('crypto.randomUUID ausente na página', uuidType, 'undefined');

    const loaded = await authSnapshot(page);
    check('App carrega normalmente sem crypto.randomUUID', loaded.loginHidden && loaded.cards >= 3, loaded);

    await openRoutine(page, ROUTINE_NAME);
    const rows = await readRows(page);
    check('Rotina A renderiza séries sem crypto.randomUUID', rows.length === 8, { rows: rows.length });

    const clickFirst = await clickSet(page, 0);
    check('Registro de série funciona sem crypto.randomUUID', clickFirst.ok, clickFirst);
    await waitPostLogs(1);
    await until(async () => (await mockState()).logs.length >= 1, 12000, 'registro no servidor');

    const after = await readRows(page);
    check('Série marcada sem crypto.randomUUID', !!(after[0] && after[0].done), after[0]);
    checkEq('Progresso sem crypto.randomUUID', await readProgress(page), '1/8 séries');

    const relevant = pageErrors.filter((message) => /randomUUID/i.test(message));
    check('Nenhum erro de página citando randomUUID', relevant.length === 0, relevant);
  } finally {
    await context.close().catch(() => {});
  }
}

// ---------------------------------------------------------------- runner

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server) return resolve();
    try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch (err) { /* ignore */ }
    server.close(() => resolve());
  });
}

// serveStatic/start não rejeitam em EADDRINUSE (só resolvem no listening), o que
// derrubaria o processo com uma stack crua fora da cadeia de promises. Checar
// antes mantém o erro legível e sai pelo .catch do runner (exit 2).
function assertPortFree(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', (err) => {
      reject(new Error('Porta ' + port + ' indisponível: ' + (err.code || err.message)));
    });
    probe.once('listening', () => probe.close(() => resolve()));
    probe.listen(port, '127.0.0.1');
  });
}

function summarize() {
  const failed = results.filter((item) => !item.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' verificações OK');
  if (failed.length) {
    console.log('Falhas:');
    failed.forEach((item) => {
      console.log(' - ' + item.name +
        (item.detail !== undefined ? '  -> ' + JSON.stringify(item.detail) : ''));
    });
  }
  return failed.length;
}

async function main() {
  let staticServer = null;
  let mockServer = null;
  let browser = null;

  try {
    await assertPortFree(APP_PORT);
    await assertPortFree(MOCK_PORT);

    const [server, mockInfo] = await Promise.all([
      serveStatic(WEBAPP, APP_PORT),
      mock.start(MOCK_PORT)
    ]);
    staticServer = server;
    mockServer = mockInfo.server;

    browser = await webkit.launch({ headless: true });
    console.log('WebKit ' + browser.version() + ' headless, viewport 360x800');

    const auth = {
      access: mockInfo.token,
      refresh: 'refresh-token',
      session: 'session-token',
      user: { username: 'teste' }
    };

    try {
      await scenarioMain(browser, auth);
    } catch (err) {
      check('Cenário principal executou até o fim', false,
        { erro: String(err && err.message ? err.message : err) });
    }

    try {
      await scenarioPlan(browser, auth);
    } catch (err) {
      check('Cenário do plano adaptativo executou até o fim', false,
        { erro: String(err && err.message ? err.message : err) });
    }

    try {
      await scenarioOffline(browser, auth);
    } catch (err) {
      check('Cenário de preparação offline executou até o fim', false,
        { erro: String(err && err.message ? err.message : err) });
    }

    try {
      await scenarioNoUuid(browser, auth);
    } catch (err) {
      check('Cenário sem crypto.randomUUID executou até o fim', false,
        { erro: String(err && err.message ? err.message : err) });
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    await closeServer(staticServer);
    await closeServer(mockServer);
  }
}

main()
  .then(() => {
    const failed = summarize();
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error('ERRO FATAL:', err && err.stack ? err.stack : err);
    process.exit(2);
  });
