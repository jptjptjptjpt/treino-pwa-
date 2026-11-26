'use strict';

const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');

global.window = {};
require('../plan.js');

const P = global.window.TreinoPlan;
const PLAN_PATH = path.join(__dirname, '..', 'plan.js');

const BASE = 11;
const OPTIONAL = 22;
const TODAY = '2026-10-26';

let total = 0;
let passed = 0;
const failures = [];

function check(name, fn) {
  total++;
  try {
    fn();
    passed++;
  } catch (err) {
    failures.push(name + ': ' + (err && err.message ? err.message : String(err)));
  }
}

function plan() {
  const value = P.create('account-1');
  Object.assign(value.config, { baseRoutineId: BASE, optionalRoutineId: OPTIONAL });
  value.configured = true;
  return value;
}

function complete(value, id, date, routineId, extra) {
  return P.complete(value, Object.assign({
    id: id,
    date: date,
    routineId: routineId === undefined ? BASE : routineId
  }, extra || {}));
}

function occurrence(value, kind, today) {
  return P.occurrence(value, kind, today || TODAY);
}

function labels(value, weeks) {
  return P.upcoming(value, TODAY, weeks).map(function (item) { return item.kind + ':' + item.date; });
}

function datesOf(value, kind, weeks) {
  return P.upcoming(value, TODAY, weeks)
    .filter(function (item) { return item.kind === kind; })
    .map(function (item) { return item.date; });
}

function find(value, id) {
  return value.completions.filter(function (item) { return item.id === id; })[0];
}

function targetDay(value) {
  return P.cardioTarget(value, 'base') + '/' + P.cardioTarget(value, 'optional');
}

check('exposes the plan engine API on window.TreinoPlan', function () {
  assert.ok(P, 'window.TreinoPlan is missing');
  ['defaults', 'create', 'normalize', 'addDays', 'diffDays', 'nextWeekday', 'occurrence',
    'upcoming', 'routineKind', 'complete', 'updateCheckin', 'clearCheckins',
    'warmupVariant', 'cardioTarget', 'adaptation', 'inferConfig'].forEach(function (name) {
    assert.strictEqual(typeof P[name], 'function', name + ' should be a function');
  });
});

check('defaults() has a Tuesday base and an optional Saturday', function () {
  assert.deepStrictEqual(P.defaults(), {
    baseWeekday: 2,
    optionalWeekday: 6,
    startTime: '20:15',
    endTime: '21:45',
    baseRoutineId: null,
    optionalRoutineId: null,
    optionalTarget: 0.5,
    phase: 'conditioning'
  });
});

check('create() builds an empty unconfigured plan per account', function () {
  const first = P.create('account-1');
  assert.strictEqual(first.key, 'account-1');
  assert.strictEqual(first.ownerKey, 'account-1');
  assert.strictEqual(first.version, 1);
  assert.strictEqual(first.configured, false);
  assert.deepStrictEqual(first.completions, []);
  const second = P.create('account-2');
  second.config.baseWeekday = 5;
  assert.strictEqual(first.config.baseWeekday, 2, 'config must not be shared between plans');
});

check('the first base session lands on the next Tuesday', function () {
  assert.deepStrictEqual(occurrence(plan(), 'base'), {
    id: 'base-2026-10-27',
    kind: 'base',
    date: '2026-10-27',
    routineId: BASE,
    startTime: '20:15',
    endTime: '21:45'
  });
});

check('inferConfig matches the production routine names', function () {
  const config = P.inferConfig([
    { id: 22, name: 'Cardio — Esteira' },
    { id: 8, name: 'Treino 2 — Full Body' }
  ]);
  assert.strictEqual(config.baseRoutineId, 8);
  assert.strictEqual(config.optionalRoutineId, 22);
});

check('inferConfig falls back to the first routine and picks the cardio by name', function () {
  const config = P.inferConfig([
    { id: 1, name: 'Rotina A — Força' },
    { id: 2, name: 'Rotina B — Cardio' },
    { id: 3, name: 'Rotina C — Descanso' }
  ]);
  assert.strictEqual(config.baseRoutineId, 1);
  assert.strictEqual(config.optionalRoutineId, 2);
});

check('inferConfig prefers a full-body base over the others', function () {
  const config = P.inferConfig([
    { id: 5, name: 'Superiores' },
    { id: 4, name: 'Full Body A' },
    { id: 6, name: 'Pernas' }
  ]);
  assert.strictEqual(config.baseRoutineId, 4);
  assert.strictEqual(config.optionalRoutineId, null);
});

check('inferConfig accepts an upper-body routine when there is no full body', function () {
  const config = P.inferConfig([
    { id: 3, name: 'Pernas' },
    { id: 5, name: 'Treino de Superiores' }
  ]);
  assert.strictEqual(config.baseRoutineId, 5);
});

check('inferConfig keeps every other config default', function () {
  const config = P.inferConfig([{ id: 8, name: 'Treino 2 — Full Body' }, { id: 22, name: 'Cardio — Esteira' }]);
  assert.deepStrictEqual(Object.keys(config).sort(), Object.keys(P.defaults()).sort());
  assert.strictEqual(config.baseWeekday, 2);
  assert.strictEqual(config.optionalWeekday, 6);
  assert.strictEqual(config.startTime, '20:15');
  assert.strictEqual(config.endTime, '21:45');
  assert.strictEqual(config.optionalTarget, 0.5);
  assert.strictEqual(config.phase, 'conditioning');
});

check('inferConfig ignores templates', function () {
  const config = P.inferConfig([
    { id: 9, name: 'Full Body', is_template: true },
    { id: 8, name: 'Treino 2 — Full Body' },
    { id: 22, name: 'Cardio — Esteira', is_template: true }
  ]);
  assert.strictEqual(config.baseRoutineId, 8);
  assert.strictEqual(config.optionalRoutineId, null, 'a template must never become the optional routine');
});

check('inferConfig returns null when there is no usable routine', function () {
  assert.strictEqual(P.inferConfig([]), null);
  assert.strictEqual(P.inferConfig(null), null);
  assert.strictEqual(P.inferConfig(undefined), null);
  assert.strictEqual(P.inferConfig([{ id: 9, name: 'Full Body', is_template: true }]), null);
  assert.strictEqual(P.inferConfig([{ name: 'Sem id' }]), null);
});

check('inferConfig reads cardio from the name only, never the description', function () {
  const config = P.inferConfig([
    { id: 1, name: 'Treino 1 — Força', description: '20 min de esteira no fim' },
    { id: 2, name: 'Treino 2 — Full Body', description: 'cardio opcional depois da força' }
  ]);
  assert.strictEqual(config.baseRoutineId, 2);
  assert.strictEqual(config.optionalRoutineId, null);
});

check('inferConfig never repeats the base as the optional routine', function () {
  const config = P.inferConfig([{ id: 1, name: 'Full Body Cardio' }]);
  assert.strictEqual(config.baseRoutineId, 1);
  assert.strictEqual(config.optionalRoutineId, null);
});

check('inferConfig does not mutate the catalog', function () {
  const routines = [{ id: 8, name: 'Treino 2 — Full Body' }, { id: 22, name: 'Cardio — Esteira' }];
  const snapshot = JSON.parse(JSON.stringify(routines));
  P.inferConfig(routines);
  assert.deepStrictEqual(routines, snapshot);
});

check('the first optional session lands on the next Saturday', function () {
  assert.deepStrictEqual(occurrence(plan(), 'optional'), {
    id: 'optional-2026-10-31',
    kind: 'optional',
    date: '2026-10-31',
    routineId: OPTIONAL,
    startTime: '20:15',
    endTime: '21:45'
  });
});

check('upcoming mixes a weekly base with a fortnightly optional', function () {
  assert.deepStrictEqual(labels(plan()), [
    'base:2026-10-27',
    'optional:2026-10-31',
    'base:2026-11-03',
    'base:2026-11-10',
    'optional:2026-11-14',
    'base:2026-11-17',
    'optional:2026-11-28',
    'optional:2026-12-12'
  ]);
});

check('upcoming returns four base and four optional dates', function () {
  const value = plan();
  assert.deepStrictEqual(datesOf(value, 'base'),
    ['2026-10-27', '2026-11-03', '2026-11-10', '2026-11-17']);
  assert.deepStrictEqual(datesOf(value, 'optional'),
    ['2026-10-31', '2026-11-14', '2026-11-28', '2026-12-12']);
});

check('base dates are seven days apart', function () {
  const dates = datesOf(plan(), 'base');
  for (let i = 1; i < dates.length; i++) {
    assert.strictEqual(P.diffDays(dates[i], dates[i - 1]), 7, 'base gap ' + dates[i - 1] + ' -> ' + dates[i]);
  }
});

check('optional dates are fourteen days apart', function () {
  const dates = datesOf(plan(), 'optional');
  for (let i = 1; i < dates.length; i++) {
    assert.strictEqual(P.diffDays(dates[i], dates[i - 1]), 14, 'optional gap ' + dates[i - 1] + ' -> ' + dates[i]);
  }
});

check('upcoming defaults to four weeks, sorted, with matching ids and routine ids', function () {
  const value = plan();
  const items = P.upcoming(value, TODAY);
  assert.strictEqual(items.length, 8);
  assert.deepStrictEqual(items, P.upcoming(value, TODAY, 4), 'four weeks is the default window');
  items.forEach(function (item) {
    assert.strictEqual(item.id, item.kind + '-' + item.date);
    assert.strictEqual(item.routineId, item.kind === 'base' ? BASE : OPTIONAL);
    assert.strictEqual(item.startTime, '20:15');
    assert.strictEqual(item.endTime, '21:45');
  });
  for (let i = 1; i < items.length; i++) {
    assert.ok(items[i - 1].date <= items[i].date, 'upcoming must be sorted: ' + items[i - 1].date + ' then ' + items[i].date);
  }
  assert.deepStrictEqual(items[0], occurrence(value, 'base', items[0].date));
  assert.deepStrictEqual(items[1], occurrence(value, 'optional', items[1].date));
});

check('finishing early on Monday counts for the Tuesday slot', function () {
  const value = plan();
  complete(value, 'early', '2026-10-26', BASE);
  const item = find(value, 'early');
  assert.strictEqual(item.kind, 'base');
  assert.strictEqual(item.plannedDate, '2026-10-27');
  assert.strictEqual(item.date, '2026-10-26');
});

check('adaptation reports an early session and the next base', function () {
  const value = plan();
  complete(value, 'early', '2026-10-26', BASE);
  assert.deepStrictEqual(P.adaptation(value, 'early'), {
    early: true,
    late: false,
    plannedDate: '2026-10-27',
    actualDate: '2026-10-26',
    next: '2026-11-02'
  });
});

check('the next base re-anchors seven days after the early session', function () {
  const value = plan();
  complete(value, 'early', '2026-10-26', BASE);
  assert.strictEqual(occurrence(value, 'base').date, '2026-11-02');
  assert.strictEqual(occurrence(value, 'base').id, 'base-2026-11-02');
});

check('the replaced Tuesday disappears from upcoming', function () {
  const value = plan();
  complete(value, 'early', '2026-10-26', BASE);
  assert.deepStrictEqual(datesOf(value, 'base'),
    ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']);
  assert.deepStrictEqual(labels(value), [
    'optional:2026-10-31',
    'base:2026-11-02',
    'base:2026-11-09',
    'optional:2026-11-14',
    'base:2026-11-16',
    'base:2026-11-23',
    'optional:2026-11-28',
    'optional:2026-12-12'
  ]);
});

check('completing the same id twice is a no-op that returns the plan', function () {
  const value = plan();
  const first = P.complete(value, { id: 'dup', date: '2026-10-27', routineId: BASE });
  const second = P.complete(value, { id: 'dup', date: '2026-10-28', routineId: BASE });
  assert.strictEqual(first, value);
  assert.strictEqual(second, value);
  assert.strictEqual(value.completions.length, 1);
  assert.strictEqual(value.completions[0].date, '2026-10-27', 'the replay must not overwrite the first record');
});

check('finishing late on Friday still counts for the Tuesday slot', function () {
  const value = plan();
  complete(value, 'late', '2026-10-30', BASE);
  const item = find(value, 'late');
  assert.strictEqual(item.kind, 'base');
  assert.strictEqual(item.plannedDate, '2026-10-27');
  assert.strictEqual(item.date, '2026-10-30');
});

check('adaptation reports a late session and re-anchors from the real day', function () {
  const value = plan();
  complete(value, 'late', '2026-10-30', BASE);
  assert.deepStrictEqual(P.adaptation(value, 'late'), {
    early: false,
    late: true,
    plannedDate: '2026-10-27',
    actualDate: '2026-10-30',
    next: '2026-11-06'
  });
});

check('a late base moves the next base to the real day plus one week', function () {
  const value = plan();
  complete(value, 'late', '2026-10-30', BASE);
  assert.strictEqual(occurrence(value, 'base', '2026-10-30').date, '2026-11-06');
  assert.strictEqual(occurrence(value, 'base').date, '2026-11-06');
  assert.deepStrictEqual(datesOf(value, 'base'),
    ['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27']);
});

check('a base one day late is still late and stays inside the tolerance', function () {
  const value = plan();
  complete(value, 'wed', '2026-10-28', BASE);
  const item = find(value, 'wed');
  assert.strictEqual(item.kind, 'base');
  assert.strictEqual(item.plannedDate, '2026-10-27');
  assert.strictEqual(P.adaptation(value, 'wed').late, true);
});

check('a base three days late re-anchors the next base on the real day', function () {
  const value = plan();
  complete(value, 'thu', '2026-10-29', BASE);
  const item = find(value, 'thu');
  assert.strictEqual(item.kind, 'base');
  assert.strictEqual(item.plannedDate, '2026-10-27');
  assert.deepStrictEqual(P.adaptation(value, 'thu'), {
    early: false,
    late: true,
    plannedDate: '2026-10-27',
    actualDate: '2026-10-29',
    next: '2026-11-05'
  });
  assert.strictEqual(occurrence(value, 'base').date, '2026-11-05');
});

check('an optional four days early still counts for its slot', function () {
  const value = plan();
  complete(value, 'opt-early', '2026-11-04', OPTIONAL);
  const item = find(value, 'opt-early');
  assert.strictEqual(item.kind, 'optional');
  assert.strictEqual(item.plannedDate, '2026-11-07');
  assert.deepStrictEqual(P.adaptation(value, 'opt-early'), {
    early: true,
    late: false,
    plannedDate: '2026-11-07',
    actualDate: '2026-11-04',
    next: '2026-11-18'
  });
});

check('an optional five days past its slot is recorded as extra', function () {
  const value = plan();
  complete(value, 'sat', '2026-10-31', OPTIONAL);
  complete(value, 'thu', '2026-11-05', OPTIONAL);
  assert.strictEqual(find(value, 'sat').kind, 'optional');
  assert.strictEqual(find(value, 'sat').plannedDate, '2026-10-31');
  assert.strictEqual(find(value, 'thu').kind, 'extra');
  assert.strictEqual(find(value, 'thu').plannedDate, null);
});

check('stale completions do not build a backlog of sessions', function () {
  const value = plan();
  complete(value, 'old-base', '2026-09-01', BASE);
  complete(value, 'old-optional', '2026-08-01', OPTIONAL);
  assert.strictEqual(value.completions.length, 2);
  assert.strictEqual(occurrence(value, 'base').date, '2026-10-27');
  assert.strictEqual(occurrence(value, 'optional').date, '2026-11-07');
  assert.deepStrictEqual(labels(value), [
    'base:2026-10-27',
    'base:2026-11-03',
    'optional:2026-11-07',
    'base:2026-11-10',
    'base:2026-11-17',
    'optional:2026-11-21',
    'optional:2026-12-05',
    'optional:2026-12-19'
  ]);
});

check('stale completions keep the slot they were recorded for', function () {
  const value = plan();
  complete(value, 'old-base', '2026-09-01', BASE);
  complete(value, 'old-optional', '2026-08-01', OPTIONAL);
  assert.strictEqual(find(value, 'old-base').kind, 'base');
  assert.strictEqual(find(value, 'old-base').plannedDate, '2026-09-01');
  assert.strictEqual(find(value, 'old-optional').kind, 'optional');
  assert.strictEqual(find(value, 'old-optional').plannedDate, '2026-08-01');
});

check('a routine that matches no slot is recorded as extra', function () {
  const value = plan();
  complete(value, 'extra', '2026-10-26', 99);
  const item = find(value, 'extra');
  assert.strictEqual(item.kind, 'extra');
  assert.strictEqual(item.plannedDate, null);
  assert.deepStrictEqual(P.adaptation(value, 'extra'), {
    early: false,
    late: false,
    plannedDate: null,
    actualDate: '2026-10-26',
    next: null
  });
});

check('an extra session does not move the planned dates', function () {
  const value = plan();
  complete(value, 'extra', '2026-10-26', 99);
  assert.deepStrictEqual(labels(value), labels(plan()));
});

check('routineKind maps configured routines and rejects everything else', function () {
  const value = plan();
  assert.strictEqual(P.routineKind(value, BASE), 'base');
  assert.strictEqual(P.routineKind(value, OPTIONAL), 'optional');
  assert.strictEqual(P.routineKind(value, String(BASE)), 'base', 'routine ids may arrive as strings');
  assert.strictEqual(P.routineKind(value, 99), 'extra');
  assert.strictEqual(P.routineKind(value, null), 'extra');
});

check('an optional five days before its slot is extra', function () {
  const value = plan();
  complete(value, 'mon-opt', '2026-10-26', OPTIONAL);
  assert.strictEqual(find(value, 'mon-opt').kind, 'extra');
  assert.strictEqual(find(value, 'mon-opt').plannedDate, null);
});

check('an optional one day after the base is pushed to a 48h gap', function () {
  const value = plan();
  value.config.optionalWeekday = 3;
  assert.deepStrictEqual(labels(value, 1), ['base:2026-10-27', 'optional:2026-10-29']);
});

check('a 48h gap between base and optional is allowed', function () {
  const value = plan();
  value.config.optionalWeekday = 2;
  const items = P.upcoming(value, TODAY, 1);
  assert.deepStrictEqual(items.map(function (item) { return item.kind + ':' + item.date; }),
    ['base:2026-10-27', 'optional:2026-10-29']);
  assert.strictEqual(P.diffDays(items[1].date, items[0].date), 2);
});

check('the default week keeps every optional at least 48h from the base', function () {
  const value = plan();
  const items = P.upcoming(value, TODAY, 4);
  const bases = items.filter(function (item) { return item.kind === 'base'; }).map(function (item) { return item.date; });
  items.filter(function (item) { return item.kind === 'optional'; }).forEach(function (item) {
    bases.forEach(function (baseDate) {
      assert.ok(Math.abs(P.diffDays(item.date, baseDate)) >= 2,
        'optional ' + item.date + ' sits under 48h from base ' + baseDate);
    });
  });
});

check('re-anchored base and optional dates never collide across different weeks', function () {
  const value = plan();
  complete(value, 'optional-first', '2026-10-23', OPTIONAL);
  complete(value, 'base-second', '2026-10-23', BASE);
  const items = P.upcoming(value, TODAY, 4);
  const bases = items.filter(function (item) { return item.kind === 'base'; });
  items.filter(function (item) { return item.kind === 'optional'; }).forEach(function (item) {
    bases.forEach(function (base) {
      assert.ok(Math.abs(P.diffDays(item.date, base.date)) >= 2,
        item.date + ' collides with re-anchored base ' + base.date);
    });
  });
  assert.ok(!items.some(function (item) { return item.kind === 'optional' && item.date === '2026-11-06'; }),
    'optional must move off the re-anchored base date');
});

check('cardio targets start at 10 for base and 20 for optional', function () {
  assert.strictEqual(targetDay(plan()), '10/20');
});

check('an intense base does not raise the cardio target', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'intense' });
  assert.strictEqual(find(value, 'c1').kind, 'base');
  assert.strictEqual(targetDay(value), '10/20');
});

check('a base after poor sleep does not raise the cardio target', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'moderate', pre: { sleep: 'poor', energy: 'ok' } });
  assert.strictEqual(targetDay(value), '10/20');
});

check('a base after a tired day does not raise the cardio target', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'moderate', pre: { sleep: 'ok', energy: 'tired' } });
  assert.strictEqual(targetDay(value), '10/20');
});

check('a single comfortable base does not raise the cardio target yet', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  assert.strictEqual(targetDay(value), '10/20');
});

check('two comfortable bases raise the target conservatively', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'c2', '2026-11-03', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  assert.deepStrictEqual(value.completions.map(function (item) { return item.kind; }), ['base', 'base']);
  assert.strictEqual(targetDay(value), '12/25');
});

check('a hard session does not undo the raised target', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'c2', '2026-11-03', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'c3', '2026-11-10', BASE, { effort: 'intense' });
  assert.strictEqual(targetDay(value), '12/25');
});

check('a bad recovery night does not undo the raised target', function () {
  const value = plan();
  complete(value, 'c1', '2026-10-27', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'c2', '2026-11-03', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'c3', '2026-11-10', BASE, { effort: 'moderate', pre: { sleep: 'poor', energy: 'tired' } });
  assert.strictEqual(targetDay(value), '12/25');
});

check('comfortable optional sessions do not raise the base target', function () {
  const value = plan();
  complete(value, 'o1', '2026-10-31', OPTIONAL, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'o2', '2026-11-14', OPTIONAL, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  assert.deepStrictEqual(value.completions.map(function (item) { return item.kind; }), ['optional', 'optional']);
  assert.strictEqual(targetDay(value), '10/20');
});

check('cardio targets are capped at 20 and 30', function () {
  const value = plan();
  for (let i = 0; i < 24; i++) {
    complete(value, 'h' + i, P.addDays('2026-10-27', i * 7), BASE, { effort: 'easy' });
  }
  assert.strictEqual(value.completions.length, 24);
  assert.strictEqual(targetDay(value), '20/30');
});

check('warmupVariant rotates a → b → c as base sessions are completed', function () {
  const value = plan();
  assert.strictEqual(P.warmupVariant(value), 'a', 'no check-in and no base session');
  complete(value, 'w1', '2026-10-27', BASE);
  assert.strictEqual(P.warmupVariant(value, null), 'b');
  complete(value, 'w2', '2026-11-03', BASE);
  assert.strictEqual(P.warmupVariant(value, undefined), 'c');
  complete(value, 'w3', '2026-11-10', BASE);
  assert.strictEqual(P.warmupVariant(value, { sleep: 'good', energy: 'good' }), 'a');
});

check('warmupVariant keeps the rotation with a good check-in', function () {
  const value = plan();
  complete(value, 'w1', '2026-10-27', BASE);
  assert.strictEqual(P.warmupVariant(value, { sleep: 'good', energy: 'good' }), 'b');
  complete(value, 'w2', '2026-11-03', BASE);
  assert.strictEqual(P.warmupVariant(value, { sleep: 'good', energy: 'fresh' }), 'c');
});

check('warmupVariant ignores optional and extra sessions in the rotation', function () {
  const value = plan();
  complete(value, 'o1', '2026-10-31', OPTIONAL);
  complete(value, 'e1', '2026-10-26', 99);
  assert.strictEqual(P.warmupVariant(value, null), 'a');
  complete(value, 'w1', '2026-11-03', BASE);
  assert.strictEqual(P.warmupVariant(value, null), 'b');
});

check('warmupVariant picks the light variant after poor sleep', function () {
  const value = plan();
  assert.strictEqual(P.warmupVariant(value, { sleep: 'poor', energy: 'good' }), 'd');
  complete(value, 'w1', '2026-10-27', BASE);
  assert.strictEqual(P.warmupVariant(value, { sleep: 'poor', energy: 'fresh' }), 'd',
    'poor sleep must beat the rotation after a completed base');
});

check('warmupVariant picks the light variant when energy is tired', function () {
  const value = plan();
  assert.strictEqual(P.warmupVariant(value, { sleep: 'good', energy: 'tired' }), 'd');
  assert.strictEqual(P.warmupVariant(value, { sleep: null, energy: 'tired' }), 'd');
});

check('warmupVariant keeps the rotation with energy okay or an empty check-in', function () {
  const value = plan();
  complete(value, 'w1', '2026-10-27', BASE);
  assert.strictEqual(P.warmupVariant(value, { sleep: 'good', energy: 'okay' }), 'b');
  assert.strictEqual(P.warmupVariant(value, { sleep: '', energy: '' }), 'b');
  assert.strictEqual(P.warmupVariant(value, {}), 'b');
  assert.strictEqual(P.warmupVariant(value, null), 'b');
});

check('clearCheckins keeps every completion and returns the plan', function () {
  const value = plan();
  complete(value, 'k1', '2026-10-27', BASE, { effort: 'easy', mood: 'great', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'k2', '2026-11-03', BASE, { effort: 'easy', mood: 'ok', pre: { sleep: 'good', energy: 'fresh' } });
  const snapshot = JSON.parse(JSON.stringify(value.completions));
  const cleared = P.clearCheckins(value);
  assert.strictEqual(cleared, value);
  assert.strictEqual(value.completions.length, snapshot.length);
  value.completions.forEach(function (item, index) {
    assert.strictEqual(item.id, snapshot[index].id);
    assert.strictEqual(item.date, snapshot[index].date);
    assert.strictEqual(item.kind, snapshot[index].kind);
    assert.strictEqual(item.routineId, snapshot[index].routineId);
    assert.strictEqual(item.plannedDate, snapshot[index].plannedDate);
    assert.strictEqual(item.duration, snapshot[index].duration);
  });
});

check('clearCheckins empties pre, effort and mood', function () {
  const value = plan();
  complete(value, 'k1', '2026-10-27', BASE, { effort: 'easy', mood: 'great', pre: { sleep: 'good', energy: 'fresh' } });
  P.clearCheckins(value);
  const item = find(value, 'k1');
  assert.strictEqual(item.pre, null);
  assert.strictEqual(item.effort, null);
  assert.strictEqual(item.mood, null);
});

check('clearCheckins keeps the pending flag', function () {
  const value = plan();
  complete(value, 'k1', '2026-10-27', BASE, { effort: 'easy' });
  P.updateCheckin(value, 'k1', { pending: true });
  P.clearCheckins(value);
  assert.strictEqual(find(value, 'k1').pending, true);
  assert.strictEqual(find(value, 'k1').effort, null);
});

check('clearCheckins leaves the cardio target of preserved sessions alone', function () {
  const value = plan();
  complete(value, 'k1', '2026-10-27', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  complete(value, 'k2', '2026-11-03', BASE, { effort: 'easy', pre: { sleep: 'good', energy: 'fresh' } });
  assert.strictEqual(targetDay(value), '12/25');
  P.clearCheckins(value);
  assert.strictEqual(targetDay(value), '12/25', 'clearing check-ins must not rewrite workout history');
});

check('addDays walks calendar days inside a month', function () {
  assert.strictEqual(P.addDays('2026-10-23', 0), '2026-10-23');
  assert.strictEqual(P.addDays('2026-10-24', 1), '2026-10-25');
  assert.strictEqual(P.addDays('2026-10-25', 1), '2026-10-26');
  assert.strictEqual(P.addDays('2026-10-26', 1), '2026-10-27');
  assert.strictEqual(P.addDays('2026-10-27', -1), '2026-10-26');
});

check('addDays ignores the clock time of a Date input', function () {
  assert.strictEqual(P.addDays(new Date(2026, 9, 23, 23, 59), 1), '2026-10-24');
  assert.strictEqual(P.addDays(new Date(2026, 9, 23, 0, 1), 0), '2026-10-23');
});

check('addDays does not mutate its Date input', function () {
  const input = new Date(2026, 9, 23, 12, 0);
  P.addDays(input, 5);
  assert.strictEqual(input.getFullYear(), 2026);
  assert.strictEqual(input.getMonth(), 9);
  assert.strictEqual(input.getDate(), 23);
});

check('addDays handles leap and non-leap Februaries', function () {
  assert.strictEqual(P.addDays('2024-02-28', 1), '2024-02-29');
  assert.strictEqual(P.addDays('2024-02-29', 1), '2024-03-01');
  assert.strictEqual(P.addDays('2026-02-28', 1), '2026-03-01');
});

check('addDays rolls over year boundaries in both directions', function () {
  assert.strictEqual(P.addDays('2026-01-01', -1), '2025-12-31');
  assert.strictEqual(P.addDays('2026-12-31', 1), '2027-01-01');
});

check('diffDays counts whole local days', function () {
  assert.strictEqual(P.diffDays('2026-10-25', '2026-10-23'), 2);
  assert.strictEqual(P.diffDays('2026-10-26', '2026-10-24'), 2);
  assert.strictEqual(P.diffDays('2026-03-30', '2026-03-28'), 2);
  assert.strictEqual(P.diffDays('2026-01-01', '2025-12-31'), 1);
  assert.strictEqual(P.diffDays('2027-01-01', '2026-12-31'), 1);
  assert.strictEqual(P.diffDays('2026-10-23', '2026-10-25'), -2);
});

check('nextWeekday returns the same day or the next matching weekday', function () {
  assert.strictEqual(P.nextWeekday('2026-10-26', 2), '2026-10-27');
  assert.strictEqual(P.nextWeekday('2026-10-27', 2), '2026-10-27');
  assert.strictEqual(P.nextWeekday('2026-11-01', 2), '2026-11-03');
  assert.strictEqual(P.nextWeekday('2026-10-26', 6), '2026-10-31');
});

check('date helpers stay on local days across a DST change', function () {
  const script = [
    "'use strict';",
    'global.window = {};',
    'require(' + JSON.stringify(PLAN_PATH) + ');',
    'var P = global.window.TreinoPlan;',
    'process.stdout.write([' +
      'P.diffDays("2026-10-25", "2026-10-24"), ' +
      'P.diffDays("2026-10-26", "2026-10-24"), ' +
      'P.addDays("2026-10-24", 1), ' +
      'P.addDays("2026-03-28", 1), ' +
      'P.diffDays("2026-03-30", "2026-03-28")' +
      '].join(","));'
  ].join('\n');
  const output = execFileSync(process.execPath, ['-e', script], {
    env: Object.assign({}, process.env, { TZ: 'Europe/Lisbon' }),
    encoding: 'utf8'
  });
  assert.strictEqual(output, '1,2,2026-10-25,2026-03-29,2');
});

check('complete ignores records without id or date', function () {
  const value = plan();
  assert.strictEqual(P.complete(value, {}), value);
  assert.strictEqual(P.complete(value, { id: 'no-date' }), value);
  assert.strictEqual(P.complete(value, { date: '2026-10-27' }), value);
  assert.strictEqual(value.completions.length, 0);
});

check('complete keeps completions sorted by date', function () {
  const value = plan();
  complete(value, 'a', '2026-11-03', BASE);
  complete(value, 'b', '2026-10-27', BASE);
  assert.deepStrictEqual(value.completions.map(function (item) { return item.date; }),
    ['2026-10-27', '2026-11-03']);
});

if (failures.length) {
  failures.forEach(function (failure) { console.error('FAIL ' + failure); });
  console.error((total - passed) + '/' + total + ' plan engine checks failed');
  process.exit(1);
}

console.log(passed + '/' + total + ' plan engine checks OK');
