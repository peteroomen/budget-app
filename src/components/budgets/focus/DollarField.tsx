import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface DollarFieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  hint?: React.ReactNode
}

/** A labelled NZD amount input with a "$" prefix and tabular figures. */
export function DollarField({ id, label, value, onChange, hint }: DollarFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          $
        </span>
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="pl-7 font-mono tabular-nums"
        />
      </div>
      {hint && <div className="text-[11.5px] text-muted-foreground">{hint}</div>}
    </div>
  )
}
