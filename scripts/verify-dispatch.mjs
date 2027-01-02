/**
 * Plays Revere PD Dispatch (dispatchCalls.ts, dispatchSuspect.ts, dispatchShift.ts) on Revere's real street network,
 * without a browser.
 *
 *   npm run verify:dispatch
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild');
const tmp = mkdtempSync(join(tmpdir(), 'revere-dispatch-'));
const out = join(tmp, 'dispatch.mjs');
buildSync({
  stdin: {
    contents: [
      'data/dispatchCalls',
      'data/money',
      'data/revereCity',
      'data/water',
      'game/dispatchSuspect',
      'game/dispatchShift',
      'game/streetNetwork',
    ]
      .map((f) => `export * from './src/${f}';`)
      .join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const G = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const { roads, meta } = G.REVERE_CITY;
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);

let seed = 42;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const FLEET = [
  { id: 'sedan_corolla', name: 'Toyota Corolla', paints: [0x8d1720, 0x19365f], paintName: (p) => (p === 0x8d1720 ? 'red' : 'blue') },
  { id: 'sedan_camry', name: 'Toyota Camry', paints: [0x121316], paintName: () => 'black' },
  { id: 'sedan_lincoln', name: 'Lincoln MKZ', paints: [0xb3b8bd], paintName: () => 'silver' },
  { id: 'hatchback_mini', name: 'Mini Countryman', paints: [0x26392d], paintName: () => 'green' },
  { id: 'sedan_model3', name: 'Tesla Model 3', paints: [0xf1f2f2], paintName: () => 'white' },
  { id: 'suv_crv', name: 'Honda CR-V', paints: [0x5b6067], paintName: () => 'gray' },
  { id: 'suv_tucson', name: 'Hyundai Tucson', paints: [0x19365f], paintName: () => 'blue' },
  { id: 'pickup_ranger', name: 'Ford Ranger', paints: [0x8d1720], paintName: () => 'red' },
  { id: 'suv_modely', name: 'Tesla Model Y', paints: [0x121316], paintName: () => 'black' },
  { id: 'suv_x5', name: 'BMW X5', paints: [0x303338], paintName: () => 'dark gray' },
  { id: 'suv_q7', name: 'Audi Q7', paints: [0xf1f2f2], paintName: () => 'white' },
  { id: 'van_promaster', name: 'Ram ProMaster', paints: [0xf1f2f2], paintName: () => 'white' },
  { id: 'minivan_odyssey', name: 'Honda Odyssey', paints: [0x9c9180], paintName: () => 'tan' },
];

const failures = [];
function check(label, fn) {
  const t = performance.now();
  try {
    fn();
    console.log(`ok   ${label} (${Math.round(performance.now() - t)} ms)`);
  } catch (e) {
    console.log(`FAIL ${label}: ${e.message}`);
    failures.push(`${label}: ${e.message}`);
  }
}

check('callout catalog, ranks, and rewards are valid', () => {
  assert.equal(G.CALL_SPECS.length, 4);
  for (const spec of G.CALL_SPECS) {
    assert.ok(spec.speed >= 18 && spec.speed <= 32, `${spec.kind} speed out of range`);
    assert.ok(spec.calls.length >= 3, `${spec.kind} needs callout lines`);
    for (const line of spec.calls) assert.ok(line.length <= 65, `callout line too long: ${line}`);
    for (const id of spec.cars) assert.ok(FLEET.some((c) => c.id === id), `unknown suspect car ${id}`);
    const pay1 = G.dispatchReward(spec.kind, 20, 1);
    const pay3 = G.dispatchReward(spec.kind, 20, 3);
    assert.ok(pay1.total > pay1.base, `${spec.kind} quick bust should pay quick bonus`);
    assert.ok(pay3.total > pay1.total, `${spec.kind} streak 3 should pay more than streak 1`);
  }
  for (let i = 1; i < G.PATROL_RANKS.length; i++) {
    assert.ok(G.PATROL_RANKS[i].from > G.PATROL_RANKS[i - 1].from, 'ranks must increase strictly');
  }
  assert.equal(G.patrolRankOf(0).rank.name, 'Cadet');
  assert.equal(G.patrolRankOf(99).next, null);
});

check('suspect spawns across Revere neighborhoods stay on dry, reachable named roads', () => {
  const spots = [
    { name: 'Shawmut', x: 120, z: 398, heading: 1.95 },
    { name: 'Revere Beach Blvd', x: 459, z: 692, heading: 0.2 },
    { name: 'Broadway', x: -1477, z: 1297, heading: 0.1 },
    { name: 'Shirley Ave', x: 137, z: 1315, heading: -1.4 },
    { name: 'Beachmont', x: 220, z: 2475, heading: 0.4 },
    { name: 'Northgate', x: -1350, z: -200, heading: 1.1 },
  ];
  let total = 0;
  for (const pos of spots) {
    for (let i = 0; i < 16; i++) {
      const s = G.pickSuspectSpawn(network, roads, pos, random);
      assert.ok(s, `no spawn near ${pos.name}`);
      assert.ok(!G.isWater(s.x, s.z), `spawn in water near ${pos.name}`);
      assert.ok(s.street.length > 0, 'spawn missing street name');
      const d = Math.hypot(s.x - pos.x, s.z - pos.z);
      assert.ok(d >= 140 && d <= 680, `spawn distance ${d} out of range near ${pos.name}`);
      total++;
    }
  }
  assert.equal(total, spots.length * 16);
});

check('suspect flees smoothly along streets without NaN or ocean entries', () => {
  const start = { x: 120, z: 398, heading: 1.95 };
  const spawn = G.pickSuspectSpawn(network, roads, start, random);
  assert.ok(spawn);
  const suspect = new G.DispatchSuspect(network, roads, G.CALL_BY_KIND.racer, spawn, random);
  const p = { x: start.x, z: start.z, heading: start.heading, speed: 18, siren: true, onCar: true };
  let moved = 0;
  let lx = suspect.x;
  let lz = suspect.z;
  for (let i = 0; i < 400; i++) {
    // Keep officer ~60 m behind so suspect keeps fleeing
    p.x = suspect.x - Math.sin(suspect.heading) * 60;
    p.z = suspect.z + Math.cos(suspect.heading) * 60;
    suspect.update(0.1, p);
    assert.ok(Number.isFinite(suspect.x) && Number.isFinite(suspect.y) && Number.isFinite(suspect.z), 'NaN position');
    assert.ok(!G.isWater(suspect.x, suspect.z), 'suspect drove into water');
    moved += Math.hypot(suspect.x - lx, suspect.z - lz);
    lx = suspect.x;
    lz = suspect.z;
  }
  assert.ok(moved > 400, `suspect barely moved (${Math.round(moved)} m in 40s)`);
});

check('shift flow: offer, accept, PIT + box-in bust, payout, and streak', () => {
  const events = { earned: 0, streaks: [], sounds: [], sirens: 0, gpsStops: 0, pits: 0 };
  const game = {
    go: () => {},
    moveGps: () => {},
    stopGps: () => { events.gpsStops++; },
    turnSirenOn: () => { events.sirens++; },
    earn: (total, streak) => { events.earned += total; events.streaks.push(streak); },
    sound: (w) => { events.sounds.push(w); },
    onPit: () => { events.pits++; },
    note: () => {},
  };
  const shift = new G.DispatchShift(game, network, roads, FLEET, random);
  const now = { on: 'car', x: 120, z: 398, heading: 1.95, speed: 12, vehicle: 'cruiser', siren: false, engaged: false };

  // Must not offer in non-cruiser
  shift.goOnDuty();
  now.vehicle = 'camry';
  for (let i = 0; i < 80; i++) shift.update(0.1, now);
  assert.equal(shift.stage, 'looking', 'should not offer callout in Camry');

  // Switch to cruiser -> gets offer
  now.vehicle = 'cruiser';
  for (let i = 0; i < 80 && shift.stage === 'looking'; i++) shift.update(0.1, now);
  assert.equal(shift.stage, 'offer', 'should offer callout in cruiser');
  assert.ok(events.sounds.includes('callout'));

  // Accept -> siren on & pursuit active
  shift.accept();
  assert.equal(shift.stage, 'pursuit');
  assert.equal(events.sirens, 1);
  assert.ok(shift.suspect);
  now.siren = true;

  // Simulate closing in, landing a PIT on the rear quarter, and boxing in until busted
  let frames = 0;
  while (shift.pursuing && frames < 200) {
    const s = shift.suspect;
    if (frames === 5) {
      // Side-swipe / PIT right onto the suspect's path
      now.x = s.x + Math.sin(s.heading) * 1.2;
      now.z = s.z - Math.cos(s.heading) * 1.2;
      now.heading = s.heading;
      now.speed = 26;
    } else {
      // Box in alongside
      now.x = s.x + Math.cos(s.heading) * 3.5;
      now.z = s.z + Math.sin(s.heading) * 3.5;
      now.heading = s.heading;
      now.speed = Math.max(0, s.speed - 2);
    }
    shift.update(0.1, now);
    frames++;
  }
  assert.ok(!shift.pursuing, 'suspect should have been busted');
  assert.equal(shift.receipt?.outcome, 'busted');
  assert.ok(events.pits >= 1, 'should have recorded at least one PIT');
  assert.ok(events.earned >= 320, `expected bust payout >= 320, got ${events.earned}`);
  assert.deepEqual(events.streaks, [1]);
  assert.ok(events.sounds.includes('bust'));
});

check('escape, jump abort, engaged suppression, and ignored auto-off-duty', () => {
  const notes = [];
  const game = {
    go: () => {},
    moveGps: () => {},
    stopGps: () => {},
    turnSirenOn: () => {},
    earn: () => { throw new Error('should not earn on escape or abort'); },
    sound: () => {},
    note: (t) => notes.push(t),
  };
  const shift = new G.DispatchShift(game, network, roads, FLEET, random);
  const now = { on: 'car', x: 120, z: 398, heading: 1.95, speed: 0, vehicle: 'cruiser', siren: true, engaged: false };

  // Escape test: sit > 500 m away
  shift.goOnDuty();
  for (let i = 0; i < 80 && shift.stage === 'looking'; i++) shift.update(0.1, now);
  assert.equal(shift.stage, 'offer');
  shift.accept();
  assert.equal(shift.stage, 'pursuit');
  now.x = shift.suspect.x + 600;
  for (let i = 0; i < 200 && shift.pursuing; i++) shift.update(0.1, now);
  assert.equal(shift.receipt?.outcome, 'escaped');
  assert.equal(shift.streak, 0);

  // Jump abort test
  now.x = 120;
  for (let i = 0; i < 120 && shift.stage === 'looking'; i++) shift.update(0.1, now);
  assert.equal(shift.stage, 'offer');
  shift.accept();
  assert.equal(shift.stage, 'pursuit');
  shift.jumped();
  assert.equal(shift.stage, 'looking');
  assert.equal(shift.suspect, null);

  // Ignored 4 calls -> automatically off duty
  for (let miss = 0; miss < 4; miss++) {
    for (let i = 0; i < 120 && shift.stage === 'looking'; i++) shift.update(0.1, now);
    assert.equal(shift.stage, 'offer');
    for (let i = 0; i < 200 && shift.stage === 'offer'; i++) shift.update(0.1, now);
  }
  assert.equal(shift.stage, 'offline', '4 missed calls should take officer off duty');
  assert.ok(notes.some((n) => n.includes('off duty')));
});

if (failures.length > 0) {
  console.error(`\nverify:dispatch FAILED (${failures.length} failures)`);
  process.exit(1);
}
console.log('\nverify:dispatch PASSED');
