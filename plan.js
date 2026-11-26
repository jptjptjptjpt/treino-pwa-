(function (global) {
  'use strict';

  var DAY = 86400000;

  function pad(n) { return String(n).padStart(2, '0'); }

  function iso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function date(value) {
    if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    var parts = String(value || '').split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDays(value, days) {
    var result = date(value);
    result.setDate(result.getDate() + days);
    return iso(result);
  }

  function diffDays(a, b) {
    return Math.round((date(a) - date(b)) / DAY);
  }

  function nextWeekday(today, weekday) {
    var delta = (weekday - date(today).getDay() + 7) % 7;
    return addDays(today, delta);
  }

  function defaults() {
    return {
      baseWeekday: 2,
      optionalWeekday: 6,
      startTime: '20:15',
      endTime: '21:45',
      baseRoutineId: null,
      optionalRoutineId: null,
      optionalTarget: 0.5,
      phase: 'conditioning'
    };
  }

  function create(ownerKey) {
    return {
      key: ownerKey,
      ownerKey: ownerKey,
      version: 1,
      configured: false,
      config: defaults(),
      completions: []
    };
  }

  var BASE_PRIORITY = [/full\s*body/i, /superiores/i];
  var CARDIO_NAME = /cardio|esteira|caminhada|treadmill/i;

  function availableRoutines(routines) {
    return (Array.isArray(routines) ? routines : []).filter(function (routine) {
      return !!(routine && routine.id != null && !routine.is_template);
    });
  }

  // Escolhe a rotina base pelo nome (full body > superiores > primeira) e o
  // cardio opcional só quando o NOME da rotina é de cardio — descrições não
  // contam, para não transformar rotina de força em cardio.
  function inferConfig(routines) {
    var pool = availableRoutines(routines);
    if (!pool.length) return null;

    var base = null;
    for (var i = 0; i < BASE_PRIORITY.length && !base; i++) {
      base = pool.filter(function (routine) {
        return BASE_PRIORITY[i].test(routine.name || '');
      })[0] || null;
    }
    if (!base) base = pool[0];

    var optional = pool.filter(function (routine) {
      return String(routine.id) !== String(base.id) && CARDIO_NAME.test(routine.name || '');
    })[0] || null;

    var config = defaults();
    config.baseRoutineId = base.id;
    config.optionalRoutineId = optional ? optional.id : null;
    return config;
  }

  function normalize(plan, ownerKey) {
    var base = create(ownerKey);
    if (!plan || typeof plan !== 'object') return base;
    base.configured = !!plan.configured;
    base.config = Object.assign(base.config, plan.config || {});
    base.completions = Array.isArray(plan.completions) ? plan.completions.slice() : [];
    return base;
  }

  function lastCompletion(plan, kind) {
    var found = null;
    plan.completions.forEach(function (item) {
      if (item.kind === kind && (!found || item.date > found.date)) found = item;
    });
    return found;
  }

  function rollingDate(plan, kind, today) {
    var config = plan.config;
    var last = lastCompletion(plan, kind);
    var cadence = kind === 'base' ? 7 : 14;
    var weekday = kind === 'base' ? config.baseWeekday : config.optionalWeekday;
    var candidate = last ? addDays(last.date, cadence) : nextWeekday(today, weekday);
    while (diffDays(candidate, today) < 0) candidate = addDays(candidate, cadence);
    return candidate;
  }

  function occurrence(plan, kind, today) {
    return {
      id: kind + '-' + rollingDate(plan, kind, today),
      kind: kind,
      date: rollingDate(plan, kind, today),
      routineId: kind === 'base' ? plan.config.baseRoutineId : plan.config.optionalRoutineId,
      startTime: plan.config.startTime,
      endTime: plan.config.endTime
    };
  }

  function upcoming(plan, today, weeks) {
    var result = [];
    var base = occurrence(plan, 'base', today).date;
    var optional = occurrence(plan, 'optional', today).date;
    var count = weeks || 4;
    var baseDates = [];
    var i;
    for (i = 0; i < count; i++) {
      var baseDate = addDays(base, i * 7);
      baseDates.push(baseDate);
      result.push({ id: 'base-' + baseDate, kind: 'base', date: baseDate,
        routineId: plan.config.baseRoutineId, startTime: plan.config.startTime, endTime: plan.config.endTime });
    }
    for (i = 0; i < count; i++) {
      var optionalDate = addDays(optional, i * 14);
      while (baseDates.some(function (baseDate) { return Math.abs(diffDays(optionalDate, baseDate)) < 2; })) {
        optionalDate = addDays(optionalDate, 1);
      }
      result.push({ id: 'optional-' + optionalDate, kind: 'optional', date: optionalDate,
        routineId: plan.config.optionalRoutineId, startTime: plan.config.startTime, endTime: plan.config.endTime });
    }
    result.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind < b.kind ? -1 : 1; });
    return result;
  }

  function routineKind(plan, routineId) {
    if (routineId != null && String(routineId) === String(plan.config.baseRoutineId)) return 'base';
    if (routineId != null && String(routineId) === String(plan.config.optionalRoutineId)) return 'optional';
    return 'extra';
  }

  function nearestPlanned(plan, kind, actualDate) {
    if (kind === 'extra') return null;
    var cadence = kind === 'base' ? 7 : 14;
    var next = occurrence(plan, kind, actualDate).date;
    var previous = addDays(next, -cadence);
    var planned = Math.abs(diffDays(previous, actualDate)) < Math.abs(diffDays(next, actualDate)) ? previous : next;
    return Math.abs(diffDays(planned, actualDate)) <= 4 ? planned : null;
  }

  function comfortable(item) {
    return item.kind === 'base' && item.effort !== 'intense' &&
      (!item.pre || (item.pre.sleep !== 'poor' && item.pre.energy !== 'tired'));
  }

  // Sono ruim ou cansaço pedem a variante leve, mesmo que a rotação já
  // apontasse outra; nos demais dias a sessão base concluída gira A→B→C.
  function warmupVariant(plan, pre) {
    if (pre && (pre.sleep === 'poor' || pre.energy === 'tired')) return 'd';
    var baseDone = (plan && Array.isArray(plan.completions) ? plan.completions : []).filter(function (item) {
      return !!item && item.kind === 'base';
    }).length;
    return ['a', 'b', 'c'][baseDone % 3];
  }

  function cardioTarget(plan, kind) {
    var comfortableCount = plan.completions.filter(comfortable).length;
    if (kind === 'optional') return Math.min(30, 20 + Math.floor(comfortableCount / 2) * 5);
    return Math.min(20, 10 + Math.floor(comfortableCount / 2) * 2);
  }

  function complete(plan, input) {
    if (!input || !input.id || !input.date) return plan;
    if (plan.completions.some(function (item) { return item.id === input.id; })) return plan;
    var kind = routineKind(plan, input.routineId);
    var plannedDate = nearestPlanned(plan, kind, input.date);
    var item = {
      id: input.id,
      date: input.date,
      kind: plannedDate ? kind : 'extra',
      routineId: input.routineId,
      plannedDate: plannedDate,
      duration: input.duration || 0,
      pending: !!input.pending,
      pre: input.pre || null,
      effort: input.effort || null,
      mood: input.mood || null
    };
    plan.completions.push(item);
    plan.completions.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return plan;
  }

  function updateCheckin(plan, id, values) {
    var item = plan.completions.find(function (entry) { return entry.id === id; });
    if (!item) return plan;
    if (values.effort !== undefined) item.effort = values.effort || null;
    if (values.mood !== undefined) item.mood = values.mood || null;
    if (values.pre !== undefined) item.pre = values.pre || null;
    if (values.pending !== undefined) item.pending = !!values.pending;
    return plan;
  }

  function clearCheckins(plan) {
    plan.completions.forEach(function (item) {
      item.pre = null;
      item.effort = null;
      item.mood = null;
    });
    return plan;
  }

  function adaptation(plan, completionId) {
    var item = plan.completions.find(function (entry) { return entry.id === completionId; });
    if (!item) return null;
    return {
      early: !!(item.plannedDate && diffDays(item.plannedDate, item.date) > 0),
      late: !!(item.plannedDate && diffDays(item.plannedDate, item.date) < 0),
      plannedDate: item.plannedDate,
      actualDate: item.date,
      next: item.kind === 'extra' ? null : addDays(item.date, item.kind === 'base' ? 7 : 14)
    };
  }

  global.TreinoPlan = {
    defaults: defaults,
    create: create,
    inferConfig: inferConfig,
    normalize: normalize,
    addDays: addDays,
    diffDays: diffDays,
    nextWeekday: nextWeekday,
    occurrence: occurrence,
    upcoming: upcoming,
    routineKind: routineKind,
    complete: complete,
    updateCheckin: updateCheckin,
    clearCheckins: clearCheckins,
    warmupVariant: warmupVariant,
    cardioTarget: cardioTarget,
    adaptation: adaptation
  };
})(window);
