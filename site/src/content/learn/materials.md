---
title: "Materials"
description: "Paint faces or fill whole objects from a per-document palette of colors and textures that survives every modeling operation, adjust opacity for glass and other see-through materials, and set a mirror, glass, water, or metal look with one click."
order: 14
---

Materials in Hew are simple and per-document: a palette of flat colors and image textures that you paint onto faces or assign to whole objects.

<docs-video theme="dark" slug="materials" label="materials demonstration"></docs-video>

## The Materials panel

Expand **Materials** in the right-hand tray (or View ▸ Materials, `⇧⌘C` / `Ctrl+Shift+C`).

![The Materials panel: the tiles with the filter field and the + button, and below them the Edit box of the chosen material](/docs/materials-panel.webp)

On top is the overview: every material of the model as a small tile, three rows of them; scroll for more. Rest the pointer on a tile to read its name.

- Type in the **filter** field to see only materials whose name contains what you typed. The **Default** tile, with the diagonal line, always stays.
- **Click a tile** to make it the current material and pick up the **Paint** tool in one move; the very next click paints with it (see [Painting](#painting) below).
- **Default (unpainted)** is the built-in neutral gray. Paint with it to take paint away.
- **`+`** makes a new material: **New color**, **New from a picture…** (a PNG or JPEG), or **From Library…**. You can type its name right away.

Below it, in a box of its own, is **Edit**, for the material you chose:

- Its **name**, and buttons to duplicate it, save it to the Library, and delete it. **Duplicate** copies everything, the picture included, and the copy is a material of its own.
- Its **color**; or, for a material with a picture, the size of one tile, **Replace image…**, **Remove image**, and **Colorize**, which tints the picture. A bare number is meters, and a length with a unit, such as `600mm` or `2'`, is read as typed. The chain keeps the picture's proportions.
- **Presets**, **Opacity**, **Metallic**, and **Reflection**, described below.

Only what has an effect on this material is there. Every button says what it does when you rest the pointer on it.

## Presets

The **Presets** row sets a material's Opacity, Metallic, and Reflection in one click. Select a swatch, then click a preset:

| Preset | Opacity | Metallic | Reflection |
|---|---|---|---|
| **Mirror** | 100% | 100% | 100% |
| **Glass** | 25% | 0% | 100% |
| **Water** | 70% | 50% | 95% |
| **Polished metal** | 100% | 100% | 75% |
| **Matte** | 100% | 0% | 0% |

A preset changes those three values and nothing else, so the material keeps its name, color, and texture. The sliders move to the new values, and you can drag any of them afterward. A click is one undo step, listed as "Edit material". Clicking a preset the material already matches does nothing.

Matte is the plain setting: it takes the shine off a material and makes it fully opaque.

## Metallic and reflection

Select a swatch and drag **Metallic** or **Reflection**, each from 0% to 100%. Metallic moves the surface from paint toward metal. Reflection runs from matte at 0% to a mirror at 100%. A plain material has both at 0%. Each change is one undo step. Files and other programs store the opposite of Reflection, called roughness: 75% reflection is a roughness of 0.25.

With **View ▸ Realistic Materials** on, every material that isn't plain reflects its surroundings. A polished surface shows them sharply and a rougher one blurs them.

- **Flat faces are mirrors.** A mirror on the wall, a polished floor, or a pane of glass shows the model in front of it. A mirror seen in another mirror shows it too.
- **Round things**, such as a chrome tube or a copper pot, reflect what is around them, seen from their middle. Move something nearby, and the reflection follows a moment after you let go.
- **Where there is no model**, a flat mirror shows the ground and the sky of the view. Round things show a plain studio there: a bright ceiling, gray walls with upright light strips, and a dark floor.

[Reflections](/learn/viewing/#reflections) says how to set what this may cost on a slower computer.

A see-through material keeps its whole reflection: Glass at 25% opacity reflects as brightly as it would at 100%, and a bright reflection covers part of what is behind it. Plain materials and unpainted faces look the same with the setting on or off, including a material made see-through with the Opacity slider alone.

With Realistic Materials off, the sliders and presets still set the same values, and Hew draws them with a highlight and no reflection. [Controlling what you see](/learn/viewing/#controlling-what-you-see) covers the setting.

A SketchUp file's metallic, roughness, normal, and occlusion maps open with the file. Hew draws the normal map. It keeps the other three and saves them back, but draws the material from its Metallic and Reflection values alone. Saving as SketchUp 2027 writes all of it back. SketchUp 2026 leaves out occlusion maps, SketchUp 2025 leaves out a few more attributes, and SketchUp 2024 and older keep the material's color and texture but not its metallic and roughness values or its maps. The save notice says what was left out.

## Renaming and deleting a material

Type in the name field under **Edit** and press `Enter`, or `Esc` to back out. A double-click on a tile goes straight to it.

Click the trash can under **Edit** to delete the material. A material nothing is using disappears immediately. One that the model wears asks first. Check **Replace it with** and choose another material, and every face, object, and component copy that wore the old one takes the new one. Without the check they go back to unpainted. Either way it is one undo step. A material on something locked can't be deleted, and the question says so.

Not sure what's actually in use? **Purge Unused…** in the title of the Materials section removes the materials nothing in the model wears. It lists them first.

A component you no longer place still counts as wearing its materials. To clear out both, use **Purge Unused…** in the title of the [Components section](/learn/groups-and-components/#components-panel) or in the File menu. It removes every material (and component definition) nothing references in one step, after showing you what it would remove. Materials that only things you have deleted wore go too; Undo brings them back.

## Opacity

Every material has an opacity, from fully opaque (100%) down to fully transparent (0%) — 255 shades either way. Select the swatch you want to change, then drag the **Opacity** slider under **Edit**. The percentage next to it tracks where you are.

![The Materials panel with the Slate swatch selected and its Opacity slider dragged down to 67%, visibly lightening the slate base object in the viewport](/docs/materials-opacity.webp)

The change applies to every face and object currently painted with that material, updates the viewport immediately, and is undoable like any other edit.

## Painting

Click the swatch you want — that makes it the current material and switches you to the **Paint** tool automatically (you can also pick Paint yourself with `B`). Then:

- **Click something** to paint all of it: a solid, every solid and component copy in a group, or a component copy. It is what a click with the Select tool would pick. Faces painted one by one before take the new material too.
- **To paint a single face**, open the solid first with a double-click. Each click then paints the face under it, and `⌘`/`Ctrl`-click paints the whole solid.
- **`⌘`/`Ctrl`-click** in a group paints only the one solid or copy under the pointer.

To use a material that's already on the model, take the **Eyedropper** (`I`) and click a face. Its material becomes the current one, and you're back in Paint to put it somewhere else. Beside the pointer you see the name of the material you'd pick up.

What a click will paint lights up under the pointer. To un-paint, select the **Default** swatch and paint again.

## Sampling a material already in the model

Hold `Alt` and click any face to pick up the material it's actually wearing — its own, or the object's base if it has never been painted individually. That material becomes current, and the Materials panel scrolls to its swatch so you can see what you picked up.

## Replacing a material everywhere

`Shift`-click a face to replace its material **everywhere in the document** with the current one, in a single undoable step. It's the fast way to change your mind about a color you've already used on fifty faces.

`⌘`/`Ctrl`+`Shift`-click confines the same replacement to the object you clicked. If that object is a linked copy, the replacement lands on every copy and Hew says "Painted all 4 copies". Click a copy from outside, without opening it, and when the copy is a single object with no paint the message offers **Only this one**, which colors that copy and leaves the others as they were. In every other case it offers **Undo**.

## Positioning a texture

A texture lands on a face at its real size. On walls and slopes the top of the picture points up, and on level faces it points along the green axis. It moves and turns with its object. To place it exactly, choose **Position Texture** (Tools menu, or search it in the palette) and click a textured face. Three pins appear at the corners of one texture tile, right where you clicked, with the tile outlined between them:

- **Red** sits at the tile corner nearest your click. Drag it to put that corner exactly where you want — it follows the cursor and snaps to endpoints, midpoints, and the rest of the usual inference points. Dragging anywhere else on the face slides the texture too.
- **Green** is the next corner along the tile's width. Drag it to rotate and scale the texture around the red pin; the corner stays under your cursor, so the tile edge points where you point.
- **Blue** is the next corner up the tile's height. Drag it to shear, for a texture that needs to lean with a slanted surface. Red and green stay put, which is what makes it a shear rather than a rotation.

A dashed rectangle marks where the tile would sit at its natural size — that outline **is** 1× scale, at whatever angle the texture currently leans. The measurement box reads the same thing as numbers, `×1.00  0.0°`: scale relative to the material's natural size, and the angle measured from the face's own axes. Both are absolute — they describe where the texture *is*, not how far some drag has traveled.

`Enter` commits the whole session as one undo step; `Esc` puts it back exactly where you started. If the model changes some other way while the pins are up (an undo, for example), the session ends. The pins go away, and a note beside the cursor reads "Position Texture ended because the model changed. Click the face to start again."

You can type instead of dragging, any time the pins are up — no need to hold anything:

- a plain number is the absolute **angle** — `45` puts the texture at 45°, whatever it was before
- a number ending in `x` is the absolute **scale** — `2x` means twice natural size, `1x` means exactly natural
- `Tab` flips what a bare number means; a first `Enter` applies the value, a second commits
- click the blue pin first and the same forms set the tile's skew angle and height scale instead
- while dragging the red pin, a plain number is a **distance** in your document's units

Positioning works inside components too, but you have to be editing the component first — double-click into it, then position. That's deliberate: a texture on a definition's face belongs to every instance of it, so changing one changes them all, and it's better to see which one you're editing.

## Face paint vs. object base material

Every object has an optional **base material** — the color its faces show when they haven't been painted individually. Individually painted faces override the base. The base is why painted models stay painted as you keep working: when an operation creates new faces (pulling a boss out of a painted box, slicing, booleans), the new faces inherit the object's base material instead of reverting to gray.

Set the base material with `⌘`/`Ctrl`-click in the Paint tool.

## Painting a component

Click a component with the Paint tool and you paint **that copy**, not the component's faces. The copy you clicked takes the color on every face nobody has painted, and the other copies stay as they were, so the same table can stand in the room in oak and in walnut. `⌘`/`Ctrl`-click does the same thing. While the pointer is over a component, its outline lights up to show which copy a click will paint.

Faces that were painted one by one, and objects with a base material, keep their own color in every copy. To paint those, edit the component: double-click into it, then click a face. That face changes in every copy, including the ones you colored from outside, because a face's own paint always wins. The first few times, Hew says "Painted all 4 copies" and offers **Undo**.

A component inside another component follows the closest copy that has a color. Paint the inner one and it keeps its color whatever the outer one is painted.

`Alt`-click on a painted copy picks up the copy's color. Exploding a painted copy keeps its look: the pieces it turns into take the copy's color wherever they had none. A material used only by a painted copy counts as in use, so **Purge Unused** leaves it alone.

## Materials survive modeling

Painted faces keep their materials through splitting, push/pull, slicing, and boolean operations — material assignments follow the surviving geometry. Painting is undoable like any other edit.

## Materials and export

glTF/GLB export carries your colors, embedded textures, opacity, and metallic and roughness values with the model, so a Mirror or Glass material looks the part in another viewer. USDZ carries the same values without textures. Use it when the receiving app should see materials. STL has no concept of color; it exports bare geometry. See [Import and export](/learn/import-export/).
