'use strict';
/* Mock da API wger v2 + allauth headless.
 * Payloads enlatados para os cenários da suíte. Sem dependências externas.
 * Estado em memória para workoutlog/workoutsession (ids numéricos ou UUID
 * enviados pelo cliente).
 * Endpoints de controle (fora de /api): /__log, /__reset, /__fail, /__state. */

const http = require('http');

const TOKEN = 'header.' + Buffer.from(JSON.stringify({ exp: 4102444800, user_id: 1 })).toString('base64url') + '.signature';

const log = [];
const failures = [];

function setItem(slotEntryId, exercise, weight, rest, rir, reps, unit) {
  return {
    slot_entry_id: slotEntryId,
    exercise: exercise,
    sets: 1,
    weight: weight,
    weight_unit: 1,
    repetitions: reps,
    repetitions_unit: unit || 1,
    rir: rir == null ? null : String(rir),
    rest: String(rest),
    type: 'normal',
    text_repr: '',
    comment: 'Exercício ' + exercise,
    max_weight: null,
    max_repetitions: null,
    rpe: null
  };
}

function day(id, routine, iteration, date, weight, rest, rir, isRest) {
  const d = {
    date: date,
    iteration: iteration,
    label: 'Semana ' + iteration,
    day: {
      id: id,
      routine: routine,
      order: iteration,
      name: 'Dia ' + iteration,
      description: isRest ? 'Caminhe e durma bem.' : '',
      is_rest: !!isRest,
      need_logs_to_advance: false,
      type: isRest ? 'rest' : 'gym',
      config: {}
    },
    slots: []
  };
  if (isRest) return d;
  d.slots = [
    {
      comment: '',
      is_superset: false,
      exercises: [10],
      sets: [
        setItem(500, 10, weight, rest, rir, '8'),
        setItem(500, 10, weight, rest, rir, '8'),
        setItem(500, 10, weight, rest, rir, '8')
      ]
    },
    {
      comment: 'Rosca + tríceps',
      is_superset: true,
      exercises: [11, 12],
      sets: [
        setItem(501, 11, 30, rest, rir, '10'),
        setItem(502, 12, 20, rest, rir, '10'),
        setItem(501, 11, 30, rest, rir, '10'),
        setItem(502, 12, 20, rest, rir, '10')
      ]
    },
    {
      comment: 'Aquecimento — barra vazia',
      is_superset: false,
      exercises: [13],
      sets: [Object.assign(setItem(503, 13, null, 30, null, '15'), { type: 'warmup' })]
    }
  ];
  return d;
}

function cardioDay() {
  return {
    date: '2026-10-23',
    iteration: 3,
    label: 'Semana 1',
    day: {
      id: 30,
      routine: 2,
      order: 1,
      name: 'Cardio',
      description: '',
      is_rest: false,
      need_logs_to_advance: false,
      type: 'cardio',
      config: {}
    },
    slots: [{
      comment: 'Esteira — moderado',
      is_superset: false,
      exercises: [20],
      sets: [setItem(600, 20, null, 0, null, '10', 4)]
    }]
  };
}

const sequences = {
  1: [
    day(11, 1, 1, '2026-10-23', 50, 40, 2, false),
    day(12, 1, 2, '2026-10-24', 51.25, 80, 1, false)
  ],
  2: [cardioDay()],
  3: [day(31, 3, 1, '2026-10-23', null, 0, null, true)]
};

const routines = [
  { id: 1, name: 'Rotina A — Força', description: 'Teste' },
  { id: 2, name: 'Rotina B — Cardio', description: 'Teste' },
  { id: 3, name: 'Rotina C — Descanso', description: 'Teste' }
];

const templates = [
  { id: 9, name: 'Template — Full Body', description: 'Modelo', is_template: true }
];

let nextLogId = 1000;
let nextSessionId = 900;

const logs = new Map();
const sessions = new Map();

function allocateId(map, next) {
  while (map.has(String(next))) next += 1;
  return next;
}

function coerceId(raw) {
  return /^\d+$/.test(String(raw)) ? Number(raw) : String(raw);
}

function clientIdOf(body) {
  if (!body || typeof body !== 'object') return null;
  return typeof body.id === 'string' && body.id ? body.id : null;
}

function duplicateId(id) {
  return { detail: 'id duplicado', id: ['Registro com id ' + id + ' já existe.'] };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS'
};

function json(res, status, body) {
  const payload = body == null ? '' : JSON.stringify(body);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, CORS_HEADERS));
  res.end(payload);
}

function noContent(res) {
  res.writeHead(204, CORS_HEADERS);
  res.end();
}

function simulatedFailure(res, status) {
  if (status === 204 || status === 205) {
    res.writeHead(status, CORS_HEADERS);
    return res.end();
  }
  return json(res, status, { detail: 'falha simulada' });
}

function start(port) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = url.pathname;
      let body = null;
      if (raw) { try { body = JSON.parse(raw); } catch (e) { body = raw; } }

      if (req.method === 'OPTIONS') return json(res, 204, null);

      if (path === '/__log') return json(res, 200, { entries: log, token: TOKEN });
      if (path === '/__reset') {
        log.length = 0;
        failures.length = 0;
        logs.clear();
        sessions.clear();
        nextLogId = 1000;
        nextSessionId = 900;
        return json(res, 200, { ok: true });
      }
      if (path === '/__state') {
        return json(res, 200, { sessions: Array.from(sessions.values()), logs: Array.from(logs.values()) });
      }
      if (path === '/__fail') {
        failures.push({
          method: body && body.method ? body.method : null,
          match: (body && body.match) || '',
          count: body && body.count ? body.count : 1,
          status: body && body.status ? body.status : 500,
          after: !!(body && body.after)
        });
        return json(res, 200, { ok: true });
      }

      // allauth headless
      if (req.method === 'POST' && path === '/allauth/app/v1/auth/login') {
        log.push({ method: req.method, path: path + url.search, body: body });
        const ok = body && body.username === 'teste' && body.password === 'segredo';
        if (!ok) {
          return json(res, 400, { errors: [{ message: 'Unable to log in with provided credentials.', code: 'invalid' }] });
        }
        return json(res, 200, {
          meta: { access_token: TOKEN, refresh_token: 'refresh-token', session_token: 'session-token' },
          data: { user: { username: 'teste' } }
        });
      }
      if (req.method === 'POST' && path === '/allauth/app/v1/tokens/refresh') {
        log.push({ method: req.method, path: path + url.search, body: body });
        if (!body || body.refresh_token !== 'refresh-token') {
          return json(res, 401, { errors: [{ message: 'Invalid refresh token.', code: 'invalid' }] });
        }
        return json(res, 200, {
          data: { access_token: TOKEN, refresh_token: 'refresh-token' }
        });
      }

      if (!path.startsWith('/api/v2/')) return json(res, 404, { detail: 'no route' });

      const rest = path.slice('/api/v2/'.length);
      log.push({ method: req.method, path: path + url.search, body: body });

      const failure = failures.find((f) =>
        f.count > 0 &&
        (!f.method || f.method === req.method) &&
        rest.indexOf(f.match) >= 0
      );

      // Falha "after": a rota executa e grava o estado normalmente, mas a
      // resposta devolvida é a falha programada. As funções abaixo centralizam
      // a escrita da resposta para que nenhuma rota escape da interceptação.
      let pendingFailure = null;
      function reply(status, payload) {
        if (pendingFailure != null) return simulatedFailure(res, pendingFailure);
        return json(res, status, payload);
      }
      function replyNoContent() {
        if (pendingFailure != null) return simulatedFailure(res, pendingFailure);
        return noContent(res);
      }

      if (failure) {
        failure.count -= 1;
        if (failure.after) pendingFailure = failure.status;
        else return simulatedFailure(res, failure.status);
      }

      let m;
      if (req.method === 'GET' && rest === 'routine/') {
        const filtered = url.searchParams.get('is_template') === 'false';
        const results = filtered ? routines : routines.concat(templates);
        return reply(200, { count: results.length, results: results });
      }
      if (req.method === 'GET' && (m = /^routine\/(\d+)\/date-sequence-gym\/$/.exec(rest))) {
        const seq = sequences[Number(m[1])];
        return seq ? reply(200, seq) : reply(404, { detail: 'not found' });
      }
      if (req.method === 'GET' && rest === 'exercise-translation/') {
        const lang = url.searchParams.get('language');
        if (lang === '2') {
          return reply(200, { results: [
            { exercise: 10, name: 'Bench Press', language: 2 }
          ] });
        }
        if (lang === '4') {
          return reply(200, { results: [
            { exercise: 10, name: 'Press de banca', language: 4 }
          ] });
        }
        return reply(200, { results: [
          { exercise: 10, name: 'Supino reto', language: 7 },
          { exercise: 11, name: 'Rosca direta', language: 7 },
          { exercise: 12, name: 'Tríceps testa', language: 7 },
          { exercise: 13, name: 'Barra vazia', language: 7 },
          { exercise: 20, name: 'Corrida na esteira', language: 7 }
        ] });
      }
      if (req.method === 'GET' && rest === 'video/') return reply(200, { results: [] });
      if (req.method === 'GET' && rest === 'workoutlog/') {
        // Lista/filtro enlatados: preserva o comportamento dos testes antigos.
        if (url.searchParams.get('exercise__in')) {
          return reply(200, { results: [
            { id: 800, exercise: 10, date: '2026-10-20', weight: '45.00', repetitions: '8', repetitions_unit: 1 }
          ] });
        }
        return reply(200, { results: [] });
      }
      if (req.method === 'POST' && rest === 'workoutlog/') {
        const data = body && typeof body === 'object' ? body : {};
        const clientId = clientIdOf(data);
        if (clientId != null && logs.has(clientId)) return reply(400, duplicateId(clientId));
        let id = clientId;
        if (id == null) {
          nextLogId = allocateId(logs, nextLogId);
          id = nextLogId;
          nextLogId += 1;
        }
        const record = Object.assign({}, data, { id: id });
        logs.set(String(id), record);
        return reply(201, record);
      }
      if (req.method === 'POST' && rest === 'workoutsession/') {
        const data = body && typeof body === 'object' ? body : {};
        const clientId = clientIdOf(data);
        if (clientId != null && sessions.has(clientId)) return reply(400, duplicateId(clientId));
        let id = clientId;
        if (id == null) {
          nextSessionId = allocateId(sessions, nextSessionId);
          id = nextSessionId;
          nextSessionId += 1;
        }
        const record = Object.assign({}, data, { id: id });
        sessions.set(String(id), record);
        return reply(201, record);
      }

      const detail = /^(workoutlog|workoutsession)\/([^/]+)\/$/.exec(rest);
      if (detail) {
        const kind = detail[1];
        const key = String(detail[2]);
        const collection = kind === 'workoutlog' ? logs : sessions;
        if (req.method === 'GET') {
          const record = collection.get(key);
          return record ? reply(200, record) : reply(404, { detail: 'not found' });
        }
        if (req.method === 'PATCH') {
          const current = collection.get(key) || { id: coerceId(key) };
          const patch = body && typeof body === 'object' ? body : {};
          const record = Object.assign({}, current, patch, { id: current.id });
          collection.set(key, record);
          return reply(200, record);
        }
        if (req.method === 'DELETE') {
          collection.delete(key);
          if (kind === 'workoutsession') {
            Array.from(logs.keys()).forEach((logKey) => {
              const entry = logs.get(logKey);
              if (entry && String(entry.session) === key) logs.delete(logKey);
            });
          }
          return replyNoContent();
        }
      }
      return reply(404, { detail: 'no route: ' + req.method + ' ' + rest });
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, token: TOKEN })));
}

module.exports = { start, log };
