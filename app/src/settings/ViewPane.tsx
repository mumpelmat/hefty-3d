/**
 * ViewPane — the "View" settings pane.
 *
 * How the app looks and how the viewport feels, by topic: light or dark, what
 * a launch and a new model start with, the camera, what shows at the pointer,
 * the icons, and reflections. Each control is bound to a settings singleton,
 * most of them in settings/view.ts.
 *
 * Laid out in two columns (SettingsTopics.tsx), each topic on the shared
 * macOS-HIG form grid (SettingsForm.tsx). Changes apply instantly — no
 * OK/Cancel. The Windows page shows this same pane.
 */

import type { CSSProperties } from 'react'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  getZoomWheelStop,
  setZoomWheelStop,
  subscribeZoomWheelStop,
  ZOOM_WHEEL_FACTORS,
  ZOOM_WHEEL_LABELS,
  getSmoothCamera,
  setSmoothCamera,
  subscribeSmoothCamera,
  getShowToolHints,
  setShowToolHints,
  subscribeShowToolHints,
  getShowToolPointer,
  setShowToolPointer,
  subscribeShowToolPointer,
  getMeasurementsPosition,
  setMeasurementsPosition,
  subscribeMeasurementsPosition,
  type MeasurementsPosition,
  getIconColors,
  setIconColors,
  subscribeIconColors,
  getIconSize,
  setIconSize,
  subscribeIconSize,
  type IconColors,
  type IconSize,
  getReflections,
  setReflections,
  subscribeReflections,
  getRealisticMaterials,
  setRealisticMaterials,
  subscribeRealisticMaterials,
  currentRealisticMaterials,
  MAX_REFLECTION_DEPTH,
  MAX_REFLECTION_MIRRORS,
  REFLECTION_REACHES,
} from './view'
import { formatLength } from './units'
import type { ReflectionQuality } from '../viewport/sceneReflections'
import { useViewSetting } from './useViewSetting'
import { isMac } from '../platform'
import { getThemeSetting, setThemeSetting, subscribe as subscribeTheme, type ThemeSetting } from './theme'
import { getShowWelcome, setShowWelcome, subscribe as subscribeShowWelcome } from './welcomeScreen'
import { StartFigureSelect } from '../start/StartFigureSelect'
import { SettingsTopics } from './SettingsTopics'
import { SettingsForm, SettingsRow, SettingsSeparator, SettingsNote, settingsOptionStyle, settingsSelectStyle } from './SettingsForm'

// Checkboxes and radios carry their own inline <label> (macOS puts the text
// to the right of the control), so the row label is a plain span.
const choiceLabelStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '7px',
  fontSize: '13px',
  color: 'var(--text-primary, #eee)',
  cursor: 'pointer',
}

const choiceColumnStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: '6px' }

const sliderScaleStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  fontSize: '11px',
  color: 'var(--text-faint, #888)',
}

const QUALITY_OPTIONS: { value: ReflectionQuality; label: MessageDescriptor }[] = [
  { value: 'auto', label: msg`Automatic` },
  { value: 'low', label: msg`Low` },
  { value: 'medium', label: msg`Medium` },
  { value: 'high', label: msg`High` },
]

const ICON_COLORS: { value: IconColors; label: MessageDescriptor }[] = [
  { value: 'color', label: msg`Colored` },
  { value: 'single', label: msg`One color` },
]
const ICON_SIZES: { value: IconSize; label: MessageDescriptor }[] = [
  { value: 'normal', label: msg({ context: 'icon size', message: 'Normal' }) },
  { value: 'large', label: msg({ context: 'icon size', message: 'Large' }) },
]

/** Settings ▸ View ▸ Icons: how the tool rail and the display bar draw them. */
function IconRows() {
  const { t, i18n } = useLingui()
  const colors = useViewSetting(getIconColors, subscribeIconColors)
  const size = useViewSetting(getIconSize, subscribeIconSize)
  return (
    <>
      <SettingsRow label={t`Icons`}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <select aria-label={t`Icon colors`} value={colors} onChange={(e) => setIconColors(e.target.value as IconColors)} style={settingsSelectStyle}>
            {ICON_COLORS.map((o) => <option key={o.value} value={o.value} style={settingsOptionStyle}>{i18n._(o.label)}</option>)}
          </select>
          <select aria-label={t`Icon size`} value={size} onChange={(e) => setIconSize(e.target.value as IconSize)} style={settingsSelectStyle}>
            {ICON_SIZES.map((o) => <option key={o.value} value={o.value} style={settingsOptionStyle}>{i18n._(o.label)}</option>)}
          </select>
        </div>
      </SettingsRow>
      <SettingsNote><Trans>For the tool rail on the left and the display bar on top.</Trans></SettingsNote>
    </>
  )
}

/** Settings ▸ View ▸ Reflections: whether shiny materials show the model,
 *  and how much of the machine that may take. */
function ReflectionRows() {
  const { t, i18n } = useLingui()
  const r = useViewSetting(getReflections, subscribeReflections)
  // Follows the graphics card until it is chosen, hence the resolved value.
  useViewSetting(getRealisticMaterials, subscribeRealisticMaterials)
  const realistic = currentRealisticMaterials()
  const off = !realistic || !r.scene
  const dim: CSSProperties = off ? { opacity: 0.5 } : {}
  return (
    <>
      <SettingsRow label={t`Reflections`} alignTop>
        <div style={choiceColumnStyle}>
          <label style={choiceLabelStyle}>
            <input type="checkbox" checked={realistic} onChange={(e) => setRealisticMaterials(e.target.checked)} />
            <span><Trans>Realistic Materials</Trans></span>
          </label>
          <label style={{ ...choiceLabelStyle, ...(realistic ? {} : { opacity: 0.5, cursor: 'default' }) }}>
            <input
              type="checkbox"
              checked={r.scene}
              disabled={!realistic}
              onChange={(e) => setReflections({ ...getReflections(), scene: e.target.checked })}
            />
            <span><Trans>Reflect the model</Trans></span>
          </label>
        </div>
      </SettingsRow>
      <SettingsNote>
        <Trans>
          Mirrors, metal, and polished floors show what stands around them. Turned off, they show a plain
          studio, which costs almost nothing.
        </Trans>
      </SettingsNote>

      <SettingsRow label={t`Quality`} htmlFor="settings-view-reflection-quality">
        <select
          id="settings-view-reflection-quality"
          value={r.quality}
          disabled={off}
          onChange={(e) => setReflections({ ...getReflections(), quality: e.target.value as ReflectionQuality })}
          style={settingsSelectStyle}
        >
          {QUALITY_OPTIONS.map((o) => <option key={o.value} value={o.value} style={settingsOptionStyle}>{i18n._(o.label)}</option>)}
        </select>
      </SettingsRow>
      <SettingsNote>
        <Trans>
          Automatic draws reflections in full while the view rests, and coarser while it moves if your computer
          can't keep up.
        </Trans>
      </SettingsNote>

      <SettingsRow label={t`Flat mirrors`} htmlFor="settings-view-reflection-mirrors">
        <div style={{ width: '220px', display: 'flex', gap: '8px', alignItems: 'center', ...dim }}>
          <input
            id="settings-view-reflection-mirrors"
            type="range"
            min={1}
            max={MAX_REFLECTION_MIRRORS}
            step={1}
            value={r.mirrors}
            disabled={off}
            onChange={(e) => setReflections({ ...getReflections(), mirrors: Number(e.target.value) })}
            style={{ flex: 1, margin: 0 }}
          />
          <span style={{ width: '24px', textAlign: 'end' }}>{r.mirrors}</span>
        </div>
      </SettingsRow>
      <SettingsRow label={t`Depth`} htmlFor="settings-view-reflection-depth">
        <div style={{ width: '220px', display: 'flex', gap: '8px', alignItems: 'center', ...dim }}>
          <input
            id="settings-view-reflection-depth"
            type="range"
            min={1}
            max={MAX_REFLECTION_DEPTH}
            step={1}
            value={r.depth}
            disabled={off}
            onChange={(e) => setReflections({ ...getReflections(), depth: Number(e.target.value) })}
            style={{ flex: 1, margin: 0 }}
          />
          <span style={{ width: '24px', textAlign: 'end' }}>{r.depth}</span>
        </div>
      </SettingsRow>
      <SettingsNote>
        <Trans>
          Each flat mirror draws the model once more, the largest in view first. Depth is how often a mirror
          shows inside another one, and each step takes several times as long.
        </Trans>
      </SettingsNote>

      <SettingsRow label={t`Reach`} htmlFor="settings-view-reflection-reach">
        <select
          id="settings-view-reflection-reach"
          value={r.reach}
          disabled={off}
          onChange={(e) => setReflections({ ...getReflections(), reach: Number(e.target.value) })}
          style={settingsSelectStyle}
        >
          {REFLECTION_REACHES.map((m) => (
            <option key={m} value={m} style={settingsOptionStyle}>{m === 0 ? t`Everything` : formatLength(m)}</option>
          ))}
        </select>
      </SettingsRow>
      <SettingsNote>
        <Trans>What stands farther from a mirror than this fades out of its reflection.</Trans>
      </SettingsNote>
    </>
  )
}

const POSITION_OPTIONS: { value: MeasurementsPosition; label: MessageDescriptor }[] = [
  { value: 'top-right', label: msg`Top right` },
  { value: 'bottom-right', label: msg`Bottom right` },
]

const THEME_OPTIONS: { value: ThemeSetting; label: MessageDescriptor }[] = [
  { value: 'auto', label: msg`Auto` },
  { value: 'light', label: msg`Light` },
  { value: 'dark', label: msg`Dark` },
]

/** Settings ▸ View ▸ Appearance: light, dark, or as the OS has it
 *  (`theme/applyTheme.ts` puts it on the document). */
function AppearanceRows() {
  const { t, i18n } = useLingui()
  const theme = useViewSetting(getThemeSetting, subscribeTheme)
  return (
    <>
      <SettingsRow label={t`Appearance`} htmlFor="settings-theme-appearance">
        <select
          id="settings-theme-appearance"
          value={theme}
          onChange={(e) => setThemeSetting(e.target.value as ThemeSetting)}
          style={settingsSelectStyle}
        >
          {THEME_OPTIONS.map((opt) => <option key={opt.value} value={opt.value} style={settingsOptionStyle}>{i18n._(opt.label)}</option>)}
        </select>
      </SettingsRow>
      <SettingsNote><Trans>Auto follows your OS's light/dark appearance setting.</Trans></SettingsNote>
    </>
  )
}

/** Settings ▸ View ▸ Start: the welcome screen, and the figure in a new model. */
function StartRows() {
  const { t } = useLingui()
  const welcome = useViewSetting(getShowWelcome, subscribeShowWelcome)
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- keyboard key cap names
  const key = isMac ? '⌥' : 'Ctrl'
  return (
    <>
      <SettingsRow label={t`Welcome screen`} alignTop>
        <label style={choiceLabelStyle}>
          <input type="checkbox" checked={welcome} onChange={(e) => setShowWelcome(e.target.checked)} />
          <span><Trans>Show the welcome screen on startup</Trans></span>
        </label>
      </SettingsRow>
      <SettingsNote>
        <Trans>To see it at any time, hold {key} in the File menu: New becomes New with Welcome Screen.</Trans>
      </SettingsNote>
      <SettingsRow label={t`New models start with`} htmlFor="start-figure">
        <StartFigureSelect id="start-figure" style={settingsSelectStyle} optionStyle={settingsOptionStyle} />
      </SettingsRow>
      <SettingsNote>
        <Trans>A figure beside the origin shows how large things are. It is an ordinary component you can move or delete.</Trans>
      </SettingsNote>
    </>
  )
}

/** Settings ▸ View ▸ Camera: how the wheel and camera moves feel. */
function CameraRows() {
  const { t, i18n } = useLingui()
  const stop = useViewSetting(getZoomWheelStop, subscribeZoomWheelStop)
  const smooth = useViewSetting(getSmoothCamera, subscribeSmoothCamera)
  return (
    <>
      <SettingsRow label={t`Zoom wheel speed`} htmlFor="settings-view-zoom-speed" alignTop>
        <div style={{ width: '220px' }}>
          <input
            id="settings-view-zoom-speed"
            type="range"
            min={0}
            max={ZOOM_WHEEL_FACTORS.length - 1}
            step={1}
            value={stop}
            aria-valuetext={i18n._(ZOOM_WHEEL_LABELS[stop])}
            onChange={(e) => setZoomWheelStop(Number(e.target.value))}
            style={{ width: '100%', margin: 0 }}
          />
          <div style={sliderScaleStyle} aria-hidden="true">
            <span><Trans>Slow</Trans></span>
            <span><Trans>Fast</Trans></span>
          </div>
        </div>
      </SettingsRow>
      <SettingsNote><Trans>How far one turn of the mouse wheel moves the camera. The middle stop is the usual speed.</Trans></SettingsNote>

      <SettingsRow label={t`Camera`} alignTop>
        <label style={choiceLabelStyle}>
          <input type="checkbox" checked={smooth} onChange={(e) => setSmoothCamera(e.target.checked)} />
          <span><Trans>Smooth camera moves</Trans></span>
        </label>
      </SettingsRow>
      <SettingsNote>
        <Trans>
          Views, scenes, and zoom fly into place, and orbiting coasts to a stop. Turn this off and the camera
          jumps straight there and stops the moment you let go.
        </Trans>
      </SettingsNote>
    </>
  )
}

/** Settings ▸ View ▸ Mouse pointer: what shows at it, and where typed
 *  numbers show. */
function PointerRows() {
  const { t, i18n } = useLingui()
  const hints = useViewSetting(getShowToolHints, subscribeShowToolHints)
  const pointer = useViewSetting(getShowToolPointer, subscribeShowToolPointer)
  const position = useViewSetting(getMeasurementsPosition, subscribeMeasurementsPosition)
  return (
    <>
      <SettingsRow label={t`At the cursor`} alignTop>
        <div style={choiceColumnStyle}>
          <label style={choiceLabelStyle}>
            <input type="checkbox" checked={hints} onChange={(e) => setShowToolHints(e.target.checked)} />
            <span><Trans>Show tool hints</Trans></span>
          </label>
          <label style={choiceLabelStyle}>
            <input type="checkbox" checked={pointer} onChange={(e) => setShowToolPointer(e.target.checked)} />
            <span><Trans>Show tool pointer</Trans></span>
          </label>
        </div>
      </SettingsRow>
      <SettingsNote>
        <Trans>
          Hints are the small labels that follow the pointer, like Line or Endpoint. The tool pointer is the
          cursor shaped like your current tool; off, you get the plain arrow.
        </Trans>
      </SettingsNote>

      <SettingsSeparator />

      <SettingsRow label={t`Measurements box`} alignTop>
        <div role="radiogroup" aria-label={t`Measurements box position`} style={choiceColumnStyle}>
          {POSITION_OPTIONS.map((opt) => (
            <label key={opt.value} style={choiceLabelStyle}>
              <input
                type="radio"
                name="settings-view-measurements-position"
                value={opt.value}
                checked={position === opt.value}
                onChange={() => setMeasurementsPosition(opt.value)}
              />
              <span>{i18n._(opt.label)}</span>
            </label>
          ))}
        </div>
      </SettingsRow>
      <SettingsNote>
        <Trans>Where the box that shows the number you are typing sits. The fly speed readout moves with it.</Trans>
      </SettingsNote>
    </>
  )
}

export function ViewPane() {
  const { t } = useLingui()
  return (
    <SettingsTopics
      pane="view"
      label={t`View`}
      topics={[
        { id: 'appearance', label: t`Appearance`, content: <SettingsForm><AppearanceRows /></SettingsForm> },
        { id: 'start', label: t({ context: 'settings topic', message: 'Start' }), content: <SettingsForm><StartRows /></SettingsForm> },
        { id: 'camera', label: t`Camera`, content: <SettingsForm><CameraRows /></SettingsForm> },
        { id: 'pointer', label: t`Mouse pointer`, content: <SettingsForm><PointerRows /></SettingsForm> },
        { id: 'icons', label: t`Icons`, content: <SettingsForm><IconRows /></SettingsForm> },
        { id: 'reflections', label: t`Reflections`, content: <SettingsForm><ReflectionRows /></SettingsForm> },
      ]}
    />
  )
}
