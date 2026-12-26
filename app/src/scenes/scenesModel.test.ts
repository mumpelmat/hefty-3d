import { describe, expect, it } from 'vitest'
import {
  PROP_ALL,
  PROP_CAMERA,
  PROP_SECTION,
  driftAny,
  hasProp,
  neighborScene,
  nextSceneName,
  parseDisplayJson,
  parseDriftJson,
  parseScenesJson,
  parseViewStyleJson,
  parseSecondsInput,
  sceneIndex,
  parseCameraJson,
  parseSectionPlanesJson,
  readSectionPlanes,
  sectionPlanesForScene,
} from './scenesModel'

const CAM = { projection: 'perspective', fovDeg: 45, eye: [4, -6, 3], target: [0, 0, 0], up: [0, 0, 1] }

describe('parseScenesJson', () => {
  it('parses the wasm shape, keeping absent vs null section distinct', () => {
    const json = JSON.stringify([
      { sid: 42, name: 'Assembled', description: 'All', props: PROP_ALL, camera: CAM, display: { grid: true, axes: false, guides: true }, viewStyle: { background: [255, 255, 255], sky: null, ground: [200, 200, 200], axes: false }, section: null },
      { sid: 43, name: 'Cut', props: PROP_CAMERA | PROP_SECTION, camera: CAM, section: { origin: [0, 0, 1], normal: [0, 0, 1], active: true } },
      { sid: 44, name: 'Cam only', props: PROP_CAMERA, camera: CAM },
    ])
    const entries = parseScenesJson(json)
    expect(entries.map((e) => e.name)).toEqual(['Assembled', 'Cut', 'Cam only'])
    expect(entries[0].section).toBeNull()
    expect(entries[0].display).toEqual({ grid: true, axes: false, guides: true })
    expect(entries[0].viewStyle).toEqual({ background: [255, 255, 255], sky: null, ground: [200, 200, 200], axes: false })
    expect(entries[1].viewStyle).toBeUndefined()
    expect(entries[0].description).toBe('All')
    expect(entries[1].section).toEqual({ origin: [0, 0, 1], normal: [0, 0, 1], active: true })
    expect(entries[1].description).toBe('')
    expect('section' in entries[2]).toBe(false)
    expect(hasProp(entries[2], 'camera')).toBe(true)
    expect(hasProp(entries[2], 'section')).toBe(false)
  })

  it('drops malformed entries and tolerates garbage', () => {
    expect(parseScenesJson('nope')).toEqual([])
    expect(parseScenesJson('{}')).toEqual([])
    const entries = parseScenesJson(JSON.stringify([{ sid: 'x' }, { sid: 1, name: 'ok', props: 0, camera: { projection: 'iso' } }]))
    expect(entries).toHaveLength(1)
    expect(entries[0].camera).toBeUndefined()
  })
})

describe('parseDriftJson / driftAny', () => {
  it('reads the flags and stale count', () => {
    const d = parseDriftJson('{"camera":true,"hiddenNodes":false,"hiddenTags":false,"section":false,"display":false,"staleRefs":2}')
    expect(d).toEqual({ camera: true, hiddenNodes: false, hiddenTags: false, section: false, display: false, staleRefs: 2 })
    expect(driftAny(d)).toBe(true)
    expect(driftAny(parseDriftJson('{"staleRefs":0}'))).toBe(false)
    expect(driftAny(parseDriftJson('{"staleRefs":1}'))).toBe(true)
    expect(driftAny(null)).toBe(false)
    expect(parseDriftJson('[')).toBeNull()
  })
})

describe('ordering helpers', () => {
  const entries = parseScenesJson(
    JSON.stringify([
      { sid: 1, name: 'A', props: 0 },
      { sid: 2, name: 'B', props: 0 },
      { sid: 3, name: 'C', props: 0 },
    ]),
  )
  it('neighborScene wraps and handles no active', () => {
    expect(neighborScene(entries, 1, 1)?.sid).toBe(2)
    expect(neighborScene(entries, 3, 1)?.sid).toBe(1)
    expect(neighborScene(entries, 1, -1)?.sid).toBe(3)
    expect(neighborScene(entries, null, 1)?.sid).toBe(1)
    expect(neighborScene(entries, null, -1)?.sid).toBe(3)
    expect(neighborScene(entries, 99, 1)?.sid).toBe(1)
    expect(neighborScene([], null, 1)).toBeNull()
  })
  it('sceneIndex and nextSceneName', () => {
    expect(sceneIndex(entries, 2)).toBe(1)
    expect(sceneIndex(entries, 9)).toBe(-1)
    expect(nextSceneName(entries)).toBe('Scene 1')
    const named = parseScenesJson(JSON.stringify([{ sid: 1, name: 'Scene 1', props: 0 }, { sid: 2, name: 'Scene 3', props: 0 }]))
    expect(nextSceneName(named)).toBe('Scene 2')
  })
})

describe('scene timings', () => {
  it('parses transitionS / delayS, null for absent, null or invalid', () => {
    const [a, b, c] = parseScenesJson(
      JSON.stringify([
        { sid: 1, name: 'A', props: 0, transitionS: 1.5, delayS: 0 },
        { sid: 2, name: 'B', props: 0, transitionS: null },
        { sid: 3, name: 'C', props: 0, transitionS: -2, delayS: 'x' },
      ]),
    )
    expect([a.transitionS, a.delayS]).toEqual([1.5, 0])
    expect([b.transitionS, b.delayS]).toEqual([null, null])
    expect([c.transitionS, c.delayS]).toEqual([null, null])
  })

  it('parseSecondsInput: blank clears, a non-negative number sets, the rest is invalid', () => {
    expect(parseSecondsInput('')).toBeNull()
    expect(parseSecondsInput('  ')).toBeNull()
    expect(parseSecondsInput('2.5')).toBe(2.5)
    expect(parseSecondsInput('0')).toBe(0)
    expect(parseSecondsInput('-1')).toBeUndefined()
    expect(parseSecondsInput('abc')).toBeUndefined()
    expect(parseSecondsInput('Infinity')).toBeUndefined()
  })
})

describe('parseViewStyleJson', () => {
  const base = { background: [1, 2, 3], sky: null, ground: null, axes: true }

  it('reads the backdrop alone, as before', () => {
    expect(parseViewStyleJson(base)).toEqual(base)
  })

  it('keeps the section and guide settings a document sets, and drops malformed ones', () => {
    const style = parseViewStyleJson({
      ...base,
      sectionCutColor: [200, 0, 10],
      sectionCutWidth: 5,
      sectionFill: true,
      sectionFillColor: [1, 1, 1],
      activeSectionColor: [0, 200, 0],
      guidesColor: [0, 0, 255],
      guidesHidden: false,
    })
    expect(style).toMatchObject({
      sectionCutColor: [200, 0, 10],
      sectionCutWidth: 5,
      sectionFill: true,
      sectionFillColor: [1, 1, 1],
      activeSectionColor: [0, 200, 0],
      guidesColor: [0, 0, 255],
      guidesHidden: false,
    })
    const bad = parseViewStyleJson({ ...base, sectionCutColor: [300, 0, 0], sectionCutWidth: -1, guidesHidden: 'yes' })
    expect(bad).toEqual(base)
  })
})

describe('parseCameraJson aspectRatio', () => {
  const cam = { projection: 'perspective', fovDeg: 48.46, eye: [0, 0, 1], target: [1, 0, 1], up: [0, 0, 1] }
  it('keeps a positive ratio and drops a missing or bad one', () => {
    expect(parseCameraJson({ ...cam, aspectRatio: 2 })?.aspectRatio).toBe(2)
    expect(parseCameraJson(cam)?.aspectRatio).toBeUndefined()
    expect(parseCameraJson({ ...cam, aspectRatio: 0 })?.aspectRatio).toBeUndefined()
    expect(parseCameraJson({ ...cam, aspectRatio: 'x' })?.aspectRatio).toBeUndefined()
  })
})

describe('parseDisplayJson', () => {
  it('reads the three toggles alone, as a Scene captured before the render mode was kept', () => {
    expect(parseDisplayJson({ grid: true, axes: false, guides: true })).toEqual({ grid: true, axes: false, guides: true })
  })

  it('reads the render mode and the tangent edges when the Scene captured them', () => {
    expect(parseDisplayJson({ grid: true, axes: true, guides: false, render_mode: 'xray', tangent_edges: true })).toEqual({
      grid: true,
      axes: true,
      guides: false,
      render_mode: 'xray',
      tangent_edges: true,
    })
  })

  it('reads the clay view a Scene shows', () => {
    for (const clay of ['all', 'opaque_only'] as const) {
      expect(parseDisplayJson({ grid: true, axes: true, guides: true, clay })).toEqual({ grid: true, axes: true, guides: true, clay })
    }
  })

  it('leaves out a render mode, tangent edges or clay view it cannot read', () => {
    expect(parseDisplayJson({ grid: true, axes: true, guides: true, render_mode: 'sepia', tangent_edges: 'yes', clay: 'mud' })).toEqual({
      grid: true,
      axes: true,
      guides: true,
    })
  })
})

describe('section planes', () => {
  const A = { id: 1, name: 'Section Plane 1', origin: [0, 0, 1], normal: [0, 0, 1], active: true }
  const B = { id: 2, name: 'Section Plane 2', origin: [1, 0, 0], normal: [1, 0, 0], active: false }

  it('parses the kernel list and drops malformed entries', () => {
    expect(parseSectionPlanesJson([A, { ...B, id: 'x' }, { ...B, name: 3 }, B])).toEqual([A, B])
    expect(parseSectionPlanesJson({})).toEqual([])
  })

  it('reads the list from the kernel, empty when the read fails', () => {
    expect(readSectionPlanes({ section_planes_json: () => JSON.stringify([A, B]) })).toEqual([A, B])
    expect(readSectionPlanes({ section_planes_json: () => 'not json' })).toEqual([])
  })

  it('reads the planes a Scene turns on', () => {
    const scenes = parseScenesJson(JSON.stringify([{ sid: 1, name: 'S', props: PROP_SECTION, sectionPlanes: [2] }]))
    expect(scenes[0].sectionPlanes).toEqual([2])
    expect(parseScenesJson(JSON.stringify([{ sid: 1, name: 'S', props: PROP_SECTION }]))[0].sectionPlanes).toBeUndefined()
  })

  it('works out a Scene\'s planes without the kernel: its list turns planes on, several at once', () => {
    const planes = parseSectionPlanesJson([A, B])
    expect(sectionPlanesForScene(planes, [1, 2], null).map((p) => p.active)).toEqual([true, true])
    expect(sectionPlanesForScene(planes, [], null).map((p) => p.active)).toEqual([false, false])
    // A Scene without a list shows its one plane by value.
    const one = { origin: [0, 0, 2] as [number, number, number], normal: [0, 0, 1] as [number, number, number], active: true }
    expect(sectionPlanesForScene(planes, undefined, one)).toEqual([one])
    expect(sectionPlanesForScene(planes, undefined, null)).toEqual([])
  })
})
