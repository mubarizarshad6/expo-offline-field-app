import type { SupabaseClient } from '@supabase/supabase-js';

import type { PhotoRecord } from '@/domain/types';

import { classifyError, SupabaseRemote } from './supabaseRemote';

describe('classifyError', () => {
  it.each([
    [{ name: 'TypeError', message: 'Network request failed' }, undefined, 'network'],
    [{ message: 'Failed to fetch' }, undefined, 'network'],
    [{ code: '28000', message: 'Not signed in' }, 400, 'auth'],
    [{ code: 'PGRST303', message: 'JWT expired' }, 401, 'auth'],
    [{ code: '22023', message: 'Cannot move a scheduled job to completed' }, 400, 'rejected'],
    [{ code: 'P0002', message: 'Job not found' }, 400, 'rejected'],
    [{ message: 'Bad gateway' }, 502, 'server'],
    [{ message: 'Too many requests' }, 429, 'server'],
    [{ message: 'Forbidden' }, 403, 'rejected'],
  ])('%j with status %s is %s', (error, status, kind) => {
    expect(classifyError(error, status).kind).toBe(kind);
  });
});

describe('SupabaseRemote.uploadPhoto', () => {
  const photo: PhotoRecord = {
    id: 'p1',
    jobId: 'j1',
    localUri: 'file:///p1.jpg',
    takenAt: '2026-12-04T15:00:00Z',
    width: 1,
    height: 1,
    remotePath: null,
  };

  function client(uploadError: unknown, rpcError: unknown = null) {
    const calls: string[] = [];
    const fake = {
      storage: { from: () => ({ upload: async (path: string) => (calls.push(`upload ${path}`), { error: uploadError }) }) },
      rpc: async (name: string) => (calls.push(name), { data: 'ok', error: rpcError, status: rpcError ? 500 : 200 }),
    } as unknown as SupabaseClient;
    const remote = new SupabaseRemote({ client: fake, readPhoto: async () => new ArrayBuffer(4), orgIdFor: async () => 'org1' });
    return { remote, calls };
  }

  it('uploads to the org/job path and registers the photo', async () => {
    const { remote, calls } = client(null);
    await expect(remote.uploadPhoto(photo)).resolves.toEqual({ remotePath: 'org1/j1/p1.jpg' });
    expect(calls).toEqual(['upload org1/j1/p1.jpg', 'register_job_photo']);
  });

  it('treats "already exists" as a previous success and still registers', async () => {
    const { remote, calls } = client({ statusCode: '409', message: 'The resource already exists' });
    await remote.uploadPhoto(photo);
    expect(calls).toContain('register_job_photo');
  });

  it('surfaces other storage errors with the right kind', async () => {
    const { remote } = client({ statusCode: '403', message: 'new row violates row-level security policy' });
    await expect(remote.uploadPhoto(photo)).rejects.toMatchObject({ kind: 'rejected' });
  });
});
