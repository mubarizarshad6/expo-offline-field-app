import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PhotoGrid } from '@/components/PhotoGrid';
import { SignaturePad } from '@/components/SignaturePad';
import { Banner, Button, Card, T } from '@/components/ui';
import { CHECKLISTS, PHOTO_LIMIT } from '@/domain/checklist';
import { completionSchema, type CompletionForm } from '@/domain/proofSchema';
import { Field, FormSection } from '@/features/proof/fields';
import { usePhotoCapture } from '@/features/proof/usePhotoCapture';
import { YesNo } from '@/features/proof/YesNo';
import { useJob, usePhotos } from '@/services/queries';
import { useServices } from '@/services/ServicesProvider';
import { useAppStore } from '@/state/appStore';
import { useTheme } from '@/theme';

export default function CompleteScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const services = useServices();
  const plan = useAppStore((s) => s.plan);
  const { data: job } = useJob(id);
  const { data: photos = [] } = usePhotos(id);
  const capture = usePhotoCapture(id);
  const limit = services.photoLimit();

  const schema = useMemo(() => completionSchema(job?.kind ?? 'install', limit), [job?.kind, limit]);
  const form = useForm<CompletionForm>({
    resolver: zodResolver(schema),
    defaultValues: { answers: {}, notes: '', signedBy: job?.customerName ?? '', signaturePath: '', photoIds: [] },
  });
  const { control, handleSubmit, setValue, formState } = form;

  useEffect(() => {
    setValue(
      'photoIds',
      photos.map((p) => p.id),
      { shouldValidate: formState.isSubmitted },
    );
  }, [photos, setValue, formState.isSubmitted]);

  useEffect(() => {
    if (job && !form.getValues('signedBy')) setValue('signedBy', job.customerName);
  }, [job, form, setValue]);

  if (!job) return null;
  const questions = CHECKLISTS[job.kind];

  const submit = handleSubmit(async (values) => {
    await services.complete(job, {
      answers: questions.map((q) => ({ questionId: q.id, answer: values.answers[q.id] === true })),
      notes: values.notes.trim(),
      signedBy: values.signedBy.trim(),
      signaturePath: values.signaturePath,
      photoIds: values.photoIds,
    });
    router.back();
  });

  const errors = formState.errors;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: theme.space(5),
          gap: theme.space(6),
          paddingBottom: theme.space(32),
          maxWidth: 640,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <View style={{ gap: 2 }}>
          <T variant="title">{job.customerName}</T>
          <T tone="muted">{`${job.reference}, ${job.addressLine}`}</T>
        </View>

        <FormSection title="Checklist" error={(errors.answers as { message?: string } | undefined)?.message}>
          <Card padded={false} style={{ paddingHorizontal: theme.space(4), paddingVertical: theme.space(1) }}>
            <Controller
              control={control}
              name="answers"
              render={({ field }) => (
                <>
                  {questions.map((q, i) => (
                    <View key={q.id} style={{ borderTopWidth: i === 0 ? 0 : 1, borderColor: theme.color.border }}>
                      <YesNo label={q.label} value={field.value[q.id]} onChange={(v) => field.onChange({ ...field.value, [q.id]: v })} />
                    </View>
                  ))}
                </>
              )}
            />
          </Card>
        </FormSection>

        <FormSection title="Photos" detail={`${photos.length} of ${limit}`} error={errors.photoIds?.message}>
          <PhotoGrid
            photos={photos}
            limit={limit}
            busy={capture.busy}
            onAdd={capture.fromCamera}
            onRemove={(p) => services.removePhoto(p.id)}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.space(2) }}>
            {Platform.OS !== 'web' ? (
              <Pressable accessibilityRole="button" onPress={capture.fromLibrary} hitSlop={8}>
                <T variant="bodyStrong" tone="muted" style={{ textDecorationLine: 'underline' }}>
                  Choose from library
                </T>
              </Pressable>
            ) : null}
            {plan === 'free' && photos.length >= PHOTO_LIMIT.free ? (
              <Pressable accessibilityRole="button" onPress={() => router.push('/paywall')} hitSlop={8}>
                <T variant="bodyStrong" tone="info">{`Need more? Pro allows ${PHOTO_LIMIT.pro}`}</T>
              </Pressable>
            ) : null}
          </View>
        </FormSection>

        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <Field
              label="Notes for the office"
              placeholder="Anything the office should know"
              multiline
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              error={errors.notes?.message}
            />
          )}
        />

        <FormSection title="Customer signature">
          <Controller
            control={control}
            name="signedBy"
            render={({ field }) => (
              <Field
                label="Name of the person signing"
                autoCapitalize="words"
                autoComplete="name"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={errors.signedBy?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="signaturePath"
            render={({ field }) => <SignaturePad value={field.value} onChange={field.onChange} error={errors.signaturePath?.message} />}
          />
        </FormSection>
      </ScrollView>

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
          {formState.isSubmitted && !formState.isValid ? (
            <Banner tone="danger" icon="alert-circle" title="Some details are missing" body="Check the highlighted sections above." />
          ) : null}
          <Button label="Complete job" icon="check" loading={formState.isSubmitting} onPress={submit} />
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
