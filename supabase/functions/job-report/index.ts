import { createClient } from 'npm:@supabase/supabase-js@2';

import { providerFromEnv } from '../_shared/providers.ts';
import { createHandler, type FinalEvent, type ReportJob } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const userClient = (token: string) =>
  createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });

Deno.serve(
  createHandler({
    provider: providerFromEnv((k) => Deno.env.get(k)),
    now: () => new Date(),
    log: (message, data) => console.log(JSON.stringify({ message, ...data })),

    async authenticate(token) {
      const { data } = await service.auth.getUser(token);
      return data.user?.id ?? null;
    },

    // Read with the caller's JWT so Row Level Security decides what they can see.
    async loadJob(token, jobId) {
      const db = userClient(token);
      const { data: row } = await db.from('jobs').select('*').eq('id', jobId).maybeSingle();
      if (!row) return null;
      const { data: events } = await db
        .from('job_events')
        .select('type, payload, occurred_at')
        .eq('job_id', jobId)
        .in('type', ['complete', 'fail'])
        .order('occurred_at', { ascending: false })
        .limit(1);
      const last = events?.[0];
      const job: ReportJob = {
        id: row.id,
        orgId: row.org_id,
        reference: row.reference,
        kind: row.kind,
        status: row.status,
        customerName: row.customer_name,
        addressLine: row.address_line,
        items: row.items ?? [],
        officeNotes: row.office_notes ?? '',
      };
      const event: FinalEvent | null = last ? { type: last.type, payload: last.payload ?? {}, occurredAt: last.occurred_at } : null;
      return { job, event };
    },

    async isPro(userId) {
      const { data } = await service.rpc('gw_is_pro', { p_user: userId });
      return data === true;
    },

    async consumeQuota(userId) {
      const { data, error } = await service.rpc('consume_report_quota', { p_user: userId });
      if (error) throw error;
      return data === true;
    },

    async refundQuota(userId) {
      await service.rpc('refund_report_quota', { p_user: userId });
    },

    async saveReport({ job, report, model, inputTokens, outputTokens, userId }) {
      const { error } = await service.from('job_reports').upsert({
        job_id: job.id,
        org_id: job.orgId,
        report,
        model,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        created_by: userId,
      });
      if (error) throw error;
    },
  }),
);
