"""
Liệt kê nội dung file .blend: collection, đối tượng, số đỉnh, hộp bao, vật liệu, modifier.
    blender -b ../bcons-green-topaz-detailed.blend --python tools/blender/inspect_blend.py
"""
import bpy
from mathutils import Vector

scene = bpy.context.scene
print("=== SCENE", scene.name, "unit", scene.unit_settings.system, scene.unit_settings.scale_length)
print("=== VERSION", bpy.data.version)


def walk(col, depth=0):
    objs = list(col.objects)
    print("  " * depth + f"[C] {col.name}  objs={len(objs)}  hide={col.hide_viewport}/{col.hide_render}")
    for c in col.children:
        walk(c, depth + 1)


walk(scene.collection)

deps = bpy.context.evaluated_depsgraph_get()
lo = Vector((1e9, 1e9, 1e9))
hi = Vector((-1e9, -1e9, -1e9))
total_v = total_f = 0
by_type = {}
rows = []
for o in scene.objects:
    by_type[o.type] = by_type.get(o.type, 0) + 1
    if o.type != "MESH":
        continue
    ev = o.evaluated_get(deps)
    me = ev.to_mesh()
    nv, nf = len(me.vertices), len(me.polygons)
    corners = [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    olo = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
    ohi = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
    ev.to_mesh_clear()
    if o.visible_get():
        total_v += nv
        total_f += nf
        lo = Vector((min(lo.x, olo.x), min(lo.y, olo.y), min(lo.z, olo.z)))
        hi = Vector((max(hi.x, ohi.x), max(hi.y, ohi.y), max(hi.z, ohi.z)))
    rows.append((nf, o.name, o.users_collection[0].name if o.users_collection else "-", o.visible_get(),
                 [m.type for m in o.modifiers], [s.material.name if s.material else None for s in o.material_slots][:4],
                 tuple(round(v, 1) for v in olo), tuple(round(v, 1) for v in ohi)))

print("=== TYPES", by_type)
print("=== VISIBLE MESH TOTAL verts", total_v, "faces", total_f)
print("=== BBOX", tuple(round(v, 2) for v in lo), tuple(round(v, 2) for v in hi))
rows.sort(reverse=True)
print("=== TOP OBJECTS (faces, name, collection, visible, modifiers, materials, min, max)")
for r in rows[:60]:
    print(r)
print("=== OBJECT COUNT", len(rows))
print("=== MATERIALS", len(bpy.data.materials), [m.name for m in bpy.data.materials][:60])
print("=== IMAGES", [(i.name, i.size[:], i.filepath) for i in bpy.data.images][:30])
