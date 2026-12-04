import { CHECKLISTS, FAILURE_LABEL, MIN_COMPLETION_PHOTOS, PHOTO_LIMIT } from '@/domain/checklist';
import { canTransition, targetStatus } from '@/domain/jobMachine';
import type { Job, JobMutation, JobReport, PhotoRecord } from '@/domain/types';

import { demoJobs, DEMO_USER_ID } from './demoData';
import { RemoteError, type ApplyResult, type RemoteApi } from './types';

export interface DemoServerOptions {
  isOnline: () => boolean;
  isPro: () => boolean;
  /** Simulated round trip, so the UI shows real in-flight states. */
  latencyMs?: number;
  now?: () => Date;
}

/**
 * An in-memory stand-in for the Supabase backend. It enforces the same rules as
 * `apply_job_mutation` (idempotency, transitions, assignment, photo checks) so the
 * demo behaves like production and the sync engine tests exercise real outcomes.
 */
export class DemoServer implements RemoteApi {
  private jobs = new Map<string, Job>();
  private applied = new Map<string, string>();
  private photos = new Map<string, { jobId: string; path: string }>();
  private seededDays = new Set<string>();
  private lastMutation = new Map<string, JobMutation>();
  private queuedFailures: RemoteError[] = [];
  readonly calls = { upload: 0, apply: 0, fetch: 0 };

  constructor(private readonly options: DemoServerOptions) {}

  private get now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /** Serialisable state, so demo mode survives an app restart like a real server would. */
  exportState(): string {
    return JSON.stringify({
      jobs: [...this.jobs.values()],
      applied: [...this.applied.entries()],
      photos: [...this.photos.entries()],
      days: [...this.seededDays],
      last: [...this.lastMutation.entries()],
    });
  }

  importState(raw: string) {
    const state = JSON.parse(raw) as {
      jobs: Job[];
      applied: [string, string][];
      photos: [string, { jobId: string; path: string }][];
      days: string[];
      last: [string, JobMutation][];
    };
    this.jobs = new Map(state.jobs.map((j) => [j.id, j]));
    this.applied = new Map(state.applied);
    this.photos = new Map(state.photos);
    this.seededDays = new Set(state.days);
    this.lastMutation = new Map(state.last);
  }

  /** Test and demo hook: the next requests fail with these errors, in order. */
  failNext(...errors: RemoteError[]) {
    this.queuedFailures.push(...errors);
  }

  /** Demo hook: the office cancels a job, to show conflict handling. */
  officeCancel(jobId: string) {
    const job = this.jobs.get(jobId);
    if (!job || !canTransition(job.status, 'cancelled')) return false;
    this.jobs.set(jobId, { ...job, status: 'cancelled', version: job.version + 1, updatedAt: this.now.toISOString() });
    return true;
  }

  serverJob(jobId: string): Job | undefined {
    return this.jobs.get(jobId);
  }

  hasPhoto(photoId: string): boolean {
    return this.photos.has(photoId);
  }

  async fetchJobs(day: string): Promise<Job[]> {
    await this.roundTrip();
    this.calls.fetch++;
    this.seed(day);
    return [...this.jobs.values()].filter((j) => j.day === day && j.assigneeId === DEMO_USER_ID).sort((a, b) => a.position - b.position);
  }

  async uploadPhoto(photo: PhotoRecord): Promise<{ remotePath: string }> {
    await this.roundTrip();
    this.calls.upload++;
    const job = this.jobs.get(photo.jobId);
    if (!job) throw new RemoteError('rejected', 'Job not found', 404);
    const path = `${job.orgId}/${job.id}/${photo.id}.jpg`;
    // Same id again is a retry after a lost response: succeed without a second copy.
    this.photos.set(photo.id, { jobId: job.id, path });
    return { remotePath: path };
  }

  async applyMutation(mutation: JobMutation): Promise<ApplyResult> {
    await this.roundTrip();
    this.calls.apply++;
    const job = this.jobs.get(mutation.jobId);
    if (!job) throw new RemoteError('rejected', 'Job not found', 404);

    if (this.applied.has(mutation.id)) return { result: 'duplicate', job };
    if (job.assigneeId !== DEMO_USER_ID) return { result: 'conflict', job, reason: 'This job was reassigned by the office.' };
    if (job.status === 'cancelled') return { result: 'conflict', job, reason: 'The office cancelled this job.' };

    const to = targetStatus(mutation);
    if (!canTransition(job.status, to)) {
      throw new RemoteError('rejected', `Cannot move a ${job.status} job to ${to}`, 422);
    }

    if (mutation.type !== 'status') {
      const ids = mutation.payload.photoIds;
      const missing = ids.filter((id) => this.photos.get(id)?.jobId !== job.id);
      if (missing.length) throw new RemoteError('rejected', `${missing.length} photo(s) were not uploaded`, 422);
      const limit = this.options.isPro() ? PHOTO_LIMIT.pro : PHOTO_LIMIT.free;
      if (ids.length > limit) throw new RemoteError('rejected', `Plan allows ${limit} photos per job`, 422);
    }
    if (mutation.type === 'complete') {
      if (mutation.payload.photoIds.length < MIN_COMPLETION_PHOTOS) throw new RemoteError('rejected', 'A photo is required', 422);
      const required = CHECKLISTS[job.kind].map((q) => q.id);
      const answered = new Set(mutation.payload.answers.map((a) => a.questionId));
      if (!required.every((id) => answered.has(id))) throw new RemoteError('rejected', 'Checklist is incomplete', 422);
    }

    const updated: Job = {
      ...job,
      status: to,
      version: job.version + 1,
      failureReason: mutation.type === 'fail' ? mutation.payload.reason : job.failureReason,
      completedAt: mutation.type === 'status' ? job.completedAt : mutation.occurredAt,
      updatedAt: this.now.toISOString(),
    };
    this.jobs.set(job.id, updated);
    this.applied.set(mutation.id, job.id);
    this.lastMutation.set(job.id, mutation);
    return { result: 'applied', job: updated };
  }

  async generateReport(jobId: string): Promise<JobReport> {
    await this.roundTrip(900);
    if (!this.options.isPro()) throw new RemoteError('rejected', 'AI reports are part of Pro', 403);
    const job = this.jobs.get(jobId);
    const mutation = this.lastMutation.get(jobId);
    if (!job || !mutation || mutation.type === 'status') {
      throw new RemoteError('rejected', 'Finish the job before generating a report', 409);
    }
    return demoReport(job, mutation);
  }

  private seed(day: string) {
    if (this.seededDays.has(day)) return;
    this.seededDays.add(day);
    for (const job of demoJobs(day, this.now.toISOString())) this.jobs.set(job.id, job);
  }

  private async roundTrip(ms = this.options.latencyMs ?? 0) {
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    if (!this.options.isOnline()) throw new RemoteError('network', 'No connection');
    const failure = this.queuedFailures.shift();
    if (failure) throw failure;
  }
}

/**
 * Deterministic report used in demo mode. Production reports come from the
 * job-report Edge Function and a real model; the UI labels which one it shows.
 */
export function demoReport(job: Job, mutation: JobMutation): JobReport {
  const generatedAt = new Date().toISOString();
  if (mutation.type === 'fail') {
    const reason = FAILURE_LABEL[mutation.payload.reason].toLowerCase();
    return {
      jobId: job.id,
      summary: `The visit for ${job.reference} could not be completed (${reason}).`,
      workPerformed: [`Arrived at ${job.addressLine} within the booked window.`, 'Recorded the site conditions with photos.'],
      followUps: ['Office to contact the customer and rebook.', mutation.payload.notes || 'No extra notes from the technician.'],
      customerMessage: `Hi ${job.customerName.split(' ')[0]}, we stopped by today but couldn't finish the visit (${reason}). Our office will be in touch to find a new time.`,
      generatedAt,
      source: 'demo',
    };
  }
  if (mutation.type !== 'complete') throw new Error('No report for a status change');
  const no = mutation.payload.answers.filter((a) => !a.answer).length;
  return {
    jobId: job.id,
    summary: `${job.reference} completed for ${job.customerName}. ${job.items.join(', ')} ${job.kind === 'drop_off' ? 'delivered' : 'installed and tested'}.`,
    workPerformed: [
      ...job.items.map((item) => `${job.kind === 'drop_off' ? 'Delivered' : 'Installed'}: ${item}`),
      `${mutation.payload.photoIds.length} photo(s) attached, signed by ${mutation.payload.signedBy}.`,
    ],
    followUps: no > 0 ? [`${no} checklist item(s) answered "No". Review before closing the order.`] : ['None. All checklist items passed.'],
    customerMessage: `Hi ${job.customerName.split(' ')[0]}, thanks for having us today. Everything is ${job.kind === 'drop_off' ? 'delivered' : 'set up and working'}. Reply to this message if anything comes up.`,
    generatedAt,
    source: 'demo',
  };
}
