"""Geometry helpers for the Blender garment pass (garments.py): lofted ring surfaces fitted to the full-resolution MakeHuman body that
tools/build-hero.mjs dumps (/tmp/hero-cache/body_full.json, metres, y up, +z forward). Pure numpy: garments.py hands the meshes to Blender for
the fold bake. Every garment is a closed-ring grid (rows x cols, the seam column duplicated for UVs) so edges are straight by construction."""
import json, math
import numpy as np
from scipy.spatial import cKDTree

TAU = math.pi * 2

def smoothstep(x):
    x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)

class Body:
    def __init__(self, path):
        d = json.load(open(path))
        self.P = np.array(d['P'], float).reshape(-1, 3); self.T = np.array(d['T']).reshape(-1, 3)
        self.W = d['W']; self.bones = {b['name']: np.array(b['at'], float) for b in d['bones']}; self.parent = {b['name']: b['parent'] for b in d['bones']}
        self.head = d['head']; self.tree = cKDTree(self.P)
        self.dom = np.array([max(w, key=lambda e: e[1])[0] for w in self.W])
        self.arm = np.isin(self.dom, [f'{n}_{s}' for n in ('upperarm', 'forearm', 'hand', 'thumb', 'fingers', 'fingers2') for s in 'LR'])
        self.torso = ~self.arm & (self.P[:, 1] > 0.6) & (self.P[:, 1] < 1.46)

    def weights_near(self, pts, k=4):
        """Weights of the k nearest body vertices, distance-weighted, merged to the 4 strongest bones."""
        dist, idx = self.tree.query(pts, k=k); out = []
        if k == 1: dist = dist[:, None]; idx = idx[:, None]
        for dd, ii in zip(dist, idx):
            acc = {}
            for d, i in zip(dd, ii):
                w = 1.0 / (d + 0.004)
                for b, x in self.W[i]: acc[b] = acc.get(b, 0) + w * x
            top = sorted(acc.items(), key=lambda e: -e[1])[:4]; s = sum(v for _, v in top); out.append([[b, v / s] for b, v in top])
        return out

def circ_smooth(a, n=2, axis=-1):
    for _ in range(n): a = 0.25 * np.roll(a, 1, axis) + 0.5 * a + 0.25 * np.roll(a, -1, axis)
    return a

def fill_nan_circ(r):
    r = r.copy(); ok = ~np.isnan(r)
    if ok.all(): return r
    if not ok.any(): return np.full_like(r, 0.1)
    xs = np.arange(len(r)); r[~ok] = np.interp(xs[~ok], xs[ok], r[ok], period=len(r)); return r

class RadialTable:
    """Radius of the body mask around a vertical axis, per height (1 cm) and angle bin: the outer envelope, which is what a cloth shell rests on."""
    def __init__(self, body, mask, y0, y1, nb=48, step=0.01, half=0.008, zc_from=None):
        self.nb = nb; self.ys = np.arange(y0, y1 + 1e-6, step); P = body.P[mask]; self.R = []; self.C = []
        zcs = []
        for y in self.ys:
            s = P[np.abs(P[:, 1] - y) < half * 1.6]
            zcs.append(0.5 * (s[:, 2].min() + s[:, 2].max()) if len(s) else np.nan)
        zcs = fill_nan_circ(np.array(zcs)) if np.isnan(zcs).any() else np.array(zcs)
        zcs = np.convolve(np.pad(zcs, 3, mode='edge'), np.ones(7) / 7, mode='valid'); self.zc = zcs
        for k, y in enumerate(self.ys):
            s = P[np.abs(P[:, 1] - y) < half]; dx = s[:, 0]; dz = s[:, 2] - zcs[k]; ang = np.arctan2(dx, dz) % TAU; rad = np.hypot(dx, dz); r = np.full(nb, np.nan)
            for b in range(nb):
                c = (b + 0.5) * TAU / nb; da = np.abs(((ang - c) + math.pi) % TAU - math.pi); m = da < TAU / nb * 0.75
                if m.any(): r[b] = rad[m].max()
            r = circ_smooth(fill_nan_circ(r), 2); self.R.append(r)
        self.R = np.array(self.R)
    def radius(self, y, theta):
        """y, theta arrays (broadcast): bilinear in the table."""
        y = np.clip(y, self.ys[0], self.ys[-1]); fy = (y - self.ys[0]) / (self.ys[1] - self.ys[0]); j0 = np.clip(np.floor(fy).astype(int), 0, len(self.ys) - 2); ty = fy - j0
        fb = (theta % TAU) / TAU * self.nb - 0.5; b0 = np.floor(fb).astype(int); tb = fb - b0; b0 %= self.nb; b1 = (b0 + 1) % self.nb
        r0 = self.R[j0, b0] * (1 - tb) + self.R[j0, b1] * tb; r1 = self.R[j0 + 1, b0] * (1 - tb) + self.R[j0 + 1, b1] * tb
        return r0 * (1 - ty) + r1 * ty
    def zcen(self, y): return np.interp(y, self.ys, self.zc)

class Grid:
    """A garment surface: X (rows, cols, 3) with the last column a duplicate of the first (closed ring) or an open strip; UV (rows, cols, 2); weights per vertex."""
    def __init__(self, name, X, UV, closed=True):
        self.name = name; self.X = np.asarray(X, float); self.UV = np.asarray(UV, float); self.closed = closed; self.W = None; self.AO = None

    def normals(self, outward_from=None):
        X = self.X; nr, nc, _ = X.shape
        if getattr(self, 'fixed_normal', None) is not None: return np.broadcast_to(np.array(self.fixed_normal, float), X.shape).copy()
        cols = nc - 1 if self.closed else nc; Xc = X[:, :cols]
        du = np.roll(Xc, -1, 1) - np.roll(Xc, 1, 1) if self.closed else np.gradient(X, axis=1)
        dv = np.gradient(Xc, axis=0); n = np.cross(du, dv); l = np.linalg.norm(n, axis=-1, keepdims=True); n = n / np.maximum(l, 1e-9)
        c = Xc.mean(axis=1, keepdims=True); s = np.sign(np.sum(n * (Xc - c), axis=-1).mean()) or 1.0  # one orientation for the whole garment: out of the ring centre
        n = n * s; self.orient = s
        if self.closed: n = np.concatenate([n, n[:, :1]], axis=1)
        return n

    def build(self, outward_from=None, flip=False):
        X = self.X; nr, nc, _ = X.shape; N = self.normals(outward_from); n0 = N
        if flip: N = -N
        idx = np.arange(nr * nc).reshape(nr, nc); T = []
        for j in range(nr - 1):
            for i in range(nc - 1):
                a, b, c, d = idx[j, i], idx[j, i + 1], idx[j + 1, i], idx[j + 1, i + 1]
                # (a, c, b) has the face normal dv x du = minus du x dv; self.orient is the sign that makes du x dv point outward
                wind_a = getattr(self, 'orient', -1) < 0
                T += [a, c, b, b, c, d] if wind_a != flip else [a, b, c, b, d, c]
        return dict(P=X.reshape(-1, 3), N=N.reshape(-1, 3), UV=self.UV.reshape(-1, 2), T=np.array(T, int).reshape(-1, 3), grid=(nr, nc))

def merge(parts):
    out = dict(P=[], N=[], UV=[], T=[], W=[], AO=[]); o = 0
    for p in parts:
        out['P'].append(p['P']); out['N'].append(p['N']); out['UV'].append(p['UV']); out['T'].append(p['T'] + o); out['W'] += p['W']; out['AO'].append(p['AO']); o += len(p['P'])
    return dict(P=np.concatenate(out['P']), N=np.concatenate(out['N']), UV=np.concatenate(out['UV']), T=np.concatenate(out['T']), W=out['W'], AO=np.concatenate(out['AO']))

def tube(centers, frames_u, frames_v, radii_u, radii_v, ncol, close_end=None):
    """Elliptical tube along a polyline: centers (n,3), orthonormal frame axes per ring, half-axes per ring. Returns X (n, ncol+1, 3). The last column duplicates the first."""
    ang = np.linspace(0, TAU, ncol + 1); X = np.zeros((len(centers), ncol + 1, 3))
    for k in range(len(centers)):
        X[k] = centers[k] + np.outer(np.cos(ang), frames_u[k] * radii_u[k]) + np.outer(np.sin(ang), frames_v[k] * radii_v[k])
    return X

def orthoframe(a, hint):
    a = a / np.linalg.norm(a); u = hint - a * np.dot(hint, a); u /= np.linalg.norm(u); v = np.cross(a, u); return u, v
