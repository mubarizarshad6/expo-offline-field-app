import { RemoteError } from '@/remote/types';
import { completion, setup } from '@/test-utils/fixtures';

describe('SyncEngine', () => {
  it('sends queued changes and applies the server version locally', async () => {
    const t = await setup();
    const [job] = t.jobs;
    await t.engine.start();
    await t.change(job, { type: 'status', to: 'en_route' });

    const result = await t.engine.sync();

    expect(result).toMatchObject({ sent: 1, failed: 0, pulled: true });
    expect(t.server.serverJob(job.id)).toMatchObject({ status: 'en_route', version: 2 });
    expect(await t.store.getJob(job.id)).toMatchObject({ status: 'en_route', version: 2 });
    expect((await t.store.summary()).pending).toBe(0);
    await t.close();
  });

  it('keeps working offline and delivers everything, in order, when the connection returns', async () => {
    const t = await setup({ online: false });
    const [job] = t.jobs;
    await t.engine.start();

    const p1 = await t.photo(job);
    const p2 = await t.photo(job);
    await t.change(job, { type: 'status', to: 'arrived' });
    await t.change(job, { type: 'complete', payload: completion([p1.id, p2.id]) });

    expect(await t.engine.sync()).toMatchObject({ sent: 0 });
    expect(t.engine['phase']).toBe('offline');
    expect(await t.store.getJob(job.id)).toMatchObject({ status: 'completed' });
    expect((await t.store.summary()).pending).toBe(4);

    t.net.online = true;
    const result = await t.engine.sync();

    expect(result.sent).toBe(4);
    expect(t.server.hasPhoto(p1.id) && t.server.hasPhoto(p2.id)).toBe(true);
    expect(t.server.serverJob(job.id)).toMatchObject({ status: 'completed', version: 3 });
    expect((await t.store.listPhotos(job.id)).every((p) => p.remotePath)).toBe(true);
    await t.close();
  });

  it('uploads photos before the completion that references them', async () => {
    const t = await setup();
    const [job] = t.jobs;
    const order: string[] = [];
    const upload = t.server.uploadPhoto.bind(t.server);
    const apply = t.server.applyMutation.bind(t.server);
    t.server.uploadPhoto = async (p) => (order.push('photo'), upload(p));
    t.server.applyMutation = async (m) => (order.push(m.type), apply(m));

    const p = await t.photo(job);
    await t.change(job, { type: 'status', to: 'arrived' });
    await t.change(job, { type: 'complete', payload: completion([p.id]) });
    await t.engine.start();
    await t.engine.sync();

    // The photo was queued with the completion, ahead of it.
    expect(order).toEqual(['status', 'photo', 'complete']);
    await t.close();
  });

  it('backs off on server errors without losing the change, then retries on the timer', async () => {
    const t = await setup();
    const [job] = t.jobs;
    await t.engine.start();
    await t.change(job, { type: 'status', to: 'en_route' });
    t.server.failNext(new RemoteError('server', 'Bad gateway', 502), new RemoteError('server', 'Bad gateway', 502));

    expect(await t.engine.sync({ pull: false })).toMatchObject({ sent: 0, retried: 1 });
    const [queued] = await t.store.listOutbox();
    expect(queued).toMatchObject({ state: 'pending', attempts: 1, lastError: 'Bad gateway' });
    // Equal jitter with random()=0.5 on a 2s base: 1s fixed + 0.5s random.
    expect(queued!.nextAttemptAt - Date.parse('2026-12-04T14:00:00Z')).toBe(1500);
    expect(t.timers).toHaveLength(1);

    // Not due yet: nothing is sent.
    expect(await t.engine.sync({ pull: false })).toMatchObject({ sent: 0, retried: 0 });

    t.advance(1500);
    expect(await t.engine.sync({ pull: false })).toMatchObject({ retried: 1 });
    expect((await t.store.listOutbox())[0]).toMatchObject({ attempts: 2 });

    t.advance(60_000);
    expect(await t.engine.sync({ pull: false })).toMatchObject({ sent: 1 });
    expect(t.server.serverJob(job.id)?.status).toBe('en_route');
    await t.close();
  });

  it('treats a lost response as success when the server reports a duplicate', async () => {
    const t = await setup();
    const [job] = t.jobs;
    await t.engine.start();
    const mutation = await t.change(job, { type: 'status', to: 'en_route' });

    // The request reached the server but the reply was lost.
    await t.server.applyMutation(mutation);
    const result = await t.engine.sync({ pull: false });

    expect(result.sent).toBe(1);
    expect(t.server.serverJob(job.id)?.version).toBe(2);
    expect((await t.store.summary()).pending).toBe(0);
    await t.close();
  });

  it('recovers items left in flight by a killed process', async () => {
    const t = await setup();
    const [job] = t.jobs;
    const mutation = await t.change(job, { type: 'status', to: 'en_route' });
    await t.store.markInFlight(mutation.id);
    expect((await t.store.dueItems(Date.now() * 2)).length).toBe(0);

    await t.engine.start();
    await t.engine.sync({ pull: false });

    expect(t.server.serverJob(job.id)?.status).toBe('en_route');
    await t.close();
  });

  it('stops an item the server rejects and lets other jobs keep syncing', async () => {
    const t = await setup();
    const [first, second] = t.jobs;
    await t.engine.start();
    // A completion that references a photo the server never received is invalid.
    await t.change(first, { type: 'status', to: 'arrived' });
    await t.engine.sync({ pull: false });
    await t.store.enqueue(
      { type: 'complete', payload: completion([]), id: 'bad', jobId: first.id, occurredAt: new Date().toISOString(), baseVersion: 2 },
      { ...first, status: 'completed' },
    );
    await t.change(second, { type: 'status', to: 'en_route' });

    const result = await t.engine.sync({ pull: false });

    expect(result).toMatchObject({ failed: 1, sent: 1 });
    expect(t.server.serverJob(second.id)?.status).toBe('en_route');
    const items = await t.store.listOutbox();
    expect(items.find((i) => i.id === 'bad')).toMatchObject({ state: 'failed', lastError: 'A photo is required' });
    await t.close();
  });

  it('surfaces a conflict when the office cancelled the job, and takes the server copy', async () => {
    const t = await setup();
    const [job] = t.jobs;
    await t.engine.start();
    await t.change(job, { type: 'status', to: 'en_route' });
    t.server.officeCancel(job.id);

    const result = await t.engine.sync({ pull: false });

    expect(result.conflicts).toBe(1);
    expect(await t.store.getJob(job.id)).toMatchObject({ status: 'cancelled' });
    expect((await t.store.listOutbox())[0]).toMatchObject({ state: 'conflict', lastError: 'The office cancelled this job.' });
    await t.close();
  });

  it('does not let a server refresh overwrite changes that have not synced yet', async () => {
    const t = await setup({ online: false });
    const [job] = t.jobs;
    await t.engine.start();
    await t.change(job, { type: 'status', to: 'arrived' });

    // The office edited the notes meanwhile; the refresh brings that in.
    const serverCopy = { ...t.server.serverJob(job.id)!, officeNotes: 'Gate code changed to 9911', version: 2 };
    await t.store.replaceDay('2026-12-04', [serverCopy]);

    expect(await t.store.getJob(job.id)).toMatchObject({ status: 'arrived', officeNotes: 'Gate code changed to 9911' });
    await t.close();
  });

  it('pauses when the session expires and resumes after sign-in without losing work', async () => {
    const t = await setup();
    const [job] = t.jobs;
    await t.engine.start();
    await t.change(job, { type: 'status', to: 'en_route' });
    t.server.failNext(new RemoteError('auth', 'JWT expired', 401));

    await t.engine.sync({ pull: false });
    expect(t.snapshots.at(-1)?.phase).toBe('signed_out');
    expect((await t.store.listOutbox())[0]).toMatchObject({ state: 'pending', attempts: 0 });

    t.engine.resume();
    await t.engine.sync({ pull: false });
    expect(t.server.serverJob(job.id)?.status).toBe('en_route');
    await t.close();
  });

  it('joins overlapping sync calls instead of sending twice', async () => {
    const t = await setup();
    const [job] = t.jobs;
    await t.engine.start();
    await t.change(job, { type: 'status', to: 'en_route' });
    t.server.calls.apply = 0;

    await Promise.all([t.engine.sync(), t.engine.sync(), t.engine.sync()]);

    expect(t.server.calls.apply).toBe(1);
    await t.close();
  });
});
