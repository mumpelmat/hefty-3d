#!/usr/bin/env python3
"""Make Hefty Library materials from a list of recipes.

    python hefty_materials.py make  recipes.json     draw the pictures and check them
    python hefty_materials.py build recipes.json     the same, then write Library items

A recipe names a pattern (tiles, planks, panels, none) and a surface (drawn in
code, or a picture you bring). docs/MATERIALS_COOKBOOK.md explains every field.
Needs Pillow and numpy, and for `build` the hew-cli that ships with Hefty.
"""

import argparse
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

MAX_PIXELS = 2048
MIN_PIXELS = 256


class RecipeError(Exception):
    """Something in a recipe or a picture that a person has to change."""


# ── Reading a recipe ────────────────────────────────────────────────────

RECIPE_KEYS = {
    "name", "collection", "keywords", "turn", "size", "pixels", "seed", "pattern",
    "surface", "metallic", "roughness", "opacity",
}
PATTERN_KEYS = {
    "none": set(),
    "tiles": {"piece", "columns", "rows", "joint", "joint_color", "shift", "tone_spread"},
    "planks": {"piece", "columns", "rows", "joint", "joint_color", "shift", "tone_spread"},
    "panels": {"piece", "columns", "rows", "joint", "joint_color", "shift", "tone_spread",
               "holes", "hole_diameter", "hole_color"},
    "herringbone": {"piece", "columns", "rows", "joint", "joint_color", "tone_spread"},
    "courses": {"piece", "columns", "rows", "joint", "joint_color", "shift", "tone_spread",
                "end", "drop", "wave", "ragged"},
    "seams": {"piece", "columns", "rows", "joint", "tone_spread"},
}
COURSE_ENDS = ("straight", "round", "wave")
SURFACE_KEYS = {
    "plain": {"color"},
    "ceramic": {"color", "contrast"},
    "stone": {"color", "contrast", "speckle", "vein_color", "veins", "stains", "stain_color"},
    "wood": {"color", "dark", "contrast"},
    "concrete": {"color", "contrast", "pores", "stains", "stain_color"},
    "brushed": {"color", "contrast"},
    "ribbed": {"color", "contrast", "pitch"},
    "fabric": {"color", "contrast", "thread"},
    "leather": {"color", "contrast"},
    "gravel": {"color", "contrast", "grain", "gap", "gap_color", "mix"},
    "grass": {"color", "dark", "contrast"},
    "thatch": {"color", "dark", "contrast"},
    "moss": {"color", "dark", "contrast", "grain", "mix", "mix_color"},
    "cracked": {"color", "contrast", "grain", "gap", "gap_color"},
    "leaves": {"color", "dark", "contrast", "grain", "mix_color"},
    "image": {"file", "covers", "flatten", "seamless", "source", "license", "tint"},
}


def color(value, where):
    """`"#rrggbb"` or `[r, g, b]` as three floats 0..255."""
    if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        return np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)], dtype=float)
    if isinstance(value, list) and len(value) == 3 and all(isinstance(c, (int, float)) and 0 <= c <= 255 for c in value):
        return np.array(value, dtype=float)
    raise RecipeError(f'{where} must be a color such as "#c8b090"')


def number(table, key, default, low, high, where):
    value = table.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise RecipeError(f"{where}.{key} must be a number from {low} to {high}")
    return value


def pair(value, where):
    if (not isinstance(value, list) or len(value) != 2
            or not all(isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 for v in value)):
        raise RecipeError(f"{where} must be [width, height] in meters")
    return float(value[0]), float(value[1])


def unknown(table, allowed, where):
    extra = sorted(set(table) - allowed)
    if extra:
        raise RecipeError(f"{where} has unknown fields: {', '.join(extra)}. Allowed: {', '.join(sorted(allowed))}")


class Recipe:
    """One checked recipe. `size` is what the picture covers, in meters, seen upright."""

    def __init__(self, raw, folder):
        if not isinstance(raw, dict) or not isinstance(raw.get("name"), str) or not raw["name"].strip():
            raise RecipeError('every material needs a "name"')
        self.name = raw["name"].strip()
        try:
            self._read(raw, folder)
        except RecipeError as e:
            raise RecipeError(f"{self.name}: {e}") from None

    def _read(self, raw, folder):
        unknown(raw, RECIPE_KEYS, "the recipe")
        self.folder = folder
        self.collection = raw.get("collection", "")
        self.keywords = raw.get("keywords", [])
        if not isinstance(self.collection, str):
            raise RecipeError("collection must be text")
        if (not isinstance(self.keywords, list) or len(self.keywords) > 32
                or not all(isinstance(k, str) and 0 < len(k) <= 64 for k in self.keywords)):
            raise RecipeError("keywords must be a list of up to 32 words")
        self.turn = raw.get("turn", False)
        if not isinstance(self.turn, bool):
            raise RecipeError("turn must be true or false")
        self.seed = int(number(raw, "seed", 1, 0, 2**31, "recipe"))
        self.metallic = number(raw, "metallic", 0, 0, 1, "recipe")
        self.roughness = number(raw, "roughness", 1, 0, 1, "recipe")
        self.opacity = number(raw, "opacity", 1, 0, 1, "recipe")

        self.pattern = raw.get("pattern", {"type": "none"})
        self.surface = raw.get("surface")
        for part, table, kinds in (("pattern", self.pattern, PATTERN_KEYS), ("surface", self.surface, SURFACE_KEYS)):
            if not isinstance(table, dict) or table.get("type") not in kinds:
                raise RecipeError(f'{part}.type must be one of: {", ".join(kinds)}')
            unknown(table, kinds[table["type"]] | {"type"}, part)
        if self.surface["type"] == "image" and not str(self.surface.get("source", "")).strip():
            raise RecipeError('surface.source is missing: say where the picture comes from, such as "made with <tool>, <prompt>"')
        if self.surface["type"] != "image":
            color(self.surface.get("color"), "surface.color")

        self.plain = self.pattern["type"] == "none" and self.surface["type"] == "plain"
        if self.plain:
            self.size = None
            return
        if self.pattern["type"] == "none":
            if "size" not in raw:
                raise RecipeError("size is missing: [width, height] in meters that the picture covers")
            self.size = pair(raw["size"], "size")
        else:
            self._read_pattern(raw)
        pixels = number(raw, "pixels", 1024, MIN_PIXELS, MAX_PIXELS, "recipe")
        self.per_meter = pixels / max(self.size)
        self.shape = tuple(max(1, round(s * self.per_meter)) for s in self.size)
        if min(self.shape) < 64:
            raise RecipeError(f"the picture would be only {self.shape[0]} x {self.shape[1]} pixels: use more rows or columns, so it is less narrow")
        if self.pattern["type"] != "none" and 0 < self.joint * self.per_meter < 1:
            need = math.ceil(max(self.size) / self.joint)
            raise RecipeError(
                f"a joint of {self.joint * 1000:g} mm is thinner than one pixel here: use fewer pieces"
                + (f", or pixels of at least {need}" if need <= MAX_PIXELS else ""))

    def _read_pattern(self, raw):
        p = self.pattern
        self.piece = pair(p.get("piece"), "pattern.piece")
        self.columns = int(number(p, "columns", 2, 1, 64, "pattern"))
        self.rows = int(number(p, "rows", 2, 1, 64, "pattern"))
        self.joint = float(number(p, "joint", 0, 0, 0.1, "pattern"))
        self.shift = float(number(p, "shift", 0, 0, 1, "pattern"))
        self.tone_spread = float(number(p, "tone_spread", 0.03, 0, 0.5, "pattern"))
        # Tiles and panels shift row by row, planks column by column. The last
        # one meets the first again in the next copy of the picture.
        runs, word = (self.columns, "columns") if p["type"] == "planks" else (self.rows, "rows")
        if abs(runs * self.shift - round(runs * self.shift)) > 1e-3:
            raise RecipeError(f"{word} x shift must be a whole number, or the bond breaks where the picture repeats: {runs} x {self.shift:g} is {runs * self.shift:g}")
        self.size = tuple(round(n * (length + self.joint), 9) for n, length in zip((self.columns, self.rows), self.piece))
        if p["type"] == "herringbone":
            # Laid square to the picture, the bond repeats after two lengths.
            long, short = self.piece[1] + self.joint, self.piece[0] + self.joint
            if abs(long / short - round(long / short)) > 1e-3:
                raise RecipeError(f"a herringbone piece and its joint must be a whole number of widths long: {long:g} is {long / short:g} x {short:g}")
            self.size = (2 * long * self.columns, 2 * long * self.rows)
        if "size" in raw:
            given = pair(raw["size"], "size")
            if any(abs(a - b) > 5e-4 for a, b in zip(given, self.size)):
                raise RecipeError(f"size {given[0]:g} x {given[1]:g} m does not fit the pattern, which covers {self.size[0]:g} x {self.size[1]:g} m. Leave size out.")
        if p["type"] == "courses":
            if p.get("end", "straight") not in COURSE_ENDS:
                raise RecipeError(f'pattern.end must be one of: {", ".join(COURSE_ENDS)}')
            number(p, "drop", 0.3, 0, 0.6, "pattern")
            number(p, "wave", 0, 0, 1, "pattern")
            number(p, "ragged", 0, 0, 0.3, "pattern")
        if p["type"] == "panels":
            holes = p.get("holes", [2, 2])
            if not isinstance(holes, list) or len(holes) != 2 or not all(isinstance(h, int) and 0 <= h <= 20 for h in holes):
                raise RecipeError("pattern.holes must be [columns, rows] of holes in one panel")

    def world_size(self):
        """The size of the picture as Hefty gets it."""
        return self.size[::-1] if self.turn else self.size

    def breaks_at_edge(self):
        """Whether the picture's edge runs along joints or the ends of pieces."""
        return self.pattern["type"] in ("courses", "seams") or (self.pattern["type"] != "none" and self.joint > 0)

    def file_name(self):
        slug = re.sub(r"[^a-z0-9]+", "-", self.name.lower()).strip("-")
        return slug or "material"


def read_recipes(path):
    path = Path(path)
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except OSError as e:
        raise RecipeError(f"can't read {path}: {e.strerror}") from None
    except json.JSONDecodeError as e:
        raise RecipeError(f"{path} is not valid JSON: line {e.lineno}, {e.msg}") from None
    if not isinstance(raw, dict) or not isinstance(raw.get("materials"), list) or not raw["materials"]:
        raise RecipeError(f'{path} must hold {{"materials": [ … ]}} with at least one recipe')
    recipes = [Recipe(r, path.parent) for r in raw["materials"]]
    seen = {}
    for r in recipes:
        if r.file_name() in seen:
            raise RecipeError(f'"{seen[r.file_name()]}" and "{r.name}" are too alike: give each material its own name')
        seen[r.file_name()] = r.name
    return recipes


# ── Noise that repeats without a seam ───────────────────────────────────

def noise(rng, shape, per_meter, grain, power=1.0):
    """Random noise, mean 0 and spread 1, that wraps on both sides.

    `grain` is the size of its largest features, (across, up) in meters, and
    `power` how fast finer detail fades: 0 none, 1 cloudy, 2 very soft.
    """
    w, h = shape
    spectrum = np.fft.rfft2(rng.standard_normal((h, w)))
    fx = np.fft.rfftfreq(w, 1 / per_meter) * grain[0]
    fy = np.fft.fftfreq(h, 1 / per_meter) * grain[1]
    f = np.sqrt(fx[None, :] ** 2 + fy[:, None] ** 2)
    spectrum *= 1 / (1 + f ** 2) ** (0.5 + power / 2)
    spectrum[0, 0] = 0
    out = np.fft.irfft2(spectrum, s=(h, w))
    return out / (out.std() or 1)


def shade(base, amount):
    """`base` made lighter or darker by `amount`, a field of relative changes."""
    return base[None, None, :] * (1 + amount[..., None])


def blend(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def smooth(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)


# ── Surfaces ────────────────────────────────────────────────────────────

def surface_picture(recipe, rng):
    """The bare material, as floats (height, width, 3), wrapping on both sides."""
    s, m, shape = recipe.surface, recipe.per_meter, recipe.shape
    kind = s["type"]
    if kind == "image":
        return image_surface(recipe)
    base = color(s["color"], "surface.color")
    k = float(number(s, "contrast", 1, 0, 4, "surface")) if kind != "plain" else 0
    if kind == "plain":
        return np.broadcast_to(base, (shape[1], shape[0], 3)).copy()
    if kind == "ceramic":
        return shade(base, 0.010 * k * noise(rng, shape, m, (0.15, 0.15)) + 0.004 * k * noise(rng, shape, m, (0.004, 0.004), 0))
    if kind == "stone":
        out = shade(base, 0.045 * k * noise(rng, shape, m, (0.25, 0.25), 0.8))
        speckle = number(s, "speckle", 0.3, 0, 2, "surface")
        out *= 1 + (0.05 * speckle * noise(rng, shape, m, (0.004, 0.004), 0.4))[..., None]
        veins = number(s, "veins", 0, 0, 1, "surface")
        if veins:
            vein = color(s.get("vein_color", "#8a8a8a"), "surface.vein_color")
            # A vein runs where a soft field crosses zero: long lines, a little
            # frayed, that swell and fade. A second, finer set crosses them.
            line = 0
            for grain, width, weight in ((1.1, 0.030, 1.0), (0.6, 0.014, 0.45)):
                course = noise(rng, shape, m, (grain, grain), 3.2) + 0.05 * noise(rng, shape, m, (0.08, 0.08), 1)
                swell = smooth(-0.9, 1.6, noise(rng, shape, m, (0.5, 0.5), 2))
                line = line + weight * swell * (np.exp(-(course / width) ** 2) + 0.35 * np.exp(-np.abs(course) / (5 * width)))
            out = blend(out, vein, veins * line)
        return stained(recipe, rng, out)
    if kind == "wood":
        dark = color(s["dark"], "surface.dark") if "dark" in s else base * 0.62
        # Growth rings: a field stretched along the board, cut into bands.
        rings = 0.5 + 0.5 * np.sin(2 * np.pi * 2.6 * noise(rng, shape, m, (0.10, 1.6), 1.8))
        fibre = noise(rng, shape, m, (0.0025, 0.09), 0.3)
        tone = noise(rng, shape, m, (0.05, 0.9), 1.2)
        pores = smooth(1.5, 2.6, noise(rng, shape, m, (0.0016, 0.022), 0.2))
        return blend(base, dark, k * (0.30 * rings ** 1.6 + 0.09 * fibre + 0.10 * tone + 0.30 * pores) + 0.05)
    if kind == "concrete":
        out = shade(base, 0.035 * k * noise(rng, shape, m, (0.6, 0.6), 0.9) + 0.016 * k * noise(rng, shape, m, (0.01, 0.01), 0.3))
        amount = number(s, "pores", 0.4, 0, 2, "surface")
        if amount:
            size = max(0.004, 2.2 / m)
            pores = smooth(3.55 - 0.45 * amount, 3.95 - 0.45 * amount, noise(rng, shape, m, (size, size), 1.6))
            out *= (1 - 0.35 * pores)[..., None]
        return stained(recipe, rng, out)
    if kind == "ribbed":
        # Sheet folded in waves that run up the picture; whole waves fit.
        waves = max(1, round(recipe.size[0] / number(s, "pitch", 0.076, 0.004, 1, "surface")))
        phase = (np.arange(shape[0]) + 0.5) / shape[0] * waves * 2 * np.pi
        slope = 0.16 * k * np.sin(phase) - 0.10 * k * smooth(0.72, 1, -np.cos(phase))
        return shade(base, slope[None, :] + 0.012 * noise(rng, shape, m, (0.3, 0.3)))
    if kind == "fabric":
        # Threads over and under each other, none quite as thick as the next.
        thread = number(s, "thread", 0.0025, 0.0005, 0.05, "surface")
        nx, ny = (max(2, 2 * round(length / thread / 2)) for length in recipe.size)
        x = (np.arange(shape[0]) + 0.5) / shape[0] * nx
        y = (np.arange(shape[1]) + 0.5) / shape[1] * ny
        x, y = np.meshgrid(x, y)
        ix, iy = np.floor(x).astype(int) % nx, np.floor(y).astype(int) % ny
        over = (ix + iy) % 2 == 0
        warp, weft = rng.standard_normal(nx)[ix], rng.standard_normal(ny)[iy]
        bulge = np.where(over, np.sin(np.pi * (x % 1)), np.sin(np.pi * (y % 1)))
        tone = 0.12 * (bulge - 0.64) + 0.035 * np.where(over, warp, weft)
        return shade(base, k * (tone + 0.02 * noise(rng, shape, m, (0.004, 0.004), 0.4) + 0.012 * noise(rng, shape, m, (0.2, 0.2))))
    if kind == "leather":
        # Fine creases between small cushions, and larger soft folds.
        near, second, _ = cells(rng, shape, max(64, round(recipe.size[0] * recipe.size[1] / 0.0035 ** 2)), recipe.size)
        crease = smooth(0.0011, 0.0, second - near)
        return shade(base, k * (0.035 * noise(rng, shape, m, (0.12, 0.12), 1.4) - 0.16 * crease + 0.015 * noise(rng, shape, m, (0.002, 0.002), 0.3)))
    if kind == "gravel":
        grain = number(s, "grain", 0.012, 0.002, 0.3, "surface")
        near, second, which = cells(rng, shape, max(24, round(recipe.size[0] * recipe.size[1] / grain ** 2)), recipe.size)
        gap = color(s.get("gap_color", "#5b554c"), "surface.gap_color")
        tones = np.clip(rng.standard_normal(which.max() + 1), -2, 2)[which]
        mix = number(s, "mix", 0.5, 0, 1, "surface")
        warm = np.clip(rng.standard_normal(which.max() + 1), -2, 2)[which][..., None] * mix * np.array([0.05, 0.01, -0.05])
        # A stone is lit on top and falls off to its rim.
        body = shade(base, k * (0.10 * tones + 0.10 * (1 - np.clip(near / (0.5 * grain), 0, 1.4)) - 0.06 + 0.03 * noise(rng, shape, m, (0.004, 0.004), 0.4))) * (1 + warm)
        between = number(s, "gap", 0.12, 0, 0.8, "surface") * grain
        return blend(gap[None, None, :] * np.ones_like(body), body, smooth(between * 0.6, between * 1.2 + 0.03 * grain, second - near) * smooth(0.64 * grain, 0.54 * grain, near))
    if kind == "grass":
        dark = color(s["dark"], "surface.dark") if "dark" in s else base * 0.55
        # Blades lean every way: three sets of short strokes, laid over each other.
        blades = sum(noise(rng, shape, m, g, 0.35) for g in ((0.004, 0.035), (0.03, 0.005), (0.008, 0.02))) / 1.7
        patch = noise(rng, shape, m, (0.30, 0.30), 1.1)
        return blend(base, dark, k * (0.34 - 0.24 * blades - 0.10 * patch))
    if kind == "thatch":
        dark = color(s["dark"], "surface.dark") if "dark" in s else base * 0.5
        # Reed stalks run up the slope, none quite straight; between bundles
        # it is darker, and the cut ends catch light in short dashes.
        stalks = noise(rng, shape, m, (0.006, 0.16), 0.25)
        fine = noise(rng, shape, m, (0.003, 0.05), 0.1)
        bundles = noise(rng, shape, m, (0.05, 0.35), 1.2)
        ends = smooth(1.4, 2.6, noise(rng, shape, m, (0.006, 0.014), 0.3))
        return blend(base, dark, k * (0.36 + 0.20 * stalks + 0.09 * fine + 0.10 * bundles - 0.28 * ends))
    if kind == "moss":
        dark = color(s["dark"], "surface.dark") if "dark" in s else base * 0.45
        # Small cushions, bright on top and dark in the gaps between them.
        grain = number(s, "grain", 0.03, 0.004, 0.5, "surface")
        near, second, which = cells(rng, shape, max(24, round(recipe.size[0] * recipe.size[1] / grain ** 2)), recipe.size, 0.35)
        tones = np.clip(rng.standard_normal(which.max() + 1), -2, 2)[which]
        fuzz = noise(rng, shape, m, (0.004, 0.004), 0.2)
        depth = 1 - smooth(0, 0.45 * grain, second - near)
        out = blend(base, dark, k * (0.24 + 0.42 * depth - 0.13 * fuzz - 0.07 * tones))
        mix = number(s, "mix", 0, 0, 1, "surface")
        if mix:
            # Patches of a second plant.
            patch = smooth(0.6 - mix, 1.3 - mix, noise(rng, shape, m, (0.12, 0.12), 0.9) + 0.35 * tones)
            other = shade(color(s.get("mix_color", "#a8893f"), "surface.mix_color"), k * (0.10 * fuzz + 0.05 * tones - 0.25 * depth))
            out = blend(out, other, 0.85 * patch)
        return out
    if kind == "cracked":
        # Dried ground: plates with worn rims, and dark cracks between them.
        grain = number(s, "grain", 0.08, 0.01, 1, "surface")
        gap = color(s.get("gap_color", "#4a3a2a"), "surface.gap_color")
        width = number(s, "gap", 0.06, 0, 0.5, "surface") * grain
        near, second, which = cells(rng, shape, max(16, round(recipe.size[0] * recipe.size[1] / grain ** 2)), recipe.size, 0.14)
        tones = np.clip(rng.standard_normal(which.max() + 1), -2, 2)[which]
        rim = second - near + 0.10 * width * noise(rng, shape, m, (0.006, 0.006), 0.6)
        body = shade(base, k * (0.035 * tones + 0.030 * noise(rng, shape, m, (0.05, 0.05), 0.6) + 0.028 * noise(rng, shape, m, (0.004, 0.004), 0.3) - 0.16 * np.exp(-np.maximum(rim - width, 0) / (0.10 * grain))))
        return blend(gap[None, None, :] * np.ones_like(body), body, smooth(width * 0.7, width * 1.25, rim))
    if kind == "leaves":
        return fallen_leaves(recipe, rng, base, k)
    # Brushed metal: hair lines that run up the picture.
    streaks = noise(rng, shape, m, (0.002, 0.5), 0.2) + 0.6 * noise(rng, shape, m, (0.012, 1.5), 0.6)
    return shade(base, 0.028 * k * streaks)


def stained(recipe, rng, out):
    """Patches of dirt or rust over a surface, and what the rain drew down from
    them, when the recipe asks for any."""
    s, m, shape = recipe.surface, recipe.per_meter, recipe.shape
    amount = number(s, "stains", 0, 0, 1, "surface")
    if not amount:
        return out
    stain = color(s.get("stain_color", "#5c5344"), "surface.stain_color")
    cloud = noise(rng, shape, m, (0.35, 0.35), 0.9) + 0.35 * noise(rng, shape, m, (0.02, 0.02), 0.5)
    runs = noise(rng, shape, m, (0.03, 1.2), 0.8)
    spread = smooth(-0.6, 1.9, cloud) + 0.45 * smooth(0.5, 2.4, runs)
    return blend(out, out * 0.35 + stain * 0.65, amount * spread)


def fallen_leaves(recipe, rng, base, k):
    """Leaves lying over each other every which way, the last ones on top."""
    s, m, (w, h) = recipe.surface, recipe.per_meter, recipe.shape
    length = number(s, "grain", 0.06, 0.01, 0.5, "surface")
    dark = color(s["dark"], "surface.dark") if "dark" in s else base * 0.35
    other = color(s.get("mix_color", "#a5652c"), "surface.mix_color")
    out = shade(dark, 0.10 * noise(rng, recipe.shape, m, (0.01, 0.01), 0.5))
    count = round(5 * recipe.size[0] * recipe.size[1] / length ** 2)
    for n in range(count):
        long = length * rng.uniform(0.7, 1.25) * m / 2
        wide = long * rng.uniform(0.38, 0.62)
        cx, cy, angle = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(0, 2 * np.pi)
        r = int(math.ceil(long)) + 2
        xs, ys = np.arange(int(cx) - r, int(cx) + r + 1), np.arange(int(cy) - r, int(cy) + r + 1)
        dx, dy = np.meshgrid(xs + 0.5 - cx, ys + 0.5 - cy)
        along = (dx * np.cos(angle) + dy * np.sin(angle)) / long
        across = (-dx * np.sin(angle) + dy * np.cos(angle)) / wide
        # A lens, pointed at both ends, its midrib a little bent.
        across = across - rng.uniform(-0.25, 0.25) * (1 - along ** 2)
        inside = (1 - along ** 2) * (1 - 0.25 * along) - np.abs(across)
        cover = smooth(0, 3 / wide, inside) * (np.abs(along) < 1)
        # Deeper leaves have turned to earth.
        fresh = 0.35 + 0.65 * n / count
        tint = (base + (other - base) * rng.uniform(0, 1)) * (1 + 0.12 * k * rng.uniform(-1, 1))
        rib = np.exp(-(np.abs(across) * wide / 0.9) ** 2)
        veins = 0.5 + 0.5 * np.cos((along * 9 - np.abs(across) * 3) * np.pi)
        light = 1 + k * (0.10 * across + 0.10 * rib - 0.07 * veins * (np.abs(across) > 0.08))
        leaf = (dark + (tint - dark) * fresh)[None, None, :] * light[..., None]
        at = np.ix_(ys % h, xs % w)
        # Its shadow, then the leaf itself.
        near = smooth(-0.35, 0, inside) * (np.abs(along) < 1.05)
        out[at] = blend(out[at] * (1 - 0.22 * near)[..., None], leaf, cover)
    return out


def cells(rng, shape, count, size, warp=0):
    """Random points spread evenly, repeating: for each pixel the distance to
    the nearest and to the second nearest, in meters, and which one is nearest.
    `warp` bends the borders between them, by that part of a cell."""
    w, h = shape
    across = max(1, round(math.sqrt(count * size[0] / size[1])))
    up = max(1, round(count / across))
    jx, jy = rng.random((up, across)) * 0.8 + 0.1, rng.random((up, across)) * 0.8 + 0.1
    x = (np.arange(w) + 0.5) / w * across
    y = (np.arange(h) + 0.5) / h * up
    x, y = np.meshgrid(x, y)
    if warp:
        bend = 1.2 * size[0] / across
        x = x + warp / 2 * noise(rng, shape, w / size[0], (bend, bend), 1.2)
        y = y + warp / 2 * noise(rng, shape, w / size[0], (bend, bend), 1.2)
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    sx, sy = size[0] / across, size[1] / up
    near = np.full((h, w), np.inf)
    second = np.full((h, w), np.inf)
    which = np.zeros((h, w), dtype=int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cy = ix + dx, iy + dy
            kx, ky = cx % across, cy % up
            d = np.hypot((cx + jx[ky, kx] - x) * sx, (cy + jy[ky, kx] - y) * sy)
            closer = d < near
            second = np.where(closer, near, np.minimum(second, d))
            which = np.where(closer, ky * across + kx, which)
            near = np.where(closer, d, near)
    return near, second, which


def image_surface(recipe):
    """A picture somebody brought: evened out, made to repeat, scaled to meters."""
    s = recipe.surface
    path = recipe.folder / str(s.get("file", ""))
    try:
        with Image.open(path) as opened:
            picture = opened.convert("RGB")
    except OSError:
        raise RecipeError(f"{recipe.name}: can't open the picture {path}") from None
    if min(picture.size) < 512:
        raise RecipeError(f"{recipe.name}: {path.name} is only {picture.width} x {picture.height} pixels. Use one of at least 512 x 512.")
    data = np.asarray(picture, dtype=float)
    if s.get("flatten", True):
        data = even_light(data)
    if not s.get("seamless", False):
        data = make_seamless(data)
    if recipe.pattern["type"] == "none":
        shape = recipe.shape
    else:
        if "covers" not in s:
            raise RecipeError(f"{recipe.name}: surface.covers is missing: [width, height] in meters that the picture shows")
        covers = pair(s["covers"], "surface.covers")
        shape = tuple(max(16, min(4 * MAX_PIXELS, round(c * recipe.per_meter))) for c in covers)
    data = resize_wrapping(data, shape)
    if "tint" in s:
        data = data * color(s["tint"], "surface.tint") / 255
    return data


def even_light(data):
    """Take out a brightness that falls off across the picture, keep the detail."""
    h, w, _ = data.shape
    y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]
    terms = np.stack([np.ones_like(x), x, y, x * y, x * x, y * y], axis=-1)
    light = data.mean(axis=2)
    step = max(1, min(h, w) // 128)
    fit, *_ = np.linalg.lstsq(terms[::step, ::step].reshape(-1, 6), light[::step, ::step].ravel(), rcond=None)
    fall = np.maximum((terms * fit).sum(axis=-1), 1)
    return data * (light.mean() / fall)[..., None]


def make_seamless(data):
    """Fade each side into its opposite one, over an eighth of the picture."""
    for axis in (0, 1):
        data = np.moveaxis(data, axis, 0)
        band = data.shape[0] // 8
        keep = data.shape[0] - band
        t = smooth(0, 1, (np.arange(band) / band))[:, None, None]
        mean = data.mean(axis=(0, 1))
        near, far = data[:band] - mean, data[keep:] - mean
        # Divided by the length of the weights, so the band keeps its contrast.
        mixed = mean + (near * t + far * (1 - t)) / np.sqrt(t * t + (1 - t) ** 2)
        data = np.moveaxis(np.concatenate([mixed, data[band:keep]]), 0, axis)
    return data


def resize_wrapping(data, shape):
    """Scale to `shape` (width, height) as if the picture went on past its edges."""
    h, w, _ = data.shape
    pad_x, pad_y = max(1, w // 8), max(1, h // 8)
    big = np.pad(data, ((pad_y, pad_y), (pad_x, pad_x), (0, 0)), mode="wrap")
    picture = Image.fromarray(np.clip(big, 0, 255).round().astype(np.uint8))
    out = picture.resize(shape, Image.Resampling.LANCZOS, box=(pad_x, pad_y, pad_x + w, pad_y + h))
    return np.asarray(out, dtype=float)


# ── Patterns ────────────────────────────────────────────────────────────

def draw(recipe):
    """The finished picture, upright, as 8-bit RGB."""
    rng = np.random.default_rng(recipe.seed)
    surface = surface_picture(recipe, rng)
    out = surface if recipe.pattern["type"] == "none" else lay_pieces(recipe, surface, rng)
    return Image.fromarray(np.clip(out, 0, 255).round().astype(np.uint8))


def lay_pieces(recipe, surface, rng):
    p, m = recipe.pattern, recipe.per_meter
    w, h = recipe.shape
    if p["type"] == "herringbone":
        return lay_herringbone(recipe, surface, rng)
    if p["type"] == "courses":
        return lay_courses(recipe, surface, rng)
    if p["type"] == "seams":
        return lay_seams(recipe, surface, rng)
    # The pitch in meters, from the whole picture, so the pieces end at its edge.
    x = (np.arange(w) + 0.5) / w * recipe.columns
    y = (np.arange(h) + 0.5) / h * recipe.rows
    x, y = np.meshgrid(x, y)
    if p["type"] == "planks":
        y = y + np.floor(x) * recipe.shift
    else:
        x = x + np.floor(y) * recipe.shift
    column = np.floor(x).astype(int) % recipe.columns
    row = np.floor(y).astype(int) % recipe.rows
    fx, fy = x - np.floor(x), y - np.floor(y)
    pitch = (recipe.piece[0] + recipe.joint, recipe.piece[1] + recipe.joint)

    # Each piece shows its own part of the surface, in its own tone.
    index = row * recipe.columns + column
    count = recipe.rows * recipe.columns
    sh, sw, _ = surface.shape
    jump_x, jump_y = rng.integers(0, sw, count)[index], rng.integers(0, sh, count)[index]
    # Counted from the piece's own corner, so a piece that runs over the
    # picture's edge goes on in the next copy where it left off.
    px = np.floor(fx * w / recipe.columns + 1e-6).astype(int)
    py = np.floor(fy * h / recipe.rows + 1e-6).astype(int)
    out = surface[(py + jump_y) % sh, (px + jump_x) % sw]
    tone = np.clip(rng.standard_normal(count), -2, 2) * recipe.tone_spread
    out = out * (1 + tone[index])[..., None]

    # How far each pixel is inside its piece, in meters; below 0 is joint.
    inside = np.minimum(
        np.minimum(fx, 1 - fx) * pitch[0], np.minimum(fy, 1 - fy) * pitch[1],
    ) - recipe.joint / 2
    pixel = 1 / m
    if p["type"] == "panels":
        out = drill_holes(recipe, out, fx * pitch[0] - recipe.joint / 2, fy * pitch[1] - recipe.joint / 2)
    if recipe.joint > 0:
        # A thin dark line just inside the edge reads as the edge's shadow.
        edge = 1 - 0.10 * np.exp(-np.maximum(inside, 0) / (1.2 * pixel))
        out = out * edge[..., None]
        joint = color(p.get("joint_color", "#9a978f"), "pattern.joint_color")
        grit = noise(rng, recipe.shape, m, (0.003, 0.003), 0.3)
        out = blend(shade(joint, 0.03 * grit), out, smooth(-pixel / 2, pixel / 2, inside))
    return out


def lay_herringbone(recipe, surface, rng):
    """Pieces at right angles, each end against a side: rows that step by one
    width. A piece lies along the picture's width or its height."""
    p, m = recipe.pattern, recipe.per_meter
    w, h = recipe.shape
    short, long = recipe.piece[0] + recipe.joint, recipe.piece[1] + recipe.joint
    n = round(long / short)
    x, y = np.meshgrid((np.arange(w) + 0.5) / w * recipe.size[0], (np.arange(h) + 0.5) / h * recipe.size[1])
    cx, cy = np.floor(x / short).astype(int), np.floor(y / short).astype(int)
    # In one row the pieces alternate: n widths lying, then n standing.
    step = (cx - cy) % (2 * n)
    lying = step < n
    # The piece's own corner, in widths.
    ox = np.where(lying, cx - step, cx)
    oy = np.where(lying, cy, cy - (2 * n - 1 - step))
    along = np.where(lying, x - ox * short, y - oy * short)
    across = np.where(lying, y - oy * short, x - ox * short)
    cols, rows = round(recipe.size[0] / short), round(recipe.size[1] / short)
    index = (oy % rows) * cols * 2 + (ox % cols) * 2 + lying
    count = rows * cols * 2 + 2
    sh, sw, _ = surface.shape
    jump_x, jump_y = rng.integers(0, sw, count)[index], rng.integers(0, sh, count)[index]
    out = surface[(np.floor(along * m).astype(int) + jump_y) % sh, (np.floor(across * m).astype(int) + jump_x) % sw]
    out = out * (1 + np.clip(rng.standard_normal(count), -2, 2)[index] * recipe.tone_spread)[..., None]
    inside = np.minimum(np.minimum(along, long - along), np.minimum(across, short - across)) - recipe.joint / 2
    pixel = 1 / m
    if recipe.joint > 0:
        out = out * (1 - 0.10 * np.exp(-np.maximum(inside, 0) / (1.2 * pixel)))[..., None]
        joint = color(p.get("joint_color", "#9a978f"), "pattern.joint_color")
        out = blend(np.broadcast_to(joint, out.shape), out, smooth(-pixel / 2, pixel / 2, inside))
    return out


def lay_courses(recipe, surface, rng):
    """Roof tiles, slates or shingles: each row lies over the one below it and
    throws a thin shadow on it. `piece` is the part of one that shows."""
    p, m = recipe.pattern, recipe.per_meter
    w, h = recipe.shape
    columns, rows = recipe.columns, recipe.rows
    wide, tall = recipe.piece[0] + recipe.joint, recipe.piece[1] + recipe.joint
    x, y = np.meshgrid((np.arange(w) + 0.5) / w * columns, (np.arange(h) + 0.5) / h * rows)
    end, drop = p.get("end", "straight"), p.get("drop", 0.3)
    ragged = rng.uniform(-1, 0, rows * columns) * p.get("ragged", 0)

    def piece_at(row):
        """Which piece of `row` a pixel is over, where across it, and how far
        down (in rows, from the row's own top) that piece reaches there."""
        row = row % rows
        sx = x + row * recipe.shift
        index = row * columns + np.floor(sx).astype(int) % columns
        fx = sx - np.floor(sx)
        reach = 1 + ragged[index]
        if end == "round":
            reach = reach - drop * (1 - np.sqrt(np.clip(1 - (2 * fx - 1) ** 2, 0, 1)))
        elif end == "wave":
            reach = reach - drop * (0.5 - 0.5 * np.sin(2 * np.pi * fx))
        return index, fx, reach

    row = np.floor(y).astype(int)
    index, fx, reach = piece_at(row)
    below = y - row > reach
    lower = piece_at(row + 1)
    # How far under the end of the piece above, in meters.
    above = piece_at(row - 1)[2]
    under = np.where(below, y - row - reach, y - row + 1 - above) * tall
    index, fx = np.where(below, lower[0], index), np.where(below, lower[1], fx)
    to_end = np.where(below, lower[2] + 1 - (y - row), reach - (y - row)) * tall
    down = np.where(below, y - row - 1, y - row) * tall

    count = rows * columns
    sh, sw, _ = surface.shape
    jump_x, jump_y = rng.integers(0, sw, count)[index], rng.integers(0, sh, count)[index]
    out = surface[(np.floor(down * m + 1e-6).astype(int) + jump_y) % sh, (np.floor(fx * wide * m + 1e-6).astype(int) + jump_x) % sw]
    light = np.clip(rng.standard_normal(count), -2, 2)[index] * recipe.tone_spread
    # A curved tile is lit on one flank of its wave and dark on the other.
    light = light + 0.30 * number(p, "wave", 0, 0, 1, "pattern") * np.cos(2 * np.pi * fx + 0.6)
    thick = max(0.006, 1.6 / m)
    light = light - 0.42 * np.exp(-np.maximum(under, 0) / (1.6 * thick))
    light = light + 0.12 * np.exp(-(np.maximum(to_end, 0) / (0.7 * thick)) ** 2)
    out = out * np.clip(1 + light, 0.1, 2)[..., None]
    if recipe.joint > 0:
        joint = color(p.get("joint_color", "#3a3532"), "pattern.joint_color")
        side = np.minimum(fx, 1 - fx) * wide - recipe.joint / 2
        out = blend(np.broadcast_to(joint, out.shape), out, smooth(-0.5 / m, 0.5 / m, side))
    return out


def lay_seams(recipe, surface, rng):
    """Sheet metal bays with a standing seam between each two, running up."""
    p, m = recipe.pattern, recipe.per_meter
    w, h = recipe.shape
    x = (np.arange(w) + 0.5) / w * recipe.columns
    bay, fx = np.floor(x).astype(int) % recipe.columns, x - np.floor(x)
    wide = recipe.piece[0] + recipe.joint
    tone = np.clip(rng.standard_normal(recipe.columns), -2, 2) * recipe.tone_spread
    # The seam stands at the bay's left: its lit side, then its shadow.
    at = np.where(fx > 0.5, fx - 1, fx) * wide
    half = recipe.joint / 2
    light = tone[bay] + 0.30 * np.exp(-((at + half / 2) / (0.6 * half)) ** 2) - 0.45 * np.exp(-((at - 0.8 * half) / (0.7 * half)) ** 2)
    light = light - 0.12 * np.where(at > 0, np.exp(-at / (4 * half)), 0)
    return surface * (1 + light)[None, :, None]


def drill_holes(recipe, out, x, y):
    """The holes formwork ties leave in a concrete panel, evenly spread."""
    p = recipe.pattern
    across, up = p.get("holes", [2, 2])
    radius = number(p, "hole_diameter", 0.025, 0.005, 0.2, "pattern") / 2
    hole = color(p.get("hole_color", "#5d5c58"), "pattern.hole_color")
    pixel = 1 / recipe.per_meter
    for i in range(across):
        for j in range(up):
            cx, cy = recipe.piece[0] * (i + 0.5) / across, recipe.piece[1] * (j + 0.5) / up
            d = np.hypot(x - cx, y - cy)
            out = out * (1 - 0.12 * smooth(radius * 1.7, radius, d))[..., None]
            depth = hole * (1 + 0.25 * np.clip((y - cy) / radius, -1, 1))[..., None]
            out = blend(depth, out, smooth(radius - pixel / 2, radius + pixel / 2, d))
    return out


# ── Checking ────────────────────────────────────────────────────────────

def check(picture, joints_at_edge=False):
    """What is wrong with a finished picture: (errors, warnings).

    With `joints_at_edge` the picture's edge runs along a joint, so the step
    there is held against the joints inside and not against the calm pieces.
    """
    data = np.asarray(picture.convert("RGB"), dtype=float)
    errors, warnings = [], []
    if max(picture.size) > MAX_PIXELS:
        errors.append(f"{picture.width} x {picture.height} pixels is too large: {MAX_PIXELS} is the most")
    for axis, sides in ((1, "left and right"), (0, "top and bottom")):
        # Once at full size for hard edges, once in blocks for a jump in tone
        # that fine grain hides.
        for block in (1, 16):
            jump, usual = seam(data, axis, block, 100 if joints_at_edge else 90)
            if jump > 1.6 * usual + 1.5:
                errors.append(f"it does not repeat: the {sides} sides do not match (step {jump:.1f}, inside {usual:.1f})")
                break
    light = data.mean(axis=2)
    h, w = light.shape
    blocks = light[:h // 4 * 4, :w // 4 * 4].reshape(4, h // 4, 4, w // 4).mean(axis=(1, 3))
    if blocks.max() - blocks.min() > 22:
        warnings.append(f"light and dark areas differ by {blocks.max() - blocks.min():.0f} of 255: they will show as a repeating patch on a large face")
    if light.mean() > 245 or light.mean() < 18:
        warnings.append("it is almost pure white or black, so shading will hardly show on it")
    return errors, warnings


def seam(data, axis, block, percentile):
    """The step where the picture meets its next copy, and a usual step inside."""
    lines = np.moveaxis(data, axis, 0)
    if block > 1:
        n, k = lines.shape[0] // block, lines.shape[1] // block
        if n < 8 or k < 4:
            return 0.0, 1.0
        # Blocks are counted from both ends, so the last one touches the edge.
        first = lines[:n // 2 * block]
        last = lines[lines.shape[0] - (n - n // 2) * block:]
        lines = np.concatenate([
            part[:, :k * block].reshape(-1, block, k, block, 3).mean(axis=(1, 3)) for part in (first, last)
        ])
    steps = np.abs(np.diff(lines, axis=0)).mean(axis=(1, 2))
    return float(np.abs(lines[0] - lines[-1]).mean()), float(np.percentile(steps, percentile))


def preview(picture):
    """Three copies by three, to look for seams and repeating spots."""
    w, h = picture.size
    out = Image.new("RGB", (3 * w, 3 * h))
    for i in range(9):
        out.paste(picture, (i % 3 * w, i // 3 * h))
    out.thumbnail((1536, 1536), Image.Resampling.LANCZOS)
    return out


def turned(recipe, picture):
    """The picture as Hefty gets it: a quarter turn round if the recipe says so."""
    return picture.transpose(Image.Transpose.ROTATE_90) if recipe.turn else picture


def encode(picture):
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=96, subsampling=0)
    return out.getvalue()


# ── The commands ────────────────────────────────────────────────────────

def make(recipes, out):
    """Draw, check and write every picture. Raises if one has an error."""
    pictures, previews = out / "pictures", out / "previews"
    pictures.mkdir(parents=True, exist_ok=True)
    previews.mkdir(exist_ok=True)
    failed = 0
    for r in recipes:
        if r.plain:
            print(f"ok    {r.name}: plain color, no picture")
            continue
        picture = draw(r)
        errors, warnings = check(picture, r.breaks_at_edge())
        (pictures / f"{r.file_name()}.jpg").write_bytes(encode(turned(r, picture)))
        preview(picture).save(previews / f"{r.file_name()}.jpg", quality=90)
        print(f"{'FAIL ' if errors else 'ok   '} {r.name}: {r.size[0]:.4g} x {r.size[1]:.4g} m, {picture.width} x {picture.height} pixels{', turned' if r.turn else ''}")
        for e in errors:
            print(f"      error: {e}")
        for w in warnings:
            print(f"      warning: {w}")
        failed += bool(errors)
    if failed:
        raise RecipeError(f"{failed} of {len(recipes)} pictures failed the check. Nothing was built.")
    write_credits(recipes, out)
    print(f"Look at the previews before you use them: {previews}")


def write_credits(recipes, out):
    lines = ["# Where the pictures come from", ""]
    for r in recipes:
        s = r.surface
        if s["type"] == "image":
            lines.append(f"- {r.name}: {s['source']} (license: {s.get('license', 'not stated')})")
        else:
            lines.append(f"- {r.name}: drawn by hefty_materials.py")
    (out / "CREDITS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def find_hew_cli(given):
    if given or os.environ.get("HEW_CLI"):
        path = given or os.environ["HEW_CLI"]
        if shutil.which(path):
            return path
        raise RecipeError(f"no hew-cli at {path}")
    local = os.environ.get("LOCALAPPDATA", "")
    for path in ("/Applications/Hefty.app/Contents/MacOS/hew-cli",
                 str(Path.home() / "Applications/Hefty.app/Contents/MacOS/hew-cli"),
                 str(Path(local, "Hefty", "hew-cli.exe")) if local else "",
                 "hew-cli"):
        if path and shutil.which(path):
            return path
    raise RecipeError("can't find hew-cli. It comes with the Hefty desktop app: pass its path with --hew-cli")


class HewCli:
    """hew-cli on one scratch document."""

    def __init__(self, program, folder, library):
        self.program, self.document = program, str(Path(folder) / "scratch.hew")
        self.env = dict(os.environ)
        if library is not None:
            self.env["HEW_LIBRARY_DIR"] = str(library)
        script = Path(folder) / "new.jsonl"
        script.write_text(
            '{"jsonrpc":"2.0","id":1,"method":"hew.meta.hello","params":{"protocol":1}}\n'
            '{"jsonrpc":"2.0","id":2,"method":"hew.doc.new","params":{}}\n')
        self._run("run", str(script), "--out", self.document)

    def _run(self, *args):
        done = subprocess.run([self.program, *args], env=self.env, capture_output=True, text=True, encoding="utf-8")
        if done.returncode != 0:
            text = (done.stderr or done.stdout).strip()
            try:
                text = json.loads(text)["error"]["data"]["explanation"]
            except (ValueError, KeyError, TypeError):
                pass
            raise RecipeError(f"hew-cli {args[1] if args[0] == 'dispatch' else args[0]}: {text}")
        return done.stdout

    def send(self, method, **params):
        out = self._run("dispatch", method, json.dumps(params), "--file", self.document)
        return json.loads(out)["result"]


def build(recipes, out, program, install, replace):
    make(recipes, out)
    library = None if install else (out / "library").resolve()
    # In its own folder a second run renews the items. In a person's Library
    # an item of the same name may be theirs, so that takes --replace.
    renew = replace or not install
    with tempfile.TemporaryDirectory() as scratch:
        cli = HewCli(program, scratch, library)
        listed = cli.send("hew.library.list", category="material")
        there = {(i["name"], i.get("collection") or ""): i["id"] for i in listed["items"] if i.get("id")}
        for r in recipes:
            old = there.get((r.name, r.collection))
            if old and not renew:
                print(f"kept  {r.name}: your Library has one already. Add --replace to overwrite it.")
                continue
            params = {"name": r.name}
            if r.plain:
                rgb = [round(c) for c in color(r.surface["color"], "surface.color")]
                params["color"] = rgb + [255]
            else:
                w, h = r.world_size()
                params["texture"] = {
                    "path": str((out / "pictures" / f"{r.file_name()}.jpg").resolve()),
                    "world_size": [round(w, 6), round(h, 6)],
                }
            material = cli.send("hew.material.create", **params)["results"][0]["material"]
            if r.metallic > 0 or r.roughness < 1:
                cli.send("hew.material.set_pbr", material=material, metallic=r.metallic, roughness=r.roughness)
            if r.opacity < 1:
                cli.send("hew.material.set_opacity", material=material, alpha=round(r.opacity * 255))
            save = {"material": material, "name": r.name, "keywords": r.keywords, "source_doc": "hefty_materials.py"}
            if r.collection:
                save["collection"] = r.collection
            if old:
                save["replace"] = old
            saved = cli.send("hew.library.save", **save)
            print(f"{'new  ' if not old else 'again'} {r.name}: {saved['path']}")
        print(f"The items are in {listed['folder']}")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Make Hefty Library materials from recipes. See docs/MATERIALS_COOKBOOK.md.")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, text in (("make", "draw the pictures and check them"), ("build", "make, then write Library items")):
        c = commands.add_parser(name, help=text)
        c.add_argument("recipes", help="the JSON file with the recipes")
        c.add_argument("--out", type=Path, default=Path("materials-out"), help="folder for the results (default: materials-out)")
        if name == "build":
            c.add_argument("--install", action="store_true", help="write into your own Hefty Library instead of <out>/library")
            c.add_argument("--replace", action="store_true", help="with --install: overwrite items of the same name and collection")
            c.add_argument("--hew-cli", help="path of hew-cli, if it is not found by itself")
    args = parser.parse_args(argv)
    try:
        recipes = read_recipes(args.recipes)
        if args.command == "make":
            make(recipes, args.out)
        else:
            build(recipes, args.out, find_hew_cli(args.hew_cli), args.install, args.replace)
    except RecipeError as e:
        print(f"hefty_materials: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
