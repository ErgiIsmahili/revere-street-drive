import * as THREE from 'three';
import type { BodyDef } from './carModels';
import { CRACKED, type CarShape, DEAD, DEEPEST, Dents, FURTHEST, HIGH, WIDE } from './dents';
import { isLightMode, isPhoneMode } from './phoneMode';

/** The road surface sits this far above a car's own zero (m). */
const ROAD = 0.16;
/** How long a frame may work on bending the body (ms), and after how many points it looks at the time. */
const BENDS = 3;
const POINTS = 400;

/** The materials that are this car's own, so that marks on them show on no other car. */
export interface Coats {
  paint: THREE.Material;
  head: THREE.Material;
  tail: THREE.Material;
  lens?: THREE.Material;
}

/** What the shaders are told. Shared by all of a car's own materials. */
interface Told {
  dentMap: { value: THREE.DataTexture };
  /** Half the width, the nose, the length, and how high the maps reach. */
  dentSize: { value: THREE.Vector4 };
  /** How far in things move: front, rear, doors. The last one is 0 as long as the car is whole. */
  dentReach: { value: THREE.Vector4 };
  dentLamps: { value: THREE.Vector4 };
}

const VERTEX = /* glsl */ `
uniform mat4 dentCar;
varying vec3 vDentAt;
varying vec3 vDentTo;
varying vec3 vDentX;
varying vec3 vDentY;
varying vec3 vDentZ;
`;
const VERTEX_MAIN = /* glsl */ `#include <begin_vertex>
vDentAt = ( dentCar * vec4( position, 1.0 ) ).xyz;
vDentTo = mat3( dentCar ) * normal;
// The car's own axes as the camera sees them
vDentX = normalize( ( modelViewMatrix * vec4( dentCar[ 0 ].x, dentCar[ 1 ].x, dentCar[ 2 ].x, 0.0 ) ).xyz );
vDentY = normalize( ( modelViewMatrix * vec4( dentCar[ 0 ].y, dentCar[ 1 ].y, dentCar[ 2 ].y, 0.0 ) ).xyz );
vDentZ = normalize( ( modelViewMatrix * vec4( dentCar[ 0 ].z, dentCar[ 1 ].z, dentCar[ 2 ].z, 0.0 ) ).xyz );
`;
const FRAGMENT = /* glsl */ `
uniform sampler2D dentMap;
uniform vec4 dentSize;
uniform vec4 dentReach;
uniform vec4 dentLamps;
varying vec3 vDentAt;
varying vec3 vDentTo;
varying vec3 vDentX;
varying vec3 vDentY;
varying vec3 vDentZ;
float dentHash( vec2 p ) {
  p = fract( p * vec2( 0.1031, 0.1030 ) );
  p += dot( p, p.yx + 33.33 );
  return fract( ( p.x + p.y ) * p.x * 97.0 );
}
float dentNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( dentHash( i ), dentHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( dentHash( i + vec2( 0.0, 1.0 ) ), dentHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
`;

/** Paint: scratched down to the primer, dull around that, and turned with the metal below it. */
const PAINT_HEAD = /* glsl */ `
vec4 dentRead( float side, vec2 at ) {
  return texture2D( dentMap, vec2( clamp( at.x, 0.008, 0.992 ), ( side + clamp( at.y, 0.032, 0.968 ) ) * 0.25 ) );
}
/** One of the four sides: its marks, and how its dents turn what looks that way. far is how deep inside a spot is, of reach. */
vec4 dentSide( float side, vec2 at, float wide, float far, float reach, out vec2 slope ) {
  vec4 mark = dentRead( side, at );
  float keep = 1.0 - smoothstep( 0.0, reach, max( far - mark.a * ${FURTHEST.toFixed(2)}, 0.0 ) );
  const vec2 px = vec2( ${(1 / WIDE).toFixed(6)}, ${(1 / HIGH).toFixed(6)} );
  float over = dentRead( side, at + vec2( px.x, 0.0 ) ).g - dentRead( side, at - vec2( px.x, 0.0 ) ).g;
  float up = dentRead( side, at + vec2( 0.0, px.y ) ).g - dentRead( side, at - vec2( 0.0, px.y ) ).g;
  slope = vec2( over / ( 2.0 * px.x * wide ), up / ( 2.0 * px.y * dentSize.w ) ) * ${DEEPEST.toFixed(3)} * keep * 1.3; // folds catch a little more light than so coarse a map can say
  return mark;
}
/** Hair-thin scratches along x, which melt into gray before they get smaller than a dot of the screen. */
float dentHairs( vec2 at, float thin ) {
  return mix( dentNoise( vec2( at.x * 2.6, at.y * thin ) ), 0.5, smoothstep( 0.4, 1.4, fwidth( at.y ) * thin ) );
}
`;
const PAINT_COLOR = /* glsl */ `#include <color_fragment>
float dentWorn = 0.0;
float dentDull = 0.0;
vec3 dentLean = vec3( 0.0 );
if ( dentReach.w > 0.5 && vDentAt.y < dentSize.w ) {
  vec3 faces = normalize( vDentTo );
  float high = vDentAt.y / dentSize.w;
  vec2 slope;
  float rear = step( dentSize.y + 0.5 * dentSize.z, vDentAt.z );
  float into = 1.0 - 2.0 * rear;
  float far = rear > 0.5 ? dentSize.y + dentSize.z - vDentAt.z : vDentAt.z - dentSize.y;
  vec4 ends = dentSide( rear, vec2( vDentAt.x / ( 2.0 * dentSize.x ) + 0.5, high ), 2.0 * dentSize.x, far, rear > 0.5 ? dentReach.y : dentReach.x, slope );
  dentLean -= vec3( slope.x, slope.y, 0.0 ) * faces.z * into;
  float right = step( 0.0, vDentAt.x );
  into = 1.0 - 2.0 * right;
  far = dentSize.x - abs( vDentAt.x );
  vec4 doors = dentSide( 2.0 + right, vec2( ( vDentAt.z - dentSize.y ) / dentSize.z, high ), dentSize.z, far, dentReach.z, slope );
  dentLean -= vec3( 0.0, slope.y, slope.x ) * faces.x * into;

  // Which way this bit of paint looks says what could scrape it
  float endOn = smoothstep( 0.3, 0.65, abs( faces.z ) );
  float sideOn = smoothstep( 0.3, 0.65, abs( faces.x ) );
  vec4 mark = ends * endOn + doors * sideOn * ( 1.0 - endOn );
  vec2 at = sideOn > endOn ? vDentAt.zy : vDentAt.xy;
  // A wall draws long lines along the car, a blow leaves short ones every which way
  float patches = dentNoise( at * vec2( 4.0, 8.0 ) + 11.0 );
  float streaks = 0.6 * dentNoise( vec2( at.x * 1.2, at.y * 68.0 ) ) + 0.4 * dentHairs( at, 190.0 );
  vec2 one = vec2( 0.82 * at.x + 0.57 * at.y, 0.82 * at.y - 0.57 * at.x );
  vec2 two = vec2( 0.94 * at.x - 0.34 * at.y, 0.94 * at.y + 0.34 * at.x );
  float scrapes = 0.34 * dentHairs( one * vec2( 3.0, 1.0 ), 150.0 ) + 0.3 * dentHairs( two * vec2( 2.0, 1.0 ) + 3.0, 88.0 ) + 0.36 * dentNoise( at * 9.0 + 3.0 );
  float grain = mix( scrapes, streaks, mark.b );
  float bite = mix( 0.86 - 0.71 * mark.r, 0.92 - 0.62 * mark.r, mark.b );
  float edge = mix( 0.2, 0.07, mark.b );
  dentWorn = smoothstep( bite, bite + edge, grain ) * smoothstep( 0.0, 0.12, mark.r );
  dentDull = smoothstep( 0.0, 0.7, mark.r );
  // Gray primer mostly, and bare dark plastic or steel in the deepest lines
  float deepest = mix( smoothstep( bite + 0.32, bite + 0.5, grain ), smoothstep( 0.6, 0.68, dentNoise( vec2( at.x * 1.6 + 9.0, at.y * 81.0 + 4.0 ) ) ), mark.b );
  vec3 bare = mix( vec3( 0.13, 0.13, 0.127 ) * ( 0.8 + 0.5 * patches ), vec3( 0.022 ), deepest );
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.25 * dentDull ), bare, dentWorn * 0.92 );
  // Small creases that the map is too coarse for
  float bent = smoothstep( 0.015, 0.05, ( ends.g * endOn + doors.g * sideOn ) * ${DEEPEST.toFixed(3)} );
  dentLean += bent * 0.32 * ( vec3( dentNoise( at * 21.0 ), dentNoise( at * 21.0 + 5.0 ), dentNoise( at * 21.0 + 9.0 ) ) - 0.5 );
}`;
const PAINT_ROUGH = /* glsl */ `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor + 0.22 * dentDull, 0.72, dentWorn );`;
const PAINT_METAL = /* glsl */ `#include <metalnessmap_fragment>
metalnessFactor *= 1.0 - 0.75 * dentWorn;`;
const PAINT_NORMAL = /* glsl */ `#include <clearcoat_normal_fragment_maps>
if ( dentReach.w > 0.5 ) {
  vec3 lean = ( vDentX * dentLean.x + vDentY * dentLean.y + vDentZ * dentLean.z ) * faceDirection;
  normal = normalize( normal + lean );
  #ifdef USE_CLEARCOAT
    clearcoatNormal = normalize( clearcoatNormal + lean );
  #endif
}`;
const PAINT_COAT = /* glsl */ `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= 1.0 - max( dentWorn, 0.55 * dentDull );
#endif`;

/** Lamps and what covers them: cracks run through them, and then they are out. */
const LAMP_HEAD = /* glsl */ `
/** How close a spot is to a crack, and which splinter it is on. */
vec2 dentCrack( vec2 p ) {
  vec2 cell = floor( p );
  float first = 8.0;
  float second = 8.0;
  float which = 0.0;
  for ( int i = -1; i <= 1; i ++ ) for ( int j = -1; j <= 1; j ++ ) {
    vec2 c = cell + vec2( float( i ), float( j ) );
    vec2 to = c + vec2( dentHash( c ), dentHash( c + 17.0 ) ) - p;
    float d = dot( to, to );
    if ( d < first ) { second = first; first = d; which = dentHash( c + 41.0 ); }
    else second = min( second, d );
  }
  return vec2( sqrt( second ) - sqrt( first ), which );
}
`;
const LAMP_COLOR = /* glsl */ `#include <color_fragment>
float dentHurt = vDentAt.z < 0.0 ? ( vDentAt.x < 0.0 ? dentLamps.x : dentLamps.y ) : ( vDentAt.x < 0.0 ? dentLamps.z : dentLamps.w );
float dentLine = 0.0;
float dentOut = step( ${DEAD.toFixed(2)}, dentHurt );
if ( dentHurt > ${CRACKED.toFixed(2)} ) {
  // Splinters of every size, small ones between large ones
  vec2 at = vec2( vDentAt.x + vDentAt.z, vDentAt.y * 1.3 );
  vec2 crack = dentCrack( at * 11.0 + 0.9 * vec2( dentNoise( at * 23.0 ), dentNoise( at * 23.0 + 7.0 ) ) );
  float thin = max( 0.012, 5.0 * fwidth( at.x + at.y ) );
  dentLine = ( 1.0 - smoothstep( thin, 2.2 * thin, crack.x ) ) * ( 0.35 + 0.65 * dentNoise( at * 31.0 ) );
  // Where they fell out it is dark
  diffuseColor.rgb = mix( diffuseColor.rgb * mix( 1.0, crack.y > 0.55 ? 0.07 : 0.3 + 0.5 * crack.y, dentOut ), vec3( 0.45 ), dentLine * 0.65 );
  #ifdef DENT_COVER
    // Part of the splinters are on the road
    if ( dentOut > 0.5 && crack.y > 0.45 ) discard;
    diffuseColor.a = max( diffuseColor.a, 0.7 * dentLine );
  #endif
}`;
const LAMP_GLOW = /* glsl */ `#include <emissivemap_fragment>
totalEmissiveRadiance *= ( 1.0 - dentOut ) * ( 1.0 - 0.6 * dentLine );`;
const LAMP_ROUGH = /* glsl */ `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor, 0.8, max( dentLine, 0.7 * dentOut ) );`;

/** Adds to a material's shader, on top of what it does already. */
function extend(material: THREE.Material, car: THREE.Matrix4, told: Told, as: 'paint' | 'lamp' | 'cover'): void {
  const before = material.onBeforeCompile;
  const paint = as === 'paint';
  const uniforms = { ...told, dentCar: { value: car } };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERTEX}`).replace('#include <begin_vertex>', VERTEX_MAIN);
    const head = `${as === 'cover' ? '#define DENT_COVER\n' : ''}${FRAGMENT}${paint ? PAINT_HEAD : LAMP_HEAD}`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${head}`);
    const changes: [string, string][] = paint
      ? [['color_fragment', PAINT_COLOR], ['roughnessmap_fragment', PAINT_ROUGH], ['metalnessmap_fragment', PAINT_METAL], ['clearcoat_normal_fragment_maps', PAINT_NORMAL], ['lights_physical_fragment', PAINT_COAT]]
      : [['color_fragment', LAMP_COLOR], ['roughnessmap_fragment', LAMP_ROUGH], ['emissivemap_fragment', LAMP_GLOW]];
    for (const [chunk, more] of changes) shader.fragmentShader = shader.fragmentShader.replace(`#include <${chunk}>`, more);
  };
  const was = before.toString();
  material.customProgramCacheKey = () => `${as}-dents ${was}`;
  material.needsUpdate = true;
}

/** Where the points or normals of a shape are kept, whichever way its file has them. */
interface Numbers {
  array: ArrayLike<number>;
  step: number;
  from: number;
  unit: number;
}

function numbersOf(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Numbers {
  const loose = attribute as THREE.InterleavedBufferAttribute;
  const { array } = loose.isInterleavedBufferAttribute ? loose.data : (attribute as THREE.BufferAttribute);
  const most = array instanceof Int8Array ? 127 : array instanceof Uint8Array ? 255 : array instanceof Int16Array ? 32767 : array instanceof Uint16Array ? 65535 : 1;
  return {
    array,
    step: loose.isInterleavedBufferAttribute ? loose.data.stride : attribute.itemSize,
    from: loose.isInterleavedBufferAttribute ? loose.offset : 0,
    unit: attribute.normalized ? 1 / most : 1,
  };
}

/** Follows the bumpers from the left to the right, at the height where they stick out. */
function curveOf(parts: readonly { mesh: THREE.Mesh; toCar: THREE.Matrix4 }[], { halfWidth, nose, tail, height }: CarShape): [Float32Array, Float32Array] {
  const ends: [Float32Array, Float32Array] = [new Float32Array(WIDE).fill(FURTHEST), new Float32Array(WIDE).fill(FURTHEST)];
  for (const { mesh, toCar } of parts) {
    const { array, step, from, unit } = numbersOf(mesh.geometry.attributes.position);
    const m = toCar.elements;
    for (let k = from; k + 2 < array.length; k += step) {
      const [x, y, z] = [array[k] * unit, array[k + 1] * unit, array[k + 2] * unit];
      const up = m[1] * x + m[5] * y + m[9] * z + m[13];
      if (up < height * 0.22 || up > height * 0.58) continue;
      const i = Math.floor(((m[0] * x + m[4] * y + m[8] * z + m[12]) / halfWidth + 1) * 0.5 * WIDE);
      if (i < 0 || i >= WIDE) continue;
      const back = m[2] * x + m[6] * y + m[10] * z + m[14];
      ends[0][i] = Math.min(ends[0][i], back - nose);
      ends[1][i] = Math.min(ends[1][i], tail - back);
    }
  }
  return ends;
}

/** A part of the body, and the copy of its shape that is bent. The original belongs to every car of its kind. */
interface Panel {
  mesh: THREE.Mesh;
  whole: THREE.BufferGeometry;
  /** From the part's own space to the car's, and back. */
  toCar: THREE.Matrix4;
  back: THREE.Matrix4;
  /** The paint turns its normals in the shader, more finely than its few points could. */
  turns: boolean;
  bent: THREE.BufferGeometry | null;
}

/**
 * What crashes leave on the player's car: dents, scratches and broken lamps. It drives as before. All of it is gone once
 * the car is somewhere else than it was driven to, or another one: Reset, Jump, the Garage, the next visit.
 */
export class CarDamage {
  private dents: Dents | null = null;
  private panels: Panel[] = [];
  private told: Told | null = null;
  /** The body on its way into its new shape. */
  private bending: Generator<void, void, void> | null = null;
  /** Hears when lamps go out, or are whole again. */
  public onLamps: () => void = () => {};

  /**
   * Gets a car ready to be damaged. `root` is its model, in place and in the car's space, `own` are its materials that no
   * other car has, and `loose` are parts that move by themselves, such as wheels.
   */
  public fit(root: THREE.Object3D, body: BodyDef, own: Coats | null, loose: readonly THREE.Object3D[]): void {
    this.drop();
    if (body.isTwoWheeler) return;
    const frame = root.parent!;
    frame.updateWorldMatrix(true, true);
    const intoCar = new THREE.Matrix4().makeTranslation(0, -ROAD, 0).multiply(frame.matrixWorld.clone().invert());
    const parts: { mesh: THREE.Mesh; toCar: THREE.Matrix4 }[] = [];
    const visit = (object: THREE.Object3D): void => {
      if (loose.includes(object)) return;
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && !(object as THREE.SkinnedMesh).isSkinnedMesh) parts.push({ mesh, toCar: intoCar.clone().multiply(mesh.matrixWorld) });
      for (const child of object.children) visit(child);
    };
    visit(root);

    const size = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const { mesh, toCar } of parts) {
      if (own && mesh.material !== own.paint) continue;
      const { boundingBox } = mesh.geometry;
      if (!boundingBox) mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox!;
      for (let i = 0; i < 8; i++) size.expandByPoint(p.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(toCar));
    }
    if (size.isEmpty()) return;
    const [front, rear] = body.wheelFracs.map((part) => (part - 0.5) * body.length);
    // Mirrors stick out further than the doors
    const shape: CarShape = { halfWidth: Math.min(body.width / 2, (size.max.x - size.min.x) / 2), nose: size.min.z, tail: size.max.z, height: size.max.y, axles: [front, rear], wheel: body.wheelR };
    shape.bulge = curveOf(parts.filter(({ mesh }) => !own || mesh.material === own.paint), shape);
    const dents = (this.dents = new Dents(shape, !isLightMode()));
    // Phones show dents by how the light falls on them, without a second copy of the car in memory
    if (!isPhoneMode() && !isLightMode()) {
      this.panels = parts.map(({ mesh, toCar }) => ({ mesh, whole: mesh.geometry, toCar, back: toCar.clone().invert(), turns: mesh.material !== own?.paint, bent: null }));
    }
    if (!own) return;

    const map = new THREE.DataTexture(dents.picture, WIDE, HIGH * 4);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    const told = (this.told = {
      dentMap: { value: map },
      dentSize: { value: new THREE.Vector4(shape.halfWidth, shape.nose, shape.tail - shape.nose, dents.top) },
      dentReach: { value: new THREE.Vector4(...dents.reaches, 0) },
      dentLamps: { value: new THREE.Vector4(0, 0, 0, 0) }, // its last number is 1 unless one says so
    });
    const coat = (material: THREE.Material | undefined, as: 'paint' | 'lamp' | 'cover'): void => {
      const part = material && parts.find(({ mesh }) => mesh.material === material);
      if (part) extend(material, part.toCar, told, as);
    };
    coat(own.paint, 'paint');
    if (isLightMode()) return;
    coat(own.head, 'lamp');
    coat(own.tail, 'lamp');
    coat(own.lens, 'cover');
  }

  /** Something pushed the car toward dx, dz, seen from the car, this hard from 0 to 1, at x, z if that is known. */
  public hit(dx: number, dz: number, hard: number, x?: number, z?: number): void {
    if (!this.dents) return;
    this.dents.hit(dx, dz, hard, x, z);
    this.show();
    if (this.panels.length > 0 && this.dents.bent) this.bending = this.bend(this.dents);
  }

  /** Call on each frame. After a crash the body bends within a tenth of a second or so: all at once would be a pause one can feel. */
  public update(): void {
    if (!this.bending) return;
    const until = performance.now() + BENDS;
    while (performance.now() < until) {
      if (!this.bending.next().done) continue;
      this.bending = null;
      return;
    }
  }

  /** It slid along something for so many meters. */
  public slide(dx: number, dz: number, meters: number): void {
    if (!this.dents) return;
    this.dents.slide(dx, dz, meters);
    this.show();
  }

  /** Whether the lamp at that corner still works. */
  public shines(end: 'head' | 'tail', side: number): boolean {
    return (this.dents?.lamps[(end === 'head' ? 0 : 2) + (side < 0 ? 0 : 1)] ?? 0) < DEAD;
  }

  /** As good as new. */
  public mend(): void {
    if (!this.dents || this.dents.version === 0) return;
    this.dents.clear();
    this.bending = null;
    for (const panel of this.panels) this.straighten(panel);
    this.show();
  }

  /** The model is about to go. Call before it is thrown away, since parts of it are only on loan here. */
  public drop(): void {
    this.bending = null;
    for (const panel of this.panels) this.straighten(panel);
    this.panels = [];
    this.told?.dentMap.value.dispose();
    this.told = null;
    this.dents = null;
  }

  private show(): void {
    const { dents, told } = this;
    if (!dents) return;
    if (told) {
      told.dentMap.value.needsUpdate = true;
      told.dentReach.value.w = dents.worn ? 1 : 0;
      told.dentLamps.value.fromArray(dents.lamps);
    }
    this.onLamps();
  }

  /** Moves the points of every part that is near a dent, starting from the whole shape each time. */
  private *bend(dents: Dents): Generator<void, void, void> {
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    for (const panel of this.panels) {
      const { whole, turns } = panel;
      const [m, b] = [panel.toCar.elements, panel.back.elements];
      const at = numbersOf(whole.attributes.position);
      const to = turns && whole.attributes.normal ? numbersOf(whole.attributes.normal) : null;
      const feel = whole.getAttribute('feel') as THREE.BufferAttribute | undefined; // of a car from the street, see npcVehicleFleet.ts
      const { count } = whole.attributes.position;
      let points: Float32Array | null = null;
      let normals: Float32Array | null = null;
      for (let i = 0; i < count; i++) {
        if (i % POINTS === POINTS - 1) yield;
        const k = i * at.step + at.from;
        // No lists in this loop, for the same reason as in Dents.move()
        const x = at.array[k] * at.unit;
        const y = at.array[k + 1] * at.unit;
        const z = at.array[k + 2] * at.unit;
        p[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        if (p[1] > dents.top) continue;
        p[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
        p[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        if (feel && feel.getW(i) > 0.25) continue;
        if (to) {
          const j = i * to.step + to.from;
          const a = to.array[j] * to.unit;
          const c = to.array[j + 1] * to.unit;
          const d = to.array[j + 2] * to.unit;
          n[0] = m[0] * a + m[4] * c + m[8] * d;
          n[1] = m[1] * a + m[5] * c + m[9] * d;
          n[2] = m[2] * a + m[6] * c + m[10] * d;
          const long = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
          n[0] /= long;
          n[1] /= long;
          n[2] /= long;
        }
        if (!dents.move(p, to && n)) continue;
        if (!points) [points, normals] = this.copy(panel);
        points[i * 3] = b[0] * p[0] + b[4] * p[1] + b[8] * p[2] + b[12];
        points[i * 3 + 1] = b[1] * p[0] + b[5] * p[1] + b[9] * p[2] + b[13];
        points[i * 3 + 2] = b[2] * p[0] + b[6] * p[1] + b[10] * p[2] + b[14];
        if (!normals) continue;
        const a = b[0] * n[0] + b[4] * n[1] + b[8] * n[2];
        const c = b[1] * n[0] + b[5] * n[1] + b[9] * n[2];
        const d = b[2] * n[0] + b[6] * n[1] + b[10] * n[2];
        const long = Math.sqrt(a * a + c * c + d * d) || 1;
        normals[i * 3] = a / long;
        normals[i * 3 + 1] = c / long;
        normals[i * 3 + 2] = d / long;
      }
      yield;
      if (!points) continue;
      panel.bent!.attributes.position.needsUpdate = true;
      if (normals) panel.bent!.attributes.normal.needsUpdate = true;
      panel.mesh.geometry = panel.bent!;
    }
  }

  /** The numbers of this car's own copy of a part, which are those of the whole one until they are changed. */
  private copy(panel: Panel): [Float32Array, Float32Array | null] {
    const { whole, turns } = panel;
    const { count } = whole.attributes.position;
    const isNew = !panel.bent;
    const own = (panel.bent ??= new THREE.BufferGeometry());
    const fill = (name: 'position' | 'normal'): Float32Array => {
      if (!own.attributes[name] || own.attributes[name] === whole.attributes[name]) own.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const to = own.attributes[name].array as Float32Array;
      const { array, step, from, unit } = numbersOf(whole.attributes[name]);
      for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) to[i * 3 + c] = array[i * step + from + c] * unit;
      return to;
    };
    if (isNew) {
      // Everything else about it stays shared
      own.setIndex(whole.index);
      for (const name in whole.attributes) if (name !== 'position') own.setAttribute(name, whole.attributes[name]);
      for (const { start, count: long, materialIndex } of whole.groups) own.addGroup(start, long, materialIndex);
      own.boundingBox = whole.boundingBox;
      own.boundingSphere = whole.boundingSphere;
    }
    return [fill('position'), turns && whole.attributes.normal ? fill('normal') : null];
  }

  private straighten(panel: Panel): void {
    const { bent, whole, mesh } = panel;
    if (!bent) return;
    panel.bent = null;
    mesh.geometry = whole;
    // What is shared must not go with it
    bent.setIndex(null);
    for (const name in bent.attributes) if (bent.attributes[name] === whole.attributes[name]) bent.deleteAttribute(name);
    bent.dispose();
  }
}
