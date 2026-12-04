import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, Icon, T } from '@/components/ui';
import type { Job, JobReport } from '@/domain/types';
import { useReport } from '@/services/queries';
import { useServices } from '@/services/ServicesProvider';
import { useAppStore } from '@/state/appStore';
import { useTheme } from '@/theme';

function ReportBody({ report }: { report: JobReport }) {
  const theme = useTheme();
  const list = (items: string[]) =>
    items.map((item) => (
      <View key={item} style={{ flexDirection: 'row', gap: theme.space(2) }}>
        <T tone="muted">-</T>
        <T style={{ flex: 1 }}>{item}</T>
      </View>
    ));
  return (
    <View style={{ gap: theme.space(3) }}>
      <T>{report.summary}</T>
      <View style={{ gap: 4 }}>
        <T variant="bodyStrong">Work performed</T>
        {list(report.workPerformed)}
      </View>
      <View style={{ gap: 4 }}>
        <T variant="bodyStrong">Follow-ups</T>
        {report.followUps.length ? list(report.followUps) : <T tone="muted">None</T>}
      </View>
      <View style={{ gap: 4, backgroundColor: theme.color.surfaceSunken, borderRadius: theme.radius.md, padding: theme.space(3) }}>
        <T variant="bodyStrong">Message for the customer</T>
        <T selectable>{report.customerMessage}</T>
      </View>
      <T variant="caption" tone="faint">
        {report.source === 'demo'
          ? 'Demo report, written from a template. Connect a model to generate real ones.'
          : 'Written by AI from the job record. Check it before sending.'}
      </T>
    </View>
  );
}

/** AI job report: Pro only, generated on the server once the job has synced. */
export function ReportSection({ job, synced }: { job: Job; synced: boolean }) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const plan = useAppStore((s) => s.plan);
  const { data: report } = useReport(job.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      await services.generateReport(job.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The report could not be generated');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: theme.space(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(2) }}>
        <Icon name="file-text" />
        <T variant="heading" style={{ flex: 1 }}>
          Job report
        </T>
        {plan === 'pro' ? (
          <T variant="caption" tone="muted">
            Pro
          </T>
        ) : null}
      </View>

      {report ? (
        <ReportBody report={report} />
      ) : plan !== 'pro' ? (
        <>
          <T tone="muted">
            Turn the checklist, notes and photos into a summary for the office and a ready-to-send message for the customer.
          </T>
          <Button label="See Pro" variant="secondary" icon="star" onPress={() => router.push('/paywall')} />
        </>
      ) : !synced ? (
        <T tone="muted">Available once this job has synced. Reports are written on the server from the record the office sees.</T>
      ) : (
        <>
          <T tone="muted">A summary for the office and a message for the customer, written from the job record.</T>
          {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}
          <Button label={busy ? 'Writing report' : 'Write report'} icon="zap" loading={busy} onPress={generate} />
        </>
      )}
    </Card>
  );
}
