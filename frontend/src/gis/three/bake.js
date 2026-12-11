import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Gộp mọi mesh dưới `root` thành 1 mesh / vật liệu (giảm draw call: GLB xuất mỗi vật liệu
 * của mỗi object thành một mesh riêng). Vật liệu trùng thuộc tính được gộp làm một.
 * Ma trận của từng mesh được "nướng" vào toạ độ đỉnh; trả về Group mới (cùng vị trí với root).
 */
export function bakeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const local = (o) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
  const mats = new Map(); // khoá thuộc tính → vật liệu dùng chung
  const buckets = new Map(); // khoá vật liệu + bộ thuộc tính hình học → nhóm mesh
  const keep = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material) || o.isInstancedMesh || o.isSkinnedMesh || o.morphTargetInfluences) { keep.push(o); return; }
    const m = o.material;
    // không dùng tên: Blender nhân bản vật liệu thành "X.001", "X.002"… y hệt nhau
    const mk = [m.type, m.color?.getHex(), m.map?.source?.uuid, m.normalMap?.source?.uuid, m.roughness, m.metalness, m.transparent,
      m.opacity, m.emissive?.getHex(), m.side, m.vertexColors, m.polygonOffset && m.polygonOffsetUnits].join('|');
    if (!mats.has(mk)) mats.set(mk, m);
    const g = o.geometry;
    const gk = `${mk}#${Object.keys(g.attributes).sort().join(',')}${g.index ? '+i' : ''}`;
    if (!buckets.has(gk)) buckets.set(gk, { material: mats.get(mk), parts: [] });
    buckets.get(gk).parts.push(o);
  });

  const out = new THREE.Group();
  out.name = `${root.name || 'model'}-baked`;
  out.applyMatrix4(root.matrixWorld);
  for (const { material, parts } of buckets.values()) {
    const geos = parts.map((o) => o.geometry.clone().applyMatrix4(local(o)));
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) { keep.push(...parts); geos.forEach((g) => g.dispose()); continue; } // kiểu thuộc tính lệch: giữ mesh lẻ
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = material.name;
    mesh.castShadow = parts.some((o) => o.castShadow);
    mesh.receiveShadow = parts.some((o) => o.receiveShadow);
    out.add(mesh);
    parts.forEach((o) => o.geometry.dispose());
  }
  for (const o of keep) {
    const m = local(o);
    o.removeFromParent();
    m.decompose(o.position, o.quaternion, o.scale);
    out.add(o);
  }
  return out;
}
