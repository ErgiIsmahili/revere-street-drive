import * as THREE from 'three';

/** A mesh for many cars, and how many of them are in the picture this time. */
export class CarCrowd {
  public count = 0;

  constructor(public readonly mesh: THREE.InstancedMesh) {
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  public static make(geometry: THREE.BufferGeometry, material: THREE.Material, most: number, painted: boolean, into: THREE.Object3D): CarCrowd {
    const mesh = new THREE.InstancedMesh(geometry, material, most);
    if (painted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    into.add(mesh);
    return new CarCrowd(mesh);
  }

  public begin(): void {
    this.count = 0;
  }

  public add(m: THREE.Matrix4, color?: THREE.Color): void {
    const { mesh } = this;
    if (this.count >= mesh.instanceMatrix.count) return;
    m.toArray(mesh.instanceMatrix.array, this.count * 16);
    if (color && mesh.instanceColor) color.toArray(mesh.instanceColor.array, this.count * 3);
    this.count++;
  }

  public end(): void {
    const { mesh, count } = this;
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    sendFirst(mesh.instanceMatrix, count);
    if (mesh.instanceColor) sendFirst(mesh.instanceColor, count);
  }
}

/** Sends only as much of a list to the graphics chip as is in use. */
export function sendFirst(attribute: THREE.InstancedBufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
