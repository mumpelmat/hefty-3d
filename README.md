<p align="center">
  <img src="brand/png/hefty-banner-1200.jpg" alt="Hefty" width="600">
</p>

> [!IMPORTANT]
> **Hefty is an unofficial fork of Hew, version 1.7.3, maintained by Mattes
> Buskies / NoFog Studio
> ([github.com/mumpelmat/hefty-3d](https://github.com/mumpelmat/hefty-3d)).**
> Hew is created by Kurt Granroth and its contributors; the original project
> lives at [github.com/hew3d/hew](https://github.com/hew3d/hew) and
> [hew3d.com](https://hew3d.com). This fork adds its own changes, listed under
> [Changes in this fork](#changes-in-this-fork). It is not the official Hew
> and is not endorsed or supported by the Hew project. Please report problems
> with this fork here, not upstream. The links to hew3d.com below lead to the
> original Hew, without these changes.

<p align="center">
  The free, open-source, cross-platform 3D modeler for people who learned
  on SketchUp — the same draw-and-push/pull way of working, rebuilt on
  watertight solid objects. Native on macOS, Windows, and Linux, and the
  same app in your browser.
</p>

<p align="center">
  <a href="https://github.com/mumpelmat/hefty-3d/releases">Download Hefty</a> ·
  <a href="https://app.hew3d.com">Run in the browser</a> ·
  <a href="https://hew3d.com/learn">User guide</a> ·
  <a href="https://hew3d.com">hew3d.com</a>
</p>

<p align="center">
  <picture>
    <source type="image/webp" srcset="https://media.hew3d.com/reel/readme-6b25ffa5f2.webp">
    <img src="https://media.hew3d.com/reel/readme-1a8f02de57.gif"
         alt="Hew drawing a rectangle and pulling it into a solid, then the app's tool rail and panels appearing around it; carving a recess and a hole into a block; a trestle table switching between saved scenes, its parts listed in the Outliner, and a tag hidden and shown; orbiting a finished desk set; and a lap around a whole-house framing model"
         width="720">
  </picture>
</p>

---

**Opens and saves every version of SketchUp, from SketchUp 3 through
SketchUp 2027.** A `.skp` file of any version (3 to 8 and 2013 to 2027)
opens as a Hew document and saves back as its own version, and Save As
writes any of them, through the clean-room
[Skpwright](https://github.com/hew3d/skpwright) reader and writer.

Hew keeps the interaction model that made SketchUp approachable — draw on faces,
push/pull, pervasive inference snapping, even the same key bindings — and puts
it on top of a stricter foundation:

- **Extruding a closed profile creates a discrete Object.** Objects are
  watertight solids by construction and never weld together implicitly.
- **Combining Objects is always explicit** — a boolean union or merge you
  ask for, never a side effect of geometry touching.
- **Inside an Object, sticky geometry applies**: drawing an edge across a
  face splits it, closed coplanar loops become faces, faces push/pull.
- **No silent repair.** Operations that would produce invalid topology fail
  with a typed error instead of quietly "fixing" your model.
- **An open native format.** `.hew` files are a documented zip container —
  JSON manifest plus binary geometry buffers. See
  [docs/dev/HEW_FILE_FORMAT.md](docs/dev/HEW_FILE_FORMAT.md).

## Get Hefty

Native desktop apps of Hefty for macOS, Windows, and Linux are on this
fork's [releases page](https://github.com/mumpelmat/hefty-3d/releases); the
macOS and Windows apps and the Linux AppImage, .deb, and .rpm install
updates from there themselves. The original Hew, without this fork's
changes, is at [hew3d.com/download](https://hew3d.com/download) and runs in
the browser at [app.hew3d.com](https://app.hew3d.com).

Hefty is not signed with an Apple or Microsoft certificate yet, so your
system asks once before it runs it:

- **macOS:** Drag Hefty to Applications and open it. macOS blocks it. Close
  the message, go to **System Settings → Privacy & Security**, scroll down,
  and click **Open Anyway**. After that, Hefty opens as usual.
- **Windows:** If SmartScreen warns, choose **More info**, then **Run
  anyway**.

See [docs/ROADMAP.md](docs/ROADMAP.md) for what's shipped and what's
planned.

## Highlights

- Drawing tools (line, rectangle, circle, arc) with on-face sketching,
  guides, and a measurements box that accepts typed, unit-aware input
- Push/pull with a live swept-solid preview; move, rotate (arbitrary axis),
  and scale with inference locking
- Boolean union, subtract, and intersect between solids
- Materials with texturing, per-face painting, and translucency
- Tags, an object tree, and per-Object solid/watertight reporting
- SketchUp 2017 keyboard shortcuts
- Open and save SketchUp `.skp` files of every version, from SketchUp 3
  through 2027, as documents: a file opens and saves back as its own
  version, with names, hierarchy, materials, tags, guides, and scenes
  carried both ways; Save As writes any version, picked from one list; Model Health and Make Solid
  show and close what an imported model has that isn't solid
- Import: COLLADA `.dae`, glTF, STL, and `.skp` into an open document
- Export: SketchUp `.skp` (any version, 3 through 2027), glTF, STL, 3MF, USDZ, SVG line drawings — see
  [docs/INTEROP.md](docs/INTEROP.md)
- Print to paper or PDF: what you see, or a drawing at an exact scale
  tiled across sheets with trim marks and a scale bar, as a bitmap or as
  vector line art; headless too
- Autosave and crash recovery, structured debug logging, and deterministic
  session record/replay ([docs/dev/DIAGNOSTICS.md](docs/dev/DIAGNOSTICS.md))

## Architecture in one paragraph

The geometry kernel — half-edge meshes, Objects, booleans, undo,
serialization — is pure Rust with no UI, I/O, or network dependencies,
compiled to WebAssembly and run inside the webview on every platform,
desktop included. The UI is a single TypeScript + React codebase rendering
through three.js on a WebGL2 baseline. The desktop shell is Tauri; the web
shell is a static build of the same app. The full picture, including the
data model and the reasoning behind these choices, is in
[docs/agents/ARCHITECTURE.md](docs/agents/ARCHITECTURE.md).

## Building from source

Prerequisites: Rust (version pinned by `rust-toolchain.toml`), `wasm-pack`,
Node.js with `pnpm`, and for the desktop shell the
[Tauri platform prerequisites](https://tauri.app/start/prerequisites/).

```sh
# Check what your change reaches
scripts/verify.sh --changed

# Run the app in a browser
pnpm --dir app dev

# Run the desktop shell
pnpm --dir shells/tauri dev
```

Both `dev` and `build` compile the Rust kernel to WASM automatically,
rebuilding only when the kernel sources change. They need `wasm-pack` on
your `PATH`; `scripts/install-wasm-pack.sh` installs the pinned version.
The first build takes several minutes.

## Documentation

The `docs/` tree is organized by audience: the top level is for users,
`docs/dev/` for people working on Hew or its formats, and `docs/agents/`
holds the exhaustive references AI agents work from.

**For users:**

| Document | What it covers |
| --- | --- |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What works now and where Hew is going |
| [docs/INTEROP.md](docs/INTEROP.md) | Import/export formats and their limits |
| [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) | Running your own Hew web app and relay |
| [docs/MATERIALS_COOKBOOK.md](docs/MATERIALS_COOKBOOK.md) | Making tiles, wood, metal, and concrete for the Library, by yourself or with an AI |
| [docs/API_GUIDE.md](docs/API_GUIDE.md) | Driving Hew from a program or an AI agent — start here |
| [docs/API_REFERENCE.gen.md](docs/API_REFERENCE.gen.md) | Every API command: parameters, results, refusals |

**For developers:**

| Document | What it covers |
| --- | --- |
| [docs/dev/DEVELOPMENT.md](docs/dev/DEVELOPMENT.md) | Contributor guide: setup, rules, testing |
| [docs/dev/ARCHITECTURE.md](docs/dev/ARCHITECTURE.md) | Architecture orientation: data model, crates, invariants |
| [docs/dev/HEW_FILE_FORMAT.md](docs/dev/HEW_FILE_FORMAT.md) | The open `.hew` file format specification |
| [docs/dev/DIAGNOSTICS.md](docs/dev/DIAGNOSTICS.md) | Debug logs, session recording, bug reports |
| [docs/dev/BRAND.md](docs/dev/BRAND.md) | The mark, wordmark, and color system |

**For AI agents** (exhaustive references; code cites them by section):

| Document | What it covers |
| --- | --- |
| [docs/agents/ARCHITECTURE.md](docs/agents/ARCHITECTURE.md) | Data model, kernel design, crate topology — in full |
| [docs/agents/HEW_API.md](docs/agents/HEW_API.md) | The API protocol specification |
| [docs/agents/ROADMAP.md](docs/agents/ROADMAP.md) | The detailed feature inventory behind the roadmap |

## Changes in this fork

This fork branches from upstream Hew at commit `30bb5310`, after Hew 1.5.2.
Version 1.7.3 of the fork carries the following changes, made by Mattes
Buskies in December 2026. [CHANGELOG.md](CHANGELOG.md) lists them one by one,
and the Git history after that commit records each.

**Editing like SketchUp**
- Inside an object open for editing, Move takes its corners, edges and whole
  faces. The faces around them fold where needed and the object stays a
  watertight solid; a move that would make it pass through itself shows red
  before the click.
- Move picks up a drawn corner with nothing selected and its lines follow.
  Moving or rotating a selected line keeps its length and stretches the lines
  meeting it, so a closed shape stays closed.
- Objects and groups keep their own axes. Inside an open part, arrow locks,
  axis snapping and drawing planes follow that part's axes, so a rotated box
  is edited along its own lengths. The Drawing Axes tool sets a part's axes,
  and they are saved with the part.
- Reference edge: resting on an edge for one second during Move, Copy,
  Rotate or a drawing tool makes it the reference. The gesture then snaps
  parallel to it, and a drawing tool also square to it. In Move, Shift locks
  the direction. The reference goes away when the gesture ends.
- The label at the pointer names what a click takes: face, line, corner,
  object, group or component. A selected face carries a light tint, and Escape
  clears the selection before it steps out of a group.
- A double-click on a line takes the lines at its ends along. Inside an open
  solid its edges and faces can be selected.
- A dragged corner lines up with the other corners on its plane.
- A typed rectangle size reads as it is meant: `4.3 m × 5.3 m`.
- Object > Reverse Faces turns an open object's surfaces over.
- View > Isolate While Editing hides the other solids while a part is open
  for editing.

**Section planes**
- A model holds any number of section planes, and several cut at once.
- Planes are selected, moved, rotated, copied and deleted like anything else,
  each as an undo step. Object Info names a plane, and a double-click turns
  its cut on or off.
- The corners of a plane's frame are snap points, so a plane can be set
  exactly on the model.
- View > Section Planes hides the frames and leaves every cut as it is.
- Scenes name the planes they turn on.

**Display**
- View > Ambient Occlusion shades corners and creases softly, in pictures and
  Scene thumbnails too.
- View > Display Bar shows a strip with the display options and the
  projection.
- View > Shadows lights the model with the sun for a date, a time and a place
  you choose, in prints and exported images too. Scenes and SketchUp files
  keep them.
- A component can always face the camera, as flat people and trees do.
- View > Clay Model shows every face in one matt light tone. See-through
  materials stay as they are, or turn into clay too.
- Copy and paste work between running instances, browser tabs, and the app
  and the browser.
- Styles draw the model as a blueprint, a pencil sketch, a chalk drawing, a
  landscape and more: face colors, lines, background, sky and ground,
  watermarks and filled section cuts. 50 come with the app. Six of them stand
  the model in a picture, such as a workbench or a meadow, in the right
  perspective, and a photo of your own can be lined up the same way.
- Metal, glass and polished materials reflect the model around them.
- Scenes also keep the render mode, tangent edges, the clay view and the
  style.
- The Export dialog writes PNG and JPEG images, optionally one per Scene.
- Tool previews keep their contours.

**Materials and Library**
- The Eyedropper picks a material up from a face to paint with it.
- Materials can be recolored, colorized and given a new picture or tile size.
- Textures stand upright on walls and move, turn and mirror with their solid.
- The material palette reaches the Library, which comes with 100
  materials (wood, brick, tiles, marble, metals, lacquer, glass, fabric and
  more, matt or reflecting) and 50 styles.
- The Library's "Browse the catalog" reads the Hefty catalog,
  [mumpelmat/hefty-catalog](https://github.com/mumpelmat/hefty-catalog),
  which lists the sources Hefty offers ready to add.
- A standard library of models, components, materials and styles loads by
  itself and stays up to date. It can be turned off.
- Purge Unused also removes unused materials.
- [docs/MATERIALS_COOKBOOK.md](docs/MATERIALS_COOKBOOK.md) shows how to make
  materials for the Library, by hand or with an AI assistant.

**Interface**
- A new model starts with a figure for scale.
- The tool rail and the display bar have icons in three colors, in two sizes.
- A section of the side tray is as tall as its content, and Object Info sets
  short values side by side, so there is little left to scroll.
- One field adds a tag: pick one the model has, or type a new one.
- Larger expand, collapse and add controls in the side tray.

**Assistant**
- View > Assistant: a read-only chat with Claude about the open model, using
  the user's own API key, held in memory only.
- The desktop app can connect Hefty to Claude Desktop as an MCP server.

**Name, look and services**
- The app is called Hefty, with its own mark, app icons and the desktop
  identifier `io.github.mumpelmat.hefty`, so it installs beside Hew. The
  `.hew` file format, the plugin API and the plugin list stay Hew's. Files
  open in both; an older Hew keeps what Hefty adds to a file and shows the
  first section plane.
- Help > About Hefty, also behind the mark left of the File menu, names the
  original project and links to this fork's source.
- Hefty uses none of the Hew project's services: updates come from this
  fork's releases, Report Bug opens an issue here instead of uploading, and
  Open on Phone works with a self-hosted relay only. The one exception is
  the plugin list, which stays Hew's.

**Build**
- `scripts/build-on-github.sh` builds the macOS and Windows desktop apps on
  GitHub Actions; `scripts/build-desktop.sh` builds them on your own machine.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Note
the project's licensing wall: nothing derived from the SketchUp SDK may
enter this repository or its dependency chain. SketchUp import and export are powered
by [Skpwright](https://github.com/hew3d/skpwright), a clean-room reader and writer.

## License

Hew is licensed under the [GNU AGPL-3.0-only](LICENSE), together with the
[Hew Plugin API Exception](LICENSE-EXCEPTION) — an additional permission
that lets you write and distribute closed-source plugins, as long as they
interact with Hew solely through the documented Plugin API. The core stays
copyleft, including over network use; the plugin ecosystem is open to
commercial authors.

The brand assets in [`brand/`](brand/) (logo, mark, and icons) are
licensed separately under [CC BY 4.0](brand/LICENSE): the Hew assets
© Kurt Granroth, the Hefty assets © Mattes Buskies.

### License and origin of this fork

Hefty is based on Hew by Kurt Granroth and its contributors
([hew3d.com](https://hew3d.com), [github.com/hew3d/hew](https://github.com/hew3d/hew)).
It keeps the same licenses and every original copyright notice. The changes
listed under [Changes in this fork](#changes-in-this-fork) are released
under the same terms; the Git history records each one. Its complete source
is at [github.com/mumpelmat/hefty-3d](https://github.com/mumpelmat/hefty-3d),
and the app links to it under Help > About Hefty, as the AGPL asks of a
program people use over a network. The Hew name and mark belong to the Hew
project: the shipped app carries the Hefty mark, and the name Hew appears
only where it names the software this fork is based on, its file format or
its plugin API. Neither suggests that Hefty is official or endorsed by the
Hew project.

SketchUp is a trademark of Trimble Inc. This project is independent of
and not affiliated with Trimble in any possible way.