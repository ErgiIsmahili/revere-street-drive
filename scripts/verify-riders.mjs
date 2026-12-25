/**
 * Sits everybody a player can be in every seat of every vehicle and drives them around, without a browser.
 *
 *   npm run verify:riders              add -- --list to see the tightest fit in each seat
 *
 * Fails when a head goes through the roof, an elbow through a door or a leg through the steering wheel, when a
 * hand or foot misses what it holds, or when a joint jumps from one frame to the next.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-riders-'));
const out = join(tmp, 'riders.mjs');
buildSync({
  stdin: {
    contents: `export * as THREE from 'three'; export * from './src/game/sitting'; export * from './src/game/posture'; export * from './src/game/places'; export { CHARACTERS } from './src/game/looks'; export * from './src/data/seats'; export { VEHICLES } from './src/data/vehicles';`,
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
const { THREE, Joint } = G;
const list = process.argv.includes('--list');
const DT = 1 / 60;

/** The joints and the points of somebody's model, read straight from its file. */
function loadPerson(id) {
  const file = readFileSync(join(root, `public/models/people/${id}.glb`));
  const length = file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + length));
  const size = new THREE.Box3();
  const build = (i) => {
    const node = gltf.nodes[i];
    const obj = node.mesh === undefined ? new THREE.Object3D() : skinOf(node);
    obj.name = node.name ?? '';
    if (node.translation) obj.position.fromArray(node.translation);
    if (node.rotation) obj.quaternion.fromArray(node.rotation);
    if (node.scale) obj.scale.fromArray(node.scale);
    for (const child of node.children ?? []) obj.add(build(child));
    return obj;
  };
  const skinOf = (node) => {
    const at = gltf.accessors[gltf.meshes[node.mesh].primitives[0].attributes.POSITION];
    const view = gltf.bufferViews[at.bufferView];
    const start = 28 + length + (view.byteOffset ?? 0) + (at.byteOffset ?? 0);
    if (at.componentType !== 5126 && at.componentType !== 5122) throw new Error(`${id}: points of type ${at.componentType}`);
    const [bytes, read, unit] = at.componentType === 5126 ? [4, 'readFloatLE', 1] : [2, 'readInt16LE', at.normalized ? 1 / 32767 : 1];
    const points = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) for (let k = 0; k < 3; k++) points[i * 3 + k] = file[read](start + i * (view.byteStride ?? bytes * 3) + k * bytes) * unit;
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3));
    size.union(new THREE.Box3().setFromBufferAttribute(geometry.attributes.position));
    const mesh = new THREE.Mesh(geometry);
    mesh.isSkinnedMesh = true;
    return mesh;
  };
  const scene = new THREE.Group();
  for (const i of gltf.scenes[gltf.scene ?? 0].nodes) scene.add(build(i));
  return { scene, size };
}

/** A bicycle and a motorcycle with nothing but the named nodes, laid out as the top of garageCars.ts says. */
function bareBike(kind) {
  const body = new THREE.Group();
  const node = (name, parent, x, y, z) => {
    const obj = new THREE.Object3D();
    obj.name = name;
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  };
  const bicycle = kind === 'bicycle';
  node('seat_0', body, 0, bicycle ? 0.93 : 0.81, bicycle ? 0.22 : 0.24);
  if (!bicycle) node('seat_1', body, 0, 0.89, 0.56);
  const steer = node('steer', body, 0, 0.8, bicycle ? -0.39 : -0.47);
  steer.rotation.x = bicycle ? 0.33 : 0.42;
  const turn = node('turn', steer, 0, 0, 0);
  steer.updateMatrix();
  const into = steer.matrix.clone().invert();
  for (const [name, side] of [['grip_l', -1], ['grip_r', 1]]) {
    const at = new THREE.Vector3(side * (bicycle ? 0.26 : 0.32), 1, bicycle ? -0.27 : -0.34).applyMatrix4(into);
    node(name, turn, at.x, at.y, at.z);
  }
  if (bicycle) {
    const crank = node('crank', body, 0, 0.29, 0.02);
    for (const [name, foot, side] of [['pedal_l', 'foot_l', -1], ['pedal_r', 'foot_r', 1]]) node(foot, node(name, crank, side * 0.08, side * 0.17, 0), side * 0.055, 0.011, 0);
  } else {
    for (const [name, side] of [['foot_l', -1], ['foot_r', 1]]) {
      node(name, body, side * 0.21, 0.37, 0.24);
      node(`${name}1`, body, side * 0.2, 0.51, 0.55);
    }
  }
  return { body, turn };
}

/** What every drive goes through: speed, steering, brakes. */
function motionAt(t, top) {
  const speed = t < 1 ? 0 : t < 5 ? Math.min(top, (t - 1) * top * 0.4) : t < 9 ? top : t < 11 ? Math.max(0, top - (t - 9) * 9) : t < 12.5 ? 0 : t < 15 ? -3 : t < 16 ? 0 : Math.min(6, (t - 16) * 5);
  const steer = t < 5 ? Math.sin(t * 1.3) * 0.12 : t < 9 ? Math.sin((t - 5) * 1.6) * 0.52 : t > 12.5 && t < 15 ? Math.sin((t - 12.5) * 2.5) * 0.4 : 0;
  return { speed, steer, braking: t > 9 && t < 11, pedal: 0 };
}

const people = G.CHARACTERS.map(({ person, height }) => {
  const id = person === 'hooper' ? 'hooper_street' : person;
  const { scene, size } = loadPerson(id);
  return { id, sitter: new G.Sitter(scene, height, size) };
});

const failures = [];
const p = new THREE.Vector3();
const q = new THREE.Vector3();
const thigh = new THREE.Line3();
let rides = 0;

for (const { id: car, seats } of G.VEHICLES) {
  const plan = G.CAR_SEATS[car];
  const bike = G.BIKE_SEATS[car];
  if (!plan && !bike) {
    console.log(`  ${car} is not in src/data/seats.ts: its seats are worked out from the model in the game, and not checked here`);
    continue;
  }
  const { body, turn } = bike ? bareBike(car) : { body: new THREE.Group() };
  const cabin = new THREE.Group();
  new THREE.Group().add(cabin, body);
  if (plan && plan.seats.length !== seats) failures.push(`${car}: ${plan.seats.length} seats in seats.ts, ${seats} in vehicles.ts`);
  for (let seat = 0; seat < seats; seat++) {
    const tight = { head: [9, ''], door: [9, ''], wheel: [9, ''], hand: [0, ''], foot: [0, ''], jump: [0, ''], smaller: [1, ''] };
    for (const { id, sitter } of people) {
      rides++;
      const place = G.findPlace({ car, cabin, body }, seat);
      if (!place) {
        failures.push(`${car}: no seat ${seat}`);
        break;
      }
      sitter.realSize();
      const real = sitter.arm;
      const habit = G.takeSeat(sitter, place.spot, 0.37);
      const least = (key, value) => value < tight[key][0] && (tight[key] = [value, id]);
      const most = (key, value) => value > tight[key][0] && (tight[key] = [value, id]);
      least('smaller', sitter.arm / real);
      const watched = ['Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'].map((name) => {
        const bone = sitter.person.getObjectByName(name);
        return { name, bone, last: null };
      });
      let pedal = 0;
      const top = car === 'bicycle' ? 9 : 24;
      for (let t = 0; t < 18; t += DT) {
        const motion = motionAt(t, top);
        pedal += Math.max(0, Math.min(9, motion.speed * 1.5)) * DT;
        motion.pedal = pedal;
        if (turn) turn.rotation.y = -motion.steer * 1.15;
        place.follow(motion.pedal);
        const roll = bike ? THREE.MathUtils.clamp(motion.steer * motion.speed * 0.05, -0.4, 0.4) : 0;
        const posture = habit.update(DT, motion, roll);
        sitter.pose(posture);

        for (const w of watched) {
          const now = w.bone.quaternion;
          if (![now.x, now.y, now.z, now.w].every(Number.isFinite)) {
            failures.push(`${car} seat ${seat}: ${id} falls apart at ${t.toFixed(1)} s (${w.name})`);
            t = 99;
            break;
          }
          if (w.last) most('jump', w.last.angleTo(now) / DT);
          (w.last ??= new THREE.Quaternion()).copy(now);
        }
        if (plan?.roof) least('head', place.spot.roof(sitter.topOfHead(p).z) - p.y);
        for (const side of [0, 1]) {
          const hand = posture.hands[side];
          if (hand.hold === 1) {
            // From the wrist to the bar is always as far as the palm is long
            const palm = Math.hypot(0.082, 0.021 + hand.bar) * (sitter.arm / real);
            const held = sitter.joint(side === 0 ? Joint.LeftHand : Joint.RightHand, p).distanceTo(hand.at);
            most('hand', Math.max(0, held - palm * 1.02));
          }
          if (bike && motion.speed > 1) {
            const ankle = sitter.joint(side === 0 ? Joint.LeftFoot : Joint.RightFoot, p);
            most('foot', Math.max(0, ankle.distanceTo(posture.feet[side].at) - 0.2));
          }
          if (plan?.cabin) {
            const elbow = sitter.joint(side === 0 ? Joint.LeftForeArm : Joint.RightForeArm, p);
            least('door', wallAt(plan.cabin, elbow.z) - Math.abs(elbow.x));
          }
          if (seat === 0 && place.spot.wheel) {
            // The lower half of the rim, against the middle of the thigh
            const { at, facing, radius } = place.spot.wheel;
            sitter.joint(side === 0 ? Joint.LeftUpLeg : Joint.RightUpLeg, thigh.start);
            sitter.joint(side === 0 ? Joint.LeftLeg : Joint.RightLeg, thigh.end);
            for (let a = Math.PI; a <= Math.PI * 2; a += Math.PI / 12) {
              p.copy(at).addScaledVector(facing, habit.wheelOut);
              p.x += Math.cos(a) * radius;
              p.y += Math.sin(a) * radius * facing.z;
              p.z -= Math.sin(a) * radius * facing.y;
              thigh.closestPointToPoint(p, true, q);
              least('wheel', p.distanceTo(q));
            }
          }
        }
      }
    }
    const say = (key, unit = 'cm', by = 100) => `${key} ${(tight[key][0] * by).toFixed(1)} ${unit} (${tight[key][1]})`;
    if (list) console.log(`${car} seat ${seat}`.padEnd(20), [plan?.roof && say('head'), plan?.cabin && say('door'), plan && seat === 0 && say('wheel'), say('hand'), bike && say('foot'), say('jump', 'rad/s', 1), say('smaller', '%')].filter(Boolean).join(', '));
    const wrong = (key, text) => failures.push(`${car} seat ${seat}: ${tight[key][1]} ${text} (${say(key)})`);
    if (plan?.roof && tight.head[0] < 0.005) wrong('head', 'has their head in the roof');
    if (plan?.cabin && tight.door[0] < 0.03) wrong('door', 'has an elbow in the door');
    if (seat === 0 && plan && tight.wheel[0] < 0.07) wrong('wheel', 'has a leg in the steering wheel');
    if (tight.hand[0] > 0.02) wrong('hand', 'does not reach what the hands hold');
    if (tight.foot[0] > 0.03) wrong('foot', 'does not reach the pedals');
    if (tight.jump[0] > 14) failures.push(`${car} seat ${seat}: ${tight.jump[1]} jerks (${say('jump', 'rad/s', 1)})`);
  }
}

function wallAt({ sides }, z) {
  for (let i = 1; i < sides.length; i++) {
    const [[z0, x0], [z1, x1]] = [sides[i - 1], sides[i]];
    if (z <= z1) return THREE.MathUtils.lerp(x0, x1, THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1));
  }
  return sides[sides.length - 1][1];
}

console.log(`verify:riders | ${people.length} people, ${G.VEHICLES.length} vehicles, ${rides} rides of 18 s`);
if (failures.length) {
  for (const f of failures.slice(0, 40)) console.error('  ' + f);
  console.error(`verify:riders FAILED (${failures.length})`);
  process.exit(1);
}
console.log('verify:riders PASSED');
process.exit(0); // the game's start-up code keeps a channel open, and Node would wait for it
