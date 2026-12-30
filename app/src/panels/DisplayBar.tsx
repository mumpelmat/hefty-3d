/**
 * DisplayBar — the optional strip under the menu bar with the display
 * options (View ▸ Display Bar): how faces draw (Shaded, X-ray, Wireframe),
 * what is shown over the model (Axes, Part Axes, Grid, Guides, Section
 * Planes, Tangent Edges), and the camera's projection. The standard views
 * are not here: the view cube in the viewport has them.
 *
 * Every button runs the command its View or Camera menu item runs, through
 * the host's one command path (`onCommand`), so the Preview wall and a
 * plugin command holding the document apply here as they do there. Nothing
 * here is new behaviour: the bar is a faster way to the same switches, and
 * hiding it takes nothing away.
 */

import { useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import deployedCodeSvg from '@material-symbols/svg-400/outlined/deployed_code.svg?raw'
import opacitySvg from '@material-symbols/svg-400/outlined/opacity.svg?raw'
import viewInArSvg from '@material-symbols/svg-400/outlined/view_in_ar.svg?raw'
import myLocationSvg from '@material-symbols/svg-400/outlined/my_location.svg?raw'
import activityZoneSvg from '@material-symbols/svg-400/outlined/activity_zone.svg?raw'
import grid4x4Svg from '@material-symbols/svg-400/outlined/grid_4x4.svg?raw'
import borderStyleSvg from '@material-symbols/svg-400/outlined/border_style.svg?raw'
import shapeLineSvg from '@material-symbols/svg-400/outlined/shape_line.svg?raw'
import formatColorResetSvg from '@material-symbols/svg-400/outlined/format_color_reset.svg?raw'
import windowSvg from '@material-symbols/svg-400/outlined/window.svg?raw'
import evShadowSvg from '@material-symbols/svg-400/outlined/ev_shadow.svg?raw'
import sunnySvg from '@material-symbols/svg-400/outlined/sunny.svg?raw'
import { tipProps } from './QuickTips'
import { BarIcon, useIconSize } from './BarIcon'
import { DISPLAY_COLOR_ICON, PARALLEL_COLOR_ICON, PERSPECTIVE_COLOR_ICON } from '../tools/colorIcons'
import { TOOL_ICON_SVG } from '../tools/toolIcons'
import { shortcutLabel } from '../keymap/keymap'
import { useKeymap } from '../keymap/useKeymap'
import type { RenderMode } from '../viewport/SceneRenderer'

export interface DisplayBarProps {
  renderMode: RenderMode
  showAxes: boolean
  showPartAxes: boolean
  showGrid: boolean
  showGuides: boolean
  showTangentEdges: boolean
  /** Ambient occlusion is on (drawn while the render mode is Shaded). */
  ambientOcclusion: boolean
  /** The sun throws shadows. */
  shadows: boolean
  /** The clay view is on, and whether it leaves see-through materials be. */
  clay: boolean
  clayKeepsTransparent: boolean
  /** The section planes' frames are drawn (View ▸ Section Planes). */
  showSectionPlanes: boolean
  /** A section plane is placed; without one there is no frame to hide. */
  sectionExists: boolean
  parallelProjection: boolean
  /** Runs a command id, as a menu item or the palette would. */
  onCommand(id: string): void
}

/** The projection button: a square seen straight on (parallel), and the same
 *  square running away from the eye (perspective). Drawn on the Material
 *  Symbols grid at their line weight. */
const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path fill-rule="evenodd" d="M180-780h600v600H180zM240-720v480h480v-480z"/></svg>'
const TRAPEZOID_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path fill-rule="evenodd" d="M300-780h360l200 600H100zM343-720 183-240h594L617-720z"/></svg>'

/** An icon's size in pixels, unless icons are large. */
const BAR_ICON = 17

const BAR_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  padding: '0 8px',
  background: 'var(--surface-bar, #1e1e1e)',
  borderBottom: '1px solid var(--border-hairline, #3a3a3a)',
  flexShrink: 0,
  userSelect: 'none',
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
}

const DIVIDER_STYLE: React.CSSProperties = {
  width: '1px',
  height: '18px',
  margin: '0 6px',
  flexShrink: 0,
  background: 'var(--border-hairline, #3a3a3a)',
}

/** The tooltip: the name, then the shortcut when one is bound. */
function tip(label: string, command: string): string {
  const s = shortcutLabel(command)
  return s === '' ? label : `${label} (${s})`
}

interface BarButtonProps {
  command: string
  label: string
  icon: string
  /** Its three-color drawing, when it is not the command's own. */
  color?: string
  pressed?: boolean
  disabled?: boolean
  onRun(): void
}

function BarButton({ command, label, icon, color = DISPLAY_COLOR_ICON[command], pressed, disabled = false, onRun }: BarButtonProps) {
  const size = useIconSize(BAR_ICON)
  const [hovered, setHovered] = useState(false)
  const on = pressed === true
  return (
    <button
      type="button"
      data-display-command={command}
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      {...(disabled ? { title: tip(label, command) } : tipProps(tip(label, command)))}
      onClick={disabled ? undefined : onRun}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        height: `${size + 7}px`,
        minWidth: `${size + 9}px`,
        padding: '0 4px',
        border: on ? '1px solid var(--accent-border)' : '1px solid transparent',
        borderRadius: 'var(--radius-control, 6px)',
        background: on ? 'var(--accent-tint-18)' : hovered && !disabled ? 'var(--surface-hover)' : 'transparent',
        color: on ? 'var(--accent-text-strong)' : 'var(--text-secondary)',
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      <BarIcon svg={icon} color={color} normal={BAR_ICON} />
    </button>
  )
}

export function DisplayBar({
  renderMode,
  showAxes,
  showPartAxes,
  showGrid,
  showGuides,
  showTangentEdges,
  ambientOcclusion,
  shadows,
  clay,
  clayKeepsTransparent,
  showSectionPlanes,
  sectionExists,
  parallelProjection,
  onCommand,
}: DisplayBarProps) {
  const { t } = useLingui()
  // Tooltips show the shortcuts as bound now.
  useKeymap()
  const run = (id: string) => () => onCommand(id)
  const barIcon = useIconSize(BAR_ICON)
  // Shaded is the mode with neither X-ray nor Wireframe on: turning the one
  // that is on off again.
  const toShaded = renderMode === 'xray' ? 'toggle-xray' : renderMode === 'wireframe' ? 'toggle-wireframe' : null

  return (
    <div role="toolbar" aria-label={t`Display Bar`} data-testid="display-bar" style={{ ...BAR_STYLE, height: `${barIcon + 15}px` }}>
      <BarButton
        command="display-shaded" label={t`Shaded`} icon={deployedCodeSvg}
        pressed={renderMode === 'shaded'}
        onRun={() => { if (toShaded !== null) onCommand(toShaded) }}
      />
      <BarButton command="toggle-xray" label={t`X-ray`} icon={opacitySvg} pressed={renderMode === 'xray'} onRun={run('toggle-xray')} />
      <BarButton command="toggle-wireframe" label={t`Wireframe`} icon={viewInArSvg} pressed={renderMode === 'wireframe'} onRun={run('toggle-wireframe')} />
      <BarButton command="toggle-ambient-occlusion" label={t`Ambient Occlusion`} icon={evShadowSvg} pressed={ambientOcclusion} onRun={run('toggle-ambient-occlusion')} />
      <BarButton command="toggle-shadows" label={t`Shadows`} icon={sunnySvg} pressed={shadows} onRun={run('toggle-shadows')} />
      <BarButton command="toggle-clay" label={t`Clay Model`} icon={formatColorResetSvg} pressed={clay} onRun={run('toggle-clay')} />
      <BarButton
        command="toggle-clay-transparent" label={t`Clay: Keep Transparent Materials`} icon={windowSvg}
        pressed={clay && clayKeepsTransparent} disabled={!clay}
        onRun={run('toggle-clay-transparent')}
      />

      <div style={DIVIDER_STYLE} />
      <BarButton command="toggle-axes" label={t`Axes`} icon={myLocationSvg} pressed={showAxes} onRun={run('toggle-axes')} />
      <BarButton command="toggle-part-axes" label={t`Part Axes`} icon={activityZoneSvg} pressed={showPartAxes} onRun={run('toggle-part-axes')} />
      <BarButton command="toggle-grid" label={t`Grid`} icon={grid4x4Svg} pressed={showGrid} onRun={run('toggle-grid')} />
      <BarButton command="toggle-guides" label={t`Guides`} icon={borderStyleSvg} pressed={showGuides} onRun={run('toggle-guides')} />
      <BarButton command="toggle-tangent-edges" label={t`Tangent Edges`} icon={shapeLineSvg} pressed={showTangentEdges} onRun={run('toggle-tangent-edges')} />

      <BarButton
        command="toggle-section-planes" label={t`Section Planes`} icon={TOOL_ICON_SVG['Section Plane']}
        pressed={sectionExists && showSectionPlanes} disabled={!sectionExists}
        onRun={run('toggle-section-planes')}
      />

      <div style={DIVIDER_STYLE} />
      <BarButton
        command="toggle-parallel-projection"
        // The icon and the name say which projection is on now.
        label={parallelProjection ? t`Parallel Projection` : t`Perspective`}
        icon={parallelProjection ? SQUARE_SVG : TRAPEZOID_SVG}
        color={parallelProjection ? PARALLEL_COLOR_ICON : PERSPECTIVE_COLOR_ICON}
        onRun={run('toggle-parallel-projection')}
      />
    </div>
  )
}
