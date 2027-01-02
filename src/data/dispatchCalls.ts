import { MONEY } from './money';

/**
 * Revere PD Dispatch callouts, ranks, suspect vehicles and radio chatter.
 * Plain data (no three.js or DOM), checked by `npm run verify:dispatch`.
 */

export type CallKind = 'speeder' | 'reckless' | 'hitrun' | 'racer';

export interface CallSpec {
  kind: CallKind;
  /** Radio code shown on the card. */
  code: string;
  title: string;
  /** Suspect cruising flee speed (m/s) on straightaways. */
  speed: number;
  /** How eagerly the suspect takes side turns to shake the cruiser (0..1). */
  evasive: number;
  /** Seconds before a fast stop earns the full quick-bust bonus. */
  quickSec: number;
  /** Suspect street car ids from NPC_CAR_FLEET that fit this callout. */
  cars: readonly string[];
  /** Short radio callouts when offered (under 60 chars). */
  calls: readonly string[];
}

export const CALL_SPECS: readonly CallSpec[] = [
  {
    kind: 'speeder',
    code: '10-31',
    title: 'Excessive Speed',
    speed: 20.5,
    evasive: 0.35,
    quickSec: 42,
    cars: ['sedan_corolla', 'sedan_camry', 'sedan_lincoln', 'hatchback_mini', 'sedan_model3'],
    calls: [
      'Clocked 30 over the limit. Lights and sirens.',
      'Blowing past traffic, no sign of slowing.',
      'Radar caught them flying down the corridor.',
      'Speeding through the lights, move to intercept.',
    ],
  },
  {
    kind: 'reckless',
    code: '10-54',
    title: 'Reckless Driver',
    speed: 23,
    evasive: 0.65,
    quickSec: 45,
    cars: ['suv_crv', 'suv_tucson', 'pickup_ranger', 'suv_modely', 'suv_x5'],
    calls: [
      'Weaving across lanes, running stop signs.',
      'Cutting off commuters and jumping curbs.',
      'Multiple 911 calls on erratic driving.',
      'Swerving through traffic, get them boxed in.',
    ],
  },
  {
    kind: 'hitrun',
    code: '10-50',
    title: 'Hit & Run',
    speed: 22,
    evasive: 0.85,
    quickSec: 48,
    cars: ['van_promaster', 'minivan_odyssey', 'pickup_ranger', 'suv_q7', 'sedan_camry'],
    calls: [
      'Fled a fender bender, ducking onto side streets.',
      'Clipped a parked car and took off fast.',
      'Left the scene without stopping. Track them down.',
      'Witnesses gave a plate match, heading away.',
    ],
  },
  {
    kind: 'racer',
    code: '10-80',
    title: 'Street Racer',
    speed: 27.5,
    evasive: 0.55,
    quickSec: 50,
    cars: ['sedan_model3', 'suv_x5', 'suv_q7', 'sedan_lincoln', 'hatchback_mini'],
    calls: [
      'High-speed runner refusing to pull over.',
      'Redlining down the straightaway, Code 3 response.',
      'Fleeing unit at high speed — use your boost.',
      'Heavy throttle through town, stop them before Route 1.',
    ],
  },
];

export const CALL_BY_KIND: Readonly<Record<CallKind, CallSpec>> = Object.fromEntries(
  CALL_SPECS.map((c) => [c.kind, c])
) as Readonly<Record<CallKind, CallSpec>>;

/** Patrol rank ladder earned by lifetime busts. */
export interface PatrolRank {
  name: string;
  from: number;
  color: string;
}

export const PATROL_RANKS: readonly PatrolRank[] = [
  { name: 'Cadet', from: 0, color: '#94a3b8' },
  { name: 'Patrol Officer', from: 3, color: '#60a5fa' },
  { name: 'Traffic Unit', from: 8, color: '#38bdf8' },
  { name: 'Highway Interceptor', from: 16, color: '#818cf8' },
  { name: 'Detective', from: 28, color: '#f59e0b' },
  { name: 'Sergeant', from: 45, color: '#fb923c' },
  { name: 'Chief of 02151', from: 70, color: '#facc15' },
];

export function patrolRankOf(busts: number): { rank: PatrolRank; next: PatrolRank | null; index: number } {
  let index = 0;
  for (let i = 0; i < PATROL_RANKS.length; i++) {
    if (busts >= PATROL_RANKS[i].from) index = i;
  }
  return { rank: PATROL_RANKS[index], next: PATROL_RANKS[index + 1] ?? null, index };
}

/** Short radio lines triggered during a chase. */
export const RADIO_LINES = {
  accepted: [
    'Copy that, unit responding Code 3.',
    'Unit 02151 en route. Keep eyes on the suspect.',
    '10-4, sirens up. Intercept and bring them to a stop.',
  ],
  pit: [
    'Clean contact! Stay on their bumper.',
    'Good PIT maneuver — box them in now!',
    'Suspect rattled! Keep the pressure on.',
  ],
  boxing: [
    'Right on their tail — hold steady for the stop.',
    'They have nowhere to go, keep pinning them.',
    'Slowing down — stay close to complete the bust.',
  ],
  busted: [
    '10-4, suspect in custody. Nice work, officer.',
    'Vehicle stopped and secured. Revere PD clears the call.',
    'Suspect boxed in and cited. Good hustle out there.',
  ],
  escaped: [
    'Suspect slipped into traffic. Return to patrol.',
    'Visual lost — calling off the pursuit.',
    'They got away this time. Stay sharp for the next call.',
  ],
} as const;

/** Computes base pay + quick-bust bonus + shift streak bonus (whole dollars). */
export function dispatchReward(kind: CallKind, elapsedSec: number, streak: number): { base: number; quick: number; streakBonus: number; total: number } {
  const spec = CALL_BY_KIND[kind];
  const base = MONEY.dispatch.base[kind];
  const quickFrac = elapsedSec <= spec.quickSec ? Math.max(0.25, 1 - elapsedSec / (spec.quickSec * 1.45)) : 0;
  const quick = Math.round(base * MONEY.dispatch.quickBonus * quickFrac);
  const streakMult = Math.min(MONEY.dispatch.maxStreakBonus, Math.max(0, streak - 1) * MONEY.dispatch.streakStep);
  const streakBonus = Math.round(base * streakMult);
  return { base, quick, streakBonus, total: base + quick + streakBonus };
}
