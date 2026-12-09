/** A stacked-bar segment: 4px rounded data-end (when it is the top), square at the baseline. */
export interface SegmentProps {
  x?: number | undefined
  y?: number | undefined
  width?: number | undefined
  height?: number | undefined
  fill?: string | undefined
  /** Round the top corners (the topmost visible segment). */
  roundTop: boolean
  /** Leave a 2px surface gap under this segment (it sits on another one). */
  gapBelow: boolean
}

export function BarSegment({ x, y, width, height, fill, roundTop, gapBelow }: SegmentProps) {
  if (x === undefined || y === undefined || !width || !height || height <= 0) return null
  const h = gapBelow ? Math.max(height - 2, 0) : height
  if (h <= 0) return null
  const r = roundTop ? Math.min(4, width / 2, h) : 0
  const d = [
    `M${x},${y + h}`,
    `L${x},${y + r}`,
    `Q${x},${y} ${x + r},${y}`,
    `L${x + width - r},${y}`,
    `Q${x + width},${y} ${x + width},${y + r}`,
    `L${x + width},${y + h}`,
    'Z',
  ].join(' ')
  return <path d={d} fill={fill} />
}
