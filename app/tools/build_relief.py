#!/usr/bin/env python3
"""Build assets/relief.pmtiles: natural-color terrain imagery for the zoomed-out view.

Source: Natural Earth II with shaded relief (public domain), file NE2_50M_LC_SR.tif.
The image is reprojected to Web Mercator and cut into 256 px WebP tiles, zoom 0 to 5.

Usage: python3 tools/build_relief.py NE2_50M_LC_SR.tif OUT.pmtiles
Needs: opencv-python-headless, numpy, pmtiles.
"""
import math
import sys

import cv2
import numpy as np
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import write

SRC, OUT = sys.argv[1], sys.argv[2]
MAXZ = 5
QUALITY = 84

img = cv2.imread(SRC, cv2.IMREAD_COLOR)
H, W = img.shape[:2]
S = 256 * 2 ** MAXZ
print('source', W, 'x', H, '-> mercator', S, 'px')

# Web Mercator rows are not evenly spaced in latitude, so remap row by row (in strips to save memory)
xs = ((np.arange(S, dtype=np.float32) + 0.5) / S * W - 0.5)
merc = np.empty((S, S, 3), dtype=np.uint8)
STRIP = 1024
for y0 in range(0, S, STRIP):
    j = np.arange(y0, min(S, y0 + STRIP), dtype=np.float64)
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (j + 0.5) / S))))
    ys = ((90 - lat) / 180 * H - 0.5).astype(np.float32)
    map_x = np.repeat(xs[None, :], len(j), axis=0)
    map_y = np.repeat(ys[:, None], S, axis=1)
    merc[y0:y0 + len(j)] = cv2.remap(img, map_x, map_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
del img

tiles = []
level = merc
for z in range(MAXZ, -1, -1):
    n = 2 ** z
    for ty in range(n):
        for tx in range(n):
            tile = level[ty * 256:(ty + 1) * 256, tx * 256:(tx + 1) * 256]
            ok, buf = cv2.imencode('.webp', tile, [cv2.IMWRITE_WEBP_QUALITY, QUALITY])
            tiles.append((zxy_to_tileid(z, tx, ty), buf.tobytes()))
    if z > 0:
        level = cv2.resize(level, (level.shape[1] // 2, level.shape[0] // 2), interpolation=cv2.INTER_AREA)

tiles.sort(key=lambda t: t[0])
with write(OUT) as w:
    for tid, data in tiles:
        w.write_tile(tid, data)
    w.finalize(
        {'tile_type': TileType.WEBP, 'tile_compression': Compression.NONE, 'min_zoom': 0, 'max_zoom': MAXZ,
         'min_lon_e7': int(-180e7), 'min_lat_e7': int(-85.0511e7), 'max_lon_e7': int(180e7), 'max_lat_e7': int(85.0511e7),
         'center_zoom': 2, 'center_lon_e7': int(-98e7), 'center_lat_e7': int(39e7)},
        {'name': 'Terrain', 'attribution': 'Made with Natural Earth', 'format': 'webp'})
print(len(tiles), 'tiles,', sum(len(d) for _, d in tiles) // 1024, 'KB')
