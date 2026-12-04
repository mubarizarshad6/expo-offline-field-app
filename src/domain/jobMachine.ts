import type { Job, JobMutation, JobStatus } from './types';

/**
 * Allowed status transitions. The same table lives in Postgres as
 * `gw_can_transition()`; supabase/tests/database.test.ts fails if they drift apart.
 */
export const TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  scheduled: ['en_route', 'arrived', 'failed', 'cancelled'],
  en_route: ['arrived', 'failed', 'cancelled'],
  arrived: ['completed', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(status: JobStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

export function targetStatus(mutation: JobMutation): JobStatus {
  switch (mutation.type) {
    case 'status':
      return mutation.to;
    case 'complete':
      return 'completed';
    case 'fail':
      return 'failed';
  }
}

/** Technicians can move a job forward; only the office can cancel. */
export function nextActions(status: JobStatus): ('en_route' | 'arrived' | 'complete' | 'fail')[] {
  switch (status) {
    case 'scheduled':
      return ['en_route', 'arrived', 'fail'];
    case 'en_route':
      return ['arrived', 'fail'];
    case 'arrived':
      return ['complete', 'fail'];
    default:
      return [];
  }
}

export class TransitionError extends Error {
  constructor(
    readonly from: JobStatus,
    readonly to: JobStatus,
  ) {
    super(`Cannot move a job from ${from} to ${to}`);
    this.name = 'TransitionError';
  }
}

/** Applies a mutation to a job the way the server will, for optimistic UI. */
export function applyMutation(job: Job, mutation: JobMutation): Job {
  const to = targetStatus(mutation);
  if (!canTransition(job.status, to)) throw new TransitionError(job.status, to);
  return {
    ...job,
    status: to,
    failureReason: mutation.type === 'fail' ? mutation.payload.reason : job.failureReason,
    completedAt: mutation.type === 'complete' || mutation.type === 'fail' ? mutation.occurredAt : job.completedAt,
    updatedAt: mutation.occurredAt,
  };
}
