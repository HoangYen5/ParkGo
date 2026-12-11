"""Phân bố số mặt trong các collection chi tiết (để chọn mức giản lược khi xuất web)."""
import bpy
from collections import Counter

for name in ["Tang 02-13 - Chi tiet kien truc", "Tang 02 - Can ho mau Kenney CC0", "Tang 01 - Noi that va sanh",
             "Mai - Thiet bi ky thuat", "Ham B2 - Gui o to", "Tang 07 - Can ho", "Mat dat - Duong di - Thoat hiem"]:
    col = bpy.data.collections[name]
    objs = [o for o in col.all_objects if o.type == "MESH"]
    groups = Counter()
    faces = Counter()
    for o in objs:
        key = o.name.rsplit("_", 1)[0] if any(ch.isdigit() for ch in o.name[-3:]) else o.name
        key = "".join(c for c in key if not c.isdigit()).rstrip("_.")
        groups[key] += 1
        faces[key] += len(o.data.polygons)
    print("==", name, len(objs), "objs")
    for k, f in faces.most_common(14):
        print(f"   {k:40s} n={groups[k]:4d} faces={f:8d}")
    mats = Counter(s.material.name for o in objs for s in o.material_slots if s.material)
    print("   mats:", mats.most_common(12))
