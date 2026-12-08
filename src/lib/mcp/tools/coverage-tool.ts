import { z } from 'zod'
import { bankStatus } from '@/lib/bank/status'
import { reconcile } from '@/lib/finance/balances'
import { defaultPeriod, money, resolvePeriod } from '../common'
import { accountMonths, coverageFor } from '../coverage'
import { defineTool } from './types'

export const getDataCoverage = defineTool({
  name: 'get_data_coverage',
  title: 'Data coverage',
  description:
    'Which months and accounts have imported transactions, gaps and partial months, bank-feed status, last imports and balance reconciliation. Call this before drawing conclusions about a period.',
  inputSchema: {
    from: z.string().optional().describe('YYYY-MM-DD; default 18 months ago'),
    to: z.string().optional().describe('YYYY-MM-DD; default today (NZ)'),
  },
  async run(args, { data, today }) {
    const period = resolvePeriod(args, 1461, defaultPeriod(18, today))
    const [snapshot, accounts, imports, balances] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
      data.imports(),
      data.balances(),
    ])
    const perAccount = accountMonths(accounts, snapshot, period, today)
    const spans = reconcile(
      balances.filter((b) => b.as_of_date >= period.from && b.as_of_date <= period.to),
      snapshot.transactions
    )
    const result = {
      period,
      accounts: perAccount.map((a) => {
        const rows = snapshot.transactions.filter((t) => t.account_id === a.account.id)
        const link = snapshot.bankLinks?.find((l) => l.account_id === a.account.id)
        const sources: Record<string, number> = {}
        for (const t of rows) {
          const source = (t as { source?: string | null }).source ?? 'unknown'
          sources[source] = (sources[source] ?? 0) + 1
        }
        return {
          account_id: a.account.id,
          name: a.account.name,
          type: a.account.type,
          institution: a.account.institution,
          transaction_count: rows.length,
          sources,
          first_date: a.first,
          last_date: a.last,
          months: [...a.counts].map(([month, count]) => ({ month, count })),
          gap_months: a.gapMonths,
          possibly_partial_months: a.partialMonths,
          bank_feed: link ? { status: bankStatus(link), history_from: link.cutover_date } : null,
          last_import_at: imports.find((i) => i.account_id === a.account.id)?.imported_at ?? null,
          reconciliation: spans
            .filter((s) => s.account_id === a.account.id)
            .map((s) => ({
              from: s.from.as_of_date,
              to: s.to.as_of_date,
              status: s.status,
              unexplained_cents: s.unexplained_cents,
              unexplained: money(s.unexplained_cents),
            })),
        }
      }),
      uncategorised_by_month: Object.fromEntries(
        [...(perAccount[0]?.counts.keys() ?? [])].map((m) => [
          m,
          snapshot.transactions.filter((t) => t.date.startsWith(m) && !t.category_id).length,
        ])
      ),
      coverage: await coverageFor(data, accounts, snapshot, period, today, balances),
    }
    return {
      result,
      rows: result.accounts.length,
      logParams: { from: period.from, to: period.to },
    }
  },
})
