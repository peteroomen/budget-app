'use client'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { BrandPeriod } from '@/lib/finance/focus-detail-view'
import type { BrandRow } from '@/lib/finance/focus-detail'
import { formatWholeNZD, shortMonth } from '../format'

const trips = (n: number) => `${n} trip${n === 1 ? '' : 's'}`

function Now({ row }: { row: BrandRow }) {
  if (!row.trips) return <span className="text-muted-foreground">–</span>
  return (
    <>
      {trips(row.trips)}
      {row.average_cents !== null && <>, {formatWholeNZD(row.average_cents)} avg</>}
    </>
  )
}

function Before({ row }: { row: BrandRow }) {
  if (row.baseline_trips === null || !row.baseline_trips)
    return <span className="text-muted-foreground">–</span>
  return (
    <>
      {row.baseline_trips.toFixed(1)} trips
      {row.baseline_average_cents !== null && (
        <>, {formatWholeNZD(row.baseline_average_cents)} avg</>
      )}
    </>
  )
}

function BrandTable({ period, hasBaseline }: { period: BrandPeriod; hasBaseline: boolean }) {
  if (!period.rows.length)
    return <p className="py-3 text-sm text-muted-foreground">No purchases in this category.</p>
  return (
    <Table className="text-[13px]">
      <TableHeader>
        <TableRow>
          <TableHead className="h-8 px-2">Brand</TableHead>
          <TableHead className="h-8 px-2 text-right">
            {shortMonth(period.month)}
            {period.partial ? ' so far' : ''}
          </TableHead>
          {hasBaseline && <TableHead className="h-8 px-2 text-right">Old normal</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {period.rows.map((row) => (
          <TableRow key={row.brand}>
            <TableCell className="px-2 py-2 font-medium">
              {row.brand}
              {row.folded > 0 && (
                <span className="font-normal text-muted-foreground"> ({row.folded})</span>
              )}
            </TableCell>
            <TableCell className="px-2 py-2 text-right">
              <div className="font-mono tabular-nums">{formatWholeNZD(row.spent_cents)}</div>
              <div className="text-[11.5px] text-muted-foreground">
                <Now row={row} />
              </div>
            </TableCell>
            {hasBaseline && (
              <TableCell className="px-2 py-2 text-right">
                <div className="font-mono tabular-nums">
                  {formatWholeNZD(row.baseline_spent_cents ?? 0)}
                </div>
                <div className="text-[11.5px] text-muted-foreground">
                  <Before row={row} />
                </div>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Brands this month (or last month) against the baseline months' monthly average. */
export function FocusBrands({
  periods,
  hasBaseline,
}: {
  periods: BrandPeriod[]
  hasBaseline: boolean
}) {
  const [current] = periods
  if (!current) return null
  return (
    <Tabs defaultValue={current.month}>
      <TabsList>
        {periods.map((p) => (
          <TabsTrigger key={p.month} value={p.month}>
            {shortMonth(p.month)}
            {p.partial ? ' so far' : ''}
          </TabsTrigger>
        ))}
      </TabsList>
      {periods.map((p) => (
        <TabsContent key={p.month} value={p.month}>
          <BrandTable period={p} hasBaseline={hasBaseline} />
        </TabsContent>
      ))}
    </Tabs>
  )
}
