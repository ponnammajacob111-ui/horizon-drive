import * as THREE from 'three';

const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();

// Create an InstancedMesh from a list of simple transform/color descriptors.
export function makeInstancedMesh(geo, mat, items, opts = {}) {
  const { cast = true, receive = true, frustumCulled = false } = opts;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  let colored = false;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
    dummy.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color !== undefined) {
      mesh.setColorAt(i, tmpColor.set(it.color));
      colored = true;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (colored && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.frustumCulled = frustumCulled;
  return mesh;
}
