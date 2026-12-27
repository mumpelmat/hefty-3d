/**
 * builtinStyles — the styles that come with the app. A preset states only
 * what differs from `DEFAULT_STYLE`. Using one copies it into the document,
 * where it can be changed; the preset stays as it is, and Reset goes back to
 * it (`origin` in the settings names it).
 */
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { readStyle, type StylePatch, type StyleSettings } from './styleSettings'

export type StyleGroup = 'basic' | 'technical' | 'drawn' | 'landscape' | 'picture' | 'model'

export const STYLE_GROUPS: readonly { id: StyleGroup; label: MessageDescriptor }[] = [
  { id: 'basic', label: msg`Basic` },
  { id: 'technical', label: msg`Technical` },
  { id: 'drawn', label: msg`Hand-drawn` },
  { id: 'landscape', label: msg`Landscape` },
  { id: 'picture', label: msg`With a picture` },
  { id: 'model', label: msg`Model making` },
]

export interface BuiltinStyle {
  /** Never changes: files name it as where a style came from. */
  id: string
  name: MessageDescriptor
  group: StyleGroup
  patch: StylePatch
}

const WHITE = '#ffffff'
const PAPER = '#fbfaf6'

export const BUILTIN_STYLES: readonly BuiltinStyle[] = [
  // ----------------------------------------------------------------- basic
  { id: 'hefty-light', name: msg`Hefty light`, group: 'basic', patch: { background: { color: '#eef2f6', bottom: '#cfd8e2' } } },
  {
    id: 'hefty-dark', name: msg`Hefty dark`, group: 'basic',
    patch: { background: { color: '#2b323b', bottom: '#14181d' }, edges: { color: '#0c0e11', outline: 1.5 }, faces: { front: '#c9ced4' }, section: { color: '#ffb066' } },
  },
  {
    id: 'classic', name: msg`Classic`, group: 'basic',
    patch: {
      background: { color: WHITE }, sky: { show: true, color: '#a9c9e6', horizon: '#eef5fa' },
      ground: { show: true, color: '#b9b49c' }, edges: { color: '#000000', outline: 2.5 },
    },
  },
  { id: 'white-model', name: msg`White model`, group: 'basic', patch: { faces: { mode: 'single', front: '#fafaf8', back: '#e4e6e8' }, background: { color: '#eceff2', bottom: '#dde2e7' }, edges: { color: '#5a6068', outline: 1.5 } } },
  { id: 'clay', name: msg`Clay`, group: 'basic', patch: { faces: { mode: 'single', front: '#e6e1d9', back: '#d3ccc1' }, background: { color: '#f3f0ea', bottom: '#d8d2c8' }, edges: { show: false } } },
  { id: 'grayscale', name: msg`Grayscale`, group: 'basic', patch: { faces: { saturation: 0 }, background: { color: '#f4f4f4', bottom: '#dcdcdc' }, edges: { color: '#222222' } } },
  { id: 'hidden-line', name: msg`Hidden line`, group: 'basic', patch: { faces: { mode: 'hidden', glass: false }, background: { color: WHITE }, edges: { color: '#000000', outline: 2.5 } } },
  { id: 'outline-only', name: msg`Outline only`, group: 'basic', patch: { faces: { shade: 0.55 }, background: { color: WHITE }, edges: { show: false, color: '#111111', outline: 3 } } },
  { id: 'by-axis', name: msg`Color by axis`, group: 'basic', patch: { faces: { mode: 'axis' }, background: { color: '#f6f7f9' }, edges: { byAxis: true, width: 1.5 } } },
  { id: 'by-tag', name: msg`Color by tag`, group: 'basic', patch: { faces: { mode: 'tag' }, background: { color: '#f6f7f9' }, edges: { color: '#2a2f36' } } },

  // ------------------------------------------------------------- technical
  {
    id: 'cad-dark', name: msg`CAD dark`, group: 'technical',
    patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#1e242c' }, edges: { color: '#e6edf3', byAxis: false, outline: 1.8 }, section: { color: '#ff5f56' } },
  },
  { id: 'cad-light', name: msg`CAD light`, group: 'technical', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#fdfdfd', paper: 'dots', ink: '#d5dae0' }, edges: { color: '#0b3d91', outline: 1.8 }, section: { color: '#c62828' } } },
  { id: 'blueprint', name: msg`Blueprint`, group: 'technical', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#1f4e8c', paper: 'grid', ink: '#5f8cc6' }, edges: { color: '#eaf2ff', width: 1.4, outline: 2.6 }, section: { color: '#ffe082' } } },
  { id: 'diazo', name: msg`Old blueprint`, group: 'technical', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#e9e4f0', paper: 'paper', ink: '#b9aecf' }, edges: { color: '#4b3b8f', width: 1.3, outline: 2.4, stroke: 'ink' }, section: { color: '#4b3b8f' } } },
  { id: 'graph-paper', name: msg`Graph paper`, group: 'technical', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#fffdf7', paper: 'graph', ink: '#e59a6a' }, edges: { color: '#22303c', width: 1.4, outline: 2.4 } } },
  { id: 'site-plan', name: msg`Construction plan`, group: 'technical', patch: { faces: { mode: 'single', front: WHITE, back: '#eceff1', shade: 0.25 }, background: { color: WHITE }, edges: { color: '#000000', width: 1.2, outline: 3.2 }, section: { color: '#000000', width: 5, fill: '#4a4a4a' } } },
  { id: 'patent', name: msg`Patent drawing`, group: 'technical', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#f7f1e1', paper: 'paper', ink: '#d6caa8' }, edges: { color: '#1d1a14', width: 1.3, outline: 3, stroke: 'ink' } } },
  { id: 'shop-drawing', name: msg`Workshop drawing`, group: 'technical', patch: { faces: { mode: 'single', front: '#f3f6f8', back: '#dfe5ea', shade: 0.5 }, background: { color: '#fafbfc', paper: 'grid', ink: '#e3e8ed' }, edges: { color: '#1b2a38', width: 1.3, outline: 2.8 }, section: { color: '#c62828', width: 4 } } },
  { id: 'gray-iso', name: msg`Technical gray`, group: 'technical', patch: { faces: { mode: 'single', front: '#c4cbd2', back: '#9aa4ae' }, background: { color: '#eef1f4' }, edges: { color: '#2b333b', outline: 2 } } },
  { id: 'section-drawing', name: msg`Section drawing`, group: 'technical', patch: { faces: { saturation: 0.15, shade: 0.6 }, background: { color: WHITE }, edges: { color: '#8a9299' }, section: { color: '#111111', width: 6, fill: '#d2443a' } } },

  // ----------------------------------------------------------------- drawn
  { id: 'pencil', name: msg`Pencil`, group: 'drawn', patch: { faces: { mode: 'single', front: PAPER, back: '#ebe8df', shade: 0.35 }, background: { color: '#f8f5ec', paper: 'paper', ink: '#c9c2b0' }, edges: { color: '#3b3b3d', width: 1.7, outline: 2.5, stroke: 'pencil' } } },
  { id: 'charcoal', name: msg`Charcoal`, group: 'drawn', patch: { faces: { saturation: 0, shade: 0.8 }, background: { color: '#efe9dd', paper: 'paper', ink: '#b8ad97' }, edges: { color: '#1b1a19', width: 3.4, outline: 5, stroke: 'chalk' } } },
  { id: 'ink', name: msg`Ink`, group: 'drawn', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#fdfcf8' }, edges: { color: '#0d1321', width: 2.4, outline: 4.2, stroke: 'ink' } } },
  { id: 'fineliner', name: msg`Fineliner`, group: 'drawn', patch: { faces: { mode: 'single', front: WHITE, back: '#f0f0f0', shade: 0.15 }, background: { color: WHITE }, edges: { color: '#1c1c1c', width: 1.2, outline: 2.2, stroke: 'marker' } } },
  { id: 'marker', name: msg`Marker`, group: 'drawn', patch: { faces: { shade: 0.3 }, background: { color: '#fefefe' }, edges: { color: '#20242b', width: 3, outline: 5, stroke: 'marker' } } },
  { id: 'colored-pencil', name: msg`Colored pencil`, group: 'drawn', patch: { faces: { shade: 0.45, saturation: 0.75 }, background: { color: '#fffdf8', paper: 'canvas', ink: '#e6dfd0' }, edges: { color: '#5b4636', width: 2, outline: 2.8, stroke: 'pencil' } } },
  { id: 'coloring-book', name: msg`Coloring book`, group: 'drawn', patch: { faces: { mode: 'single', front: WHITE, back: WHITE, shade: 0, glass: false }, background: { color: WHITE }, edges: { color: '#000000', width: 4, outline: 5.5 } } },
  { id: 'chalk-green', name: msg`Chalk on a green board`, group: 'drawn', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#27483a', paper: 'board', ink: '#d3e4da' }, axes: { show: false }, grid: { show: false }, edges: { color: '#f4f4ec', width: 3, outline: 4, stroke: 'chalk' }, section: { color: '#ffd54f' } } },
  { id: 'chalk-black', name: msg`Chalk on a blackboard`, group: 'drawn', patch: { faces: { mode: 'hidden', glass: false }, background: { color: '#26282a', paper: 'board', ink: '#d6d8d8' }, axes: { show: false }, grid: { show: false }, edges: { color: '#f7f3e8', width: 3, outline: 4, stroke: 'chalk' }, section: { color: '#80deea' } } },
  { id: 'sketch-paper', name: msg`Sketch paper`, group: 'drawn', patch: { faces: { shade: 0.5, saturation: 0.5 }, background: { color: '#f1e8d2', paper: 'paper', ink: '#c8b98f' }, edges: { color: '#4a3b2a', width: 1.6, outline: 2.6, stroke: 'pencil' } } },
  { id: 'kraft', name: msg`Kraft paper`, group: 'drawn', patch: { faces: { mode: 'single', front: '#f8f4ea', back: '#e7ddc8', shade: 0.4 }, background: { color: '#c79a68', paper: 'kraft', ink: '#8f6a41' }, edges: { color: '#2c2117', width: 2.4, outline: 3.6, stroke: 'crayon' } } },
  { id: 'comic', name: msg`Comic`, group: 'drawn', patch: { faces: { shade: 0.6, saturation: 1 }, background: { color: '#ffe95c', bottom: '#ff9f43', paper: 'dots', ink: '#e8641b' }, edges: { color: '#0a0a0a', width: 2.6, outline: 6 } } },

  // ------------------------------------------------------------- landscape
  { id: 'meadow', name: msg`Grass and sky`, group: 'landscape', patch: { sky: { show: true, color: '#5f9fdc', horizon: '#dcebf5' }, ground: { show: true, color: '#6f9a45', pattern: 'grass' } } },
  { id: 'snow', name: msg`Snowy landscape`, group: 'landscape', patch: { sky: { show: true, color: '#8fa9c2', horizon: '#e9eff4' }, ground: { show: true, color: '#eef3f7', pattern: 'snow' }, edges: { color: '#27323d' } } },
  { id: 'beach', name: msg`Beach`, group: 'landscape', patch: { sky: { show: true, color: '#3f9fd8', horizon: '#d6f0f7' }, ground: { show: true, color: '#e8d3a2', pattern: 'sand' }, edges: { color: '#3a2f22' } } },
  { id: 'desert', name: msg`Desert`, group: 'landscape', patch: { sky: { show: true, color: '#6fa3c7', horizon: '#f6dfb8' }, ground: { show: true, color: '#cf8f55', pattern: 'sand' }, edges: { color: '#40230f' } } },
  { id: 'sunset', name: msg`Sunset`, group: 'landscape', patch: { sky: { show: true, color: '#3b3a6b', horizon: '#ff9a62' }, ground: { show: true, color: '#59506b', pattern: 'water' }, edges: { color: '#1b1420' } } },
  { id: 'night', name: msg`Night`, group: 'landscape', patch: { sky: { show: true, color: '#060a18', horizon: '#1c2a4a' }, ground: { show: true, color: '#111b2b', pattern: 'asphalt' }, edges: { color: '#8fb3ff', outline: 1.5 }, section: { color: '#ffd54f' } } },
  { id: 'fog', name: msg`Fog`, group: 'landscape', patch: { faces: { saturation: 0.45, shade: 0.7 }, sky: { show: true, color: '#d3d9dd', horizon: '#e4e8ea' }, ground: { show: true, color: '#c7cdd0' }, edges: { color: '#5d666d' } } },
  { id: 'city', name: msg`City gray`, group: 'landscape', patch: { sky: { show: true, color: '#a9b8c6', horizon: '#e6ebef' }, ground: { show: true, color: '#8c9196', pattern: 'asphalt' }, edges: { color: '#20252a' } } },

  // --------------------------------------------------------------- picture
  {
    id: 'timber-bench', name: msg`Timber construction`, group: 'picture',
    patch: {
      edges: { color: '#3b2412', outline: 1.8 }, axes: { show: false }, grid: { show: false }, section: { color: '#7a2d12' },
      background: {
        color: '#9a6a42',
        picture: {
          image: 'builtin:workbench', fit: 'cover', opacity: 1, match: null,
          // Fitted to the four edges of the bench top, taken as 2.4 m wide;
          // the origin is the middle of its free part.
          camera: {
            eye: [0.893, -1.8351, 0.7988], target: [0.1291, 0.001, 0.1243], up: [0, 0, 1], fovDeg: 37.002,
            aspect: 1492 / 964, roll: 0, room: [1.4, 0.8, 0.55],
          },
        },
      },
    },
  },
  // The cameras of these are printed by tools/backdrops/backdrops.py.
  {
    id: 'on-meadow', name: msg`On a meadow`, group: 'picture',
    patch: {
      edges: { color: '#1d2a18', outline: 1.8 }, axes: { show: false }, grid: { show: false },
      background: {
        color: '#6f9a4a',
        picture: {
          image: 'builtin:meadow', fit: 'cover', opacity: 1, match: null,
          camera: { eye: [-6.1031, -11.4783, 1.6], target: [-0.0232, -0.0437, 0.467], up: [0, 0, 1], fovDeg: 40, aspect: 1.5, roll: 0, room: [8, 6, 4.5] },
        },
      },
    },
  },
  {
    id: 'in-snow', name: msg`In the snow`, group: 'picture',
    patch: {
      edges: { color: '#27323d', outline: 1.8 }, axes: { show: false }, grid: { show: false },
      background: {
        color: '#d9dee6',
        picture: {
          image: 'builtin:snowfield', fit: 'cover', opacity: 1, match: null,
          camera: { eye: [-6.1031, -11.4783, 1.6], target: [-0.0232, -0.0437, 0.467], up: [0, 0, 1], fovDeg: 40, aspect: 1.5, roll: 0, room: [8, 6, 4.5] },
        },
      },
    },
  },
  {
    id: 'town-square', name: msg`Town square`, group: 'picture',
    patch: {
      edges: { color: '#2a2622', outline: 1.8 }, axes: { show: false }, grid: { show: false },
      background: {
        color: '#a39a90',
        picture: {
          image: 'builtin:square', fit: 'cover', opacity: 1, match: null,
          camera: { eye: [-4.5567, -12.2015, 1.6], target: [0.7279, -0.3319, 0.6915], up: [0, 0, 1], fovDeg: 44, aspect: 1.5, roll: 0, room: [8, 6, 4.5] },
        },
      },
    },
  },
  {
    id: 'photo-studio', name: msg`Photo studio`, group: 'picture',
    patch: {
      edges: { color: '#2b2d30', outline: 1.8 }, axes: { show: false }, grid: { show: false },
      background: {
        color: '#e2e2e3',
        picture: {
          image: 'builtin:studio', fit: 'cover', opacity: 1, match: null,
          camera: { eye: [-1.7728, -2.9081, 1.6], target: [-0.2213, 0.0098, 0.776], up: [0, 0, 1], fovDeg: 52, aspect: 1.5, roll: 0, room: [1.6, 1.2, 1.3] },
        },
      },
    },
  },
  {
    id: 'living-room', name: msg`Living room`, group: 'picture',
    patch: {
      edges: { color: '#3a2a1c', outline: 1.8 }, axes: { show: false }, grid: { show: false },
      background: {
        color: '#c9b79c',
        picture: {
          image: 'builtin:room', fit: 'cover', opacity: 1, match: null,
          camera: { eye: [-1.7501, -1.3274, 1.5], target: [-0.3649, 0.2662, 0.8945], up: [0, 0, 1], fovDeg: 58, aspect: 1.5, roll: 0, room: [1.5, 1.1, 1.7] },
        },
      },
    },
  },

  // ----------------------------------------------------------------- model
  { id: 'cardboard', name: msg`Cardboard`, group: 'model', patch: { faces: { mode: 'single', front: '#cfa674', back: '#b98f5e' }, background: { color: '#efe7da', bottom: '#d9ccb6' }, edges: { color: '#7a5a34', width: 1.4 } } },
  { id: 'balsa', name: msg`Balsa wood`, group: 'model', patch: { faces: { mode: 'single', front: '#ecd9b4', back: '#dcc396' }, background: { color: '#f5f1e8' }, ground: { show: true, color: '#a87948', pattern: 'planks' }, edges: { color: '#8b6b3f', outline: 1.4 } } },
  { id: 'neon', name: msg`Neon`, group: 'model', patch: { faces: { mode: 'single', front: '#1a1030', back: '#140b26', shade: 0.4 }, background: { color: '#0b0618', bottom: '#2a0f45', paper: 'grid', ink: '#3b1a63' }, edges: { color: '#29f3ff', width: 1.8, outline: 2.8 }, section: { color: '#ff3df2' } } },
  { id: 'folded-paper', name: msg`Folded paper`, group: 'model', patch: { faces: { mode: 'single', front: '#fbfbfb', back: '#f3b8c4' }, background: { color: '#cfe4ea', bottom: '#b5d3dc' }, edges: { color: '#c9ced2' } } },
]

const byId = new Map(BUILTIN_STYLES.map((s) => [s.id, s]))

export function builtinStyle(id: string): BuiltinStyle | null {
  return byId.get(id) ?? null
}

/** A preset with every setting filled in. */
export function builtinSettings(s: BuiltinStyle): StyleSettings {
  return readStyle(s.patch)
}
