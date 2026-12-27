/**
 * builtinPictures — the pictures of the styles that come with the app, by
 * the name a style's settings give them (`builtin:workshop`). They are
 * loaded when a style that uses one is shown.
 */

const PICTURES: Record<string, () => Promise<{ default: string }>> = {
  // Made for Hefty with an image generator.
  workbench: () => import('./pictures/workbench.webp'),
}

/** The picture `name` names, or null when it is none of the app's. */
export function builtinPicture(name: string): Promise<Blob | null> | null {
  if (!name.startsWith('builtin:')) return null
  const load = PICTURES[name.slice(8)]
  if (load === undefined) return Promise.resolve(null)
  return load().then(async ({ default: url }) => {
    const answer = await fetch(url)
    return answer.ok ? answer.blob() : null
  })
}
