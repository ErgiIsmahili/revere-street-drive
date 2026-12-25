/**
 * Builds the bicycle, public/models/garage/bicycle.glb:
 *
 *   node scripts/models/bicycle.mjs [--draft]
 *
 * A classic beach cruiser, made from its measurements in bicycle/plan.mjs. The layout is the one described at
 * the top of src/game/garageCars.ts. On top of that `cog` turns with the cranks, 44 : 18 as fast, the shape key of
 * `chain` moves every link to the place of the next one, and `stand` turns around its X axis by `down` to be on the
 * road. --draft leaves out the slow shading.
 */
import * as THREE from 'three';
import { fileURLToPath } from 'node:url';
import { ARM_X, BRACKET, CRANK, FRONT_AXLE, PEDAL_X, REAR_AXLE, SADDLE, STEER_FORWARD, STEER_UP, onAxis } from './bicycle/plan.mjs';
import { join, v } from './bicycle/shapes.mjs';
import { bracket, chain, cog, crank, guard, pedal } from './bicycle/drive.mjs';
import { frame, stand } from './bicycle/frame.mjs';
import { BACK, front, GRIP } from './bicycle/front.mjs';
import { saddle } from './bicycle/saddle.mjs';
import { frontWheel, nuts, rearWheel } from './bicycle/wheels.mjs';
import { shade } from './bicycle/shade.mjs';
import { writeGlb } from './bicycle/glb.mjs';

const FILE = fileURLToPath(new URL('../../public/models/garage/bicycle.glb', import.meta.url));
const draft = process.argv.includes('--draft');

/** What each finish looks like. `material` ones are drawn by the game's own paint and lights. */
const finishes = {
  paint: { material: 'paint' },
  head: { material: 'head' },
  tail: { material: 'tail' },
  chrome: { color: '#dfe3e6', metal: 1, rough: 0.13 },
  steel: { color: '#a9adb1', metal: 1, rough: 0.36 },
  spoke: { color: '#a9adb1', metal: 1, rough: 0.3, thin: true },
  chain: { color: '#8a857d', metal: 1, rough: 0.42 },
  brass: { color: '#d9ab58', metal: 1, rough: 0.24 },
  copper: { color: '#c67a4c', metal: 1, rough: 0.3 },
  cream: { color: '#efe4c8', metal: 0, rough: 0.3 },
  wall: { color: '#e6dcc3', metal: 0, rough: 0.72 },
  rubber: { color: '#232324', metal: 0, rough: 0.84 },
  black: { color: '#1b1c1e', metal: 0, rough: 0.46 },
  leather: { color: '#844a26', metal: 0, rough: 0.46 },
  edge: { color: '#5f3219', metal: 0, rough: 0.6 },
  thread: { color: '#e2cfa4', metal: 0, rough: 0.8 },
  wood: { color: '#b07d45', metal: 0, rough: 0.42 },
  amber: { color: '#ff8c14', metal: 0, rough: 0.16 },
};

const at = (p) => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
const across = v(1, 0, 0);
/** The steering axis, in the middle of the head tube: Y up along it, Z toward the rider. */
const steer = new THREE.Matrix4().makeBasis(across, STEER_UP, STEER_FORWARD.clone().negate()).setPosition(onAxis(0.476));

const body = join(frame(), guard(), saddle(), bracket(), join(nuts(0.0637)).shift(0, REAR_AXLE.y, REAR_AXLE.z));
const steering = join(front(), join(nuts(0.055)).shift(0, FRONT_AXLE.y, FRONT_AXLE.z));
const [solidF, spokesF] = frontWheel();
const [solidR, spokesR] = rearWheel();
const links = chain();
const cranks = crank();
const pedalAt = (side) => v(side * ARM_X, BRACKET.y, BRACKET.z - side * CRANK);
const pedals = [1, -1].map((side) => pedal(side));
const sprocket = cog();
const { shape: leg, hinge, down } = stand();

if (!draft) {
  // Metal mostly shows what it mirrors, so it takes less shade
  const depth = (finish) => (finishes[finish].metal ? 0.42 : 0.72);
  const inPlace = (shape, axle) => shape.copy().shift(0, axle.y, axle.z);
  const still = [body, steering];
  shade([body], [...still, inPlace(solidF, FRONT_AXLE), inPlace(solidR, REAR_AXLE)], depth);
  shade([steering], still, depth);
  for (const part of [links.shape, leg]) shade([part], [part, body], depth);
  for (const part of [solidF, solidR, cranks, sprocket, ...pedals]) shade([part], [part], depth);
}
const wheelF = join(solidF, spokesF);
const wheelR = join(solidR, spokesR);

const parts = [
  { name: 'body', matrix: new THREE.Matrix4(), shape: body },
  { name: 'steer', matrix: steer, shape: steering },
  { name: 'wheel_f', parent: 'steer', matrix: at(FRONT_AXLE), shape: wheelF.shift(0, FRONT_AXLE.y, FRONT_AXLE.z) },
  { name: 'wheel_r', matrix: at(REAR_AXLE), shape: wheelR.shift(0, REAR_AXLE.y, REAR_AXLE.z) },
  { name: 'crank', matrix: at(BRACKET), shape: cranks.shift(0, BRACKET.y, BRACKET.z) },
  { name: 'pedal_l', parent: 'crank', matrix: at(pedalAt(-1)), shape: pedals[1].shift(...pedalAt(-1).toArray()) },
  { name: 'pedal_r', parent: 'crank', matrix: at(pedalAt(1)), shape: pedals[0].shift(...pedalAt(1).toArray()) },
  { name: 'cog', matrix: at(REAR_AXLE), shape: sprocket.shift(0, REAR_AXLE.y, REAR_AXLE.z) },
  { name: 'chain', matrix: at(BRACKET), shape: links.shape, slide: links.slide },
  { name: 'stand_hinge', matrix: hinge },
  { name: 'stand', parent: 'stand_hinge', matrix: hinge, shape: leg, extras: { down } },
];
const foot = (side) => pedalAt(side).setX(side * PEDAL_X).add(v(0, 0.013, 0));
/** Hands hold on along X, thumbs forward. */
const held = (p, back) => {
  const side = v(0, 0, 0).crossVectors(back, v(0, 1, 0)).normalize();
  return new THREE.Matrix4().makeBasis(back.clone().negate(), v(0, 0, 0).crossVectors(side, back), side.negate()).setPosition(p);
};
const empties = [
  { name: 'seat_0', parent: 'body', matrix: at(SADDLE.clone().add(v(0, 0.09, 0))) },
  { name: 'grip_l', parent: 'steer', matrix: held(v(-GRIP.x, GRIP.y, GRIP.z), v(-BACK.x, BACK.y, BACK.z)) },
  { name: 'grip_r', parent: 'steer', matrix: held(GRIP, BACK) },
  { name: 'foot_l', parent: 'pedal_l', matrix: at(foot(-1)) },
  { name: 'foot_r', parent: 'pedal_r', matrix: at(foot(1)) },
];

const bytes = writeGlb(FILE, {
  parts,
  empties,
  finishes,
  materials: [
    { name: 'paint', color: '#18a39b', rough: 0.25 },
    { name: 'head', color: '#fff8e6', rough: 0.1 },
    { name: 'tail', color: '#a80a12', rough: 0.12 },
  ],
  about: { title: 'Beach cruiser', author: 'Made for Revere Street Drive', license: 'Same as the game' },
});
const triangles = parts.reduce((n, p) => n + (p.shape?.faces.length ?? 0), 0);
console.log(`${FILE}: ${(bytes / 1024).toFixed(0)} kB, ${triangles} triangles`);
