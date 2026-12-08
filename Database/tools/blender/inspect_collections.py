"""Hộp bao + số mặt theo collection, và vài đối tượng mẫu (để khớp toạ độ với CSDL)."""
import bpy
from mathutils import Vector

deps = bpy.context.evaluated_depsgraph_get()


def bbox(objs):
    lo = Vector((1e9,) * 3)
    hi = Vector((-1e9,) * 3)
    faces = 0
    for o in objs:
        if o.type != "MESH":
            continue
        ev = o.evaluated_get(deps)
        for c in ev.bound_box:
            w = ev.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
        faces += len(ev.data.polygons)
    return lo, hi, faces


for col in bpy.context.scene.collection.children:
    lo, hi, f = bbox(col.all_objects)
    print(f"COL {col.name:45s} faces={f:>9d} min=({lo.x:.1f},{lo.y:.1f},{lo.z:.1f}) max=({hi.x:.1f},{hi.y:.1f},{hi.z:.1f})")

for name in ["Ham B2 - Gui o to", "Tang 07 - Can ho", "Mai", "Mat dat - Duong di - Thoat hiem"]:
    col = bpy.data.collections.get(name)
    if col:
        for o in list(col.all_objects)[:3]:
            print("OBJ", name, o.name, tuple(round(v, 2) for v in o.location), tuple(round(v, 2) for v in o.dimensions))

cars = [o for o in bpy.data.collections["Ham B2 - O to Kenney CC0"].all_objects][:6]
for o in cars:
    print("CAR", o.name, tuple(round(v, 2) for v in o.matrix_world.translation), len(o.data.polygons) if o.type == "MESH" else o.type)
lab = bpy.data.collections.get("Nhan")
if lab:
    for o in list(lab.all_objects)[:42]:
        print("LBL", o.name, tuple(round(v, 1) for v in o.matrix_world.translation), getattr(o.data, "body", "")[:40])
