import * as THREE from 'three';

export interface CharacterRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
}

/** A simple body made of capsules, in place of somebody whose model is still loading or could not be. */
export function buildStandIn(jerseyHex: number, trimHex: number, skinHex: number, shortsHex: number): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.72 });
  const jerseyMat = new THREE.MeshStandardMaterial({ color: jerseyHex, roughness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.55 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: shortsHex, roughness: 0.78 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1612, roughness: 0.85 });

  const shadowGeom = new THREE.CircleGeometry(0.42, 14);
  shadowGeom.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeom,
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadow.position.y = 0.025;
  root.add(shadow);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.48, 12), jerseyMat);
  torso.position.y = 1.15;
  torso.scale.set(1.12, 1, 0.72);
  torso.castShadow = true;
  body.add(torso);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.07, 0.25), trimMat);
  stripe.position.y = 1.24;
  body.add(stripe);

  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.26, 5, 8), jerseyMat);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.position.y = 1.37;
  body.add(shoulders);

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.12, 5, 8), shortsMat);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.position.y = 0.89;
  body.add(pelvis);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.11, 8), skinMat);
  neck.position.y = 1.44;
  body.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.112, 12, 10), skinMat);
  head.position.y = 1.58;
  head.scale.set(0.95, 1.04, 0.98);
  head.castShadow = true;
  body.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.position.y = 1.6;
  body.add(hair);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.106, 0.014, 6, 14), trimMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.615;
  body.add(band);

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.105, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 5, 8), shortsMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 5, 8), skinMat);
    calf.position.y = -0.54;
    calf.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.12, 4, 8), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.82, -0.045);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.03, 0.2), soleMat);
    accent.position.set(0, -0.855, -0.045);
    pivot.add(thigh, calf, shoe, accent);
    return pivot;
  };
  const leftLegPivot = makeLeg(-1);
  const rightLegPivot = makeLeg(1);
  body.add(leftLegPivot, rightLegPivot);

  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.23, 1.36, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.19, 4, 8), skinMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.19, 4, 8), skinMat);
    fore.position.set(0, -0.37, -0.04);
    fore.rotation.x = 0.22;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), skinMat);
    hand.position.set(0, -0.51, -0.07);
    pivot.add(upper, fore, hand);
    return pivot;
  };
  const leftArmPivot = makeArm(-1);
  const rightArmPivot = makeArm(1);
  body.add(leftArmPivot, rightArmPivot);

  root.add(body);
  root.visible = false;
  return { root, body, leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot };
}
