"""
Xuất mô hình Blender cho web (Three.js), khớp hệ toạ độ cục bộ của CSDL (SRID 0, mét).

    blender -b ../bcons-green-topaz-detailed.blend --python tools/blender/export_web.py -- --out frontend/public/models

Kết quả (nén Draco):
  building_lod2.glb    "hình dáng tòa nhà": vỏ từng tầng + mái + hầm + mặt đất (vật liệu gốc)
  building_detail.glb  chi tiết LOD3: nội thất (giản lược), thiết bị mái, thiết bị an toàn, vạch sơn
  building_meta.json   thông tin khớp toạ độ, số mặt, hộp bao — frontend đọc để kiểm tra

Bỏ qua: ô tô / xe máy (trạng thái xe lấy từ CSDL theo thời gian thực), nhãn chữ, camera, đèn.

Khớp toạ độ (mô hình Blender đặt tâm ở gốc, tầng cao 3,2 m; CSDL dùng tầng 3,3 m):
  - XY tháp  : hộp bao vỏ tầng Blender  → hộp bao building.footprint (CSDL)
  - XY hầm   : hộp bao vỏ hầm Blender   → hộp bao building.podium   (CSDL)
  - Z        : tuyến tính từng đoạn theo cao độ sàn từng tầng
"""
import argparse
import json
import os
import sys

import bpy
import numpy as np

# ------------------------------------------------------------------ cấu hình
LOD2_COLLECTIONS = [f"Tang {i:02d} - Can ho" for i in range(2, 14)] + [
    "Tang 01 - Shophouse", "Mai", "Ham B2 - Gui o to", "Ham B1 - Gui xe may", "Mat dat - Duong di - Thoat hiem",
]
DETAIL_COLLECTIONS = {
    # collection: tỉ lệ giữ lại mặt (Decimate collapse); 1 = giữ nguyên
    "Tang 02-13 - Chi tiet kien truc": 0.08,
    "Tang 02 - Can ho mau Kenney CC0": 0.12,
    "Tang 01 - Noi that va sanh": 1.0,
    "Mai - Thiet bi ky thuat": 1.0,
    "Mat dat - Lop phu san trong": 1.0,
    "Ham B1 - Thiet bi an toan": 1.0,
    "Ham B2 - Thiet bi an toan": 1.0,
}
# Bộ phận thuộc khối đế / hầm (khớp theo podium); còn lại khớp theo footprint tháp
PODIUM_COLLECTIONS = {"Ham B2 - Gui o to", "Ham B1 - Gui xe may", "Mat dat - Duong di - Thoat hiem",
                      "Ham B1 - Thiet bi an toan", "Ham B2 - Thiet bi an toan", "Mat dat - Lop phu san trong"}

# Hộp bao XY trong Blender (đo bằng inspect_collections.py)
BL_TOWER = (-43.3, -31.1, 43.2, 30.8)
BL_PODIUM = (-55.0, -35.0, 55.0, 34.0)
# Cao độ sàn Blender → CSDL (B2, B1, tầng 1, tầng 2, mái)
Z_BL = np.array([-6.6, -3.3, 0.0, 4.5, 42.9])
Z_DB = np.array([-6.5, -3.3, 0.0, 4.5, 44.1])


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="frontend/public/models")
    p.add_argument("--building", default="frontend/src/data/building.json")
    return p.parse_args(argv)


def bbox2(poly):
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    return (min(xs), min(ys), max(xs), max(ys))


def map_axis(v, src_lo, src_hi, dst_lo, dst_hi):
    return dst_lo + (v - src_lo) * (dst_hi - dst_lo) / (src_hi - src_lo)


def map_z(z):
    # tuyến tính từng đoạn; ngoài khoảng thì ngoại suy theo đoạn biên
    out = np.interp(z, Z_BL, Z_DB)
    lo = z < Z_BL[0]
    hi = z > Z_BL[-1]
    out[lo] = Z_DB[0] + (z[lo] - Z_BL[0]) * (Z_DB[1] - Z_DB[0]) / (Z_BL[1] - Z_BL[0])
    out[hi] = Z_DB[-1] + (z[hi] - Z_BL[-1]) * (Z_DB[-1] - Z_DB[-2]) / (Z_BL[-1] - Z_BL[-2])
    return out


def bake_object(src, ratio, frame_src, frame_dst, export_col):
    """Đối tượng mới: đã áp modifier (+ Decimate), toạ độ thế giới đã đổi sang hệ CSDL."""
    if ratio < 1.0:
        mod = src.modifiers.new("WEB_Decimate", "DECIMATE")
        mod.ratio = ratio
    deps = bpy.context.evaluated_depsgraph_get()
    ev = src.evaluated_get(deps)
    mesh = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=deps)
    if ratio < 1.0:
        src.modifiers.remove(src.modifiers["WEB_Decimate"])
    mesh.transform(src.matrix_world)
    n = len(mesh.vertices)
    if n:
        co = np.empty(n * 3, dtype=np.float64)
        mesh.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        co[:, 0] = map_axis(co[:, 0], frame_src[0], frame_src[2], frame_dst[0], frame_dst[2])
        co[:, 1] = map_axis(co[:, 1], frame_src[1], frame_src[3], frame_dst[1], frame_dst[3])
        co[:, 2] = map_z(co[:, 2])
        mesh.vertices.foreach_set("co", co.ravel())
        mesh.update()
    obj = bpy.data.objects.new(src.name + "_web", mesh)
    export_col.objects.link(obj)
    return obj, len(mesh.polygons)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


def export_glb(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
        export_image_format="WEBP", export_cameras=False, export_lights=False, export_extras=True,
    )
    print(f"  -> {path} ({os.path.getsize(path) / 1e6:.1f} MB)")


def main():
    args = parse_args()
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    with open(os.path.abspath(args.building), encoding="utf-8") as f:
        building = json.load(f)["building"]
    db_tower = bbox2(building["footprint"])
    db_podium = bbox2(building["podium"])

    export_col = bpy.data.collections.new("WEB_EXPORT")
    bpy.context.scene.collection.children.link(export_col)

    meta = {"source": os.path.basename(bpy.data.filepath), "blender": bpy.app.version_string,
            "frames": {"tower": {"blender": BL_TOWER, "db": db_tower}, "podium": {"blender": BL_PODIUM, "db": db_podium}},
            "z": {"blender": Z_BL.tolist(), "db": Z_DB.tolist()}, "files": {}}

    def bake_collections(names_ratio, prefix):
        parts = []
        faces = 0
        for name, ratio in names_ratio:
            col = bpy.data.collections.get(name)
            if not col:
                print("  ! thiếu collection", name)
                continue
            podium = name in PODIUM_COLLECTIONS
            objs = []
            for o in col.all_objects:
                if o.type != "MESH":
                    continue
                obj, f = bake_object(o, ratio, BL_PODIUM if podium else BL_TOWER, db_podium if podium else db_tower, export_col)
                objs.append(obj)
                faces += f
            if objs:
                safe = "".join(c if c.isalnum() else "_" for c in name)
                joined = join(objs, f"{prefix}_{safe}")
                joined["collection"] = name
                parts.append(joined)
            print(f"  {name}: {len(objs)} đối tượng")
        return parts, faces

    print("== LOD2: vỏ tòa nhà")
    lod2, f2 = bake_collections([(n, 1.0) for n in LOD2_COLLECTIONS], "LOD2")
    p2 = os.path.join(out, "building_lod2.glb")
    export_glb(p2, lod2)
    meta["files"]["building_lod2.glb"] = {"faces": f2, "bytes": os.path.getsize(p2), "nodes": [o.name for o in lod2]}

    print("== LOD3: chi tiết")
    det, f3 = bake_collections(list(DETAIL_COLLECTIONS.items()), "LOD3")
    p3 = os.path.join(out, "building_detail.glb")
    export_glb(p3, det)
    meta["files"]["building_detail.glb"] = {"faces": f3, "bytes": os.path.getsize(p3), "nodes": [o.name for o in det]}

    with open(os.path.join(out, "building_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print("== XONG", json.dumps({k: (v["faces"], v["bytes"]) for k, v in meta["files"].items()}))


main()
