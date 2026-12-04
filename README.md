# Groundwork: offline-first field service app

A production-style job app for field technicians, built with **Expo (React Native)**, **TypeScript** and **Supabase**. Technicians work through their day of jobs, change status, capture photos, checklists and customer signatures. All of it keeps working with **no signal**, and none of it is ever lost or sent twice.

It runs in **demo mode with zero setup**, so you can try the whole app in a browser or Expo Go in a minute. Built-in switches simulate lost signal, a flaky server and the office cancelling a job.

> This is a public sample project by Mubariz Arshad, written to show how I build offline sync, backend security and subscriptions in mobile apps. It is not client work. All customers, addresses and phone numbers are fictional.

<p>
  <img src="docs/screenshots/today.png" width="420" alt="Today's run sheet with five stops on a route line" />
  <img src="docs/screenshots/today-offline.png" width="420" alt="Offline: the completed job is marked as saved on the phone" />
</p>

## The problem it solves

Field apps break in basements, plant rooms and rural sites. Three failures come up again and again when I'm brought in to rescue an app:

1. **Lost evidence.** A photo is queued from the camera's cache folder, the OS clears the cache, and the upload fails forever.
2. **Duplicates.** The request reaches the server, the response is lost on a weak connection, and the retry creates a second completion.
3. **Stale overwrites.** The office cancels or reassigns a job while the technician is offline. Their later update silently overwrites the office's change.

Groundwork handles each of these on purpose. The tests prove it.

## Screenshots

Captured by the end-to-end test (`npm run screenshots`) on the web build at iPhone size. The same code runs on iOS and Android.

**Doing the job.** Contact actions, office notes, then a validated proof of completion: checklist, photos and signature.

<p>
  <img src="docs/screenshots/job-detail.png" width="420" alt="Job detail with progress, call, text and directions" />
  <img src="docs/screenshots/complete-form.png" width="420" alt="Completion form with checklist answers and three photos" />
</p>
<p>
  <img src="docs/screenshots/signature.png" width="420" alt="Notes and customer signature pad" />
  <img src="docs/screenshots/job-saved-offline.png" width="420" alt="Completed job saved on the phone while offline" />
</p>

**Offline and back.** Six changes wait in order with no signal. When the connection returns, the queue drains by itself.

<p>
  <img src="docs/screenshots/sync-queue-offline.png" width="420" alt="Sync screen listing six changes waiting for signal" />
  <img src="docs/screenshots/sync-done.png" width="420" alt="Sync screen after reconnecting: everything is synced" />
</p>

**When the office changed the job.** The server answers with a conflict, not an error. The phone takes the office's version and says so plainly.

<p>
  <img src="docs/screenshots/conflict.png" width="420" alt="Job cancelled by the office, update not applied" />
  <img src="docs/screenshots/fail-form.png" width="420" alt="Recording a visit that could not be completed" />
</p>

**Pro plan and AI job reports.** Subscriptions through RevenueCat. The report is written on the server from the synced job record.

<p>
  <img src="docs/screenshots/paywall.png" width="420" alt="Groundwork Pro paywall with trial" />
  <img src="docs/screenshots/ai-report.png" width="420" alt="AI job report with summary, work performed and customer message" />
</p>

**Dark mode and demo controls.**

<p>
  <img src="docs/screenshots/today-dark.png" width="420" alt="Today screen in dark mode" />
  <img src="docs/screenshots/demo-controls.png" width="420" alt="Settings with demo controls for signal, server errors and conflicts" />
</p>

## Features

**For the technician**

- The day as a route: stops in order, next stop highlighted, progress for the day.
- One tap to call, text or get directions. Office notes shown where they matter.
- Status flow (on the way, on site, done) checked against a state machine, so the UI only offers valid moves.
- Proof of completion: per-job-type checklist, up to 4 photos (20 on Pro), notes and a finger-drawn signature. Validated with Zod before anything is saved.
- A "can't complete" flow with a required reason, notes and optional photos.
- A sync screen that shows every waiting change, retry timing, server responses, and Retry or Discard for anything rejected.
- Light and dark themes, haptics on device, screen-reader labels and roles throughout.

**Offline sync engine** (`src/sync`, `src/data`)

- The local SQLite database is the source of truth. Every screen reads from it, so the app behaves the same with or without signal.
- A change is applied to the job and written to the outbox in **one transaction**, together with the photos it references.
- Photos are copied out of the camera cache into the app's documents folder **before** they are referenced, so a queued upload can never point at a missing file.
- Items are sent oldest first **per job**. A stuck job holds back only its own changes; every other job keeps flowing.
- Transient failures (no network, 5xx, 429) retry with capped exponential backoff and jitter, with no limit. Data is never dropped by a retry counter.
- A definite rejection stops that item and shows it to the technician. An expired session pauses the queue until they sign in again.
- Crash safe: anything left in flight by a killed app goes back in the queue on start. The server de-duplicates replays.
- Server refreshes never overwrite changes the server has not confirmed yet.

**Backend** (`supabase/`)

- Multi-tenant Postgres schema with Row Level Security on every table. Technicians see only jobs assigned to them, admins see their organisation, and no one sees another organisation.
- Technicians cannot write jobs directly. All field changes go through `apply_job_mutation()`, which:
  - is idempotent on the client's mutation id;
  - checks the transition against the same state machine as the app;
  - verifies that every referenced photo was really uploaded, that the checklist is complete and that a signature exists;
  - enforces the plan's photo limit on the server;
  - returns a **conflict** (not an error) when the office cancelled or reassigned the job.
- Private storage bucket with policies scoped to `org/job/photo.jpg`. Path traversal and cross-org paths are refused.
- `job-report` Edge Function: Pro-only AI report with a per-user daily quota that is refunded when the model fails. User-written notes are fenced and stripped so they cannot steer the prompt. The model's reply is parsed strictly. Works with Anthropic or any OpenAI-compatible endpoint, chosen by environment variable.
- `revenuecat-webhook` Edge Function: keeps `entitlements` in step with the App Store and Google Play. A shared-secret check runs in constant time, and late or duplicate events can never downgrade a newer state.

**Subscriptions**

- RevenueCat on iOS and Android (StoreKit 2 and Play Billing), with the Supabase user id as the RevenueCat app user id.
- The app reads the plan for the UI. The server enforces it, so a modified app gains nothing.
- Demo billing runs the whole trial and upgrade flow without store accounts. The web build reads the plan from the server.

## Tech stack

| Area           | Choice                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------- |
| App            | Expo SDK 58, React Native 0.88, Expo Router (typed routes), TypeScript strict             |
| State and data | expo-sqlite (device and web), TanStack Query for local reads, Zustand for app state       |
| Forms          | React Hook Form + Zod                                                                     |
| Media          | expo-image-picker, expo-file-system, react-native-svg signature pad                       |
| Backend        | Supabase: Postgres, Row Level Security, Storage, Edge Functions (Deno)                    |
| AI             | Anthropic Messages API or any OpenAI-compatible Chat Completions endpoint                 |
| Billing        | RevenueCat (react-native-purchases) plus a server-side webhook                            |
| Quality        | Jest, React Native Testing Library, PGlite, Deno test, Playwright, ESLint, GitHub Actions |
| Release        | EAS Build profiles (development, preview, production)                                     |

## Architecture

```mermaid
flowchart LR
  subgraph Phone
    UI[Screens] -->|read| DB[(SQLite)]
    UI -->|change| SVC[Services]
    SVC -->|one transaction:<br/>job + photos + outbox| DB
    ENG[Sync engine] -->|due items, per-job order| DB
  end
  ENG -->|upload, idempotent on photo id| ST[(Storage<br/>org/job/photo.jpg)]
  ENG -->|rpc apply_job_mutation| PG[(Postgres + RLS)]
  ENG -->|rpc list_my_jobs| PG
  UI -->|Pro| FN[job-report<br/>Edge Function] --> LLM[Model provider]
  RC[RevenueCat] -->|webhook| WH[revenuecat-webhook] --> PG
```

What happens to one completion with no signal:

```mermaid
sequenceDiagram
  autonumber
  participant T as Technician
  participant App
  participant DB as SQLite outbox
  participant S as Supabase
  T->>App: Complete job (3 photos, signature)
  App->>DB: copy photos to documents dir
  App->>DB: txn: job=completed, queue 3 photos + completion
  Note over App,DB: Saved. UI shows "Saved on phone".
  App--xS: no signal: retry later with backoff
  Note over App: signal returns (NetInfo / foreground / timer)
  loop oldest first, per job
    App->>S: upload photo (409 "exists" = earlier success)
    App->>S: register_job_photo
  end
  App->>S: apply_job_mutation(id, payload)
  S-->>App: applied | duplicate | conflict
  App->>DB: delete outbox item, merge server job
```

The reasons behind each decision, the outbox schema and the error classification are in [docs/architecture.md](docs/architecture.md).

## Quality

| Check                    | What runs                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`      | TypeScript strict with `noUncheckedIndexedAccess`                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run lint`           | ESLint with the Expo config, React Hooks and React Compiler rules                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm test`               | **71 Jest tests** in three projects: **logic** (sync engine, outbox, state machine, validation, backoff, error classification) on Node's built-in SQLite, the same engine as the phone; **ui** (components with React Native Testing Library); **db** (the real migration on PGlite: RLS, storage paths, idempotency, conflicts, photo and plan checks, quota, webhook ordering, and drift checks that fail if the SQL rules differ from the TypeScript ones) |
| `npm run test:functions` | **12 Deno tests** for both Edge Functions: auth, validation, Pro gating, quota refunds, prompt fencing, strict parsing, webhook secret and event mapping                                                                                                                                                                                                                                                                                                      |
| `npm run e2e`            | Playwright drives a full day on the web build: offline completion with photos and a signature, queue, reconnect, upgrade, AI report, conflict and a failed visit. It also fails on any console error.                                                                                                                                                                                                                                                         |

All of it runs in GitHub Actions on every push (`.github/workflows/ci.yml`).

## Quick start (demo mode, no keys)

```bash
git clone https://github.com/mubarizarshad6/expo-offline-field-app
cd expo-offline-field-app
npm install
npx expo start        # press i, a or w, or scan the QR code with Expo Go
```

In demo mode a local server with the same rules as the real backend runs on the device, and its state survives restarts. Things to try:

- **Settings > No signal**, then start a job, arrive, and complete it with photos and a signature. Open **Sync** to see the queue, then turn signal back on.
- **Fail next 3 requests**, then make a change and watch the retry countdown on the Sync screen.
- **Cancel next job from the office**, then try to start that job on the phone.
- **See Pro** on a finished job, start the demo trial and generate a report.

The web build needs cross-origin isolation for SQLite in the browser. `npx expo start --web` sets it for you, and `npm run web:build && npm run web:serve` shows the headers a production host must send.

## Connect a real backend

1. Create a Supabase project and link it: `npx supabase link --project-ref <ref>`
2. Apply the schema: `npx supabase db push`
3. Set the function secrets from `supabase/functions/.env.example`: `npx supabase secrets set --env-file supabase/functions/.env`
4. Deploy the functions: `npx supabase functions deploy job-report` and `npx supabase functions deploy revenuecat-webhook --no-verify-jwt`
5. Copy `.env.example` to `.env`, add your project URL and publishable key, then restart Expo.
6. Sign in once with your email (6-digit code), then load a sample day from the SQL editor using `supabase/seed.sql`:
   ```sql
   select public.seed_sample_jobs((select id from auth.users where email = 'you@example.com'));
   ```

Locally, `npx supabase start` and `npx supabase db reset` do steps 1 to 3 against Docker.

## Subscriptions with RevenueCat

1. Create a `pro` entitlement and a monthly product with a free trial in RevenueCat, linked to App Store Connect and Google Play.
2. Put the public SDK keys in `.env` (`EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`).
3. In RevenueCat, add a webhook to `https://<ref>.supabase.co/functions/v1/revenuecat-webhook` with the header `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>`.
4. Build a development client (`eas build --profile development`). In-app purchases do not run in Expo Go.

## Project structure

```
src/
  app/                    Expo Router screens: today, job, complete, fail, sync, settings, paywall, sign-in
  domain/                 Job types, state machine, checklists, Zod schemas (shared with the demo server)
  sync/                   SyncEngine and backoff
  data/                   LocalStore (SQLite schema, outbox, photos), SQL driver, durable photo vault
  remote/                 RemoteApi contract, Supabase transport, demo server and data
  billing/                Billing interface: demo, RevenueCat, server-read plan
  services/               Composition root, session, React Query hooks
  features/ components/   UI by feature, shared components, theme
supabase/
  migrations/             Schema, RLS, storage policies, apply_job_mutation and other RPCs
  functions/              job-report, revenuecat-webhook, shared providers
  tests/                  PGlite database tests
e2e/                      Playwright end-to-end test and photo fixtures
```

## Decisions and trade-offs

- **An outbox of intents, not a sync of rows.** The phone sends "arrived at 10:42" rather than "status = arrived". The server can then validate each step, keep a real event history and reject what no longer makes sense. Full row replication would hide those decisions.
- **Conflicts are answers, not errors.** If the office cancelled a job, retrying will never help, so the server says so and returns its copy. The phone shows the office's version instead of retrying forever or overwriting it.
- **Infinite retries for transient errors.** A retry cap is how field data gets lost. Backoff is capped at five minutes, and the technician can always see and force a retry.
- **One state machine, checked in two places.** The app uses it to offer only valid actions. The database enforces it, and a test fails if the two drift apart.
- **The server owns plan limits.** The client's plan is only for display. Photo limits and AI access are enforced in SQL and in the Edge Function.
- **No full sync framework.** WatermelonDB, PowerSync and Realm are good tools, but this workflow needs ordered intents and photo dependencies more than generic table sync. The engine is about 250 lines plus a 400-line SQLite store, and both are fully tested.

## Not included

To keep the scope honest: no push notifications, no background location tracking, no office web dashboard (admins work through RLS-protected tables), and uploads run while the app is open rather than through OS background transfer. Each would plug into the existing boundaries: the outbox, `RemoteApi` and the admin RLS policies.

## License

MIT. See [LICENSE](LICENSE).
