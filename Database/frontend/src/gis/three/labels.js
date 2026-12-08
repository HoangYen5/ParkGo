import * as THREE from 'three';

/**
 * Nhãn chữ dạng Sprite (luôn quay về camera) vẽ bằng Canvas.
 * Dùng cho mã ô đỗ, tên phòng, nhãn thang máy, "Bạn ở đây"...
 */
export function createLabel(text, { bg = '#1F1F1F', fg = '#FFFFFF', scale = 1, icon = null } = {}) {
  const font = '600 44px "Be Vietnam Pro", system-ui, sans-serif';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  const pad = 26;
  const iconW = icon ? 52 : 0;
  const w = Math.ceil(ctx.measureText(text).width + pad * 2 + iconW);
  const hgt = 84;
  canvas.width = w;
  canvas.height = hgt + 18;

  ctx.font = font;
  ctx.fillStyle = bg;
  roundRect(ctx, 0, 0, w, hgt, 30);
  ctx.fill();
  // mũi nhọn
  ctx.beginPath();
  ctx.moveTo(w / 2 - 14, hgt - 1);
  ctx.lineTo(w / 2, hgt + 16);
  ctx.lineTo(w / 2 + 14, hgt - 1);
  ctx.fill();

  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  if (icon) {
    ctx.font = '48px "Material Symbols Rounded"';
    ctx.fillText(icon, pad - 6, hgt / 2 + 2);
    ctx.font = font;
  }
  ctx.fillText(text, pad + iconW, hgt / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  const k = 0.016 * scale;
  sprite.scale.set(canvas.width * k, canvas.height * k, 1);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 20;
  sprite.userData.dispose = () => { tex.dispose(); mat.dispose(); };
  return sprite;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Giải phóng đệ quy geometry/material/texture của một Object3D */
export function disposeObject(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose?.();
    o.userData?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      m.map?.dispose?.();
      m.dispose?.();
    }
  });
}
