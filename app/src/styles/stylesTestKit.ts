/** A document's styles in memory: what the kernel does with them, for tests
 *  that never load it. */
import type { StylesScene } from './useStyles'

interface Stored { id: number; name: string; settings: Record<string, unknown> }

export function fakeStylesScene(): StylesScene & { list: Stored[]; active: number | null; writes: number; scenes: { style?: number | null }[] } {
  let next = 1
  const scene = {
    list: [] as Stored[],
    active: null as number | null,
    writes: 0,
    scenes: [] as { style?: number | null }[],
    view_style_json: () => undefined as string | undefined,
    scenes_json: () => JSON.stringify(scene.scenes),
    styles_json: () => JSON.stringify({ active: scene.active, styles: scene.list }),
    add_style: (name: string, json: string) => {
      scene.writes++
      const id = next++
      const taken = scene.list.some((s) => s.name === name)
      scene.list.push({ id, name: taken ? `${name} 2` : name, settings: JSON.parse(json) as Record<string, unknown> })
      return id
    },
    update_style: (id: number, name?: string | null, json?: string | null) => {
      scene.writes++
      const s = scene.list.find((x) => x.id === id)
      if (s === undefined) throw new Error('unknown style')
      if (name != null) s.name = name
      if (json != null) s.settings = JSON.parse(json) as Record<string, unknown>
    },
    remove_style: (id: number) => {
      scene.writes++
      scene.list = scene.list.filter((x) => x.id !== id)
      if (scene.active === id) scene.active = null
    },
    set_active_style: (id?: number | null) => {
      scene.writes++
      scene.active = id ?? null
    },
    add_style_image: () => 'a'.repeat(32) + '.png',
    style_image_bytes: () => undefined,
    insert_style_item: () => undefined,
    extract_style_item: () => new Uint8Array(),
  }
  return scene
}
