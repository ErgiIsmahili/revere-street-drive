#!/usr/bin/env node
/**
 * Local-first test runner for Revere Street Drive — runs the same verification suites as
 * .github/workflows/checks.yml right on your machine without burning GitHub Actions minutes.
 *
 * Examples:
 *   npm run verify:fast                      # tsc + core fast gates (~10-15s)
 *   npm run verify:local -- --changed        # tsc + verify:city + only suites touched by git diff
 *   npm run verify:local -- --only rooms,accounts,weather
 *   npm run verify:local                     # full Node verify:* suite (matches GitHub `code` job)
 *   npm run verify:local -- --changed --build --smoke
 *   npm run verify:local -- --list
 */

import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ALL_SUITES = [
  'city',
  'driving',
  'braking',
  'aim',
  'riders',
  'streets',
  'houses',
  'gps',
  'end',
  'engine',
  'sounds',
  'dents',
  'autopilot',
  'traffic',
  'pickups',
  'races',
  'people',
  'rooms',
  'accounts',
  'friends',
  'rides',
  'dispatch',
  'money',
  'courts',
  'park',
  'saves',
  'downloads',
  'hoops',
  'celebrations',
  'tennis',
  'sky',
  'weather',
];

const FAST_SUITES = ['city', 'streets', 'accounts', 'weather', 'saves'];

/** Maps changed file path patterns to the matching verify:* suites. */
const FILE_RULES = [
  { re: /^server\/|^wrangler\.jsonc$/, suites: ['rooms', 'accounts', 'weather'] },
  { re: /^src\/net\//, suites: ['rooms', 'accounts', 'friends', 'weather', 'sky'] },
  { re: /^src\/data\/(revere-city|verified-businesses|verifiedOverrides|revereCity|houseSpecs|blockSpecs|streetRoom)/, suites: ['city', 'houses', 'streets', 'end'] },
  { re: /^src\/game\/(revereHouses|revereBlocks|revereLots|cityBuilder|brandBuildings|heroLandmarks|gabledHalls|upperBroadway|pointOfPines|suffolkDowns)/, suites: ['city', 'houses'] },
  { re: /^src\/game\/(easyDriving|drive|carController|carMath|boost|dents|carDamage|impacts)/, suites: ['driving', 'braking', 'races', 'dents', 'riders'] },
  { re: /^src\/game\/(aim|armory|gun|range|shotLook)|^src\/data\/(gun|range)/, suites: ['aim'] },
  { re: /^src\/game\/(engine|motor|crash|cityVoice|citySound|sound|gearbox)|^src\/assets\/engines\//, suites: ['engine', 'sounds'] },
  { re: /^src\/game\/(streetNetwork|streetPaint|gps|autopilot)/, suites: ['streets', 'gps', 'autopilot'] },
  { re: /^src\/game\/traffic/, suites: ['traffic', 'pickups', 'autopilot'] },
  { re: /^src\/game\/(pickup|trash|garbage)|^src\/data\/trash/, suites: ['pickups', 'traffic', 'sounds'] },
  { re: /^src\/game\/race|^src\/data\/race/, suites: ['races'] },
  { re: /^src\/game\/(streetPeople|crowd|npcs|humanCharacter|people)|^src\/data\/streetLife/, suites: ['people', 'riders'] },
  { re: /^src\/game\/(account|profile|save)|^moved\//, suites: ['accounts', 'saves'] },
  { re: /^src\/game\/(friends|openCity|otherPlayers|presence|rideAlong)/, suites: ['friends', 'rooms'] },
  { re: /^src\/game\/ride|^src\/data\/ride/, suites: ['rides', 'money'] },
  { re: /^src\/game\/dispatch|^src\/data\/dispatch/, suites: ['dispatch', 'money'] },
  { re: /^src\/game\/(money|purse|shop|garage|showroom)|^src\/data\/(money|vehicles|tuning)/, suites: ['money', 'dents'] },
  { re: /^src\/data\/(performance|tuning)/, suites: ['money', 'driving', 'braking'] },
  { re: /^src\/game\/(court|park|kings|hoops|rebound|celebrat|basketball)/, suites: ['courts', 'park', 'hoops', 'celebrations'] },
  { re: /^src\/game\/tennis|^src\/data\/tennis/, suites: ['courts', 'tennis'] },
  { re: /^src\/game\/(atmosphere|sun|sky|weather|season|timeControl|ownSky|realWeather)/, suites: ['sky', 'weather'] },
  { re: /^public\/loading\/|^scripts\/loading-places/, suites: ['downloads'] },
];

function changedFiles() {
  const files = new Set();
  const runGit = (args) => {
    try {
      const out = execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      for (const line of out.split('\n')) {
        const f = line.trim();
        if (f) files.add(f);
      }
    } catch {
      // ignore if ref unavailable
    }
  };
  runGit(['diff', '--name-only', 'origin/main...HEAD']);
  runGit(['diff', '--name-only', '--cached']);
  runGit(['diff', '--name-only']);
  runGit(['ls-files', '--others', '--exclude-standard']);
  return [...files];
}

function suitesForFiles(files) {
  const picked = new Set(['city']);
  for (const file of files) {
    // Direct match to scripts/verify-<name>.mjs
    const m = /^scripts\/verify-([a-z0-9-]+)\.mjs$/.exec(file);
    if (m && ALL_SUITES.includes(m[1])) picked.add(m[1]);
    for (const rule of FILE_RULES) {
      if (rule.re.test(file)) {
        for (const s of rule.suites) picked.add(s);
      }
    }
  }
  return ALL_SUITES.filter((s) => picked.has(s));
}

function runStep(label, cmd, args) {
  const t0 = performance.now();
  process.stdout.write(`\n▶ ${label}\n`);
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  const sec = ((performance.now() - t0) / 1000).toFixed(1);
  if (res.status !== 0) {
    console.error(`✗ ${label} FAILED (${sec}s)`);
    return { label, ok: false, sec };
  }
  console.log(`✓ ${label} (${sec}s)`);
  return { label, ok: true, sec };
}

function parseArgs(argv) {
  const opts = { fast: false, changed: false, build: false, smoke: false, list: false, noTsc: false, only: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--fast') opts.fast = true;
    else if (a === '--changed') opts.changed = true;
    else if (a === '--build') opts.build = true;
    else if (a === '--smoke') opts.smoke = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--no-tsc') opts.noTsc = true;
    else if (a === '--only' && argv[i + 1]) opts.only.push(...argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    else if (a.startsWith('--only=')) opts.only.push(...a.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean));
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.list) {
    console.log('Available local suites:');
    for (const s of ALL_SUITES) {
      const fastTag = FAST_SUITES.includes(s) ? ' [fast]' : '';
      console.log(`  - ${s}${fastTag}`);
    }
    return;
  }

  let suites;
  if (opts.only.length > 0) {
    const unknown = opts.only.filter((s) => !ALL_SUITES.includes(s));
    if (unknown.length > 0) {
      console.error(`Unknown suite(s): ${unknown.join(', ')}. Run with --list to see valid suites.`);
      process.exit(1);
    }
    suites = [...new Set(opts.only)];
  } else if (opts.changed) {
    const files = changedFiles();
    suites = suitesForFiles(files);
    console.log(`Changed files (${files.length}): selecting ${suites.length} suite(s): ${suites.join(', ')}`);
  } else if (opts.fast) {
    suites = FAST_SUITES;
  } else {
    suites = ALL_SUITES;
  }

  const tStart = performance.now();
  const results = [];

  if (!opts.noTsc) {
    results.push(runStep('TypeScript (tsc --noEmit)', 'npx', ['tsc', '--noEmit']));
  }
  for (const s of suites) {
    results.push(runStep(`verify:${s}`, 'npm', ['run', `verify:${s}`]));
  }
  if (opts.build) {
    results.push(runStep('build', 'npm', ['run', 'build']));
    results.push(runStep('verify:places', 'npm', ['run', 'verify:places']));
  }
  if (opts.smoke) {
    results.push(runStep('smoke (phone)', 'python3', ['scripts/smoke.py', '--only', 'phone']));
  }

  const totalSec = ((performance.now() - tStart) / 1000).toFixed(1);
  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed in ${totalSec}s`);
  if (failed.length > 0) {
    console.error('Failed steps:', failed.map((r) => r.label).join(', '));
    process.exit(1);
  }
}

main();
