/**
 * proceduralTextures — the starter materials' pictures (brick, tiles, wood,
 * planks, concrete, grass), drawn in code so they carry no third-party
 * license, and encoded as PNG without a canvas (so tests and every platform
 * get the same bytes).
 *
 * Each texture is deterministic: a seeded generator, no `Math.random`, so
 * the same build writes the same files.
 */

/** An RGB image, row-major, 3 bytes per pixel. */
export interface RgbImage {
  width: number
  height: number
  data: Uint8Array
}

// ── PNG encoding (stored deflate, filter 0) ─────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let a = 1
  let b = 0
  for (const x of bytes) {
    a = (a + x) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function u32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = new Uint8Array(4 + data.length)
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i)
  body.set(data, 4)
  const out = new Uint8Array(8 + data.length + 4)
  out.set(u32(data.length), 0)
  out.set(body, 4)
  out.set(u32(crc32(body)), 8 + data.length)
  return out
}

/** `img` as PNG bytes (8-bit RGB). */
export function encodePng(img: RgbImage): Uint8Array {
  const { width, height, data } = img
  const raw = new Uint8Array(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0
    raw.set(data.subarray(y * width * 3, (y + 1) * width * 3), y * (1 + width * 3) + 1)
  }
  // zlib stream of stored (uncompressed) deflate blocks.
  const blocks: number[] = [0x78, 0x01]
  for (let off = 0; off < raw.length || off === 0; off += 65535) {
    const len = Math.min(65535, raw.length - off)
    const final = off + len >= raw.length ? 1 : 0
    blocks.push(final, len & 0xff, len >>> 8, ~len & 0xff, (~len >>> 8) & 0xff)
    for (let i = 0; i < len; i++) blocks.push(raw[off + i])
    if (raw.length === 0) break
  }
  blocks.push(...u32(adler32(raw)))
  const ihdr = new Uint8Array([...u32(width), ...u32(height), 8, 2, 0, 0, 0])
  /* oxlint-disable lingui/no-unlocalized-strings -- PNG chunk types, not copy */
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', new Uint8Array(blocks)),
    chunk('IEND', new Uint8Array(0)),
  ]
  /* oxlint-enable lingui/no-unlocalized-strings */
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// ── Drawing helpers ─────────────────────────────────────────────────────

/** A seeded generator in [0, 1) (mulberry32). */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SIZE = 128

function image(fill: (x: number, y: number) => [number, number, number]): RgbImage {
  const data = new Uint8Array(SIZE * SIZE * 3)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [r, g, b] = fill(x, y)
      const i = (y * SIZE + x) * 3
      data[i] = clamp(r)
      data[i + 1] = clamp(g)
      data[i + 2] = clamp(b)
    }
  }
  return { width: SIZE, height: SIZE, data }
}

const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)))

/** Tileable value noise on a `cells`-wide lattice, in [0, 1). */
function valueNoise(seed: number, cells: number): (x: number, y: number) => number {
  const r = rng(seed)
  const lattice = Array.from({ length: cells * cells }, () => r())
  const at = (i: number, j: number) => lattice[((j % cells) + cells) % cells * cells + (((i % cells) + cells) % cells)]
  const smooth = (t: number) => t * t * (3 - 2 * t)
  return (x, y) => {
    const fx = (x / SIZE) * cells
    const fy = (y / SIZE) * cells
    const i = Math.floor(fx)
    const j = Math.floor(fy)
    const u = smooth(fx - i)
    const v = smooth(fy - j)
    const top = at(i, j) * (1 - u) + at(i + 1, j) * u
    const bottom = at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u
    return top * (1 - v) + bottom * v
  }
}

/** Several octaves of value noise, in [0, 1). */
function fractal(seed: number): (x: number, y: number) => number {
  const octaves = [valueNoise(seed, 4), valueNoise(seed + 1, 8), valueNoise(seed + 2, 16), valueNoise(seed + 3, 32)]
  return (x, y) => (octaves[0](x, y) * 8 + octaves[1](x, y) * 4 + octaves[2](x, y) * 2 + octaves[3](x, y)) / 15
}

// ── The textures ────────────────────────────────────────────────────────

/** Running-bond brick: 8 courses of 2 bricks; the picture covers 0.5 m. */
export function brick(): RgbImage {
  const r = rng(11)
  const shade = Array.from({ length: 32 }, () => 0.82 + r() * 0.3)
  const grain = fractal(12)
  return image((x, y) => {
    const course = Math.floor(y / 16)
    const shift = course % 2 === 0 ? 0 : 32
    const bx = (x + shift) % 64
    const by = y % 16
    const mortar = bx < 2 || by < 2
    const n = grain(x, y)
    if (mortar) return [200 + n * 20, 196 + n * 20, 186 + n * 20]
    const s = shade[course * 2 + Math.floor(((x + shift) % 128) / 64)] * (0.9 + n * 0.2)
    return [168 * s, 76 * s, 52 * s]
  })
}

/** Square ceramic tiles, 4 × 4 with grout; the picture covers 0.6 m. */
export function tiles(): RgbImage {
  const n = fractal(21)
  return image((x, y) => {
    const grout = x % 32 < 2 || y % 32 < 2
    const v = n(x, y)
    return grout ? [170 + v * 15, 170 + v * 15, 165 + v * 15] : [236 + v * 12, 236 + v * 12, 230 + v * 12]
  })
}

function woodAt(seed: number): (x: number, y: number) => number {
  const warp = fractal(seed)
  const fine = valueNoise(seed + 7, 64)
  // Grain runs along y: rings across x, warped by the noise.
  return (x, y) => {
    const t = Math.sin(((x + warp(x, y) * 40) / SIZE) * Math.PI * 2 * 6)
    return 0.75 + 0.15 * t + 0.1 * fine(x, y * 0.25)
  }
}

/** Oak-like grain running along the picture; the picture covers 0.5 m. */
export function wood(): RgbImage {
  const g = woodAt(31)
  return image((x, y) => {
    const s = g(x, y)
    return [196 * s, 150 * s, 100 * s]
  })
}

/** Floor planks (4 per picture, joints staggered); the picture covers 0.8 m. */
export function planks(): RgbImage {
  const g = woodAt(41)
  const r = rng(42)
  const tone = Array.from({ length: 8 }, () => 0.88 + r() * 0.22)
  return image((x, y) => {
    const plank = Math.floor(x / 32)
    const offset = (plank * 48) % SIZE
    const run = Math.floor(((y + offset) % SIZE) / 64)
    const seam = x % 32 === 0 || (y + offset) % 64 === 0
    if (seam) return [80, 58, 38]
    const s = g(x, y) * tone[plank * 2 + run]
    return [182 * s, 128 * s, 82 * s]
  })
}

/** Smooth concrete with pores; the picture covers 1 m. */
export function concrete(): RgbImage {
  const n = fractal(51)
  const pores = rng(52)
  const pore = Array.from({ length: SIZE * SIZE }, () => pores() < 0.012)
  return image((x, y) => {
    const v = 150 + n(x, y) * 40
    const p = pore[y * SIZE + x] ? -45 : 0
    return [v + p, v + p - 2, v + p - 6]
  })
}

/** Lawn; the picture covers 1 m. */
export function grass(): RgbImage {
  const n = fractal(61)
  const blades = valueNoise(62, 64)
  return image((x, y) => {
    const v = n(x, y) * 0.6 + blades(x, y) * 0.4
    return [60 + v * 40, 110 + v * 60, 40 + v * 25]
  })
}
