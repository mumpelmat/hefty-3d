/** An icon of the tool rail or the display bar, in the colors and the size
 *  chosen in Settings ▸ View ▸ Icons. */
import { InlineIcon } from './InlineIcon'
import { getIconColors, getIconSize, subscribeIconColors, subscribeIconSize } from '../settings/view'
import { useViewSetting } from '../settings/useViewSetting'

export const LARGE_ICON = 24

/** The size icons have now, `normal` pixels unless they are large. */
export function useIconSize(normal: number): number {
  return useViewSetting(getIconSize, subscribeIconSize) === 'large' ? LARGE_ICON : normal
}

/** `color`: the three-color drawing, when there is one. */
export function BarIcon({ svg, color, normal }: { svg: string; color?: string; normal: number }) {
  const size = useIconSize(normal)
  const colored = useViewSetting(getIconColors, subscribeIconColors) === 'color' && color !== undefined
  return <InlineIcon svg={colored ? color : svg} size={size} ownColors={colored} />
}
