/**
 * Brakes every vehicle of the Garage to a stop, as it is sold and fully tuned, in both ways of driving, without a browser.
 *
 *   npm run verify:braking             takes about 15 seconds; add -- --list for the numbers of each vehicle
 *
 * Fails when one stops too late or too abruptly, when a car backs up although the driver only wanted to stop, when the gas or
 * a hill moves it on, when the nose goes up instead of down, or when a wheel leaves the road.
 */
import { loadGame } from './city-world.mjs';

const G = await loadGame(`
  export { CarController, CAR_SPECS } from './src/game/carController';
  export { driveOf } from './src/game/drive';
  export { getTerrainPitchRoll } from './src/data/elevation';
  export { holdInside } from './src/game/mapEnd';
  export { Scene, Vector3 } from 'three';`);

const DT = 1 / 60;
const MPH = 2.23694;
const NONE = { forward: false, backward: false, left: false, right: false, handbrake: false, boost: false };
const BRAKE = { ...NONE, backward: true };
const open = { resolveCircle: () => ({ hit: false }) };
const list = process.argv.includes('--list');

const failed = [];
const check = (ok, what) => void (ok || failed.includes(what) || failed.push(what));

const slopeAt = (x, z, heading) => G.getTerrainPitchRoll(x, z, heading, 2.2, G.getStartHeight(x, z, heading)).pitch;
/** A place where the ground is level for this far ahead, and one where it goes up. */
function findGround() {
  let [flat, hill] = [null, null];
  for (const r of G.REVERE_CITY.roads) {
    for (const [x, z] of r.p) {
      for (let h = 0; h < 6.2 && !flat; h += 0.4) {
        let level = true;
        for (let d = 0; d < 420 && level; d += 6) {
          const [a, b] = [x + Math.sin(h) * d, z - Math.cos(h) * d];
          level = !G.isOceanCoordinate(a, b) && !G.holdInside(a, b, x, z, 4, 4, h) && Math.abs(slopeAt(a, b, h)) < 0.004;
        }
        if (level) flat = { x, z, heading: h };
      }
      if (!hill) for (let h = 0; h < 6.2; h += 0.4) if (slopeAt(x, z, h) > 0.09) hill = { x, z, heading: h };
    }
    if (flat && hill) return { flat, hill };
  }
  throw new Error('no level ground, or no hill');
}
const { flat, hill } = findGround();

class Test {
  constructor(id, tune, mode, at = flat) {
    this.car = new G.CarController(new G.Scene(), id);
    this.car.setTunes({ [id]: tune });
    this.car.setHandling(mode);
    this.car.roadGuide.capture = () => {}; // no street to follow here
    this.car.teleport(at.x, at.z, at.heading);
    this.t = 0;
    this.rest = this.wheels();
  }
  go(mph) {
    const { car } = this;
    car.speed = mph / MPH;
    car.vx = Math.sin(car.heading) * car.speed;
    car.vz = -Math.cos(car.heading) * car.speed;
  }
  step(keys) {
    this.t += DT;
    this.car.update(DT, this.t, keys, open, null);
  }
  /** Holds these keys until it stands. */
  stop(mph, keys = BRAKE) {
    this.go(mph);
    const { x, z } = this.car;
    const v = this.car.speed;
    let [t, nose, wheels, most] = [0, 0, 0, 0];
    while (this.car.speed > 0.05 && t < 30) {
      const was = this.car.speed;
      this.step(keys);
      t += DT;
      most = Math.max(most, (was - this.car.speed) / DT);
      nose = Math.min(nose, this.car.bodyPivot.rotation.x);
      wheels = Math.max(wheels, this.offRoad());
    }
    return { m: Math.hypot(this.car.x - x, this.car.z - z), t, nose, wheels, most, ideal: (v * v) / 2 / G.driveOf(this.car.getModelId(), this.car.tune).brake };
  }
  /** How high each wheel is above the road (m). */
  wheels() {
    const { car } = this;
    car.group.updateMatrixWorld(true);
    return car.wheelMeshes.map((wheel) => car.group.worldToLocal(wheel.getWorldPosition(new G.Vector3())).y);
  }
  /** The furthest that a wheel is from where it stands on the road (m). */
  offRoad() {
    return Math.max(...this.wheels().map((y, i) => Math.abs(y - this.rest[i])));
  }
}

const rows = {};
for (const id of Object.keys(G.CAR_SPECS)) {
  const bicycle = id === 'bicycle';
  const two = Boolean(G.CAR_SPECS[id].body.isTwoWheeler);
  for (const mode of ['classic', 'easy']) {
    const name = `${id} (${mode === 'classic' ? 'manual' : 'easy'})`;
    const row = (rows[name] = {});
    for (const tune of bicycle ? [0] : [0, 3]) {
      const top = G.driveOf(id, tune).top * MPH;
      const from = bicycle ? 20 : 60;
      const said = tune ? `${name}, tuned` : name;
      const slow = new Test(id, tune, mode).stop(from);
      const fast = new Test(id, tune, mode).stop(top);
      row[tune ? 'tuned 60 m' : '60 m'] = +slow.m.toFixed(1);
      row[tune ? 'tuned s' : 's'] = +slow.t.toFixed(2);
      row[tune ? 'tuned top mph' : 'top mph'] = Math.round(top);
      row[tune ? 'from there m' : 'to 0 m'] = Math.round(fast.m);
      check(slow.m < (from / MPH) ** 2 * (bicycle ? 0.045 : id === 'chevyvan' ? 0.03 : 0.025), `${said} needs ${slow.m.toFixed(1)} m to stop from ${from} mph`);
      check(fast.m < (id === 'chevyvan' ? 240 : 200), `${said} needs ${fast.m.toFixed(0)} m to stop from ${top.toFixed(0)} mph`);
      check(Math.max(slow.most, fast.most) < 62, `${said} stops as if it hit a wall: ${Math.max(slow.most, fast.most).toFixed(0)} m/s²`);
      row[tune ? 'tuned most' : 'most'] = Math.round(fast.most);
      if (two) continue;
      check(slow.nose < -0.02 && slow.nose > -0.075, `${said}: the nose goes ${slow.nose < 0 ? 'down' : 'up'} by ${Math.abs(slow.nose).toFixed(3)} rad`);
      check(Math.max(slow.wheels, fast.wheels) < 0.02, `${said}: a wheel is ${(Math.max(slow.wheels, fast.wheels) * 100).toFixed(1)} cm off the road`);
    }

    // Held down after the stop: it stands a moment, and then backs up
    const held = new Test(id, 0, mode);
    held.stop(bicycle ? 15 : 40);
    let [stands, least] = [0, 0];
    while (held.car.speed > -0.3 && stands < 3) {
      held.step(BRAKE);
      stands += DT;
      least = Math.min(least, held.car.speed);
      if (stands < 0.3) check(held.car.speed > -0.01, `${name} backs up as soon as it has stopped`);
    }
    check(stands > 0.3 && stands < 0.8, `${name} takes ${stands.toFixed(1)} s from the stop until it backs up`);
    // Let go in time: it stays there. Pressed again: it backs up at once
    const again = new Test(id, 0, mode);
    again.stop(bicycle ? 15 : 40);
    for (let i = 0; i < 60; i++) again.step(NONE);
    check(Math.abs(again.car.speed) < 0.01, `${name} does not stay where it stopped`);
    for (let i = 0; i < 18; i++) again.step(BRAKE);
    check(again.car.speed < -0.3, `${name} does not back up when it stands and the brake is pressed again`);
    // Both pedals: the brakes win, and it stands
    const both = new Test(id, 0, mode);
    const sum = both.stop(bicycle ? 15 : 40, { ...BRAKE, forward: true });
    for (let i = 0; i < 90; i++) both.step({ ...BRAKE, forward: true });
    check(sum.t < 3 && Math.abs(both.car.speed) < 0.05, `${name} does not stop while the gas is held as well`);
    // The handbrake straight on is as good as the pedal
    const [hand, foot] = [new Test(id, 0, mode).stop(bicycle ? 15 : 60, { ...NONE, handbrake: true }), new Test(id, 0, mode).stop(bicycle ? 15 : 60)];
    check(hand.m < foot.m * 1.1 && hand.m > foot.m * 0.7, `${name} needs ${hand.m.toFixed(1)} m with the handbrake and ${foot.m.toFixed(1)} m with the pedal`);
    row['handbrake m'] = +hand.m.toFixed(1);
    // On a hill
    const up = new Test(id, 0, mode, hill);
    up.stop(bicycle ? 10 : 20);
    for (let i = 0; i < 18; i++) up.step(BRAKE);
    check(Math.abs(up.car.speed) < 0.02, `${name} rolls back on a hill with the brakes on`);
    // Taking off lifts the nose
    if (!two) {
      const off = new Test(id, 0, mode);
      let nose = 0;
      for (let i = 0; i < 40; i++) {
        off.step({ ...NONE, forward: true });
        nose = Math.max(nose, off.car.bodyPivot.rotation.x);
      }
      check(nose > 0.008 && nose < 0.06, `${name}: taking off, the nose goes up by ${nose.toFixed(3)} rad`);
    }
  }
}
if (list || failed.length) console.table(rows);
for (const what of failed) console.error(`FAILED  ${what}`);
console.log(failed.length ? 'verify:braking FAILED' : 'verify:braking PASSED');
process.exit(failed.length ? 1 : 0);
