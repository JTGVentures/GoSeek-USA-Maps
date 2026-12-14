#!/usr/bin/env python3
"""Development only: build a small street-level test map in the Protomaps layer
layout from an OpenStreetMap sample file, moved to sit on Staten Island, NY.
Used to test map downloads and street-level drawing without internet access.

Usage: python3 tools/dev/make_fixture.py SAMPLE.osm.pbf OUT.pmtiles
"""
import json, os, subprocess, sys, tempfile
import osmium
from shapely.geometry import LineString, Polygon, MultiLineString, box, mapping, shape
from shapely.ops import linemerge, split, unary_union
from shapely import wkb as shapely_wkb

SRC, OUT = sys.argv[1], sys.argv[2]
# Where the made-up test town is placed: a spot on the Great Plains unless two numbers (longitude, latitude) are given.
TARGET = (float(sys.argv[3]), float(sys.argv[4])) if len(sys.argv) > 4 else (-100.0, 40.0)

ROAD = {
    'motorway': ('highway', 6), 'trunk': ('highway', 7), 'motorway_link': ('highway', 11), 'trunk_link': ('highway', 11),
    'primary': ('major_road', 8), 'secondary': ('major_road', 9), 'tertiary': ('major_road', 11),
    'primary_link': ('major_road', 12), 'secondary_link': ('major_road', 12), 'tertiary_link': ('major_road', 12),
    'residential': ('minor_road', 12), 'unclassified': ('minor_road', 12), 'living_street': ('minor_road', 13), 'service': ('minor_road', 14), 'road': ('minor_road', 13),
    'pedestrian': ('path', 13), 'footway': ('path', 14), 'path': ('path', 14), 'cycleway': ('path', 14), 'steps': ('path', 15), 'track': ('path', 13),
}
POI = {
    ('amenity', 'restaurant'): 'restaurant', ('amenity', 'cafe'): 'cafe', ('amenity', 'bar'): 'bar', ('amenity', 'pub'): 'bar', ('amenity', 'fast_food'): 'fast_food',
    ('shop', 'supermarket'): 'supermarket', ('shop', 'convenience'): 'convenience', ('shop', 'books'): 'books', ('shop', 'clothes'): 'clothes',
    ('tourism', 'museum'): 'museum', ('tourism', 'attraction'): 'attraction', ('amenity', 'theatre'): 'theatre', ('amenity', 'library'): 'library',
    ('amenity', 'school'): 'school', ('amenity', 'university'): 'university', ('amenity', 'post_office'): 'post_office', ('amenity', 'townhall'): 'townhall',
    ('railway', 'station'): 'station', ('highway', 'bus_stop'): 'bus_stop', ('leisure', 'park'): 'park', ('leisure', 'garden'): 'garden', ('leisure', 'marina'): 'marina',
    ('leisure', 'stadium'): 'stadium', ('amenity', 'toilets'): 'toilets', ('natural', 'beach'): 'beach',
}
LANDUSE = {
    ('leisure', 'park'): 'park', ('leisure', 'garden'): 'park', ('landuse', 'forest'): 'forest', ('natural', 'wood'): 'wood', ('landuse', 'grass'): 'grass',
    ('landuse', 'cemetery'): 'cemetery', ('landuse', 'industrial'): 'industrial', ('amenity', 'school'): 'school', ('amenity', 'university'): 'university',
    ('amenity', 'hospital'): 'hospital', ('natural', 'beach'): 'beach', ('natural', 'scrub'): 'scrub', ('leisure', 'golf_course'): 'golf_course', ('man_made', 'pier'): 'pier',
    ('leisure', 'pitch'): 'grass', ('landuse', 'recreation_ground'): 'park',
}

feats = []
coast = []
bounds = [180, 90, -180, -90]

def add(layer, geom, props, minz):
    feats.append((layer, geom, {k: v for k, v in props.items() if v not in (None, '')}, max(8, min(15, minz))))

class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__(); self.wkbf = osmium.geom.WKBFactory()
    def node(self, n):
        t = n.tags
        if not n.location.valid(): return
        x, y = n.location.lon, n.location.lat
        bounds[0] = min(bounds[0], x); bounds[1] = min(bounds[1], y); bounds[2] = max(bounds[2], x); bounds[3] = max(bounds[3], y)
        name = t.get('name:en') or t.get('name')
        for (k, v), kind in POI.items():
            if t.get(k) == v and name:
                add('pois', {'type': 'Point', 'coordinates': [x, y]}, {'kind': kind, 'name': name, 'min_zoom': 15 if kind in ('station', 'museum', 'park', 'stadium', 'university') else 16}, 14)
                break
        if t.get('place') in ('city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter') and name:
            pl = t.get('place')
            if pl in ('suburb', 'neighbourhood', 'quarter'):
                add('places', {'type': 'Point', 'coordinates': [x, y]}, {'kind': 'neighbourhood', 'name': name, 'min_zoom': 12, 'kind_detail': pl}, 12)
            else:
                add('places', {'type': 'Point', 'coordinates': [x, y]}, {'kind': 'locality', 'name': name, 'min_zoom': {'city': 8, 'town': 9, 'village': 11}[pl], 'population_rank': {'city': 9, 'town': 7, 'village': 5}[pl], 'kind_detail': pl}, 8)
    def way(self, w):
        t = w.tags
        try: line = shapely_wkb.loads(self.wkbf.create_linestring(w), hex=True)
        except Exception: return
        hw = t.get('highway')
        if hw in ROAD and t.get('area') != 'yes':
            kind, mz = ROAD[hw]
            p = {'kind': kind, 'kind_detail': hw, 'name': t.get('name:en') or t.get('name'), 'ref': t.get('ref'), 'min_zoom': mz}
            if hw.endswith('_link'): p['is_link'] = True
            if t.get('tunnel') in ('yes', 'building_passage'): p['is_tunnel'] = True
            if t.get('bridge') == 'yes': p['is_bridge'] = True
            if t.get('oneway') == 'yes': p['oneway'] = 'yes'
            add('roads', mapping(line), p, mz)
        elif t.get('railway') in ('rail', 'light_rail', 'tram'):
            add('roads', mapping(line), {'kind': 'rail', 'kind_detail': t.get('railway'), 'min_zoom': 11}, 11)
        elif t.get('waterway') in ('river', 'stream', 'canal'):
            add('water', mapping(line), {'kind': 'river' if t.get('waterway') != 'stream' else 'stream', 'name': t.get('name')}, 10)
        if t.get('natural') == 'coastline': coast.append(line)
    def area(self, a):
        t = a.tags
        try: poly = shapely_wkb.loads(self.wkbf.create_multipolygon(a), hex=True)
        except Exception: return
        if t.get('building') and t.get('building') != 'no':
            add('buildings', mapping(poly), {'kind': 'building'}, 13); return
        if t.get('natural') == 'water' or t.get('landuse') in ('reservoir', 'basin') or t.get('leisure') == 'swimming_pool':
            add('water', mapping(poly), {'kind': 'water'}, 10); return
        if t.get('highway') == 'pedestrian':
            add('landuse', mapping(poly), {'kind': 'pedestrian'}, 13); return
        for (k, v), kind in LANDUSE.items():
            if t.get(k) == v:
                add('landuse', mapping(poly), {'kind': kind}, 10 if kind in ('park', 'forest', 'wood') else 12)
                name = t.get('name:en') or t.get('name')
                if kind == 'park' and name:
                    c = poly.representative_point(); add('pois', {'type': 'Point', 'coordinates': [c.x, c.y]}, {'kind': 'park', 'name': name, 'min_zoom': 14}, 13)
                break

h = H(); h.apply_file(SRC, locations=True)
bb = box(*bounds)
# Sea: split the sample's bounding box along the coastline; water lies to the right of each coastline way.
sea = []
if coast:
    merged = linemerge(MultiLineString(coast))
    lines = list(merged.geoms) if hasattr(merged, 'geoms') else [merged]
    # Stretch each open coastline a little past the box so it cuts the box cleanly
    def stretch(ln):
        cs = list(ln.coords)
        if cs[0] == cs[-1] or len(cs) < 2: return ln
        def out(a, b):
            dx, dy = b[0] - a[0], b[1] - a[1]; n = (dx * dx + dy * dy) ** 0.5 or 1
            return (b[0] + dx / n * 0.05, b[1] + dy / n * 0.05)
        return LineString([out(cs[1], cs[0])] + cs + [out(cs[-2], cs[-1])])
    lines = [stretch(ln) for ln in lines]
    pieces = [bb]
    for ln in lines:
        nxt = []
        for p in pieces:
            try: nxt.extend(split(p, ln).geoms)
            except Exception: nxt.append(p)
        pieces = nxt
    for p in pieces:
        votes = 0
        for ln in lines:
            cs = list(ln.coords)
            for i in range(0, len(cs) - 1, max(1, len(cs) // 40)):
                (x1, y1), (x2, y2) = cs[i], cs[i + 1]
                dx, dy = x2 - x1, y2 - y1; n = (dx * dx + dy * dy) ** 0.5
                if n == 0: continue
                mx, my = (x1 + x2) / 2, (y1 + y2) / 2; e = 1e-5
                from shapely.geometry import Point
                if p.contains(Point(mx + dy / n * e, my - dx / n * e)): votes += 1
                elif p.contains(Point(mx - dy / n * e, my + dx / n * e)): votes -= 1
        if votes > 0: sea.append(p)
land = bb.difference(unary_union(sea)) if sea else bb
add('earth', mapping(land), {'kind': 'earth'}, 8)
for s in sea: add('water', mapping(s), {'kind': 'ocean'}, 8)

cx, cy = (bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2
dx, dy = TARGET[0] - cx, TARGET[1] - cy
def shift(c):
    if isinstance(c[0], (int, float)): return [round(c[0] + dx, 7), round(c[1] + dy, 7)]
    return [shift(v) for v in c]

tmp = tempfile.mkdtemp(); path = os.path.join(tmp, 'f.geojsonl')
with open(path, 'w') as fh:
    for layer, geom, props, mz in feats:
        g = json.loads(json.dumps(geom)); g['coordinates'] = shift(g['coordinates'])
        fh.write(json.dumps({'type': 'Feature', 'geometry': g, 'properties': props, 'tippecanoe': {'layer': layer, 'minzoom': mz, 'maxzoom': 15}}) + '\n')
if os.path.exists(OUT): os.remove(OUT)
subprocess.run(['tippecanoe', '-q', '-o', OUT, '-Z8', '-z15', '-r1', '--no-feature-limit', '--no-tile-size-limit', '--no-tiny-polygon-reduction', '--force', path], check=True)
print('sea pieces', len(sea), 'land share', round(land.area / bb.area, 2)); print(len(feats), 'features; bounds moved to', [round(bounds[0] + dx, 4), round(bounds[1] + dy, 4), round(bounds[2] + dx, 4), round(bounds[3] + dy, 4)], os.path.getsize(OUT), 'bytes')
