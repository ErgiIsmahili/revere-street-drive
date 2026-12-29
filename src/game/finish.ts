import * as THREE from 'three';

/**
 * The finish of the picture on low and medium graphics, close to what the grade in postProcessing.ts gives it on high.
 *
 * AgX by itself keeps very bright light from burning out, but it is meant to be graded after: as it comes, noon in
 * the sun looks like a gray day. So the dark parts get a little darker and colors a little stronger.
 */
const CONTRAST = 1.15;
const COLOR = 1.14;

const PLAIN = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
const FINISH = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  vec3 seen = pow( AgXToneMapping( color ), vec3( ${CONTRAST.toFixed(2)} ) );
  return clamp( mix( vec3( dot( seen, vec3( 0.2126, 0.7152, 0.0722 ) ) ), seen, ${COLOR.toFixed(2)} ), 0.0, 1.0 );
}`;

/** Call before anything is drawn. Answers whether three.js still has the place for it, which verify:sky asks. */
export function layFinish(): boolean {
  const chunks = THREE.ShaderChunk;
  chunks.tonemapping_pars_fragment = chunks.tonemapping_pars_fragment.replace(PLAIN, FINISH);
  return chunks.tonemapping_pars_fragment.includes(FINISH);
}

/** What the renderer's `toneMapping` has to be for it. */
export const FINISHED = THREE.CustomToneMapping;
