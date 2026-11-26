import * as THREE from 'three';

/**
 * Chuyển hệ toạ độ cục bộ của CSDL (SRID 0: X Đông, Y Bắc, Z cao độ — mét)
 * sang hệ Three.js (x phải, y lên, z hướng về người xem).
 *     three.x =  X - cx,   three.y = Z,   three.z = -(Y - cy)
 */
export function createProjection(center) {
  const { x: cx, y: cy } = center;
  return {
    center,
    toVec3: (x, y, z = 0) => new THREE.Vector3(x - cx, z, -(y - cy)),
    fromVec3: (v) => ({ x: v.x + cx, y: -v.z + cy, z: v.y }),
    /** Đỉnh polygon → THREE.Shape (trong mặt phẳng XY, sẽ xoay -90° quanh X) */
    toShape(polygon) {
      const shape = new THREE.Shape();
      polygon.forEach(([x, y], i) => (i ? shape.lineTo(x - cx, y - cy) : shape.moveTo(x - cx, y - cy)));
      shape.closePath();
      return shape;
    },
  };
}

/**
 * Ánh xạ ảnh mặt bằng (render từ Blender, 2000×1280 px) ↔ toạ độ mét.
 * PHẢI khớp tools/layout/building-layout.mjs (SCALE_PX_PER_M, ORIGIN).
 */
export const FLOORPLAN_FRAME = Object.freeze({ width: 2000, height: 1280, scale: 17, originX: 105, originY: 1200 });

export function floorplanUv(x, y) {
  const f = FLOORPLAN_FRAME;
  return [(x * f.scale + f.originX) / f.width, 1 - (f.originY - y * f.scale) / f.height];
}
