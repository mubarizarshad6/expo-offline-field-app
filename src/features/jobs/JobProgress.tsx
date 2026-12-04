import { View } from 'react-native';

import { T } from '@/components/ui';
import type { JobStatus } from '@/domain/types';
import { useTheme } from '@/theme';

const STEPS: { status: JobStatus; label: string }[] = [
  { status: 'scheduled', label: 'Scheduled' },
  { status: 'en_route', label: 'On the way' },
  { status: 'arrived', label: 'On site' },
  { status: 'completed', label: 'Done' },
];

const ORDER: Record<JobStatus, number> = { scheduled: 0, en_route: 1, arrived: 2, completed: 3, failed: 3, cancelled: -1 };

/** Where the visit stands, as four steps. A failed visit ends red at the last step. */
export function JobProgress({ status }: { status: JobStatus }) {
  const theme = useTheme();
  const reached = ORDER[status];
  const endColor = status === 'failed' ? theme.color.danger : status === 'completed' ? theme.color.success : theme.color.primary;
  return (
    <View accessibilityLabel={`Progress: ${status.replace('_', ' ')}`} style={{ gap: theme.space(2) }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {STEPS.map((step, i) => (
          <View
            key={step.status}
            style={{
              flex: 1,
              height: 6,
              borderRadius: 3,
              backgroundColor: i <= reached ? (i === reached ? endColor : theme.color.primary) : theme.color.surfaceSunken,
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {STEPS.map((step, i) => (
          <T
            key={step.status}
            variant="caption"
            tone={i === reached ? 'text' : 'faint'}
            style={{ flex: 1, textAlign: i === 0 ? 'left' : i === STEPS.length - 1 ? 'right' : 'center' }}
          >
            {i === 3 && status === 'failed' ? 'Not done' : step.label}
          </T>
        ))}
      </View>
    </View>
  );
}
