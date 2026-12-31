/**
 * Ways to move that rooms are tried with, for verify-rooms.mjs: real streets with the game's own handling, somebody
 * fooling around, and people on foot. Each is a list of poses, 60 a second.
 */
import { load, random } from './rooms-world.mjs';

const G = load(
  `export * from './src/game/easyDriving'; export { driveOf } from './src/game/drive'; export * from './src/game/streetNetwork'; export * from './src/game/gpsGuide'; export { REVERE_CITY, REVERE_LANDMARKS } from './src/data/revereCity'; export { getTerrainHeight } from './src/data/elevation';`
);
const { roads, meta } = G.REVERE_CITY;
const stops = G.REVERE_LANDMARKS;
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const guide = new G.RoadGuide(G.joinStreets(roads));
export const DT = 1 / 60;
const MPH = 2.23694;
const CAR = { drive: G.driveOf('camry'), isBicycle: false };
const line = { x: new Float32Array(128), z: new Float32Array(128), s: new Float32Array(128) };

const carPose = (s, keys, boosting) => ({
  ...{ kind: 'car', x: s.x, y: G.getTerrainHeight(s.x, s.z), z: s.z, heading: s.heading },
  speed: s.vx * Math.sin(s.heading) - s.vz * Math.cos(s.heading),
  ...{ steer: s.steer * 0.5, pitch: -s.accelNow * 0.003, roll: s.yaw * 0.05 },
  ...{ braking: keys.backward || keys.handbrake, drifting: s.drift > 0.4, boosting, siren: false },
});

/** Somebody who drives where the GPS says, holding the keys, at a speed that changes with their mood. */
export function streetDrive(number, seconds) {
  const from = stops[(number * 3 + 1) % stops.length];
  const s = G.createEasyState();
  Object.assign(s, { x: from.x, z: from.z, heading: from.heading });
  guide.release();
  const poses = [];
  let gps = null;
  let steering = null;
  let turned = null;
  let turningAround = 0;
  let cruise = 35;
  let next = number * 7 + 4;
  for (let t = 0; t < seconds; t += DT) {
    if (!gps?.place) {
      const to = stops[next++ % stops.length];
      gps = new G.GpsGuide(network, roads);
      gps.start({ name: to.name, x: to.x, z: to.z }, s.x, s.z, s.heading);
    }
    const v = Math.hypot(s.vx, s.vz);
    const said = gps.prompt();
    if (random() < DT / 8) cruise = 18 + random() * 28;
    const keys = { forward: v * MPH < cruise, backward: false, left: false, right: false, handbrake: false };
    guide.wanted = said?.turn.wanted ?? null;
    if (steering) {
      steering.t += DT;
      if (steering.t > 0.5 && (Math.abs(G.wrapAngle(steering.heading - s.heading)) < 0.35 || steering.t > 2.2)) steering = null;
    }
    const lost = guide.edgeDistance(s.x, s.z) > 1.5 || (said?.turn.kind === 'about' && said.distance < 6);
    if (lost || turningAround > 0) {
      turningAround = lost ? 0.5 : turningAround - DT;
      const k = Math.min(gps.lineAhead(line, 4, 0, 40) - 1, 5);
      if (k > 0) {
        const off = G.wrapAngle(G.headingOf(line.x[k] - s.x, line.z[k] - s.z) - s.heading);
        keys.forward = v * MPH < 14;
        if (Math.abs(off) > 0.25) keys[off < 0 ? 'left' : 'right'] = true;
      }
      steering = null;
    } else if (!steering && said?.turn.wanted && said.turn !== turned && said.distance < Math.max(9, v * 0.8)) {
      turned = said.turn;
      steering = { side: said.turn.wanted.side, heading: s.heading + said.turn.wanted.side * 1.4, t: 0 };
    }
    if (steering) keys[steering.side < 0 ? 'left' : 'right'] = true;
    G.stepEasyDriving(s, keys, CAR, false, 0, guide, DT);
    s.x += s.vx * DT;
    s.z += s.vz * DT;
    poses.push(carPose(s, keys, false));
    if (gps.update(DT, s.x, s.z, s.heading, v) === 'arrived') gps = null;
  }
  return poses;
}

/** Boost, drifting, hard braking and reversing, wherever that leads. */
export function wildDrive(seconds) {
  const s = G.createEasyState();
  const poses = [];
  let keys = {};
  let boost = false;
  let until = 0;
  for (let t = 0; t < seconds; t += DT) {
    if (t > until) {
      const r = random();
      keys = { forward: r < 0.8, backward: r > 0.88, left: random() < 0.25, right: random() < 0.25, handbrake: random() < 0.15 };
      boost = random() < 0.3;
      until = t + 0.3 + random() * 1.8;
    }
    G.stepEasyDriving(s, keys, CAR, boost, 0, null, DT);
    s.x += s.vx * DT;
    s.z += s.vz * DT;
    poses.push({ ...carPose(s, keys, boost), y: 3 });
  }
  return poses;
}

/** On foot, starting and stopping as in playerOnFoot.ts. `hoops`: quick steps every way on a court, dribbling, with jump shots. */
export function footWork(seconds, hoops) {
  const poses = [];
  const p = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, jump: 0, rise: 0, shot: -1, dribble: 0 };
  let [dx, dz, most, until] = [0, 0, 0, 0];
  for (let t = 0; t < seconds; t += DT) {
    if (t > until) {
      const way = random() * 7;
      const goes = random() < 0.8;
      const out = Math.hypot(p.x, p.z);
      [dx, dz] = !goes ? [0, 0] : out > (hoops ? 9 : 200) ? [-p.x / out, -p.z / out] : [Math.sin(way), -Math.cos(way)];
      most = random() < 0.3 ? (hoops ? 7.8 : 6.2) : hoops ? 5.3 : 1.7;
      until = t + (hoops ? 0.25 + random() * 1.2 : 1 + random() * 4);
      if (hoops && random() < 0.12 && p.jump === 0) [p.rise, p.shot] = [4.4, 0];
    }
    const quick = Math.min(1, DT * (dx || dz ? 18.5 : 13.5));
    p.vx += (dx * most - p.vx) * quick;
    p.vz += (dz * most - p.vz) * quick;
    p.x += p.vx * DT;
    p.z += p.vz * DT;
    p.jump = Math.max(0, p.jump + p.rise * DT);
    p.rise = p.jump > 0 ? p.rise - 12 * DT : 0;
    p.shot = p.shot < 0 || p.shot > 1 ? -1 : p.shot + DT / 0.6;
    p.dribble += DT * 9;
    const speed = Math.hypot(p.vx, p.vz);
    if (speed > 0.3) p.heading += G.wrapAngle(Math.atan2(p.vx, -p.vz) - p.heading) * Math.min(1, DT * 11);
    const sports = hoops ? (p.shot >= 0 ? { sportsPose: 'shoot_release', posePhase: p.shot } : { sportsPose: 'dribble_right', posePhase: p.dribble }) : { sportsPose: 'none' };
    const anim = speed < 0.3 ? 'idle' : speed > 4.2 ? 'run' : speed > 2.4 ? 'jog' : 'walk';
    poses.push({
      ...{ kind: 'foot', x: p.x, y: 5, z: p.z, heading: p.heading, speed, jump: p.jump, kit: false, racket: false },
      body: { anim, animSpeed: Math.min(1.9, Math.max(0.5, speed / 4)), ...sports },
    });
  }
  return poses;
}

/** What somebody who moves like that is doing after so many seconds. They start again when the list ends. */
export const along =
  (poses, dx = 0, dz = 0) =>
  (seconds) => {
    const pose = poses[Math.round(seconds / DT) % poses.length];
    return dx || dz ? { ...pose, x: pose.x + dx, z: pose.z + dz } : pose;
  };

export const { wrapAngle } = G;
