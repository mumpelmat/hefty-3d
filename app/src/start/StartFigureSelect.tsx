import type { CSSProperties } from 'react'
import { Trans } from '@lingui/react/macro'
import { useViewSetting } from '../settings/useViewSetting'
import { getStartFigure, setStartFigure, subscribeStartFigure, type StartFigure } from './startFigure'

/** Settings ▸ Editing ▸ New models start with, for both settings layouts. */
export function StartFigureSelect({ id, style, optionStyle }: { id: string; style?: CSSProperties; optionStyle?: CSSProperties }) {
  const figure = useViewSetting(getStartFigure, subscribeStartFigure)
  return (
    <select id={id} value={figure} onChange={(e) => setStartFigure(e.target.value as StartFigure)} style={style}>
      <option value="woman" style={optionStyle}><Trans>Woman</Trans></option>
      <option value="cardboard" style={optionStyle}><Trans>Cardboard figure</Trans></option>
      <option value="none" style={optionStyle}><Trans>Nothing</Trans></option>
    </select>
  )
}
