import type * as THREE from 'three';

/**
 * A blue sky that pales toward the horizon, the dark line of the town there, and the road below it, in the colors
 * of the light at that hour.
 */
const SKY = /* glsl */ `
#if ! defined( USE_ENVMAP ) && NUM_HEMI_LIGHTS > 0
  vec3 mirroredSky( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
    vec3 way = inverseTransformDirection( reflect( - viewDir, normal ), viewMatrix );
    vec3 sky = hemisphereLights[ 0 ].skyColor;
    sky *= min( 1.0, 0.25 / dot( sky, vec3( 0.3333 ) ) ); // that light is there for the streets, and can be more than a mirror shows
    vec3 haze = mix( vec3( dot( sky, vec3( 0.3333 ) ) ), sky, 0.35 ) * 3.8;
    vec3 ground = min( hemisphereLights[ 0 ].groundColor, vec3( 0.06 ) ); // seen from the side, a town is darker than its bright streets
    float soft = 0.03 + 0.7 * roughness;
    vec3 above = mix( haze, sky * 1.5, smoothstep( 0.0, 0.7 + soft, way.y ) );
    vec3 below = mix( ground, ground * 2.0 + haze * 0.075, smoothstep( 0.0, 0.8 + soft, - way.y ) );
    return mix( below, above, smoothstep( - soft, soft, way.y ) );
  }
#endif
`;

const USE = /* glsl */ `
#include <lights_fragment_maps>
#if ! defined( USE_ENVMAP ) && NUM_HEMI_LIGHTS > 0
  radiance += mirroredSky( geometryViewDir, geometryNormal, material.roughness );
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += mirroredSky( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
  #endif
#endif
`;

/**
 * Gives chrome and lacquer something to mirror where the game runs without reflections, as it does on phones to
 * save memory. Without it they are black there. Costs no texture, and steps aside where real reflections are on.
 */
export function mirrorSky(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = addMirroredSky;
}

/** The same for a material whose shader is changed in other ways too. */
export function addMirroredSky(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${SKY}\nvoid main() {`)
    .replace('#include <lights_fragment_maps>', USE);
}
