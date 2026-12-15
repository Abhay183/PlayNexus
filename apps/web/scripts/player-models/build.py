"""
Builds one cricket player GLB (public/models/players/) with MPFB, the MakeHuman plugin for Blender.
All assets come from the CC0 "MakeHuman system assets" pack. See build_all.sh and ../../public/models/players/README.md.

Usage: blender -b --python build.py -- <out.glb> <skin> <hair> <african> <asian> <caucasian> <muscle> <height> <weight>

The kit (male_casualsuit06: white tee + denim) is split into two material slots, kit_shirt and kit_trousers, by
the fabric colour under each face; the game greyscales their textures and tints them with the team colours.
"""
import bpy, sys, os
import numpy as np
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

argv = sys.argv[sys.argv.index("--") + 1:]
out, skin, hair = argv[0], argv[1], argv[2]
ra, ras, rc, muscle, height, weight = map(float, argv[3:9])
DATA = os.path.join(os.environ["BLENDER_USER_RESOURCES"], "mpfb", "data")

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

macro = TargetService.get_default_macro_info_dict()
macro.update({"gender": 1.0, "age": 0.5, "muscle": muscle, "weight": weight, "height": height, "proportions": 0.6})
macro["race"] = {"african": ra, "asian": ras, "caucasian": rc}
base = HumanService.create_human(scale=0.1, feet_on_ground=True, macro_detail_dict=macro)
rig = HumanService.add_builtin_rig(base, "game_engine")

def asset(rel, kind, mat="GAMEENGINE"):
    return HumanService.add_mhclo_asset(os.path.join(DATA, rel), base, asset_type=kind, subdiv_levels=0, material_type=mat)

HumanService.set_character_skin(os.path.join(DATA, "skins", skin, skin + ".mhmat"), base, skin_type="GAMEENGINE", material_instances=False)
eyes = asset("eyes/low-poly/low-poly.mhclo", "Eyes")
brows = asset("eyebrows/eyebrow001/eyebrow001.mhclo", "Eyebrows")
hairo = asset(f"hair/{hair}/{hair}.mhclo", "Hair")
suit = asset("clothes/male_casualsuit06/male_casualsuit06.mhclo", "Clothes")
shoes = asset("clothes/shoes05/shoes05.mhclo", "Clothes")

for o, n in [(base, "body"), (eyes, "eyes"), (brows, "brows"), (hairo, "hair"), (suit, "kit"), (shoes, "shoes")]:
    o.name = n

def first_image(mat):
    if not mat or not mat.use_nodes:
        return None
    for nd in mat.node_tree.nodes:
        if nd.type == "TEX_IMAGE" and nd.image and "normal" not in nd.image.name.lower() and nd.label.lower() != "normalmap":
            return nd.image
    return None

# ---- kit: split the suit into shirt / trousers by the fabric colour under each face (white tee vs denim) ----
me = suit.data
src = me.materials[0]
img = first_image(src)
shirt = src.copy(); shirt.name = "kit_shirt"
trou = src.copy(); trou.name = "kit_trousers"
me.materials.clear(); me.materials.append(shirt); me.materials.append(trou)
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
uv = me.uv_layers.active.data
pelvis = rig.data.bones.get("pelvis")
hip_z = (rig.matrix_world @ pelvis.head_local).z
mw = suit.matrix_world
n_sh = n_tr = 0
for p in me.polygons:
    u = sum(uv[li].uv[0] for li in p.loop_indices) / p.loop_total
    v = sum(uv[li].uv[1] for li in p.loop_indices) / p.loop_total
    r, g, b, _ = px[min(H - 1, max(0, int(v * H))), min(W - 1, max(0, int(u * W)))]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    denim = (b - r) > 0.06 or lum < 0.42
    z = (mw @ p.center).z
    # Faces well above the hips are always shirt, well below always trousers; in between the colour decides.
    tr = z < hip_z - 0.25 or (z < hip_z + 0.2 and denim)
    p.material_index = 1 if tr else 0
    n_tr += tr; n_sh += not tr
print("SPLIT shirt", n_sh, "trousers", n_tr)

# ---- downscale textures for the web ----
for img in bpy.data.images:
    if img.size[0] == 0:
        continue
    n = img.name.lower()
    target = 1024 if ("skin" in n or "diffuse" in n and ("male" in n or "skin" in n)) else 512
    if "young" in n or "skinned" in n:
        target = 1024
    if img.size[0] > target:
        img.scale(target, target)

bpy.ops.object.select_all(action="DESELECT")
for o in bpy.data.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=out, export_format="GLB", use_selection=True, export_apply=True,
    export_animations=False, export_skins=True, export_morph=False, export_yup=True,
    export_image_format="WEBP", export_image_quality=80, export_cameras=False, export_lights=False,
)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
print("BUILT", out, "tris(pre-mask)", tris, "bones", len(rig.data.bones), "hip", round(hip_z, 3))
print("BONES", ",".join(b.name for b in rig.data.bones))
