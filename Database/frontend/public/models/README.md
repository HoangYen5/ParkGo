# Mô hình 3D cho web

Sinh bằng `tools/blender/export_web.py` từ `bcons-green-topaz-detailed.blend` (cần Blender ≥ 5.3):

```powershell
blender -b ..\bcons-green-topaz-detailed.blend --python tools\blender\export_web.py -- --out frontend\public\models
```

| File | Dùng ở frontend |
|---|---|
| `building_lod2.glb` | LOD2 (tô một màu) và nền của LOD3 (vật liệu gốc) |
| `building_detail.glb` | LOD3 — nạp lười khi người dùng lần đầu tới LOD3 |
| `building_meta.json` | thông số khớp toạ độ Blender → CSDL, số mặt, kích thước |

File nén Draco — bộ giải nén nằm ở `public/draco/` (chép từ `three/examples/jsm/libs/draco/gltf`).
Thiếu GLB thì frontend tự dùng khối đùn từ footprint trong CSDL.
