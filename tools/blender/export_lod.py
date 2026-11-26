"""
Xuất mô hình Blender thành 3 file GLB theo LOD cho frontend (VITE_USE_GLB=true).

    blender -b ../bcons-green-topaz-detailed.blend --python tools/blender/export_lod.py -- --out frontend/public/models

  LOD2  building_lod2.glb  toàn bộ chi tiết (áp modifier)
  LOD1  building_lod1.glb  lưới giản lược bằng Decimate (tỉ lệ --ratio, mặc định 0.15)
  LOD0  building_lod0.glb  khối hộp bao (bounding box) của từng collection cấp 1

Hệ toạ độ: Blender dùng mét, trục Z lên; glTF tự đổi sang Y lên.
Gốc toạ độ phải trùng gốc hệ cục bộ trong CSDL (SRID 0) — nếu mô hình bị lệch,
dùng --offset X Y Z để dịch trước khi xuất.
"""
import argparse
import os
import sys

import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="frontend/public/models")
    p.add_argument("--ratio", type=float, default=0.15)
    p.add_argument("--offset", type=float, nargs=3, default=(0.0, 0.0, 0.0))
    return p.parse_args(argv)


def mesh_objects():
    return [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]


def select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]


def export(path, objs):
    select_only(objs)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
    print(f"  -> {path} ({len(objs)} đối tượng)")


def duplicate(objs):
    select_only(objs)
    bpy.ops.object.duplicate()
    return list(bpy.context.selected_objects)


def remove(objs):
    select_only(objs)
    bpy.ops.object.delete()


def main():
    args = parse_args()
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    objs = mesh_objects()
    offset = Vector(args.offset)
    if offset.length > 0:
        for o in objs:
            o.location += offset

    # LOD2 — đầy đủ
    export(os.path.join(out, "building_lod2.glb"), objs)

    # LOD1 — giản lược lưới
    lod1 = duplicate(objs)
    for o in lod1:
        mod = o.modifiers.new("LOD1_Decimate", "DECIMATE")
        mod.ratio = args.ratio
    export(os.path.join(out, "building_lod1.glb"), lod1)
    remove(lod1)

    # LOD0 — hộp bao theo collection cấp 1
    boxes = []
    for coll in bpy.context.scene.collection.children:
        members = [o for o in coll.all_objects if o.type == "MESH"]
        if not members:
            continue
        pts = [o.matrix_world @ Vector(c) for o in members for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        bpy.ops.mesh.primitive_cube_add(location=(lo + hi) / 2)
        cube = bpy.context.active_object
        cube.scale = (hi - lo) / 2
        cube.name = f"LOD0_{coll.name}"
        boxes.append(cube)
    export(os.path.join(out, "building_lod0.glb"), boxes)
    remove(boxes)


if __name__ == "__main__":
    main()
