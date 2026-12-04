import { LocalStore } from '@/data/localStore';
import { applyMutation } from '@/domain/jobMachine';
import type { CompletionPayload, Job, JobMutation, MutationBody, PhotoRecord } from '@/domain/types';
import { DemoServer } from '@/remote/demoServer';
import { SyncEngine, type SyncSnapshot } from '@/sync/syncEngine';

import { createTestDriver } from './nodeSqliteDriver';

export const DAY = '2026-12-04';
export const T0 = Date.parse('2026-12-04T14:00:00Z');

let counter = 0;
export const uid = (prefix = 'id') => `${prefix}-${++counter}`;

export function completion(photoIds: string[], overrides: Partial<CompletionPayload> = {}): CompletionPayload {
  return {
    answers: [
      { questionId: 'items_undamaged', answer: true },
      { questionId: 'install_tested', answer: true },
      { questionId: 'fault_resolved', answer: true },
      { questionId: 'site_left_clean', answer: true },
      { questionId: 'customer_walkthrough', answer: true },
    ],
    notes: 'All good',
    signedBy: 'Maya Chen',
    signaturePath: 'M10 10 L 50 60 L 90 20',
    photoIds,
    ...overrides,
  };
}

export async function setup(options: { online?: boolean; pro?: boolean } = {}) {
  const net = { online: true, pro: options.pro ?? false };
  let now = T0;
  const timers: { fn: () => void; at: number }[] = [];
  const snapshots: SyncSnapshot[] = [];

  const driver = createTestDriver();
  const store = new LocalStore(driver);
  await store.migrate();
  const server = new DemoServer({ isOnline: () => net.online, isPro: () => net.pro, now: () => new Date(now) });
  const engine = new SyncEngine({
    store,
    remote: server,
    currentDay: () => DAY,
    isOnline: () => net.online,
    now: () => now,
    random: () => 0.5,
    setTimer: (fn, ms) => {
      const t = { fn, at: now + ms };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
    onChange: (s) => snapshots.push(s),
  });

  // Prime the device with the day's jobs, like the first launch does.
  await store.replaceDay(DAY, await server.fetchJobs(DAY));
  const jobs = await store.listJobs(DAY);
  net.online = options.online ?? true;

  async function change(job: Job, body: MutationBody): Promise<JobMutation> {
    const current = (await store.getJob(job.id)) ?? job;
    const mutation = {
      ...body,
      id: uid('mut'),
      jobId: job.id,
      occurredAt: new Date(now).toISOString(),
      baseVersion: current.version,
    } as JobMutation;
    await store.enqueue(mutation, applyMutation(current, mutation));
    return mutation;
  }

  async function photo(job: Job): Promise<PhotoRecord> {
    const record: PhotoRecord = {
      id: uid('photo'),
      jobId: job.id,
      localUri: `file:///photos/${counter}.jpg`,
      takenAt: new Date(now).toISOString(),
      width: 1200,
      height: 900,
      remotePath: null,
    };
    await store.addDraftPhoto(record);
    return record;
  }

  return {
    net,
    store,
    server,
    engine,
    jobs: jobs as [Job, Job, Job, Job, Job],
    snapshots,
    timers,
    change,
    photo,
    advance: (ms: number) => {
      now += ms;
    },
    close: async () => {
      await engine.stop();
      driver.close();
    },
  };
}
