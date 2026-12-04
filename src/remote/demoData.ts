import type { Job, JobKind } from '@/domain/types';

export const DEMO_ORG_ID = '00000000-0000-4000-8000-00000000a001';
export const DEMO_USER_ID = '00000000-0000-4000-8000-00000000b001';
export const DEMO_USER = { id: DEMO_USER_ID, name: 'Alex Rivera', email: 'alex@northline.example', company: 'Northline Installs' };

interface Seed {
  ref: string;
  kind: JobKind;
  customer: string;
  phone: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  start: string;
  minutes: number;
  items: string[];
  notes: string;
}

// Fictional customers and addresses, for the demo only.
const SEEDS: Seed[] = [
  {
    ref: 'NL-24817',
    kind: 'install',
    customer: 'Maya Chen',
    phone: '+15125550142',
    address: '418 Juniper Ridge Dr',
    city: 'Austin, TX 78745',
    lat: 30.2049,
    lng: -97.8011,
    start: '08:00',
    minutes: 120,
    items: ['Wall-mounted EV charger', '40 ft conduit kit'],
    notes: 'Garage code 4471. Panel is on the left wall behind the shelving.',
  },
  {
    ref: 'NL-24822',
    kind: 'drop_off',
    customer: 'Jordan Ellis',
    phone: '+15125550187',
    address: '1206 Cedar Bend Ln',
    city: 'Austin, TX 78758',
    lat: 30.3811,
    lng: -97.7142,
    start: '10:30',
    minutes: 15,
    items: ['Replacement inverter', 'Mounting bracket'],
    notes: 'Leave with front desk if Jordan is out. Signature still required.',
  },
  {
    ref: 'NL-24830',
    kind: 'repair',
    customer: 'Priya Natarajan',
    phone: '+15125550119',
    address: '77 Lakeshore Terrace, Unit 4B',
    city: 'Austin, TX 78741',
    lat: 30.2427,
    lng: -97.7298,
    start: '12:00',
    minutes: 90,
    items: ['Smart thermostat (warranty swap)'],
    notes: 'Unit 4B, buzz twice. Customer reports the thermostat reboots every hour.',
  },
  {
    ref: 'NL-24836',
    kind: 'install',
    customer: 'Harbor Coffee Co.',
    phone: '+15125550163',
    address: '2310 E Cesar Chavez St',
    city: 'Austin, TX 78702',
    lat: 30.2559,
    lng: -97.7178,
    start: '14:30',
    minutes: 180,
    items: ['Commercial water filtration unit', 'Pressure regulator', 'Install kit'],
    notes: 'Shop closes to the public at 3pm. Use the alley entrance.',
  },
  {
    ref: 'NL-24841',
    kind: 'drop_off',
    customer: 'Sam Okafor',
    phone: '+15125550198',
    address: '9012 Mesa Verde Cove',
    city: 'Austin, TX 78750',
    lat: 30.4402,
    lng: -97.7929,
    start: '17:30',
    minutes: 15,
    items: ['Battery backup module'],
    notes: '',
  },
];

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Five jobs for the given day. Ids are stable so a reload keeps the same jobs. */
export function demoJobs(day: string, now: string): Job[] {
  return SEEDS.map((s, index) => ({
    id: `00000000-0000-4000-9000-${day.replaceAll('-', '')}${String(index + 1).padStart(4, '0')}`,
    orgId: DEMO_ORG_ID,
    assigneeId: DEMO_USER_ID,
    day,
    position: index + 1,
    kind: s.kind,
    status: 'scheduled',
    version: 1,
    reference: s.ref,
    customerName: s.customer,
    customerPhone: s.phone,
    addressLine: s.address,
    city: s.city,
    latitude: s.lat,
    longitude: s.lng,
    windowStart: s.start,
    windowEnd: addMinutes(s.start, 60),
    durationMinutes: s.minutes,
    items: s.items,
    officeNotes: s.notes,
    failureReason: null,
    completedAt: null,
    updatedAt: now,
  }));
}
