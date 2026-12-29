"""Tests for hefty_materials.py. Run them in this folder:

    python -m unittest test_hefty_materials.py

The test that writes Library items needs hew-cli and is skipped without it.
"""

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

import hefty_materials as hm

HERE = Path(__file__).parent


def recipe(folder=HERE, **changes):
    raw = {"name": "Test", "size": [0.5, 0.5], "pixels": 512, "surface": {"type": "stone", "color": "#a0a0a0"}}
    raw.update(changes)
    return hm.Recipe({k: v for k, v in raw.items() if v is not None}, Path(folder))


def tiles(**changes):
    p = {"type": "tiles", "piece": [0.198, 0.098], "columns": 2, "rows": 4, "joint": 0.002}
    p.update(changes)
    return p


def photo(path, size=(900, 700)):
    """A stand-in for a generated picture: grain, uneven light, no repeat."""
    rng = np.random.default_rng(5)
    w, h = size
    grain = hm.noise(rng, (2 * w, 2 * h), 1000, (0.01, 0.12), 0.8)[:h, :w]
    y, x = np.mgrid[0:1:h * 1j, 0:1:w * 1j]
    light = 150 * (1 + 0.08 * grain) * (0.75 + 0.5 * x) * (1.1 - 0.2 * y)
    data = np.stack([light, light * 0.8, light * 0.6], axis=-1)
    Image.fromarray(np.clip(data, 0, 255).astype(np.uint8)).save(path)


def quietly(call, *args):
    with contextlib.redirect_stdout(io.StringIO()) as out:
        call(*args)
    return out.getvalue()


class Pictures(unittest.TestCase):
    def test_every_example_repeats_without_a_seam(self):
        for r in hm.read_recipes(HERE / "examples.json"):
            with self.subTest(r.name):
                self.assertEqual(hm.check(hm.draw(r), r.breaks_at_edge()), ([], []))

    def test_the_materials_of_the_app_repeat_without_a_seam(self):
        for raw in json.loads((HERE / "built_in.json").read_text(encoding="utf-8"))["materials"]:
            raw.pop("key")
            r = hm.Recipe(raw, HERE)
            with self.subTest(r.name):
                self.assertEqual(hm.check(hm.draw(r), r.breaks_at_edge())[0], [])

    def test_a_herringbone_piece_is_whole_widths_long(self):
        p = {"type": "herringbone", "piece": [0.099, 0.499], "columns": 1, "rows": 1, "joint": 0.001}
        r = recipe(size=None, pattern=p, pixels=1024)
        self.assertEqual(r.size, (1.0, 1.0))
        self.assertEqual(hm.check(hm.draw(r), True)[0], [])
        with self.assertRaisesRegex(hm.RecipeError, "whole number of widths"):
            recipe(size=None, pixels=1024, pattern={**p, "piece": [0.099, 0.449]})

    def test_every_surface_repeats_without_a_seam(self):
        for kind in ("ceramic", "stone", "wood", "concrete", "brushed", "ribbed", "fabric", "leather", "gravel", "grass", "thatch", "moss", "cracked", "leaves"):
            with self.subTest(kind):
                self.assertEqual(hm.check(hm.draw(recipe(surface={"type": kind, "color": "#a08060"})))[0], [])
        veined = recipe(surface={"type": "stone", "color": "#e8e6e2", "veins": 1})
        self.assertEqual(hm.check(hm.draw(veined))[0], [])
        for kind in ("stone", "concrete"):
            stained = recipe(surface={"type": kind, "color": "#a5a29a", "stains": 1, "stain_color": "#4b4537"})
            self.assertEqual(hm.check(hm.draw(stained))[0], [])

    def test_a_roof_repeats_without_a_seam_however_its_pieces_end(self):
        for end in hm.COURSE_ENDS:
            for shift in (0, 0.5):
                with self.subTest(end=end, shift=shift):
                    p = {"type": "courses", "piece": [0.177, 0.145], "columns": 3, "rows": 4, "joint": 0.003, "shift": shift, "end": end, "ragged": 0.05}
                    self.assertEqual(hm.check(hm.draw(recipe(size=None, pattern=p)), True)[0], [])

    def test_a_picture_that_does_not_repeat_is_refused(self):
        with tempfile.TemporaryDirectory() as t:
            photo(Path(t, "raw.png"))
            errors, _ = hm.check(Image.open(Path(t, "raw.png")))
        self.assertTrue(any("left and right" in e for e in errors), errors)

    def test_a_soft_jump_under_strong_grain_is_refused(self):
        rng = np.random.default_rng(1)
        ramp = np.linspace(100, 130, 512)[None, :, None]
        data = ramp + rng.normal(0, 25, (512, 512, 1)) + np.zeros((1, 1, 3))
        errors, _ = hm.check(Image.fromarray(np.clip(data, 0, 255).astype(np.uint8)))
        self.assertTrue(any("left and right" in e for e in errors), errors)

    def test_a_brought_picture_becomes_seamless_and_even(self):
        with tempfile.TemporaryDirectory() as t:
            photo(Path(t, "raw.png"))
            image = {"type": "image", "file": "raw.png", "source": "test"}
            whole = hm.draw(recipe(t, size=[0.9, 0.7], surface=image))
            self.assertEqual(hm.check(whole), ([], []))
            pieces = hm.draw(recipe(t, size=None, pattern=tiles(), surface={**image, "covers": [0.9, 0.7]}))
            self.assertEqual(hm.check(pieces, True), ([], []))
            # These boards run over the top edge, and the picture is no whole
            # part of the result.
            planks = {"type": "planks", "piece": [0.1, 1.2], "columns": 10, "rows": 1, "shift": 0.3}
            boards = hm.draw(recipe(t, size=None, pixels=1024, pattern=planks, surface={**image, "covers": [0.9, 0.7]}))
            self.assertEqual(hm.check(boards)[0], [])

    def test_the_same_recipe_gives_the_same_file(self):
        a, b, other = (hm.encode(hm.draw(recipe(pattern=tiles(), size=None, seed=s))) for s in (7, 7, 8))
        self.assertEqual(a, b)
        self.assertNotEqual(a, other)

    def test_joints_are_where_the_sizes_put_them(self):
        r = recipe(size=None, pixels=1000, pattern=tiles(joint=0.01, piece=[0.19, 0.09], joint_color="#000000", tone_spread=0),
                   surface={"type": "plain", "color": "#ffffff"})
        self.assertEqual((r.size, r.shape), ((0.4, 0.4), (1000, 1000)))
        row = np.asarray(hm.draw(r)).mean(axis=2)[125]
        dark = np.flatnonzero(row < 100)
        # 10 mm joints around 0 and 200 mm, at 2.5 pixels a millimeter: 24 whole
        # pixels, and a half one on each side that this leaves out.
        self.assertEqual(dark.tolist(), [*range(0, 12), *range(488, 512), *range(988, 1000)])

    def test_a_turned_picture_swaps_its_sides_and_its_size(self):
        r = recipe(turn=True, size=[0.8, 0.4])
        upright = hm.draw(r)
        self.assertEqual(upright.size, (512, 256))
        self.assertEqual(hm.turned(r, upright).size, (256, 512))
        self.assertEqual(r.world_size(), (0.4, 0.8))
        self.assertEqual(recipe(size=[0.8, 0.4]).world_size(), (0.8, 0.4))


class Refusals(unittest.TestCase):
    def refused(self, words, **changes):
        with self.assertRaises(hm.RecipeError) as e:
            recipe(**changes)
        self.assertIn(words, str(e.exception))

    def test_recipes_that_cannot_work_say_why(self):
        self.refused("unknown fields: colour", colour="#ffffff")
        self.refused("size is missing", size=None)
        self.refused("must be a color", surface={"type": "stone", "color": "gray"})
        self.refused("the bond breaks", size=None, pattern=tiles(rows=3, shift=0.5))
        self.refused("does not fit the pattern", size=[1, 1], pattern=tiles())
        self.refused("thinner than one pixel", size=None, pattern=tiles(piece=[0.998, 0.998], joint=0.002))
        self.refused("surface.source is missing", surface={"type": "image", "file": "a.png"})
        self.refused("turn must be", turn="wall")
        courses = {"type": "courses", "piece": [0.177, 0.145], "columns": 2, "rows": 2, "joint": 0.003}
        self.refused("pattern.end must be", size=None, pattern={**courses, "end": "pointed"})
        self.refused("pattern.drop", size=None, pattern={**courses, "drop": 0.9})

    def test_two_materials_of_one_name_are_refused(self):
        with tempfile.TemporaryDirectory() as t:
            one = {"name": "Oak", "surface": {"type": "plain", "color": "#ffffff"}}
            Path(t, "r.json").write_text(json.dumps({"materials": [one, {**one, "name": "oak"}]}))
            with self.assertRaisesRegex(hm.RecipeError, "too alike"):
                hm.read_recipes(Path(t, "r.json"))


class Library(unittest.TestCase):
    def setUp(self):
        try:
            self.program = hm.find_hew_cli(None)
        except hm.RecipeError as e:
            self.skipTest(str(e))

    def test_a_second_build_renews_the_items(self):
        plain = {"type": "plain", "color": "#b87333"}
        recipes = [
            recipe(name="Wall tile", size=None, pattern=tiles(), collection="Tiles/Wall", keywords=["tile"]),
            recipe(name="Copper", size=None, surface=plain, metallic=0.3, roughness=0.4, opacity=0.5),
        ]
        with tempfile.TemporaryDirectory() as t:
            out = Path(t, "out")
            first = quietly(hm.build, recipes, out, self.program, False, False)
            self.assertEqual(first.count("\nnew "), 2, first)
            second = quietly(hm.build, recipes, out, self.program, False, False)
            self.assertEqual((second.count("\nagain"), second.count("\nnew ")), (2, 0), second)
            files = sorted((out / "library" / "Materials").glob("*.hew"))
            self.assertEqual(len(files), 2)
            items = hm.HewCli(self.program, t, out / "library").send("hew.library.list", category="material")["items"]
            found = {i["name"]: (i.get("collection"), i.get("keywords")) for i in items}
            self.assertEqual(found["Wall tile"], ("Tiles/Wall", ["tile"]))


if __name__ == "__main__":
    unittest.main()
