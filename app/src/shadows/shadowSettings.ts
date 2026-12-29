/**
 * The shadow settings of a document (HEW_FILE_FORMAT.md §4.18), as the wasm
 * boundary speaks them, and what follows from them: where the sun stands and
 * when it is up.
 */
import { clockAt, countryName, DEFAULT_PLACE, placeAt, placeName, type Place } from './places'
import { daylight, sunDirection, sunPosition, type SunPosition } from './sunPosition'

export interface ShadowSettings {
  on: boolean
  /** The date and the minute of the day on the clock at the place. */
  date: string
  minute: number
  place: string
  country: string
  latitude: number
  longitude: number
  /** Minutes east of UTC in standard time. */
  utc_offset: number
  /** The clock is an hour ahead of that. */
  daylight_saving: boolean
  /** Where north is, degrees clockwise from +Y seen from above. */
  north: number
  on_faces: boolean
  on_ground: boolean
  soft: boolean
  /** The brightness of what the sun lights and of what lies in shadow. */
  light: number
  dark: number
}

export function parseShadows(json: string | undefined): ShadowSettings | null {
  return json === undefined ? null : (JSON.parse(json) as ShadowSettings)
}

const DAY_MS = 86_400_000

/** The settings with the clock its place has on their date. A place of the
 *  person's own keeps the clock they gave it. */
function withClock(s: ShadowSettings): ShadowSettings {
  const place = placeAt(s.latitude, s.longitude)
  if (place === null) return s
  const clock = clockAt(place.zone, wallMs(s))
  return { ...s, utc_offset: clock.utcOffset, daylight_saving: clock.daylightSaving }
}

/** The shadows a document starts with when they are first turned on: a long
 *  summer afternoon, which shows a model well anywhere. */
export function firstShadows(year: number, locale: string): ShadowSettings {
  return atPlace({
    on: true, date: `${year}-06-21`, minute: 15 * 60,
    place: '', country: '', latitude: 0, longitude: 0, utc_offset: 0, daylight_saving: false,
    north: 0, on_faces: true, on_ground: true, soft: true, light: 80, dark: 45,
  }, DEFAULT_PLACE, locale)
}

export function atPlace(s: ShadowSettings, p: Place, locale: string): ShadowSettings {
  return withClock({ ...s, place: placeName(p, locale), country: countryName(p.country, locale), latitude: p.latitude, longitude: p.longitude })
}

export function atDate(s: ShadowSettings, date: string): ShadowSettings {
  return withClock({ ...s, date })
}

export function atMinute(s: ShadowSettings, minute: number): ShadowSettings {
  return withClock({ ...s, minute: Math.min(1439, Math.max(0, Math.round(minute))) })
}

// oxlint-disable-next-line lingui/no-unlocalized-strings -- a date format, not text
const midnightMs = (date: string): number => Date.parse(`${date}T00:00:00Z`)

/** The clock at the place, read as if it were UTC. */
function wallMs(s: ShadowSettings): number {
  return midnightMs(s.date) + s.minute * 60_000
}

const offsetMs = (s: ShadowSettings): number => (s.utc_offset + (s.daylight_saving ? 60 : 0)) * 60_000

export function sunOf(s: ShadowSettings): SunPosition {
  return sunPosition(wallMs(s) - offsetMs(s), s.latitude, s.longitude)
}

/** When the sun is up on the day, on the clock at the place. */
export function daylightOf(s: ShadowSettings): ReturnType<typeof daylight> {
  return daylight(midnightMs(s.date) - offsetMs(s), s.latitude, s.longitude)
}

/** Day of the year, 0 for the first of January, and back. */
export function dayOfYear(date: string): number {
  return Math.round((midnightMs(date) - Date.UTC(Number(date.slice(0, 4)), 0, 1)) / DAY_MS)
}
export function dateOfDay(year: number, day: number): string {
  return new Date(Date.UTC(year, 0, 1) + day * DAY_MS).toISOString().slice(0, 10)
}
export function daysIn(year: number): number {
  return Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS)
}

/** What the viewport needs to draw them (`viewport/sunShadows.ts`). */
export interface SunLight {
  /** The unit vector toward the sun, or null while it is below the horizon. */
  toSun: [number, number, number] | null
  onFaces: boolean
  onGround: boolean
  soft: boolean
  /** Shares of full brightness, 0 to 1. */
  light: number
  dark: number
}

/** null: no shadows, the model is lit the way it always is. */
export function sunLight(s: ShadowSettings | null): SunLight | null {
  if (s === null || !s.on) return null
  const sun = sunOf(s)
  return {
    toSun: sun.altitude > 0 ? sunDirection(sun, s.north) : null,
    onFaces: s.on_faces, onGround: s.on_ground, soft: s.soft, light: s.light / 100, dark: s.dark / 100,
  }
}
