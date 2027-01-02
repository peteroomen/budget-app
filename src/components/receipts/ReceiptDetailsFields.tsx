import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface Details {
  store: string
  date: string
  total: string
}

interface Props {
  details: Details
  onChange: (details: Details) => void
  disabled: boolean
}

const FIELDS = [
  { key: 'store', label: 'Store', props: { maxLength: 120 } },
  { key: 'date', label: 'Date', props: { type: 'date' } },
  { key: 'total', label: 'Amount paid', props: { inputMode: 'decimal' } },
] as const

export function ReceiptDetailsFields({ details, onChange, disabled }: Props) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {FIELDS.map(({ key, label, props }) => (
        <div key={key} className="space-y-1.5 first:col-span-2 sm:first:col-span-1">
          <Label htmlFor={key}>{label}</Label>
          <Input
            id={key}
            className="h-10 text-base md:text-[13px]"
            value={details[key]}
            disabled={disabled}
            onChange={(e) => onChange({ ...details, [key]: e.target.value })}
            {...props}
          />
        </div>
      ))}
    </div>
  )
}
