import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { describeSync } from '@/components/SyncPill';
import { Banner, Button, Card, Icon, T, type IconName } from '@/components/ui';
import type { OutboxItem } from '@/data/localStore';
import type { Job } from '@/domain/types';
import { relativeTime, untilTime } from '@/lib/time';
import { useOutbox, useTodayJobs } from '@/services/queries';
import { useServices } from '@/services/ServicesProvider';
import { useAppStore, useIsOnline } from '@/state/appStore';
import { useTheme } from '@/theme';

function describeItem(item: OutboxItem, job: Job | undefined): { icon: IconName; title: string } {
  const who = job ? `${job.customerName}, ${job.reference}` : 'Job';
  if (item.kind === 'photo') return { icon: 'image', title: `Photo for ${who}` };
  const m = item.payload;
  if (m.type === 'complete') return { icon: 'check-square', title: `Completed ${who}` };
  if (m.type === 'fail') return { icon: 'x-circle', title: `Not completed: ${who}` };
  return { icon: m.to === 'en_route' ? 'navigation' : 'map-pin', title: `${m.to === 'en_route' ? 'On the way to' : 'Arrived at'} ${who}` };
}

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function ItemRow({ item, job, now }: { item: OutboxItem; job: Job | undefined; now: number }) {
  const theme = useTheme();
  const { store, engine } = useServices();
  const d = describeItem(item, job);
  const status =
    item.state === 'in_flight'
      ? 'Sending now'
      : item.state === 'failed'
        ? 'Not accepted by the server'
        : item.state === 'conflict'
          ? 'Not applied'
          : item.attempts > 0 && item.nextAttemptAt > now
            ? `Retrying ${untilTime(item.nextAttemptAt, now)}, attempt ${item.attempts + 1}`
            : 'Waiting for signal';
  const tone = item.state === 'failed' || item.state === 'conflict' ? 'danger' : 'muted';
  return (
    <View style={{ flexDirection: 'row', gap: theme.space(3), paddingVertical: theme.space(3.5), alignItems: 'flex-start' }}>
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          backgroundColor: theme.color.surfaceSunken,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={d.icon} size={17} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T variant="bodyStrong">{d.title}</T>
        <T variant="small" tone={tone}>
          {status}
        </T>
        {item.lastError && item.state !== 'in_flight' ? <T variant="small" tone="muted">{`Last response: ${item.lastError}`}</T> : null}
        <T variant="caption" tone="faint">{`Done on the phone ${relativeTime(item.createdAt, now)}`}</T>
        {item.state === 'failed' ? (
          <View style={{ flexDirection: 'row', gap: theme.space(2), marginTop: theme.space(2) }}>
            <Button
              label="Try again"
              variant="secondary"
              icon="refresh-cw"
              style={{ minHeight: 40 }}
              onPress={async () => {
                await store.retry(item.id);
                await engine.sync({ pull: false });
              }}
            />
            <Button
              label="Discard"
              variant="danger"
              style={{ minHeight: 40 }}
              onPress={async () => {
                await store.discard(item.id);
                await engine.sync();
              }}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export default function SyncScreen() {
  const theme = useTheme();
  const { engine } = useServices();
  const sync = useAppStore((s) => s.sync);
  const online = useIsOnline();
  const { data: items = [] } = useOutbox();
  const { data: jobs = [] } = useTodayJobs();
  const now = useNow();
  const [busy, setBusy] = useState(false);

  const d = describeSync(sync, online, now);
  const waiting = sync.pending + sync.inFlight;
  const headline =
    items.length === 0
      ? 'Everything is synced'
      : waiting > 0
        ? `${waiting} ${waiting === 1 ? 'change' : 'changes'} saved on this phone`
        : d.label;

  return (
    <ScrollView
      contentContainerStyle={{
        padding: theme.space(5),
        gap: theme.space(4),
        paddingBottom: theme.space(10),
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <View style={{ gap: theme.space(1) }}>
        <T variant="title">{headline}</T>
        <T tone="muted">{`Last synced ${relativeTime(sync.lastSyncedAt, now)}. ${online ? 'Connected.' : 'No connection right now.'}`}</T>
      </View>

      {!online ? (
        <Banner
          tone="pending"
          icon="cloud-off"
          title="Nothing is lost while you are offline"
          body="Changes send in the order you made them as soon as there is signal."
        />
      ) : null}
      {sync.phase === 'signed_out' ? (
        <Banner tone="danger" icon="lock" title="Your session expired" body="Sign in again. Your queued work stays on this phone." />
      ) : null}

      <Button
        label={busy || sync.phase === 'syncing' ? 'Syncing' : 'Sync now'}
        icon="refresh-cw"
        loading={busy}
        disabled={!online}
        onPress={async () => {
          setBusy(true);
          await engine.syncNow().finally(() => setBusy(false));
        }}
      />

      {items.length > 0 ? (
        <Card style={{ paddingVertical: 0 }}>
          {items.map((item, i) => (
            <View key={item.id} style={{ borderTopWidth: i === 0 ? 0 : 1, borderColor: theme.color.border }}>
              <ItemRow item={item} job={jobs.find((j) => j.id === item.jobId)} now={now} />
            </View>
          ))}
        </Card>
      ) : (
        <Card style={{ alignItems: 'center', paddingVertical: theme.space(8), gap: theme.space(2) }}>
          <Icon name="check-circle" size={28} color={theme.color.success} />
          <T variant="heading">The office has all your work</T>
          <T tone="muted" style={{ textAlign: 'center' }}>
            Status changes, photos and signatures show up here while they wait for signal.
          </T>
        </Card>
      )}

      <T variant="small" tone="muted">
        Each change is sent once, in the order it happened. If a response is lost, the server recognises the retry and keeps a single copy.
      </T>
    </ScrollView>
  );
}
