import { getTerrainHeight } from '../data/elevation';
import type { RoadData } from '../data/revereCity';
import { RIDE_PLACES } from '../data/rideStories';
import { isWater } from '../data/water';
import type { CallSpec } from '../data/dispatchCalls';
import { shortStreetName } from './gpsGuide';
import { headingOf, type StreetNetwork, type StreetRoute, wrapAngle } from './streetNetwork';
import { bump, guideLane, wayAlong } from './trafficStreets';

/**
 * A fleeing suspect vehicle driven purely in math (no three.js, no DOM) along Revere's real StreetNetwork.
 * Checked headlessly by `npm run verify:dispatch`.
 */

export interface PursuitPlayer {
  x: number;
  z: number;
  heading: number;
  speed: number;
  siren: boolean;
  onCar: boolean;
}

export interface SuspectStep {
  /** True on the frame a cruiser-to-suspect PIT impact lands. */
  pit: boolean;
  /** Impact strength (0..1) when `pit` is true. */
  pitForce: number;
  /** Push vector to nudge the player's cruiser out of overlap. */
  pushX: number;
  pushZ: number;
  /** True when the player is actively pinning/boxing the suspect this frame. */
  boxing: boolean;
  /** Meters between cruiser and suspect. */
  distance: number;
}

export interface SuspectSpawn {
  x: number;
  z: number;
  heading: number;
  street: string;
  road: number;
}

/** Distance thresholds (m). */
const CLOSE_REACH = 16;
const TAIL_REACH = 24;
const PIN_SPEED = 7.5;
const ESCAPE_DIST = 430;
const ESCAPE_HOLD = 12;
const CHASE_LIMIT = 135;
const PIT_COOLDOWN = 1.15;

/** Suspect collision radius (fits trafficStreets.bump). */
const SUSPECT_RADIUS = 1.75;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Anchor {
  x: number;
  z: number;
  name: string;
}

/** Known drivable spots around Revere used as escape targets (far apart, always on valid streets). */
const ANCHORS: readonly Anchor[] = RIDE_PLACES.map((p) => ({ x: p.at[0], z: p.at[1], name: p.name }));

/** Picks a valid street spawn spot for a suspect, 170–480 m from the player and reachable by road. */
export function pickSuspectSpawn(
  network: StreetNetwork,
  roads: readonly RoadData[],
  player: { x: number; z: number; heading: number },
  random: () => number = Math.random
): SuspectSpawn | null {
  const from = network.nearest(player.x, player.z, player.heading);
  if (!from) return null;

  // Prefer anchors at medium distance first so the player sees action quickly
  const candidates: Anchor[] = [];
  for (const a of ANCHORS) {
    const d = Math.hypot(a.x - player.x, a.z - player.z);
    if (d >= 165 && d <= 580) candidates.push(a);
  }
  if (candidates.length < 6) {
    for (const a of ANCHORS) {
      const d = Math.hypot(a.x - player.x, a.z - player.z);
      if (d >= 140 && d <= 1100 && !candidates.includes(a)) candidates.push(a);
    }
  }

  const tryPoint = (tx: number, tz: number, maxRoute: number): SuspectSpawn | null => {
    const spot = network.nearest(tx, tz);
    if (!spot || spot.away > 35) return null;
    const road = roads[spot.road];
    if (!road || !road.n || road.t === 0) return null; // skip unnamed ramps & highway bridges
    if (isWater(spot.x, spot.z)) return null;
    const d = Math.hypot(spot.x - player.x, spot.z - player.z);
    if (d < 140 || d > 680) return null;
    const route = network.route(from, spot, player.heading);
    if (!route || route.length < 140 || route.length > maxRoute) return null;

    // Orient suspect along the street, preferring away from the player
    const awayHeading = headingOf(spot.x - player.x, spot.z - player.z);
    const roadPts = road.p;
    let segH = awayHeading;
    if (roadPts.length >= 2) {
      let bestD = Infinity;
      for (let i = 1; i < roadPts.length; i++) {
        const mx = (roadPts[i - 1][0] + roadPts[i][0]) * 0.5;
        const mz = (roadPts[i - 1][1] + roadPts[i][1]) * 0.5;
        const md = Math.hypot(mx - spot.x, mz - spot.z);
        if (md < bestD) {
          bestD = md;
          segH = headingOf(roadPts[i][0] - roadPts[i - 1][0], roadPts[i][1] - roadPts[i - 1][1]);
        }
      }
      if (!road.ow && Math.cos(segH - awayHeading) < 0) segH = wrapAngle(segH + Math.PI);
    }

    return {
      x: spot.x,
      z: spot.z,
      heading: segH,
      street: shortStreetName(road.n) || road.n,
      road: spot.road,
    };
  };

  for (let attempt = 0; attempt < 40; attempt++) {
    let tx: number;
    let tz: number;
    if (attempt < 24 && candidates.length > 0) {
      const pick = candidates[Math.floor(random() * candidates.length)];
      tx = pick.x + (random() - 0.5) * 45;
      tz = pick.z + (random() - 0.5) * 45;
    } else {
      const ang = player.heading + (random() - 0.5) * Math.PI * 1.8;
      const dist = 180 + random() * 360;
      tx = player.x + Math.sin(ang) * dist;
      tz = player.z - Math.cos(ang) * dist;
    }
    const found = tryPoint(tx, tz, attempt < 24 ? 1200 : 1650);
    if (found) return found;
  }

  // Deterministic sweep over anchors so coastal one-way corridors always find a valid callout
  for (const a of candidates) {
    const found = tryPoint(a.x, a.z, 1800);
    if (found) return found;
  }
  return null;
}

export class DispatchSuspect {
  public x: number;
  public y: number;
  public z: number;
  public heading: number;
  public speed: number;
  public steer = 0;
  public braking = false;
  /** 0..1 bust progress meter. Hits 1 when suspect is stopped/busted. */
  public bust = 0;
  /** Seconds the suspect has been out of visual range (> ESCAPE_DIST). */
  public farTime = 0;
  /** Total seconds spent in pursuit. */
  public elapsed = 0;
  /** Current street name the suspect is on. */
  public street: string;
  /** True once busted (car stops cleanly with hazards). */
  public stopped = false;
  /** True if the suspect got away. */
  public escaped = false;
  /** How many PIT impacts the player landed. */
  public pits = 0;

  private route: StreetRoute | null = null;
  private seg = 0;
  private segDist = 0;
  private laneOffset = 0;
  private stunLeft = 0;
  private pitCooldown = 0;
  private wobblePhase = 0;
  private replanIn = 0;
  private streetCheckIn = 0;

  constructor(
    private readonly network: StreetNetwork,
    private readonly roads: readonly RoadData[],
    public readonly spec: CallSpec,
    spawn: SuspectSpawn,
    private readonly random: () => number = Math.random
  ) {
    this.x = spawn.x;
    this.z = spawn.z;
    this.y = getTerrainHeight(spawn.x, spawn.z);
    this.heading = spawn.heading;
    this.speed = spec.speed * 0.55;
    this.street = spawn.street;
    const road = roads[spawn.road];
    if (road) {
      const dir = wayAlong(road, spawn.x, spawn.z, Math.sin(spawn.heading), -Math.cos(spawn.heading));
      this.laneOffset = guideLane(road, dir);
      this.x += Math.cos(spawn.heading) * this.laneOffset;
      this.z += Math.sin(spawn.heading) * this.laneOffset;
      this.y = getTerrainHeight(this.x, this.z);
    }
  }

  /** Fraction of escape countdown remaining (0 = safe, 1 = about to escape). */
  public get escapeProgress(): number {
    return clamp(Math.max(this.farTime / ESCAPE_HOLD, Math.max(0, this.elapsed - (CHASE_LIMIT - 20)) / 20), 0, 1);
  }

  /** Seconds remaining before chase times out. */
  public get timeLeft(): number {
    return Math.max(0, CHASE_LIMIT - this.elapsed);
  }

  public update(dt: number, player: PursuitPlayer): SuspectStep {
    const out: SuspectStep = { pit: false, pitForce: 0, pushX: 0, pushZ: 0, boxing: false, distance: Math.hypot(this.x - player.x, this.z - player.z) };
    if (dt <= 0) return out;
    const step = Math.min(dt, 0.1);

    if (this.stopped || this.escaped) {
      this.speed = Math.max(0, this.speed - 14 * step);
      this.braking = this.speed > 0.4;
      this.steer *= 0.85;
      if (this.speed > 0.05) {
        this.x += Math.sin(this.heading) * this.speed * step;
        this.z -= Math.cos(this.heading) * this.speed * step;
        this.y = getTerrainHeight(this.x, this.z);
      }
      out.distance = Math.hypot(this.x - player.x, this.z - player.z);
      return out;
    }

    this.elapsed += step;
    if (this.stunLeft > 0) this.stunLeft = Math.max(0, this.stunLeft - step);
    if (this.pitCooldown > 0) this.pitCooldown = Math.max(0, this.pitCooldown - step);
    if (this.replanIn > 0) this.replanIn = Math.max(0, this.replanIn - step);

    // Ensure we always have an active escape route along real streets
    if (!this.route || this.seg >= this.route.points.length - 1) {
      this.planEscape(player);
    } else if (this.replanIn <= 0 && this.remainingRoute() < 110) {
      this.planEscape(player);
    }

    // Desired speed based on corner sharpness, distance to player, stun, and blocking
    const cornerSpeed = this.cornerSpeedLimit();
    const dist = out.distance;

    // Gentle rubber-banding so chases stay intense instead of impossible or boring:
    // if player is far behind, suspect eases slightly; up close, suspect floors it
    let pace = this.spec.speed;
    if (dist > 140) pace *= 0.78;
    else if (dist > 85) pace *= 0.88;
    else if (dist < 42 && player.siren) pace *= 1.05;

    // Check if player is right in front of the suspect blocking their path
    const fx = Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const relX = player.x - this.x;
    const relZ = player.z - this.z;
    const ahead = relX * fx + relZ * fz;
    const side = Math.abs(-relX * fz + relZ * fx);
    const blockedAhead = player.onCar && ahead > 1.5 && ahead < 13 && side < 3.4;

    if (blockedAhead) pace = Math.min(pace, Math.max(1.5, Math.abs(player.speed) * 0.65));
    if (this.stunLeft > 0) pace = Math.min(pace, 4.5 + (1 - this.stunLeft / 1.7) * 7);

    const targetSpeed = Math.min(pace, cornerSpeed);
    const accel = this.stunLeft > 0 ? 4.5 : 8.5;
    const decel = blockedAhead ? 16 : 12.5;
    if (this.speed < targetSpeed) {
      this.speed = Math.min(targetSpeed, this.speed + accel * step);
      this.braking = false;
    } else {
      this.braking = this.speed - targetSpeed > 2.2;
      this.speed = Math.max(targetSpeed, this.speed - decel * step);
    }

    // Advance along current route segment
    this.advanceAlongRoute(step);

    // Physical cruiser-vs-suspect bump / PIT detection
    if (player.onCar && Math.abs(this.x - player.x) + Math.abs(this.z - player.z) < 10) {
      const hit = bump({ x: this.x, z: this.z, heading: this.heading, radius: SUSPECT_RADIUS }, player.x, player.z, 1.7);
      if (hit) {
        const push = bump({ x: this.x, z: this.z, heading: this.heading, radius: SUSPECT_RADIUS }, player.x, player.z, 1.35);
        if (push) {
          out.pushX = push.x;
          out.pushZ = push.z;
        }
        const pvx = Math.sin(player.heading) * player.speed;
        const pvz = -Math.cos(player.heading) * player.speed;
        const svx = Math.sin(this.heading) * this.speed;
        const svz = -Math.cos(this.heading) * this.speed;
        const relSpeed = Math.hypot(pvx - svx, pvz - svz);
        if (this.pitCooldown <= 0 && (relSpeed > 2.6 || Math.abs(player.speed) > 6)) {
          const force = clamp((relSpeed + Math.abs(player.speed) * 0.3) / 22, 0.3, 1);
          this.pitCooldown = PIT_COOLDOWN;
          this.stunLeft = 1.15 + force * 0.7;
          this.wobblePhase = 1;
          this.speed *= clamp(0.48 - force * 0.18, 0.25, 0.55);
          this.bust = clamp(this.bust + 0.28 + force * 0.16, 0, 1);
          this.pits++;
          out.pit = true;
          out.pitForce = force;
        } else {
          // Grinding side-by-side also drains suspect momentum
          this.speed = Math.max(1.5, this.speed - 9 * step);
        }
      }
    }

    // Box-in / close pursuit bust meter
    const newDist = Math.hypot(this.x - player.x, this.z - player.z);
    out.distance = newDist;

    if (player.onCar && newDist < CLOSE_REACH) {
      const sirenBonus = player.siren ? 1.25 : 0.85;
      const pinned = this.speed < PIN_SPEED || blockedAhead || this.stunLeft > 0;
      const rate = (pinned ? 0.38 : 0.22) * sirenBonus;
      this.bust = clamp(this.bust + rate * step, 0, 1);
      out.boxing = true;
    } else if (player.onCar && newDist < TAIL_REACH && player.siren && this.speed < 15) {
      this.bust = clamp(this.bust + 0.12 * step, 0, 1);
      out.boxing = true;
    } else if (newDist > 30) {
      // Slow decay when player loses proximity (keeps PIT progress rewarding)
      this.bust = Math.max(0, this.bust - 0.055 * step);
    }

    // Check bust completion
    if (this.bust >= 1) {
      this.bust = 1;
      this.stopped = true;
      this.braking = true;
      return out;
    }

    // Escape check: too far away for too long, or overall chase timer expired
    if (newDist > ESCAPE_DIST) this.farTime += step;
    else this.farTime = Math.max(0, this.farTime - step * 1.5);

    if (this.farTime >= ESCAPE_HOLD || this.elapsed >= CHASE_LIMIT) {
      this.escaped = true;
      return out;
    }

    // Periodically refresh current street label for radio & HUD
    if ((this.streetCheckIn -= step) <= 0) {
      this.streetCheckIn = 0.6;
      const spot = this.network.nearest(this.x, this.z, this.heading);
      if (spot) {
        const name = shortStreetName(this.roads[spot.road]?.n ?? '');
        if (name) this.street = name;
      }
    }

    return out;
  }

  /** Picks a fresh escape destination away from the player along Revere's connected street graph. */
  private planEscape(player: PursuitPlayer): void {
    this.replanIn = 2.5;
    const here = this.network.nearest(this.x, this.z, this.heading);
    if (!here) return;

    const awayX = this.x - player.x;
    const awayZ = this.z - player.z;
    const awayLen = Math.hypot(awayX, awayZ) || 1;
    const ux = awayX / awayLen;
    const uz = awayZ / awayLen;

    // Score anchors: prefer destinations roughly away from the player, 350–1200 m from suspect
    let bestRoute: StreetRoute | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < 10; i++) {
      const a = ANCHORS[Math.floor(this.random() * ANCHORS.length)];
      const dx = a.x - this.x;
      const dz = a.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 260 || d > 1600) continue;
      const dotAway = (dx * ux + dz * uz) / d;
      const dotForward = (dx * Math.sin(this.heading) - dz * Math.cos(this.heading)) / d;
      const evasiveJitter = (this.random() - 0.5) * (0.4 + this.spec.evasive * 0.9);
      const score = dotAway * 1.1 + dotForward * 0.7 + evasiveJitter;
      if (score <= bestScore) continue;

      const dest = this.network.nearest(a.x, a.z);
      if (!dest || dest.away > 35) continue;
      const r = this.network.route(here, dest, this.heading);
      if (!r || r.points.length < 2 || r.length < 220) continue;
      bestScore = score;
      bestRoute = r;
    }

    if (bestRoute) {
      this.route = bestRoute;
      this.seg = 0;
      this.segDist = 0;
    }
  }

  private remainingRoute(): number {
    if (!this.route) return 0;
    let total = 0;
    for (let i = Math.max(1, this.seg + 1); i < this.route.points.length; i++) {
      const a = this.route.points[i - 1];
      const b = this.route.points[i];
      total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return total;
  }

  /** Looks ~45 m ahead along the route to brake realistically for tight street corners. */
  private cornerSpeedLimit(): number {
    if (!this.route || this.seg >= this.route.points.length - 2) return this.spec.speed;
    const pts = this.route.points;
    let look = 0;
    let sharpest = 0;
    let prevH = this.heading;
    for (let i = this.seg; i < pts.length - 1 && look < 52; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.5) continue;
      const h = headingOf(b[0] - a[0], b[1] - a[1]);
      const turn = Math.abs(wrapAngle(h - prevH));
      if (turn > sharpest) sharpest = turn;
      prevH = h;
      look += len;
    }
    if (sharpest > 1.05) return 9.5;
    if (sharpest > 0.65) return 13.5;
    if (sharpest > 0.35) return 18.5;
    return this.spec.speed * 1.1;
  }

  private advanceAlongRoute(step: number): void {
    const move = this.speed * step;
    if (!this.route || this.seg >= this.route.points.length - 1) {
      this.x += Math.sin(this.heading) * move;
      this.z -= Math.cos(this.heading) * move;
      this.y = getTerrainHeight(this.x, this.z);
      return;
    }

    const pts = this.route.points;
    let left = move;
    while (left > 0 && this.seg < pts.length - 1) {
      const a = pts[this.seg];
      const b = pts[this.seg + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) {
        this.seg++;
        this.segDist = 0;
        continue;
      }
      if (this.segDist + left < len) {
        this.segDist += left;
        left = 0;
      } else {
        left -= len - this.segDist;
        this.seg++;
        this.segDist = 0;
      }
    }

    const idx = Math.min(this.seg, pts.length - 2);
    const a = pts[idx];
    const b = pts[idx + 1];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    const t = clamp(this.segDist / len, 0, 1);
    const cx = a[0] + ex * t;
    const cz = a[1] + ez * t;
    const segHeading = headingOf(ex, ez);

    // Offset cleanly into the right-hand driving lane of the current street
    const roadId = this.route.roads[idx];
    const road = roadId >= 0 ? this.roads[roadId] : undefined;
    let wantLane = 1.6;
    if (road) {
      const dir = wayAlong(road, cx, cz, ex / len, ez / len);
      wantLane = guideLane(road, dir);
    }
    this.laneOffset += (wantLane - this.laneOffset) * Math.min(1, step * 5);

    // Smooth steering + subtle fishtail wobble right after a PIT impact
    const rx = Math.cos(segHeading);
    const rz = Math.sin(segHeading);
    const targetX = cx + rx * this.laneOffset;
    const targetZ = cz + rz * this.laneOffset;

    const toTargetH = Math.hypot(targetX - this.x, targetZ - this.z) > 1.2 ? headingOf(targetX - this.x, targetZ - this.z) : segHeading;
    const diff = wrapAngle(toTargetH - this.heading);
    const maxTurn = 4.6 * step;
    const turn = clamp(diff, -maxTurn, maxTurn);

    let wobble = 0;
    if (this.wobblePhase > 0) {
      this.wobblePhase = Math.max(0, this.wobblePhase - step * 1.4);
      wobble = Math.sin(this.wobblePhase * 18) * 0.24 * this.wobblePhase;
    }

    this.heading = wrapAngle(this.heading + turn + wobble * step * 3);
    this.steer = clamp(diff * 1.4, -0.55, 0.55);

    // Blend position smoothly onto the lane point so corners never snap
    const blend = Math.min(1, step * 10);
    this.x += (targetX - this.x) * blend;
    this.z += (targetZ - this.z) * blend;
    this.y = getTerrainHeight(this.x, this.z);
  }
}
