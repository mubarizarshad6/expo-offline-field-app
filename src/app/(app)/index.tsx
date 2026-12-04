import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SyncPill } from '@/components/SyncPill';
import { Banner, Card, IconButton, ProgressBar, T } from '@/components/ui';
import { RouteList } from '@/features/jobs/RouteList';
import { formatClock, formatLongDate, greeting } from '@/lib/time';
import { useTodayJobs, useUnsyncedJobIds } from '@/services/queries';
import { useServices } from '@/services/ServicesProvider';
import { useAppStore, useIsOnline } from '@/state/appStore';
import { useTheme } from '@/theme';

export default function TodayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { user, engine, mode } = useServices();
  const { data: jobs = [], isLoading } = useTodayJobs();
  const unsynced = useUnsyncedJobIds();
  const online = useIsOnline();
  const sync = useAppStore((s) => s.sync);
  const [refreshing, setRefreshing] = useState(false);

  const finished = jobs.filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled').length;
  const next = jobs.find((j) => j.status === 'scheduled' || j.status === 'en_route' || j.status === 'arrived');
  const attention = sync.failed + sync.conflicts;

  const refresh = async () => {
    setRefreshing(true);
    await engine.syncNow().finally(() => setRefreshing(false));
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        contentContainerStyle={{
          padding: theme.space(5),
          paddingBottom: theme.space(10),
          gap: theme.space(4),
          maxWidth: 640,
          width: '100%',
          alignSelf: 'center',
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.color.text} />}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ gap: 2, flex: 1 }}>
            <T variant="bodyStrong" tone="muted">{`${greeting()}, ${user.name.split(' ')[0]}`}</T>
            <T variant="display" accessibilityRole="header">
              Today
            </T>
            <T tone="muted">{formatLongDate()}</T>
          </View>
          <IconButton icon="settings" label="Settings" onPress={() => router.push('/settings')} />
        </View>

        <View style={{ flexDirection: 'row' }}>
          <SyncPill onPress={() => router.push('/sync')} />
        </View>

        {!online ? (
          <Banner
            tone="pending"
            icon="cloud-off"
            title="You're offline"
            body="Keep working. Every change, photo and signature is saved on this phone and sends itself when you have signal."
          />
        ) : null}
        {attention > 0 ? (
          <Banner
            tone="danger"
            icon="alert-triangle"
            title={attention === 1 ? 'One change was not accepted' : `${attention} changes were not accepted`}
            body="Open Sync to see what happened and choose what to do."
            action={{ label: 'Open', onPress: () => router.push('/sync') }}
          />
        ) : null}

        {jobs.length > 0 ? (
          <Card style={{ gap: theme.space(3) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <T variant="heading">{`${finished} of ${jobs.length} stops done`}</T>
              {next ? (
                <T variant="small" tone="muted">{`Next at ${formatClock(next.windowStart)}`}</T>
              ) : (
                <T variant="small" tone="success">
                  Day complete
                </T>
              )}
            </View>
            <ProgressBar value={finished} total={jobs.length} />
          </Card>
        ) : null}

        {isLoading ? null : jobs.length === 0 ? (
          <Card style={{ alignItems: 'flex-start', gap: theme.space(2), paddingVertical: theme.space(6) }}>
            <T variant="heading">No jobs for today</T>
            <T tone="muted">
              {mode === 'supabase'
                ? 'When the office assigns you a job it appears here. Pull down to check now.'
                : 'Pull down to load the demo day.'}
            </T>
          </Card>
        ) : (
          <RouteList jobs={jobs} unsynced={unsynced} onOpen={(job) => router.push({ pathname: '/job/[id]', params: { id: job.id } })} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
