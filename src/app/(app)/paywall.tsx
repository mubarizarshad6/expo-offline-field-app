import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BillingCancelled } from '@/billing/types';
import { Banner, Button, Icon, IconButton, T, type IconName } from '@/components/ui';
import { PHOTO_LIMIT } from '@/domain/checklist';
import { useServices } from '@/services/ServicesProvider';
import { useAppStore } from '@/state/appStore';
import { useTheme } from '@/theme';

function Benefit({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: theme.space(3) }}>
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          backgroundColor: theme.color.pendingSoft,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={18} color={theme.color.onPending} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="bodyStrong">{title}</T>
        <T tone="muted">{body}</T>
      </View>
    </View>
  );
}

export default function PaywallScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { billing } = useServices();
  const plan = useAppStore((s) => s.plan);
  const setPlan = useAppStore((s) => s.setPlan);
  const { data: offer } = useQuery({ queryKey: ['offer', billing.provider], queryFn: () => billing.getOffer() });
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'buy' | 'restore') => {
    setBusy(kind);
    setError(null);
    try {
      const next = kind === 'buy' ? await billing.purchase() : await billing.restore();
      setPlan(next);
      if (next === 'pro') router.back();
      else if (kind === 'restore') setError('No active Pro subscription was found for this account.');
    } catch (e) {
      if (!(e instanceof BillingCancelled)) setError(e instanceof Error ? e.message : 'The purchase did not go through');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: theme.space(4), paddingTop: theme.space(2) }}>
        <IconButton icon="x" label="Close" onPress={() => router.back()} />
      </View>
      <ScrollView
        contentContainerStyle={{ padding: theme.space(6), gap: theme.space(6), maxWidth: 560, width: '100%', alignSelf: 'center' }}
      >
        <View style={{ gap: theme.space(2) }}>
          <T variant="display">Groundwork Pro</T>
          <T tone="muted">For technicians who document every job properly.</T>
        </View>

        <View style={{ gap: theme.space(5) }}>
          <Benefit
            icon="camera"
            title={`${PHOTO_LIMIT.pro} photos per job`}
            body={`Free allows ${PHOTO_LIMIT.free}. Large installs need the before, during and after.`}
          />
          <Benefit
            icon="file-text"
            title="AI job reports"
            body="A summary for the office and a message for the customer, written from the checklist, notes and photos."
          />
          <Benefit
            icon="shield"
            title="Checked on the server"
            body="Limits are enforced by the backend, so your plan follows you to any device."
          />
        </View>

        {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}

        {plan === 'pro' ? (
          <Banner tone="success" icon="check-circle" title="You have Pro" />
        ) : billing.canPurchase ? (
          <View style={{ gap: theme.space(3) }}>
            <View style={{ gap: 2 }}>
              <T variant="title">{offer?.priceLabel ?? ' '}</T>
              {offer?.trialLabel ? (
                <T tone="muted">{`${offer.trialLabel}, then billed monthly. Cancel any time in your store account.`}</T>
              ) : null}
            </View>
            <Button
              label={offer?.trialLabel ? 'Start free trial' : 'Subscribe'}
              icon="star"
              loading={busy === 'buy'}
              disabled={!!busy}
              onPress={() => run('buy')}
            />
            <Button
              label="Restore purchases"
              variant="ghost"
              loading={busy === 'restore'}
              disabled={!!busy}
              onPress={() => run('restore')}
            />
            {billing.provider === 'demo' ? (
              <T variant="small" tone="muted" style={{ textAlign: 'center' }}>
                Demo mode: no store is contacted and nothing is charged.
              </T>
            ) : null}
          </View>
        ) : (
          <Banner
            tone="info"
            icon="smartphone"
            title="Subscribe from the iOS or Android app"
            body="Your plan is shared across devices once you subscribe."
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
