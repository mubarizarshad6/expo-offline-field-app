import { fireEvent, render, screen } from '@testing-library/react-native';

import { demoJobs } from '@/remote/demoData';
import { RouteList } from '@/features/jobs/RouteList';
import { YesNo } from '@/features/proof/YesNo';
import type { SyncSnapshot } from '@/sync/syncEngine';

import { normalizeStrokes } from './SignaturePad';
import { describeSync } from './SyncPill';

const jobs = demoJobs('2026-12-04', '2026-12-04T08:00:00Z');

describe('RouteList', () => {
  it('shows each stop in order and marks jobs with unsynced work', async () => {
    const onOpen = jest.fn();
    const withProgress = [{ ...jobs[0]!, status: 'completed' as const }, ...jobs.slice(1)];
    await render(<RouteList jobs={withProgress} unsynced={new Set([jobs[0]!.id])} onOpen={onOpen} />);

    expect(screen.getByText('Maya Chen')).toBeOnTheScreen();
    expect(screen.getByText('8:00 AM – 9:00 AM')).toBeOnTheScreen();
    expect(screen.getAllByLabelText('Saved on this phone, waiting to sync')).toHaveLength(1);
    expect(screen.getByText('Completed')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Stop 2, Jordan Ellis, 10:30 AM – 11:30 AM'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ customerName: 'Jordan Ellis' }));
  });
});

describe('YesNo', () => {
  it('reports the answer and exposes it to screen readers', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(<YesNo label="Installation tested" value={null} onChange={onChange} />);
    await fireEvent.press(screen.getByLabelText('Installation tested: No'));
    expect(onChange).toHaveBeenCalledWith(false);

    await rerender(<YesNo label="Installation tested" value={true} onChange={onChange} />);
    expect(screen.getByLabelText('Installation tested: Yes')).toBeChecked();
  });
});

describe('describeSync', () => {
  const base: SyncSnapshot = {
    phase: 'idle',
    pending: 0,
    inFlight: 0,
    failed: 0,
    conflicts: 0,
    nextAttemptAt: null,
    lastSyncedAt: null,
    lastError: null,
  };
  const now = Date.parse('2026-12-04T15:00:00Z');

  it.each<[string, Partial<SyncSnapshot>, boolean, string]>([
    ['all synced', { lastSyncedAt: '2026-12-04T14:58:00Z' }, true, 'Synced 2 min ago'],
    ['offline with work', { pending: 3 }, false, 'Offline, 3 saved on phone'],
    ['sending', { phase: 'syncing', pending: 1, inFlight: 1 }, true, 'Syncing 2'],
    ['waiting on backoff', { pending: 2 }, true, '2 waiting to sync'],
    ['rejected work wins over everything', { pending: 4, failed: 1 }, false, '1 change needs attention'],
    ['expired session', { phase: 'signed_out', pending: 1 }, true, 'Sign in to sync'],
  ])('%s', (_, patch, online, label) => {
    expect(describeSync({ ...base, ...patch }, online, now).label).toBe(label);
  });
});

describe('normalizeStrokes', () => {
  it('scales strokes into the stored 300x120 box', () => {
    const path = normalizeStrokes(
      [
        [
          { x: 0, y: 0 },
          { x: 150, y: 75 },
        ],
        [{ x: 600, y: 150 }],
      ],
      600,
      150,
    );
    expect(path).toBe('M0 0 L75 60 M300 120');
  });

  it('returns nothing before the pad has a size', () => {
    expect(normalizeStrokes([[{ x: 1, y: 1 }]], 0, 0)).toBe('');
  });
});
