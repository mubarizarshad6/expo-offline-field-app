import { z } from 'zod';

import { CHECKLISTS, MIN_COMPLETION_PHOTOS } from './checklist';
import { FAILURE_REASONS, type JobKind } from './types';

/** Validation for the proof-of-completion form. Built per job kind so every question must be answered. */
export function completionSchema(kind: JobKind, photoLimit: number) {
  const questions = CHECKLISTS[kind];
  return z.object({
    answers: z
      .record(z.string(), z.boolean().nullable())
      .refine((value) => questions.every((q) => typeof value[q.id] === 'boolean'), {
        message: 'Answer every checklist question',
      }),
    notes: z.string().trim().max(2000, 'Keep notes under 2,000 characters'),
    signedBy: z.string().trim().min(2, 'Enter the name of the person signing').max(80),
    signaturePath: z.string().min(10, 'Ask the customer to sign'),
    photoIds: z
      .array(z.string())
      .min(MIN_COMPLETION_PHOTOS, 'Add at least one photo')
      .max(photoLimit, `Your plan allows ${photoLimit} photos per job`),
  });
}

export type CompletionForm = z.infer<ReturnType<typeof completionSchema>>;

export const failureSchema = z.object({
  reason: z.enum(FAILURE_REASONS, { message: 'Choose a reason' }),
  notes: z.string().trim().max(2000),
  photoIds: z.array(z.string()).max(20),
});

export type FailureForm = z.infer<typeof failureSchema>;
