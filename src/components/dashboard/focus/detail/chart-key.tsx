/* Legend keys and tooltip rows for the focus detail charts: a mark beside each label. */

type KeyKind = 'swatch' | 'hatch' | 'line' | 'dashed' | 'dot' | 'hollow'

function KeyMark({ kind, color }: { kind: KeyKind; color: string }) {
  switch (kind) {
    case 'swatch':
      return <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
    case 'hatch':
      return (
        <span
          className="h-2.5 w-2.5 rounded-sm"
          style={{
            background: `repeating-linear-gradient(45deg, ${color} 0 2px, transparent 2px 4px)`,
          }}
        />
      )
    case 'dot':
    case 'hollow':
      return (
        <svg width="10" height="10" aria-hidden>
          <circle
            cx="5"
            cy="5"
            r="3.5"
            fill={kind === 'dot' ? color : 'none'}
            stroke={color}
            strokeWidth="1.5"
          />
        </svg>
      )
    default:
      return (
        <svg width="16" height="4" aria-hidden>
          <line
            x1="1"
            y1="2"
            x2="15"
            y2="2"
            stroke={color}
            strokeWidth={kind === 'line' ? 2 : 1.5}
            strokeDasharray={kind === 'dashed' ? '4 3' : undefined}
            strokeLinecap="round"
          />
        </svg>
      )
  }
}

export interface KeyItem {
  label: string
  kind: KeyKind
  color: string
}

/** The legend under a chart: a mark beside each label; text stays in text colours. */
export function ChartKey({ items }: { items: KeyItem[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <KeyMark kind={item.kind} color={item.color} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

/** One row in a chart tooltip: a mark, a name and a mono value. */
export function TipRow({
  label,
  value,
  color,
  kind = 'swatch',
}: {
  label: string
  value: string
  color?: string
  kind?: KeyKind
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {color && <KeyMark kind={kind} color={color} />}
        {label}
      </span>
      <span className="font-mono tabular-nums text-foreground">{value}</span>
    </div>
  )
}
