import * as THREE from 'three';
import { DRESS, type Person } from './crowdDress';
import { type CrowdLook, type CrowdShape, FINGER_BEND, PART, PIECE, REACH } from './crowdFile';
import { JOINTS, JOINT_COUNT, type JointName } from './crowdPose';
import type { LoadedGLB } from './assetManager';
import { createRadialGradientTexture } from './textures';

/**
 * Draws the people of the street. Everybody has a row in one picture: a matrix for each joint, their colors and which
 * clothes they have on. The graphics chip bends the bodies by it, so that all who look alike are one draw call, however
 * they stand and whatever they wear.
 */

/** Dots in a row: three for each joint, then the clothes. */
const WIDE = JOINT_COUNT * 3 + DRESS;
const ROW_NUMBERS = WIDE * 4;
const BONE_NUMBERS = JOINT_COUNT * 12;

/** How detailed somebody is drawn: right beside the player with their real face, some meters away, and far away. */
export const enum Detail {
  Close = 0,
  Near = 1,
  Far = 2,
}

const HEAD = /* glsl */ `
  uniform highp sampler2D crowdPoses;
  attribute float crowdRow;
  attribute vec4 crowdJoints;
  attribute vec4 crowdWeights;
  attribute vec4 crowdAbout;
  attribute vec4 crowdPaint;
  vec4 crowdA, crowdB, crowdC;
  vec4 crowdGet( const in int x ) { return texelFetch( crowdPoses, ivec2( x, int( crowdRow + 0.5 ) ), 0 ); }
  vec4 crowdWear( const in int which ) { return crowdGet( ${JOINT_COUNT * 3} + which ); }
  void crowdBend() {
    ivec3 j = ivec3( crowdJoints.xyz + 0.5 ) * 3;
    crowdA = crowdGet( j.x ) * crowdWeights.x + crowdGet( j.y ) * crowdWeights.y + crowdGet( j.z ) * crowdWeights.z;
    crowdB = crowdGet( j.x + 1 ) * crowdWeights.x + crowdGet( j.y + 1 ) * crowdWeights.y + crowdGet( j.z + 1 ) * crowdWeights.z;
    crowdC = crowdGet( j.x + 2 ) * crowdWeights.x + crowdGet( j.y + 2 ) * crowdWeights.y + crowdGet( j.z + 2 ) * crowdWeights.z;
  }
  vec3 crowdAt() {
    // Pieces that are not worn shrink to nothing
    if ( ( ( int( crowdWear( 6 ).x + 0.5 ) >> int( crowdAbout.x + 0.5 ) ) & 1 ) == 0 ) return vec3( 0.0, - 500.0, 0.0 );
    vec4 p = vec4( position * ${REACH.toFixed(2)} + normal * crowdWear( 2 ).w * crowdAbout.z / 255.0, 1.0 );
    return vec3( dot( crowdA, p ), dot( crowdB, p ), dot( crowdC, p ) );
  }
`;

const COLORS = /* glsl */ `
  varying vec3 vPaint;
  flat varying float vGlow;
  #ifdef CROWD_CLOSE
    flat varying float vPart;
    flat varying float vReal;
    flat varying vec4 vShirt;
    flat varying vec4 vPants;
    flat varying vec4 vDye;
  #endif
`;

/** Which color a point takes. The gray that clothes are painted in is at two thirds where they are as light as usual. */
const PAINT = /* glsl */ `
  int part = int( crowdAbout.y + 0.5 );
  vPaint = pow( crowdPaint.rgb, vec3( 2.2 ) );
  vGlow = part == ${PART.glow} ? 1.0 : 0.0;
  vec4 dye = vec4( 1.0, 1.0, 1.0, 0.0 );
  if ( part == ${PART.shirt} ) dye = crowdWear( 0 );
  else if ( part == ${PART.pants} ) dye = crowdWear( 1 );
  else if ( part == ${PART.coat} ) dye = vec4( crowdWear( 2 ).rgb, 1.0 );
  else if ( part == ${PART.hat} ) dye = vec4( crowdWear( 3 ).rgb, 1.0 );
  else if ( part == ${PART.hair} ) dye = crowdWear( 4 );
  else if ( part == ${PART.hand} ) dye = crowdWear( 3 );
  else if ( part == ${PART.extra} ) dye = crowdWear( 5 );
  if ( part == ${PART.hand} ) vPaint = mix( vPaint, dye.rgb, dye.a );
  else if ( part != ${PART.keep} && part != ${PART.glow} ) vPaint *= 1.5 * dye.rgb;
  #ifdef CROWD_CLOSE
    vPart = crowdAbout.y;
    vReal = crowdAbout.w;
    vShirt = crowdWear( 0 );
    vPants = crowdWear( 1 );
    vDye = dye;
  #endif
`;

/** Up close the texture of the model is used, and its clothes are dyed by how light it is there. */
const CLOSE_COLOR = /* glsl */ `
  if ( vReal > 0.5 ) {
    vec3 seen = texture2D( map, vMapUv ).rgb;
    float light = dot( seen, vec3( 0.2126, 0.7152, 0.0722 ) );
    int part = int( vPart + 0.5 );
    vec4 dye = vDye;
    bool trunk = vMapUv.y > crowdTorso.y && ( part == ${PART.shirt} || part == ${PART.pants} );
    // The hem of a shirt is a straight line on the texture
    if ( trunk ) { part = vMapUv.x > crowdTorso.x ? ${PART.shirt} : ${PART.pants}; dye = part == ${PART.shirt} ? vShirt : vPants; }
    float usual = part == ${PART.shirt} ? crowdMeans.x : part == ${PART.pants} ? crowdMeans.y : part == ${PART.hair} ? crowdMeans.z : light;
    // Skin at the edge of a sleeve, shorts or hair keeps its color
    float unlike = distance( seen / max( 0.004, seen.r + seen.g + seen.b ), crowdSkin / ( crowdSkin.r + crowdSkin.g + crowdSkin.b ) );
    float cloth = trunk && part == ${PART.shirt} ? 1.0 : max( smoothstep( 0.03, 0.09, unlike ), step( light, 0.22 * dot( crowdSkin, vec3( 0.2126, 0.7152, 0.0722 ) ) ) );
    if ( part == ${PART.hand} ) seen = mix( seen, dye.rgb, dye.a );
    else seen = mix( seen, dye.rgb * clamp( light / max( 0.002, usual ), 0.5, 1.6 ), dye.a * cloth );
    diffuseColor.rgb *= seen;
  } else diffuseColor.rgb *= vPaint;
`;

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Teaches a material of three.js to bend and dress people. */
function forCrowd(material: THREE.Material, poses: THREE.Texture, glow: { value: number }, close?: { look: CrowdLook }): void {
  const depth = (material as THREE.MeshDepthMaterial).isMeshDepthMaterial === true;
  material.onBeforeCompile = (shader: Shader) => {
    shader.uniforms.crowdPoses = { value: poses };
    if (depth) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <begin_vertex>', 'crowdBend(); vec3 transformed = crowdAt();');
      return;
    }
    shader.uniforms.crowdGlow = glow;
    const how = close ? '#define CROWD_CLOSE\n' : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${how}${HEAD}${COLORS}`)
      .replace('#include <beginnormal_vertex>', 'crowdBend(); vec3 objectNormal = normalize( vec3( dot( crowdA.xyz, normal ), dot( crowdB.xyz, normal ), dot( crowdC.xyz, normal ) ) );')
      .replace('#include <begin_vertex>', `vec3 transformed = crowdAt();\n${PAINT}`);
    let fragment = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${how}uniform float crowdGlow;\n${close ? 'uniform vec2 crowdTorso; uniform vec3 crowdMeans; uniform vec3 crowdSkin;\n' : ''}${COLORS}`)
      .replace('#include <map_fragment>', close ? CLOSE_COLOR : 'diffuseColor.rgb *= vPaint;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vPaint * ( vGlow * crowdGlow );');
    if (close) {
      const { torso, means, skin } = close.look;
      Object.assign(shader.uniforms, { crowdTorso: { value: new THREE.Vector2(...torso) }, crowdMeans: { value: new THREE.Vector3(...means) }, crowdSkin: { value: new THREE.Vector3(...skin) } });
      fragment = fragment.replace('#include <normal_fragment_maps>', 'if ( vReal > 0.5 ) {\n#include <normal_fragment_maps>\n}');
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `crowd ${depth ? 'depth' : close ? 'close' : 'light'}`;
}

/** Everybody with the same body at the same level of detail: one draw call, two with a shadow. */
class Batch {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  private readonly rows: THREE.InstancedBufferAttribute;
  private count = 0;
  /** Those of whom only the shadow is wanted. They stand behind the others in the list. */
  private readonly unseen: number[] = [];

  constructor(parent: THREE.Object3D, shape: CrowdShape, worn: number, most: number, material: THREE.Material, depth: THREE.Material | null, uv?: THREE.BufferAttribute) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(shape.position, 4, true));
    g.setAttribute('normal', new THREE.BufferAttribute(shape.normal, 4, true));
    g.setAttribute('crowdPaint', new THREE.BufferAttribute(shape.paint, 4, true));
    g.setAttribute('crowdJoints', new THREE.BufferAttribute(shape.joints, 4));
    g.setAttribute('crowdWeights', new THREE.BufferAttribute(shape.weights, 4, true));
    g.setAttribute('crowdAbout', new THREE.BufferAttribute(shape.about, 4));
    if (uv) g.setAttribute('uv', uv);
    // What nobody wears at this time of the year is left out
    const { index, about } = shape;
    const kept: number[] = [];
    for (let i = 0; i < index.length; i += 3) if ((worn >> about[index[i] * 4]) & 1) kept.push(index[i], index[i + 1], index[i + 2]);
    g.setIndex(new THREE.BufferAttribute(Uint16Array.from(kept), 1));
    this.rows = new THREE.InstancedBufferAttribute(new Float32Array(most), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('crowdRow', this.rows);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'Passersby';
    this.mesh.visible = false;
    // Each of them is somewhere else, and npcs.ts only shows those in view
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = depth !== null;
    if (depth) {
      this.mesh.customDepthMaterial = depth;
      this.mesh.onBeforeShadow = () => {
        g.instanceCount = this.count + this.unseen.length;
      };
      this.mesh.onAfterShadow = () => {
        g.instanceCount = this.count;
      };
    }
    this.mesh.matrixAutoUpdate = false;
    parent.add(this.mesh);
  }

  public get triangles(): number {
    return (this.mesh.geometry.index!.count / 3) * this.count;
  }
  public begin(): void {
    this.count = this.unseen.length = 0;
  }
  public add(row: number): void {
    this.rows.array[this.count++] = row;
  }
  public addShadow(row: number): void {
    this.unseen.push(row);
  }
  public end(): void {
    const all = this.count + this.unseen.length;
    for (let i = this.count; i < all; i++) this.rows.array[i] = this.unseen[i - this.count];
    this.mesh.visible = all > 0;
    this.mesh.geometry.instanceCount = this.count;
    if (all > 0) this.rows.needsUpdate = true;
  }
  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

export class CrowdDraw {
  /** The rows of everybody. A pose goes into the first numbers of each, see `rowOf`. */
  public readonly numbers: Float32Array;
  private readonly poses: THREE.DataTexture;
  private readonly light: THREE.MeshStandardMaterial;
  private readonly depth: THREE.MeshDepthMaterial;
  private readonly glow = { value: 0.25 };
  /** By look, and by detail from Detail.Near on. */
  private batches: Batch[][] = [];
  private readonly close = new Map<number, Batch>();
  private readonly blobs: THREE.InstancedMesh;
  private readonly spot = new THREE.Matrix4();
  private blobCount = 0;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly looks: readonly CrowdLook[],
    private readonly most: number,
    private worn: number
  ) {
    this.numbers = new Float32Array(ROW_NUMBERS * most);
    this.poses = new THREE.DataTexture(this.numbers, WIDE, most, THREE.RGBAFormat, THREE.FloatType);
    this.poses.needsUpdate = true;
    this.light = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
    this.light.envMapIntensity = 1;
    forCrowd(this.light, this.poses, this.glow);
    this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    forCrowd(this.depth, this.poses, this.glow);
    this.lay();

    const flat = new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(
      flat,
      new THREE.MeshBasicMaterial({
        map: createRadialGradientTexture('rgba(6, 9, 15, 0.64)', 'rgba(6, 9, 15, 0.24)', 'rgba(6, 9, 15, 0)'),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      most
    );
    this.blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blobs.frustumCulled = false;
    this.blobs.count = 0;
    parent.add(this.blobs);
  }

  private lay(): void {
    this.batches = this.looks.map(({ levels }) => levels.map((shape, i) => new Batch(this.parent, shape, this.worn, this.most, this.light, i === 0 ? this.depth : null)));
  }

  /** Other clothes, by the pieces that anybody may have on. */
  public setWorn(worn: number): void {
    if (worn === this.worn) return;
    this.worn = worn;
    for (const batch of [...this.batches.flat(), ...this.close.values()]) batch.dispose();
    for (const { mesh } of this.close.values()) mesh.material.dispose(); // each has its own
    this.close.clear();
    this.lay();
  }

  /** How bright the screens of their phones are. */
  public setGlow(glow: number): void {
    this.glow.value = glow;
  }

  public rowOf(i: number): number {
    return i * ROW_NUMBERS;
  }

  public dress(i: number, { dress }: Person): void {
    this.numbers.set(dress, i * ROW_NUMBERS + BONE_NUMBERS);
  }

  public hasClose(look: number): boolean {
    return this.close.has(look);
  }

  /** The real model of somebody, for right beside the player, with the clothes that go over it. */
  public addClose(look: number, asset: LoadedGLB, clothes: CrowdShape, parts: Uint8Array): void {
    const mesh = asset.scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
    if (!mesh || this.close.has(look)) return;
    const { shape, uv } = withBody(mesh, clothes, parts);
    const { map, normalMap } = mesh.material as THREE.MeshStandardMaterial;
    const material = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.76, side: THREE.DoubleSide });
    forCrowd(material, this.poses, this.glow, { look: this.looks[look] });
    this.close.set(look, new Batch(this.parent, shape, this.worn, this.most, material, null, uv));
  }

  public begin(): void {
    this.blobCount = 0;
    for (const levels of this.batches) for (const b of levels) b.begin();
    for (const b of this.close.values()) b.begin();
  }

  /** Shows row `i` in this frame. */
  public show(i: number, look: number, detail: Detail): void {
    const close = detail === Detail.Close ? this.close.get(look) : undefined;
    (close ?? this.batches[look][Math.max(0, detail - 1)]).add(i);
    // Their shadow is that of their simpler body, which looks the same on the ground for a fifth of the triangles
    if (close) this.batches[look][0].addShadow(i);
  }

  /** A dark spot on the ground under somebody. */
  public blob(x: number, y: number, z: number, size: number): void {
    this.spot.makeScale(size, 1, size).setPosition(x, y + 0.02, z);
    this.blobs.setMatrixAt(this.blobCount++, this.spot);
  }

  public end(): void {
    for (const levels of this.batches) for (const b of levels) b.end();
    for (const b of this.close.values()) b.end();
    this.blobs.count = this.blobCount;
    this.blobs.visible = this.blobCount > 0;
    this.blobs.instanceMatrix.needsUpdate = this.blobCount > 0;
    if (this.blobCount > 0) this.poses.needsUpdate = true;
  }

  /** What was drawn last, without shadows. */
  public get cost(): { calls: number; triangles: number } {
    const all = [...this.batches.flat(), ...this.close.values()].filter((b) => b.mesh.visible);
    return { calls: all.length + 1, triangles: all.reduce((sum, b) => sum + b.triangles, 0) };
  }
}

/** The points of a model in the same form as the clothes, its hands half closed and its fingers part of them. */
function withBody(mesh: THREE.SkinnedMesh, clothes: CrowdShape, parts: Uint8Array): { shape: CrowdShape; uv: THREE.BufferAttribute } {
  const { bones, boneInverses } = mesh.skeleton;
  const known = JOINTS as readonly string[];
  const number = new Map(bones.map((b, i) => [b.name, i]));
  const bent: (THREE.Matrix4 | undefined)[] = [];
  const isJoint = (i: number): boolean => known.includes(bones[i].name);
  const place = (i: number): THREE.Matrix4 => {
    if (isJoint(i)) return boneInverses[i].clone().invert();
    if (!bent[i]) {
      const up = number.get(bones[i].parent!.name)!;
      const [, finger, joint] = /Hand(Index|Middle|Ring|Pinky)([123])/.exec(bones[i].name) ?? [];
      const own = boneInverses[up].clone().multiply(boneInverses[i].clone().invert());
      if (finger) own.multiply(new THREE.Matrix4().makeRotationX(FINGER_BEND[finger] * [1, 1.3, 0.8][Number(joint) - 1]));
      bent[i] = place(up).multiply(own);
    }
    return bent[i]!.clone();
  };
  const moves = bones.map((_, i) => (isJoint(i) ? null : place(i).multiply(boneInverses[i])));
  const joint = bones.map((b) => {
    let at: THREE.Object3D | null = b;
    while (at && !known.includes(at.name)) at = at.parent;
    return Math.max(0, JOINTS.indexOf((at?.name ?? 'Hips') as JointName));
  });

  const { position, normal, uv, skinIndex, skinWeight } = mesh.geometry.attributes;
  const faces = mesh.geometry.index!.array;
  // A triangle belongs to one piece of clothing, and so does each of its points
  const twin = new Map<number, number>();
  const from: number[] = [];
  const piece: number[] = [];
  const index: number[] = [];
  for (let t = 0; t < faces.length; t += 3) {
    const [a, b, c] = [faces[t], faces[t + 1], faces[t + 2]];
    const which = parts[b * 3] === parts[c * 3] ? parts[b * 3] : parts[a * 3];
    for (const i of [a, b, c]) {
      const id = i * 32 + which;
      let to = twin.get(id);
      if (to === undefined) {
        twin.set(id, (to = from.length));
        from.push(i);
        piece.push(which);
      }
      index.push(to);
    }
  }
  const n = from.length;
  const total = n + clothes.position.length / 4;
  const join = <T extends Int16Array | Int8Array | Uint8Array>(own: T, more: T): T => {
    own.set(more, n * 4);
    return own;
  };
  const shape: CrowdShape = {
    position: join(new Int16Array(total * 4), clothes.position),
    normal: join(new Int8Array(total * 4), clothes.normal),
    paint: join(new Uint8Array(total * 4), clothes.paint),
    joints: join(new Uint8Array(total * 4), clothes.joints),
    weights: join(new Uint8Array(total * 4), clothes.weights),
    about: join(new Uint8Array(total * 4), clothes.about),
    index: Uint16Array.from([...index, ...Array.from(clothes.index, (i) => i + n)]),
  };
  const places = new Float32Array(total * 2);
  const [p, q, moved] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const weights = new Map<number, number>();
  for (let k = 0; k < n; k++) {
    const i = from[k];
    const o = k * 4;
    p.set(0, 0, 0);
    q.set(0, 0, 0);
    weights.clear();
    for (let e = 0; e < 4; e++) {
      const w = skinWeight.getComponent(i, e);
      if (w <= 0) continue;
      const bone = skinIndex.getComponent(i, e);
      const m = moves[bone];
      moved.fromBufferAttribute(position, i);
      p.addScaledVector(m ? moved.applyMatrix4(m) : moved, w);
      moved.fromBufferAttribute(normal, i);
      q.addScaledVector(m ? moved.transformDirection(m) : moved, w);
      weights.set(joint[bone], (weights.get(joint[bone]) ?? 0) + w);
    }
    q.normalize();
    shape.position.set([p.x, p.y, p.z].map((v) => Math.round((v / REACH) * 32767)), o);
    shape.normal.set([q.x, q.y, q.z].map((v) => Math.round(v * 127)), o);
    const heaviest = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const sum = heaviest.reduce((s, [, w]) => s + w, 0);
    let left = 255;
    heaviest.forEach(([j, w], e) => {
      const share = e === heaviest.length - 1 ? left : Math.min(left, Math.round((w / sum) * 255));
      shape.joints[o + e] = j;
      shape.weights[o + e] = share;
      left -= share;
    });
    shape.about.set([piece[k], parts[i * 3 + 1], parts[i * 3 + 2], 1], o);
    places[k * 2] = uv.getX(i);
    places[k * 2 + 1] = uv.getY(i);
  }
  return { shape, uv: new THREE.BufferAttribute(places, 2) };
}

export { PIECE };
