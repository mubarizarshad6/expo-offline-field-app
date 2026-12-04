import { zodResolver } from '@hookform/resolvers/zod';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PhotoGrid } from '@/components/PhotoGrid';
import { Button, Card, T, tap } from '@/components/ui';
import { FAILURE_LABEL } from '@/domain/checklist';
import { failureSchema, type FailureForm } from '@/domain/proofSchema';
import { FAILURE_REASONS } from '@/domain/types';
import { Field, FormSection } from '@/features/proof/fields';
import { usePhotoCapture } from '@/features/proof/usePhotoCapture';
import { useJob, usePhotos } from '@/services/queries';
import { useServices } from '@/services/ServicesProvider';
import { useTheme } from '@/theme';

export default function FailScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const services = useServices();
  const { data: job } = useJob(id);
  const { data: photos = [] } = usePhotos(id);
  const capture = usePhotoCapture(id);
  const limit = services.photoLimit();

  const { control, handleSubmit, setValue, formState } = useForm<FailureForm>({
    resolver: zodResolver(failureSchema),
    defaultValues: { notes: '', photoIds: [] },
  });

  useEffect(() => {
    setValue(
      'photoIds',
      photos.map((p) => p.id),
    );
  }, [photos, setValue]);

  if (!job) return null;

  const submit = handleSubmit(async (values) => {
    await services.fail(job, { reason: values.reason, notes: values.notes.trim(), photoIds: values.photoIds });
    router.back();
  });

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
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
          <T tone="muted">The office will contact the customer to rebook.</T>
        </View>

        <FormSection title="What happened?" error={formState.errors.reason?.message}>
          <Controller
            control={control}
            name="reason"
            render={({ field }) => (
              <Card padded={false} style={{ overflow: 'hidden' }}>
                {FAILURE_REASONS.map((reason, i) => {
                  const selected = field.value === reason;
                  return (
                    <Pressable
                      key={reason}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        tap();
                        field.onChange(reason);
                      }}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: theme.space(3),
                        padding: theme.space(4),
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderColor: theme.color.border,
                        backgroundColor: pressed ? theme.color.surfaceSunken : 'transparent',
                      })}
                    >
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          borderWidth: selected ? 7 : 1.5,
                          borderColor: selected ? theme.color.primary : theme.color.textFaint,
                        }}
                      />
                      <T style={{ flex: 1 }}>{FAILURE_LABEL[reason]}</T>
                      {selected ? <Feather name="check" size={18} color={theme.color.text} /> : null}
                    </Pressable>
                  );
                })}
              </Card>
            )}
          />
        </FormSection>

        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <Field
              label="Notes"
              placeholder="What you saw, who you spoke to"
              multiline
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />

        <FormSection title="Photos" detail="Optional">
          <PhotoGrid
            photos={photos}
            limit={limit}
            busy={capture.busy}
            onAdd={capture.fromCamera}
            onRemove={(p) => services.removePhoto(p.id)}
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
        <View style={{ padding: theme.space(4), maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          <Button label="Mark as not completed" variant="danger" icon="x-circle" loading={formState.isSubmitting} onPress={submit} />
        </View>
      </SafeAreaView>
    </View>
  );
}
