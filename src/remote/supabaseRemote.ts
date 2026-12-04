import type { SupabaseClient } from '@supabase/supabase-js';

import type { Job, JobMutation, JobReport, PhotoRecord } from '@/domain/types';

import { errorKindForStatus, RemoteError, type ApplyResult, type RemoteApi } from './types';

interface ErrorLike {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
}

const NETWORK_MESSAGES = /network request failed|failed to fetch|load failed|networkerror|timed? ?out|aborted/i;

/**
 * Turns whatever supabase-js returned into a RemoteError the sync engine can act on.
 * Postgres error codes come from the RAISE statements in the migration.
 */
export function classifyError(error: ErrorLike, status?: number): RemoteError {
  const message = error.message ?? 'Request failed';
  if (error.name === 'TypeError' || error.name === 'FunctionsFetchError' || NETWORK_MESSAGES.test(message)) {
    return new RemoteError('network', 'No connection');
  }
  if (error.code === '28000' || error.code === 'PGRST301' || error.code === 'PGRST303') return new RemoteError('auth', message, 401);
  if (error.code === 'P0002') return new RemoteError('rejected', message, 404);
  if (error.code === '22023') return new RemoteError('rejected', message, 422);
  const httpStatus = status ?? error.status;
  if (httpStatus) return new RemoteError(errorKindForStatus(httpStatus), message, httpStatus);
  return new RemoteError('server', message);
}

export interface SupabaseRemoteDeps {
  client: SupabaseClient;
  readPhoto(uri: string): Promise<ArrayBuffer>;
  /** Org of a cached job, needed to build the storage path. */
  orgIdFor(jobId: string): Promise<string | null>;
}

export class SupabaseRemote implements RemoteApi {
  constructor(private readonly deps: SupabaseRemoteDeps) {}

  async fetchJobs(day: string): Promise<Job[]> {
    const { data, error, status } = await this.call(() => this.deps.client.rpc('list_my_jobs', { p_day: day }));
    if (error) throw classifyError(error, status);
    return (data ?? []) as Job[];
  }

  async uploadPhoto(photo: PhotoRecord): Promise<{ remotePath: string }> {
    const orgId = await this.deps.orgIdFor(photo.jobId);
    if (!orgId) throw new RemoteError('rejected', 'Job is no longer on this device');
    const path = `${orgId}/${photo.jobId}/${photo.id}.jpg`;

    const body = await this.deps.readPhoto(photo.localUri);
    const upload = await this.call(() =>
      this.deps.client.storage.from('job-photos').upload(path, body, { contentType: 'image/jpeg', upsert: false }),
    );
    // "Already exists" means an earlier attempt succeeded but its response was lost.
    const uploadError = upload.error as (ErrorLike & { statusCode?: string }) | null;
    if (uploadError && !(uploadError.statusCode === '409' || /already exists|duplicate/i.test(uploadError.message ?? ''))) {
      throw classifyError(uploadError, Number(uploadError.statusCode) || undefined);
    }

    const { error, status } = await this.call(() =>
      this.deps.client.rpc('register_job_photo', {
        p_id: photo.id,
        p_job_id: photo.jobId,
        p_taken_at: photo.takenAt,
        p_width: photo.width,
        p_height: photo.height,
      }),
    );
    if (error) throw classifyError(error, status);
    return { remotePath: path };
  }

  async applyMutation(mutation: JobMutation): Promise<ApplyResult> {
    const payload = mutation.type === 'status' ? { to: mutation.to } : mutation.payload;
    const { data, error, status } = await this.call(() =>
      this.deps.client.rpc('apply_job_mutation', {
        p_id: mutation.id,
        p_job_id: mutation.jobId,
        p_type: mutation.type,
        p_payload: payload,
        p_occurred_at: mutation.occurredAt,
      }),
    );
    if (error) throw classifyError(error, status);
    return data as ApplyResult;
  }

  async generateReport(jobId: string): Promise<JobReport> {
    const { data, error } = await this.call(() => this.deps.client.functions.invoke('job-report', { body: { jobId } }));
    if (error) {
      const context = (error as { context?: Response }).context;
      let message = error.message;
      if (context && typeof context.json === 'function') {
        message = (await context.json().catch(() => null))?.error?.message ?? message;
      }
      throw classifyError({ ...error, message }, context?.status);
    }
    return data as JobReport;
  }

  /** supabase-js usually returns errors, but a dropped connection can still throw. */
  private async call<T>(fn: () => PromiseLike<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw classifyError(error as ErrorLike);
    }
  }
}
