/** The page that pictures.py takes its pictures from. */
import * as THREE from 'three';
import { VEHICLES } from '../../src/data/vehicles';
import { CAR_SPECS, CarController, type CarModelId } from '../../src/game/carController';
import { AS_PICTURED, lightUp, lookFrom, pictureWidth } from '../../src/game/showroom';
import { markGameStarted } from '../../src/game/startup';

const WIDTH = 256 * 6;
const HEIGHT = 144 * 6;

markGameStarted();
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(WIDTH, HEIGHT);
renderer.setClearColor(0, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
const scene = new THREE.Scene();
lightUp(renderer, scene);

async function shoot(id: CarModelId): Promise<string> {
  const car = new CarController(new THREE.Scene(), id);
  await car.getModelReadyPromise();
  car.group.position.y = -0.16; // the road surface sits this far above the car's own zero
  car.group.rotation.y = AS_PICTURED;
  scene.add(car.group);
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 60);
  lookFrom(camera, WIDTH, HEIGHT, WIDTH / pictureWidth(CAR_SPECS[id].body));
  renderer.render(scene, camera);
  scene.remove(car.group);
  return renderer.domElement.toDataURL('image/png');
}

Object.assign(window, { shoot, vehicles: VEHICLES.map((v) => v.id) });
