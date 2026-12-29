import { describe, expect, it } from 'vitest'
import { clockAt, countryName, DEFAULT_PLACE, placeAt, placeName, PLACES } from './places'
import { atDate, atMinute, atPlace, dateOfDay, dayOfYear, daylightOf, daysIn, firstShadows, sunLight, sunOf, type ShadowSettings } from './shadowSettings'
import { sunDirection, sunPosition } from './sunPosition'

const place = (name: string) => PLACES.find((p) => p.name === name)!
const at = (name: string, date: string, minute = 720): ShadowSettings =>
  atMinute(atDate(atPlace(firstShadows(2026, 'en'), place(name), 'en'), date), minute)
const clock = (h: number, m: number): number => h * 60 + m
/** Minutes of rise and set against a published table, which gives whole minutes. */
function expectDaylight(s: ShadowSettings, rise: number, set: number): void {
  const d = daylightOf(s)
  if (typeof d === 'string') throw new Error(d)
  expect(Math.abs(d.rise - rise)).toBeLessThan(2)
  expect(Math.abs(d.set - set)).toBeLessThan(2)
}

describe('the sun', () => {
  // The example of NREL's Solar Position Algorithm (NREL/TP-560-34302,
  // spa_tester.c): zenith 50.111622 with the air's bending of the light
  // (0.0163), azimuth 194.340241, sunrise 06:12:43, sunset 17:20:19.
  it('stands where the published example has it', () => {
    const sun = sunPosition(Date.UTC(2003, 9, 17, 19, 30, 30), 39.742476, -105.1786)
    expect(Math.abs(sun.altitude - (90 - 50.111622 - 0.0163))).toBeLessThan(0.02)
    expect(Math.abs(sun.azimuth - 194.340241)).toBeLessThan(0.02)
  })

  it('rises and sets when published tables say, in both hemispheres and with daylight saving', () => {
    const colorado: ShadowSettings = { ...firstShadows(2003, 'en'), latitude: 39.742476, longitude: -105.1786, utc_offset: -420, daylight_saving: false, date: '2003-10-17' }
    expectDaylight(colorado, clock(6, 12.7), clock(17, 20.3))
    expectDaylight(at('Berlin', '2025-06-16'), clock(4, 42), clock(21, 31))
    // Brisbane has no daylight saving, Adelaide has it in December.
    expectDaylight(at('Brisbane', '2025-12-21'), clock(4, 49), clock(18, 42))
    expectDaylight(at('Adelaide', '2025-12-21'), clock(5, 58), clock(20, 28))
  })

  it('is south at noon in the north and north at noon in the south', () => {
    expect(Math.abs(sunOf(at('London', '2026-03-20')).azimuth - 180)).toBeLessThan(5)
    const cape = sunOf(at('Cape Town', '2026-06-21', clock(12, 48))).azimuth
    expect(Math.min(cape, 360 - cape)).toBeLessThan(5)
  })

  it('stays up or down all day beyond the polar circle', () => {
    expect(daylightOf(at('Tromsø', '2026-06-21'))).toBe('day')
    expect(daylightOf(at('Tromsø', '2026-12-21'))).toBe('night')
    // Sets shortly after midnight: up at both ends of the day.
    expect(daylightOf(at('Reykjavik', '2026-06-21'))).toBe('day')
  })

  it('points along the model axes, and turns with north', () => {
    const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 10))
    close(sunDirection({ altitude: 0, azimuth: 0 }, 0), [0, 1, 0])
    close(sunDirection({ altitude: 0, azimuth: 90 }, 0), [1, 0, 0])
    close(sunDirection({ altitude: 90, azimuth: 0 }, 0), [0, 0, 1])
    // North toward +X: the sun in the north stands there.
    close(sunDirection({ altitude: 0, azimuth: 0 }, 90), [1, 0, 0])
  })
})

describe('places', () => {
  it('have a zone the browser knows, valid coordinates and their own spot', () => {
    for (const p of PLACES) {
      expect(() => new Intl.DateTimeFormat('en', { timeZone: p.zone })).not.toThrow()
      expect(placeAt(p.latitude, p.longitude)).toBe(p)
      expect(countryName(p.country, 'en')).not.toBe(p.country)
    }
  })

  it('stand near the meridian of their clock', () => {
    // A slip in a sign or a zone puts the sun hours off.
    for (const p of PLACES) {
      const c = clockAt(p.zone, Date.UTC(2026, 0, 15, 12))
      expect(Math.abs(c.utcOffset / 60 - p.longitude / 15), p.name).toBeLessThan(2.6)
    }
  })

  it('are named in the language of the app', () => {
    expect(placeName(place('Munich'), 'de')).toBe('München')
    expect(placeName(place('Munich'), 'ru')).toBe('Munich')
    expect(DEFAULT_PLACE.name).toBe('Mainz')
  })

  it('switch daylight saving by the date, on their own calendar', () => {
    const zone = 'Europe/Berlin'
    expect(clockAt(zone, Date.UTC(2026, 0, 1))).toEqual({ utcOffset: 60, daylightSaving: false })
    expect(clockAt(zone, Date.UTC(2026, 6, 1))).toEqual({ utcOffset: 60, daylightSaving: true })
    // The clocks go forward on 29 March 2026 at 2.
    expect(clockAt(zone, Date.UTC(2026, 2, 29, 1, 30)).daylightSaving).toBe(false)
    expect(clockAt(zone, Date.UTC(2026, 2, 29, 3, 30)).daylightSaving).toBe(true)
    expect(clockAt('Australia/Sydney', Date.UTC(2026, 0, 1))).toEqual({ utcOffset: 600, daylightSaving: true })
    expect(clockAt('Asia/Kolkata', Date.UTC(2026, 0, 1))).toEqual({ utcOffset: 330, daylightSaving: false })
    expect(clockAt('Europe/Dublin', Date.UTC(2026, 6, 1))).toEqual({ utcOffset: 0, daylightSaving: true })
  })
})

describe('settings', () => {
  it('start in Mainz on a summer afternoon with the sun up', () => {
    const s = firstShadows(2026, 'de')
    expect(s).toMatchObject({ on: true, place: 'Mainz', country: 'Deutschland', date: '2026-06-21', minute: 900, utc_offset: 60, daylight_saving: true, light: 80, dark: 45 })
    expect(sunOf(s).altitude).toBeGreaterThan(45)
  })

  it('leave the clock of a place of your own alone', () => {
    const own = { ...firstShadows(2026, 'en'), latitude: 10, longitude: 20, utc_offset: 90, daylight_saving: true }
    expect(atDate(own, '2026-01-01')).toMatchObject({ utc_offset: 90, daylight_saving: true })
  })

  it('count days across a leap year', () => {
    expect([daysIn(2024), daysIn(2026), daysIn(2100)]).toEqual([366, 365, 365])
    expect(dayOfYear('2024-12-31')).toBe(365)
    for (const d of ['2024-02-29', '2026-01-01', '2026-12-31']) expect(dateOfDay(Number(d.slice(0, 4)), dayOfYear(d))).toBe(d)
  })

  it('give no light without shadows, and no sun at night', () => {
    const s = firstShadows(2026, 'en')
    expect(sunLight(null)).toBeNull()
    expect(sunLight({ ...s, on: false })).toBeNull()
    expect(sunLight(atMinute(s, 60))).toMatchObject({ toSun: null, dark: 0.45 })
    const d = sunLight(s)!.toSun!
    expect(Math.hypot(...d)).toBeCloseTo(1, 10)
    // Afternoon: the sun is in the west and south, and high.
    expect(d[0]).toBeLessThan(0)
    expect(d[1]).toBeLessThan(0)
    expect(d[2]).toBeGreaterThan(0.7)
  })
})
