import { Feather } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { StatusBadge, UnsyncedTag } from '@/components/StatusBadge';
import { T } from '@/components/ui';
import { KIND_LABEL } from '@/domain/checklist';
import type { Job } from '@/domain/types';
import { formatDuration, formatWindow } from '@/lib/time';
import { useTheme } from '@/theme';

const RAIL = 40;

function Stop({ job, isNext }: { job: Job; isNext: boolean }) {
  const theme = useTheme();
  const done = job.status === 'completed';
  const failed = job.status === 'failed';
  const cancelled = job.status === 'cancelled';
  const active = isNext || job.status === 'en_route' || job.status === 'arrived';

  const bg = done ? theme.color.success : failed ? theme.color.danger : active ? theme.color.primary : theme.color.surface;
  const fg = done || failed || active ? theme.color.onPrimary : theme.color.textMuted;
  return (
    <View
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: bg,
        borderWidth: done || failed || active ? 0 : 1.5,
        borderColor: theme.color.border,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {done ? (
        <Feather name="check" size={16} color={fg} />
      ) : failed ? (
        <Feather name="x" size={16} color={fg} />
      ) : (
        <T variant="caption" style={{ color: fg, fontSize: 13, textDecorationLine: cancelled ? 'line-through' : 'none' }}>
          {job.position}
        </T>
      )}
    </View>
  );
}

export function RouteList({ jobs, unsynced, onOpen }: { jobs: Job[]; unsynced: Set<string>; onOpen: (job: Job) => void }) {
  const theme = useTheme();
  const nextId = jobs.find((j) => j.status === 'scheduled' || j.status === 'en_route' || j.status === 'arrived')?.id;

  return (
    <View>
      {jobs.map((job, index) => {
        const last = index === jobs.length - 1;
        const finished = job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled';
        return (
          <View key={job.id} style={{ flexDirection: 'row' }}>
            <View style={{ width: RAIL, alignItems: 'center' }}>
              <View style={{ width: 2, height: 18, backgroundColor: index === 0 ? 'transparent' : theme.color.rail }} />
              <Stop job={job} isNext={job.id === nextId} />
              <View style={{ width: 2, flex: 1, backgroundColor: last ? 'transparent' : theme.color.rail }} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Stop ${job.position}, ${job.customerName}, ${formatWindow(job.windowStart, job.windowEnd)}`}
              onPress={() => onOpen(job)}
              style={({ pressed }) => ({
                flex: 1,
                marginLeft: theme.space(2),
                marginBottom: theme.space(3),
                padding: theme.space(4),
                borderRadius: theme.radius.lg,
                backgroundColor: theme.color.surface,
                borderWidth: job.id === nextId ? 2 : 1,
                borderColor: job.id === nextId ? theme.color.primary : theme.color.border,
                opacity: pressed ? 0.85 : finished ? 0.78 : 1,
                gap: 6,
              })}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <T variant="bodyStrong" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatWindow(job.windowStart, job.windowEnd)}
                </T>
                <T variant="caption" tone="muted">
                  {`${KIND_LABEL[job.kind]}, ${formatDuration(job.durationMinutes)}`}
                </T>
              </View>
              <T variant="heading" numberOfLines={1}>
                {job.customerName}
              </T>
              <T variant="small" tone="muted" numberOfLines={1}>
                {job.addressLine}
              </T>
              <View style={{ flexDirection: 'row', gap: theme.space(2), marginTop: 4, flexWrap: 'wrap' }}>
                <StatusBadge status={job.status} />
                {unsynced.has(job.id) ? <UnsyncedTag /> : null}
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
