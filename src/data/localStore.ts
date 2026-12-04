import type { Job, JobMutation, JobReport, PhotoRecord } from '@/domain/types';

import type { SqlDriver, SqlExecutor } from './db/driver';

export type OutboxState = 'pending' | 'in_flight' | 'failed' | 'conflict';

export type OutboxItem =
  (OutboxBase & { kind: 'photo'; payload: { photoId: string } }) | (OutboxBase & { kind: 'mutation'; payload: JobMutation });

interface OutboxBase {
  seq: number;
  id: string;
  jobId: string;
  state: OutboxState;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  createdAt: string;
}

interface OutboxRow {
  seq: number;
  id: string;
  kind: 'photo' | 'mutation';
  job_id: string;
  payload: string;
  state: OutboxState;
  attempts: number;
  next_attempt_at: number;
  last_error: string | null;
  created_at: string;
}

interface PhotoRow {
  id: string;
  job_id: string;
  local_uri: string;
  taken_at: string;
  width: number | null;
  height: number | null;
  remote_path: string | null;
  queued: number;
}

export interface OutboxSummary {
  pending: number;
  inFlight: number;
  failed: number;
  conflicts: number;
  /** Earliest time a pending item may be retried, or null when nothing waits. */
  nextAttemptAt: number | null;
}

const SCHEMA_VERSION = 1;

const MIGRATIONS: Record<number, string> = {
  1: `
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY NOT NULL,
      day TEXT NOT NULL,
      position INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS jobs_day ON jobs (day, position);

    CREATE TABLE IF NOT EXISTS outbox (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('photo', 'mutation')),
      job_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS outbox_job ON outbox (job_id, seq);

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY NOT NULL,
      job_id TEXT NOT NULL,
      local_uri TEXT NOT NULL,
      taken_at TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      remote_path TEXT,
      queued INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS photos_job ON photos (job_id);

    CREATE TABLE IF NOT EXISTS proofs (
      job_id TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      job_id TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `,
};

function toItem(row: OutboxRow): OutboxItem {
  return {
    seq: row.seq,
    id: row.id,
    kind: row.kind,
    jobId: row.job_id,
    payload: JSON.parse(row.payload),
    state: row.state,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    createdAt: row.created_at,
  } as OutboxItem;
}

function toPhoto(row: PhotoRow): PhotoRecord {
  return {
    id: row.id,
    jobId: row.job_id,
    localUri: row.local_uri,
    takenAt: row.taken_at,
    width: row.width,
    height: row.height,
    remotePath: row.remote_path,
  };
}

async function writeJob(tx: SqlExecutor, job: Job) {
  await tx.run(
    `INSERT INTO jobs (id, day, position, data) VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET day = excluded.day, position = excluded.position, data = excluded.data`,
    [job.id, job.day, job.position, JSON.stringify(job)],
  );
}

async function hasUnsyncedChanges(tx: SqlExecutor, jobId: string): Promise<boolean> {
  const row = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM outbox WHERE job_id = ? AND kind = 'mutation' AND state IN ('pending', 'in_flight', 'failed')`,
    [jobId],
  );
  return (row?.n ?? 0) > 0;
}

/**
 * Takes the server's copy of a job unless the device still holds changes the
 * server has not seen. Then the local status wins and only office-owned fields
 * (notes, window, order) and the version come from the server.
 */
async function mergeServerJob(tx: SqlExecutor, server: Job) {
  const localRow = await tx.get<{ data: string }>(`SELECT data FROM jobs WHERE id = ?`, [server.id]);
  if (localRow && (await hasUnsyncedChanges(tx, server.id))) {
    const local = JSON.parse(localRow.data) as Job;
    await writeJob(tx, {
      ...server,
      status: local.status,
      failureReason: local.failureReason,
      completedAt: local.completedAt,
      updatedAt: local.updatedAt,
    });
    return;
  }
  await writeJob(tx, server);
}

/** Device-side source of truth. Every screen reads from here, never from the network. */
export class LocalStore {
  constructor(private readonly db: SqlDriver) {}

  async migrate(): Promise<void> {
    await this.db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)`);
    const current = Number((await this.getMeta('schema_version')) ?? 0);
    for (let v = current + 1; v <= SCHEMA_VERSION; v++) {
      const sql = MIGRATIONS[v];
      if (!sql) throw new Error(`Missing local migration ${v}`);
      await this.db.transaction(async (tx) => {
        await tx.exec(sql);
        await tx.run(`INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)`, [String(v)]);
      });
    }
  }

  // ---------- meta ----------

  async getMeta(key: string): Promise<string | null> {
    const row = await this.db.get<{ value: string }>(`SELECT value FROM meta WHERE key = ?`, [key]);
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.run(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`, [key, value]);
  }

  // ---------- jobs ----------

  async listJobs(day: string): Promise<Job[]> {
    const rows = await this.db.all<{ data: string }>(`SELECT data FROM jobs WHERE day = ? ORDER BY position`, [day]);
    return rows.map((r) => JSON.parse(r.data) as Job);
  }

  async getJob(id: string): Promise<Job | null> {
    const row = await this.db.get<{ data: string }>(`SELECT data FROM jobs WHERE id = ?`, [id]);
    return row ? (JSON.parse(row.data) as Job) : null;
  }

  /** Replaces the cached day with the server's list, keeping anything with unsynced work. */
  async replaceDay(day: string, serverJobs: Job[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const keep = new Set(serverJobs.map((j) => j.id));
      const cached = await tx.all<{ id: string }>(`SELECT id FROM jobs WHERE day = ?`, [day]);
      for (const { id } of cached) {
        const anyOutbox = await tx.get<{ n: number }>(`SELECT COUNT(*) AS n FROM outbox WHERE job_id = ?`, [id]);
        if (!keep.has(id) && (anyOutbox?.n ?? 0) === 0) await tx.run(`DELETE FROM jobs WHERE id = ?`, [id]);
      }
      for (const job of serverJobs) await mergeServerJob(tx, job);
    });
  }

  async acceptServerJob(job: Job): Promise<void> {
    await this.db.transaction((tx) => mergeServerJob(tx, job));
  }

  // ---------- photos ----------

  async addDraftPhoto(photo: PhotoRecord): Promise<void> {
    await this.db.run(
      `INSERT INTO photos (id, job_id, local_uri, taken_at, width, height, remote_path, queued) VALUES (?, ?, ?, ?, ?, ?, NULL, 0)`,
      [photo.id, photo.jobId, photo.localUri, photo.takenAt, photo.width, photo.height],
    );
  }

  async listPhotos(jobId: string): Promise<PhotoRecord[]> {
    const rows = await this.db.all<PhotoRow>(`SELECT * FROM photos WHERE job_id = ? ORDER BY taken_at`, [jobId]);
    return rows.map(toPhoto);
  }

  async getPhoto(id: string): Promise<PhotoRecord | null> {
    const row = await this.db.get<PhotoRow>(`SELECT * FROM photos WHERE id = ?`, [id]);
    return row ? toPhoto(row) : null;
  }

  /** Removes a photo that was never queued. Queued photos are evidence and cannot be removed. */
  async deleteDraftPhoto(id: string): Promise<PhotoRecord | null> {
    const row = await this.db.get<PhotoRow>(`SELECT * FROM photos WHERE id = ? AND queued = 0`, [id]);
    if (!row) return null;
    await this.db.run(`DELETE FROM photos WHERE id = ?`, [id]);
    return toPhoto(row);
  }

  // ---------- outbox ----------

  /**
   * Applies a change locally and queues it, in one transaction: the photos it
   * references first, then the mutation. If the app dies halfway, nothing is half-queued.
   */
  async enqueue(mutation: JobMutation, optimisticJob: Job): Promise<void> {
    const photoIds = mutation.type === 'status' ? [] : mutation.payload.photoIds;
    await this.db.transaction(async (tx) => {
      for (const photoId of photoIds) {
        const photo = await tx.get<PhotoRow>(`SELECT * FROM photos WHERE id = ? AND job_id = ?`, [photoId, mutation.jobId]);
        if (!photo) throw new Error(`Photo ${photoId} is not stored on this device`);
        if (photo.queued) continue;
        await tx.run(`UPDATE photos SET queued = 1 WHERE id = ?`, [photoId]);
        await tx.run(`INSERT INTO outbox (id, kind, job_id, payload, created_at) VALUES (?, 'photo', ?, ?, ?)`, [
          `photo:${photoId}`,
          mutation.jobId,
          JSON.stringify({ photoId }),
          mutation.occurredAt,
        ]);
      }
      await tx.run(`INSERT INTO outbox (id, kind, job_id, payload, created_at) VALUES (?, 'mutation', ?, ?, ?)`, [
        mutation.id,
        mutation.jobId,
        JSON.stringify(mutation),
        mutation.occurredAt,
      ]);
      if (mutation.type !== 'status') {
        // Kept after the outbox entry is gone, so the job screen can still show the proof.
        await tx.run(`INSERT OR REPLACE INTO proofs (job_id, data) VALUES (?, ?)`, [mutation.jobId, JSON.stringify(mutation)]);
      }
      await writeJob(tx, optimisticJob);
    });
  }

  /**
   * Items ready to send, oldest first. An item waits while any earlier item for
   * the same job is still in the outbox, so one stuck job never blocks the others
   * and a job's changes always reach the server in the order they happened.
   */
  async dueItems(now: number, limit = 20): Promise<OutboxItem[]> {
    const rows = await this.db.all<OutboxRow>(
      `SELECT o.* FROM outbox o
       WHERE o.state = 'pending' AND o.next_attempt_at <= ?
         AND NOT EXISTS (SELECT 1 FROM outbox p WHERE p.job_id = o.job_id AND p.seq < o.seq)
       ORDER BY o.seq LIMIT ?`,
      [now, limit],
    );
    return rows.map(toItem);
  }

  async listOutbox(): Promise<OutboxItem[]> {
    const rows = await this.db.all<OutboxRow>(`SELECT * FROM outbox ORDER BY seq`);
    return rows.map(toItem);
  }

  async summary(): Promise<OutboxSummary> {
    const rows = await this.db.all<{ state: OutboxState; n: number }>(`SELECT state, COUNT(*) AS n FROM outbox GROUP BY state`);
    const count = (s: OutboxState) => rows.find((r) => r.state === s)?.n ?? 0;
    const next = await this.db.get<{ t: number | null }>(`SELECT MIN(next_attempt_at) AS t FROM outbox WHERE state = 'pending'`);
    return {
      pending: count('pending'),
      inFlight: count('in_flight'),
      failed: count('failed'),
      conflicts: count('conflict'),
      nextAttemptAt: next?.t ?? null,
    };
  }

  async markInFlight(id: string): Promise<void> {
    await this.db.run(`UPDATE outbox SET state = 'in_flight' WHERE id = ?`, [id]);
  }

  async completePhoto(item: OutboxItem & { kind: 'photo' }, remotePath: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(`UPDATE photos SET remote_path = ? WHERE id = ?`, [remotePath, item.payload.photoId]);
      await tx.run(`DELETE FROM outbox WHERE id = ?`, [item.id]);
    });
  }

  async completeMutation(item: OutboxItem & { kind: 'mutation' }, serverJob: Job): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(`DELETE FROM outbox WHERE id = ?`, [item.id]);
      await mergeServerJob(tx, serverJob);
    });
  }

  async scheduleRetry(id: string, attempts: number, nextAttemptAt: number, error: string): Promise<void> {
    await this.db.run(`UPDATE outbox SET state = 'pending', attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?`, [
      attempts,
      nextAttemptAt,
      error,
      id,
    ]);
  }

  /** Back to pending without counting an attempt (e.g. the session expired mid-request). */
  async release(id: string): Promise<void> {
    await this.db.run(`UPDATE outbox SET state = 'pending' WHERE id = ? AND state = 'in_flight'`, [id]);
  }

  async markFailed(id: string, attempts: number, error: string): Promise<void> {
    await this.db.run(`UPDATE outbox SET state = 'failed', attempts = ?, last_error = ? WHERE id = ?`, [attempts, error, id]);
  }

  /** The office changed the job: every queued change for it is now moot. The server copy wins. */
  async markConflict(jobId: string, reason: string, serverJob: Job): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(`UPDATE outbox SET state = 'conflict', last_error = ? WHERE job_id = ?`, [reason, jobId]);
      await writeJob(tx, serverJob);
    });
  }

  /** Crash recovery: anything left in flight by a killed process goes back to the queue. */
  async recoverInFlight(): Promise<number> {
    const row = await this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM outbox WHERE state = 'in_flight'`);
    await this.db.run(`UPDATE outbox SET state = 'pending' WHERE state = 'in_flight'`);
    return row?.n ?? 0;
  }

  async retry(id: string): Promise<void> {
    await this.db.run(`UPDATE outbox SET state = 'pending', next_attempt_at = 0 WHERE id = ? AND state = 'failed'`, [id]);
  }

  async retryAllNow(): Promise<void> {
    await this.db.run(`UPDATE outbox SET next_attempt_at = 0 WHERE state = 'pending'`);
  }

  /** Drops a failed or conflicting item. Its photos stay on the device. */
  async discard(id: string): Promise<void> {
    await this.db.run(`DELETE FROM outbox WHERE id = ? AND state IN ('failed', 'conflict')`, [id]);
  }

  // ---------- proofs ----------

  /** The completion or failure recorded on this phone for a job, if any. */
  async getProof(jobId: string): Promise<Exclude<JobMutation, { type: 'status' }> | null> {
    const row = await this.db.get<{ data: string }>(`SELECT data FROM proofs WHERE job_id = ?`, [jobId]);
    return row ? JSON.parse(row.data) : null;
  }

  // ---------- reports ----------

  async saveReport(report: JobReport): Promise<void> {
    await this.db.run(`INSERT OR REPLACE INTO reports (job_id, data) VALUES (?, ?)`, [report.jobId, JSON.stringify(report)]);
  }

  async getReport(jobId: string): Promise<JobReport | null> {
    const row = await this.db.get<{ data: string }>(`SELECT data FROM reports WHERE job_id = ?`, [jobId]);
    return row ? (JSON.parse(row.data) as JobReport) : null;
  }

  async clearAll(): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of ['jobs', 'outbox', 'photos', 'proofs', 'reports']) await tx.run(`DELETE FROM ${table}`);
      await tx.run(`DELETE FROM meta WHERE key <> 'schema_version'`);
    });
  }
}
