#!/usr/bin/env python3
"""Build the bundled starter map (assets/overview.pmtiles).

Source: Natural Earth (public domain), GeoJSON files in NE_DIR.
Output uses the same layer and field names as the Protomaps basemap (v4),
so one map style draws both the starter map and the detailed US map pack.

Usage: python3 tools/build_overview.py NE_DIR OUT.pmtiles
Needs: tippecanoe, shapely.
"""
import json
import os
import subprocess
import sys
import tempfile

from shapely.geometry import shape

NE = sys.argv[1]
OUT = sys.argv[2]
MAXZ = 7


def load(name):
    with open(os.path.join(NE, name + ".geojson"), encoding="utf-8") as f:
        return json.load(f)["features"]


def prop(p, *names, default=None):
    for n in names:
        for k in (n, n.upper(), n.lower()):
            if k in p and p[k] is not None:
                return p[k]
    return default


def feat(geom, props, layer, minz=0, maxz=MAXZ):
    minz = int(max(0, min(MAXZ, minz)))
    maxz = int(max(minz, min(MAXZ, maxz)))
    return {
        "type": "Feature",
        "geometry": geom,
        "properties": {k: v for k, v in props.items() if v is not None},
        "tippecanoe": {"layer": layer, "minzoom": minz, "maxzoom": maxz},
    }


def zoom_of(v, default=0):
    try:
        import math
        return int(math.floor(float(v)))
    except (TypeError, ValueError):
        return default


out = []

# ---- earth -----------------------------------------------------------------
for f in load("ne_110m_land"):
    out.append(feat(f["geometry"], {"kind": "earth"}, "earth", 0, 1))
for f in load("ne_50m_land"):
    out.append(feat(f["geometry"], {"kind": "earth"}, "earth", 2, 4))
for f in load("ne_10m_land"):
    out.append(feat(f["geometry"], {"kind": "earth"}, "earth", 5, MAXZ))
for f in load("ne_10m_minor_islands"):
    out.append(feat(f["geometry"], {"kind": "earth"}, "earth", 6, MAXZ))

# ---- water: oceans (drawn over the terrain image) ------------------------------
for f in load("ne_110m_ocean"):
    out.append(feat(f["geometry"], {"kind": "ocean"}, "water", 0, 1))
for f in load("ne_50m_ocean"):
    out.append(feat(f["geometry"], {"kind": "ocean"}, "water", 2, 4))
for f in load("ne_10m_ocean"):
    out.append(feat(f["geometry"], {"kind": "ocean"}, "water", 5, MAXZ))

# ---- water: lakes ------------------------------------------------------------
for f in load("ne_50m_lakes"):
    out.append(feat(f["geometry"], {"kind": "lake"}, "water", 2, 4))
lake_labels = {}
for src in ("ne_10m_lakes", "ne_10m_lakes_north_america"):
    for f in load(src):
        p = f["properties"]
        mz = max(5, zoom_of(prop(p, "min_zoom"), 5))
        if mz > MAXZ:
            continue
        out.append(feat(f["geometry"], {"kind": "lake"}, "water", mz, MAXZ))
        name = prop(p, "name")
        if name:
            g = shape(f["geometry"])
            if name not in lake_labels or g.area > lake_labels[name][0]:
                lake_labels[name] = (g.area, g.representative_point(), prop(p, "min_label", "min_zoom", default=6))
for name, (area, pt, ml) in lake_labels.items():
    mz = max(3, zoom_of(ml, 6))
    if mz > MAXZ:
        continue
    out.append(feat({"type": "Point", "coordinates": [pt.x, pt.y]},
                    {"kind": "lake", "name": name, "name:en": name, "min_zoom": mz}, "water", mz, MAXZ))

# ---- water: ocean and sea names ---------------------------------------------
for f in load("ne_10m_geography_marine_polys"):
    p = f["properties"]
    name = prop(p, "name")
    if not name:
        continue
    cls = (prop(p, "featurecla") or "").lower()
    kind = "ocean" if cls == "ocean" else ("bay" if cls in ("bay", "gulf", "sound", "inlet") else "sea")
    mz = zoom_of(prop(p, "min_label"), 3)
    if mz > MAXZ:
        continue
    pt = shape(f["geometry"]).representative_point()
    nice = name.title() if name.isupper() else name
    out.append(feat({"type": "Point", "coordinates": [pt.x, pt.y]},
                    {"kind": kind, "name": nice, "name:en": nice, "min_zoom": mz}, "water", mz, MAXZ))

# ---- rivers (starter map only layer) ----------------------------------------
for f in load("ne_50m_rivers_lake_centerlines"):
    p = f["properties"]
    out.append(feat(f["geometry"], {"name": prop(p, "name"), "rank": prop(p, "scalerank", default=5)}, "ov_rivers", 3, 4))
for src in ("ne_10m_rivers_lake_centerlines", "ne_10m_rivers_north_america"):
    for f in load(src):
        if not f.get("geometry"):
            continue
        p = f["properties"]
        mz = max(5, zoom_of(prop(p, "min_zoom"), 6))
        if mz > MAXZ:
            continue
        out.append(feat(f["geometry"], {"name": prop(p, "name"), "rank": prop(p, "scalerank", default=8)},
                        "ov_rivers", mz, MAXZ))

# ---- landcover / landuse -----------------------------------------------------
for f in load("ne_10m_urban_areas"):
    mz = max(5, zoom_of(prop(f["properties"], "min_zoom"), 6))
    if mz > MAXZ:
        continue
    out.append(feat(f["geometry"], {"kind": "urban_area"}, "landcover", mz, MAXZ))
for f in load("ne_10m_glaciated_areas"):
    out.append(feat(f["geometry"], {"kind": "glacier"}, "landcover", 3, MAXZ))
for f in load("ne_10m_parks_and_protected_lands_area"):
    p = f["properties"]
    out.append(feat(f["geometry"], {"kind": "national_park", "name": prop(p, "unit_name", "name")}, "ov_parks", 4, MAXZ))

# ---- boundaries --------------------------------------------------------------
for f in load("ne_50m_admin_0_boundary_lines_land"):
    out.append(feat(f["geometry"], {"kind": "country", "kind_detail": 2}, "boundaries", 0, 4))
for f in load("ne_10m_admin_0_boundary_lines_land"):
    out.append(feat(f["geometry"], {"kind": "country", "kind_detail": 2}, "boundaries", 5, MAXZ))
for f in load("ne_50m_admin_1_states_provinces_lines"):
    out.append(feat(f["geometry"], {"kind": "region", "kind_detail": 4}, "boundaries", 3, 4))
for f in load("ne_10m_admin_1_states_provinces_lines"):
    p = f["properties"]
    a3 = prop(p, "adm0_a3")
    mz = zoom_of(prop(p, "min_zoom"), 7)
    if a3 in ("USA", "CAN", "MEX"):
        mz = 5
    mz = max(5, mz)
    if mz > MAXZ:
        continue
    out.append(feat(f["geometry"], {"kind": "region", "kind_detail": 4}, "boundaries", mz, MAXZ))

# ---- roads -------------------------------------------------------------------
STATE_LEVEL = {"Interstate": "US:I", "Federal": "US:US", "State": "US:STATE"}
for f in load("ne_10m_roads"):
    p = f["properties"]
    typ = prop(p, "type") or ""
    if typ in ("Ferry Route", "Ferry, seasonal", "Track", "Unknown"):
        continue
    mz = max(3, zoom_of(prop(p, "min_zoom"), 7))
    if mz > MAXZ:
        continue
    major = typ in ("Major Highway", "Beltway", "Bypass")
    props = {
        "kind": "highway" if major else "major_road",
        "kind_detail": "motorway" if major else ("primary" if typ == "Secondary Highway" else "secondary"),
        "min_zoom": mz,
    }
    name = prop(p, "name")
    level = prop(p, "level")
    if name and len(str(name)) <= 4 and prop(p, "sov_a3") == "USA":
        props["ref"] = str(name)
        props["shield_text"] = str(name)
        props["network"] = STATE_LEVEL.get(level, "US:STATE")
    out.append(feat(f["geometry"], props, "roads", mz, MAXZ))

# ---- places ------------------------------------------------------------------
for f in load("ne_50m_admin_0_countries"):
    p = f["properties"]
    name = prop(p, "name_en", "name")
    x, y = prop(p, "label_x"), prop(p, "label_y")
    if not name or x is None:
        continue
    mz = max(1, zoom_of(prop(p, "min_label"), 3))
    if mz > MAXZ:
        continue
    out.append(feat({"type": "Point", "coordinates": [x, y]},
                    {"kind": "country", "name": name, "name:en": name,
                     "population_rank": int(prop(p, "pop_rank", default=10)),
                     "min_zoom": mz, "sort_key": mz}, "places", mz, 6))

for f in load("ne_50m_admin_1_states_provinces"):
    p = f["properties"]
    name = prop(p, "name")
    x, y = prop(p, "longitude"), prop(p, "latitude")
    if not name or x is None:
        continue
    mz = max(3, zoom_of(prop(p, "min_label"), 4))
    out.append(feat({"type": "Point", "coordinates": [x, y]},
                    {"kind": "region", "name": name, "name:en": name, "ref": prop(p, "postal"),
                     "min_zoom": mz, "sort_key": mz}, "places", mz, MAXZ))

for f in load("ne_10m_populated_places"):
    p = f["properties"]
    name = prop(p, "name")
    if not name:
        continue
    mz = max(2, zoom_of(prop(p, "min_zoom"), 7))
    if mz > MAXZ:
        continue
    props = {
        "kind": "locality", "kind_detail": "city", "name": name, "name:en": prop(p, "nameascii", default=name),
        "population_rank": int(prop(p, "rank_max", default=5)),
        "population": int(prop(p, "pop_max", default=0)),
        "min_zoom": mz, "sort_key": mz * 100 - int(prop(p, "rank_max", default=5)),
    }
    if prop(p, "adm0cap", default=0) == 1:
        props["capital"] = "yes"
    out.append(feat(f["geometry"], props, "places", mz, MAXZ))

# ---- run tippecanoe ----------------------------------------------------------
tmp = tempfile.mkdtemp()
src = os.path.join(tmp, "overview.geojsonl")
with open(src, "w", encoding="utf-8") as fh:
    for ft in out:
        fh.write(json.dumps(ft, separators=(",", ":")))
        fh.write("\n")
print(len(out), "features")
if os.path.exists(OUT):
    os.remove(OUT)
cmd = [
    "tippecanoe", "-q", "-o", OUT, "-Z0", f"-z{MAXZ}", "-P",
    "-r1", "--no-feature-limit", "--no-tile-size-limit",
    "--no-tiny-polygon-reduction", "--detect-shared-borders",
    "--simplification=3", "--name=Offline Maps starter map",
    "--attribution=Made with Natural Earth", "--force", src,
]
subprocess.run(cmd, check=True)
print("wrote", OUT, os.path.getsize(OUT), "bytes")
