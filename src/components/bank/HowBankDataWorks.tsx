import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

const POINTS: [string, string][] = [
  [
    'Where it comes from',
    'Akahu reads your ANZ account through ANZ open banking. Tide asks Akahu for new transactions every morning, and when you select Sync now.',
  ],
  [
    'Why it lags',
    'Akahu checks ANZ about once a day. The balance is current, but cleared transactions often arrive a day later. Card purchases appear only after they clear at ANZ.',
  ],
  [
    'Balance checks',
    'Tide compares each balance with the one before it. The change should equal the transactions in between. A difference for the latest day usually means transactions are still on their way. A difference that stays usually means a missing or duplicated statement.',
  ],
  [
    'What Tide can backfill',
    'The bank feed imports from the start date you chose when you linked the account. For earlier dates, import ANZ statements (CSV or PDF). Tide skips exact duplicates; check the preview when a statement overlaps data you already have.',
  ],
  [
    'Accounts Akahu cannot see',
    'Akahu only shares the accounts you pick for the Personal App. Add others in Akahu, then link them here.',
  ],
]

export function HowBankDataWorks() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          How bank data works
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>How bank data works</DialogTitle>
          <DialogDescription>Why numbers can lag, and how to fill gaps.</DialogDescription>
        </DialogHeader>
        <dl className="space-y-3 text-sm">
          {POINTS.map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium">{term}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
