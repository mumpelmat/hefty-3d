/**
 * Where the sun stands: a pure calculation from a moment and a place, after
 * the equations of NOAA's solar calculator (Meeus, "Astronomical
 * Algorithms"). Good to about a hundredth of a degree between 1900 and 2100,
 * far finer than a shadow shows.
 */

const RAD = Math.PI / 180

export interface SunPosition {
  /** Degrees above the horizon, without the air bending the light. */
  altitude: number
  /** Degrees clockwise from north: 90 is east, 180 south. */
  azimuth: number
}

/** The altitude at which the upper edge of the sun touches the horizon, the
 *  bending of the light included: what a calendar calls sunrise. */
export const HORIZON = -0.833

/** The sun at `utcMs` (milliseconds since 1970) seen from a place, north and
 *  east positive. */
export function sunPosition(utcMs: number, latitude: number, longitude: number): SunPosition {
  const T = (utcMs / 86_400_000 + 2440587.5 - 2451545) / 36525
  const meanLongitude = 280.46646 + T * (36000.76983 + T * 0.0003032)
  const anomaly = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * RAD
  const eccentricity = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
  const center =
    Math.sin(anomaly) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * anomaly) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * anomaly) * 0.000289
  const node = (125.04 - 1934.136 * T) * RAD
  const longitudeOfSun = (meanLongitude + center - 0.00569 - 0.00478 * Math.sin(node)) * RAD
  const tilt = (23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(node)) * RAD
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitudeOfSun))

  // Sundial time against clock time, minutes.
  const y = Math.tan(tilt / 2) ** 2
  const l = meanLongitude * RAD
  const equationOfTime =
    (4 / RAD) *
    (y * Math.sin(2 * l) -
      2 * eccentricity * Math.sin(anomaly) +
      4 * eccentricity * y * Math.sin(anomaly) * Math.cos(2 * l) -
      0.5 * y * y * Math.sin(4 * l) -
      1.25 * eccentricity * eccentricity * Math.sin(2 * anomaly))
  const utcMinutes = (((utcMs / 60_000) % 1440) + 1440) % 1440
  const hourAngle = ((utcMinutes + equationOfTime + 4 * longitude) / 4 - 180) * RAD

  const lat = latitude * RAD
  const sinAltitude = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle)
  const azimuth = Math.atan2(
    -Math.cos(declination) * Math.sin(hourAngle),
    Math.sin(declination) * Math.cos(lat) - Math.cos(declination) * Math.sin(lat) * Math.cos(hourAngle),
  )
  return {
    altitude: Math.asin(Math.min(1, Math.max(-1, sinAltitude))) / RAD,
    azimuth: (azimuth / RAD + 360) % 360,
  }
}

/** The unit vector toward the sun in the model (+Z up). `north`: where north
 *  is, degrees clockwise from +Y seen from above. */
export function sunDirection(sun: SunPosition, north: number): [number, number, number] {
  const bearing = (sun.azimuth + north) * RAD
  const flat = Math.cos(sun.altitude * RAD)
  return [flat * Math.sin(bearing), flat * Math.cos(bearing), Math.sin(sun.altitude * RAD)]
}

/** When the sun is up during the day whose midnight is `midnightUtcMs`:
 *  minutes after it, or that it never sets or never rises. Around a clock far
 *  from the place's own the night may fall into the middle: then the whole
 *  day counts. */
export function daylight(midnightUtcMs: number, latitude: number, longitude: number): { rise: number; set: number } | 'day' | 'night' {
  const up = (minute: number): boolean => sunPosition(midnightUtcMs + minute * 60_000, latitude, longitude).altitude > HORIZON
  const STEP = 5
  const changes: { minute: number; rises: boolean }[] = []
  let before = up(0)
  const first = before
  for (let m = STEP; m <= 1440; m += STEP) {
    const now = up(m)
    if (now !== before) {
      let [a, b] = [m - STEP, m]
      while (b - a > 0.05) {
        const mid = (a + b) / 2
        if (up(mid) === before) a = mid
        else b = mid
      }
      changes.push({ minute: b, rises: now })
      before = now
    }
  }
  if (changes.length === 0) return first ? 'day' : 'night'
  if (first && before) return 'day'
  const sets = changes.filter((c) => !c.rises)
  return {
    rise: first ? 0 : (changes.find((c) => c.rises)?.minute ?? 0),
    set: before ? 1440 : (sets[sets.length - 1]?.minute ?? 1440),
  }
}
