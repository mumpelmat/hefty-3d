/**
 * The places the Shadows section offers. They come with the app: it never
 * asks for the computer's own location, and needs no network for them.
 *
 * A city's clock comes from its time zone (`clockAt`), so daylight saving is
 * right for every date without asking. The zone is not stored in the file:
 * a stored place is found again by where it is (`placeOf`).
 */

export interface Place {
  /** The name in English. */
  name: string
  /** The name in German, where it is another one. */
  de?: string
  /** ISO 3166 code of the country. */
  country: string
  latitude: number
  longitude: number
  zone: string
}

/* oxlint-disable lingui/no-unlocalized-strings -- place names and zone ids are data */
type Row = [name: string, latitude: number, longitude: number, de?: string, zone?: string]
const COUNTRIES: Record<string, { zone: string; cities: Row[] }> = {
  DE: {
    zone: 'Europe/Berlin',
    cities: [
      ['Aachen', 50.78, 6.08], ['Augsburg', 48.37, 10.9], ['Berlin', 52.52, 13.41], ['Bielefeld', 52.02, 8.53], ['Bonn', 50.73, 7.1],
      ['Braunschweig', 52.27, 10.53], ['Bremen', 53.08, 8.8], ['Chemnitz', 50.83, 12.92], ['Cologne', 50.94, 6.96, 'Köln'], ['Dortmund', 51.51, 7.47],
      ['Dresden', 51.05, 13.74], ['Düsseldorf', 51.23, 6.78], ['Erfurt', 50.98, 11.03], ['Essen', 51.46, 7.01], ['Flensburg', 54.78, 9.44],
      ['Frankfurt am Main', 50.11, 8.68], ['Freiburg im Breisgau', 48.0, 7.85], ['Görlitz', 51.15, 14.99], ['Hamburg', 53.55, 9.99], ['Hanover', 52.37, 9.73, 'Hannover'],
      ['Heidelberg', 49.41, 8.69], ['Karlsruhe', 49.01, 8.4], ['Kassel', 51.31, 9.5], ['Kiel', 54.32, 10.14], ['Koblenz', 50.36, 7.59],
      ['Leipzig', 51.34, 12.37], ['Lübeck', 53.87, 10.69], ['Magdeburg', 52.13, 11.62], ['Mainz', 50.0, 8.27], ['Mannheim', 49.49, 8.47],
      ['Munich', 48.14, 11.58, 'München'], ['Münster', 51.96, 7.63], ['Nuremberg', 49.45, 11.08, 'Nürnberg'], ['Passau', 48.57, 13.46], ['Regensburg', 49.02, 12.1],
      ['Rostock', 54.09, 12.14], ['Saarbrücken', 49.23, 7.0], ['Schwerin', 53.63, 11.41], ['Stuttgart', 48.78, 9.18], ['Trier', 49.75, 6.64],
      ['Ulm', 48.4, 9.99], ['Wiesbaden', 50.08, 8.24], ['Würzburg', 49.79, 9.94],
    ],
  },
  AT: { zone: 'Europe/Vienna', cities: [['Graz', 47.07, 15.44], ['Innsbruck', 47.27, 11.39], ['Klagenfurt', 46.62, 14.31], ['Linz', 48.31, 14.29], ['Salzburg', 47.81, 13.04], ['Vienna', 48.21, 16.37, 'Wien']] },
  CH: { zone: 'Europe/Zurich', cities: [['Basel', 47.56, 7.59], ['Bern', 46.95, 7.45], ['Geneva', 46.2, 6.14, 'Genf'], ['Lugano', 46.0, 8.95], ['Zurich', 47.38, 8.54, 'Zürich']] },
  LI: { zone: 'Europe/Vaduz', cities: [['Vaduz', 47.14, 9.52]] },
  LU: { zone: 'Europe/Luxembourg', cities: [['Luxembourg', 49.61, 6.13, 'Luxemburg']] },
  BE: { zone: 'Europe/Brussels', cities: [['Antwerp', 51.22, 4.4, 'Antwerpen'], ['Brussels', 50.85, 4.35, 'Brüssel']] },
  NL: { zone: 'Europe/Amsterdam', cities: [['Amsterdam', 52.37, 4.9], ['Rotterdam', 51.92, 4.48]] },
  FR: { zone: 'Europe/Paris', cities: [['Bordeaux', 44.84, -0.58], ['Lille', 50.63, 3.06], ['Lyon', 45.76, 4.84], ['Marseille', 43.3, 5.37], ['Paris', 48.86, 2.35], ['Strasbourg', 48.57, 7.75, 'Straßburg'], ['Toulouse', 43.6, 1.44]] },
  GB: { zone: 'Europe/London', cities: [['Birmingham', 52.48, -1.9], ['Edinburgh', 55.95, -3.19], ['Glasgow', 55.86, -4.25], ['London', 51.51, -0.13], ['Manchester', 53.48, -2.24]] },
  IE: { zone: 'Europe/Dublin', cities: [['Dublin', 53.35, -6.26]] },
  DK: { zone: 'Europe/Copenhagen', cities: [['Copenhagen', 55.68, 12.57, 'Kopenhagen']] },
  NO: { zone: 'Europe/Oslo', cities: [['Bergen', 60.39, 5.32], ['Oslo', 59.91, 10.75], ['Tromsø', 69.65, 18.96]] },
  SE: { zone: 'Europe/Stockholm', cities: [['Gothenburg', 57.71, 11.97, 'Göteborg'], ['Malmö', 55.6, 13.0], ['Stockholm', 59.33, 18.07]] },
  FI: { zone: 'Europe/Helsinki', cities: [['Helsinki', 60.17, 24.94], ['Rovaniemi', 66.5, 25.73]] },
  IS: { zone: 'Atlantic/Reykjavik', cities: [['Reykjavik', 64.15, -21.94, 'Reykjavík']] },
  EE: { zone: 'Europe/Tallinn', cities: [['Tallinn', 59.44, 24.75]] },
  LV: { zone: 'Europe/Riga', cities: [['Riga', 56.95, 24.11]] },
  LT: { zone: 'Europe/Vilnius', cities: [['Vilnius', 54.69, 25.28]] },
  PL: { zone: 'Europe/Warsaw', cities: [['Gdansk', 54.35, 18.65, 'Danzig'], ['Krakow', 50.06, 19.94, 'Krakau'], ['Warsaw', 52.23, 21.01, 'Warschau'], ['Wroclaw', 51.11, 17.03, 'Breslau']] },
  CZ: { zone: 'Europe/Prague', cities: [['Brno', 49.2, 16.61, 'Brünn'], ['Prague', 50.08, 14.44, 'Prag']] },
  SK: { zone: 'Europe/Bratislava', cities: [['Bratislava', 48.15, 17.11]] },
  HU: { zone: 'Europe/Budapest', cities: [['Budapest', 47.5, 19.04]] },
  SI: { zone: 'Europe/Ljubljana', cities: [['Ljubljana', 46.06, 14.51]] },
  HR: { zone: 'Europe/Zagreb', cities: [['Split', 43.51, 16.44], ['Zagreb', 45.81, 15.98]] },
  RS: { zone: 'Europe/Belgrade', cities: [['Belgrade', 44.79, 20.45, 'Belgrad']] },
  RO: { zone: 'Europe/Bucharest', cities: [['Bucharest', 44.43, 26.1, 'Bukarest']] },
  BG: { zone: 'Europe/Sofia', cities: [['Sofia', 42.7, 23.32]] },
  GR: { zone: 'Europe/Athens', cities: [['Athens', 37.98, 23.73, 'Athen'], ['Thessaloniki', 40.64, 22.94]] },
  TR: { zone: 'Europe/Istanbul', cities: [['Ankara', 39.93, 32.86], ['Istanbul', 41.01, 28.98], ['Izmir', 38.42, 27.14]] },
  IT: { zone: 'Europe/Rome', cities: [['Bolzano', 46.5, 11.35, 'Bozen'], ['Florence', 43.77, 11.26, 'Florenz'], ['Milan', 45.46, 9.19, 'Mailand'], ['Naples', 40.85, 14.27, 'Neapel'], ['Palermo', 38.12, 13.36], ['Rome', 41.9, 12.5, 'Rom'], ['Turin', 45.07, 7.69], ['Venice', 45.44, 12.32, 'Venedig']] },
  ES: { zone: 'Europe/Madrid', cities: [['Barcelona', 41.39, 2.17], ['Las Palmas', 28.12, -15.43, undefined, 'Atlantic/Canary'], ['Madrid', 40.42, -3.7], ['Palma', 39.57, 2.65], ['Seville', 37.39, -5.98, 'Sevilla'], ['Valencia', 39.47, -0.38]] },
  PT: { zone: 'Europe/Lisbon', cities: [['Lisbon', 38.72, -9.14, 'Lissabon'], ['Porto', 41.15, -8.61]] },
  UA: { zone: 'Europe/Kiev', cities: [['Kyiv', 50.45, 30.52, 'Kiew'], ['Lviv', 49.84, 24.03, 'Lwiw']] },
  RU: { zone: 'Europe/Moscow', cities: [['Moscow', 55.76, 37.62, 'Moskau'], ['Saint Petersburg', 59.94, 30.31, 'Sankt Petersburg']] },
  EG: { zone: 'Africa/Cairo', cities: [['Cairo', 30.04, 31.24, 'Kairo']] },
  MA: { zone: 'Africa/Casablanca', cities: [['Casablanca', 33.57, -7.59]] },
  NG: { zone: 'Africa/Lagos', cities: [['Lagos', 6.52, 3.38]] },
  KE: { zone: 'Africa/Nairobi', cities: [['Nairobi', -1.29, 36.82]] },
  ZA: { zone: 'Africa/Johannesburg', cities: [['Cape Town', -33.92, 18.42, 'Kapstadt'], ['Johannesburg', -26.2, 28.05]] },
  IL: { zone: 'Asia/Jerusalem', cities: [['Tel Aviv', 32.08, 34.78]] },
  SA: { zone: 'Asia/Riyadh', cities: [['Riyadh', 24.71, 46.68, 'Riad']] },
  AE: { zone: 'Asia/Dubai', cities: [['Dubai', 25.2, 55.27]] },
  IN: { zone: 'Asia/Kolkata', cities: [['Bengaluru', 12.97, 77.59], ['Delhi', 28.61, 77.21], ['Mumbai', 19.08, 72.88]] },
  TH: { zone: 'Asia/Bangkok', cities: [['Bangkok', 13.76, 100.5]] },
  VN: { zone: 'Asia/Ho_Chi_Minh', cities: [['Hanoi', 21.03, 105.85], ['Ho Chi Minh City', 10.82, 106.63, 'Ho-Chi-Minh-Stadt']] },
  SG: { zone: 'Asia/Singapore', cities: [['Singapore', 1.35, 103.82, 'Singapur']] },
  ID: { zone: 'Asia/Jakarta', cities: [['Jakarta', -6.21, 106.85]] },
  CN: { zone: 'Asia/Shanghai', cities: [['Beijing', 39.9, 116.41, 'Peking'], ['Hong Kong', 22.32, 114.17, 'Hongkong', 'Asia/Hong_Kong'], ['Shanghai', 31.23, 121.47]] },
  TW: { zone: 'Asia/Taipei', cities: [['Taipei', 25.03, 121.57, 'Taipeh']] },
  KR: { zone: 'Asia/Seoul', cities: [['Seoul', 37.57, 126.98]] },
  JP: { zone: 'Asia/Tokyo', cities: [['Osaka', 34.69, 135.5], ['Tokyo', 35.68, 139.69, 'Tokio']] },
  AU: { zone: 'Australia/Sydney', cities: [['Adelaide', -34.93, 138.6, undefined, 'Australia/Adelaide'], ['Brisbane', -27.47, 153.03, undefined, 'Australia/Brisbane'], ['Melbourne', -37.81, 144.96, undefined, 'Australia/Melbourne'], ['Perth', -31.95, 115.86, undefined, 'Australia/Perth'], ['Sydney', -33.87, 151.21]] },
  NZ: { zone: 'Pacific/Auckland', cities: [['Auckland', -36.85, 174.76], ['Wellington', -41.29, 174.78]] },
  CA: { zone: 'America/Toronto', cities: [['Calgary', 51.05, -114.07, undefined, 'America/Edmonton'], ['Montreal', 45.5, -73.57], ['Toronto', 43.65, -79.38], ['Vancouver', 49.28, -123.12, undefined, 'America/Vancouver']] },
  US: {
    zone: 'America/New_York',
    cities: [
      ['Anchorage', 61.22, -149.9, undefined, 'America/Anchorage'], ['Atlanta', 33.75, -84.39], ['Boston', 42.36, -71.06], ['Boulder', 40.01, -105.27, undefined, 'America/Denver'],
      ['Chicago', 41.88, -87.63, undefined, 'America/Chicago'], ['Dallas', 32.78, -96.8, undefined, 'America/Chicago'], ['Denver', 39.74, -104.99, undefined, 'America/Denver'],
      ['Honolulu', 21.31, -157.86, undefined, 'Pacific/Honolulu'], ['Los Angeles', 34.05, -118.24, undefined, 'America/Los_Angeles'], ['Miami', 25.76, -80.19],
      ['New York', 40.71, -74.01], ['Phoenix', 33.45, -112.07, undefined, 'America/Phoenix'], ['San Francisco', 37.77, -122.42, undefined, 'America/Los_Angeles'],
      ['Seattle', 47.61, -122.33, undefined, 'America/Los_Angeles'], ['Washington, D.C.', 38.91, -77.04],
    ],
  },
  MX: { zone: 'America/Mexico_City', cities: [['Mexico City', 19.43, -99.13, 'Mexiko-Stadt']] },
  CO: { zone: 'America/Bogota', cities: [['Bogotá', 4.71, -74.07]] },
  PE: { zone: 'America/Lima', cities: [['Lima', -12.05, -77.04]] },
  BR: { zone: 'America/Sao_Paulo', cities: [['Rio de Janeiro', -22.91, -43.17], ['São Paulo', -23.55, -46.63]] },
  AR: { zone: 'America/Argentina/Buenos_Aires', cities: [['Buenos Aires', -34.6, -58.38]] },
  CL: { zone: 'America/Santiago', cities: [['Santiago', -33.45, -70.67, 'Santiago de Chile']] },
}
/* oxlint-enable lingui/no-unlocalized-strings */

export const PLACES: readonly Place[] = Object.entries(COUNTRIES).flatMap(([country, { zone, cities }]) =>
  cities.map(([name, latitude, longitude, de, own]) => ({ name, ...(de === undefined ? {} : { de }), country, latitude, longitude, zone: own ?? zone })),
)

export const DEFAULT_PLACE: Place = PLACES.find((p) => p.name === 'Mainz')!

/** A place's name in the app's language. */
export function placeName(p: Place, locale: string): string {
  return locale.split('-')[0] === 'de' ? (p.de ?? p.name) : p.name
}

export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale, 'en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** The offered place at these coordinates, if it is one. */
export function placeAt(latitude: number, longitude: number): Place | null {
  return PLACES.find((p) => Math.abs(p.latitude - latitude) < 0.006 && Math.abs(p.longitude - longitude) < 0.006) ?? null
}

/** Names a place of the list in a control. */
export const placeKey = (p: Place): string => `${p.country}/${p.name}`

/** Minutes east of UTC on a zone's clock at a moment. */
function zoneOffset(zone: string, utcMs: number): number {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- a locale code
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(utcMs)
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const shown = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
  return Math.round((shown - Math.floor(utcMs / 1000) * 1000) / 60_000)
}

/** The clock of a zone when it shows `wallMs` (its date and time read as if
 *  they were UTC): standard time east of UTC, and whether daylight saving
 *  puts it an hour ahead. */
export function clockAt(zone: string, wallMs: number): { utcOffset: number; daylightSaving: boolean } {
  let offset = zoneOffset(zone, wallMs)
  offset = zoneOffset(zone, wallMs - offset * 60_000)
  const year = new Date(wallMs).getUTCFullYear()
  const standard = Math.min(zoneOffset(zone, Date.UTC(year, 0, 1)), zoneOffset(zone, Date.UTC(year, 6, 1)))
  // Exactly an hour is what the file can say; any other shift is all offset.
  return offset - standard === 60 ? { utcOffset: standard, daylightSaving: true } : { utcOffset: offset, daylightSaving: false }
}
