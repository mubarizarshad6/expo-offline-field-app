import { View } from 'react-native';

import type { JobStatus } from '@/domain/types';
import { useTheme } from '@/theme';

import { T } from './ui';

export const STATUS_LABEL: Record<JobStatus, string> = {
  scheduled: 'Scheduled',
  en_route: 'On the way',
  arrived: 'On site',
  completed: 'Completed',
  failed: 'Not completed',
  cancelled: 'Cancelled',
};

export function StatusBadge({ status }: { status: JobStatus }) {
  const theme = useTheme();
  const c = {
    scheduled: { bg: theme.color.surfaceSunken, fg: theme.color.textMuted },
    en_route: { bg: theme.color.infoSoft, fg: theme.color.info },
    arrived: { bg: theme.color.infoSoft, fg: theme.color.info },
    completed: { bg: theme.color.successSoft, fg: theme.color.success },
    failed: { bg: theme.color.dangerSoft, fg: theme.color.danger },
    cancelled: { bg: theme.color.surfaceSunken, fg: theme.color.textMuted },
  }[status];
  return (
    <View
      style={{ backgroundColor: c.bg, borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' }}
    >
      <T variant="caption" style={{ color: c.fg }}>
        {STATUS_LABEL[status]}
      </T>
    </View>
  );
}

/** Small hi-vis tag: this job has work saved on the phone that the office has not received yet. */
export function UnsyncedTag({ label = 'Saved on phone' }: { label?: string }) {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel="Saved on this phone, waiting to sync"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: theme.color.pendingSoft,
        borderRadius: theme.radius.pill,
        paddingHorizontal: 9,
        paddingVertical: 3,
        alignSelf: 'flex-start',
      }}
    >
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: theme.color.pending }} />
      <T variant="caption" tone="onPending">
        {label}
      </T>
    </View>
  );
}
