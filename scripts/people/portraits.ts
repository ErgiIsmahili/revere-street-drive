/** The page that portraits.py takes its pictures from. */
import * as THREE from 'three';
import { Gestures } from '../../src/game/gestures';
import { CHARACTERS, closeUpActor, portraitOf } from '../../src/game/looks';
import { markGameStarted } from '../../src/game/startup';
import type { LookChoice } from '../../src/net/protocol';

const WIDTH = 240 * 4;
const HEIGHT = 300 * 4;

markGameStarted();
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(WIDTH, HEIGHT);
renderer.setClearColor(0, 0);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.35;

const scene = new THREE.Scene();
const light = (color: number, strength: number, x: number, y: number, z: number): void => {
  const lamp = new THREE.DirectionalLight(color, strength);
  lamp.position.set(x, y, z);
  scene.add(lamp);
};
scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x6d6257, 1.1));
light(0xfff1de, 3.4, -2.2, 2.6, 3.4);
light(0xbfd6ff, 2.2, 3, 2.4, -2.6);

async function shoot(look: LookChoice): Promise<string> {
  const actor = closeUpActor(look);
  while (!actor.ready) await new Promise((r) => setTimeout(r, 30));
  const height = CHARACTERS.find((c) => c.person === look.person)!.height;
  const camera = new THREE.PerspectiveCamera(17, WIDTH / HEIGHT, 0.1, 20);
  camera.position.set(0.25, height - 0.17, 2.55);
  camera.lookAt(0, height - 0.265, 0);
  actor.container.rotation.y = Math.PI - 0.3;
  scene.add(actor.container);
  const gestures = new Gestures(actor);
  gestures.eyesOn = camera.position;
  for (let t = 0; t < 1.2; t += 1 / 60) gestures.update({ dt: 1 / 60, anim: 'idle' });
  renderer.render(scene, camera);
  scene.remove(actor.container);
  return renderer.domElement.toDataURL('image/png');
}

/** Everyone in each of their shirts, with the file each picture belongs in. */
const looks = CHARACTERS.flatMap(({ person, shirts }) => [undefined, ...shirts.slice(1)].map((shirt): LookChoice => ({ person, shirt })));
Object.assign(window, { shoot, looks: looks.map((look) => ({ look, file: portraitOf(look) })) });
