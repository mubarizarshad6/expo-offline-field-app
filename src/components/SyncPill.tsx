import { Feather } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { relativeTime } from '@/lib/time';
import { useAppStore, useIsOnline } from '@/state/appStore';
import type { SyncSnapshot } from '@/sync/syncEngine';
import { useTheme } from '@/theme';

import { T, type IconName } from './ui';

export interface SyncDescription {
  tone: 'ok' | 'pending' | 'danger';
  icon: IconName;
  label: string;
}

/** One line that answers "is my work safe and has the office got it?" */
export function describeSync(s: SyncSnapshot, online: boolean, now = Date.now()): SyncDescription {
  const waiting = s.pending + s.inFlight;
  if (s.failed + s.conflicts > 0) {
    const n = s.failed + s.conflicts;
    return { tone: 'danger', icon: 'alert-triangle', label: `${n} ${n === 1 ? 'change needs' : 'changes need'} attention` };
  }
  if (s.phase === 'signed_out') return { tone: 'danger', icon: 'lock', label: 'Sign in to sync' };
  if (!online) {
    return waiting > 0
      ? { tone: 'pending', icon: 'cloud-off', label: `Offline, ${waiting} saved on phone` }
      : { tone: 'pending', icon: 'cloud-off', label: 'Offline' };
  }
  if (s.phase === 'syncing' && waiting > 0) return { tone: 'pending', icon: 'upload-cloud', label: `Syncing ${waiting}` };
  if (waiting > 0) return { tone: 'pending', icon: 'clock', label: `${waiting} waiting to sync` };
  return { tone: 'ok', icon: 'check-circle', label: s.lastSyncedAt ? `Synced ${relativeTime(s.lastSyncedAt, now)}` : 'Up to date' };
}

export function SyncPill({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  const sync = useAppStore((s) => s.sync);
  const online = useIsOnline();
  const d = describeSync(sync, online);
  const c = {
    ok: { bg: theme.color.surface, fg: theme.color.success, border: theme.color.border },
    pending: { bg: theme.color.pendingSoft, fg: theme.color.onPending, border: theme.color.pending },
    danger: { bg: theme.color.dangerSoft, fg: theme.color.danger, border: theme.color.danger },
  }[d.tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${d.label}. Open sync details`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingHorizontal: 12,
        height: 36,
        borderRadius: theme.radius.pill,
        backgroundColor: c.bg,
        borderWidth: 1,
        borderColor: c.border,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Feather name={d.icon} size={15} color={c.fg} />
      <View>
        <T variant="caption" style={{ color: c.fg, fontSize: 13 }}>
          {d.label}
        </T>
      </View>
    </Pressable>
  );
}
