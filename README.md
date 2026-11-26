# Treino — a gym-mode PWA for wger

A mobile-first web app for doing your workout at the gym. It talks to the
[wger](https://wger.de) REST API (v2) and the allauth headless login endpoint on
the same origin, and turns a wger routine into a one-handed workout screen:
sets, weights, reps, RIR, rest countdown and cardio — all recorded straight into
wger.

It is a static site (HTML + CSS + vanilla JS, no build step, no npm
dependencies). Drop it on the same host as your wger instance, install it from
the browser, and it behaves like a native app.

## Features

- **Mobile-first "gym mode"** — a single, top-down, one-handed layout: the set
  you are doing stays in reach, and the rest timer sits in a bar at the bottom.
- **Rest countdown** — confirming a set starts a countdown using the rest time
  prescribed in the routine; it keeps running while you scroll or edit values.
- **Per-set RIR picker** — record reps in reserve per set, either by typing a
  number or picking from a list with plain-language descriptions. Empty means
  the routine default.
- **Per-exercise timers** — an exercise timer starts on its first confirmed set,
  plus an overall session timer at the top.
- **Editable sets after the fact** — kg, reps and RIR can be corrected at any
  time; changes are queued locally and reconciled with full-state `PATCH`es.
- **Cardio exercises** — record time (minutes) and distance (km) instead of
  sets, stored as wger workout logs.
- **Cancel session** — abort a workout with one atomic session deletion; wger
  removes its associated logs by cascade.
- **History** — browse previous sessions, set by set.
- **Local-first draft recovery** — IndexedDB keeps the active draft and its
  outbox across reloads, cold starts and dropped connections. Stable UUIDs let
  the app recover committed writes without duplicating sessions or logs.
- **Visible synchronization** — pending, syncing and error states stay visible,
  with automatic and manual retry. A failed finish keeps the draft and session
  open instead of discarding unsynced work. Completion has a reduced-motion-aware
  visual transition.
- **Offline preparation** — a first-screen control downloads each routine's
  selected day and exercises in advance, with per-routine readiness and failure
  reporting. Prepared routines open without network even before a draft exists.
- **Living local plan** — a plan layered on top of wger: a Tuesday **base**
  session and an optional Saturday session with a flexible target of roughly
  half the weeks (an every-other-week cadence, not an obligation). When a full
  body routine and a treadmill/cardio routine are available, the app configures
  them automatically; settings remain available for changes. The home screen
  shows a day-by-day agenda for the next 7 days (with recovery days marked)
  followed by the longer 4-week schedule.
- **Dates that follow what you actually did** — finishing early or late
  re-anchors the next base or optional date from the day you really trained.
  Sessions close to the planned date count for that slot; anything further away
  is recorded as extra. Nothing is marked failed and there are no punitive
  streaks.
- **Per-account plan and check-ins** — plan configuration, upcoming dates and
  optional pre/post check-ins (sleep, energy, effort, mood) live in IndexedDB
  under the signed-in account, so they survive reloads and work offline.
  Check-ins are optional and can be cleared without touching workout history in
  wger.
- **Varied warm-up and wellness guidance** — an easy treadmill start plus a
  rotation of hip/core, shoulder/posture and whole-body activation exercises;
  a poor-sleep or tired check-in swaps it for a gentler mobility block, with
  non-medical reminders about food, sleep and how you feel before and after
  training. No calorie targets and no medical claims or diagnosis.
- **Three languages** — pt-BR, English and Spanish, including exercise names
  from wger translations with pt-BR fallback.
- **Light theme** and a bottom-sheet UI tuned for phones.
- **Extended mode on wide screens** — on tablets and desktops the workout gets a
  second column with all sets and timers side by side.
- **Installable PWA** — manifest and service worker; the app shell is cached and
  the API is always fetched from the network.

## Requirements

- A running wger instance with the REST API v2 enabled.
- The allauth **headless app client** login endpoint at
  `/allauth/app/v1/auth/login` (this is what wger's own frontend uses).
- The app served from the **same origin** as wger, or with the `?api=` query
  parameter pointing at the API origin (useful for development).

By default the app calls the API on its own origin:

```js
var TRUSTED_API_ORIGINS = ['https://fit.jptails.com'];
var API_BASE = apiBaseFromParam(qs.get('api')).replace(/\/+$/, '');
```

`?api=` overrides the origin only when the value parses as a URL and its origin
is an `https:` entry in `TRUSTED_API_ORIGINS` (loopback `localhost`/`127.0.0.1`
is also accepted for development and tests). Anything else is ignored and the
app falls back to its own origin, so a crafted link cannot point the login at
an attacker-controlled server. That cross-origin mode requires CORS on the
wger side; same-origin deployment avoids the issue entirely.

## Self-hosting

The app is plain static files. Serve the contents of this repository (or a
subdirectory) from the same host that serves wger. A common setup is a
`/treino/` path on the same domain:

```
https://wger.example.com/          <- your wger instance
https://wger.example.com/treino/   <- this app
```

Copy the static files to the web root of that path:

```sh
sudo mkdir -p /var/www/treino
sudo cp -r index.html app.js plan.js style.css manifest.json sw.js icons /var/www/treino/
```

Then add a location block to the nginx site that already serves wger:

```nginx
location /treino/ {
    alias /var/www/treino/;
    try_files $uri $uri/ /treino/index.html;
}
```

No rewrite of the API path is needed: `/api/` and `/allauth/` keep going to
wger on the same origin, and the service worker only intercepts the app's own
static assets (its scope is the directory it is served from).

`plan.js` is the local plan engine (plain date arithmetic, no dependencies). It
is a static asset served next to `app.js`, so copy it with the rest of the files
above; nothing needs to be built or configured for it.

Reload nginx, open `https://wger.example.com/treino/`, and log in with your wger
credentials. Install it from the browser menu ("Install app" on Chrome for
Android, "Add to Home Screen" on Safari for iOS). Firefox for Android does not
support PWA installation — use Chrome there.

The app also works in any other subpath (or at the domain root) without code
changes: all asset URLs are relative, and the service worker derives its scope
from its own location.

## Tests

End-to-end tests drive the real app in a headless Chromium against an in-memory
mock of the wger API. No npm dependencies:

```sh
node tests/run.js
```

Requirements: Node 18+ and Chromium/Chrome on `PATH` (override with
`CHROMIUM=/path/to/binary`). The run exits `0` only when every check passes.
Coverage includes the workout flows, UUID-based synchronization, IndexedDB draft
recovery, injected network failures, cancellation, i18n, mobile/desktop layout,
and service-worker cache isolation. The plan's date arithmetic and re-anchoring
rules are pure functions in `plan.js`; `node tests/plan-engine.js` exercises
them without a browser and can be run on its own.

An optional Safari-engine preflight uses Playwright WebKit as development-only
tooling (the app and core suite still need no npm dependencies):

```sh
npm ci
npx playwright install webkit
npm run test:webkit
```

See [`tests/README.md`](tests/README.md) for the mock data and automated scenarios,
and [`tests/IOS_REGRESSION.md`](tests/IOS_REGRESSION.md) for the physical-iPhone
installed-PWA regression. Linux WebKit is a preflight, not a substitute for the
on-device iOS test.

## Usage guide

[`GUIA.md`](GUIA.md) is a step-by-step install and usage guide in Brazilian
Portuguese, written for the person actually training.

## License

[AGPL-3.0](LICENSE), the same license as wger. If you run a modified version as
a network service, you must offer its source.

## Disclosure

Built with AI assistance (Kimi/DeepSeek agents), human-supervised.
