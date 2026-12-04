/**
 * Database tests: Row Level Security, grants, storage paths and apply_job_mutation.
 *
 * Runs the real migration on PGlite (Postgres compiled to WebAssembly) with a
 * small Supabase stub, then acts as different users the way PostgREST does.
 *
 *   npm run test:db
 */
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CHECKLISTS } from '@/domain/checklist';
import { TRANSITIONS } from '@/domain/jobMachine';
import { JOB_STATUSES } from '@/domain/types';

const ORG_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const ORG_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const ADMIN_A = '11111111-1111-4111-8111-111111111111';
const TECH_A = '22222222-2222-4222-8222-222222222222';
const TECH_A2 = '33333333-3333-4333-8333-333333333333';
const TECH_B = '44444444-4444-4444-8444-444444444444';
const DAY = '2026-12-04';

const here = __dirname;
const read = (path: string) => readFileSync(join(here, path), 'utf8');

type Db = PGlite;

async function setup(): Promise<Db> {
  const db = new PGlite();
  await db.exec(read('supabase_stub.sql'));
  for (const file of readdirSync(join(here, '../migrations')).sort()) await db.exec(read(`../migrations/${file}`));
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'admin@a.test'), ('${TECH_A}', 'tech@a.test'), ('${TECH_A2}', 'tech2@a.test'), ('${TECH_B}', 'tech@b.test');
    insert into public.orgs (id, name) values ('${ORG_A}', 'Org A'), ('${ORG_B}', 'Org B');
    insert into public.org_members (org_id, user_id, role) values
      ('${ORG_A}', '${ADMIN_A}', 'admin'), ('${ORG_A}', '${TECH_A}', 'technician'),
      ('${ORG_A}', '${TECH_A2}', 'technician'), ('${ORG_B}', '${TECH_B}', 'technician');
  `);
  return db;
}

async function as<T>(db: Db, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

async function asService<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  await db.exec('set role service_role;');
  try {
    return await fn();
  } finally {
    await db.exec('reset role;');
  }
}

async function seedJob(db: Db, org: string, assignee: string | null, kind = 'install'): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.jobs (org_id, assignee_id, day, kind, reference, customer_name, address_line, window_start, window_end)
     values ($1, $2, $3, $4, 'REF-1', 'Customer', '1 Main St', '09:00', '10:00') returning id`,
    [org, assignee, DAY, kind],
  );
  return rows[0]!.id;
}

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

async function apply(db: Db, userId: string, jobId: string, type: string, payload: object, id = uuid()) {
  return as(db, userId, async () => {
    const { rows } = await db.query<{ r: { result: string; reason?: string; job: Record<string, unknown> } }>(
      `select public.apply_job_mutation($1, $2, $3, $4, $5) as r`,
      [id, jobId, type, JSON.stringify(payload), '2026-12-04T15:00:00Z'],
    );
    return rows[0]!.r;
  });
}

async function uploadPhoto(db: Db, userId: string, jobId: string, orgId: string) {
  const photoId = uuid();
  const path = `${orgId}/${jobId}/${photoId}.jpg`;
  await as(db, userId, () => db.query(`insert into storage.objects (bucket_id, name) values ('job-photos', $1)`, [path]));
  await as(db, userId, () => db.query(`select public.register_job_photo($1, $2, now(), 1200, 900)`, [photoId, jobId]));
  return photoId;
}

const answersFor = (kind: keyof typeof CHECKLISTS) => CHECKLISTS[kind].map((q) => ({ questionId: q.id, answer: true }));
const completion = (photoIds: string[], kind: keyof typeof CHECKLISTS = 'install') => ({
  answers: answersFor(kind),
  notes: '',
  signedBy: 'Maya Chen',
  signaturePath: 'M10 10 L 50 60 L 90 20',
  photoIds,
});

// Migrate once, then give every test its own copy of the database.
let template: Db;
let db: Db;
beforeAll(async () => {
  template = await setup();
}, 60_000);
afterAll(async () => {
  await template.close();
});
beforeEach(async () => {
  db = (await template.clone()) as Db;
});
afterEach(async () => {
  await db.close();
});

describe('row level security', () => {
  it('technicians see only their own jobs; admins see the org; other orgs see nothing', async () => {
    await seedJob(db, ORG_A, TECH_A);
    await seedJob(db, ORG_A, TECH_A2);
    await seedJob(db, ORG_B, TECH_B);

    const count = (user: string) => as(db, user, async () => (await db.query(`select id from public.jobs`)).rows.length);
    expect(await count(TECH_A)).toBe(1);
    expect(await count(ADMIN_A)).toBe(2);
    expect(await count(TECH_B)).toBe(1);

    const listed = await as(
      db,
      TECH_A,
      async () => (await db.query<{ j: unknown[] }>(`select public.list_my_jobs($1) as j`, [DAY])).rows[0]!.j,
    );
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ status: 'scheduled', version: 1, windowStart: '09:00', day: DAY });
  });

  it('technicians cannot write jobs or events directly', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    await as(db, TECH_A, async () => {
      const { affectedRows } = await db.query(`update public.jobs set status = 'completed' where id = $1`, [job]);
      expect(affectedRows).toBe(0);
      await expect(
        db.query(
          `insert into public.job_events (id, job_id, org_id, actor_id, type, to_status, occurred_at)
                  values ($1, $2, $3, $4, 'status', 'arrived', now())`,
          [uuid(), job, ORG_A, TECH_A],
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('admins can create and edit jobs only in their own org', async () => {
    await as(db, ADMIN_A, async () => {
      await db.query(
        `insert into public.jobs (org_id, assignee_id, day, kind, reference, customer_name, address_line, window_start, window_end)
         values ($1, $2, $3, 'repair', 'R', 'C', 'A', '09:00', '10:00')`,
        [ORG_A, TECH_A, DAY],
      );
      await expect(
        db.query(
          `insert into public.jobs (org_id, day, kind, reference, customer_name, address_line, window_start, window_end)
           values ($1, $2, 'repair', 'R', 'C', 'A', '09:00', '10:00')`,
          [ORG_B, DAY],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('users read only their own plan and cannot grant themselves Pro', async () => {
    await asService(db, () =>
      db.query(`insert into public.entitlements (user_id, plan) values ($1, 'pro'), ($2, 'free')`, [TECH_A, TECH_B]),
    );
    await as(db, TECH_A, async () => {
      expect((await db.query(`select * from public.entitlements`)).rows).toHaveLength(1);
      expect((await db.query<{ p: boolean }>(`select public.is_pro() as p`)).rows[0]!.p).toBe(true);
    });
    await as(db, TECH_B, async () => {
      await expect(db.query(`update public.entitlements set plan = 'pro'`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`select public.consume_report_quota($1)`, [TECH_B])).rejects.toThrow(/permission denied/);
    });
  });
});

describe('storage paths', () => {
  it('allow uploads only under the org and job the user can see', async () => {
    const mine = await seedJob(db, ORG_A, TECH_A);
    const theirs = await seedJob(db, ORG_A, TECH_A2);
    const id = '0f0f0f0f-0000-4000-8000-000000000001';
    const insert = (path: string) =>
      as(db, TECH_A, () => db.query(`insert into storage.objects (bucket_id, name) values ('job-photos', $1)`, [path]));

    await insert(`${ORG_A}/${mine}/${id}.jpg`);
    await expect(insert(`${ORG_A}/${theirs}/${id}.jpg`)).rejects.toThrow(/row-level security/);
    await expect(insert(`${ORG_B}/${mine}/${id}.jpg`)).rejects.toThrow(/row-level security/);
    await expect(insert(`${ORG_A}/${mine}/../../secrets.jpg`)).rejects.toThrow(/row-level security/);
  });

  it('refuses to register a photo that was never uploaded, and registers twice without error', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    await expect(
      as(db, TECH_A, () => db.query(`select public.register_job_photo($1, $2, now(), null, null)`, [uuid(), job])),
    ).rejects.toThrow('Upload the file before registering it');

    const photo = await uploadPhoto(db, TECH_A, job, ORG_A);
    await as(db, TECH_A, () => db.query(`select public.register_job_photo($1, $2, now(), null, null)`, [photo, job]));
    expect((await db.query(`select * from public.job_photos`)).rows).toHaveLength(1);
  });
});

describe('apply_job_mutation', () => {
  it('applies a valid change, bumps the version and logs the event', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    const result = await apply(db, TECH_A, job, 'status', { to: 'en_route' });

    expect(result).toMatchObject({ result: 'applied', job: { status: 'en_route', version: 2 } });
    expect((await db.query(`select * from public.job_events`)).rows).toHaveLength(1);
  });

  it('is idempotent: replaying the same mutation id returns duplicate and changes nothing', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    const id = uuid();
    await apply(db, TECH_A, job, 'status', { to: 'en_route' }, id);
    const replay = await apply(db, TECH_A, job, 'status', { to: 'en_route' }, id);

    expect(replay).toMatchObject({ result: 'duplicate', job: { version: 2 } });
    expect((await db.query(`select * from public.job_events`)).rows).toHaveLength(1);
  });

  it('rejects transitions the state machine does not allow', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    await expect(apply(db, TECH_A, job, 'complete', completion([]))).rejects.toThrow('Cannot move a scheduled job to completed');
  });

  it('returns a conflict, not an error, when the office cancelled or reassigned the job', async () => {
    const cancelled = await seedJob(db, ORG_A, TECH_A);
    const reassigned = await seedJob(db, ORG_A, TECH_A);
    await db.query(`update public.jobs set status = 'cancelled' where id = $1`, [cancelled]);
    await db.query(`update public.jobs set assignee_id = $2 where id = $1`, [reassigned, TECH_A2]);

    expect(await apply(db, TECH_A, cancelled, 'status', { to: 'en_route' })).toMatchObject({
      result: 'conflict',
      reason: 'The office cancelled this job.',
      job: { status: 'cancelled' },
    });
    expect(await apply(db, TECH_A, reassigned, 'status', { to: 'en_route' })).toMatchObject({
      result: 'conflict',
      reason: 'This job was reassigned by the office.',
    });
  });

  it('hides jobs from other orgs entirely', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    await expect(apply(db, TECH_B, job, 'status', { to: 'en_route' })).rejects.toThrow('Job not found');
  });

  it('requires uploaded photos, a full checklist and a signature to complete', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    await apply(db, TECH_A, job, 'status', { to: 'arrived' });
    const photo = await uploadPhoto(db, TECH_A, job, ORG_A);

    await expect(apply(db, TECH_A, job, 'complete', completion([photo, uuid()]))).rejects.toThrow('1 photo(s) were not uploaded');
    await expect(apply(db, TECH_A, job, 'complete', { ...completion([photo]), answers: answersFor('install').slice(1) })).rejects.toThrow(
      'Checklist is incomplete',
    );
    await expect(apply(db, TECH_A, job, 'complete', { ...completion([photo]), signaturePath: '' })).rejects.toThrow(
      'A signature is required',
    );

    const done = await apply(db, TECH_A, job, 'complete', completion([photo]));
    expect(done).toMatchObject({ result: 'applied', job: { status: 'completed', completedAt: expect.any(String) } });
  });

  it('enforces the photo limit for the user plan', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    await apply(db, TECH_A, job, 'status', { to: 'arrived' });
    const photos = [];
    for (let i = 0; i < 5; i++) photos.push(await uploadPhoto(db, TECH_A, job, ORG_A));

    await expect(apply(db, TECH_A, job, 'complete', completion(photos))).rejects.toThrow('Plan allows 4 photos per job');

    await asService(db, () => db.query(`insert into public.entitlements (user_id, plan) values ($1, 'pro')`, [TECH_A]));
    expect(await apply(db, TECH_A, job, 'complete', completion(photos))).toMatchObject({ result: 'applied' });
  });

  it('records the failure reason when a visit fails', async () => {
    const job = await seedJob(db, ORG_A, TECH_A);
    const result = await apply(db, TECH_A, job, 'fail', { reason: 'customer_not_home', notes: '', photoIds: [] });
    expect(result).toMatchObject({ job: { status: 'failed', failureReason: 'customer_not_home' } });
    await expect(apply(db, TECH_A, await seedJob(db, ORG_A, TECH_A), 'fail', { reason: 'bored', photoIds: [] })).rejects.toThrow(
      'Unknown failure reason',
    );
  });
});

describe('report quota', () => {
  it('counts atomically up to the daily limit and refunds', async () => {
    await db.query(`update public.app_settings set value = '2' where key = 'daily_report_limit'`);
    const consume = () =>
      asService(db, async () => (await db.query<{ ok: boolean }>(`select public.consume_report_quota($1) as ok`, [TECH_A])).rows[0]!.ok);

    expect([await consume(), await consume(), await consume()]).toEqual([true, true, false]);
    await asService(db, () => db.query(`select public.refund_report_quota($1)`, [TECH_A]));
    expect(await consume()).toBe(true);
  });
});

describe('entitlement events', () => {
  it('apply only when newer than the last one seen, and only for the service role', async () => {
    const event = (plan: string, at: string) =>
      asService(
        db,
        async () =>
          (await db.query<{ ok: boolean }>(`select public.apply_entitlement_event($1, $2, null, $3) as ok`, [TECH_A, plan, at])).rows[0]!
            .ok,
      );

    expect(await event('pro', '2026-12-04T10:00:00Z')).toBe(true);
    // An older EXPIRATION delivered late must not downgrade the user.
    expect(await event('free', '2026-12-01T10:00:00Z')).toBe(false);
    expect(await event('pro', '2026-12-04T10:00:00Z')).toBe(false);
    expect((await db.query(`select plan from public.entitlements`)).rows).toEqual([{ plan: 'pro' }]);

    await expect(as(db, TECH_A, () => db.query(`select public.apply_entitlement_event($1, 'pro', null, now())`, [TECH_A]))).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe('seed.sql', () => {
  it('creates a sample day the technician can read and work through', async () => {
    await db.exec(read('../seed.sql'));
    await db.query(`select public.seed_sample_jobs($1, $2)`, [TECH_B, DAY]);
    const jobs = await as(
      db,
      TECH_B,
      async () => (await db.query<{ j: { id: string }[] }>(`select public.list_my_jobs($1) as j`, [DAY])).rows[0]!.j,
    );
    expect(jobs).toHaveLength(5);
    expect(await apply(db, TECH_B, jobs[0]!.id, 'status', { to: 'en_route' })).toMatchObject({ result: 'applied' });
    await expect(as(db, TECH_B, () => db.query(`select public.seed_sample_jobs($1)`, [TECH_B]))).rejects.toThrow(/permission denied/);
  });
});

describe('drift between the app and the database', () => {
  it('has the same status transitions as src/domain/jobMachine.ts', async () => {
    for (const from of JOB_STATUSES) {
      for (const to of JOB_STATUSES) {
        const { rows } = await db.query<{ ok: boolean }>(`select public.gw_can_transition($1, $2) as ok`, [from, to]);
        expect([from, to, rows[0]!.ok]).toEqual([from, to, TRANSITIONS[from].includes(to)]);
      }
    }
  });

  it('has the same required checklist questions as src/domain/checklist.ts', async () => {
    const { rows } = await db.query<{ kind: string; question_id: string }>(`select kind, question_id from public.checklist_questions`);
    for (const [kind, questions] of Object.entries(CHECKLISTS)) {
      expect(
        rows
          .filter((r) => r.kind === kind)
          .map((r) => r.question_id)
          .sort(),
      ).toEqual(questions.map((q) => q.id).sort());
    }
  });
});
