/**
 * Core domain model shared by the app, the sync engine and the demo server.
 * The Postgres schema in supabase/migrations mirrors these shapes (snake_case).
 */

export const JOB_STATUSES = ['scheduled', 'en_route', 'arrived', 'completed', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_KINDS = ['drop_off', 'install', 'repair'] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const FAILURE_REASONS = [
  'customer_not_home',
  'site_not_ready',
  'access_issue',
  'parts_missing',
  'unsafe_conditions',
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

export interface Job {
  id: string;
  orgId: string;
  assigneeId: string | null;
  /** Local calendar day the job belongs to, YYYY-MM-DD. */
  day: string;
  position: number;
  kind: JobKind;
  status: JobStatus;
  /** Incremented by the server on every accepted change. */
  version: number;
  reference: string;
  customerName: string;
  customerPhone: string;
  addressLine: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  windowStart: string;
  windowEnd: string;
  durationMinutes: number;
  items: string[];
  officeNotes: string;
  failureReason: FailureReason | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface ChecklistAnswer {
  questionId: string;
  answer: boolean;
}

export interface CompletionPayload {
  answers: ChecklistAnswer[];
  notes: string;
  signedBy: string;
  /** Signature as an SVG path string, already normalised to a 300x120 box. */
  signaturePath: string;
  photoIds: string[];
}

export interface FailurePayload {
  reason: FailureReason;
  notes: string;
  photoIds: string[];
}

export type MutationBody =
  | { type: 'status'; to: 'en_route' | 'arrived' }
  | { type: 'complete'; payload: CompletionPayload }
  | { type: 'fail'; payload: FailurePayload };

/** A change made on the device, applied optimistically and replayed to the server. */
export type JobMutation = MutationBody & {
  /** Client generated UUID, also the server-side idempotency key. */
  id: string;
  jobId: string;
  /** When the technician actually did it, not when it reached the server. */
  occurredAt: string;
  /** Job version the device saw when the change was made. */
  baseVersion: number;
};

export interface PhotoRecord {
  id: string;
  jobId: string;
  /** Durable on-device URI (app documents directory on native). */
  localUri: string;
  takenAt: string;
  width: number | null;
  height: number | null;
  remotePath: string | null;
}

export interface JobReport {
  jobId: string;
  summary: string;
  workPerformed: string[];
  followUps: string[];
  customerMessage: string;
  generatedAt: string;
  source: 'model' | 'demo';
}
