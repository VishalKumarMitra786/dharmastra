"""Garments, hands, sandals and headwear for the game rig, built as lofted ring surfaces fitted to the dumped MakeHuman body (see garmentlib.py), then
baked in Blender: a fold-detailed high-poly copy of each cloth piece is baked to a tangent-space normal map on the low-poly UVs (Cycles, selected to active).
Run:  node tools/build-hero.mjs   (writes /tmp/hero-cache/body_full.json)  then  /tmp/bl/bin/python tools/blender/characters/garments.py
Out:  tools/blender/characters/out/garments.json (low-poly shells for build-hero.mjs), assets/characters/cloth_normal.webp (fold normals for the cloth cells).
Cells of the 4 x 4 atlas (same as src/gfx/human/paint.js): tunic [3,0], dhoti [0,2], leather [1,2], metal [2,2], sash [3,2], hair [2,1], cloth2 [3,1]."""
import os, sys, json, math
import bpy
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garmentlib import *

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
BODY0 = Body(os.environ.get('HERO_DUMP', '/tmp/hero-cache/body_full.json'))
# Idle pose of the legs and pelvis (first frame of the "idle" clip in assets/characters/anim/loco.glb, Euler XYZ radians): the stance garments must fit.
IDLE = {'thigh_L': (-0.1715, 0.06, -0.1324), 'shin_L': (0.3642, 0, 0), 'foot_L': (-0.2009, 0.0676, 0.141), 'thigh_R': (-0.1715, -0.06, 0.1324), 'shin_R': (0.3642, 0, 0), 'foot_R': (-0.2009, -0.0676, -0.141)}
POSER = Posed(BODY0, IDLE)
import copy
BODY = BODY0  # bind pose: hands, sleeves, sandals and ray_ao use it
PBODY = copy.copy(BODY0); PBODY.P = POSER.pose_points(BODY0.P, BODY0.W); PBODY.tree = cKDTree(PBODY.P)  # the posed body: kurta, dhoti, sash and cuirass are fitted to it, then un-posed
CELL = dict(tunic=(3, 0), dhoti=(0, 2), leather=(1, 2), metal=(2, 2), sash=(3, 2), hair=(2, 1), cloth2=(3, 1), skin=(2, 0))
def cell_uv(cell, uv):  # uv in 0..1 inside the cell (v down) -> whole-atlas uv (v down), inset like tools/build-hero.mjs
    cx, cy = CELL[cell]; uv = np.asarray(uv); return np.stack([(cx + 0.03 + 0.94 * uv[..., 0]) / 4, (cy + 0.03 + 0.94 * uv[..., 1]) / 4], -1)

NU = 24
TH = math.pi + np.arange(NU + 1) * TAU / NU  # angle 0 = front (+z), pi/2 = the body's left (+x); the UV seam is at the back (theta = pi)
rng = np.random.default_rng(7)

def hips_thigh_weights(x, y, y_top, y_bot, hip_w=0.5):
    """Skirt weights: hips at the top, toward the thighs (split by side) lower down, so the hem does not stretch between the legs."""
    t = float(np.clip((y_top - y) / max(1e-6, (y_top - y_bot)), 0, 1)); sL = 0.5 + 0.5 * float(np.clip(x / 0.11, -1, 1))
    return [['hips', 1 - t * (1 - hip_w)], ['thigh_L', t * (1 - hip_w) * sL], ['thigh_R', t * (1 - hip_w) * (1 - sL)]]

def unpose_grid(g):
    """X was fitted to the idle-posed body; move every vertex to the bind pose it must have so the idle skinning lands it back on X."""
    nr, nc, _ = g.X.shape; Xn = g.X.copy()
    for j in range(nr):
        for i in range(nc): Xn[j, i] = POSER.unpose(g.X[j, i], g.W[j * nc + i])
    g.X = Xn; return g

def finish_weights(w):
    w = [[b, v] for b, v in w if v > 1e-4]; w = sorted(w, key=lambda e: -e[1])[:4]; s = sum(v for _, v in w); return [[b, v / s] for b, v in w]

def outward_axis(X): return np.array([0, X[..., 1].mean(), X[..., 2].mean()])

# ---------------------------------------------------------------- body profile (replaces the noisy radial tables)
# Cloth sits on a superellipse ring fitted to three smooth curves measured from the body (half width, front and back depth per height, arms excluded), plus an
# ease that is a few centimetres at most. Real proportions are kept: the garment never adds a hip, a shelf or a skirt flare of its own.
_cap = BODY.arm & (np.abs(PBODY.P[:, 0]) < 0.2) & (PBODY.P[:, 1] > 1.27) & (PBODY.P[:, 1] < 1.46)  # the shoulder cap belongs to the garment's torso, not the sleeve
PROF = Profile(PBODY, (~BODY.arm | _cap) & (PBODY.P[:, 1] > 0.25) & (PBODY.P[:, 1] < 1.47), 0.30, 1.46)
SUPER_N = 2.5
def ring_xz(y, th, ease_x, ease_z, n=SUPER_N):
    """x, z of the ring at height y and angle th (0 = front, pi/2 = body left). ease_x/ease_z: cloth clearance at the sides and at front and back (metres)."""
    y = np.asarray(y, float); a = PROF.a(y) + ease_x; zf = PROF.zf(y) + ease_z; zb = PROF.zb(y) - ease_z; zc = 0.5 * (zf + zb); hz = 0.5 * (zf - zb)
    s = np.sin(th); c = np.cos(th); e = 2.0 / n
    return a * np.sign(s) * np.abs(s) ** e, zc + hz * np.sign(c) * np.abs(c) ** e

def lerp_tab(y, tab):
    ys = [t[0] for t in tab][::-1]; vs = [t[1] for t in tab][::-1]; return np.interp(y, ys, vs)

def ring3(y, th, ease_x, ease_z):
    y, th, ease_x, ease_z = np.broadcast_arrays(np.asarray(y, float), np.asarray(th, float), np.asarray(ease_x, float), np.asarray(ease_z, float))
    x, z = ring_xz(y, th, ease_x, ease_z); return np.stack([x, y, z], -1)

def hips_thigh_weights(x, y, y_top, y_bot, hip_w=0.5):
    """Skirt weights: hips at the top, toward the thighs (split by side) lower down, so the hem does not stretch between the legs."""
    t = float(np.clip((y_top - y) / max(1e-6, (y_top - y_bot)), 0, 1)); sL = 0.5 + 0.5 * float(np.clip(x / 0.11, -1, 1))
    return [['hips', 1 - t * (1 - hip_w)], ['thigh_L', t * (1 - hip_w) * sL], ['thigh_R', t * (1 - hip_w) * (1 - sL)]]

def finish_weights(w):
    w = [[b, v] for b, v in w if v > 1e-4]; w = sorted(w, key=lambda e: -e[1])[:4]; s = sum(v for _, v in w); return [[b, v / s] for b, v in w]

# ---------------------------------------------------------------- kurta (tunic): torso with a short straight skirt, sleeves
KURTA_HEM = 0.64
def kurta_ease(y):
    """(side, front/back) clearance in metres: snug at the shoulder, easy at the chest, a straight A-line below the waist. Never wider than 3.2 cm a side."""
    ex = lerp_tab(y, [(1.45, 0.006), (1.36, 0.010), (1.25, 0.016), (1.12, 0.017), (1.00, 0.019), (0.86, 0.020), (0.74, 0.022), (0.60, 0.028)])
    ez = lerp_tab(y, [(1.45, 0.008), (1.36, 0.012), (1.25, 0.016), (1.12, 0.017), (1.00, 0.017), (0.86, 0.016), (0.74, 0.019), (0.60, 0.024)])
    return ex, ez

def kurta_xyz(y, th, y_hem=KURTA_HEM):
    ex, ez = kurta_ease(y); tt = np.clip((0.78 - y) / (0.78 - y_hem), 0, 1)
    ripple = 0.003 * tt * np.sin(5 * th + 0.8) + 0.002 * tt * np.sin(9 * th + 2.1)  # hem drape, millimetres
    return ring3(y, th, ex + ripple, ez + ripple)

def kurta_torso(y_hem=KURTA_HEM):
    nf = np.array([0, 0.045, 0.095, 0.15, 0.215, 0.285, 0.36, 0.44, 0.52, 0.595, 0.67, 0.74, 0.81, 0.9, 1.0])
    nr = len(nf); th = TH[None, :]; neck_back = 1.408
    front = np.clip(np.cos(th), 0, 1)  # neckline: a shallow V in front, rounded to the shoulders
    ytop = neck_back - 0.03 * np.abs(np.sin(th)) ** 1.5 - 0.062 * front ** 2.2
    y = ytop + (y_hem - ytop) * nf[:, None]; y = y + 0 * th
    X = kurta_xyz(y, th, y_hem)
    # the collar must close in on the neck: pull the top rows toward the neck axis
    k = np.zeros((nr, 1)); k[:2, 0] = [0.0, 0.0]; cz = PROF.zc(np.clip(y, 0.3, 1.46)); X[..., 0] *= 1 - 0.5 * k; X[..., 2] = cz + (X[..., 2] - cz) * (1 - 0.4 * k)
    # follow the shoulder slope: a ring at constant height would stand up as a wing above the acromion
    _m = PBODY.P[:, 1] < 1.47; _x = np.abs(PBODY.P[_m, 0]); _y = PBODY.P[_m, 1]; _bins = np.arange(0, 0.34, 0.01); _top = np.array([_y[(_x >= b - 0.006) & (_x < b + 0.016)].max() if ((_x >= b - 0.006) & (_x < b + 0.016)).any() else 1.2 for b in _bins])
    _top = np.convolve(np.pad(_top, 1, mode='edge'), [0.25, 0.5, 0.25], mode='valid')
    X[..., 1] = np.where(X[..., 1] > 1.2, np.minimum(X[..., 1], np.interp(np.abs(X[..., 0]), _bins, _top) + 0.014), X[..., 1]); y = X[..., 1]
    uv = np.stack([np.broadcast_to((th - math.pi) / TAU, X.shape[:2]), np.broadcast_to(0.03 + 0.94 * nf[:, None], X.shape[:2])], -1)
    g = Grid('kurta', X, cell_uv('tunic', uv)); g.rows_y = y; g.th = TH
    W = []
    for j in range(nr):
        for i in range(NU + 1):
            p = X[j, i]
            if p[1] > 0.84: W.append(finish_weights(PBODY.weights_near(p[None, :], 5)[0]))
            else: W.append(finish_weights(hips_thigh_weights(p[0], p[1], 0.84, y_hem, 0.5)))
    g.W = W; return unpose_grid(g)

SLEEVE_COLS = 10
def sleeve(side, t_end=0.64):
    sx = 1 if side == 'L' else -1
    S = BODY.bones[f'upperarm_{side}']; E = BODY.bones[f'forearm_{side}']; ax = E - S; L = np.linalg.norm(ax); u = ax / L
    e1, e2 = orthoframe(u, np.array([0, 0, 1.0])); sel = BODY.P[BODY.dom == f'upperarm_{side}']
    nb = 20; ss = np.array([-0.045, 0.0, 0.22, 0.42, t_end]) * np.array([1, 1, 1, 1, 1]); ss = np.array([0.0, 0.0, 0.22 * L, 0.43 * L, t_end * L])
    rings = []; cen = []
    for k, s in enumerate(ss):
        s_eff = max(s, 0.10 * L); rel = sel - S; ax_c = rel @ u; m = np.abs(ax_c - s_eff) < 0.012
        if m.sum() < 6: m = np.abs(ax_c - s_eff) < 0.025
        q = rel[m]; c = q.mean(0); c = c - (c @ u) * u; qq = q - (q @ u)[:, None] * u
        x1 = qq @ e1 - (c @ e1); x2 = qq @ e2 - (c @ e2); ang = np.arctan2(x2, x1) % TAU; rad = np.hypot(x1, x2); r = np.full(nb, np.nan)
        for b in range(nb):
            cc = (b + 0.5) * TAU / nb; da = np.abs(((ang - cc) + math.pi) % TAU - math.pi); mm = da < TAU / nb * 0.8
            if mm.any(): r[b] = np.percentile(rad[mm], 40)
        r = circ_smooth(fill_nan_circ(r), 2); rings.append(r); cen.append(c)
    rings[0] = rings[0] * 0.8; rings[1] = rings[1] * 0.9
    X = np.zeros((len(ss), SLEEVE_COLS + 1, 3)); ang = np.arange(SLEEVE_COLS + 1) * TAU / SLEEVE_COLS
    for k, s in enumerate(ss):
        drop = 0.014 if k == 0 else 0.006 if k == 1 else 0.0
        loose = (0.004 if k == 0 else 0.012 + 0.016 * (k / (len(ss) - 1)))
        for i, a in enumerate(ang):
            b = (a / TAU) * nb - 0.5; b0 = int(math.floor(b)); tb = b - b0; rr = rings[k][b0 % nb] * (1 - tb) + rings[k][(b0 + 1) % nb] * tb
            X[k, i] = S + u * s + cen[k] + (np.cos(a) * e1 + np.sin(a) * e2) * (rr + loose) - np.array([0, drop, 0])
    # UV: u around the sleeve, v 0.55 at the shoulder to 0.93 at the cuff (the cuff border band lives at 0.9 to 0.97 of the cell)
    v = 0.55 + 0.38 * np.clip(ss / ss[-1], 0, 1)[:, None] * np.ones((1, SLEEVE_COLS + 1))
    uvv = np.stack([np.broadcast_to(0.325 + 0.35 * ang / TAU, v.shape), v], -1); g = Grid(f'sleeve_{side}', X, cell_uv('tunic', uvv))
    arm_tree = cKDTree(BODY.P[BODY.dom == f'upperarm_{side}']); arm_idx = np.where(BODY.dom == f'upperarm_{side}')[0]
    g.W = []
    for j in range(X.shape[0]):
        for i in range(X.shape[1]):
            d, k = arm_tree.query(X[j, i], k=3); acc = {}
            for dd, kk in zip(d, k):
                for b, x in BODY.W[arm_idx[kk]]: acc[b] = acc.get(b, 0) + x / (dd + 0.005)
            w = [[b, v] for b, v in acc.items()]; s_ = sum(v for _, v in w); w = [[b, v / s_] for b, v in w]
            if j == 0:  # the shoulder edge blends toward the chest so it does not tear away from the torso
                near = BODY.weights_near(X[j, i][None, :], 4)[0]; m = {}
                for b, v in w: m[b] = m.get(b, 0) + 0.5 * v
                for b, v in near: m[b] = m.get(b, 0) + 0.5 * v
                w = list(m.items())
            g.W.append(finish_weights(w))
    g.axis = (S, u, L); return g

# ---------------------------------------------------------------- dhoti
def dhoti_ease(y, y_hem):
    t = np.clip((0.92 - y) / 0.5, 0, 1); return 0.007 + 0.014 * t, 0.007 + 0.014 * t   # always inside the kurta's ease at the same height (checked: kurta >= dhoti + 3 mm for y > 0.64)

def dhoti(y_hem, name):
    rows = 10 if y_hem > 0.25 else 14; nf = np.linspace(0, 1, rows); y_top = 1.0; nu = 28; th = (math.pi + np.arange(nu + 1) * TAU / nu)[None, :]
    y = y_top + (y_hem - y_top) * nf[:, None] + 0 * th; ex, ez = dhoti_ease(y, y_hem)
    pleat = np.clip(np.cos(th), 0, 1) ** 4 * (0.006 * np.sin(th * 14 + 0.3) ** 2) * (1 - nf[:, None]) * 0 + 0.0035 * (1 - (1 - nf[:, None]) ** 2) * np.sin(5 * th + 0.7)
    X = ring3(y, th, ex + pleat, ez + pleat)
    # a wrapped skirt hangs from the hips, so it must stay at least as deep as the thighs swing: keep a floor on the front/back depth
    uv = np.stack([np.broadcast_to((th - math.pi) / TAU, X.shape[:2]), np.broadcast_to(0.03 + 0.92 * nf[:, None], X.shape[:2])], -1)
    g = Grid(name, X, cell_uv('dhoti', uv)); g.W = [finish_weights(hips_thigh_weights(X[j, i, 0], X[j, i, 1], 1.0, 0.45, 0.35)) for j in range(rows) for i in range(nu + 1)]
    return unpose_grid(g)

# ---------------------------------------------------------------- sash and cuirass
def sash():
    nr = 4; nu = NU; th = TH[None, :]; f = np.linspace(0, 1, nr)[:, None]; y = 1.035 - f * 0.085 - 0.012 * np.clip(np.cos(th), 0, 1) * (1 - 0.3 * f) + 0 * th
    ex, ez = kurta_ease(y); bump = 0.007 + 0.004 * np.sin(f * math.pi)   # a wound band: 7 to 11 mm proud of the kurta, not a shelf
    X = ring3(y, th, ex + bump, ez + bump)
    uv = np.stack([np.broadcast_to((th - math.pi) / TAU, X.shape[:2]), np.broadcast_to(f, X.shape[:2])], -1); g = Grid('sash', X, cell_uv('sash', uv))
    g.W = [finish_weights(PBODY.weights_near(X[j, i][None, :], 4)[0]) for j in range(nr) for i in range(NU + 1)]; return unpose_grid(g)

def cuirass():
    nr = 7; th = TH[None, :]; f = np.linspace(0, 1, nr)[:, None]; y = 1.305 - f * 0.265 + 0 * th
    X = ring3(y, th, 0.020 + 0.004 * np.sin(f * math.pi), 0.024 + 0.006 * np.sin(f * math.pi))
    uv = np.stack([np.broadcast_to((th - math.pi) / TAU, X.shape[:2]), np.broadcast_to(0.04 + 0.92 * f, X.shape[:2])], -1); g = Grid('cuirass', X, cell_uv('metal', uv))
    g.W = [finish_weights(PBODY.weights_near(X[j, i][None, :], 4)[0]) for j in range(nr) for i in range(NU + 1)]; return unpose_grid(g)

# ---------------------------------------------------------------- hands
def hand_frames(side):
    sx = 1 if side == 'L' else -1; B = BODY.bones
    # build the left hand and mirror it for the right: bones are mirror images, and grips.js already assumes a mirrored mesh
    H = B['hand_L']; a = B['fingers_L'] - H; a /= np.linalg.norm(a); tv = B['thumb_L'] - H; et = tv - (tv @ a) * a; et /= np.linalg.norm(et)
    c = np.cross(np.array([1.0, 0, 0]), a); c /= np.linalg.norm(c); p = c - (c @ a) * a; p /= np.linalg.norm(p)   # palm normal: the way a positive curl about x closes the fingers
    w = np.cross(p, a); w /= np.linalg.norm(w)
    if w @ et < 0: w = -w  # w points to the thumb side
    return H, a, p, w

def mirror_grid(g, name):
    X = g.X * np.array([-1, 1, 1]); W = [[[b.replace('_L', '_R') if b.endswith('_L') else b, v] for b, v in ws] for ws in g.W]
    ng = Grid(name, X[:, ::-1], g.UV[:, ::-1]); ng.W = None
    nr, nc = g.X.shape[:2]; ng.W = [W[j * nc + (nc - 1 - i)] for j in range(nr) for i in range(nc)]; ng.flip = True; return ng

def forearm_and_hand():
    """Left forearm (elbow to wrist, overlapping the upper arm a little) and a hand with a palm, four fingers and a thumb. Returns a list of Grids (left)."""
    S = BODY.bones['forearm_L']; Wr = BODY.bones['hand_L']; ax = Wr - S; L = np.linalg.norm(ax); u = ax / L
    e1, e2 = orthoframe(u, np.array([0, 0, 1.0])); sel = BODY.P[(BODY.dom == 'forearm_L')]
    ss = np.array([-0.05, -0.015, 0.5 * L, L - 0.004, L + 0.012]); nb = 20; rings = []; cen = []
    for s in ss:
        s_eff = float(np.clip(s, 0.01, L - 0.012)); rel = sel - S; ac = rel @ u; m = np.abs(ac - s_eff) < 0.014
        if m.sum() < 5: m = np.abs(ac - s_eff) < 0.03
        q = rel[m]; c = q.mean(0); c = c - (c @ u) * u; qq = q - (q @ u)[:, None] * u; x1 = qq @ e1; x2 = qq @ e2; ang = np.arctan2(x2, x1) % TAU; rad = np.hypot(x1, x2); r = np.full(nb, np.nan)
        for b in range(nb):
            cc = (b + 0.5) * TAU / nb; da = np.abs(((ang - cc) + math.pi) % TAU - math.pi); mm = da < TAU / nb * 0.8
            if mm.any(): r[b] = rad[mm].max()
        rings.append(circ_smooth(fill_nan_circ(r), 2)); cen.append(c)
    cols = 10; ang = np.arange(cols + 1) * TAU / cols; X = np.zeros((len(ss), cols + 1, 3))
    for k, s in enumerate(ss):
        for i, a in enumerate(ang):
            b = (a / TAU) * nb - 0.5; b0 = int(math.floor(b)); tb = b - b0; rr = rings[k][b0 % nb] * (1 - tb) + rings[k][(b0 + 1) % nb] * tb
            X[k, i] = S + u * s + cen[k] + (np.cos(a) * e1 + np.sin(a) * e2) * ((rr - (0.0015 if s < 0.02 else 0) + 0.0008) * (0.78, 0.90, 1, 1, 1)[k])
    uvv = np.stack([np.broadcast_to(ang / TAU, (len(ss), cols + 1)), np.broadcast_to(np.linspace(0.1, 0.9, len(ss))[:, None], (len(ss), cols + 1))], -1)
    fa = Grid('forearm_L', X, cell_uv('skin', uvv)); fa.W = [finish_weights(BODY.weights_near(X[j, i][None, :], 5)[0]) for j in range(X.shape[0]) for i in range(X.shape[1])]
    # wrist cross-section: half widths along the thumb side and the palm normal, from the last forearm ring
    H, a, p, w = hand_frames('L'); wr = X[-2] - X[-2].mean(0); hw = np.abs(wr @ w).max(); hp = np.abs(wr @ p).max()
    parts = [fa]
    # palm: rings from just inside the wrist to the knuckle line
    kn = np.linalg.norm(BODY.bones['fingers_L'] - H); pr = [(-0.022, hw * 0.98, hp * 0.98), (0.0, hw, hp), (0.03, hw * 1.12, hp * 0.92), (0.06, hw * 1.45, hp * 0.80), (kn * 0.92, hw * 1.55, hp * 0.62), (kn + 0.006, hw * 1.52, hp * 0.50)]
    cols = 8; ang = np.arange(cols + 1) * TAU / cols; Xp = np.zeros((len(pr), cols + 1, 3)); cprev = np.array(H)
    for k, (s, w_, p_) in enumerate(pr):
        c = H + a * s; shp = 1 + 0.18 * np.sin(2 * ang) * 0  # rounded rectangle section
        for i, t in enumerate(ang): Xp[k, i] = c + w * (np.cos(t) * w_ * (1 + 0.06 * np.cos(2 * t))) + p * (np.sin(t) * p_ * (1 + 0.04 * np.cos(2 * t)))
    uvp = np.stack([np.broadcast_to(ang / TAU, (len(pr), cols + 1)), np.broadcast_to(np.linspace(0.1, 0.9, len(pr))[:, None], (len(pr), cols + 1))], -1)
    pa = Grid('palm_L', Xp, cell_uv('skin', uvp)); Wp = []
    for k, (s, _, _) in enumerate(pr):
        for i in range(cols + 1):
            q = float(np.clip((s - kn * 0.55) / (kn * 0.5), 0, 1)); fw = 0.5 * q
            Wp.append(finish_weights([['hand_L', 1 - fw], ['fingers_L', fw]] if s > 0 else [['hand_L', 0.7], ['forearm_L', 0.3]] if s < -0.01 else [['hand_L', 1]]))
    pa.W = Wp; parts.append(pa)
    # fingers: four tubes from the knuckle line; weights to `fingers` then `fingers2` past the middle joint
    lens = [0.074, 0.082, 0.074, 0.060]; offs = np.array([-1.5, -0.5, 0.5, 1.5]) * (hw * 1.55 * 2 / 4.6); K = BODY.bones['fingers_L']; mid = np.linalg.norm(BODY.bones['fingers2_L'] - K)
    # offs runs from the thumb side (+w) to the little finger: w points to the thumb, so the index finger is the +w one
    offs = -offs
    for fi, (Lf, o) in enumerate(zip(lens, offs)):
        d = a + w * (o * 0.35) + p * (-0.05 * 0 + 0.0); d /= np.linalg.norm(d); base = K + w * o - a * 0.012
        sr = [(-0.012, 1.0), (0.0, 1.0), (mid, 0.9), (mid + 0.5 * (Lf - mid), 0.82), (Lf, 0.66), (Lf + 0.004, 0.25)]
        rw = 0.0098 - 0.0007 * (fi == 3) * 3; rp = 0.0088; cols = 5; ang = np.arange(cols + 1) * TAU / cols; Xf = np.zeros((len(sr), cols + 1, 3)); Wf = []
        for k, (s, sc) in enumerate(sr):
            c = base + d * s; wv = w - d * (w @ d); wv /= np.linalg.norm(wv); pv = np.cross(d, wv)
            for i, t in enumerate(ang):
                Xf[k, i] = c + wv * np.cos(t) * rw * sc + pv * np.sin(t) * rp * sc
                m = float(np.clip((s - mid * 0.8) / (mid * 0.5), 0, 1)); Wf.append(finish_weights([['fingers_L', 1 - m], ['fingers2_L', m]] if s > 0.0 else [['hand_L', 0.4], ['fingers_L', 0.6]]))
        uvf = np.stack([np.broadcast_to(ang / TAU, (len(sr), cols + 1)), np.broadcast_to(np.linspace(0.1, 0.9, len(sr))[:, None], (len(sr), cols + 1))], -1)
        f = Grid(f'finger{fi}_L', Xf, cell_uv('skin', uvf)); f.W = Wf; parts.append(f)
    # thumb: from the base of the thenar, out along the thumb side and forward
    T0 = BODY.bones['thumb_L']; td = a * 0.78 + w * 0.55 - p * 0.18; td /= np.linalg.norm(td); sr = [(-0.03, 1.15), (0.0, 1.1), (0.022, 1.0), (0.044, 0.9), (0.062, 0.72), (0.068, 0.28)]
    base = T0 - w * 0.004 + a * 0.0; cols = 6; ang = np.arange(cols + 1) * TAU / cols; Xt = np.zeros((len(sr), cols + 1, 3)); Wt = []
    for k, (s, sc) in enumerate(sr):
        c = base + td * s; wv = w - td * (w @ td); wv /= np.linalg.norm(wv); pv = np.cross(td, wv)
        for i, t in enumerate(ang):
            Xt[k, i] = c + wv * np.cos(t) * 0.0125 * sc + pv * np.sin(t) * 0.011 * sc; Wt.append(finish_weights([['thumb_L', 1.0]] if s > 0.01 else [['hand_L', 0.5], ['thumb_L', 0.5]]))
    uvt = np.stack([np.broadcast_to(ang / TAU, (len(sr), cols + 1)), np.broadcast_to(np.linspace(0.1, 0.9, len(sr))[:, None], (len(sr), cols + 1))], -1)
    th = Grid('thumb_L', Xt, cell_uv('skin', uvt)); th.W = Wt; parts.append(th)
    return parts

# ---------------------------------------------------------------- sandals
def sandal(side):
    sx = 1 if side == 'L' else -1; m = np.isin(BODY.dom, [f'foot_{side}', f'toe_{side}']); F = BODY.P[m]
    low = F[F[:, 1] < 0.04]; cen = np.array([low[:, 0].mean(), low[:, 2].mean()]); n = 20
    d = low[:, [0, 2]] - cen; ang = np.arctan2(d[:, 0], d[:, 1]) % TAU; rad = np.hypot(d[:, 0], d[:, 1]); out = np.full(n, np.nan)
    for k in range(n):
        da = np.abs(((ang - k * TAU / n) + math.pi) % TAU - math.pi); mm = da < TAU / n * 0.9
        if mm.any(): out[k] = rad[mm].max()
    out = circ_smooth(fill_nan_circ(out), 2) + 0.008
    pts = np.array([[cen[0] + out[k] * math.sin(k * TAU / n), cen[1] + out[k] * math.cos(k * TAU / n)] for k in range(n)])
    rows = [(0.0, 0.93), (0.004, 1.0), (0.016, 0.97)]; X = np.zeros((len(rows), n + 1, 3))
    for j, (yy, sc) in enumerate(rows):
        for i in range(n + 1):
            q = pts[i % n] - cen; X[j, i] = [cen[0] + q[0] * sc, yy, cen[1] + q[1] * sc]
    for j in range(1, len(rows)):  # a heel pad: a little thicker at the back
        for i in range(n + 1):
            if X[j, i, 2] - cen[1] < -0.03: X[j, i, 1] += 0.004
    uv = np.stack([np.broadcast_to(np.arange(n + 1) / n, (len(rows), n + 1)), np.broadcast_to(np.array([0.95, 0.9, 0.45])[:, None], (len(rows), n + 1))], -1)
    so = Grid(f'sole_{side}', X, cell_uv('leather', uv)); toe_w = lambda z: float(np.clip((z - 0.11) / 0.06, 0, 1))
    so.W = [finish_weights([[f'toe_{side}', toe_w(X[j, i, 2])], [f'foot_{side}', 1 - toe_w(X[j, i, 2])]]) for j in range(len(rows)) for i in range(n + 1)]
    cap = np.zeros((2, n + 1, 3)); cap[0] = X[-1]; cap[1] = X[-1].mean(0) + (X[-1] - X[-1].mean(0)) * 0.02; cap[1, :, 1] = X[-1, :, 1]
    capg = Grid(f'solecap_{side}', cap, cell_uv('leather', np.stack([np.broadcast_to(np.arange(n + 1) / n, (2, n + 1)), np.full((2, n + 1), 0.45)], -1))); capg.W = [so.W[-(n + 1) + i] for i in range(n + 1)] * 2
    def top(x, z):
        dd = np.hypot(F[:, 0] - x, F[:, 2] - z); mm = dd < 0.012
        return F[mm, 1].max() if mm.any() else 0.05
    zJ = float(cen[1] + 0.07); xs_near = F[(np.abs(F[:, 2] - zJ) < 0.012) & (F[:, 1] > 0.01), 0]; xJ = float(xs_near.mean()) if len(xs_near) else float(cen[0])
    J = np.array([xJ, top(xJ, zJ) + 0.004, zJ]); straps = []; zA = float(cen[1] - 0.01)
    xmin = pts[:, 0].min(); xmax = pts[:, 0].max()
    for xs in (xmin + 0.006, xmax - 0.006):  # the two straps leave the sole at the sides and meet at the thong post
        path = []
        for t in np.linspace(0, 1, 7):
            x = xs + (J[0] - xs) * (t ** 1.2); z = zA + (J[2] - zA) * t; path.append([x, max(top(x, z) + 0.004, 0.017), z])
        path = np.array(path); path[0, 1] = 0.014; path[-1] = J
        for _ in range(2): path[1:-1] = 0.25 * path[:-2] + 0.5 * path[1:-1] + 0.25 * path[2:]
        straps.append(path)
    post = np.array([J, [xJ, 0.016, zJ + 0.018]])
    def ribbon(path, w_, t_, name, vv=0.4):
        cols = 3; ang = np.arange(cols + 1) * TAU / cols; X = np.zeros((len(path), cols + 1, 3)); Wr = []
        for k in range(len(path)):
            d = path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)]; d /= np.linalg.norm(d); wv = np.cross(d, np.array([0, 1.0, 0])); wv /= (np.linalg.norm(wv) + 1e-9); pv = np.cross(wv, d)
            for i, tt in enumerate(ang): X[k, i] = path[k] + wv * np.cos(tt) * w_ + pv * np.sin(tt) * t_; Wr.append(finish_weights([[f'foot_{side}', 1.0]]))
        uvr = np.stack([np.broadcast_to(ang / TAU, (len(path), cols + 1)), np.full((len(path), cols + 1), vv)], -1); g = Grid(name, X, cell_uv('leather', uvr)); g.W = Wr; return g
    return [so, capg] + [ribbon(s, 0.0075, 0.0028, f'strap{k}_{side}') for k, s in enumerate(straps)] + [ribbon(post, 0.0035, 0.0035, f'post_{side}')]

# ---------------------------------------------------------------- headwear (head frame of hero.glb; bones: head)
HF = BODY.head; EC = dict(cy=(HF['top'] + HF['chin']) / 2 + 0.005, rx=HF['rx'], rz=(HF['zFront'] - HF['zBack']) / 2, cz=(HF['zFront'] + HF['zBack']) / 2); EC['ry'] = HF['top'] - EC['cy']
def head_pt(th, ph, s, sv=None):
    sv = s if sv is None else sv
    return np.stack([np.sin(th) * np.sin(ph) * EC['rx'] * s, EC['cy'] + np.cos(th) * EC['ry'] * sv, EC['cz'] + np.sin(th) * np.cos(ph) * EC['rz'] * s], -1)

def turban():
    nr = 11; nu = 32; ph = (math.pi + np.arange(nu + 1) * TAU / nu)[None, :]; f = np.linspace(0, 1, nr)[:, None]
    # rim line: above the brow in front, above the ears at the sides, just over the nape behind (theta where the rim sits on the head ellipsoid)
    rim = 1.12 + 0.18 * np.clip(np.cos(ph - math.pi), 0, 1) ** 1.5 + 0.0 * ph; th_rim = np.arccos(np.clip((1.575 - 0.025 * np.clip(-np.cos(ph), 0, 1) + 0.0 - EC['cy']) / EC['ry'], -1, 1)) * np.ones_like(ph)
    th = th_rim * (1 - f)  # f = 0 at the rim, 1 at the crown
    wind = 0.006 * np.sin(5 * (ph + 1.9 * f) + 1.0) + 0.0025 * np.sin(8 * (ph - 1.4 * f))
    sh = 1.34 + 0.08 * np.sin(f * math.pi * 0.8) * np.ones_like(ph) + wind / 0.1; sv = 1.16 + 0.07 * np.sin(f * math.pi * 0.5)
    P = head_pt(th, ph, sh, sv); P[..., 1] += 0.012 * np.sin(f * math.pi) + 0.02 * f ** 2 * (0.5 + 0.5 * np.cos(ph - 0.6))
    uv = np.stack([np.broadcast_to((ph - math.pi) / TAU, P.shape[:2]), np.broadcast_to(0.9 - 0.9 * f, P.shape[:2])], -1)
    # rim roll: a second row group slightly out, down and under (the wound edge)
    roll = head_pt(th_rim * 1.0, ph, 1.14)[None, 0]  # placeholder: the real roll is added below
    g = Grid('turban', P, cell_uv('cloth2', uv)); g.W = [[['head', 1.0]]] * (nr * (nu + 1)); return g

def cap_hat():
    nr = 6; nu = 24; ph = (math.pi + np.arange(nu + 1) * TAU / nu)[None, :]; f = np.linspace(0, 1, nr)[:, None]
    th_rim = np.arccos(np.clip((1.585 - 0.02 * np.clip(-np.cos(ph), 0, 1) - EC['cy']) / EC['ry'], -1, 1)); th = th_rim * (1 - f)
    s = 1.075 + 0.012 * np.sin(ph * 8) * f + 0.02 * np.sin(f * math.pi) * 0 - 0.01 * f ** 4
    P = head_pt(th, ph, s); P[..., 1] += 0.006 * (1 - f)
    uv = np.stack([np.broadcast_to((ph - math.pi) / TAU, P.shape[:2]), np.broadcast_to(0.93 - 0.9 * f, P.shape[:2])], -1)
    g = Grid('cap', P, cell_uv('cloth2', uv)); g.W = [[['head', 1.0]]] * (nr * (nu + 1)); return g

if __name__ == '__main__':
    pass

# ---------------------------------------------------------------- export
def ray_ao(parts_all, body):
    """Ambient occlusion per vertex by casting 12 cosine-weighted rays against the body and every garment (Blender's BVH)."""
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    verts = [Vector(p) for p in body.P]; tris = [tuple(t) for t in body.T]; off = len(verts)
    for p in parts_all:
        verts += [Vector(q) for q in p['P']]; tris += [tuple(t + off) for t in p['T']]; off = len(verts)
    tree = BVHTree.FromPolygons(verts, tris); r = np.random.default_rng(3)
    for p in parts_all:
        ao = np.ones(len(p['P']))
        for i, (q, n) in enumerate(zip(p['P'], p['N'])):
            n = n / (np.linalg.norm(n) + 1e-9); t1 = np.cross(n, [0.3, 1, 0.2]); t1 /= np.linalg.norm(t1) + 1e-9; t2 = np.cross(n, t1); hit = 0
            for k in range(12):
                a = r.random() * TAU; rr = math.sqrt(r.random()); d = t1 * math.cos(a) * rr + t2 * math.sin(a) * rr + n * math.sqrt(max(0, 1 - rr * rr))
                h = tree.ray_cast(Vector(q + n * 0.004), Vector(d), 0.07)
                if h[0] is not None: hit += 1 - h[3] / 0.07 * 0.5
            ao[i] = 1 - 0.55 * hit / 12
        p['AO'] = ao

def shell(name, grids, slot, uv):
    parts = []
    for g in grids:
        d = g.build(); d['W'] = g.W; d['name'] = g.name; parts.append(d)
    ray_ao(parts, BODY); m = merge(parts); m.update(name=name, slot=slot, uv=uv); return m

def dump(shells, path):
    out = {}
    for s in shells:
        out[s['name']] = dict(slot=s['slot'], P=[round(float(v), 5) for v in s['P'].ravel()], N=[round(float(v), 4) for v in s['N'].ravel()], UV=[round(float(v), 5) for v in s['UV'].ravel()], T=[int(v) for v in s['T'].ravel()], AO=[round(float(v), 3) for v in s['AO']], W=[[[b, round(w, 4)] for b, w in ws] for ws in s['W']])
    json.dump(out, open(path, 'w'))

def build_all():
    shells = []
    kt = kurta_torso(); shells.append(shell('tunic', [kt, sleeve('L'), sleeve('R')], 1, 'tunic'))
    shells.append(shell('dhoti', [dhoti(0.36, 'dhoti')], 2, 'dhoti')); shells.append(shell('dhotiLong', [dhoti(0.15, 'dhotiLong')], 2, 'dhoti'))
    shells.append(shell('sash', [sash()], 5, 'sash')); shells.append(shell('cuirass', [cuirass()], 4, 'cuirass'))
    sd = [g for sd_ in 'LR' for g in sandal(sd_)]; shells.append(shell('shoes', sd, 3, 'shoe'))
    hl = forearm_and_hand(); hr = [mirror_grid(g, g.name.replace('_L', '_R')) for g in hl]; shells.append(shell('hands', hl + hr, 0, 'skin'))
    shells.append(shell('turban', [turban()], 6, 'cloth2')); shells.append(shell('cap', [cap_hat()], 6, 'cloth2'))
    return shells

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'geometry':
    sh = build_all(); dump(sh, os.path.join(OUT, 'garments.json')); print({s['name']: len(s['T']) for s in sh})

# ---------------------------------------------------------------- fold height fields (metres) in cell space: u around (seam at the back, front at 0.5), v down
def _ss(x): return smoothstep(x)
def fold_kurta(u, v):
    w1 = 0.04 * np.sin(TAU * 3 * u + 9 * v + 1.0) + 0.025 * np.sin(TAU * 5 * u - 7 * v + 2.0)
    drape = 0.6 * np.sin(TAU * (13 * u + 6 * w1) + 0.5) + 0.3 * np.sin(TAU * (21 * u + 9 * w1) + 2.2) + 0.12 * np.sin(TAU * (34 * u + 10 * w1) + 4.1)
    A = 0.0065 * _ss((v - 0.5) / 0.3) + 0.0014
    h = A * drape + 0.0018 * np.exp(-((v - 0.52) / 0.06) ** 2) * np.sin(TAU * (26 * u + 30 * v) + 0.7)
    h += 0.0025 * _ss((v - 0.925) / 0.02) * (1 - _ss((v - 0.975) / 0.02)) - 0.0016 * np.exp(-((u - 0.5) / 0.006) ** 2) * (v < 0.55)
    return h
def fold_dhoti(u, v):
    c = np.exp(-(((u - 0.5) / 0.13) ** 2)); A = 0.004 + 0.006 * v
    pleat = np.abs(np.sin(np.pi * (46 * (u - 0.5) + 0.4 * np.sin(TAU * 2 * v)))) ** 0.8 - 0.5
    drape = 0.6 * np.sin(TAU * (11 * u + 0.3 * np.sin(TAU * 2 * u + 6 * v)) + 1.0) + 0.35 * np.sin(TAU * (19 * u + 0.4 * np.sin(TAU * 3 * u - 5 * v)) + 2.5)
    return A * (1.6 * c * pleat + (1 - 0.6 * c) * drape * 0.7) + 0.002 * _ss((v - 0.9) / 0.03) * (1 - _ss((v - 0.97) / 0.02))
def fold_sash(u, v):
    wind = np.sin(TAU * (6 * u + 1.2 * v) + 0.4 * np.sin(TAU * 3 * u)) * 0.6 + np.sin(TAU * (11 * u - 2 * v) + 1.3) * 0.25
    edge = np.minimum(_ss(v / 0.12), _ss((1 - v) / 0.12)); return 0.0035 * wind * edge - 0.0025 * (1 - edge)
def fold_turban(u, v):
    t = 7 * v + 0.35 * np.sin(TAU * u) + 1.5 * u * 0 + 2.0 * u; ridge = 0.5 - np.abs(np.sin(np.pi * t + 0.2 * np.sin(TAU * 4 * u + 3 * v)))
    return (0.0065 * ridge + 0.0018 * np.sin(TAU * (9 * u + 3 * v) + 1.0) + 0.0016 * np.sin(TAU * (17 * u - 5 * v))) * _ss((v - 0.04) / 0.1)

def inv_cell(cell, uv):
    cx, cy = CELL[cell]; return np.stack([((uv[..., 0] * 4 - cx) - 0.03) / 0.94, ((uv[..., 1] * 4 - cy) - 0.03) / 0.94], -1)

def hi_surface(g, cell, hfun, nu=240, nv=170):
    """A smooth, fold-displaced copy of a closed-ring grid: cubic spline through the control rings, then pushed along the normal by the fold field."""
    from scipy.interpolate import RectBivariateSpline
    X = g.X; nr, nc, _ = X.shape; cols = nc - 1; pad = 3
    Xp = np.concatenate([X[:, cols - pad:cols], X[:, :cols], X[:, :pad]], 1); UVp = np.concatenate([g.UV[:, cols - pad:cols], g.UV[:, :cols], g.UV[:, :pad]], 1)
    # unwrap the periodic u of the uv so the spline is smooth across the seam
    UVp = UVp.copy(); UVp[:, :pad, 0] -= 0.94 / 4; UVp[:, pad + cols:, 0] += 0.94 / 4
    v = np.arange(nr); u = np.arange(-pad, cols + pad); vh = np.linspace(0, nr - 1, nv); uh = np.linspace(0, cols, nu + 1)
    P = np.stack([RectBivariateSpline(v, u, Xp[:, :, c], kx=3, ky=3)(vh, uh) for c in range(3)], -1)
    UV = np.stack([RectBivariateSpline(v, u, UVp[:, :, c], kx=1, ky=1)(vh, uh) for c in range(2)], -1)
    UV[..., 0] = np.clip(UV[..., 0], 0, 1)
    tmp = Grid('hi', P, UV); N = tmp.normals(); cu = inv_cell(cell, UV); h = hfun(np.clip(cu[..., 0], 0, 1), np.clip(cu[..., 1], 0, 1))
    return P + N * h[..., None], UV

def make_bpy_mesh(name, P, T, UV=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in P], [], [tuple(int(i) for i in t) for t in T]); me.update()
    for p in me.polygons: p.use_smooth = True
    if UV is not None:
        uvl = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices: vi = me.loops[li].vertex_index; uvl.data[li].uv = (float(UV[vi][0]), 1.0 - float(UV[vi][1]))
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

def bake_cloth_normals(size=1024):
    """Cycles bake, selected to active: fold-displaced high-poly -> low-poly UVs inside each cloth cell of one image."""
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 4
    img = bpy.data.images.new('cloth_normal', size, size, alpha=False); img.colorspace_settings.name = 'Non-Color'
    img.pixels = [0.5, 0.5, 1.0, 1.0] * (size * size)
    jobs = [('tunic', kurta_torso(), fold_kurta), ('dhoti', dhoti(0.36, 'dhoti'), fold_dhoti), ('sash', sash(), fold_sash), ('cloth2', turban(), fold_turban)]
    b = sc.render.bake; b.use_selected_to_active = True; b.cage_extrusion = 0.02; b.max_ray_distance = 0.06; b.margin = 10; b.use_clear = False; b.normal_space = 'TANGENT'; b.target = 'IMAGE_TEXTURES'
    for cell, g, hf in jobs:
        bd = g.build(); low = make_bpy_mesh('low_' + cell, bd['P'], bd['T'], bd['UV'])
        Ph, UVh = hi_surface(g, cell, hf); nu1 = Ph.shape[1]; nv1 = Ph.shape[0]
        T = []; idx = np.arange(nv1 * nu1).reshape(nv1, nu1)
        wind_a = getattr(g, 'orient', -1) < 0
        for j in range(nv1 - 1):
            for i in range(nu1 - 1):
                a, c2, b2, d = idx[j, i], idx[j + 1, i], idx[j, i + 1], idx[j + 1, i + 1]; T += [a, c2, b2, b2, c2, d] if wind_a else [a, b2, c2, b2, d, c2]
        hi = make_bpy_mesh('hi_' + cell, Ph.reshape(-1, 3), np.array(T).reshape(-1, 3))
        m = bpy.data.materials.new('m_' + cell); m.use_nodes = True; nt = m.node_tree; tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img; nt.nodes.active = tex; low.data.materials.append(m)
        bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
        bpy.ops.object.bake(type='NORMAL'); print('baked', cell, flush=True)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)[::-1]  # Blender rows run bottom-up; the atlas is top-down
    return (np.clip(px[..., :3], 0, 1) * 255 + 0.5).astype(np.uint8)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'bake':
    from PIL import Image
    rgb = bake_cloth_normals(); im = Image.fromarray(rgb); im.save(os.path.join(OUT, 'cloth_normal.png'))
    dest = os.path.join(ROOT, 'assets/characters/cloth_normal.webp'); im.save(dest, 'WEBP', quality=88, method=6); print('wrote', dest, os.path.getsize(dest))
