import { completion, DAY, setup } from '@/test-utils/fixtures';

describe('LocalStore', () => {
  it('runs migrations once and records the schema version', async () => {
    const t = await setup();
    await t.store.migrate();
    expect(await t.store.getMeta('schema_version')).toBe('1');
    await t.close();
  });

  it('queues a completion and its photos atomically, photos first', async () => {
    const t = await setup();
    const [job] = t.jobs;
    const a = await t.photo(job);
    const b = await t.photo(job);
    await t.change(job, { type: 'status', to: 'arrived' });
    await t.change(job, { type: 'complete', payload: completion([a.id, b.id]) });

    const items = await t.store.listOutbox();
    expect(items.map((i) => i.kind)).toEqual(['mutation', 'photo', 'photo', 'mutation']);
    expect(await t.store.getJob(job.id)).toMatchObject({ status: 'completed' });
    await t.close();
  });

  it('rolls back everything if any referenced photo is missing', async () => {
    const t = await setup();
    const [job] = t.jobs;
    const a = await t.photo(job);
    await t.change(job, { type: 'status', to: 'arrived' });

    await expect(t.change(job, { type: 'complete', payload: completion([a.id, 'not-on-device']) })).rejects.toThrow(
      'Photo not-on-device is not stored on this device',
    );

    expect(await t.store.getJob(job.id)).toMatchObject({ status: 'arrived' });
    expect((await t.store.listOutbox()).map((i) => i.kind)).toEqual(['mutation']);
    expect((await t.store.listPhotos(job.id))[0]).toMatchObject({ id: a.id });
    await t.close();
  });

  it('only hands out the oldest item per job, so one job never blocks another', async () => {
    const t = await setup();
    const [first, second] = t.jobs;
    await t.change(first, { type: 'status', to: 'en_route' });
    await t.change(first, { type: 'status', to: 'arrived' });
    await t.change(second, { type: 'status', to: 'en_route' });

    const due = await t.store.dueItems(Number.MAX_SAFE_INTEGER);
    expect(due.map((i) => [i.jobId, i.kind === 'mutation' && i.payload.type === 'status' && i.payload.to])).toEqual([
      [first.id, 'en_route'],
      [second.id, 'en_route'],
    ]);

    // A failed item keeps holding its own job back, but not the other.
    await t.store.markFailed(due[0]!.id, 1, 'nope');
    const next = await t.store.dueItems(Number.MAX_SAFE_INTEGER);
    expect(next.map((i) => i.jobId)).toEqual([second.id]);
    await t.close();
  });

  it('protects queued photos from deletion but lets drafts be removed', async () => {
    const t = await setup();
    const [job] = t.jobs;
    const draft = await t.photo(job);
    const kept = await t.photo(job);
    await t.change(job, { type: 'fail', payload: { reason: 'access_issue', notes: '', photoIds: [kept.id] } });

    expect(await t.store.deleteDraftPhoto(draft.id)).toMatchObject({ id: draft.id });
    expect(await t.store.deleteDraftPhoto(kept.id)).toBeNull();
    expect((await t.store.listPhotos(job.id)).map((p) => p.id)).toEqual([kept.id]);
    await t.close();
  });

  it('drops jobs the office removed from the day unless they still have queued work', async () => {
    const t = await setup();
    const [a, b, c] = t.jobs;
    await t.change(b, { type: 'status', to: 'en_route' });

    await t.store.replaceDay(DAY, [c]);

    const ids = (await t.store.listJobs(DAY)).map((j) => j.id);
    expect(ids).not.toContain(a.id);
    expect(ids).toEqual(expect.arrayContaining([b.id, c.id]));
    await t.close();
  });

  it('retries and discards failed items on request', async () => {
    const t = await setup();
    const [job] = t.jobs;
    const m = await t.change(job, { type: 'status', to: 'en_route' });
    await t.store.markFailed(m.id, 3, 'rejected');

    await t.store.retry(m.id);
    expect((await t.store.listOutbox())[0]).toMatchObject({ state: 'pending', nextAttemptAt: 0 });

    await t.store.markFailed(m.id, 4, 'rejected again');
    await t.store.discard(m.id);
    expect(await t.store.listOutbox()).toHaveLength(0);
    await t.close();
  });
});
