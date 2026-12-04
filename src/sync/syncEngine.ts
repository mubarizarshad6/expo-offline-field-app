import type { LocalStore, OutboxItem, OutboxSummary } from '@/data/localStore';
import { RemoteError, type RemoteApi } from '@/remote/types';

import { backoffDelay, DEFAULT_BACKOFF, type BackoffPolicy } from './backoff';

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'signed_out';

export interface SyncSnapshot extends OutboxSummary {
  phase: SyncPhase;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface SyncEngineDeps {
  store: LocalStore;
  remote: RemoteApi;
  /** Which day to refresh from the server after the outbox drains. */
  currentDay: () => string;
  isOnline: () => boolean;
  now?: () => number;
  random?: () => number;
  backoff?: BackoffPolicy;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  onChange?: (snapshot: SyncSnapshot) => void;
}

export interface SyncResult {
  sent: number;
  retried: number;
  failed: number;
  conflicts: number;
  pulled: boolean;
}

const LAST_SYNC_KEY = 'last_synced_at';

/**
 * Drains the outbox to the server and refreshes the day's jobs.
 *
 * Guarantees:
 * - Single flight: overlapping triggers (network back, app foreground, new change)
 *   join the run already in progress instead of sending twice.
 * - Per-job order: photos before the completion that references them, changes in
 *   the order they happened. Other jobs keep flowing if one is stuck.
 * - Nothing is dropped on a transient error. Network and 5xx errors retry forever
 *   with capped, jittered backoff; only a definite rejection stops an item, and
 *   the technician sees it in the Sync screen.
 * - Crash safe: items left in flight by a killed process are re-queued on start,
 *   and the server de-duplicates by id, so a replay is harmless.
 */
export class SyncEngine {
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly backoff: BackoffPolicy;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  private running: Promise<SyncResult> | null = null;
  private rerunRequested = false;
  private timer: unknown = null;
  private stopped = true;
  private phase: SyncPhase = 'idle';
  private lastError: string | null = null;
  private signedOut = false;

  constructor(private readonly deps: SyncEngineDeps) {
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
    this.backoff = deps.backoff ?? DEFAULT_BACKOFF;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  /** Re-queues anything a killed process left in flight, then runs a first sync. */
  async start(): Promise<SyncResult> {
    this.stopped = false;
    await this.deps.store.recoverInFlight();
    await this.emit();
    return this.sync();
  }

  /** Stops scheduling and waits for any run in progress to finish. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.rerunRequested = false;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  /** Call after the user signs in again. */
  resume(): Promise<SyncResult> {
    this.signedOut = false;
    return this.sync();
  }

  /**
   * Runs a sync now, or joins the one in progress. When a run is already going,
   * one more run is scheduled afterwards so a change queued mid-run is not missed.
   */
  sync(options: { pull?: boolean } = {}): Promise<SyncResult> {
    if (this.running) {
      this.rerunRequested = true;
      return this.running;
    }
    this.running = this.run(options.pull ?? true).finally(() => {
      this.running = null;
      if (this.rerunRequested && !this.stopped) {
        this.rerunRequested = false;
        void this.sync({ pull: false });
      }
    });
    return this.running;
  }

  /** Retry everything that is waiting on backoff, e.g. after the user taps "Sync now". */
  async syncNow(): Promise<SyncResult> {
    await this.deps.store.retryAllNow();
    return this.sync();
  }

  async snapshot(): Promise<SyncSnapshot> {
    const summary = await this.deps.store.summary();
    return {
      ...summary,
      phase: this.phase,
      lastSyncedAt: await this.deps.store.getMeta(LAST_SYNC_KEY),
      lastError: this.lastError,
    };
  }

  private async run(pull: boolean): Promise<SyncResult> {
    const result: SyncResult = { sent: 0, retried: 0, failed: 0, conflicts: 0, pulled: false };
    if (this.stopped) return result;
    if (this.signedOut) return this.finish(result, 'signed_out');
    if (!this.deps.isOnline()) return this.finish(result, 'offline');

    await this.setPhase('syncing');

    let halted: SyncPhase | null = null;
    drain: while (!halted) {
      const batch = await this.deps.store.dueItems(this.now());
      if (batch.length === 0) break;
      for (const item of batch) {
        const outcome = await this.process(item);
        if (outcome === 'sent') result.sent++;
        else if (outcome === 'retry') result.retried++;
        else if (outcome === 'failed') result.failed++;
        else if (outcome === 'conflict') result.conflicts++;
        else {
          halted = outcome;
          continue drain;
        }
      }
    }

    if (!halted && pull) {
      try {
        const day = this.deps.currentDay();
        await this.deps.store.replaceDay(day, await this.deps.remote.fetchJobs(day));
        await this.deps.store.setMeta(LAST_SYNC_KEY, new Date(this.now()).toISOString());
        result.pulled = true;
        this.lastError = null;
      } catch (error) {
        halted = this.haltFor(error) ?? null;
        this.lastError = describe(error);
      }
    } else if (!halted && result.sent > 0) {
      await this.deps.store.setMeta(LAST_SYNC_KEY, new Date(this.now()).toISOString());
    }

    return this.finish(result, halted ?? 'idle');
  }

  private async process(item: OutboxItem): Promise<'sent' | 'retry' | 'failed' | 'conflict' | SyncPhase> {
    const { store, remote } = this.deps;
    await store.markInFlight(item.id);
    try {
      if (item.kind === 'photo') {
        const photo = await store.getPhoto(item.payload.photoId);
        if (!photo) throw new RemoteError('rejected', 'Photo file is missing from this device');
        const { remotePath } = await remote.uploadPhoto(photo);
        await store.completePhoto(item, remotePath);
        return 'sent';
      }

      const response = await remote.applyMutation(item.payload);
      if (response.result === 'conflict') {
        await store.markConflict(item.jobId, response.reason, response.job);
        return 'conflict';
      }
      await store.completeMutation(item, response.job);
      return 'sent';
    } catch (error) {
      const attempts = item.attempts + 1;
      const message = describe(error);
      this.lastError = message;

      if (error instanceof RemoteError && error.kind === 'auth') {
        await store.release(item.id);
        this.signedOut = true;
        return 'signed_out';
      }
      if (error instanceof RemoteError && error.retryable) {
        const delay = backoffDelay(attempts, this.backoff, this.random);
        await store.scheduleRetry(item.id, attempts, this.now() + delay, message);
        // A network error means the rest of the batch would fail the same way.
        return error.kind === 'network' ? 'offline' : 'retry';
      }
      await store.markFailed(item.id, attempts, message);
      return 'failed';
    }
  }

  private haltFor(error: unknown): SyncPhase | undefined {
    if (error instanceof RemoteError && error.kind === 'auth') {
      this.signedOut = true;
      return 'signed_out';
    }
    if (error instanceof RemoteError && error.kind === 'network') return 'offline';
    return undefined;
  }

  private async finish(result: SyncResult, phase: SyncPhase): Promise<SyncResult> {
    await this.setPhase(phase);
    await this.scheduleNext();
    return result;
  }

  private async scheduleNext(): Promise<void> {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    if (this.stopped || this.signedOut) return;
    const { nextAttemptAt } = await this.deps.store.summary();
    if (nextAttemptAt === null) return;
    const wait = Math.max(0, nextAttemptAt - this.now());
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.sync({ pull: false });
    }, wait);
  }

  private async setPhase(phase: SyncPhase): Promise<void> {
    this.phase = phase;
    await this.emit();
  }

  private async emit(): Promise<void> {
    if (this.deps.onChange) this.deps.onChange(await this.snapshot());
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
