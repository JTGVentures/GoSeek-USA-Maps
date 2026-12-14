#!/usr/bin/env python3
"""Build assets/regions.json: download shapes for the whole US and each state.

Source: Natural Earth admin-1 (public domain). Shapes are buffered a little so
map downloads include a margin past each border.

Usage: python3 tools/build_regions.py NE_DIR OUT.json
"""
import json
import os
import sys

from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union

NE, OUT = sys.argv[1], sys.argv[2]
WORLD = box(-180, -85, 180, 85)


def load(name):
    with open(os.path.join(NE, name + ".geojson"), encoding="utf-8") as f:
        return json.load(f)["features"]


def tidy(geom, buf, tol):
    g = geom.buffer(buf).simplify(tol, preserve_topology=True).intersection(WORLD)
    return g


def rounded(geom):
    def r(coords):
        if isinstance(coords[0], (int, float)):
            return [round(coords[0], 3), round(coords[1], 3)]
        return [r(c) for c in coords]
    m = mapping(geom)
    return {"type": m["type"], "coordinates": r(json.loads(json.dumps(m["coordinates"])))}


states = []
shapes = []
for f in load("ne_10m_admin_1_states_provinces"):
    p = f["properties"]
    if p.get("adm0_a3") != "USA":
        continue
    g = shape(f["geometry"]).buffer(0)
    shapes.append(g)
    b = tidy(g, 0.12, 0.03)
    states.append({
        "code": p.get("postal"), "name": p.get("name"),
        "bbox": [round(v, 3) for v in g.bounds],
        "center": [round(p.get("longitude"), 4), round(p.get("latitude"), 4)],
        "geometry": rounded(b),
    })

extra = {"PRI": ("PR", "Puerto Rico"), "VIR": ("VI", "U.S. Virgin Islands")}
for f in load("ne_50m_admin_0_countries"):
    p = f["properties"]
    a3 = p.get("ADM0_A3")
    if a3 in extra:
        g = shape(f["geometry"]).buffer(0)
        shapes.append(g)
        c = g.representative_point()
        states.append({
            "code": extra[a3][0], "name": extra[a3][1],
            "bbox": [round(v, 3) for v in g.bounds],
            "center": [round(c.x, 4), round(c.y, 4)],
            "geometry": rounded(tidy(g, 0.12, 0.03)),
        })

states.sort(key=lambda s: s["name"])
us = tidy(unary_union(shapes), 0.2, 0.05)
lower48 = [s for s in states if s["code"] not in ("AK", "HI", "PR", "VI")]
out = {
    "us": {"name": "United States", "geometry": rounded(us),
           "view": [-124.8, 24.4, -66.9, 49.4]},
    "states": states,
}
with open(OUT, "w", encoding="utf-8") as fh:
    json.dump(out, fh, separators=(",", ":"))
print(len(states), "states; file", os.path.getsize(OUT), "bytes; US parts:", len(getattr(us, "geoms", [us])))
