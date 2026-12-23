# «Mi Letra» y «Mi Letra Script» (la letra de Eva) para la web: python tests/fuente-letra.py <carpeta con los .otf>
# Los .otf vienen de un calco, con muchísimas curvas; aquí se reajustan con menos (sin apartarse más de TOL milésimas de
# la letra, que no se ve) y se guardan en fonts/ como .woff2. Se usan las Bold: su trazo es el de la letra a mano de la app.
import os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from fontTools.ttLib import TTFont, newTable
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen

TOL, CORNER = 1.0, np.cos(np.radians(28))
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts')
FILES = {'MiLetra-Bold.otf': 'mi-letra.woff2', 'MiLetraScript-Bold.otf': 'mi-letra-script.woff2'}

unit = lambda v: v / (np.hypot(*v) or 1)
def contours(value):
    out = []
    for op, a in value:
        if op == 'moveTo': pts = [np.array(a[0], float)]
        elif op == 'lineTo':
            p, q = pts[-1], np.array(a[0], float)
            n = max(1, int(np.hypot(*(q - p)) / 8))
            pts += [p + (q - p) * i / n for i in range(1, n + 1)]
        elif op == 'curveTo':
            p, (b, c, d) = pts[-1], [np.array(x, float) for x in a]
            n = max(2, int(np.hypot(*(d - p)) / 5))
            for t in np.arange(1, n + 1) / n: pts.append((1-t)**3*p + 3*(1-t)**2*t*b + 3*(1-t)*t*t*c + t**3*d)
        else:
            q = [pts[0]]
            for p in pts[1:]:
                if np.hypot(*(p - q[-1])) > .5: q.append(p)
            if len(q) > 3 and np.hypot(*(q[0] - q[-1])) <= .5: q.pop()
            if len(q) > 2: out.append(np.array(q))
    return out

def bez(c, t):
    s = 1 - t
    return (s**3)[:, None]*c[0] + (3*s*s*t)[:, None]*c[1] + (3*s*t*t)[:, None]*c[2] + (t**3)[:, None]*c[3]
# Ajuste de Schneider: una cúbica por tramo y, si se aparta más de TOL, se parte por donde más se aparta
def fit(p, t1, t2, out):
    d = p[-1] - p[0]; dist = np.hypot(*d)
    if len(p) == 2: out.append((p[0], p[0] + t1*dist/3, p[1] + t2*dist/3, p[1])); return
    u = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]); u /= u[-1]
    for k in range(5):
        s = 1 - u; b1, b2 = 3*s*s*u, 3*s*u*u
        A1, A2 = b1[:, None]*t1, b2[:, None]*t2
        r = p - (s**3 + b1)[:, None]*p[0] - (u**3 + b2)[:, None]*p[-1]
        c00, c01, c11, x0, x1 = (A1*A1).sum(), (A1*A2).sum(), (A2*A2).sum(), (A1*r).sum(), (A2*r).sum()
        det = c00*c11 - c01*c01
        a, b = ((x0*c11 - x1*c01)/det, (c00*x1 - c01*x0)/det) if abs(det) > 1e-9 else (0, 0)
        if a < 1e-3*dist or b < 1e-3*dist or a > 3*dist + 20 or b > 3*dist + 20: a = b = dist/3
        c = np.array([p[0], p[0] + t1*a, p[-1] + t2*b, p[-1]])
        e = bez(c, u) - p; err = (e*e).sum(1); i = int(err.argmax())
        if err[i] <= TOL*TOL: out.append(tuple(c)); return
        if err[i] > 60*TOL*TOL: break
        d1 = 3*((s*s)[:, None]*(c[1]-c[0]) + (2*s*u)[:, None]*(c[2]-c[1]) + (u*u)[:, None]*(c[3]-c[2]))
        d2 = 6*(s[:, None]*(c[2]-2*c[1]+c[0]) + u[:, None]*(c[3]-2*c[2]+c[1]))
        den = (d1*d1).sum(1) + (e*d2).sum(1); den[abs(den) < 1e-9] = 1e9
        u = np.maximum.accumulate(np.clip(u - (e*d1).sum(1)/den, 0, 1)); u[0], u[-1] = 0, 1
    i = min(max(i, 1), len(p) - 2)
    t = unit(p[max(0, i-2)] - p[min(len(p)-1, i+2)])
    fit(p[:i+1], t1, t, out); fit(p[i:], -t, t2, out)

def glyph(args):
    name, value = args
    res = []
    for p in contours(value):
        n = len(p); k = min(3, n // 3) or 1
        a, b = np.roll(p, -k, 0) - p, p - np.roll(p, k, 0)
        cos = (a*b).sum(1) / np.maximum(np.hypot(*a.T)*np.hypot(*b.T), 1e-9)
        cand = [i for i in range(n) if cos[i] < CORNER and cos[i] <= min(cos[(i+j) % n] for j in range(-k, k+1))]
        corners = cand or [0]
        curves = []
        for x, i in enumerate(corners):
            j = corners[(x + 1) % len(corners)]
            idx = np.arange(i, j + (n if j <= i else 0) + 1) % n
            q = p[idx]; m = min(2, len(q) - 1)
            t1, t2 = unit(q[m] - q[0]), unit(q[-1-m] - q[-1])
            if not cand: t1 = unit(p[2 % n] - p[-2]); t2 = -t1
            fit(q, t1, t2, curves)
        res.append(curves)
    return name, res

def build(src, dst):
    t = TTFont(src); order = t.getGlyphOrder(); gs = t.getGlyphSet(); jobs = []
    for g in order:
        r = DecomposingRecordingPen(gs); gs[g].draw(r); jobs.append((g, r.value))
    with ProcessPoolExecutor(4) as ex: done = dict(ex.map(glyph, jobs, chunksize=16))
    t['loca'] = newTable('loca'); G = t['glyf'] = newTable('glyf'); G.glyphOrder, G.glyphs = order, {}
    n = 0
    for g in order:
        tp = TTGlyphPen(None); pen = Cu2QuPen(tp, .5, reverse_direction=True)
        for cs in done[g]:
            pen.moveTo(tuple(cs[0][0])); n += len(cs)
            for c in cs: pen.curveTo(*[tuple(x) for x in c[1:]])
            pen.closePath()
        G.glyphs[g] = tp.glyph(); G.glyphs[g].recalcBounds(G)
        t['hmtx'][g] = (t['hmtx'][g][0], getattr(G.glyphs[g], 'xMin', 0))
    del t['CFF ']
    m = t['maxp']; m.tableVersion = 0x00010000
    for k in 'maxZones maxTwilightPoints maxStorage maxFunctionDefs maxInstructionDefs maxStackElements maxSizeOfInstructions maxComponentElements maxPoints maxContours maxCompositePoints maxCompositeContours maxComponentDepth'.split():
        setattr(m, k, int(k == 'maxZones'))
    t['post'].formatType = 3.0; t.sfntVersion = '\0\1\0\0'; t.flavor = 'woff2'
    t.save(dst); print(os.path.basename(dst), n, 'curvas', os.path.getsize(dst) // 1024, 'KB')

if __name__ == '__main__':
    for a, b in FILES.items(): build(os.path.join(sys.argv[1], a), os.path.join(OUT, b))
