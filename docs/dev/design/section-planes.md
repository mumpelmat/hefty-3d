# Section planes as entities — one-pager

Status: **approved by the maintainer; phase 1 done.** It reverses
a recorded decision (HEW_FILE_FORMAT.md §4.13: one document plane captured
by value), changes the file format and the public wasm-api, and touches
the kernel. Decisions: planes are undoable model data; the format feature
`hefty-section-planes`; the new wasm-api calls; `locked_node` reaches
planes in locked groups; several planes may be active at once (unlike
SketchUp); one new `api-only` ledger row, `unknown_section_plane`.

## What a person gets

- Any number of section planes, each a thing in the model: placed with the
  Section Plane tool, picked with Select (click or box), moved with Move,
  turned with Rotate, removed with Delete, copied and pasted.
- A plane can live inside a group or a component. There it cuts only that
  group's or component's contents (in every placement of a component), the
  way SketchUp does. A plane at the top level cuts the whole model.
- Any number of planes may be active at once, each removing the side its
  normal points at; the cuts add up. A top-level cut and a cut inside a
  group apply together.
- Double-click on a plane switches it on or off. The context menu has
  Active Cut, Reverse Cut and Align View.
- Object Info for a selected plane: **Name**, **ID**, **Active**,
  **Filled** with a **fill color**. Filled draws a solid cap where the
  plane cuts a solid. The cap is exact because every Hew solid is
  watertight. The color defaults to the style's section fill color (a
  `.skp` style already carries one), else Hew's own.
- Scenes remember which planes are active, as SketchUp's do.
- A `.skp` opens with all its planes, their names, their nesting and which
  are active. Today only the one active top-level cut comes across. Saving
  to `.skp` writes them all.

## Model

`SectionPlane { id, name, owner, origin, normal, active, fill, fill_color }`
in the kernel, stored in the document beside guides:

- `owner`: the world, or the `sid` of a group or a component definition.
  `origin` and `normal` are in the owner's frame (as a member's geometry
  is). `normal` is unit and points at the side the cut removes, as today.
- `id`: the plane's own id, from its own counter rather than the shared
  `sid` counter, so a file whose planes are read from its baseline keys
  mints the same entity sids as before.
- `active`: any number of planes may be active.
- `fill: Option<bool>`, `fill_color: Option<[u8; 3]>`: `None` follows the
  style.
- Planes are model data: placing, moving, rotating, deleting, renaming,
  activating and the fill settings are undo steps (today the plane sits
  outside undo, like the camera). Copy, paste and Make Unique copy planes
  like any member. Exploding a group moves its planes to the parent level,
  inactive.

## File format (feature `hefty-section-planes`, container 34)

- New top-level `section_planes`: the list above. Document-owned, rule
  `keep`.
- In the same key, per Scene sid, the ids of the planes the Scene turns
  on. A missing id is a stale reference, like a deleted node in
  `hidden_nodes` (counted, never an error).
- The feature is written only when the planes say more than the baseline
  keys, so a file with one plane keeps its bytes.
- The baseline keys stay and are still written: `section_plane` holds the
  first active top-level plane (or the first one, turned off), and
  `scenes[].section` holds the Scene's first top-level cut by value. Hew 1.5.1 and older therefore
  open the file with the cut they understand. If an older Hew moved that
  plane, the baseline value wins for it when Hefty opens the file again,
  so no edit is lost.
- A file without the feature loads as today. Its one plane becomes a
  top-level plane named "Section Plane 1", and each Scene's captured cut is
  matched to it, or an active cut that differs becomes an inactive plane of its own.
  This reads the file's meaning in the new model; it changes no geometry.
- `HEW_FILE_FORMAT.md` §4.13, §4.14 and Defined features are updated in
  the same commit.

## Rendering, picking, tools

- Clipping per owner: a mesh is clipped by every active top-level plane
  and by the active planes of every group or component it sits in. Today
  one global clip plane is set on the face materials.
- Caps: a stencil pass per active plane, drawn for the solids it cuts.
- A plane is drawn as a thin framed rectangle sized to its owner's bounds,
  and drawn in the style's active color while it cuts.
- Geometry a plane cuts away cannot be picked or snapped, as today, now per
  owner. The plane itself is pickable by its frame and its face.
- Scale on a plane moves its origin with the transform, and a mirroring
  scale reverses it. Scale never blocks on a plane.

## Refusals

One new row, `unknown_section_plane` (`api-only`): a plane id no plane
has, from a script holding the id of a deleted plane. The app reads the
list again after every change and cannot reach it. Existing ledger rows
that now also reach planes:

| Row | Class | Where it now also applies |
|---|---|---|
| `locked_node` | late | Move, Rotate, Delete or Object Info edits on a plane inside a locked group. Like any locked member, adding these surfaces raises the row's open count, which needs your decision. |
| `invalid_section_plane` | api-only | Unchanged: a non-unit or non-finite normal from the API. |

Everything else adapts. An empty name falls back to "Section Plane N". Duplicate names are allowed,
as in SketchUp. A Scene naming a deleted plane is reported as drift.

## wasm-api and Hew API

- New wasm-api calls: list, add, move, rename, transform, remove and set_active
  for section planes. Scenes return the ids they turn on. The current single-plane calls keep
  working on the top-level plane, so existing callers do not break.
- Hew API: `hew.section.*` (list, create, update, delete, activate) in a
  later phase. Until then the existing section commands act on the
  top-level plane.

## Phases (each its own commit, each green on its own)

1. Kernel model, undo, file feature, Scenes by reference, wasm-api; the app
   handles several top-level planes: select, Move, Rotate, Delete, double
   click, Object Info (Name, ID, Active). Move and Rotate carry selected
   planes as they carry several guides (the click is the base point or
   pivot), copies and ×N / /N arrays included, in the gesture's one undo
   step (`app/src/tools/sectionCarry.ts`). View ▸ Section Planes hides the
   planes' frames and leaves every cut as it is; a hidden plane is not
   picked, and the Section Plane tool shows them again. The corners of a
   drawn frame are snap points for every other tool
   (`SnapService.setPointSource`), so a plane can be moved or turned by an
   exact point. Done.
2. Planes inside groups and components (per-owner clipping), `.skp` import
   and export of every plane.
3. Filled caps with color (stencil), Object Info Filled and color, Reverse
   Cut and Align View.
4. Hew API `hew.section.*`.
