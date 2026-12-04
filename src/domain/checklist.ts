import type { FailureReason, JobKind } from './types';

export interface ChecklistQuestion {
  id: string;
  label: string;
}

const COMMON: ChecklistQuestion[] = [
  { id: 'site_left_clean', label: 'Work area left clean and safe' },
  { id: 'customer_walkthrough', label: 'Customer shown how everything works' },
];

export const CHECKLISTS: Record<JobKind, ChecklistQuestion[]> = {
  drop_off: [{ id: 'items_undamaged', label: 'All items delivered undamaged' }, ...COMMON],
  install: [
    { id: 'items_undamaged', label: 'All items delivered undamaged' },
    { id: 'install_tested', label: 'Installation tested and working' },
    ...COMMON,
  ],
  repair: [
    { id: 'fault_resolved', label: 'Reported fault resolved' },
    { id: 'install_tested', label: 'Unit tested after repair' },
    ...COMMON,
  ],
};

export const KIND_LABEL: Record<JobKind, string> = {
  drop_off: 'Drop-off',
  install: 'Install',
  repair: 'Repair',
};

export const FAILURE_LABEL: Record<FailureReason, string> = {
  customer_not_home: 'Customer not home',
  site_not_ready: 'Site not ready',
  access_issue: 'Access issue',
  parts_missing: 'Parts missing',
  unsafe_conditions: 'Unsafe conditions',
};

/** Photo allowance per job on each plan. Enforced in the app and in apply_mutation. */
export const PHOTO_LIMIT = { free: 4, pro: 20 } as const;
export const MIN_COMPLETION_PHOTOS = 1;
