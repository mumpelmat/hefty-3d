/**
 * swatchSheen — what a flat swatch shows of a material's gloss: a metal has
 * light and dark bands, a polished surface one streak of light. Without it a
 * white paint, chrome and a mirror are the same white square.
 */

/** A CSS background to lay over the swatch, or null for a matt material. */
export function swatchSheen(metallic: number, roughness: number): string | null {
  const gloss = 1 - roughness
  const light = (a: number): string => `rgba(255, 255, 255, ${(a * gloss).toFixed(2)})`
  const dark = (a: number): string => `rgba(0, 0, 0, ${(a * (0.35 + 0.65 * gloss)).toFixed(2)})`
  if (metallic >= 0.5) {
    return `linear-gradient(118deg, ${dark(0.3)} 0%, ${light(0.85)} 26%, ${dark(0.34)} 50%, ${light(0.45)} 72%, ${dark(0.4)} 100%)`
  }
  if (roughness > 0.5) return null
  const none = 'rgba(255, 255, 255, 0)'
  return `linear-gradient(122deg, ${none} 20%, ${light(0.6)} 32%, ${light(0.6)} 38%, ${none} 39%, ${none} 44%, ${light(0.35)} 45%, ${light(0.35)} 49%, ${none} 52%)`
}
