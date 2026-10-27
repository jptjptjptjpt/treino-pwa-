/* Rascunhos, treinos e planos em IndexedDB — PWA sem dependências.
 * Exposto como window.TreinoDB; nenhum fallback para localStorage.
 */
(function (global) {
  'use strict';

  var DB_NAME = 'treino.pwa.v1';
  var DB_VERSION = 3;
  var STORE = 'drafts';
  var WORKOUT_STORE = 'workouts';
  var PLAN_STORE = 'plans';
  var OWNER_INDEX = 'ownerKey';

  var db = null;
  var opening = null;
  var chains = Object.create(null);

  function open() {
    if (db) return Promise.resolve(db);
    if (opening) return opening;
    if (typeof global.indexedDB === 'undefined' || !global.indexedDB) {
      return Promise.reject(new Error(
        'IndexedDB indisponível neste navegador; não é possível salvar rascunhos.'
      ));
    }

    var blocked = false;
    var blockedTimer = null;
    opening = new Promise(function (resolve, reject) {
      var req;
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }

      req.onupgradeneeded = function () {
        var conn = req.result;
        var store = conn.objectStoreNames.contains(STORE)
          ? req.transaction.objectStore(STORE)
          : conn.createObjectStore(STORE, { keyPath: 'key' });
        if (!store.indexNames.contains(OWNER_INDEX)) {
          store.createIndex(OWNER_INDEX, 'ownerKey', { unique: false });
        }
        var workouts = conn.objectStoreNames.contains(WORKOUT_STORE)
          ? req.transaction.objectStore(WORKOUT_STORE)
          : conn.createObjectStore(WORKOUT_STORE, { keyPath: 'key' });
        if (!workouts.indexNames.contains(OWNER_INDEX)) {
          workouts.createIndex(OWNER_INDEX, 'ownerKey', { unique: false });
        }
        var plans = conn.objectStoreNames.contains(PLAN_STORE)
          ? req.transaction.objectStore(PLAN_STORE)
          : conn.createObjectStore(PLAN_STORE, { keyPath: 'key' });
        if (!plans.indexNames.contains(OWNER_INDEX)) {
          plans.createIndex(OWNER_INDEX, 'ownerKey', { unique: false });
        }
      };

      req.onsuccess = function () {
        var conn = req.result;
        if (blocked) {
          clearTimeout(blockedTimer);
          conn.close();
          opening = null;
          open().then(resolve, reject);
          return;
        }
        clearTimeout(blockedTimer);
        db = conn;
        opening = null;
        conn.onversionchange = function () { close(); };
        conn.onclose = function () { if (db === conn) db = null; };
        resolve(conn);
      };

      req.onerror = function () {
        clearTimeout(blockedTimer);
        opening = null;
        reject(req.error || new Error('Falha ao abrir o banco de rascunhos.'));
      };

      req.onblocked = function () {
        blocked = true;
        blockedTimer = setTimeout(function () {
          opening = null;
          reject(new Error('O banco local está bloqueado por outra aba do Treino.'));
        }, 5000);
      };
    });

    return opening;
  }

  function close() {
    var conn = db;
    db = null;
    if (conn) conn.close();
    return Promise.resolve();
  }

  function enqueue(key, job) {
    var prev = chains[key] || Promise.resolve();
    var run = prev.then(job);
    var gate = run.then(function () {}, function () {});
    chains[key] = gate;
    gate.then(function () {
      if (chains[key] === gate) delete chains[key];
    });
    return run;
  }

  function pendingWrites() {
    var waits = [];
    for (var key in chains) waits.push(chains[key]);
    return waits.length ? Promise.all(waits) : Promise.resolve();
  }

  async function getDraft(key) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(STORE, 'readonly');
      var req = tx.objectStore(STORE).get(key);
      req.onsuccess = function () {
        resolve(req.result === undefined ? null : req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('Falha ao ler o rascunho.'));
      };
    });
  }

  async function putDraft(key, draft) {
    if (!draft || typeof draft !== 'object') {
      throw new TypeError('putDraft: o rascunho precisa ser um objeto.');
    }
    return enqueue(key, function () {
      return open().then(function (conn) {
        return new Promise(function (resolve, reject) {
          var record = {};
          for (var field in draft) {
            if (Object.prototype.hasOwnProperty.call(draft, field)) record[field] = draft[field];
          }
          record.key = key;
          record.storedAt = Date.now();

          var tx = conn.transaction(STORE, 'readwrite');
          tx.oncomplete = function () { resolve(record); };
          tx.onerror = function () { reject(tx.error || new Error('Falha ao gravar o rascunho.')); };
          tx.onabort = function () {
            reject(tx.error || new Error('A gravação do rascunho foi abortada.'));
          };
          tx.objectStore(STORE).put(record);
        });
      });
    });
  }

  async function deleteDraft(key) {
    return enqueue(key, function () {
      return open().then(function (conn) {
        return new Promise(function (resolve, reject) {
          var tx = conn.transaction(STORE, 'readwrite');
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error || new Error('Falha ao apagar o rascunho.')); };
          tx.onabort = function () {
            reject(tx.error || new Error('A exclusão do rascunho foi abortada.'));
          };
          tx.objectStore(STORE).delete(key);
        });
      });
    });
  }

  async function listDrafts(ownerKey) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(STORE, 'readonly');
      var store = tx.objectStore(STORE);
      var hasIndex = store.indexNames.contains(OWNER_INDEX);
      var req;
      if (hasIndex && ownerKey !== undefined && ownerKey !== null) {
        req = store.index(OWNER_INDEX).getAll(IDBKeyRange.only(ownerKey));
      } else {
        req = store.getAll();
      }

      var out = [];
      req.onsuccess = function () {
        var rows = req.result || [];
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] && rows[i].ownerKey === ownerKey) out.push(rows[i]);
        }
      };
      tx.oncomplete = function () { resolve(out); };
      tx.onerror = function () { reject(tx.error || new Error('Falha ao listar os rascunhos.')); };
      tx.onabort = function () { reject(tx.error || new Error('A leitura dos rascunhos foi abortada.')); };
    });
  }

  async function deleteDrafts(ownerKey) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(STORE, 'readwrite');
      var store = tx.objectStore(STORE);
      var hasIndex = store.indexNames.contains(OWNER_INDEX);
      var useIndex = hasIndex && ownerKey !== undefined && ownerKey !== null;
      var source = useIndex ? store.index(OWNER_INDEX) : store;
      var cursor = useIndex ? source.openCursor(IDBKeyRange.only(ownerKey)) : source.openCursor();
      var removed = 0;

      cursor.onsuccess = function () {
        var cur = cursor.result;
        if (!cur) return;
        if (cur.value && cur.value.ownerKey === ownerKey) {
          cur.delete();
          removed++;
        }
        cur.continue();
      };
      tx.oncomplete = function () { resolve(removed); };
      tx.onerror = function () { reject(tx.error || new Error('Falha ao apagar os rascunhos.')); };
      tx.onabort = function () { reject(tx.error || new Error('A exclusão dos rascunhos foi abortada.')); };
    });
  }

  async function getWorkout(key) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(WORKOUT_STORE, 'readonly');
      var req = tx.objectStore(WORKOUT_STORE).get(key);
      req.onsuccess = function () {
        resolve(req.result === undefined ? null : req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('Falha ao ler o treino.'));
      };
    });
  }

  async function putWorkout(key, workout) {
    if (!workout || typeof workout !== 'object') {
      throw new TypeError('putWorkout: o treino precisa ser um objeto.');
    }
    return enqueue(key, function () {
      return open().then(function (conn) {
        return new Promise(function (resolve, reject) {
          var record = {};
          for (var field in workout) {
            if (Object.prototype.hasOwnProperty.call(workout, field)) record[field] = workout[field];
          }
          record.key = key;
          record.preparedAt = Date.now();

          var tx = conn.transaction(WORKOUT_STORE, 'readwrite');
          tx.oncomplete = function () { resolve(record); };
          tx.onerror = function () { reject(tx.error || new Error('Falha ao gravar o treino.')); };
          tx.onabort = function () {
            reject(tx.error || new Error('A gravação do treino foi abortada.'));
          };
          tx.objectStore(WORKOUT_STORE).put(record);
        });
      });
    });
  }

  async function deleteWorkout(key) {
    return enqueue(key, function () {
      return open().then(function (conn) {
        return new Promise(function (resolve, reject) {
          var tx = conn.transaction(WORKOUT_STORE, 'readwrite');
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error || new Error('Falha ao apagar o treino.')); };
          tx.onabort = function () {
            reject(tx.error || new Error('A exclusão do treino foi abortada.'));
          };
          tx.objectStore(WORKOUT_STORE).delete(key);
        });
      });
    });
  }

  async function listWorkouts(ownerKey) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(WORKOUT_STORE, 'readonly');
      var store = tx.objectStore(WORKOUT_STORE);
      var hasIndex = store.indexNames.contains(OWNER_INDEX);
      var req;
      if (hasIndex && ownerKey !== undefined && ownerKey !== null) {
        req = store.index(OWNER_INDEX).getAll(IDBKeyRange.only(ownerKey));
      } else {
        req = store.getAll();
      }

      var out = [];
      req.onsuccess = function () {
        var rows = req.result || [];
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] && rows[i].ownerKey === ownerKey) out.push(rows[i]);
        }
      };
      tx.oncomplete = function () { resolve(out); };
      tx.onerror = function () { reject(tx.error || new Error('Falha ao listar os treinos.')); };
      tx.onabort = function () { reject(tx.error || new Error('A leitura dos treinos foi abortada.')); };
    });
  }

  async function deleteWorkouts(ownerKey) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(WORKOUT_STORE, 'readwrite');
      var store = tx.objectStore(WORKOUT_STORE);
      var hasIndex = store.indexNames.contains(OWNER_INDEX);
      var useIndex = hasIndex && ownerKey !== undefined && ownerKey !== null;
      var source = useIndex ? store.index(OWNER_INDEX) : store;
      var cursor = useIndex ? source.openCursor(IDBKeyRange.only(ownerKey)) : source.openCursor();
      var removed = 0;

      cursor.onsuccess = function () {
        var cur = cursor.result;
        if (!cur) return;
        if (cur.value && cur.value.ownerKey === ownerKey) {
          cur.delete();
          removed++;
        }
        cur.continue();
      };
      tx.oncomplete = function () { resolve(removed); };
      tx.onerror = function () { reject(tx.error || new Error('Falha ao apagar os treinos.')); };
      tx.onabort = function () { reject(tx.error || new Error('A exclusão dos treinos foi abortada.')); };
    });
  }

  async function getPlan(key) {
    await pendingWrites();
    var conn = await open();
    return new Promise(function (resolve, reject) {
      var tx = conn.transaction(PLAN_STORE, 'readonly');
      var req = tx.objectStore(PLAN_STORE).get(key);
      req.onsuccess = function () {
        resolve(req.result === undefined ? null : req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('Falha ao ler o plano.'));
      };
    });
  }

  async function putPlan(key, plan) {
    if (!plan || typeof plan !== 'object') {
      throw new TypeError('putPlan: o plano precisa ser um objeto.');
    }
    return enqueue(key, function () {
      return open().then(function (conn) {
        return new Promise(function (resolve, reject) {
          var record = {};
          for (var field in plan) {
            if (Object.prototype.hasOwnProperty.call(plan, field)) record[field] = plan[field];
          }
          record.key = key;
          record.storedAt = Date.now();

          var tx = conn.transaction(PLAN_STORE, 'readwrite');
          tx.oncomplete = function () { resolve(record); };
          tx.onerror = function () { reject(tx.error || new Error('Falha ao gravar o plano.')); };
          tx.onabort = function () {
            reject(tx.error || new Error('A gravação do plano foi abortada.'));
          };
          tx.objectStore(PLAN_STORE).put(record);
        });
      });
    });
  }

  async function deletePlan(key) {
    return enqueue(key, function () {
      return open().then(function (conn) {
        return new Promise(function (resolve, reject) {
          var tx = conn.transaction(PLAN_STORE, 'readwrite');
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error || new Error('Falha ao apagar o plano.')); };
          tx.onabort = function () {
            reject(tx.error || new Error('A exclusão do plano foi abortada.'));
          };
          tx.objectStore(PLAN_STORE).delete(key);
        });
      });
    });
  }

  global.TreinoDB = {
    open: open,
    getDraft: getDraft,
    putDraft: putDraft,
    deleteDraft: deleteDraft,
    listDrafts: listDrafts,
    deleteDrafts: deleteDrafts,
    getWorkout: getWorkout,
    putWorkout: putWorkout,
    deleteWorkout: deleteWorkout,
    listWorkouts: listWorkouts,
    deleteWorkouts: deleteWorkouts,
    getPlan: getPlan,
    putPlan: putPlan,
    deletePlan: deletePlan,
    close: close
  };
})(window);
