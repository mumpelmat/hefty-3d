/**
 * DisplayBar — the optional strip under the menu bar with the display
 * options (View ▸ Display Bar): how faces draw (Shaded, X-ray, Wireframe),
 * what is shown over the model (Axes, Part Axes, Grid, Guides, Tangent
 * Edges), the section cut, and the camera (Parallel Projection and the
 * standard views).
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
import evShadowSvg from '@material-symbols/svg-400/outlined/ev_shadow.svg?raw'
import contentCutSvg from '@material-symbols/svg-400/outlined/content_cut.svg?raw'
import cropSquareSvg from '@material-symbols/svg-400/outlined/crop_square.svg?raw'
import homeSvg from '@material-symbols/svg-400/outlined/home.svg?raw'
import { InlineIcon } from './InlineIcon'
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
  /** The section cut clips (View ▸ Section Cut's check). */
  sectionChecked: boolean
  /** A section plane is placed; without one Section Cut has nothing to do. */
  sectionExists: boolean
  parallelProjection: boolean
  /** Runs a command id, as a menu item or the palette would. */
  onCommand(id: string): void
}

const BAR_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  height: '32px',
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
  /** An icon; absent for a text button (the standard views). */
  icon?: string
  pressed?: boolean
  disabled?: boolean
  onRun(): void
}

function BarButton({ command, label, icon, pressed, disabled = false, onRun }: BarButtonProps) {
  const [hovered, setHovered] = useState(false)
  const on = pressed === true
  return (
    <button
      type="button"
      data-display-command={command}
      aria-pressed={pressed}
      aria-label={icon === undefined ? undefined : label}
      disabled={disabled}
      title={tip(label, command)}
      onClick={disabled ? undefined : onRun}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        height: '24px',
        minWidth: '26px',
        padding: icon === undefined ? '0 7px' : '0 4px',
        border: on ? '1px solid var(--accent-border)' : '1px solid transparent',
        borderRadius: 'var(--radius-control, 6px)',
        background: on ? 'var(--accent-tint-18)' : hovered && !disabled ? 'var(--surface-hover)' : 'transparent',
        color: on ? 'var(--accent-text-strong)' : 'var(--text-secondary)',
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'default' : 'pointer',
        fontFamily: 'var(--font-family-ui)',
        fontSize: '12px',
        whiteSpace: 'nowrap',
      }}
    >
      {icon === undefined ? label : <InlineIcon svg={icon} size={17} />}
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
  sectionChecked,
  sectionExists,
  parallelProjection,
  onCommand,
}: DisplayBarProps) {
  const { t } = useLingui()
  // Tooltips show the shortcuts as bound now.
  useKeymap()
  const run = (id: string) => () => onCommand(id)
  // Shaded is the mode with neither X-ray nor Wireframe on: turning the one
  // that is on off again.
  const toShaded = renderMode === 'xray' ? 'toggle-xray' : renderMode === 'wireframe' ? 'toggle-wireframe' : null

  return (
    <div role="toolbar" aria-label={t`Display Bar`} data-testid="display-bar" style={BAR_STYLE}>
      <BarButton
        command="display-shaded" label={t`Shaded`} icon={deployedCodeSvg}
        pressed={renderMode === 'shaded'}
        onRun={() => { if (toShaded !== null) onCommand(toShaded) }}
      />
      <BarButton command="toggle-xray" label={t`X-ray`} icon={opacitySvg} pressed={renderMode === 'xray'} onRun={run('toggle-xray')} />
      <BarButton command="toggle-wireframe" label={t`Wireframe`} icon={viewInArSvg} pressed={renderMode === 'wireframe'} onRun={run('toggle-wireframe')} />
      <BarButton command="toggle-ambient-occlusion" label={t`Ambient Occlusion`} icon={evShadowSvg} pressed={ambientOcclusion} onRun={run('toggle-ambient-occlusion')} />

      <div style={DIVIDER_STYLE} />
      <BarButton command="toggle-axes" label={t`Axes`} icon={myLocationSvg} pressed={showAxes} onRun={run('toggle-axes')} />
      <BarButton command="toggle-part-axes" label={t`Part Axes`} icon={activityZoneSvg} pressed={showPartAxes} onRun={run('toggle-part-axes')} />
      <BarButton command="toggle-grid" label={t`Grid`} icon={grid4x4Svg} pressed={showGrid} onRun={run('toggle-grid')} />
      <BarButton command="toggle-guides" label={t`Guides`} icon={borderStyleSvg} pressed={showGuides} onRun={run('toggle-guides')} />
      <BarButton command="toggle-tangent-edges" label={t`Tangent Edges`} icon={shapeLineSvg} pressed={showTangentEdges} onRun={run('toggle-tangent-edges')} />

      <div style={DIVIDER_STYLE} />
      <BarButton
        command="toggle-section-active" label={t`Section Cut`} icon={contentCutSvg}
        pressed={sectionChecked} disabled={!sectionExists}
        onRun={run('toggle-section-active')}
      />

      <div style={DIVIDER_STYLE} />
      <BarButton
        command="toggle-parallel-projection" label={t`Parallel Projection`} icon={cropSquareSvg}
        pressed={parallelProjection} onRun={run('toggle-parallel-projection')}
      />
      <BarButton command="view-iso" label={t`Iso`} onRun={run('view-iso')} />
      <BarButton command="view-top" label={t`Top`} onRun={run('view-top')} />
      <BarButton command="view-front" label={t`Front`} onRun={run('view-front')} />
      <BarButton command="view-right" label={t`Right`} onRun={run('view-right')} />
      <BarButton command="view-back" label={t({ context: 'view', message: 'Back' })} onRun={run('view-back')} />
      <BarButton command="view-left" label={t`Left`} onRun={run('view-left')} />
      <BarButton command="view-bottom" label={t`Bottom`} onRun={run('view-bottom')} />
      <BarButton command="view-home" label={t`Home`} icon={homeSvg} onRun={run('view-home')} />
    </div>
  )
}
