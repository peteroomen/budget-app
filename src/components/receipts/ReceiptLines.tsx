'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { lineCents, newLine, type Line } from './edit-state'
import { money } from './format'

interface Props {
  lines: Line[]
  onChange: (lines: Line[]) => void
  disabled: boolean
}

export function ReceiptLines({ lines, onChange, disabled }: Props) {
  const [openKey, setOpenKey] = useState<string | null>(null)
  const count = lines.filter((l) => !l.removed).length

  function update(key: string, change: Partial<Line>) {
    onChange(lines.map((l) => (l.key === key ? { ...l, ...change } : l)))
  }

  function remove(line: Line) {
    if (line.id) update(line.key, { removed: true })
    else onChange(lines.filter((l) => l !== line))
  }

  function add() {
    const line = newLine()
    onChange([...lines, line])
    setOpenKey(line.key)
  }

  return (
    <section aria-label="Lines">
      <div className="flex items-baseline justify-between gap-3 border-b pb-1">
        <h2 className="font-display text-body-sm font-semibold">
          {count} {count === 1 ? 'line' : 'lines'}
        </h2>
        {count > 0 && <p className="text-label text-muted-foreground">Tap a line to change it</p>}
      </div>
      <ul className="divide-y">
        {lines.map((line) => (
          <li key={line.key}>
            {line.removed ? (
              <div className="flex min-h-11 items-center gap-3">
                <p className="min-w-0 flex-1 truncate text-body-sm text-muted-foreground line-through">
                  {line.name}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => update(line.key, { removed: false })}
                >
                  Put back
                </Button>
              </div>
            ) : openKey === line.key ? (
              <EditLine
                line={line}
                disabled={disabled}
                onChange={(change) => update(line.key, change)}
                onRemove={() => remove(line)}
                onDone={() => setOpenKey(null)}
              />
            ) : (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setOpenKey(line.key)}
                className="flex min-h-11 w-full items-center gap-3 rounded-sm py-1.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0 flex-1 text-body-sm first-letter:uppercase">
                  {line.name || 'No name'}{' '}
                  <span className="text-muted-foreground">{line.detail}</span>
                </span>
                {line.unsure && <Badge variant="warn">Unsure</Badge>}
                <span className="font-mono text-body-sm tabular-nums">
                  {money(lineCents(line))}
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        className="mt-1 h-11 px-1 text-primary"
        disabled={disabled}
        onClick={add}
      >
        <Plus />
        Add a missing line
      </Button>
    </section>
  )
}

interface EditLineProps {
  line: Line
  disabled: boolean
  onChange: (change: Partial<Line>) => void
  onRemove: () => void
  onDone: () => void
}

function EditLine({ line, disabled, onChange, onRemove, onDone }: EditLineProps) {
  const done = (e: React.KeyboardEvent) => e.key === 'Enter' && onDone()
  return (
    <div className="space-y-2 py-2.5">
      <div className="flex gap-2">
        <Input
          aria-label="Item"
          className="h-10 text-base md:text-[13px]"
          value={line.name}
          maxLength={120}
          autoFocus={!line.id}
          disabled={disabled}
          onChange={(e) => onChange({ name: e.target.value })}
          onKeyDown={done}
        />
        <Input
          aria-label="Price"
          className="h-10 w-24 shrink-0 text-right font-mono text-base tabular-nums md:text-[13px]"
          value={line.amount}
          placeholder="0.00"
          inputMode={line.amount.startsWith('-') ? 'text' : 'decimal'}
          autoFocus={line.id !== null}
          disabled={disabled}
          onChange={(e) => onChange({ amount: e.target.value })}
          onKeyDown={done}
        />
      </div>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-mono text-label text-muted-foreground">
          {line.rawText}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="h-9 text-destructive"
          disabled={disabled}
          onClick={onRemove}
        >
          Remove
        </Button>
        <Button variant="outline" size="sm" className="h-9" disabled={disabled} onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}
