"""Workbench preview of the garments over the body: /tmp/bl/bin/python preview_garments.py out_prefix [view ...]  (views: front back side three; optional focus=hand|foot|head)"""
import bpy, json, sys, os, math
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); pre = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/w/gp'
args = sys.argv[sys.argv.index('--') + 2:] if '--' in sys.argv else []
body = json.load(open('/tmp/hero-cache/body_full.json')); G = json.load(open(os.path.join(HERE, 'out/garments.json')))
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
def mk(name, P, T, col):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(P[i:i + 3]) for i in range(0, len(P), 3)], [], [tuple(T[i:i + 3]) for i in range(0, len(T), 3)]); me.update()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); m = bpy.data.materials.new(name); m.diffuse_color = col; ob.data.materials.append(m); return ob
hide = [a for a in args if a.startswith('hide=')]; hide = hide[0][5:].split(',') if hide else []
mk('body', body['P'], body['T'], (0.75, 0.55, 0.42, 1))
cols = dict(tunic=(0.85, 0.45, 0.1, 1), dhoti=(0.9, 0.88, 0.8, 1), dhotiLong=(0.9, 0.88, 0.8, 1), sash=(0.7, 0.1, 0.1, 1), cuirass=(0.6, 0.6, 0.65, 1), shoes=(0.3, 0.15, 0.08, 1), hands=(0.85, 0.62, 0.48, 1), turban=(0.2, 0.3, 0.7, 1), cap=(0.2, 0.7, 0.3, 1))
for k, g in G.items():
    if k in hide or (k == 'dhotiLong' and 'dhotiLong' not in args) or (k in ('cuirass',) and 'cuirass' not in args): continue
    if k == 'turban' and 'turban' not in args: continue
    if k == 'cap' and 'cap' not in args: continue
    mk(k, g['P'], g['T'], cols[k])
sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_cavity = False
sc.render.resolution_x = 900; sc.render.resolution_y = 1200; sc.render.film_transparent = False
w = bpy.data.worlds.new('w'); w.color = (0.5, 0.6, 0.75); sc.world = w
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.type = 'ORTHO'
focus = [a for a in args if a.startswith('focus=')]; focus = focus[0][6:] if focus else 'full'
F = dict(full=((0, 0.85, 0.0), 1.9), hand=((0.5, 1.0, 0.2), 0.5), foot=((0.2, 0.07, 0.06), 0.4), head=((0, 1.55, 0.06), 0.5), torso=((0, 1.15, 0.05), 1.0))[focus]
for v in [a for a in args if a in ('front', 'back', 'side', 'three', 'top')] or ['front']:
    ang = dict(front=0, back=180, side=90, three=35, top=0)[v]; cam.ortho_scale = F[1]; r = 4; a = math.radians(ang)
    c = Vector(F[0]); co.location = c + Vector((math.sin(a) * r, 0.0 if v != 'top' else r, math.cos(a) * r if v != 'top' else 0.0)); 
    if v == 'top': co.location = c + Vector((0, r, 0.01))
    d = c - co.location; co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{pre}_{v}.png'; bpy.ops.render.render(write_still=True)
