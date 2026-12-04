import { useQuery } from '@tanstack/react-query';

import { useServices } from './ServicesProvider';

/**
 * Every read comes from the local database, so screens render instantly and the
 * same way with or without signal. The services invalidate these queries after
 * each local change and each sync, which is what keeps the UI current.
 */

export function useTodayJobs() {
  const { store, today } = useServices();
  const day = today();
  return useQuery({ queryKey: ['jobs', day], queryFn: () => store.listJobs(day) });
}

export function useJob(id: string) {
  const { store } = useServices();
  return useQuery({ queryKey: ['job', id], queryFn: () => store.getJob(id) });
}

export function usePhotos(jobId: string) {
  const { store } = useServices();
  return useQuery({ queryKey: ['photos', jobId], queryFn: () => store.listPhotos(jobId) });
}

export function useOutbox() {
  const { store } = useServices();
  return useQuery({ queryKey: ['outbox'], queryFn: () => store.listOutbox() });
}

export function useProof(jobId: string) {
  const { store } = useServices();
  return useQuery({ queryKey: ['proof', jobId], queryFn: () => store.getProof(jobId) });
}

export function useReport(jobId: string) {
  const { store } = useServices();
  return useQuery({ queryKey: ['report', jobId], queryFn: () => store.getReport(jobId) });
}

/** Ids of jobs that still have changes on the phone the server has not confirmed. */
export function useUnsyncedJobIds() {
  const { data } = useOutbox();
  return new Set((data ?? []).filter((i) => i.state !== 'conflict').map((i) => i.jobId));
}
