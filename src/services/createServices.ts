import { Platform } from 'react-native';

import { createDemoBilling, type DemoBilling } from '@/billing/demoBilling';
import { createRevenueCatBilling } from '@/billing/revenueCatBilling';
import { createServerBilling } from '@/billing/serverBilling';
import type { Billing, Plan } from '@/billing/types';
import type { SqlDriver } from '@/data/db/driver';
import { LocalStore } from '@/data/localStore';
import { photoVault } from '@/data/photoVault';
import { PHOTO_LIMIT } from '@/domain/checklist';
import { applyMutation } from '@/domain/jobMachine';
import type { CompletionPayload, FailurePayload, Job, JobMutation, JobReport, MutationBody, PhotoRecord } from '@/domain/types';
import { config } from '@/lib/config';
import { newId } from '@/lib/id';
import { supabase } from '@/lib/supabase';
import { localDay } from '@/lib/time';
import { DemoServer } from '@/remote/demoServer';
import { SupabaseRemote } from '@/remote/supabaseRemote';
import { RemoteError, type RemoteApi } from '@/remote/types';
import { isOnline, useAppStore } from '@/state/appStore';
import { SyncEngine } from '@/sync/syncEngine';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  company: string;
}

export interface DemoControls {
  server: DemoServer;
  billing: DemoBilling;
  /** Cancels the next unfinished job "from the office", to show conflict handling. */
  officeCancelNext(): Promise<string | null>;
  failNextRequests(count: number): void;
  reset(): Promise<void>;
}

export interface AppServices {
  mode: 'demo' | 'supabase';
  user: SessionUser;
  store: LocalStore;
  engine: SyncEngine;
  billing: Billing;
  demo: DemoControls | null;
  today(): string;
  photoLimit(): number;
  changeStatus(job: Job, to: 'en_route' | 'arrived'): Promise<void>;
  complete(job: Job, payload: CompletionPayload): Promise<void>;
  fail(job: Job, payload: FailurePayload): Promise<void>;
  addPhoto(jobId: string, sourceUri: string, size: { width?: number; height?: number }): Promise<PhotoRecord>;
  removePhoto(photoId: string): Promise<void>;
  generateReport(jobId: string): Promise<JobReport>;
  dispose(): Promise<void>;
}

const DEMO_STATE_KEY = 'demo_server_state';
const DEMO_PLAN_KEY = 'demo_plan';

/**
 * Builds the object graph for one signed-in session. Screens get it from
 * ServicesProvider and never construct transports or stores themselves.
 */
export async function createServices(options: { driver: SqlDriver; user: SessionUser; onDataChanged: () => void }): Promise<AppServices> {
  const { driver, user, onDataChanged } = options;
  const store = new LocalStore(driver);
  await store.migrate();

  let remote: RemoteApi;
  let billing: Billing;
  let demo: DemoControls | null = null;

  if (config.mode === 'demo') {
    const demoBilling = createDemoBilling({ get: () => store.getMeta(DEMO_PLAN_KEY), set: (v) => store.setMeta(DEMO_PLAN_KEY, v) });
    const server = new DemoServer({ isOnline, isPro: () => useAppStore.getState().plan === 'pro', latencyMs: 450 });
    const saved = await store.getMeta(DEMO_STATE_KEY);
    if (saved) server.importState(saved);
    remote = persisting(server, () => store.setMeta(DEMO_STATE_KEY, server.exportState()));
    billing = demoBilling;
    demo = {
      server,
      billing: demoBilling,
      async officeCancelNext() {
        const jobs = await server.fetchJobs(localDay()).catch(() => [] as Job[]);
        const target = jobs.find((j) => j.status === 'scheduled' || j.status === 'en_route' || j.status === 'arrived');
        if (!target || !server.officeCancel(target.id)) return null;
        await store.setMeta(DEMO_STATE_KEY, server.exportState());
        return target.reference;
      },
      failNextRequests(count) {
        server.failNext(...Array.from({ length: count }, () => new RemoteError('server', 'Server error 503 (simulated)', 503)));
      },
      async reset() {
        await engine.stop();
        await store.clearAll();
        await demoBilling.reset();
        server.importState(new DemoServer({ isOnline, isPro: () => false }).exportState());
        useAppStore.getState().setSimulatedOffline(false);
        void engine.start();
      },
    };
  } else {
    const client = supabase();
    remote = new SupabaseRemote({
      client,
      readPhoto: (uri) => photoVault.read(uri),
      orgIdFor: async (jobId) => (await store.getJob(jobId))?.orgId ?? null,
    });
    billing =
      Platform.OS !== 'web' && config.revenueCatKey
        ? (createRevenueCatBilling(config.revenueCatKey, user.id, config.revenueCatEntitlement) as Billing)
        : createServerBilling(client);
  }

  const setPlan = (plan: Plan) => useAppStore.getState().setPlan(plan);
  setPlan(await billing.getPlan().catch(() => 'free' as Plan));
  const unsubscribePlan = billing.onChange((plan) => {
    setPlan(plan);
    onDataChanged();
  });

  const engine = new SyncEngine({
    store,
    remote,
    isOnline,
    currentDay: () => localDay(),
    onChange: (snapshot) => {
      useAppStore.getState().setSync(snapshot);
      onDataChanged();
    },
  });

  async function enqueue(job: Job, body: MutationBody) {
    const current = (await store.getJob(job.id)) ?? job;
    const mutation = {
      ...body,
      id: newId(),
      jobId: job.id,
      occurredAt: new Date().toISOString(),
      baseVersion: current.version,
    } as JobMutation;
    await store.enqueue(mutation, applyMutation(current, mutation));
    onDataChanged();
    // Saved locally first; sending is best effort and never blocks the technician.
    void engine.sync({ pull: false });
  }

  void engine.start();

  return {
    mode: config.mode,
    user,
    store,
    engine,
    billing,
    demo,
    today: () => localDay(),
    photoLimit: () => (useAppStore.getState().plan === 'pro' ? PHOTO_LIMIT.pro : PHOTO_LIMIT.free),
    changeStatus: (job, to) => enqueue(job, { type: 'status', to }),
    complete: (job, payload) => enqueue(job, { type: 'complete', payload }),
    fail: (job, payload) => enqueue(job, { type: 'fail', payload }),

    async addPhoto(jobId, sourceUri, size) {
      const id = newId();
      const localUri = await photoVault.save(sourceUri, id);
      const photo: PhotoRecord = {
        id,
        jobId,
        localUri,
        takenAt: new Date().toISOString(),
        width: size.width ?? null,
        height: size.height ?? null,
        remotePath: null,
      };
      await store.addDraftPhoto(photo);
      onDataChanged();
      return photo;
    },

    async removePhoto(photoId) {
      const removed = await store.deleteDraftPhoto(photoId);
      if (removed) await photoVault.remove(removed.localUri);
      onDataChanged();
    },

    async generateReport(jobId) {
      const report = await remote.generateReport(jobId);
      await store.saveReport(report);
      onDataChanged();
      return report;
    },

    async dispose() {
      unsubscribePlan();
      await engine.stop();
    },
  };
}

/** Saves the demo server after every write, so demo data survives an app restart. */
function persisting(server: DemoServer, save: () => Promise<void>): RemoteApi {
  return {
    fetchJobs: async (day) => {
      const jobs = await server.fetchJobs(day);
      await save();
      return jobs;
    },
    uploadPhoto: async (photo) => {
      const result = await server.uploadPhoto(photo);
      await save();
      return result;
    },
    applyMutation: async (mutation) => {
      const result = await server.applyMutation(mutation);
      await save();
      return result;
    },
    generateReport: (jobId) => server.generateReport(jobId),
  };
}
