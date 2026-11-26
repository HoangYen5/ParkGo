# Mô hình GLB theo LOD

Xuất từ Blender:

```
blender -b ../bcons-green-topaz-detailed.blend --python tools/blender/export_lod.py -- --out frontend/public/models
```

| File | LOD | Dùng ở frontend |
|---|---|---|
| `building_lod0.glb` | LOD0 – khối tòa nhà | thay khối dựng thủ tục khi `VITE_USE_GLB=true` |
| `building_lod1.glb` | LOD1 – lưới giản lược | khai báo trong `indoor.model_asset`, dành cho client khác |
| `building_lod2.glb` | LOD2 – chi tiết đầy đủ | như trên |

Khi chưa có GLB, frontend dựng LOD0/LOD1/LOD2 trực tiếp từ hình học trong CSDL.
