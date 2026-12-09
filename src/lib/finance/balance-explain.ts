import type { ReconcileSpan } from './balances'

export interface SpanExplanation {
  label: string
  summary: string
  causes: string[]
}

const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })
const money = (cents: number) => nzd.format(Math.abs(cents) / 100)

/** Plain-language reading of one balance check, with the likely causes of a difference. */
export function explainSpan(span: ReconcileSpan): SpanExplanation {
  const amount = money(span.unexplained_cents)
  const up = span.unexplained_cents > 0
  switch (span.status) {
    case 'ok':
      return {
        label: 'Matches',
        summary: 'The transactions explain the balance change.',
        causes: [],
      }
    case 'small':
      return {
        label: 'Within $1',
        summary: `Off by ${amount}, which is close enough to ignore.`,
        causes: [],
      }
    case 'waiting':
      return {
        label: 'Waiting for transactions',
        summary: `The bank balance already includes ${amount} of activity whose transactions have not arrived yet. This usually clears after the next daily sync.`,
        causes: [],
      }
    case 'gap':
      return {
        label: 'Needs a look',
        summary: `The balance went ${up ? 'up' : 'down'} ${amount} more than the imported transactions explain.`,
        causes: up
          ? [
              'Money came in that is not imported, for example a missing statement.',
              'A spending transaction was imported twice.',
              'A manually entered balance is wrong.',
            ]
          : [
              'Spending that is not imported, for example a missing statement.',
              'Income or a transfer in was imported twice.',
              'A manually entered balance is wrong.',
            ],
      }
  }
}
