import * as THREE from 'three';

const IRON_MAT = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.55, metalness: 0.6 });
const HOT_MAT = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });

export function createCannonballVisual({ radius = 0.55, hot = false } = {}) {
  const group = new THREE.Group();
  group.name = 'Cannonball';

  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), IRON_MAT);
  ball.castShadow = true;
  group.add(ball);

  const glow = new THREE.Mesh(new THREE.SphereGeometry(radius * 2.1, 10, 8), HOT_MAT);
  glow.visible = hot;
  group.add(glow);

  return {
    group,
    step({ position }) {
      group.position.copy(position);
    },
  };
}
