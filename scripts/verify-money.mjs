/**
 * Checks the Garage, the Armory and the player's money, without a browser: the catalog, buying, painting, damaged saves,
 * and that money and vehicles only ever change hands the way they should.
 *
 *   npm run verify:money
 *
 * Uses the game's own code: src/data/vehicles.ts, src/game/profile.ts, src/game/shopRules.ts and
 * src/game/testCommands.ts.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-money-'));
const out = join(tmp, 'money.mjs');
buildSync({
  stdin: {
    contents: `
      export * from './src/data/vehicles'; export * from './src/data/tuning'; export { FIGURES } from './src/data/performance'; export { driveOf, grips, push, timeTo, topSpeed } from './src/game/drive'; export { Boost } from './src/game/boost'; export { KINGS, kingName } from './src/data/kings'; export { MONEY } from './src/data/money'; export { PAINTS } from './src/data/paints';
      export * from './src/game/profile'; export * from './src/game/shopRules'; export * from './src/data/guns'; export * from './src/game/armoryRules'; export { CAR_BODIES } from './src/game/carModels';
      export { CAR_SPECS, DEFAULT_CAR, takesPaint } from './src/game/carController'; export { GARAGE_FILES } from './src/game/garageCars';
      export { COMMANDS, runCommand } from './src/game/testCommands'; export { OnTheWay } from './src/game/onTheWay';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  define: { 'import.meta.env': '{}' },
  logLevel: 'error',
});
// As much of a browser as a save needs
const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, String(v)) };
globalThis.window = { addEventListener() {}, setTimeout, clearTimeout, location: { protocol: 'https:', search: '' } };
globalThis.document = { addEventListener() {}, hidden: false };
const G = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });
const { KINGS, kingName, VEHICLES, STARTERS, MONEY, PAINTS, ProfileStore, readProfile, offerFor, pay, vehicleInfo } = G;

const problems = [];
let done = 0;
function check(what, test) {
  try {
    test();
    done++;
  } catch (e) {
    problems.push(`${what}: ${e.message.split('\n').slice(0, 6).join(' ')}`);
  }
}
/** A new player with this much money. */
const player = (cash = 0) => {
  const store = new ProfileStore(true);
  store.earn(cash, 'ride');
  return store;
};
const RED = PAINTS[0].color;
const BLACK = PAINTS[PAINTS.length - 1].color;
const forSale = VEHICLES.filter((v) => v.price > 0);
const first = forSale[0];
const last = forSale[forSale.length - 1];

// The catalog
check('every vehicle is listed once', () => assert.equal(new Set(VEHICLES.map((v) => v.id)).size, VEHICLES.length));
check('everything that can be driven is in the Garage, and the other way round', () => {
  const ids = VEHICLES.map((v) => v.id).sort();
  assert.deepEqual(ids, Object.keys(G.CAR_BODIES).sort());
  assert.deepEqual(ids, Object.keys(G.CAR_SPECS).sort());
});
check('prices are whole dollars and rise', () => {
  VEHICLES.forEach((v, i) => {
    assert.ok(Number.isInteger(v.price) && v.price >= 0, `${v.id} costs ${v.price}`);
    assert.ok(i === 0 || v.price >= VEHICLES[i - 1].price, `${v.id} is cheaper than the one before it`);
  });
});
check('what is not for sale can be won, and only once', () => {
  for (const v of VEHICLES.filter((v) => v.from)) {
    assert.equal(v.price, 0);
    assert.deepEqual(KINGS.filter((k) => k.gives === v.id).map((k) => k.name), [v.from]);
  }
  for (const k of KINGS.filter((k) => k.gives)) assert.ok(vehicleInfo(k.gives).from, `${k.gives} can be bought`);
});
check('the story pays more each time, and nobody has to do it twice', () => {
  assert.deepEqual(KINGS.map((k) => k.pays), [1000, 2000, 3000, 4000, 5000, 10000]);
  assert.equal(new Set(KINGS.map(kingName)).size, KINGS.length);
});
check('what is won is quicker than the first car, pays the same, and leaves something to save for', () => {
  const won = VEHICLES.filter((v) => v.from);
  const top = ({ id }) => G.driveOf(id).top;
  const camry = vehicleInfo('camry');
  for (const car of won) {
    assert.equal(car.fare, camry.fare, car.id);
    assert.ok(top(car) > top(camry) * 1.1 && G.timeTo(G.driveOf(car.id), 60) < G.timeTo(G.driveOf('camry'), 60), car.id);
  }
  const best = Math.max(...won.map(top));
  assert.ok(VEHICLES.filter((v) => v.price > 0 && top(v) > best).length >= 3, 'nothing to buy is faster');
});
check('what is won and not bought is a surprise until then', () => {
  const GIVEAWAYS = { supra: /supra|toyota|\bkeys?\b/i, yangwangu9: /byd|yangwang|electric|\bkeys?\b/i };
  for (const car of VEHICLES.filter((v) => v.from)) {
    const at = KINGS.findIndex((k) => k.gives === car.id);
    for (const cash of [0, 5_000_000]) {
      const me = player(cash);
      me.change({ tutorial: 'done', kings: at });
      assert.ok(!G.shelf(me.me).includes(car), 'the Garage shows it');
      for (const paint of [null, RED]) {
        assert.deepEqual(offerFor(me.me, car, paint), { do: 'win' });
        assert.equal(pay(me, car.id, paint), false);
      }
      const { button, line, saved } = G.offerWords(me.me, car, null);
      assert.ok(!new RegExp(`${car.from}|win`, 'i').test(button + line) && saved < 1);
      assert.equal(me.me.cash, cash);
      me.unlock(car.id);
      assert.ok(G.shelf(me.me).includes(car));
      assert.deepEqual(offerFor(me.me, car, null), { do: 'drive' });
    }
    // And nobody says a word about it before
    for (const k of KINGS.slice(0, at + 1)) {
      const said = [k.plays, k.text ?? '', ...k.texts.map((t) => t.says), ...k.hello, ...k.won, ...(k === KINGS[at] ? [] : [k.back, k.lost])];
      for (const words of said) assert.ok(!GIVEAWAYS[car.id].test(words), `${k.name}: ${words}`);
    }
  }
});
check('everybody starts with a car and a bicycle', () => {
  assert.deepEqual(STARTERS, VEHICLES.filter((v) => v.price === 0 && !v.from).map((v) => v.id));
  assert.equal(STARTERS[0], G.DEFAULT_CAR);
  assert.equal(vehicleInfo(STARTERS[0]).fare, 1, 'fares are told against the first car');
  assert.ok(STARTERS.some((id) => vehicleInfo(id).kind === 'bicycle'));
});
check('a first new vehicle is less than an hour away', () => assert.ok(first.price <= 9000, `${first.id} costs ${first.price}`));
check('nobody has to win the lottery for the last one', () => assert.ok(last.price < 1_000_000));
for (const v of VEHICLES) {
  check(`${v.id} makes sense`, () => {
    assert.ok(v.name && v.name.length <= 32, `${v.name.length} letters in its name, and 32 fit`);
    assert.ok(v.note && v.note.length <= 48, `${v.note.length} letters in its note, and 48 fit`);
    assert.ok(Number.isInteger(v.seats) && v.seats >= 1 && v.seats <= 20, `${v.seats} seats`);
    assert.ok(v.fare >= 0 && v.fare <= 4, `a fare of ${v.fare}`);
    assert.equal(v.fare > 0, v.seats > 1, 'it earns fares when, and only when, somebody can ride along');
    const spec = G.CAR_SPECS[v.id];
    assert.ok(Number.isInteger(spec.bodyColor));
  });
  check(`${v.id} is told in plain words`, () => {
    for (const words of [G.fareWords(v), G.seatWords(v), ...[0, G.TUNES].flatMap((tune) => Object.values(G.skills(v, tune).words))]) assert.ok(/^[A-Z0-9][\w ,.%]+$/.test(words) && words.length < 32, words);
  });
  check(`${v.id} has its picture`, () => {
    const file = join(root, `public/models/garage/thumbs/${v.id}.webp`);
    assert.ok(existsSync(file), `take one with: python3 scripts/garage/pictures.py ${v.id}`);
    const picture = readFileSync(file);
    assert.equal(picture.toString('latin1', 8, 16), 'WEBPVP8X', 'it needs a see-through background');
    const [w, h] = [picture.readUIntLE(24, 3) + 1, picture.readUIntLE(27, 3) + 1];
    assert.ok(w * 9 === h * 16, `${w} x ${h} is not 16 to 9`);
    assert.ok(picture.length < 40_000, 'it is too heavy');
  });
  const file = G.GARAGE_FILES[v.id];
  if (file) {
    check(`${v.id} has its model`, () => {
      const path = join(root, 'public', file.url);
      assert.ok(existsSync(path), `${file.url} is missing`);
      const { size } = statSync(path);
      assert.ok(size < 2_700_000, `${(size / 1e6).toFixed(1)} MB is a lot to download on a phone`);
      assert.ok(Math.abs(size - file.bytes) < size * 0.05, `garageCars.ts says ${file.bytes} bytes, but it has ${size}`);
    });
  }
}
// How they drive, and tuning
const MPH = 2.23694;
/** As fast as it gets with the foot down for so many seconds, boosting for as long as it lasts (mph). */
const flatOut = (drive, seconds, boosts = false) => {
  const boost = new G.Boost();
  let v = 0;
  for (let t = 0; t < seconds; t += 1 / 60) v += G.push(drive, v, boost.update(1 / 60, drive.boost, boosts, false)) / 60;
  return v * MPH;
};
const tunable = VEHICLES.filter((v) => G.canTune(v.id));
check('everything but the bicycle can be tuned', () => assert.deepEqual(VEHICLES.filter((v) => !tunable.includes(v)).map((v) => v.id), ['bicycle']));
for (const v of tunable) {
  const [stock, tuned] = [G.driveOf(v.id), G.driveOf(v.id, G.TUNES)];
  check(`${v.id} does what the Garage says`, () => {
    const { mph, words } = G.skills(v, 0);
    assert.equal(mph, G.FIGURES[v.id].top);
    assert.ok(words.speed.includes(String(mph)));
    assert.ok(Math.abs(flatOut(stock, 40) - mph) < 1, `it gets to ${flatOut(stock, 40).toFixed(0)} mph, not ${mph}`);
    assert.ok(Math.abs(G.timeTo(stock, 60) * 2 - G.FIGURES[v.id].sixty) < 0.1, `0 to 60 in ${G.timeTo(stock, 60).toFixed(2)} s`);
  });
  check(`${v.id} gets as fast as all the others`, () => {
    assert.ok(Math.abs(flatOut(tuned, 45) - G.TUNED_TOP) < 1, `it gets to ${flatOut(tuned, 45).toFixed(0)} mph`);
    assert.ok(Math.abs(flatOut(tuned, 45, true) - G.TUNED_TOP) < 1, 'and no faster with boost');
    // It stays what it is, with larger brakes for the speed
    assert.deepEqual([tuned.side, tuned.turn, tuned.answer], [stock.side, stock.turn, stock.answer]);
    assert.ok(tuned.brake > stock.brake * 1.1 && tuned.brake < stock.brake * 1.3, `it brakes ${(tuned.brake / stock.brake).toFixed(2)} times as hard`);
  });
  check(`each step of tuning ${v.id} is worth it`, () => {
    for (let tune = 1; tune <= G.TUNES; tune++) {
      const [was, is] = [G.driveOf(v.id, tune - 1), G.driveOf(v.id, tune)];
      assert.ok(is.top > was.top + 3 && G.timeTo(is, 60) < G.timeTo(was, 60) - 0.02, `step ${tune}`);
    }
    const prices = Array.from({ length: G.TUNES }, (_, tune) => G.tunePrice(v.id, tune));
    assert.ok(prices.every((p, i) => p >= 1000 && p % 100 === 0 && (!i || p > prices[i - 1])), prices.join(', '));
    assert.equal(G.tunePrice(v.id, G.TUNES), null);
  });
}
check('tuned or not, they do not all drive the same', () => {
  const all = tunable.map((v) => G.driveOf(v.id, G.TUNES));
  const spread = (of) => Math.max(...all.map(of)) / Math.min(...all.map(of));
  assert.ok(spread((d) => G.timeTo(d, 60)) > 3 && spread((d) => G.timeTo(d, 150)) > 2.5, 'taking off');
  assert.ok(spread((d) => d.side) > 1.6 && spread((d) => d.brake) > 1.4, 'turning and braking');
  const quick = (id, tune) => G.timeTo(G.driveOf(id, tune), 60);
  assert.ok(quick('mclarenp1', 0) < quick('camry', G.TUNES), 'a tuned Camry takes off like a McLaren');
});
check('tuning the first car takes a few hours of rides, and no longer', () => {
  const all = [0, 1, 2].reduce((sum, tune) => sum + G.tunePrice(STARTERS[0], tune), 0);
  assert.ok(all > 150 * 60 && all < 150 * 60 * 4, `$${all}`);
  assert.ok(G.tunePrice(STARTERS[0], 0) < 5000, 'the first step is too far away');
});
check('it is paid for, step by step, and only what is theirs', () => {
  const store = player(1_000_000);
  const camry = vehicleInfo('camry');
  assert.equal(G.payTune(store, last.id), false);
  assert.equal(G.payTune(store, 'bicycle'), false);
  let { cash } = store.me;
  for (let tune = 0; tune < G.TUNES; tune++) {
    const { button, saved } = G.tuneWords(store.me, camry);
    assert.ok(button.includes(G.tunePrice('camry', tune).toLocaleString('en-US')) && saved === 1, button);
    assert.ok(G.askTuneWords(store.me, camry).after.length < 56);
    assert.equal(G.payTune(store, 'camry'), true);
    cash -= G.tunePrice('camry', tune);
    assert.deepEqual([store.me.cash, store.tuneOf('camry')], [cash, tune + 1]);
  }
  assert.equal(G.payTune(store, 'camry'), false);
  assert.equal(store.me.cash, cash);
  assert.equal(G.tuneWords(store.me, camry).button, '');
  assert.equal(G.tuneWords(store.me, vehicleInfo('bicycle')), null);
  // Nothing without the money
  const poor = player(G.tunePrice('camry', 0) - 1);
  assert.equal(G.payTune(poor, 'camry'), false);
  assert.deepEqual([poor.me.cash, poor.me.tunes], [G.tunePrice('camry', 0) - 1, {}]);
  assert.ok(G.tuneWords(poor.me, camry).saved < 1);
});
check('what is tuned stays tuned, and a damaged save makes nothing faster', () => {
  const read = (tunes) => readProfile({ owned: ['camry', 'bicycle', 'supra'], tunes }).tunes;
  assert.deepEqual(read({ camry: 2, supra: 3 }), { camry: 2, supra: 3 });
  assert.deepEqual(read({ camry: 99, bicycle: 2, mclarenp1: 3, supra: -1, no: 1 }), { camry: G.TUNES });
  for (const odd of [undefined, null, 'x', [1], { camry: 'x' }, { camry: NaN }]) assert.deepEqual(read(odd), {});
});
check('the boost runs out, comes back, and is its own in each', () => {
  for (const v of VEHICLES) {
    const tank = G.driveOf(v.id).boost;
    const boost = new G.Boost();
    const run = (seconds, wanted, drifts = false) => {
      let on = 0;
      for (let i = 0; i < Math.round(seconds * 60); i++) on += boost.update(1 / 60, tank, wanted, drifts) ? 1 / 60 : 0;
      return on;
    };
    if (!tank) {
      assert.equal(run(5, true), 0, `${v.id} boosts without a tank`);
      continue;
    }
    assert.ok(tank.lasts >= 2 && tank.lasts <= 5 && tank.refills >= tank.lasts * 2.5, v.id);
    assert.ok(Math.abs(run(tank.lasts + 2, true) - tank.lasts) < 0.05, `${v.id} does not stop`);
    assert.ok(boost.empty);
    // Empty, it has to fill up all the way, however hard they press
    assert.equal(run(tank.refills * 0.8 - 2, true), 0, `${v.id} boosts while it fills`);
    run(tank.refills * 0.2 + 1, false);
    assert.ok(!boost.empty && boost.level === 1, `${v.id} is not full after ${tank.refills} s`);
    // Whoever stops in time can go on with the rest
    run(tank.lasts / 2, true);
    run(0.2, false);
    assert.ok(run(0.3, true) > 0.25);
  }
  assert.deepEqual(VEHICLES.filter((v) => !G.driveOf(v.id).boost).map((v) => v.id), ['yangwangu9'], 'only what is electric has none');
  assert.ok(new Set(VEHICLES.map((v) => JSON.stringify(G.driveOf(v.id).boost))).size > 6);
});
check('what the first car earns is the measure', () => {
  assert.equal(G.fareWords(vehicleInfo(STARTERS[0])), 'Earns regular fares');
  assert.equal(G.fareWords({ fare: 1.45 }), 'Earns 45% more per ride');
  assert.equal(G.fareWords({ fare: 0.9 }), 'Earns 10% less per ride');
  assert.equal(G.fareWords({ fare: 0 }), 'No rides, just you');
});
check('paints are colors, each once', () => {
  assert.equal(new Set(PAINTS.map((p) => p.color)).size, PAINTS.length);
  for (const { color, name } of PAINTS) assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff && name.length <= 16, name);
});

// Buying
for (const v of forSale) {
  check(`buying the ${v.name}`, () => {
    const poor = player(v.price - 1);
    assert.deepEqual(offerFor(poor.me, v, null), { do: 'save', price: v.price, missing: 1 });
    assert.equal(pay(poor, v.id, null), false);
    assert.equal(poor.me.cash, v.price - 1);
    assert.ok(!poor.owns(v.id));

    const store = player(v.price);
    assert.deepEqual(offerFor(store.me, v, null), { do: 'buy', price: v.price });
    const heard = [];
    store.on(({ money }) => money && heard.push(money));
    assert.equal(pay(store, v.id, null), true);
    assert.equal(store.me.cash, 0);
    assert.ok(store.owns(v.id));
    assert.deepEqual(heard, [{ amount: -v.price, why: 'car' }]);
    assert.deepEqual(offerFor(store.me, v, null), { do: 'drive' });
    assert.equal(store.me.vehicle.car, STARTERS[0], 'buying does not change what they sit in');
    store.change({ vehicle: { car: v.id, paint: null } });
    assert.equal(store.me.vehicle.car, v.id);
  });
}
check('a double tap pays once', () => {
  const store = player(first.price * 3);
  assert.deepEqual([pay(store, first.id, null), pay(store, first.id, null)], [true, false]);
  assert.equal(store.me.cash, first.price * 2);
});
check('what everybody has is not for sale', () => {
  const store = player(1000);
  for (const id of STARTERS) assert.equal(pay(store, id, null), false);
  assert.equal(store.me.cash, 1000);
});
check('nothing can be bought that is not there', () => {
  const store = player(1e6);
  for (const id of ['batmobile', '', '__proto__', 'constructor', undefined, null]) assert.equal(pay(store, id, null), false);
  assert.equal(store.me.cash, 1e6);
  assert.deepEqual(store.me.owned, STARTERS);
});

// Paint
check('a paint job is paid once and stays', () => {
  const store = player(MONEY.paint * 2 + 10);
  const [car] = STARTERS;
  const info = vehicleInfo(car);
  assert.deepEqual(offerFor(store.me, info, RED), { do: 'paint', price: MONEY.paint });
  assert.deepEqual([pay(store, car, RED), pay(store, car, RED)], [true, false]);
  assert.equal(store.me.cash, MONEY.paint + 10);
  assert.equal(store.me.vehicle.paint, RED, 'the car they sit in has it too');
  assert.equal(store.card().vehicle.paint, RED, 'and others see it');
  store.change({ vehicle: { car: STARTERS[1], paint: RED } });
  assert.equal(store.me.vehicle.paint, null, 'paint does not come along to another vehicle');
  store.change({ vehicle: { car, paint: null } });
  assert.equal(store.me.vehicle.paint, RED, 'it is still there on the way back');
});
check("a vehicle's own color is free", () => {
  const store = player(MONEY.paint);
  const [car] = STARTERS;
  assert.equal(pay(store, car, BLACK), true);
  assert.equal(store.me.cash, 0);
  assert.deepEqual(offerFor(store.me, vehicleInfo(car), null), { do: 'paint', price: 0 });
  assert.equal(pay(store, car, null), true);
  assert.equal(store.me.vehicle.paint, null);
  assert.equal(store.me.cash, 0);
  assert.equal(offerFor(store.me, vehicleInfo(car), BLACK).do, 'save');
});
check('no paint without the money', () => {
  const store = player(MONEY.paint - 1);
  assert.deepEqual(offerFor(store.me, vehicleInfo(STARTERS[0]), RED), { do: 'save', price: MONEY.paint, missing: 1 });
  assert.equal(pay(store, STARTERS[0], RED), false);
  assert.deepEqual(store.me.paints, {});
});
check('buying one in another color', () => {
  const total = first.price + MONEY.paint;
  const almost = player(total - 1);
  assert.deepEqual(offerFor(almost.me, first, RED), { do: 'save', price: total, missing: 1 });
  assert.equal(pay(almost, first.id, RED), false);
  assert.equal(almost.me.cash, total - 1);
  assert.ok(!almost.owns(first.id));
  const store = player(total);
  assert.equal(pay(store, first.id, RED), true);
  assert.equal(store.me.cash, 0);
  assert.equal(store.paintOf(first.id), RED);
});
check('only colors from the list are sold', () => {
  const store = player(10_000);
  for (const color of [0x123456, -1, 0x1000000, 1.5, NaN, Infinity, '#ff0000', {}, undefined]) assert.equal(pay(store, STARTERS[0], color), false, String(color));
  assert.equal(store.me.cash, 10_000);
});

// Saves
const BROKEN = [
  null, undefined, 0, 'x', [], {}, { cash: -50 }, { cash: '9999' }, { cash: Infinity }, { cash: 1e300 }, { cash: NaN }, { cash: { valueOf: () => 5 } },
  { owned: 'all' }, { owned: { length: 3 } }, { owned: ['batmobile', null, 7, '__proto__', 'constructor', first.id, first.id] },
  { vehicle: null }, { vehicle: 'x' }, { vehicle: { car: last.id, paint: RED } }, { vehicle: { car: '__proto__' } }, { vehicle: { car: STARTERS[1], paint: 'red' } },
  { paints: 'red' }, { paints: null }, { paints: [1, 2] }, { paints: { [STARTERS[0]]: -1, [STARTERS[1]]: 0x1000000, [last.id]: RED } }, { owned: [first.id], paints: { [first.id]: RED }, vehicle: { car: first.id } },
  { rides: 'x', hoops: 4, tennis: null, spot: { x: 'a' }, look: 5, name: {}, id: 5, key: null },
];
check('a damaged save never breaks anything or gives anything away', () => {
  for (const save of BROKEN) {
    const me = readProfile(save);
    const says = JSON.stringify(save);
    assert.ok(Number.isInteger(me.cash) && me.cash >= 0 && me.cash < 1e8, `${says}: ${me.cash}`);
    assert.deepEqual(me.owned, VEHICLES.map((v) => v.id).filter((id) => STARTERS.includes(id) || (Array.isArray(save?.owned) && save.owned.includes(id))), says);
    assert.ok(me.owned.includes(me.vehicle.car), says);
    assert.equal(me.vehicle.paint, me.paints[me.vehicle.car] ?? null, says);
    for (const [id, color] of Object.entries(me.paints)) assert.ok(me.owned.includes(id) && Number.isInteger(color) && color >= 0 && color <= 0xffffff, says);
    assert.deepEqual(readProfile(JSON.parse(JSON.stringify(me))), me, 'reading it again changes nothing');
  }
});
check('what was bought is still there next time', () => {
  saved.clear();
  const store = new ProfileStore();
  store.earn(first.price + MONEY.paint + 5, 'ride');
  assert.ok(pay(store, first.id, BLACK));
  // As if the page had crashed right then
  const again = new ProfileStore();
  assert.ok(again.owns(first.id));
  assert.equal(again.paintOf(first.id), BLACK);
  assert.equal(again.me.cash, 5);
  assert.equal(again.me.id, store.me.id);
});
check('a save that is not even text starts over', () => {
  saved.clear();
  saved.set('revere_player', '{"cash": 5000');
  assert.equal(new ProfileStore().me.cash, 0);
});

check('a car off the street is only borrowed', () => {
  saved.clear();
  const store = new ProfileStore();
  store.earn(last.price, 'ride');
  pay(store, last.id, null);
  store.change({ vehicle: { car: last.id, paint: null } });
  store.change({ vehicle: { car: STARTERS[0], paint: null, street: 'crv' } });
  assert.equal(store.card().vehicle.street, 'crv', 'friends see it');
  assert.equal(store.own, last.id, 'the Garage knows what is theirs');
  store.earn(1, 'tip');
  const again = new ProfileStore();
  assert.deepEqual(again.me.vehicle, { car: last.id, paint: null }, 'they are back in their own next time');
  assert.deepEqual(again.me.owned, [...STARTERS, last.id]);
  saved.clear();
});

// Before vehicles had to be bought
check('an old choice gives nobody a vehicle', () => {
  saved.clear();
  saved.set('revere_garage_pick', last.id);
  saved.set('revere_paint', String(RED));
  const { me } = new ProfileStore();
  assert.deepEqual(me.owned, STARTERS);
  assert.deepEqual(me.vehicle, { car: STARTERS[0], paint: null });
  saved.clear();
});
check('the friendly line is only for those who drove something else', () => {
  assert.equal(G.oldPick(last.id), last);
  for (const pick of [null, '', 'batmobile', '__proto__', ...STARTERS]) assert.equal(G.oldPick(pick), null, pick);
});

// Words
check('the shelf shows what is theirs first, and everything once', () => {
  const store = player(1e6);
  pay(store, last.id, null);
  const shelf = G.shelf(store.me).map((v) => v.id);
  assert.deepEqual([...shelf].sort(), VEHICLES.filter((v) => !v.from).map((v) => v.id).sort());
  assert.deepEqual(shelf.slice(0, STARTERS.length + 1), [...STARTERS, last.id]);
});
check('how many rides that is', () => {
  const me = player().me;
  const usual = MONEY.ride.start + MONEY.ride.perKm * G.USUAL_TRIP;
  assert.equal(G.ridesFor(me, 1), 1);
  assert.equal(G.ridesFor(me, usual * 4), 4);
  assert.equal(G.ridesFor({ ...me, rides: { count: 10, earned: 5000 } }, 1500), 3, 'their own average, once there is one');
  assert.equal(G.ridesFor({ ...me, rides: { count: 10, earned: 0 } }, 50), 50, 'free rides do not break it');
  assert.equal(G.ridesWords(1), 'About 1 more ride');
  assert.equal(G.ridesWords(12), 'About 12 more rides');
  assert.equal(G.ridesWords(1234), 'About 1,230 more rides');
});
check('several quick changes make one line', () => {
  const line = new G.MoneyLine();
  assert.equal(line.add(310, 'ride'), '+$310 ride');
  assert.equal(line.add(60, 'tip'), '+$370 ride and tip');
  assert.equal(line.add(1000, 'bet'), '+$1,370');
  assert.equal(line.add(-4500, 'car'), '-$4,500', 'money going out is another matter');
  assert.equal(line.add(-250, 'paint'), '-$4,750');
  line.end();
  assert.equal(line.add(60, 'tip'), '+$60 tip');
  assert.equal(line.add(-250, 'paint'), '-$250 paint');
});
check('the Garage has news when there is enough for something new', () => {
  const store = player(first.price);
  assert.equal(G.newlyAffordable(store.me, first.price - 1), first);
  assert.equal(G.newlyAffordable(store.me, first.price), null, 'they have seen it');
  pay(store, first.id, null);
  store.earn(first.price, 'ride');
  assert.equal(G.newlyAffordable(store.me, 0), null, 'they have it');
});

check('the Garage opens on something to save for until there is a first purchase', () => {
  const store = player(last.price);
  assert.equal(G.firstWish(store.me), first);
  pay(store, last.id, null);
  assert.equal(G.firstWish(store.me), null);
});

// Every way through the shop, at random, against a ledger kept here
check('money and vehicles never come from nowhere', () => {
  let seed = 20261224;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  const one = (list) => list[Math.floor(random() * list.length)];
  for (let game = 0; game < 60; game++) {
    const store = player();
    let cash = 0;
    const owned = new Set(STARTERS);
    const paints = {};
    for (let i = 0; i < 400; i++) {
      const v = one(VEHICLES);
      const paint = random() < 0.5 ? null : one(PAINTS).color;
      const what = random();
      if (what < 0.3) {
        const sum = Math.floor(random() * 9000);
        store.earn(sum, 'ride');
        cash += sum;
      } else if (what < 0.85) {
        const mine = owned.has(v.id);
        const cost = (mine ? 0 : v.price) + (paint === null || (mine && paint === (paints[v.id] ?? null)) ? 0 : MONEY.paint);
        const worth = mine ? paint !== (paints[v.id] ?? null) : !v.from;
        const paid = pay(store, v.id, paint);
        assert.equal(paid, worth && cost <= cash, `${v.id} for ${cost} with ${cash}`);
        if (paid) {
          cash -= cost;
          owned.add(v.id);
          if (paint === null) delete paints[v.id];
          else paints[v.id] = paint;
        }
      } else if (what < 0.86) {
        // Won, in the story
        if (v.from) store.unlock(v.id), owned.add(v.id);
      } else store.change({ vehicle: { car: v.id, paint } });
      assert.equal(store.me.cash, cash);
      assert.deepEqual(new Set(store.me.owned), owned);
      assert.deepEqual(store.me.paints, paints);
      assert.ok(owned.has(store.me.vehicle.car));
      assert.equal(store.me.vehicle.paint, paints[store.me.vehicle.car] ?? null);
    }
  }
});

/** The test commands on a player with this save, and what the game was told to do. */
const tester = (save = {}) => {
  const profile = new ProfileStore(true);
  profile.replace(save);
  const log = [];
  const on = new Set(['guns']);
  let kept = null;
  const game = { profile, whyStay: () => game.stay ?? null, stay: null, go: (to) => (log.push(`go ${to}`), to === 'nowhere' ? null : 'Hill Park'), toRange: () => log.push('range'), getIn: () => log.push('in'), isOn: (what) => on.has(what), turn: (what, yes) => (log.push(`${what} ${yes}`), yes ? on.add(what) : on.delete(what)), time: (to) => log.push(to), weather: (to) => log.push(to), season: (to) => log.push(to), where: () => 'Revere Street, x 1, z 2', clean: () => log.push('clean'), startOver: () => log.push('over'), before: () => kept, keep: () => (kept ??= profile.me), restore: () => profile.replace(kept), off: () => log.push('off') };
  return { profile, log, on, game, kept: () => kept, type: (text) => G.runCommand(text, game) };
};
const RICH = { cash: 800, owned: ['camry', 'bicycle', 'ferrari458'], vehicle: { car: 'ferrari458', paint: 0xff0000 }, paints: { ferrari458: 0xff0000 }, intro: 'done', tutorial: 'done', rides: { count: 9, earned: 2000 }, hoops: { won: 4, lost: 1, streak: 2, bestStreak: 3, friends: 1 }, tennis: { won: 1, lost: 0, streak: 1, bestStreak: 1, friends: 0 } };

check('test commands: money', () => {
  const t = tester(RICH);
  for (const [typed, cash] of [['/money 5000', 5800], ['money $1,200', 7000], [' / money 3k ', 10000], ['/MONEY -1000', 9000], ['/money –500', 8500], ['/money -99999', 0]]) {
    assert.ok(t.type(typed).ok, typed);
    assert.equal(t.profile.me.cash, cash, typed);
  }
  for (const typed of ['/money', '/money lots', '/money 0', '/money 1e9', '', '/', '/fly', '/reset', '/reset city', '/unlock', '/unlock boat', '/rides -2', '/go', '/go nowhere', '/guns maybe', '/ammo 5', '/car', '/car boat', '/tune 4', '/tune -1', '/time', '/time 25', '/time 13 pm', '/time 9:75', '/time soon', '/weather', '/weather hail', '/season', '/season rainy']) {
    const was = JSON.stringify(t.profile.me);
    assert.equal(t.type(typed).ok, false, typed);
    assert.equal(JSON.stringify(t.profile.me), was, typed);
  }
});

check('whoever waits at a court writes while the player is on the way there', () => {
  for (const { name, texts, back } of KINGS) {
    assert.equal(texts.length, 3, name);
    for (const says of [...texts.map((t) => t.says), back]) assert.ok(says.length <= 62, `too long to read while driving: ${says}`);
  }
  const all = KINGS.flatMap((k) => [...k.texts.map((t) => t.says), k.back]);
  assert.equal(new Set(all).size, all.length, 'nobody says the same twice');

  /** Drives from one distance to another, and says when messages came: [number, seconds, meters to go]. */
  const drive = (from, to, speed, going, way = new G.OnTheWay(3)) => {
    const came = [];
    for (let t = 0, far = from; far > to; t += 0.05, far -= speed * 0.05) {
      const n = way.next(0.05, far, going);
      if (n !== null) came.push([n, t, far]);
    }
    return came;
  };
  for (const speed of [12, 20, 40]) {
    const came = drive(3200, 20, speed, true);
    assert.deepEqual(came.map(([n]) => n), [0, 1, 2], `at ${speed} m/s`);
    assert.ok(came[0][1] < 12 && came.every(([, t], i) => i === 0 || t - came[i - 1][1] >= 11 - 0.1) && came[2][2] > 90, String(came));
  }
  assert.ok(drive(400, 20, 13, true).length >= 2, 'a short way has fewer');
  assert.equal(drive(60, 0, 5, true).length, 0, 'none once they are there');
  assert.equal(drive(4000, 1100, 20, false).length, 0, 'none for somebody who just drives around');
  assert.ok(drive(3000, 20, 14, false).length >= 2, 'also without the GPS, once it is clear where they are going');
  // Somewhere else first, then there
  const way = new G.OnTheWay(3);
  drive(5000, 900, 20, false, way);
  const came = drive(900, 20, 14, true, way);
  assert.ok(came.length === 3 && came[1][2] < 650, String(came));
});

check('test commands: vehicles, rides and resets', () => {
  const t = tester(RICH);
  assert.ok(t.type('/unlock lambo').ok && t.profile.owns('aventador') && t.profile.me.owned.length === 4);
  assert.ok(t.type('/unlock all').ok && t.profile.me.owned.length === VEHICLES.length);
  assert.ok(t.type('/rides 2').ok && t.profile.me.rides.count === 2 && t.profile.me.rides.earned === 2000);
  assert.ok(t.type('/reset vehicles').ok);
  assert.deepEqual([t.profile.me.owned, t.profile.me.vehicle, t.profile.me.paints, t.profile.me.cash], [[...STARTERS], { car: 'camry', paint: null }, {}, 800]);
  assert.ok(t.type('/reset tutorial').ok && t.profile.me.tutorial === 'todo' && t.profile.me.kings === 0);
  for (const [typed, kings, tutorial, where] of [['/story 1', 0, 'skipped', 'Hill Park'], ['/story 3', 2, 'done', 'Lincoln School'], ['/story sock', 4, 'done', 'Gibson Park'], ['/story mike', 5, 'done', 'Cris, Mike and Will are'], [`/story ${KINGS.length}`, KINGS.length - 1, 'done', 'Gibson Park']]) {
    const { text, ok } = t.type(typed);
    assert.ok(ok && text.includes(where), `${typed}: ${text}`);
    assert.deepEqual([t.profile.me.kings, t.profile.me.tutorial], [kings, tutorial], typed);
  }
  for (const typed of ['/story', '/story 0', '/story 99', '/story 1.5', '/story batman']) assert.equal(t.type(typed).ok, false, typed);
  assert.ok(t.type('/reset records').ok && t.profile.me.hoops.won + t.profile.me.tennis.won + t.profile.me.rides.count === 0);
  assert.ok(t.type('/reset money').ok && t.profile.me.cash === 0);
  assert.equal(t.profile.me.id, t.kept().id, 'still the same player');
  assert.ok(t.type('/restore').ok);
  assert.deepEqual([t.profile.me.cash, t.profile.me.owned.length, t.profile.me.hoops.won, t.profile.me.tutorial], [800, 3, 4, 'done'], 'as before the first command');
  assert.equal(tester(RICH).type('/restore').ok, false, 'nothing to bring back');
});

check('test commands: what can be on or off', () => {
  const t = tester(RICH);
  t.on.clear();
  assert.match(t.type('/ammo on').text, /guns on/i, 'without guns there is nothing to load');
  assert.match(t.type('/go range').text, /guns on/i);
  assert.match(t.type('/unlock pistol').text, /guns on/i, 'and a gun is no use yet');
  assert.ok(t.type('/guns on').ok && t.on.has('guns') && t.type('/ammo').ok && t.on.has('ammo'), 'without a word it is the other way round');
  assert.ok(t.type('/ammo').ok && !t.on.has('ammo') && t.type('/boost on').ok && t.type('/boost on').ok && t.on.has('boost'));
  assert.ok(t.type('/go range').ok && t.log.at(-1) === 'range' && t.type('/guns off').ok && !t.on.has('guns'));
});

check('with the test command the boost never runs out', () => {
  const boost = new G.Boost();
  boost.endless = true;
  for (let i = 0; i < 60 * 30; i++) assert.equal(boost.update(1 / 60, { lasts: 3, refills: 15 }, true, false), true);
  assert.equal(boost.update(1 / 60, null, true, false), false, 'but there is none where there is no tank');
  boost.endless = false;
  for (let i = 0; i < 60 * 5; i++) boost.update(1 / 60, { lasts: 3, refills: 15 }, true, false);
  assert.ok(boost.empty);
});

check('test commands: the city', () => {
  const t = tester(RICH);
  const last = (typed) => (assert.ok(t.type(typed).ok, typed), t.log.at(-1));
  for (const [typed, hour, words] of [['/time 9 pm', 21, '9:00 PM'], ['/time 21:30', 21.5, '9:30 PM'], ['/time 12:05am', 5 / 60, '12:05 AM'], ['/time noon', 12, '12:00 PM'], ['/time 6', 6, '6:00 AM'], ['/time 6 a.m.', 6, '6:00 AM'], ['/time midnight', 0, '12:00 AM']]) {
    assert.deepEqual(last(typed), { by: 'clock', hour }, typed);
    assert.ok(t.type(typed).text.includes(words), t.type(typed).text);
  }
  assert.deepEqual([last('/time sunset'), last('/time real'), last('/weather snow'), last('/weather fog'), last('/weather real'), last('/season autumn'), last('/season real')], [{ by: 'look', time: 'golden' }, { by: 'sun' }, 'snow', 'mist', 'auto', 'fall', null]);
  assert.match(t.type('/where').text, /Revere Street/);
  assert.equal(last('/clean'), 'clean');
});

check('test commands: into any vehicle, tuned as far as it goes', () => {
  const t = tester(RICH);
  assert.ok(t.type('/car supra').ok && t.profile.owns('supra') && t.profile.me.vehicle.car === 'supra' && t.log.at(-1) === 'in' && t.profile.me.cash === 800);
  assert.match(t.type('/tune max').text, /250 mph/);
  assert.equal(t.profile.tuneOf('supra'), 3);
  assert.ok(t.type('/tune 1').ok && t.profile.tuneOf('supra') === 1 && t.type('/tune 0').ok && t.profile.tuneOf('supra') === 0);
  assert.ok(t.type('/car bicycle').ok && t.type('/tune max').ok === false, 'nobody tunes a bicycle');
  assert.ok(t.type('/drive bmw').ok && t.profile.me.vehicle.car === 'bmwx5', 'another word for the same');
  t.game.stay = 'Drop off your passenger first';
  assert.equal(t.type('/car camry').ok, false);
  assert.equal(t.profile.me.vehicle.car, 'bmwx5');
});

check('test commands: with a passenger in the back', () => {
  const t = tester(RICH);
  t.game.stay = 'Drop off your passenger first';
  for (const typed of ['/go hill park', '/reset vehicles', '/reset tutorial']) assert.deepEqual(t.type(typed), { text: 'Drop off your passenger first.', ok: false }, typed);
  assert.ok(t.type('/money 5').ok);
});

check('test commands: every example works', () => {
  assert.equal(new Set(G.COMMANDS.map((c) => c.example)).size, G.COMMANDS.length);
  assert.ok(G.COMMANDS.every((c) => Boolean(c.turns) === c.example.endsWith(' on') && Boolean(c.turns) === Boolean(c.undoes)));
  for (const { example, does } of G.COMMANDS) {
    assert.ok(does.length < 90 || example.startsWith('/story'), `too long for a phone: ${does}`);
    const t = tester(RICH);
    t.game.keep();
    assert.ok(t.type(example).ok, example);
  }
});

// The Armory
const { GUNS, gunOffer, gunWords, askGun, payGun, newGun, gunInfo, GUN_FACTS } = G;
check('nobody has a gun at first, and Jason gives them his', () => {
  const store = player(0);
  assert.deepEqual([store.me.guns, store.me.gun], [[], null]);
  const [jason] = KINGS;
  assert.equal(jason.arms, 'pistol');
  assert.equal(gunInfo(jason.arms).from, jason.name, 'the Armory says who has it');
  store.arm(jason.arms);
  assert.deepEqual([store.me.guns, store.me.gun], [['pistol'], 'pistol']);
  assert.equal(gunOffer(store.me, gunInfo('pistol')).do, 'take');
});
check('whoever beat him before there were guns has it too', () => {
  assert.deepEqual(readProfile({ tutorial: 'done', kings: 3 }).guns, ['pistol']);
  assert.deepEqual(readProfile({ tutorial: 'done' }).guns, ['pistol']);
  assert.deepEqual(readProfile({ tutorial: 'skipped', cash: 9000 }).guns, []);
  const { guns, gun } = readProfile({ kings: 2, tutorial: 'done', guns: ['rifle'], gun: 'rifle' });
  assert.deepEqual([guns, gun], [['pistol', 'rifle'], 'rifle']);
});
check('buying a gun takes the money once and puts it in hand', () => {
  const smg = gunInfo('smg');
  const store = player(smg.price + 10);
  assert.deepEqual(gunOffer(store.me, smg), { do: 'buy', price: smg.price });
  assert.match(askGun(store.me, smg).after, /\$10 left/);
  assert.equal(payGun(store, 'smg'), true);
  assert.deepEqual([store.me.cash, store.me.guns, store.me.gun], [10, ['smg'], 'smg']);
  store.earn(smg.price, 'ride');
  assert.equal(payGun(store, 'smg'), false, 'not twice');
  assert.equal(store.me.cash, smg.price + 10);
});
check('and nothing without it', () => {
  for (const g of GUNS) {
    const store = player(g.price - 1);
    assert.deepEqual(gunOffer(store.me, g), { do: 'save', price: g.price, missing: 1 });
    assert.equal(payGun(store, g.id), false);
    assert.deepEqual([store.me.cash, store.me.guns], [g.price - 1, []]);
  }
  assert.equal(payGun(player(99999), 'bazooka'), false);
  assert.equal(payGun(player(99999), '__proto__'), false);
});
check('only a gun of theirs is taken out', () => {
  const store = player(0);
  store.arm('pistol');
  store.change({ gun: 'rifle' });
  assert.equal(store.me.gun, 'pistol');
  store.arm('rifle');
  assert.equal(store.me.gun, 'rifle', 'the new one first');
  store.change({ gun: 'pistol' });
  assert.equal(store.me.gun, 'pistol');
  store.change({ gun: null });
  assert.equal(store.me.gun, 'pistol');
});
check('a damaged save gives nobody a gun', () => {
  for (const guns of ['rifle', { length: 4 }, null, 7, ['bazooka', null, '__proto__', 5]]) assert.deepEqual([readProfile({ guns }).guns, readProfile({ guns, gun: 'rifle' }).gun], [[], null], JSON.stringify(guns));
  const twice = readProfile({ guns: ['rifle', 'smg', 'rifle'], gun: 'shotgun' });
  assert.deepEqual([twice.guns, twice.gun], [['smg', 'rifle'], 'smg']);
});
check('what was bought is still there next time, guns too', () => {
  saved.clear();
  const store = new ProfileStore();
  store.earn(20000, 'ride');
  assert.ok(payGun(store, 'rifle'));
  const again = new ProfileStore();
  assert.deepEqual([again.me.guns, again.me.gun, again.me.cash], [['rifle'], 'rifle', 5000]);
  saved.clear();
});
check('the Armory says it when something new can be paid', () => {
  assert.equal(newGun(player(3000).me, 0).id, 'smg');
  assert.equal(newGun(player(3000).me, 3000), null, 'once');
  assert.equal(newGun(player(16000).me, 5000).id, 'rifle');
  const store = player(16000);
  store.arm('rifle');
  assert.equal(newGun(store.me, 5000).id, 'hunter', 'not what they have');
});
check('the prices go up with what a gun can do, and the facts say what is true', () => {
  assert.deepEqual(GUNS.map((g) => g.price), [250, 1500, 3000, 4500, 6000, 9000, 12000, 15000, 20000, 26000, 40000]);
  assert.equal(MONEY.tutorialSkipped, GUNS[0].price, 'whoever skips the first game can have the pistol right away');
  const says = GUNS.map((g) => GUN_FACTS.map(({ words }) => words(g)));
  assert.deepEqual(says[0], ['2 hits drop a target', '4 shots a second', 'Full power up to 70 feet', '12 rounds, 1.4 s to load']);
  const of = (id) => says[GUNS.findIndex((g) => g.id === id)];
  assert.deepEqual(of('shotgun'), ['1 hit drops a target', '1 shot a second', 'Full power up to 25 feet', '6 shells, 2.5 s to load']);
  assert.deepEqual(of('hunter'), ['1 hit drops a target', 'A shot every 1.3 seconds', 'Full power up to 360 feet', '5 rounds, 2.6 s to load']);
  for (const words of says.flat()) assert.ok(words.length <= 32, words);
  // Everyone is the best at something
  const best = GUN_FACTS.map(({ value }) => GUNS.reduce((a, b) => (value(b) > value(a) ? b : a)).id);
  assert.deepEqual(best.slice(0, 3), ['shotgun', 'smg', 'sniper']);
  assert.match(gunWords(player(0).me, GUNS[0]).line, /beat Jason/);
  assert.match(gunWords(player(0).me, GUNS[1]).line, /more rides/);
});
check('test commands: guns', () => {
  const t = tester(RICH);
  assert.ok(t.type('/unlock guns').ok);
  assert.deepEqual(t.profile.me.guns, GUNS.map((g) => g.id));
  assert.ok(t.type('/reset guns').ok);
  assert.deepEqual(t.profile.me.guns, t.profile.me.kings > 0 ? ['pistol'] : []);
  assert.ok(t.type('/unlock rifle').ok && t.profile.has('rifle'));
  assert.ok(t.type('/unlock sniper rifle').ok && t.profile.has('sniper'));
});

check('a save put in place of another tells only what changed', () => {
  const store = player(100);
  let heard = null;
  store.on(({ changed }) => (heard = [...changed]));
  store.replace({ ...store.me, name: 'Somebody Else' });
  assert.deepEqual(heard, ['name']);
});

const hours = (price) => (price / 150 / 60).toFixed(1);
console.log(`${VEHICLES.length} vehicles, from ${G.ridesWords(G.ridesFor(player().me, first.price)).toLowerCase()} for the ${first.name} to ${hours(last.price)} hours in the first car for the ${last.name}`);
for (const p of problems) console.log(`  ${p}`);
console.log(problems.length ? `verify:money FAILED: ${problems.length} of ${done + problems.length}` : `verify:money PASSED: ${done} checks`);
// The game's loading helpers keep a message channel open, which would keep node waiting
process.exit(problems.length ? 1 : 0);
