# Architecture

This document explains how Groundwork keeps field work safe without signal, and why it is built this way. The README has the overview. Here are the details.

## Layers

```
screens (src/app, src/features)
   │  read with React Query hooks          ▲ invalidated after every local change and sync
   ▼                                       │
services (src/services/createServices.ts) ─┘  composition root: builds everything for one session
   │
   ├── LocalStore (src/data/localStore.ts)     SQLite: jobs, outbox, photos, proofs, reports, meta
   ├── SyncEngine (src/sync/syncEngine.ts)     drains the outbox, refreshes the day
   ├── RemoteApi (src/remote/types.ts)         SupabaseRemote in production, DemoServer in demo mode
   └── Billing (src/billing/types.ts)          RevenueCat, server-read plan, or demo
```

Screens never call the network. They read from SQLite and call service actions. A service action writes locally first, then nudges the engine. That one rule is why the app behaves the same with and without signal.

The domain folder (`src/domain`) holds types, the job state machine, checklists and Zod schemas. The demo server and the app import it, and the database tests import it to check that the SQL rules match.

## The outbox

```sql
CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,  -- global order of creation
  id TEXT NOT NULL UNIQUE,                -- mutation UUID (server idempotency key) or "photo:<uuid>"
  kind TEXT NOT NULL,                     -- 'photo' | 'mutation'
  job_id TEXT NOT NULL,
  payload TEXT NOT NULL,                  -- JSON
  state TEXT NOT NULL DEFAULT 'pending',  -- pending | in_flight | failed | conflict
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL                -- when the technician did it
);
```

Sent items are deleted. What remains is exactly the work the server has not confirmed. The Sync screen lists it, and the hi-vis "Saved on phone" tag marks the jobs it belongs to.

### Enqueue

`LocalStore.enqueue(mutation, optimisticJob)` runs one SQLite transaction:

1. For each photo the change references: check that it exists for this job, mark it queued, and insert a `photo` outbox row.
2. Insert the `mutation` row.
3. For a completion or failure, store the proof in `proofs`, so the job screen can show it after the outbox row is gone.
4. Write the optimistic job.

If anything throws (for example a photo id that is not on the device), nothing is written. A queued photo can no longer be deleted from the form, because it is evidence.

### Ordering

```sql
SELECT o.* FROM outbox o
WHERE o.state = 'pending' AND o.next_attempt_at <= :now
  AND NOT EXISTS (SELECT 1 FROM outbox p WHERE p.job_id = o.job_id AND p.seq < o.seq)
ORDER BY o.seq
```

An item is due only when nothing older for the same job is still in the outbox. So:

- photos always go before the completion that references them (they were inserted first);
- "arrived" always goes before "completed";
- a job stuck on a rejected item holds back only its own later changes.

### Engine run

```
sync()
  if a run is in progress: join it, and schedule one more run afterwards
  if signed out or offline: report the phase and stop
  loop:
    batch = dueItems(now)
    for each item: process
      photo     -> uploadPhoto      -> mark uploaded, delete row
      mutation  -> applyMutation    -> applied/duplicate: delete row, merge server job
                                    -> conflict: mark job's rows 'conflict', take server job
      error     -> classify (below)
  refresh today's jobs (merge, see below)
  set a timer for the earliest next_attempt_at
```

Triggers: app start (which also re-queues `in_flight` rows left by a killed process), every local change, NetInfo reporting the connection is back, the app returning to the foreground, the retry timer, pull to refresh, and **Sync now**.

### Error classification

| Source                                                            | Kind       | Engine action                                                                   |
| ----------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| `TypeError: Network request failed`, fetch aborted, timeout       | `network`  | schedule a retry with backoff, stop this run (the rest would fail the same way) |
| HTTP 5xx, 408, 429                                                | `server`   | schedule a retry with backoff, continue with other jobs                         |
| Postgres `28000`, PostgREST `PGRST301`/`PGRST303`, HTTP 401       | `auth`     | release the item without counting an attempt, pause until sign-in               |
| Postgres `22023` (invalid change), `P0002` (not found), other 4xx | `rejected` | mark `failed`, show it in Sync with Retry and Discard                           |

Codes come from the `RAISE ... USING errcode` lines in the migration. `classifyError` in `src/remote/supabaseRemote.ts` maps them, and its tests cover every row.

Backoff is `min(5 min, 2 s × 2^(attempt-1))`, with half of it fixed and half random ("equal jitter"). The fixed half keeps retries spaced out. The random half stops a crew of phones that regain signal together from retrying in lockstep. There is no retry limit for transient errors.

### Merging server refreshes

`replaceDay(day, serverJobs)`:

- A job with unconfirmed mutations keeps its local status, failure reason and completion time. It takes everything else from the server (office notes, window, order, version), so the office's edits still show.
- A job without pending work takes the server copy as-is.
- A job the server no longer lists for this technician is removed, unless it still has outbox rows.

## The server side

### `apply_job_mutation(p_id, p_job_id, p_type, p_payload, p_occurred_at)`

A `security definer` function with `search_path = ''`. In order:

1. Not signed in: `28000`.
2. `job_events` already has `p_id`: return `duplicate` with the current job. The event row is the idempotency record, so no separate table is needed. A reused id for another job or user is rejected.
3. Lock the job row (`for update`), so two devices cannot race one job.
4. Not a member of the job's org: `P0002`. Jobs from other tenants look exactly like missing jobs.
5. Reassigned or cancelled by the office: return `conflict` with a reason and the server copy.
6. Transition not allowed by `gw_can_transition`: `22023`.
7. Completion or failure: every photo id must exist in `job_photos` for this job, and the count must fit the plan. A completion also needs at least one photo, an answer to every required checklist question for the job kind (from `checklist_questions`), a signer name and a signature.
8. Update the job (`version + 1`), and set `completed_at` to the time the technician acted, capped at `now()` in case the device clock runs ahead.
9. Insert the event, and return `applied` with the job as camelCase JSON matching `src/domain/types.ts`.

### Photos

Paths are `<org_id>/<job_id>/<photo_id>.jpg`. `gw_photo_path_allowed` checks the shape, that the job belongs to that org, and that the caller can see the job. Both storage policies (insert and select) use it. After uploading, the app calls `register_job_photo`, which refuses to register a file that is not in storage. A repeat upload of the same id returns 409, which the transport treats as an earlier success.

### Tenancy

| Role                          | jobs                                  | job_events / job_photos / job_reports | entitlements                         |
| ----------------------------- | ------------------------------------- | ------------------------------------- | ------------------------------------ |
| technician                    | read own assigned jobs                | read for visible jobs                 | read own                             |
| admin                         | read, create, edit, delete in own org | read for org jobs                     | read own                             |
| service role (Edge Functions) | all                                   | writes reports                        | writes via `apply_entitlement_event` |

Direct `insert/update/delete` on event, photo, report, usage and entitlement tables is revoked for `anon` and `authenticated`.

### AI report function

`supabase/functions/job-report/handler.ts` is a pure handler with injected dependencies, so it is tested without a network. In order: auth, input validation, load the job **with the caller's JWT** (RLS decides visibility), require a finished job, check Pro on the server, take one unit of daily quota, call the model, parse strictly, store, return. If the model call or the parsing fails, the quota is refunded. Technician and office notes are wrapped in tags, with any tag-like text and control characters stripped. The system prompt treats them as data.

### Entitlements

`apply_entitlement_event` upserts only when the event is newer than the last one applied (`source_event_at`). RevenueCat can deliver late, out of order or twice. An `EXPIRATION` from last week must not downgrade a renewal that arrived first. `CANCELLATION` only turns off auto-renew, so access stays until `expiration_at_ms`.

## Photos on the device

The camera and the picker return files in cache directories the OS may clear. `photoVault.save` copies each photo into `Paths.document/photos/<id>.jpg` before anything references it. On web there is no documents directory, so the photo is stored as a data URL in the SQLite row. That survives a reload the same way.

## Web build notes

expo-sqlite runs on web as SQLite compiled to WebAssembly in a worker with OPFS storage. It needs `SharedArrayBuffer`, so the page must be cross-origin isolated (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`). `metro.config.js` adds these headers for development, and `scripts/serve-web.mjs` shows them for hosting. Store purchases are not available on web, so the plan is read from the server there.

## Testing strategy

- **Logic on the real engine.** The sync engine and store tests run on Node's built-in SQLite through the same `SqlDriver` interface the app uses. They use a deterministic clock, timers and randomness, so backoff timing is asserted exactly.
- **The real migration.** Database tests load `supabase/migrations/*.sql` into PGlite (Postgres in WebAssembly) with a small Supabase stub, then act as different users, as PostgREST does. One migrated database is cloned per test, so the suite takes about 10 seconds.
- **Drift checks.** The state machine and the checklist questions exist in TypeScript and SQL. Two tests fail if they ever differ.
- **Contract fakes over mocks.** The demo server implements `RemoteApi` with the production rules, so engine tests exercise real outcomes (duplicate, conflict, rejection) rather than mocked return values.
- **One end-to-end path.** Playwright runs the whole field day on the web build and fails on any console error.
