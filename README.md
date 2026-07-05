# Thoroughbred Race Simulator (TRS)

A responsive, browser-based simulator for Thoroughbred horse races. Build a
field of 4–8 horses (AI-generated, CSV-imported, or hand-entered), let TRS
handicap them with five transparent expert models, run a seeded race, watch it
animate gate-to-wire, and review full parimutuel payouts.

> ⚠️ **Simulation only — no real-money wagering.** TRS is an entertainment,
> learning, and analysis product. It does not handle money, payments, accounts,
> or any regulated gambling functionality. No real horses, jockeys, or trainers
> are included.

---

## What it does

- **Handicapping** — scores every horse on five independent components and
  blends them into win/place/show probabilities with reason codes and
  confidence:
  - **A — Ainslie-style factor analysis** (class, form cycle, consistency, connections, post & weight)
  - **B — Speed figures** (best-of-last-3, recency-weighted average, trend; computed when missing)
  - **C — Pace analysis** (running style × projected pace scenario, early/late energy, wind)
  - **D — Benter-inspired probabilistic model** (feature-weighted multinomial with calibration)
  - **E — Current-meet factors** (post bias, surface style bias, hot/cold connections, wind, trends)
- **Seeded simulation** — a discrete-time (0.1s tick) stochastic model with
  energy drain, traffic, pace duels, late kicks, and fade. **Same inputs +
  seed always produce the identical finish order, times, event log, payouts,
  and animation.**
- **Parimutuel payouts** — Win/Place/Show/Exacta (Perfecta)/Quinella/Trifecta
  on a $2 base, with simulated public pools, takeout, breakage, and a $2.20
  minimum. Place hypothetical bets and see them settled against the result.
- **Animation** — pre-race tote-board cycle, a fixed **overhead aerial** view,
  and a **drone-follow** view you can switch mid-race, plus deterministic
  replay from the saved position table (no re-simulation).
- **Local-first** — everything lives in your browser (IndexedDB). Export/import
  projects as JSON. No accounts, no cloud, no network calls.

---

## Getting started

### Prerequisites

- **Node.js 18+** and **npm** (developed on Node 24 / npm 11)

### Install & run

```bash
npm install      # install dependencies
npm run dev      # start the dev server (default: http://localhost:5173)
```

Open the printed URL in your browser. That's it — no backend to configure.

### Other commands

```bash
npm run build       # type-check + production build to dist/
npm run preview     # preview the production build
npm test            # run the full test suite (213 tests)
npm run test:watch  # tests in watch mode
npm run test:ui     # tests in the browser UI
npm run typecheck   # TypeScript type-check only
npm run lint        # oxlint
npm run smoke       # headless-Chromium end-to-end check (run preview first)
```

> The `smoke` script drives the whole app through a real browser engine to
> catch runtime errors the unit tests can't. Run it against a preview server:
> `npm run build && npm run preview` in one terminal, then `npm run smoke` in
> another.

---

## How to use TRS (walkthrough)

The app is organized into tabs. A first race takes about three minutes to set up.

### 1. Create a project
On the **Projects** tab, type a name and click **Create**. A project holds
your horses, races, meet factors, bets, and results. Projects are saved
automatically to your browser; you can export/import them as JSON from this
tab.

### 2. Add horses
On the **Horses** tab, choose how to populate your stable:

- **AI-Generated** — pick an archetype (`star`, `solid`, `average`,
  `longshot`, `random`) and click **+1** or **+8 (full field)**. Each horse is
  generated with 5–8 internally consistent DRF-style past performances and is
  badged `AI` (editable/regenerable until locked into a race).
- **Import CSV** — upload a CSV of past performances (download the template
  first via **Download template**). One row = one performance; a `horseName`
  column attaches rows to horses.
- **Manual horse** — add a blank horse and fill in its past performances by
  hand.

Horses with fewer than 5 performances are flagged **Insufficient data**.

### 3. Set up a race
On the **Race Setup** tab, click **Create a race**, then define the surface,
distance (4.5f–12f), condition, class, weather, and wind. Add horses as
entries (max 8) — each gets a post position and program number. You can
**Scratch** an entrant before the gate; this recalculates probabilities, pools,
and probable payouts and refunds any bets on that horse.

### 4. Review the handicapping
On the **Handicapping** tab, see each horse's five component scores, blended
win/place/show probabilities, fair odds, projected finish, confidence, and the
top reason codes explaining the prediction. Warnings flag low-confidence data
(missing performances, long layoffs, AI-only records). See **How the Model
Works** for the exact fixed weights and formulas.

### 5. Place hypothetical bets
On the **Betting** tab, choose a bet type, select horses, and add bets at a $2
base. Bet types: Win, Place, Show, Exacta (shown as "Exacta (Perfecta)"),
Exacta Box, Quinella, Trifecta, Trifecta Box, Trifecta Key. Short-field rules
apply automatically (Show needs ≥5 starters; Trifecta needs ≥4). Your bets
move the simulated pool like any other money.

### 6. Run the race
On the **Betting** tab's "Run the Race" panel, first click **To pre-race**
(this moves from the setup phase into the pre-race phase where final bets are
accepted), then click **Load the gate & run**. Pools freeze, entries lock, the
seeded simulation runs, and the race animates. Switch between **Overhead** and
**Drone follow** views at any time; in drone mode you can switch the followed
horse mid-race. After the wire, the **Results** tab shows the official order,
margins, fractional and final times, every pool's payout, gimmick winners, and
your bet settlements. A **text summary** is always available as an
accessibility / low-power fallback.

### 7. Replay & re-run
From the results, **copy the seed**, **Replay** (renders from the saved
position table — identical to the original run), or **Race again** with a new
or the same seed. **Race again** returns you to the setup phase, so repeat
step 6 (**To pre-race** → **Load the gate & run**) to see the next result.

---

## How the model works (short version)

1. Each horse's five component scores (0–100) are computed from its past
   performances and the meet factors.
2. A composite rating is formed with fixed expert weights:
   `R = 0.22·A + 0.26·B + 0.20·C + 0.24·D + 0.08·E`.
3. Win probability = softmax(R/12), blended 70/30 with the Component-D
   multinomial, then renormalized.
4. Place/show and the full top-3 finish distribution are derived by the
   **Harville method** (exact enumeration for fields ≤ 8).
5. The simulation converts handicapping output into per-horse ability
   parameters (base/early/late speed, stamina, variance) and runs a seeded
   tick model; race-to-race variance comes from a per-horse "form jitter"
   drawn at the gate.
6. Payouts follow standard parimutuel math: `netPool = gross × (1 − takeout)`,
   per-pool formulas, breakage rounds $2 payouts down to the nearest $0.20,
   and a $2.20 minimum.

All weights live in `src/data/model_weights_v1.json`; par times/figures in
`src/data/par_tables_v1.json`. They are **not user-tunable in v1** (deferred
to v2). The in-app **How the Model Works** tab renders the full detail.

---

## Tech stack

- **React + TypeScript + Vite** — UI and build
- **Canvas 2D** — race animation (overhead + 2.5D drone follow; no 3D in v1)
- **Zustand** — application state + the 7-state presentation machine
- **Dexie (IndexedDB)** — local-first persistence
- **zod** — schema validation at every I/O boundary
- **Vitest + Testing Library** — 213 tests, including a mapped AT-1..AT-17
  acceptance suite

---

## Deployment (Docker / Coolify / Hostinger)

The app ships as a **multi-stage Docker image**: Node 22 builds the Vite SPA,
then `nginx:alpine` serves the static files (~49 MB final image). One image
deploys at the domain root **or** any subfolder, controlled by a single env var.

### Files

| File | Purpose |
|---|---|
| `Dockerfile` | Multi-stage build (Node → nginx). Exposes port **8080** (Coolify convention), healthcheck on `/`. |
| `nginx.conf` | SPA fallback (any unknown path → `index.html`), gzip, hashed-asset caching, security headers. |
| `docker-entrypoint.sh` | Rewrites asset paths in `index.html` at container start based on `BASE_PATH`. |
| `.dockerignore` | Keeps tests/scripts/node_modules out of the build context. |

### Build & run locally

```bash
docker build -t trs .
# Serve at the domain root:
docker run -p 8080:8080 trs
# Serve at a subfolder (e.g. https://yourdomain.com/trs/):
docker run -p 8080:8080 -e BASE_PATH=/trs/ trs
```

### `BASE_PATH` — the one env var that matters

- **Root deploy** (subdomain, e.g. `trs.yourdomain.com`): leave `BASE_PATH`
  unset or set it to `/`.
- **Subfolder deploy** (e.g. `yourdomain.com/trs/`): set `BASE_PATH=/trs/`.
  The entrypoint rewrites every asset reference (`/assets/...` →
  `/trs/assets/...`) at startup, so the same image works either way with no
  rebuild.

> Always include a **leading and trailing slash** (`/trs/`, not `trs`).

### Coolify (webhook deployment)

1. In Coolify, create a new **Dockerfile-based** application and point it at
   this repo. Coolify detects the `Dockerfile` at the repo root automatically.
2. Set the **port** to `8080` (what `EXPOSE` declares and nginx listens on).
3. Set the **Domain/FQDN** to your subfolder URL, e.g. `https://yourdomain.com/trs`.
4. Add the environment variable `BASE_PATH=/trs/` (or your chosen subfolder) in
   Coolify's env panel — unless deploying to a subdomain root.
5. **Leave "Strip Prefixes" DISABLED.** nginx inside the container handles the
   `/trs/` prefix itself (rewrites the HTML asset URLs AND routes the prefixed
   paths). The container is also robust if stripping is on, but the recommended
   setup is to forward the full path.
6. Turn on the **webhook** so pushes to `main` redeploy automatically.

> 💡 **If you see a blank page after deploy**, the most common cause is a
> mismatch between `BASE_PATH` and the actual URL path. Open the browser's
> Network tab (F12) and check whether the `.js`/`.css` requests return 404 —
> that means the asset URL prefix in the HTML doesn't match what the proxy
> forwards. Re-check `BASE_PATH` matches your FQDN path exactly (both with
> leading+trailing slashes, e.g. `BASE_PATH=/trs/` for `…/trs`).

### How the subfolder routing works (under the hood)

The container is self-contained — it does NOT require a separate reverse-proxy
config on the VPS. nginx inside the image:

1. The entrypoint (`docker-entrypoint.sh`) rewrites `index.html` at startup so
   asset URLs become `/trs/assets/...` (matching what the browser requests).
2. nginx routes **both** `/trs/assets/x` (proxy preserved the prefix) **and**
   `/assets/x` (proxy stripped it) to the same file, so the container works
   regardless of the proxy's prefix handling.
3. Any unknown path falls back to `index.html` (client-side SPA routing).

So for a Hostinger subfolder deploy, no extra Caddy/Traefik/nginx config is
needed on the VPS beyond pointing the FQDN at the Coolify container.

> ⚠️ **First-deploy gotcha**: because TRS stores everything in the browser's
> IndexedDB (no server state), data does **not** move between root and
> subfolder deployments — `yourdomain.com/trs/` and `yourdomain.com/` have
> separate storage origins. Pick one URL and keep it stable.

---

## Project structure

```
src/
  contracts/      frozen types + zod schemas + engine signatures (single source of truth)
  data/           versioned JSON: model weights, par tables, neutral meet, CSV template
  core/           seeded PRNG (mulberry32) + pure math (softmax, Harville, odds)
  ingestion/      validation, CSV import, manual drafts, AI horse generator
  handicapping/   components A–E + blend + confidence + reason codes
  simulation/     ability mapping + seeded tick model
  parimutuel/     pool generation + payout/settlement math
  persistence/    Dexie repo + JSON export/import
  state/          presentation state machine + Zustand store (wires engines together)
  ui/             React screens + Canvas renderers
  tests/          acceptance suite (AT-1..17) + setup
```

Each engine is pure (no I/O, no wall-clock); all randomness flows through the
seeded PRNG, so identical inputs reproduce bit-identically.

---

## Determinism & reproducibility

A race is driven by a **race seed** (simulation + events) and a separate
**market seed** (pool noise). Given the same entrants, race definition, pool
settings, and seeds, TRS produces the same finish order, margins, times, event
log, payouts, and animation timeline — across sessions and across machines
(after JSON export/import). Seeds are user-visible and user-settable.

---

## Privacy

TRS makes **no network calls**. All data is stored locally in your browser.
There are no accounts, no analytics, and no telemetry. Clearing your browser
storage deletes your projects — export first if you want to keep them.

---

## Status & scope

This is **v1.0**, feature-complete against the product requirements. Explicitly
**out of scope for v1** (planned for v2): real-money wagering, automatic
external data fetching, multi-race cards / Daily Double, user-tunable model
weights, dead-heat payouts, fields larger than 8, full 3D rendering, cloud
sync, and historical backtesting.

## License

Provided as-is for educational and entertainment use.
