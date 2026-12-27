#!/usr/bin/env python3
"""Draws the pictures of the materials that come with the app.

    python built_in.py            draw them all
    python built_in.py 32 57      draw some of them again

The recipes are built_in.json: the ones of hefty_materials.py, each with a
`key`, by which `app/src/library/starterMaterials.ts` names its material. The
pictures go to `app/src/library/pictures/`, with `sizes.json`, what each of
them covers in meters. Same recipes, same pictures.
"""

import json
import sys
from pathlib import Path

import hefty_materials as hm

HERE = Path(__file__).parent
OUT = HERE.parent.parent / "app" / "src" / "library" / "pictures"


def main(only):
    raw = json.loads((HERE / "built_in.json").read_text(encoding="utf-8"))["materials"]
    OUT.mkdir(parents=True, exist_ok=True)
    sizes, failed = {}, 0
    for m in raw:
        key = m.pop("key")
        r = hm.Recipe(m, HERE)
        sizes[key] = list(r.world_size())
        if only and key not in only:
            continue
        picture = hm.draw(r)
        errors, warnings = hm.check(picture, r.pattern["type"] not in ("none",) and r.joint > 0)
        failed += bool(errors)
        path = OUT / f"{key}.jpg"
        # Smaller than a Library item's picture: the app carries all of them.
        hm.turned(r, picture).save(path, "JPEG", quality=80, optimize=True)
        print(f"{key} {r.name}: {picture.width} x {picture.height}, {path.stat().st_size // 1024} KB", *(f"\n   error: {e}" for e in errors), *(f"\n   warning: {w}" for w in warnings))
    (OUT / "sizes.json").write_text(json.dumps(sizes, indent=1) + "\n", encoding="utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(set(sys.argv[1:])))
