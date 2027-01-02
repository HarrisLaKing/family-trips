#!/usr/bin/env python3
"""Make states.js, the drawn U.S. map in the trip recap. Shapes: U.S. Census Bureau (public domain), by way of the us-atlas package.
Usage: build_states.py <states-10m.json from us-atlas@3>"""
import json, sys
T = json.load(open(sys.argv[1])); sx, sy = T['transform']['scale']; tx, ty = T['transform']['translate']; TOL = .025
def simple(p):
    """Douglas-Peucker. Borders are shared lines, so both states keep the same one and no gaps open up."""
    if len(p) < 3: return p
    keep, todo = {0, len(p) - 1}, [(0, len(p) - 1)]
    if p[0] == p[-1]: m = max(range(len(p)), key=lambda i: (p[i][0]-p[0][0])**2 + (p[i][1]-p[0][1])**2); keep.add(m); todo = [(0, m), (m, len(p) - 1)]
    while todo:
        a, b = todo.pop(); (x1, y1), (x2, y2) = p[a], p[b]; dx, dy = x2-x1, y2-y1; L = (dx*dx + dy*dy) ** .5; best, far = 0, TOL
        for i in range(a + 1, b):
            x, y = p[i]; d = abs(dx*(y1-y) - dy*(x1-x)) / L if L else ((x-x1)**2 + (y-y1)**2) ** .5
            if d > far: best, far = i, d
        if best: keep.add(best); todo += [(a, best), (best, b)]
    return [p[i] for i in sorted(keep)]
arcs = []
for a in T['arcs']:
    x = y = 0; out = []
    for dx, dy in a: x += dx; y += dy; out.append((x*sx + tx, y*sy + ty))
    arcs.append(simple(out))
rows = []
for g in T['objects']['states']['geometries']:
    if g['id'] in ('02', '15') or int(g['id']) > 56: continue
    rings = []
    for poly in ([g['arcs']] if g['type'] == 'Polygon' else g['arcs']):
        r = []
        for i in poly[0]: part = arcs[i] if i >= 0 else arcs[~i][::-1]; r += part[1:] if r else part
        xs, ys = [q[0] for q in r], [q[1] for q in r]
        if len(r) > 3 and (max(xs)-min(xs)) * (max(ys)-min(ys)) > .02: rings.append([round(v * 100) for q in r for v in (q[1], q[0])])
    rows.append([g['properties']['name'], rings])
rows.sort(); assert len(rows) == 49, len(rows)
print('// Lower 48 states and D.C., made by tools/build_states.py from U.S. Census Bureau shapes. [name, [[lat, lon, lat, lon, ...] in hundredths of a degree]]')
print('export default ' + json.dumps(rows, separators=(',', ':')) + ';')
