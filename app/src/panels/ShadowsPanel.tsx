/**
 * ShadowsPanel — the Shadows section of the tray: the sun over the model.
 * When (date, time), where (a place from a list, or coordinates of your own)
 * and which way north is, then what the shadows fall on and how strong they
 * are. All state and every write is `shadows/useShadows.ts`.
 */
import { useId, type CSSProperties, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { formatNumber, intlLocale } from '../i18n/format'
import { countryName, placeAt, placeKey, placeName, PLACES } from '../shadows/places'
import { atDate, atMinute, atPlace, dateOfDay, dayOfYear, daylightOf, daysIn, sunOf, type ShadowSettings } from '../shadows/shadowSettings'
import type { ShadowsController } from '../shadows/useShadows'
import { useBusyReason } from './busyReason'

const FAINT = 'var(--text-tertiary, #aaa)'
const FIELD: CSSProperties = {
  background: 'var(--surface-input, #1e1e1e)', color: 'var(--text-primary, #eee)', border: '1px solid var(--border-strong, #555)',
  borderRadius: '3px', padding: '2px 4px', fontSize: '11px', fontFamily: 'inherit', minWidth: 0, flex: 1,
}
const OWN = 'own'

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '22px' }}>
      <label htmlFor={id} style={{ width: '86px', flexShrink: 0, color: FAINT, fontSize: '10px' }}>{label}</label>
      {children(id)}
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '20px', fontSize: '11px' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ margin: 0 }} />
      {label}
    </label>
  )
}

function Slider({ label, value, min, max, text, onChange }: {
  label: string; value: number; min: number; max: number; text: string; onChange: (v: number) => void
}) {
  return (
    <Row label={label}>
      {(id) => (
        <>
          <input id={id} type="range" min={min} max={max} step={1} value={value} aria-valuetext={text} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1, minWidth: 0, margin: 0 }} />
          <span style={{ width: '48px', textAlign: 'end', color: FAINT, fontSize: '10px', whiteSpace: 'nowrap' }}>{text}</span>
        </>
      )}
    </Row>
  )
}

/** A number that is taken when it is whole and in range, and left to be typed
 *  on until then. */
function Num({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void
}) {
  return (
    <Row label={label}>
      {(id) => (
        <input
          id={id} key={value} type="number" min={min} max={max} step={step} defaultValue={value} style={FIELD}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          onBlur={(e) => {
            const v = e.target.valueAsNumber
            const kept = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value
            e.target.value = String(kept)
            if (kept !== value) onChange(kept)
          }}
        />
      )}
    </Row>
  )
}

export function ShadowsPanel({ shadows }: { shadows: ShadowsController }) {
  const { t, i18n } = useLingui()
  const busyReason = useBusyReason()
  const s = shadows.settings
  return (
    <fieldset
      disabled={busyReason !== undefined}
      title={busyReason}
      data-shadows-panel
      style={{ border: 'none', margin: 0, padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px' }}
    >
      <Check label={t`Show shadows`} checked={shadows.on} onChange={shadows.toggle} />
      {s !== null && s.on && <Sun s={s} change={shadows.change} locale={i18n.locale} />}
    </fieldset>
  )
}

function Sun({ s, change, locale }: { s: ShadowSettings; change: ShadowsController['change']; locale: string }) {
  const { t } = useLingui()
  const place = placeAt(s.latitude, s.longitude)
  const year = Number(s.date.slice(0, 4))
  const timeText = (minute: number): string =>
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- a format, not text
    new Intl.DateTimeFormat(intlLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(Math.min(1439, Math.round(minute)) * 60_000)
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- a format, not text
  const dayText = new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(Date.parse(`${s.date}T00:00:00Z`))
  const light = daylightOf(s)
  const down = sunOf(s).altitude <= 0
  // The slider runs while the sun is up. A time outside of that (typed, or
  // from a file) stays on it.
  const [from, to] = typeof light === 'string' ? [0, 1439] : [Math.ceil(light.rise), Math.min(1439, Math.floor(light.set))]
  const rise = typeof light === 'string' ? '' : timeText(light.rise)
  const set = typeof light === 'string' ? '' : timeText(light.set)
  const percent = (v: number): string => new Intl.NumberFormat(intlLocale(), { style: 'percent' }).format(v / 100)
  const countries = [...new Set(PLACES.map((p) => p.country))]
    .map((code) => ({ code, name: countryName(code, intlLocale()) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale))

  return (
    <>
      <Row label={t`Date`}>
        {(id) => <input id={id} type="date" value={s.date} min="1970-01-01" max="2100-12-31" onChange={(e) => { if (/^(19[7-9]\d|20\d\d|2100)-/.test(e.target.value)) change(atDate(s, e.target.value)) }} style={FIELD} />}
      </Row>
      <Slider label={t`Day of the year`} value={dayOfYear(s.date)} min={0} max={daysIn(year) - 1} text={dayText} onChange={(d) => change(atDate(s, dateOfDay(year, d)), false)} />
      <Slider label={t`Time`} value={s.minute} min={Math.min(from, s.minute)} max={Math.max(to, s.minute)} text={timeText(s.minute)} onChange={(m) => change(atMinute(s, m), false)} />
      <div style={{ color: down ? 'var(--warning-text, var(--text-secondary))' : FAINT, fontSize: '10px', lineHeight: 1.4 }} data-shadows-sun={down ? 'down' : 'up'}>
        {down && <><Trans>The sun is below the horizon now, so everything lies in shadow.</Trans>{' '}</>}
        {light === 'day' ? <Trans>The sun is up all day.</Trans>
          : light === 'night' ? <Trans>The sun does not rise on this day.</Trans>
            : <Trans>Sunrise {rise}, sunset {set}</Trans>}
      </div>

      <Row label={t`Place`}>
        {(id) => (
          <select
            id={id}
            value={place === null ? OWN : placeKey(place)}
            onChange={(e) => {
              const p = PLACES.find((x) => placeKey(x) === e.target.value)
              // Your own place starts a little beside the last one, on its clock.
              if (p === undefined) change({ ...s, place: '', country: '', latitude: Math.round(s.latitude * 100) / 100 + (s.latitude > 0 ? -0.01 : 0.01) })
              else change(atPlace(s, p, locale))
            }}
            style={FIELD}
          >
            <option value={OWN}>{place === null && s.place !== '' ? s.place : t`Your own coordinates`}</option>
            {countries.map((c) => (
              <optgroup key={c.code} label={c.name}>
                {PLACES.filter((p) => p.country === c.code).map((p) => <option key={p.name} value={placeKey(p)}>{placeName(p, locale)}</option>)}
              </optgroup>
            ))}
          </select>
        )}
      </Row>
      {place === null && (
        <>
          <Num label={t`Latitude`} value={s.latitude} min={-90} max={90} step={0.01} onChange={(latitude) => change({ ...s, latitude })} />
          <Num label={t`Longitude`} value={s.longitude} min={-180} max={180} step={0.01} onChange={(longitude) => change({ ...s, longitude })} />
          <Num label={t`Hours from UTC`} value={s.utc_offset / 60} min={-14} max={14} step={0.25} onChange={(h) => change({ ...s, utc_offset: Math.round(h * 60) })} />
          <Check label={t`Daylight saving time`} checked={s.daylight_saving} onChange={(daylight_saving) => change({ ...s, daylight_saving })} />
        </>
      )}
      <div style={{ color: FAINT, fontSize: '10px', lineHeight: 1.4 }}><Trans>The file keeps the place. Whoever gets the file can read it.</Trans></div>
      <Slider label={t`North`} value={Math.round(s.north) % 360} min={0} max={359} text={`${formatNumber(Math.round(s.north) % 360)}°`} onChange={(north) => change({ ...s, north }, false)} />

      <Check label={t`On faces`} checked={s.on_faces} onChange={(on_faces) => change({ ...s, on_faces })} />
      <Check label={t`On the ground`} checked={s.on_ground} onChange={(on_ground) => change({ ...s, on_ground })} />
      <Check label={t`Soft edges`} checked={s.soft} onChange={(soft) => change({ ...s, soft })} />
      <Slider label={t`Sunlight`} value={s.light} min={0} max={100} text={percent(s.light)} onChange={(v) => change({ ...s, light: v }, false)} />
      <Slider label={t`Light in shadow`} value={s.dark} min={0} max={100} text={percent(s.dark)} onChange={(v) => change({ ...s, dark: v }, false)} />
    </>
  )
}
