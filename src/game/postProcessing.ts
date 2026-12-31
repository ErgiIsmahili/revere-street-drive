import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { TimeOfDay } from './cityBuilder';
import type { WeatherMode } from './weather';

export interface PostProcessMood {
  exposure: number;
  aoStrength: number;
  aoRadius: number;
  shaftIntensity: number;
  shaftColor: THREE.Color;
  hazeColor: THREE.Color;
  hazeSunColor: THREE.Color;
  hazeDensity: number;
  shadowTint: THREE.Color;
  highlightTint: THREE.Color;
  contrast: number;
  saturation: number;
  clarity: number;
  vignette: number;
  rainMist: number;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
}

/**
 * Single-pass linear-HDR Depth-Based Screen-Space Horizon AO (SSAO/GTAO) +
 * Physical Aerial Perspective Haze + Depth-Occluded Volumetric Sun Shafts.
 * Reads hardware DepthTexture directly from the main RenderPass with ZERO extra scene draw calls!
 */
class Ps5DepthAtmospherePass extends Pass {
  private material: THREE.ShaderMaterial;
  private fsQuad: FullScreenQuad;
  public uniforms: Record<string, THREE.IUniform>;
  private camera: THREE.PerspectiveCamera;
  private _sunWorldPos = new THREE.Vector3();
  private _sunNdc = new THREE.Vector3();
  private _camFwd = new THREE.Vector3();
  private _sunDir = new THREE.Vector3(0.5, 0.5, 0.5);

  constructor(camera: THREE.PerspectiveCamera, width: number, height: number) {
    super();
    this.camera = camera;
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uResolution: { value: new THREE.Vector2(Math.max(1, width), Math.max(1, height)) },
      uCameraNear: { value: camera.near },
      uCameraFar: { value: camera.far },
      uInvProj: { value: camera.projectionMatrixInverse.clone() },
      uAoStrength: { value: 0.72 },
      uAoRadius: { value: 1.55 },
      uSunScreenUv: { value: new THREE.Vector2(0.5, 0.5) },
      uSunVisible: { value: 0.0 },
      uShaftIntensity: { value: 0.22 },
      uShaftColor: { value: new THREE.Color(0xffe2b0) },
      uHazeColor: { value: new THREE.Color(0x8bb8de) },
      uHazeSunColor: { value: new THREE.Color(0xffdca8) },
      uHazeDensity: { value: 0.00048 },
      uCamDir: { value: new THREE.Vector3(0, 0, -1) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() },
      uEnableAo: { value: 1.0 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform mat4 uInvProj;
        uniform float uAoStrength;
        uniform float uAoRadius;
        uniform vec2 uSunScreenUv;
        uniform float uSunVisible;
        uniform float uShaftIntensity;
        uniform vec3 uShaftColor;
        uniform vec3 uHazeColor;
        uniform vec3 uHazeSunColor;
        uniform float uHazeDensity;
        uniform vec3 uCamDir;
        uniform vec3 uSunDir;
        uniform float uEnableAo;
        varying vec2 vUv;

        float getViewZ(float depth) {
          return perspectiveDepthToViewZ(depth, uCameraNear, uCameraFar);
        }

        vec3 reconstructViewPos(vec2 uv, float depth) {
          vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 vp = uInvProj * ndc;
          return vp.xyz / vp.w;
        }

        // Interleaved Gradient Noise (Jimenez 2014) — ultra-clean blue-noise-like dither!
        float ign(vec2 p) {
          return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
        }

        void main() {
          vec4 base = texture2D(tDiffuse, vUv);
          vec3 col = base.rgb;
          float depth = texture2D(tDepth, vUv).x;
          bool isSky = depth >= 0.99985;

          if (!isSky) {
            vec3 vPos = reconstructViewPos(vUv, depth);
            float dist = length(vPos);

            // 1. Fast Dual-Radius Horizon Screen-Space Ambient Occlusion (SSAO / Contact Shadows)
            if (uEnableAo > 0.5 && uAoStrength > 0.01 && dist < 135.0) {
              vec3 dpdx = dFdx(vPos);
              vec3 dpdy = dFdy(vPos);
              vec3 vNorm = normalize(cross(dpdx, dpdy));
              if (vNorm.z < 0.0) vNorm = -vNorm;

              float distFade = 1.0 - smoothstep(48.0, 132.0, dist);
              float noise = ign(gl_FragCoord.xy);
              float baseAngle = noise * 6.2831853;

              // Project world-space AO radius to UV radius clamped safely for performance & stability
              float uvRadius = clamp((uAoRadius * 0.72) / max(dist, 1.4), 0.0032, 0.042);
              float aspect = uResolution.x / max(uResolution.y, 1.0);

              float occ = 0.0;
              float totalW = 0.0;
              const int TAPS = 8;
              for (int i = 0; i < TAPS; i++) {
                float fi = float(i);
                float ang = baseAngle + fi * 2.39996323; // Golden angle spiral
                // Mix tight contact samples (near car tires, curbs, eaves) with broader cavity AO
                float fracR = (fi + 0.35 + fract(noise * 7.13 + fi * 0.37) * 0.55) / float(TAPS);
                float r = uvRadius * (0.22 + 0.78 * fracR * fracR);
                vec2 off = vec2(cos(ang) / aspect, sin(ang)) * r;
                vec2 sUv = clamp(vUv + off, vec2(0.001), vec2(0.999));

                float sDepth = texture2D(tDepth, sUv).x;
                if (sDepth >= 0.99985) {
                  totalW += 1.0;
                  continue;
                }
                vec3 sPos = reconstructViewPos(sUv, sDepth);
                vec3 diff = sPos - vPos;
                float dLen = length(diff);
                if (dLen > 0.002) {
                  vec3 dir = diff / dLen;
                  float nDot = max(0.0, dot(vNorm, dir) - 0.09);
                  // Strict range attenuation prevents dark halos around silhouettes!
                  float rangeW = smoothstep(uAoRadius * 2.25, uAoRadius * 0.25, dLen);
                  occ += nDot * rangeW;
                }
                totalW += 1.0;
              }

              float ao = 1.0 - clamp((occ / max(totalW, 1.0)) * 2.15 * uAoStrength * distFade, 0.0, 0.68);
              // Keep bright emissive light sources (headlights, neon, lit night windows) unaffected by AO
              float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
              float emitKeep = smoothstep(0.95, 2.2, lum);
              ao = mix(ao, 1.0, emitKeep);

              // Subtle cool bounce tint inside deep crevices instead of muddy black
              vec3 aoColor = mix(vec3(ao * 0.94, ao * 0.97, ao * 1.03), vec3(1.0), ao);
              col *= mix(vec3(ao), aoColor, 0.35);
            }

            // 2. Physical Aerial Perspective Scattering (subtle depth haze + Mie sun-direction in-scattering)
            if (uHazeDensity > 0.00001 && dist > 32.0) {
              float hazeAmt = 1.0 - exp(-pow(max(0.0, dist - 32.0) * uHazeDensity, 1.28));
              hazeAmt = clamp(hazeAmt, 0.0, 0.62);
              float sunAlign = max(0.0, dot(normalize(uCamDir), normalize(uSunDir)));
              float mie = pow(sunAlign, 5.0) * 0.65;
              vec3 scatterCol = mix(uHazeColor, uHazeSunColor, clamp(mie, 0.0, 0.8));
              col = mix(col, scatterCol, hazeAmt * 0.45);
            }
          }

          // 3. Depth-Occluded Volumetric Sun Shafts / Crepuscular Rays peeking around buildings & trees!
          if (uSunVisible > 0.01 && uShaftIntensity > 0.005) {
            vec2 toSun = uSunScreenUv - vUv;
            float sunDist = length(toSun * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0));
            if (sunDist < 1.35) {
              vec2 stepUv = toSun * (0.72 / 10.0);
              float jitter = ign(gl_FragCoord.xy + vec2(17.3, 9.1));
              vec2 sampleUv = vUv + stepUv * jitter;
              float shaft = 0.0;
              float decay = 1.0;
              for (int s = 0; s < 10; s++) {
                sampleUv += stepUv;
                if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) break;
                float sd = texture2D(tDepth, sampleUv).x;
                float skyOpen = smoothstep(0.9985, 0.99985, sd);
                shaft += skyOpen * decay;
                decay *= 0.84;
              }
              shaft /= 5.2;
              float radialFalloff = pow(clamp(1.0 - sunDist * 0.78, 0.0, 1.0), 2.1);
              col += uShaftColor * shaft * radialFalloff * uShaftIntensity * uSunVisible;
            }
          }

          // One dot that is no number would turn the whole picture black once it glows
          if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
          gl_FragColor = vec4(col, base.a);
        }
      `,
    });

    this.fsQuad = new FullScreenQuad(this.material);
  }

  public setSunDirection(dir: THREE.Vector3): void {
    this._sunDir.copy(dir).normalize();
    this.uniforms.uSunDir.value.copy(this._sunDir);
  }

  public setSize(width: number, height: number): void {
    this.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
  }

  public render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = readBuffer.depthTexture ?? null;
    this.uniforms.uCameraNear.value = this.camera.near;
    this.uniforms.uCameraFar.value = this.camera.far;
    this.uniforms.uInvProj.value.copy(this.camera.projectionMatrixInverse);

    this.camera.getWorldDirection(this._camFwd);
    this.uniforms.uCamDir.value.copy(this._camFwd);

    const sunDot = this._camFwd.dot(this._sunDir);
    if (sunDot > 0.08 && readBuffer.depthTexture) {
      this._sunWorldPos.copy(this.camera.position).addScaledVector(this._sunDir, 1400);
      this._sunNdc.copy(this._sunWorldPos).project(this.camera);
      this.uniforms.uSunScreenUv.value.set(this._sunNdc.x * 0.5 + 0.5, this._sunNdc.y * 0.5 + 0.5);
      this.uniforms.uSunVisible.value = THREE.MathUtils.smoothstep(sunDot, 0.08, 0.55);
    } else {
      this.uniforms.uSunVisible.value = 0.0;
    }

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
      this.fsQuad.render(renderer);
    }
  }

  public dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

/**
 * PS5 Cinema AgX-Filmic Tone Mapping + Unsharp Micro-Clarity + Time-of-Day Split Toning +
 * Subtle Lens Vignette & Blue-Noise Anti-Banding Film Grain -> sRGB output!
 */
const Ps5FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uExposure: { value: 1.0 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.04 },
    uClarity: { value: 0.22 },
    uShadowTint: { value: new THREE.Color(0x9cb8d8) },
    uHighlightTint: { value: new THREE.Color(0xfff1dc) },
    uVignette: { value: 0.22 },
    uRainMist: { value: 0.0 },
    uTime: { value: 0.0 },
    uRush: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uClarity;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    uniform float uRainMist;
    uniform float uTime;
    uniform float uRush;
    varying vec2 vUv;

    // Blender / Khronos AgX Filmic Tone Mapping (punchy cinema blacks + smooth desaturated highlights!)
    vec3 agxDefaultContrastApprox(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return + 15.5 * x4 * x2
             - 40.14 * x4 * x
             + 31.96 * x4
             - 6.868 * x2 * x
             + 0.4298 * x2
             + 0.1191 * x
             - 0.00232;
    }

    vec3 agxToneMap(vec3 val) {
      const mat3 agxMat = mat3(
        0.842479062253094, 0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772, 0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104
      );
      const mat3 agxMatInv = mat3(
        1.19687900512017, -0.0528968517574562, -0.0529716355144438,
        -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
        -0.0990297440797205, -0.0989611768448433, 1.15107367264116
      );
      val = max(val, vec3(0.0));
      val = agxMat * val;
      val = clamp(log2(max(val, vec3(1e-6))), -12.47393, 4.026069);
      val = (val - (-12.47393)) / (4.026069 - (-12.47393));
      val = agxDefaultContrastApprox(val);
      val = agxMatInv * val;
      // AgX output is already gamma-encoded (~2.2); convert back to linear for grading then sRGB out
      val = clamp(val, 0.0, 1.0);
      return pow(val, vec3(2.2));
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec3 hdr = texture2D(tDiffuse, vUv).rgb;

      // Subtle HDR micro-clarity sharpening (brings out crisp asphalt aggregate & car bodywork lines!)
      if (uClarity > 0.005) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
        vec3 blur = (n + s + e + w) * 0.25;
        vec3 detail = hdr - blur;
        // Clamp detail delta so high-contrast edges NEVER ring or shimmer
        float maxD = max(0.06, dot(hdr, vec3(0.333)) * 0.25);
        detail = clamp(detail, vec3(-maxD), vec3(maxD));
        hdr = max(vec3(0.0), hdr + detail * uClarity);
      }

      // The boost smears the edges of the picture outward, a little more in blue than in red
      if (uRush > 0.01) {
        vec2 away = vUv - vec2(0.5, 0.47);
        float edge = smoothstep(0.10, 0.52, length(away)) * uRush;
        vec3 sum = hdr;
        float shift = hash12(gl_FragCoord.xy) - 0.5; // grain instead of five faint copies
        for (int i = 1; i <= 5; i++) {
          vec2 hop = away * edge * 0.021 * (float(i) + shift);
          vec3 there = texture2D(tDiffuse, vUv - hop).rgb;
          there.r = texture2D(tDiffuse, vUv - hop * 0.86).r;
          sum += there;
        }
        hdr = mix(hdr, sum / 6.0, min(1.0, edge * 3.0));
      }

      // Apply exposure & AgX Filmic Tone Mapping
      vec3 col = agxToneMap(hdr * uExposure);

      // Cinematic Split-Toning (cool shadows vs warm sunlit highlights)
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowW = pow(clamp(1.0 - lum * 1.45, 0.0, 1.0), 1.6);
      float highW = smoothstep(0.32, 0.92, lum);
      col *= mix(vec3(1.0), uShadowTint, shadowW * 0.24);
      col *= mix(vec3(1.0), uHighlightTint, highW * 0.18);

      // Gentle Filmic S-curve Contrast & Natural Saturation
      col = clamp(col, 0.0, 1.0);
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, clamp((uContrast - 1.0) * 1.85, 0.0, 0.45));
      float postLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(postLum), col, uSaturation);

      // Subtle optical lens vignette + atmospheric rain edge mist
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float vig = 1.0 - smoothstep(0.18, 0.78, r2) * uVignette;
      col *= vig;
      if (uRainMist > 0.01) {
        float edgeWet = smoothstep(0.16, 0.62, r2) * uRainMist;
        col = mix(col, col * vec3(0.84, 0.91, 1.0) + vec3(0.012, 0.018, 0.028), edgeWet * 0.45);
      }

      // Linear -> sRGB encoding + ultra-subtle anti-banding film grain
      col = clamp(col, 0.0, 1.0);
      vec3 srgb = mix(
        col * 12.92,
        1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055,
        step(0.0031308, col)
      );
      float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 137.0) - 0.5) * 0.012;
      srgb = clamp(srgb + grain, 0.0, 1.0);

      gl_FragColor = vec4(srgb, 1.0);
    }
  `,
};

export function getMoodForAtmosphere(time: TimeOfDay, weather: WeatherMode): PostProcessMood {
  // The gray light of rain, without its wet air
  if (weather === 'cloudy' || weather === 'snow') {
    const gray = getMoodForAtmosphere(time, 'rain');
    // White streets make the night no brighter
    return { ...gray, exposure: gray.exposure * (time === 'night' ? 0.94 : 1), rainMist: weather === 'snow' ? 0.2 : 0, vignette: time === 'night' ? gray.vignette : 0.1 };
  }
  const isRain = weather === 'rain';
  const isMist = weather === 'mist';

  if (time === 'golden') {
    return {
      exposure: isRain ? 1.34 : 1.19,
      aoStrength: 0.78,
      aoRadius: 1.65,
      shaftIntensity: isRain ? 0.06 : isMist ? 0.24 : 0.34,
      shaftColor: new THREE.Color(0xffc78c),
      hazeColor: new THREE.Color(isRain ? 0x8a939d : 0xb3a8ae),
      hazeSunColor: new THREE.Color(0xffcf9a),
      hazeDensity: isRain ? 0.0011 : isMist ? 0.0014 : 0.00062,
      shadowTint: new THREE.Color(0x7c8db8),
      highlightTint: new THREE.Color(0xffead2),
      contrast: 1.12,
      saturation: isRain ? 0.92 : 1.0,
      clarity: 0.22,
      vignette: 0.26,
      rainMist: isRain ? 0.85 : isMist ? 0.35 : 0.0,
      bloomStrength: isRain ? 0.36 : 0.32,
      bloomThreshold: 1.08,
      bloomRadius: 0.65,
    };
  }

  if (time === 'night') {
    return {
      exposure: isRain ? 1.04 : 1.0,
      aoStrength: 0.85,
      aoRadius: 1.75,
      shaftIntensity: 0.0,
      shaftColor: new THREE.Color(0x6e98d4),
      hazeColor: new THREE.Color(isRain ? 0x0a1322 : 0x070e1c),
      hazeSunColor: new THREE.Color(0x1b3256),
      hazeDensity: isRain ? 0.0014 : isMist ? 0.0016 : 0.00088,
      shadowTint: new THREE.Color(0x7694c4),
      highlightTint: new THREE.Color(0xffdfae),
      contrast: 1.14,
      saturation: isRain ? 1.02 : 1.06,
      clarity: 0.20,
      vignette: 0.30,
      rainMist: isRain ? 0.95 : isMist ? 0.42 : 0.0,
      bloomStrength: isRain ? 0.58 : 0.48,
      bloomThreshold: 0.92,
      bloomRadius: 0.72,
    };
  }

  // A clear New England day. Where there is no post-processing, finish.ts gives the picture nearly the same look
  return {
    exposure: isRain ? 1.5 : isMist ? 1.17 : 1.3,
    aoStrength: 0.74,
    aoRadius: 1.55,
    shaftIntensity: isRain ? 0.02 : isMist ? 0.16 : 0.18,
    shaftColor: new THREE.Color(0xfff0d0),
    hazeColor: new THREE.Color(isRain ? 0xa4adb5 : isMist ? 0xa9c0d6 : 0x9cbfe0),
    hazeSunColor: new THREE.Color(0xffeacc),
    hazeDensity: isRain ? 0.00105 : isMist ? 0.00135 : 0.0005,
    shadowTint: new THREE.Color(0x88a9cf),
    highlightTint: new THREE.Color(0xfff4e0),
    contrast: 1.10,
    saturation: isRain ? 0.90 : 1.18,
    clarity: 0.24,
    vignette: isRain ? 0.14 : 0.06,
    rainMist: isRain ? 0.80 : isMist ? 0.32 : 0.0,
    bloomStrength: isRain ? 0.24 : 0.16,
    bloomThreshold: 2.4, // white walls in the sun do not glow, the sun itself does
    bloomRadius: 0.56,
  };
}

/** Somewhere on the way from one mood to another. */
export function mixMoods(a: PostProcessMood, b: PostProcessMood, t: number): PostProcessMood {
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof PostProcessMood)[]) {
    const [x, y] = [a[k], b[k]];
    (out as Record<string, unknown>)[k] = typeof x === 'number' ? x + ((y as number) - x) * t : (x as THREE.Color).clone().lerp(y as THREE.Color, t);
  }
  return out;
}

export class Ps5PostPipeline {
  private composer: EffectComposer;
  private depthAtmosPass: Ps5DepthAtmospherePass;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private smaaPass: SMAAPass | null = null;
  private primaryRT: THREE.WebGLRenderTarget;
  private depthTex1: THREE.DepthTexture;
  private depthTex2: THREE.DepthTexture;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    dpr: number,
    enableSmaa: boolean,
    enableAo: boolean
  ) {
    const pw = Math.max(1, Math.floor(width * dpr));
    const ph = Math.max(1, Math.floor(height * dpr));

    this.depthTex1 = new THREE.DepthTexture(pw, ph, THREE.UnsignedIntType);
    this.depthTex2 = new THREE.DepthTexture(pw, ph, THREE.UnsignedIntType);
    this.primaryRT = new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.primaryRT.depthTexture = this.depthTex1;

    this.composer = new EffectComposer(renderer, this.primaryRT);
    // Ensure renderTarget2 has an independent DepthTexture so readBuffer !== writeBuffer (zero WebGL2 feedback loops!)
    this.composer.renderTarget2.depthTexture = this.depthTex2;
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    this.composer.addPass(new RenderPass(scene, camera));

    this.depthAtmosPass = new Ps5DepthAtmospherePass(camera, pw, ph);
    this.depthAtmosPass.uniforms.uEnableAo.value = enableAo ? 1.0 : 0.0;
    this.composer.addPass(this.depthAtmosPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(pw / 2)), Math.max(1, Math.floor(ph / 2))),
      0.22,
      0.58,
      1.18
    );
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(Ps5FilmicGradeShader);
    this.gradePass.uniforms.uResolution.value.set(pw, ph);
    this.composer.addPass(this.gradePass);

    if (enableSmaa) {
      this.smaaPass = new SMAAPass(pw, ph);
      this.composer.addPass(this.smaaPass);
    }
  }

  /** Where the scene itself is drawn, before any effects. */
  public get sceneTarget(): THREE.WebGLRenderTarget {
    return this.composer.readBuffer;
  }

  public applyMood(mood: PostProcessMood, sunDir: THREE.Vector3): void {
    this.depthAtmosPass.setSunDirection(sunDir);
    this.depthAtmosPass.uniforms.uAoStrength.value = mood.aoStrength;
    this.depthAtmosPass.uniforms.uAoRadius.value = mood.aoRadius;
    this.depthAtmosPass.uniforms.uShaftIntensity.value = mood.shaftIntensity;
    this.depthAtmosPass.uniforms.uShaftColor.value.copy(mood.shaftColor);
    this.depthAtmosPass.uniforms.uHazeColor.value.copy(mood.hazeColor);
    this.depthAtmosPass.uniforms.uHazeSunColor.value.copy(mood.hazeSunColor);
    this.depthAtmosPass.uniforms.uHazeDensity.value = mood.hazeDensity;

    this.bloomPass.strength = mood.bloomStrength;
    this.bloomPass.threshold = mood.bloomThreshold;
    this.bloomPass.radius = mood.bloomRadius;

    this.gradePass.uniforms.uExposure.value = mood.exposure;
    this.gradePass.uniforms.uContrast.value = mood.contrast;
    this.gradePass.uniforms.uSaturation.value = mood.saturation;
    this.gradePass.uniforms.uClarity.value = mood.clarity;
    this.gradePass.uniforms.uShadowTint.value.copy(mood.shadowTint);
    this.gradePass.uniforms.uHighlightTint.value.copy(mood.highlightTint);
    this.gradePass.uniforms.uVignette.value = mood.vignette;
    this.gradePass.uniforms.uRainMist.value = mood.rainMist;
  }

  /** How much the edges of the picture smear, 0 to 1. */
  public setRush(rush: number): void {
    this.gradePass.uniforms.uRush.value = rush;
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomPass.enabled = enabled;
  }

  public setAoEnabled(enabled: boolean): void {
    this.depthAtmosPass.uniforms.uEnableAo.value = enabled ? 1.0 : 0.0;
  }

  public setSize(width: number, height: number, dpr: number): void {
    const pw = Math.max(1, Math.floor(width * dpr));
    const ph = Math.max(1, Math.floor(height * dpr));
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.depthAtmosPass.setSize(pw, ph);
    this.bloomPass.setSize(Math.max(1, Math.floor(pw / 2)), Math.max(1, Math.floor(ph / 2)));
    this.gradePass.uniforms.uResolution.value.set(pw, ph);
    if (this.smaaPass) {
      this.smaaPass.setSize(pw, ph);
    }
  }

  public render(elapsed: number): void {
    this.gradePass.uniforms.uTime.value = elapsed;
    this.composer.render();
  }

  public dispose(): void {
    this.depthAtmosPass.dispose();
    this.bloomPass.dispose();
    this.gradePass.dispose();
    this.smaaPass?.dispose();
    this.depthTex1.dispose();
    this.depthTex2.dispose();
    this.primaryRT.dispose();
    this.composer.dispose();
  }
}
