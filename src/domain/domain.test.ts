import { backoffDelay } from '@/sync/backoff';

import { applyMutation, canTransition, nextActions, TRANSITIONS, TransitionError } from './jobMachine';
import { completionSchema, failureSchema } from './proofSchema';
import { JOB_STATUSES, type Job } from './types';

const job = { id: 'j1', status: 'arrived', failureReason: null, completedAt: null, updatedAt: 'x' } as unknown as Job;

describe('job state machine', () => {
  it('only allows forward moves and treats finished jobs as final', () => {
    expect(canTransition('scheduled', 'en_route')).toBe(true);
    expect(canTransition('arrived', 'completed')).toBe(true);
    expect(canTransition('en_route', 'completed')).toBe(false);
    expect(canTransition('completed', 'failed')).toBe(false);
    for (const status of ['completed', 'failed', 'cancelled'] as const) {
      expect(JOB_STATUSES.some((to) => canTransition(status, to))).toBe(false);
    }
  });

  it('never offers the technician a move the state machine would reject', () => {
    for (const status of JOB_STATUSES) {
      for (const action of nextActions(status)) {
        const to = action === 'complete' ? 'completed' : action === 'fail' ? 'failed' : action;
        expect(TRANSITIONS[status]).toContain(to);
      }
    }
  });

  it('applies a completion optimistically with the time it happened', () => {
    const next = applyMutation(job, {
      id: 'm',
      jobId: 'j1',
      occurredAt: '2026-12-04T15:00:00Z',
      baseVersion: 1,
      type: 'fail',
      payload: { reason: 'site_not_ready', notes: '', photoIds: [] },
    });
    expect(next).toMatchObject({ status: 'failed', failureReason: 'site_not_ready', completedAt: '2026-12-04T15:00:00Z' });
  });

  it('throws a typed error for an invalid move', () => {
    expect(() =>
      applyMutation(
        { ...job, status: 'completed' },
        { id: 'm', jobId: 'j1', occurredAt: 'x', baseVersion: 1, type: 'status', to: 'arrived' },
      ),
    ).toThrow(TransitionError);
  });
});

describe('proof of completion validation', () => {
  const schema = completionSchema('drop_off', 4);
  const valid = {
    answers: { items_undamaged: true, site_left_clean: true, customer_walkthrough: false },
    notes: '',
    signedBy: 'Jordan Ellis',
    signaturePath: 'M1 1 L 20 20 L 40 5',
    photoIds: ['p1'],
  };

  it('accepts a complete form', () => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ['an unanswered question', { answers: { items_undamaged: true, site_left_clean: null } }, 'Answer every checklist question'],
    ['no photo', { photoIds: [] }, 'Add at least one photo'],
    ['too many photos for the plan', { photoIds: ['1', '2', '3', '4', '5'] }, 'Your plan allows 4 photos per job'],
    ['no signature', { signaturePath: '' }, 'Ask the customer to sign'],
    ['no signer name', { signedBy: ' ' }, 'Enter the name of the person signing'],
  ])('rejects %s', (_, patch, message) => {
    const result = schema.safeParse({ ...valid, ...patch });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toContain(message);
  });

  it('requires a failure reason', () => {
    expect(failureSchema.safeParse({ notes: '', photoIds: [] }).error?.issues[0]?.message).toBe('Choose a reason');
  });
});

describe('backoff', () => {
  it('grows exponentially, is capped, and keeps half the delay fixed', () => {
    const policy = { baseMs: 1000, maxMs: 8000 };
    expect(backoffDelay(1, policy, () => 0)).toBe(500);
    expect(backoffDelay(1, policy, () => 1)).toBe(1000);
    expect(backoffDelay(3, policy, () => 1)).toBe(4000);
    expect(backoffDelay(10, policy, () => 1)).toBe(8000);
    expect(backoffDelay(10, policy, () => 0)).toBe(4000);
  });
});
