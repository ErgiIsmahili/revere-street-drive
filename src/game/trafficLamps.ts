import * as THREE from 'three';

/**
 * Lit lamps, all drawn in one go: small bright spots that always face the viewer, with a soft glow around them when
 * it is dark. The spot covers what is behind it, so that a brake light is red on a white car in the sun too, and the
 * glow is added on top.
 */
export class Lamps {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly glow: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor(private readonly most: number) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('at', this.at);
    geometry.setAttribute('glow', this.glow);
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { halo: { value: 0.3 } }]),
      vertexShader: `
        attribute vec4 at;
        attribute vec4 glow;
        varying vec2 vAt;
        varying vec4 vGlow;
        #include <fog_pars_vertex>
        void main() {
          vAt = position.xy;
          vGlow = glow;
          vec4 mvPosition = viewMatrix * vec4( at.xyz, 1.0 );
          // A little closer, or the car would cover half of it
          mvPosition.xyz *= 1.0 - 0.12 / max( 1.0, -mvPosition.z );
          mvPosition.xy += position.xy * at.w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float halo;
        varying vec2 vAt;
        varying vec4 vGlow;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          float d = length( vAt );
          float spot = smoothstep( 0.3, 0.18, d ) * vGlow.w;
          float around = pow( max( 0.0, 1.0 - d ), 2.4 ) * halo;
          vec3 light = vGlow.rgb * ( spot + around ) + vec3( 0.35 ) * smoothstep( 0.16, 0.0, d ) * vGlow.w;
          float clear = 1.0;
          #ifdef USE_FOG
            #ifdef FOG_EXP2
              clear = exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
            #else
              clear = 1.0 - smoothstep( fogNear, fogFar, vFogDepth );
            #endif
          #endif
          gl_FragColor = vec4( light * clear, spot * clear );
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** How strong the glow around a lamp is, from 0 to 1. */
  public setHalo(halo: number): void {
    this.mesh.material.uniforms.halo.value = halo;
  }

  public begin(): void {
    this.count = 0;
  }

  /** `size` is how far the glow reaches (m), and `spot` how much of the lamp itself is seen, from 0 to 1. */
  public add(x: number, y: number, z: number, size: number, color: THREE.Color, spot: number): void {
    if (this.count >= this.most) return;
    const i = this.count++ * 4;
    const [at, glow] = [this.at.array, this.glow.array];
    at[i] = x;
    at[i + 1] = y;
    at[i + 2] = z;
    at[i + 3] = size;
    glow[i] = color.r;
    glow[i + 1] = color.g;
    glow[i + 2] = color.b;
    glow[i + 3] = spot;
  }

  public end(): void {
    const { mesh, at, glow, count } = this;
    mesh.geometry.instanceCount = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    for (const a of [at, glow]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * 4);
      a.needsUpdate = true;
    }
  }
}
