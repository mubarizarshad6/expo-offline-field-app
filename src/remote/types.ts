import type { Job, JobMutation, JobReport, PhotoRecord } from '@/domain/types';

/**
 * Result of replaying one mutation. Mirrors the jsonb returned by the
 * `apply_job_mutation` Postgres function.
 */
export type ApplyResult =
  | { result: 'applied'; job: Job }
  /** The server already has this mutation id: a retry after a lost response. */
  | { result: 'duplicate'; job: Job }
  /** The office changed the job (cancelled, reassigned) so the change cannot apply. */
  | { result: 'conflict'; job: Job; reason: string };

export type RemoteErrorKind =
  /** No connection, timeout, DNS. Retry with backoff. */
  | 'network'
  /** 5xx or rate limit. Retry with backoff. */
  | 'server'
  /** Session expired. Pause until the user signs in again. */
  | 'auth'
  /** The server refused the request as invalid. Retrying will not help. */
  | 'rejected';

export class RemoteError extends Error {
  constructor(
    readonly kind: RemoteErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'RemoteError';
  }

  get retryable(): boolean {
    return this.kind === 'network' || this.kind === 'server';
  }
}

export interface RemoteApi {
  fetchJobs(day: string): Promise<Job[]>;
  /** Must be idempotent on photo.id: uploading the same photo twice is a success. */
  uploadPhoto(photo: PhotoRecord): Promise<{ remotePath: string }>;
  /** Must be idempotent on mutation.id. */
  applyMutation(mutation: JobMutation): Promise<ApplyResult>;
  generateReport(jobId: string): Promise<JobReport>;
}

/** Maps an HTTP status to an error kind. Shared by the Supabase transport and its tests. */
export function errorKindForStatus(status: number): RemoteErrorKind {
  if (status === 401) return 'auth';
  if (status === 408 || status === 429 || status >= 500) return 'server';
  return 'rejected';
}
