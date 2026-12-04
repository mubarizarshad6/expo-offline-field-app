import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, ScrollView, Switch, View } from 'react-native';

import { Banner, Button, Card, Icon, T, type IconName } from '@/components/ui';
import { PHOTO_LIMIT } from '@/domain/checklist';
import { useServices } from '@/services/ServicesProvider';
import { useSession } from '@/services/SessionProvider';
import { useAppStore } from '@/state/appStore';
import { useTheme } from '@/theme';

function Row({ icon, title, detail, right }: { icon: IconName; title: string; detail?: string; right?: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(3), paddingVertical: theme.space(3) }}>
      <Icon name={icon} size={18} color={theme.color.textMuted} />
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="bodyStrong">{title}</T>
        {detail ? (
          <T variant="small" tone="muted">
            {detail}
          </T>
        ) : null}
      </View>
      {right}
    </View>
  );
}

function confirm(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Continue', style: 'destructive', onPress: onConfirm },
  ]);
}

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const session = useSession();
  const plan = useAppStore((s) => s.plan);
  const simulatedOffline = useAppStore((s) => s.simulatedOffline);
  const setSimulatedOffline = useAppStore((s) => s.setSimulatedOffline);
  const [notice, setNotice] = useState<string | null>(null);
  const demo = services.demo;

  return (
    <ScrollView
      contentContainerStyle={{
        padding: theme.space(5),
        gap: theme.space(5),
        paddingBottom: theme.space(12),
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(4) }}>
        <View
          style={{
            width: 52,
            height: 52,
            borderRadius: 26,
            backgroundColor: theme.color.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <T variant="heading" tone="onPrimary">
            {services.user.name
              .split(' ')
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()}
          </T>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="heading">{services.user.name}</T>
          <T variant="small" tone="muted">
            {services.user.email}
          </T>
          <T variant="small" tone="muted">{`Technician at ${services.user.company}`}</T>
        </View>
      </Card>

      <View style={{ gap: theme.space(2) }}>
        <T variant="heading">Plan</T>
        <Card style={{ gap: theme.space(3) }}>
          <Row
            icon="star"
            title={plan === 'pro' ? 'Pro' : 'Free'}
            detail={
              plan === 'pro' ? `Up to ${PHOTO_LIMIT.pro} photos per job and AI job reports` : `Up to ${PHOTO_LIMIT.free} photos per job`
            }
          />
          {plan === 'free' ? (
            <Button label="See Pro" icon="star" onPress={() => router.push('/paywall')} />
          ) : demo ? (
            <Button label="Switch back to Free" variant="secondary" onPress={() => demo.billing.reset()} />
          ) : null}
        </Card>
      </View>

      {demo ? (
        <View style={{ gap: theme.space(2) }}>
          <T variant="heading">Demo controls</T>
          <T variant="small" tone="muted">
            The app is running without a backend. These switches show how it behaves in the field.
          </T>
          {notice ? <Banner tone="info" icon="info" title={notice} /> : null}
          <Card style={{ paddingVertical: 0 }}>
            <Row
              icon="cloud-off"
              title="No signal"
              detail="Work offline, then turn this off and watch the queue drain"
              right={
                <Switch
                  accessibilityLabel="Simulate no signal"
                  value={simulatedOffline}
                  onValueChange={setSimulatedOffline}
                  trackColor={{ true: theme.color.pending, false: theme.color.border }}
                  thumbColor={theme.color.surface}
                />
              }
            />
            <View style={{ height: 1, backgroundColor: theme.color.border }} />
            <Row icon="server" title="Flaky server" detail="Next 3 requests fail with a 503, so you can see backoff and retry" />
            <Button
              label="Fail next 3 requests"
              variant="secondary"
              style={{ marginBottom: theme.space(3) }}
              onPress={() => {
                demo.failNextRequests(3);
                setNotice('The next 3 requests will fail. Make a change and open Sync.');
              }}
            />
            <View style={{ height: 1, backgroundColor: theme.color.border }} />
            <Row
              icon="phone-off"
              title="Office cancels a job"
              detail="The next open job is cancelled on the server, to show conflict handling"
            />
            <Button
              label="Cancel next job from the office"
              variant="secondary"
              style={{ marginBottom: theme.space(3) }}
              onPress={async () => {
                const ref = await demo.officeCancelNext();
                setNotice(
                  ref ? `The office cancelled ${ref}. Update it on the phone, or pull to refresh.` : 'No open jobs left to cancel.',
                );
              }}
            />
          </Card>
          <Button
            label="Reset demo data"
            variant="danger"
            icon="rotate-ccw"
            onPress={() =>
              confirm('Reset demo data?', 'Jobs, photos and the queue on this device go back to the start of the day.', async () => {
                await demo.reset();
                setNotice('Demo data reset.');
              })
            }
          />
        </View>
      ) : null}

      <View style={{ gap: theme.space(2) }}>
        <T variant="heading">About</T>
        <Card style={{ paddingVertical: 0 }}>
          <Row icon="database" title="Backend" detail={services.mode === 'demo' ? 'Demo server on this device' : 'Supabase'} />
          <View style={{ height: 1, backgroundColor: theme.color.border }} />
          <Row
            icon="credit-card"
            title="Billing"
            detail={
              { demo: 'Demo purchases', revenuecat: 'App Store / Google Play via RevenueCat', server: 'Plan managed on mobile' }[
                services.billing.provider
              ]
            }
          />
          <View style={{ height: 1, backgroundColor: theme.color.border }} />
          <Row icon="info" title="Version" detail={Constants.expoConfig?.version ?? '1.0.0'} />
        </Card>
      </View>

      {services.mode === 'supabase' ? (
        <Button
          label="Sign out"
          variant="danger"
          icon="log-out"
          onPress={() =>
            confirm(
              'Sign out?',
              'Work that has not synced stays on this phone and sends after you sign in again.',
              () => void session.signOut(),
            )
          }
        />
      ) : null}
    </ScrollView>
  );
}
