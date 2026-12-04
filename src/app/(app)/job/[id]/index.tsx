import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PhotoGrid } from '@/components/PhotoGrid';
import { StatusBadge, UnsyncedTag } from '@/components/StatusBadge';
import { Banner, Button, Card, Icon, T, type IconName } from '@/components/ui';
import { FAILURE_LABEL, KIND_LABEL } from '@/domain/checklist';
import { nextActions } from '@/domain/jobMachine';
import type { Job } from '@/domain/types';
import { JobProgress } from '@/features/jobs/JobProgress';
import { ReportSection } from '@/features/jobs/ReportSection';
import { formatDuration, formatWindow } from '@/lib/time';
import { useJob, useOutbox, usePhotos, useProof } from '@/services/queries';
import { useServices } from '@/services/ServicesProvider';
import { useTheme } from '@/theme';

function ContactButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: 'center',
        gap: 6,
        paddingVertical: theme.space(3),
        borderRadius: theme.radius.md,
        backgroundColor: pressed ? theme.color.surfaceSunken : theme.color.surface,
        borderWidth: 1,
        borderColor: theme.color.border,
      })}
    >
      <Icon name={icon} size={20} />
      <T variant="caption">{label}</T>
    </Pressable>
  );
}

function directionsUrl(job: Job) {
  const destination =
    job.latitude != null && job.longitude != null ? `${job.latitude},${job.longitude}` : `${job.addressLine}, ${job.city}`;
  if (Platform.OS === 'ios') return `maps://?daddr=${encodeURIComponent(destination)}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export default function JobScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const services = useServices();
  const { data: job } = useJob(id);
  const { data: photos = [] } = usePhotos(id);
  const { data: proof } = useProof(id);
  const { data: outbox = [] } = useOutbox();
  const [busy, setBusy] = useState(false);

  if (!job) return null;

  const items = outbox.filter((i) => i.jobId === job.id);
  const conflict = items.find((i) => i.state === 'conflict');
  const unsynced = items.some((i) => i.state !== 'conflict');
  const finished = job.status === 'completed' || job.status === 'failed';
  const actions = conflict ? [] : nextActions(job.status);
  const queuedPhotos = photos.filter((p) => proof?.payload.photoIds.includes(p.id));

  const move = async (to: 'en_route' | 'arrived') => {
    setBusy(true);
    try {
      await services.changeStatus(job, to);
    } finally {
      setBusy(false);
    }
  };

  const primary = actions.includes('complete')
    ? {
        label: 'Complete job',
        icon: 'check-square' as const,
        onPress: () => router.push({ pathname: '/job/[id]/complete', params: { id: job.id } }),
      }
    : actions.includes('arrived') && job.status === 'en_route'
      ? { label: "I've arrived", icon: 'map-pin' as const, onPress: () => move('arrived') }
      : actions.includes('en_route')
        ? { label: 'Start driving', icon: 'navigation' as const, onPress: () => move('en_route') }
        : null;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <Stack.Screen options={{ title: job.reference }} />
      <ScrollView
        contentContainerStyle={{
          padding: theme.space(5),
          gap: theme.space(4),
          paddingBottom: theme.space(36),
          maxWidth: 640,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <View style={{ gap: theme.space(1) }}>
          <T variant="small" tone="muted">{`${KIND_LABEL[job.kind]}, ${formatWindow(job.windowStart, job.windowEnd)}`}</T>
          <T variant="title" accessibilityRole="header">
            {job.customerName}
          </T>
          <T tone="muted">{`${job.addressLine}, ${job.city}`}</T>
          <View style={{ flexDirection: 'row', gap: theme.space(2), marginTop: theme.space(2) }}>
            <StatusBadge status={job.status} />
            {unsynced ? <UnsyncedTag label="Saved on phone, waiting to sync" /> : null}
          </View>
        </View>

        {job.status !== 'cancelled' ? <JobProgress status={job.status} /> : null}

        {conflict ? (
          <Banner
            tone="danger"
            icon="alert-octagon"
            title={conflict.lastError ?? 'The office changed this job'}
            body="Your update for this job was not applied. Photos you took stay on this phone."
            action={{
              label: 'Dismiss',
              onPress: async () => {
                for (const item of items) await services.store.discard(item.id);
                await services.engine.sync();
              },
            }}
          />
        ) : null}

        {!finished && job.status !== 'cancelled' ? (
          <View style={{ flexDirection: 'row', gap: theme.space(2) }}>
            <ContactButton icon="phone" label="Call" onPress={() => Linking.openURL(`tel:${job.customerPhone}`)} />
            <ContactButton icon="message-circle" label="Text" onPress={() => Linking.openURL(`sms:${job.customerPhone}`)} />
            <ContactButton icon="navigation" label="Directions" onPress={() => Linking.openURL(directionsUrl(job))} />
          </View>
        ) : null}

        {job.officeNotes ? <Banner tone="info" icon="message-square" title="From the office" body={job.officeNotes} /> : null}

        <Card style={{ gap: theme.space(2) }}>
          <T variant="heading">{job.items.length === 1 ? 'Item' : `Items (${job.items.length})`}</T>
          {job.items.map((item) => (
            <View key={item} style={{ flexDirection: 'row', gap: theme.space(2), alignItems: 'center' }}>
              <Icon name="package" size={16} color={theme.color.textMuted} />
              <T style={{ flex: 1 }}>{item}</T>
            </View>
          ))}
          <T variant="small" tone="muted" style={{ marginTop: theme.space(1) }}>{`Allow ${formatDuration(job.durationMinutes)} on site`}</T>
        </Card>

        {proof ? (
          <Card style={{ gap: theme.space(3) }}>
            <T variant="heading">{proof.type === 'complete' ? 'Proof of completion' : 'Why it was not completed'}</T>
            {proof.type === 'complete' ? <T>{`Signed by ${proof.payload.signedBy}`}</T> : <T>{FAILURE_LABEL[proof.payload.reason]}</T>}
            {proof.payload.notes ? <T tone="muted">{proof.payload.notes}</T> : null}
            {queuedPhotos.length ? <PhotoGrid photos={queuedPhotos} limit={queuedPhotos.length} /> : null}
            <T variant="small" tone={unsynced ? 'onPending' : 'success'}>
              {unsynced ? 'Saved on this phone. It sends itself when there is signal.' : 'Received by the office.'}
            </T>
          </Card>
        ) : null}

        {finished ? <ReportSection job={job} synced={!unsynced} /> : null}
      </ScrollView>

      {primary || actions.includes('fail') ? (
        <SafeAreaView
          edges={['bottom']}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: theme.color.surface,
            borderTopWidth: 1,
            borderColor: theme.color.border,
          }}
        >
          <View style={{ padding: theme.space(4), gap: theme.space(2), maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            {primary ? <Button label={primary.label} icon={primary.icon} loading={busy} onPress={primary.onPress} /> : null}
            {actions.includes('fail') ? (
              <Button
                label="Can't complete"
                variant="ghost"
                onPress={() => router.push({ pathname: '/job/[id]/fail', params: { id: job.id } })}
              />
            ) : null}
          </View>
        </SafeAreaView>
      ) : null}
    </View>
  );
}
