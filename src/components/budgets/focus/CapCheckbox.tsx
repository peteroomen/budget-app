import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'

interface CapCheckboxProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** When set, a hidden `set_cap` input carries the choice into a server-action form. */
  name?: string
}

/** "Also set the budget cap to this", ticked by default so Budgets shows the same number. */
export function CapCheckbox({ checked, onCheckedChange, name }: CapCheckboxProps) {
  return (
    <div className="flex items-start gap-2.5">
      {name && <input type="hidden" name={name} value={checked ? 'true' : 'false'} />}
      <Checkbox
        id="focus-set-cap"
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        className="mt-0.5"
      />
      <div className="space-y-0.5">
        <Label htmlFor="focus-set-cap">Also set the budget cap to this</Label>
        <p className="text-[11.5px] text-muted-foreground">
          The cap is a standing value for every month; the target is kept on the goal.
        </p>
      </div>
    </div>
  )
}
