/**
 * The figure a new model starts with, a measure for scale: a component that
 * always faces the camera, beside the origin. Settings ▸ Editing picks it.
 *
 * The files under `figures/` are built by the kernel example `start_figure`
 * from drawn figures; they carry no document id, so a model saved from one
 * gets its own.
 */
import { makeSetting } from '../settings/view'
import womanUrl from './figures/woman.hew?url'
import cardboardUrl from './figures/cardboard.hew?url'

export type StartFigure = 'woman' | 'cardboard' | 'none'

const URLS: Record<Exclude<StartFigure, 'none'>, string> = { woman: womanUrl, cardboard: cardboardUrl }

const parseFigure = (raw: unknown): StartFigure | undefined =>
  raw === 'woman' || raw === 'cardboard' || raw === 'none' ? raw : undefined

const startFigure = makeSetting<StartFigure>(
  'hew.settings.startFigure',
  'startFigure',
  // The desktop test build starts empty, as its specs expect.
  import.meta.env.VITE_HEW_TEST === '1' ? 'none' : 'woman',
  parseFigure,
  String,
)
export const getStartFigure = startFigure.get
export const setStartFigure = startFigure.set
export const subscribeStartFigure = startFigure.subscribe

/** The `.hew` bytes a new model starts from, or `null` for an empty one,
 *  which is also what a figure that cannot be read gives. */
export async function startFigureBytes(figure: StartFigure = getStartFigure()): Promise<Uint8Array | null> {
  if (figure === 'none') return null
  try {
    const response = await fetch(URLS[figure])
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
  } catch {
    return null
  }
}
