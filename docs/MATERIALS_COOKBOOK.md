# Materials cookbook

How to make materials for Hefty: tiles, wood, metal, concrete, and anything
else a picture can show. It is written so that you can hand it to an AI
assistant and get finished Library items back. A person can follow it just as
well.

The results are ordinary Library items. You find them in **Window ▸ Library**,
paint with them, edit them, and delete them like any other item.

- [Give this to an AI](#give-this-to-an-ai)
- [Pick a way of working](#pick-a-way-of-working)
- [Rules for every material](#rules-for-every-material)
- [Make materials with the script](#make-materials-with-the-script)
- [Recipe fields](#recipe-fields)
- [Tiles](#tiles), [Wood](#wood), [Metal](#metal), [Concrete](#concrete),
  [Roofs](#roofs), [Ground and dirt](#ground-and-dirt)
- [Pictures from an image generator](#pictures-from-an-image-generator)
- [Without the script](#without-the-script)
- [Share a set](#share-a-set)
- [When something looks wrong](#when-something-looks-wrong)

## Give this to an AI

Copy this, fill in the first line, and send it. If the assistant can't open
links, paste this whole page after it.

```text
Make these materials for Hefty: <for example: 8 floor tiles in warm grays,
60 x 60 and 60 x 120 cm, and 4 oak floors from light to smoked>.

Follow https://github.com/mumpelmat/hefty-3d/blob/main/docs/MATERIALS_COOKBOOK.md
exactly. Read it to the end first, then tell me which of its ways of working
you can use here.

1. Write the recipes. Use real sizes, and give each material its own seed.
2. Draw the pictures, and fix every error the check reports.
3. Look at every preview yourself. Fix visible seams, spots that repeat,
   and colors that are off.
4. Build the items into a separate folder. Show me the previews and a list
   with name, size, and use. Write into my own Library only after I say yes.

Do not use brand or product names, logos, or pictures whose license you can't
name.
```

## Pick a way of working

| The assistant can … | Use |
| --- | --- |
| run programs and write files on your computer | [the script](#make-materials-with-the-script). It gives the best results. |
| use tools over MCP, with `hew-cli mcp` connected | [MCP](#over-mcp), with pictures it makes itself |
| only chat, or draw pictures | [by hand](#by-hand): it gives you a picture and a size, and you add them |

## Rules for every material

1. **The picture repeats without a seam.** Hefty lays it side by side across
   the whole face.
2. **Sizes are real.** Hefty lays pictures at true scale. A 60 cm tile that is
   entered as 50 cm is wrong in every room.
3. **The light is even.** No shadows cast from outside the picture, no
   highlights, no bright corner. Hefty adds light and shade itself.
4. **Nothing stands out.** One dark knot or one crack turns into a grid on a
   large floor. Show more pieces, so the picture repeats less often.
5. **Up to 2048 pixels.** 1024 is right for most. Very fine lines flicker or
   blur at a distance.
6. **Up is up.** On a wall and on a slope the picture's top points up. On a
   floor it points along the green axis. Draw rows of tiles level and grain
   from bottom to top. This needs a Hefty newer than 1.6.0, which lays
   pictures on walls on their side. A solid with a texture from an older file
   keeps its old lay.
7. **The origin is known.** Use pictures you drew, generated, or have a license
   for, and write down where they come from. No logos, brands, or product
   names.

## Make materials with the script

[`tools/materials/hefty_materials.py`](../tools/materials/hefty_materials.py)
reads recipes from a JSON file, draws the pictures, checks them, and writes the
Library items. The items are written by `hew-cli`, which comes with the Hefty
desktop app.

You need Python 3.9 or later and the desktop app. Get the `tools/materials`
folder from this repository, open a terminal in it, and set it up once:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

On Windows, use `py -m venv .venv`, and `.venv\Scripts\python` and
`.venv\Scripts\pip` in place of `.venv/bin/python` and `.venv/bin/pip`.

**1. Write the recipes** into a file such as `my-materials.json`.
[`examples.json`](../tools/materials/examples.json) has one recipe of each
kind to start from.

**2. Draw and check.**

```sh
.venv/bin/python hefty_materials.py make examples.json
```

This writes to `materials-out`:

| Folder or file | Holds |
| --- | --- |
| `pictures/` | the pictures Hefty gets |
| `previews/` | each picture three by three, to look at |
| `CREDITS.md` | where each picture comes from |

An `error` stops the build and says what to change. A `warning` doesn't.
Always look at the previews: the check finds seams, not bad taste.

**3. Build the items.**

```sh
.venv/bin/python hefty_materials.py build examples.json
```

The items land in `materials-out/library`. Run it again after a change, and it
replaces them.

**4. Put them in your Library.**

```sh
.venv/bin/python hefty_materials.py build examples.json --install
```

An item of the same name and collection that is already there is kept. Add
`--replace` to overwrite it.

Hefty lists them under **Window ▸ Library ▸ Materials**. Choose **Paint with
this**.

If the script can't find `hew-cli`, pass its path with `--hew-cli`. On a Mac
it is `/Applications/Hefty.app/Contents/MacOS/hew-cli`, on Windows
`%LOCALAPPDATA%\Hefty\hew-cli.exe`.

The materials that come with the app are made the same way:
[`built_in.json`](../tools/materials/built_in.json) holds their recipes, and
`built_in.py` draws the pictures into the app.

## Recipe fields

A file holds `{"materials": [ … ]}`. All lengths are in meters, and all
sizes are as you see the material on a wall.

| Field | Meaning | If left out |
| --- | --- | --- |
| `name` | Name in the Library. Say what it is, the size, and the color. | required |
| `collection` | Folder in the Library, such as `Tiles/Floor` | none |
| `keywords` | Words to find it by | none |
| `turn` | `true` lays the finished picture a quarter turn round, for lying boards or grain across. | `false` |
| `size` | What the picture covers, `[width, height]`. Only without a pattern; a pattern works it out. | |
| `pixels` | Length of the longer side, 256 to 2048 | 1024 |
| `seed` | Any whole number. The same recipe and seed give the same picture. | 1 |
| `pattern` | How pieces are laid | none |
| `surface` | What the material looks like | required |
| `metallic`, `roughness` | 0 to 1. Low roughness is glossy. | 0 and 1 |
| `opacity` | 0 to 1 | 1 |

**`pattern`**

| Field | Meaning | If left out |
| --- | --- | --- |
| `type` | `tiles`, `planks` (length runs up the picture), `panels` (with tie holes), `herringbone`, `courses` (roof tiles, slates, shingles), `seams` (sheet metal with standing seams), or `none` | |
| `piece` | One piece, `[width, height]`, without its joint. For `courses` the part that shows, for `seams` one bay. | required |
| `columns`, `rows` | How many pieces the picture shows | 2 and 2 |
| `joint`, `joint_color` | Width and color of the joint | 0 and gray |
| `shift` | How far each row moves on, as part of a piece: 0 for a grid, 0.5 for a running bond. For planks, each column. | 0 |
| `tone_spread` | How much pieces differ in brightness | 0.03 |
| `end`, `drop` | Courses only: how a piece ends at the bottom, `straight`, `round`, or `wave`, and how deep that is, 0 to 0.6 of its height | `straight`, 0.3 |
| `wave` | Courses only: how strongly each piece is curved across, 0 to 1 | 0 |
| `ragged` | Courses only: how unevenly the pieces end, 0 to 0.3 of their height | 0 |
| `holes`, `hole_diameter`, `hole_color` | Panels only: holes in one panel, `[columns, rows]`, and their look | `[2, 2]`, 0.025, dark gray |

For `herringbone`, `columns` and `rows` count the repeats, 1 and 1 to start
with, and a piece with its joint is a whole number of widths long, such as
0.099 × 0.499 with a joint of 0.001.

Two things have to fit, and the script says so when they don't:

- Rows times `shift` is a whole number (for planks, columns times `shift`).
  With 0.5 use 2, 4, or 6 rows. With 0.3 use 10 columns.
- A joint is at least one pixel wide. A 2 mm joint allows a picture of up to
  2 m at 1024 pixels, and of up to 4 m at 2048.

**`surface`**

| `type` | Fields besides `color` |
| --- | --- |
| `plain` | none. Without a pattern this is a color with no picture. |
| `ceramic` | `contrast` |
| `stone` | `contrast`, `speckle` (0 to 2), `veins` (0 to 1), `vein_color`, `stains` (0 to 1), `stain_color` |
| `wood` | `dark` (color of the grain), `contrast`. Grain runs up the picture. |
| `concrete` | `contrast`, `pores` (0 to 2), `stains` (0 to 1), `stain_color` |
| `brushed` | `contrast`. The brushing runs up the picture. |
| `ribbed` | `contrast`, `pitch` (width of one wave in meters). Folded sheet; the waves run up the picture. |
| `fabric` | `contrast`, `thread` (thickness in meters) |
| `leather` | `contrast` |
| `gravel` | `contrast`, `grain` (size of a stone in meters), `gap` (0 to 0.8, how far apart they lie), `gap_color`, `mix` (0 to 1, how much their colors differ). With a wide gap it is terrazzo. |
| `grass` | `dark`, `contrast` |
| `thatch` | `dark`, `contrast`. The reed runs up the picture. |
| `moss` | `dark`, `contrast`, `grain` (size of a cushion in meters), `mix` (0 to 1, how much of a second plant), `mix_color` |
| `cracked` | `contrast`, `grain` (size of a plate in meters), `gap` (0 to 0.5, width of a crack as part of a plate), `gap_color`. Dried ground. |
| `leaves` | `dark` (the ground), `mix_color` (the leaves run from `color` to it), `contrast`, `grain` (length of a leaf in meters) |
| `image` | see [Pictures from an image generator](#pictures-from-an-image-generator) |

Colors are `"#rrggbb"`. `contrast` is 1 when left out; 0.5 is calmer, 2 is
stronger. `color` is the color of the material in even daylight. Avoid pure
white and pure black, because shading doesn't show on them: stay between
`#1c1c1c` and `#f0f0ec`.

## Tiles

| Kind | Piece (m) | Joint | Bond (`shift`) | Roughness |
| --- | --- | --- | --- | --- |
| Porcelain, large | 0.597 × 0.597, 0.597 × 1.197 | 2 to 3 mm | 0, or 0.3333333 | 0.4 to 0.7 |
| Metro | 0.198 × 0.098, 0.148 × 0.073 | 2 mm | 0.5 | 0.15 to 0.3 |
| Small square | 0.098 × 0.098 | 2 mm | 0 | 0.2 to 0.5 |
| Mosaic | 0.023 × 0.023 | 2 mm | 0 | 0.2 to 0.5 |
| Quarry, terracotta | 0.198 × 0.198 | 5 to 8 mm | 0 | 0.8 to 0.95 |

- Glazed tiles are `ceramic`, porcelain and natural stone are `stone`. For a
  marble look add `veins` and a `vein_color`.
- Make the piece the nominal size minus the joint. A 60 cm tile with a 3 mm
  joint is 0.597, and the grid stays at 60 cm.
- Show at least 3 × 3 pieces, and 4 × 8 for metro tiles.
- Keep `tone_spread` low, 0.01 to 0.03. Handmade tiles take 0.05 to 0.08.
- The joint color decides the look: a little darker than the tile is calm,
  dark gray on white is graphic.

```json
{
  "materials": [
    {
      "name": "Marble tile 60 x 120, white",
      "collection": "Tiles/Wall",
      "keywords": ["tile", "marble", "white", "wall"],
      "seed": 11,
      "pixels": 2048,
      "pattern": { "type": "tiles", "piece": [0.598, 1.198], "columns": 4, "rows": 2, "joint": 0.002, "joint_color": "#bdbbb6", "tone_spread": 0.01 },
      "surface": { "type": "stone", "color": "#e9e8e4", "contrast": 0.4, "speckle": 0.1, "veins": 0.6, "vein_color": "#93918d" },
      "roughness": 0.25
    },
    {
      "name": "Terracotta tile 20 x 20",
      "collection": "Tiles/Floor",
      "keywords": ["tile", "terracotta", "floor"],
      "seed": 12,
      "pattern": { "type": "tiles", "piece": [0.194, 0.194], "columns": 5, "rows": 5, "joint": 0.006, "joint_color": "#b3a692", "tone_spread": 0.07 },
      "surface": { "type": "stone", "color": "#b5694a", "speckle": 0.5 },
      "roughness": 0.9
    }
  ]
}
```

## Wood

| Kind | `color` | `dark` |
| --- | --- | --- |
| Maple, birch | `#dcc39c` | `#b8935f` |
| Oak, natural | `#cfab7c` | `#94693d` |
| Oak, smoked | `#8a6a4b` | `#4f3824` |
| Larch, pine | `#d6a868` | `#a5682f` |
| Walnut | `#7d5a3f` | `#452c1c` |
| Weathered gray | `#a39c92` | `#6e675e` |

- **Floors:** `planks`, boards of 0.12 to 0.22 × 1.2 to 2.2 m, joint 1 to 2 mm
  in a dark brown, `roughness` 0.5 to 0.8. Use 10 columns, 1 row, and a
  `shift` of 0.3, so end joints don't form stairs.
- **Boards on a wall:** `planks` stand upright. For lying boards add
  `"turn": true`.
- **Furniture and veneer:** no pattern, `size` of about `[1.2, 2.4]`, and
  `wood`. The grain stands upright on fronts. `"turn": true` lays it across.
- Code draws a calm, even grain. For knots and strong figure, use a picture
  from an image generator as the surface.
- If floors look striped, lower `tone_spread` to 0.02.

```json
{
  "materials": [
    {
      "name": "Walnut veneer, upright grain",
      "collection": "Wood/Furniture",
      "keywords": ["wood", "walnut", "veneer", "furniture"],
      "seed": 21,
      "pixels": 2048,
      "size": [1.2, 2.4],
      "surface": { "type": "wood", "color": "#7d5a3f", "dark": "#452c1c" },
      "roughness": 0.5
    },
    {
      "name": "Oak planks, smoked",
      "collection": "Wood/Floor",
      "keywords": ["wood", "oak", "smoked", "planks", "floor"],
      "seed": 22,
      "pixels": 2048,
      "pattern": { "type": "planks", "piece": [0.158, 1.798], "columns": 10, "rows": 1, "joint": 0.002, "joint_color": "#2e2117", "shift": 0.3, "tone_spread": 0.04 },
      "surface": { "type": "wood", "color": "#8a6a4b", "dark": "#4f3824" },
      "roughness": 0.7
    }
  ]
}
```

## Metal

From Hefty 1.7.0 on, metal reflects a built-in studio (**View ▸ Realistic
Materials**). **Use `metallic` 1** for bare metal and 0 for everything painted
or rusted; a value in between looks like neither. `roughness` sets how sharp
the reflection is. The Materials panel shows it the other way round, as
**Reflection**: a roughness of 0.3 reads as 70%.

Hefty 1.6 has no reflections and draws `metallic` 1 much too dark. For a set
that has to look right there as well, use 0.3.

| Kind | `color` | `metallic` | `roughness` |
| --- | --- | --- | --- |
| Stainless steel, brushed | `#e0e2e4` | 1 | 0.35 |
| Aluminium, anodized | `#eceef0` | 1 | 0.45 |
| Brass | `#d3ab5c` | 1 | 0.3 |
| Copper | `#cf8455` | 1 | 0.35 |
| Bronze, dark | `#8a6b4c` | 1 | 0.45 |
| Raw steel | `#8f9294` | 1 | 0.6 |
| Powder coat, anthracite | `#3a3f43` | 0 | 0.7 |
| Weathering steel | `#8d4f2f` | 0 | 0.95 |

- Smooth, painted, and polished metal needs no picture: use `plain`.
- Brushed metal is `brushed` with a `size` of about `[0.5, 0.5]`. The brushing
  runs up the picture, so it stands upright on a wall.
- Weathering steel is `stone` with `"contrast": 2` and `"speckle": 1`.
- A picture can't hold reflections. Don't draw them in: they would stay put
  while the view turns.

```json
{
  "materials": [
    {
      "name": "Brass, polished",
      "collection": "Metal",
      "keywords": ["metal", "brass", "gold"],
      "surface": { "type": "plain", "color": "#d3ab5c" },
      "metallic": 1,
      "roughness": 0.3
    },
    {
      "name": "Weathering steel",
      "collection": "Metal",
      "keywords": ["metal", "steel", "rust", "corten"],
      "seed": 32,
      "size": [1.5, 1.5],
      "surface": { "type": "stone", "color": "#8d4f2f", "contrast": 2, "speckle": 1 },
      "roughness": 0.95
    }
  ]
}
```

## Concrete

| Kind | Recipe |
| --- | --- |
| Exposed concrete, formwork panels | `panels` of about 1.2 × 2.4 m, joint 3 to 5 mm, `holes` `[2, 3]`, `hole_diameter` 0.03, `pores` 0.4 |
| Precast, smooth | no pattern, `size` `[2, 2]`, `contrast` 0.6, `pores` 0.1 |
| Screed, polished floor | no pattern, `size` `[3, 3]`, `contrast` 1.3, `pores` 0, `roughness` 0.35 |
| Board-marked | `planks` of 0.1 × 2 m, joint 2 mm, `joint_color` a little darker than the concrete, `tone_spread` 0.03 |
| Concrete tile, paving | `tiles` of 0.4 × 0.4 m, joint 3 to 5 mm, `pores` 0.8 |

Light concrete is around `#b9b7b1`, ordinary `#a9a7a1`, dark `#7f7e7a`. Keep
the gray slightly warm. A blue gray looks like plastic. `roughness` is 0.85 to
0.95 unless the concrete is polished.

```json
{
  "materials": [
    {
      "name": "Board-marked concrete",
      "collection": "Concrete",
      "keywords": ["concrete", "board-marked", "formwork", "wall"],
      "seed": 41,
      "pixels": 2048,
      "pattern": { "type": "planks", "piece": [0.098, 1.998], "columns": 20, "rows": 1, "joint": 0.002, "joint_color": "#85837d", "shift": 0.35, "tone_spread": 0.03 },
      "surface": { "type": "concrete", "color": "#a9a7a1", "pores": 0.5 },
      "roughness": 0.95
    },
    {
      "name": "Polished screed",
      "collection": "Concrete",
      "keywords": ["concrete", "screed", "floor", "polished"],
      "seed": 42,
      "size": [3, 3],
      "surface": { "type": "concrete", "color": "#a5a29b", "contrast": 1.3, "pores": 0 },
      "roughness": 0.35
    }
  ]
}
```

## Roofs

| Kind | Recipe |
| --- | --- |
| Beaver-tail tiles | `courses`, piece 0.177 × 0.145, joint 3 mm, `shift` 0.5, `end` `round`, `drop` 0.45, surface `stone` |
| Pantiles | `courses`, piece 0.215 × 0.33, no joint, `end` `wave`, `drop` 0.1, `wave` 1, surface `stone` |
| Flat interlocking tiles | `courses`, piece 0.295 × 0.34, joint 5 mm, `wave` 0.5, surface `stone` |
| Slate | `courses`, piece 0.247 × 0.2, joint 3 mm, `shift` 0.5, `ragged` 0.02, surface `stone` |
| Wood shingles | `courses`, piece 0.117 × 0.17, joint 4 mm, `ragged` 0.09, surface `wood` |
| Standing seam | `seams`, piece 0.505 × 2.1, joint 25 mm (the seam), 4 columns, 1 row, surface `stone` with a low `speckle` |
| Thatch | no pattern, surface `thatch` |

- The picture's top points up the slope, so draw the rows level.
- Eight rows and six columns are enough. With fewer, one bright tile shows as
  a grid.
- Bare zinc and copper have `metallic` 1 and a `roughness` of 0.4 to 0.6, coated
  sheet and green, weathered copper 0.

```json
{
  "materials": [
    {
      "name": "Beaver-tail tiles, brown",
      "collection": "Roof",
      "keywords": ["roof", "tile", "clay", "brown"],
      "seed": 45,
      "pattern": { "type": "courses", "piece": [0.177, 0.145], "columns": 6, "rows": 8, "joint": 0.003, "joint_color": "#2e211b", "shift": 0.5, "end": "round", "drop": 0.45, "tone_spread": 0.07 },
      "surface": { "type": "stone", "color": "#6f4a3a", "speckle": 0.7 },
      "roughness": 0.9
    }
  ]
}
```

## Ground and dirt

- Dry earth is `cracked`, forest floor `leaves`, moss and green roofs `moss`,
  stony ground `gravel` with a wide `gap` in the color of the soil.
- To make a clean surface dirty, add `stains` of 0.4 to 0.8 to `stone` or
  `concrete`. The dirt runs down the picture, as rain draws it.
- Rust is `stone` with `"contrast": 1.8` and stains in a brighter orange.
- Spots repeat visibly on large areas. Cover at least 1.2 m, and 2.4 m on
  walls.

## Pictures from an image generator

An image generator is good at grain, knots, and stains, and bad at straight
joints and exact sizes. So split the work: **the generator makes the bare
surface, and the script lays the pieces.** Never ask the generator for the
finished floor.

```json
{
  "materials": [
    {
      "name": "Knotty oak planks",
      "collection": "Wood/Floor",
      "keywords": ["wood", "oak", "rustic", "planks", "floor"],
      "seed": 51,
      "pixels": 2048,
      "pattern": { "type": "planks", "piece": [0.178, 1.798], "columns": 10, "rows": 1, "joint": 0.002, "joint_color": "#4a3726", "shift": 0.3 },
      "surface": {
        "type": "image",
        "file": "oak-raw.png",
        "covers": [2, 2],
        "source": "made with <name of the generator>, <date>",
        "license": "<what its terms allow>"
      },
      "roughness": 0.65
    }
  ]
}
```

| Field of `image` | Meaning | If left out |
| --- | --- | --- |
| `file` | PNG or JPEG next to the recipe file, at least 512 pixels on each side | required |
| `covers` | What the picture shows, `[width, height]` in meters. With a pattern only. Without one, `size` says it. | |
| `source`, `license` | Go into `CREDITS.md` | `source` is required |
| `flatten` | Take out light that falls off to one side | `true` |
| `seamless` | `true` if the picture already repeats | `false` |
| `tint` | A color to multiply the picture by, for variants | none |

The script fades an eighth of each side into the opposite one, so ask for a
picture with some room, and don't trust a generator's word that its picture is
seamless. `covers` should be at least as long as one piece, or the grain
repeats inside it.

**Prompt.** Fill in the material and the size, and keep the rest:

```text
Flat scan of <material>, seen exactly from above, showing <2 x 2 meters>.
The surface fills the whole picture. Even, shadowless, diffuse light, the same
brightness in every corner. Natural color, fine realistic detail, matte.
No joints, no edges, no perspective, no depth of field, no vignette, no
reflections, no objects, no text, no logo. Square, 2048 x 2048.
```

| For | Write as the material |
| --- | --- |
| Oak | one continuous oak veneer sheet, grain running straight from bottom to top, a few small knots spread evenly |
| Walnut | one continuous walnut veneer sheet, grain running from bottom to top, soft cathedral figure |
| Old wood | weathered gray barn wood without board gaps, fibers running from bottom to top |
| Marble | honed white marble, thin soft gray veins spread evenly in all directions |
| Terrazzo | terrazzo with small stone chips of up to 2 cm, evenly spread, light gray ground |
| Exposed concrete | smooth cast concrete, soft clouds of gray, a few small air holes, no panel joints and no tie holes |
| Rusted steel | evenly rusted weathering steel, fine grain, no drips and no streaks |

Wood grain has to run from bottom to top. If it runs across, turn the picture
before you use it.

## Without the script

The picture then has to repeat by itself.

### Over MCP

Connect the assistant with `hew-cli mcp`, as
[the API guide](API_GUIDE.md#connect-an-ai-agent-over-mcp) shows, with the
path of `hew-cli` in the Hefty app. One `hew_transact` call makes the material:

```json
{
  "commands": [
    { "method": "hew.material.create", "as": "m",
      "params": { "name": "Metro tile 20 x 10, white",
                  "texture": { "path": "/full/path/metro.png", "world_size": [0.8, 0.8] } } },
    { "method": "hew.material.set_pbr",
      "params": { "material": { "$ref": "m#/material" }, "metallic": 0, "roughness": 0.2 } }
  ]
}
```

It answers with the material's id, such as `mat_0`. A second call saves it to
your Library:

```json
{
  "commands": [
    { "method": "hew.library.save",
      "params": { "material": "mat_0", "name": "Metro tile 20 x 10, white",
                  "collection": "Tiles/Wall", "keywords": ["tile", "metro"] } }
  ]
}
```

`hew.library.save` makes a new item every time. To change one, pass its id as
`replace`. A material with no picture takes `"color": [211, 171, 92]` in place
of `texture`.

### By hand

Ask the assistant for the picture as PNG or JPEG, the width and height it
covers, and values for Metallic and Reflection. Then:

1. Open **Materials** in the tray, and expand **Add texture**.
2. Choose the picture, enter width and height (`600mm` works), and add it.
3. Select the new swatch, and set **Metallic** and **Reflection**.
4. Choose **Save to Library**.

If a picture lies the wrong way on one face, **Tools ▸ Position Texture** turns
it there: click the face, type `90`, and press `Enter` twice.

## Share a set

A folder of items becomes a source that others can add in their Library:

```sh
hew-cli library index materials-out/library --name "My tiles" --license CC0-1.0
```

It warns that no thumbnail could be rendered. That is normal for materials,
and the items work.

Name a license that fits every picture in the set. For pictures from a
generator, read its terms first. Put `CREDITS.md` next to `hew.json`, and
publish the folder as
[Publishing a source](https://hew3d.com/learn/publishing-a-source/) describes.

## When something looks wrong

| What you see | What to do |
| --- | --- |
| Tiles or boards run the wrong way | Add `"turn": true`, or take it out |
| Pieces are too large or small | Check `piece`: it is in meters, so 60 cm is `0.6` |
| A spot repeats like a grid | More `columns` and `rows`, less `contrast`, or a larger `size` |
| Single boards or tiles stick out | Lower `tone_spread`, or try another `seed` |
| Metal is much too dark | Turn on **View ▸ Realistic Materials**, or take a lighter `color` |
| It looks washed out or flat | A darker `color`. Bright faces in the sun come close to white. |
| It flickers or blurs at a distance | Wider joints, less fine detail, a smaller `size` |
| `it does not repeat` | The picture has a seam. Leave out `"seamless": true`. |
| `thinner than one pixel` | Fewer pieces, or `"pixels": 2048` |
| `can't find hew-cli` | Install the Hefty desktop app, or pass `--hew-cli` |
