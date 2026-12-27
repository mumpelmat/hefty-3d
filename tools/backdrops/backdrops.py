#!/usr/bin/env python3
"""Cuts the background pictures of the built-in styles out of panoramas.

    python backdrops.py <folder with the panoramas>

A panorama is a picture of everything around one point, so the camera of a
cut is known: `yaw` and `pitch` (down) in degrees, `fov` over the height of
the picture. `eye` is how high the panorama was taken, in meters. `stands` is
where on the ground the model stands, in meters to the right of the camera and
ahead of it, and `turn` how far the model's axes are turned to the left of the
view, to go along a wall. The pictures go to
`app/src/styles/pictures/`; the camera of each is printed, for
`app/src/styles/builtinStyles.ts`.

The panoramas are the tone-mapped JPEGs of Poly Haven (https://polyhaven.com),
published under CC0. Get them from the page of each, by the name in
`backdrops.json`.
"""

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).parent
OUT = HERE.parent.parent / "app" / "src" / "styles" / "pictures"
SIZE = (1500, 1000)


def cut(panorama, yaw, pitch, fov, size):
    """The view from the middle of an equirectangular picture."""
    data = np.asarray(panorama)
    h, w, _ = data.shape
    focal = size[1] / 2 / math.tan(math.radians(fov) / 2)
    x, y = np.meshgrid(np.arange(size[0]) + 0.5 - size[0] / 2, np.arange(size[1]) + 0.5 - size[1] / 2)
    down = math.radians(pitch)
    ahead = focal * math.cos(down) - y * math.sin(down)
    up = -focal * math.sin(down) - y * math.cos(down)
    lon = np.arctan2(x, ahead) + math.radians(yaw)
    lat = np.arctan2(up, np.hypot(x, ahead))
    u = (lon / (2 * math.pi) + 0.5) % 1 * w - 0.5
    v = np.clip((0.5 - lat / math.pi) * h - 0.5, 0, h - 1.001)
    left, top = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = (u - left)[..., None], (v - top)[..., None]

    def at(i, j):
        return data[j, i % w].astype(float)

    out = (at(left, top) * (1 - a) + at(left + 1, top) * a) * (1 - b) + (at(left, top + 1) * (1 - a) + at(left + 1, top + 1) * a) * b
    return Image.fromarray(np.clip(out, 0, 255).round().astype(np.uint8))


def main(folder):
    for b in json.loads((HERE / "backdrops.json").read_text(encoding="utf-8"))["backdrops"]:
        with Image.open(Path(folder) / f"{b['panorama']}.jpg") as opened:
            panorama = opened.convert("RGB")
        # One pixel of the panorama to about one of the cut.
        across = round(SIZE[0] * 360 / (2 * math.degrees(math.atan(SIZE[0] / SIZE[1] * math.tan(math.radians(b["fov"]) / 2)))))
        if panorama.width > across:
            panorama = panorama.resize((across, across // 2), Image.Resampling.LANCZOS)
        path = OUT / f"{b['name']}.webp"
        cut(panorama, b["yaw"], b["pitch"], b["fov"], SIZE).save(path, "WEBP", quality=78, method=6)
        down = math.radians(b["pitch"])
        # In the model's axes, from the place it stands on.
        right, ahead = b["stands"]
        turn = math.radians(b.get("turn", 0))
        far = math.hypot(right, ahead)

        def seen(x, y):
            return round(x * math.cos(turn) + y * math.sin(turn), 4), round(y * math.cos(turn) - x * math.sin(turn), 4)

        eye = (*seen(-right, -ahead), b["eye"])
        target = (*seen(-right, far * math.cos(down) - ahead), round(b["eye"] - far * math.sin(down), 4))
        print(f"{path.name}: {path.stat().st_size // 1024} KB, eye: [{eye[0]}, {eye[1]}, {eye[2]}], target: [{target[0]}, {target[1]}, {target[2]}], fovDeg: {b['fov']}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
