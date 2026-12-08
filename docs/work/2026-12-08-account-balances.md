# Stored account balances (slice 0 of the Claude connector)

**Date:** 2026-12-08
**Branch (when built):** `feature/account-balances`
**Roadmap:** "Next enhancements" item 3, slice 0. Its parent plan is `docs/mcp-connector-plan.md`.
**Status:** built 2026-12-08 on `feature/account-balances`. Step 0 (the real Akahu response check) moved to after deploy, because the owner had no computer access; see "What actually happened".

### Decisions (2026-12-08)

| Question                 | Decision                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Savings                  | **Link it to Akahu** (operator step on Settings → Bank after this ships). Its balance then records automatically, and transactions import from its cutover. |
| Reconciliation tolerance | **$1**, flat (the pending allowance was removed on 2026-12-09; see the follow-up below).                                                                    |
| Statement anchors        | **Typed by hand** from old statements through the manual dialog. PDF extraction stays deferred.                                                             |
| Akahu response           | **Check a real response before building** (step 0 below).                                                                                                   |

## Goal

Tide knows each account's real balance and when it was true. That lets the app (and Claude,
later) answer "how much do we actually have?". It also adds a check the app has never had: if
the balance moved by more than the imported transactions explain, data is missing.

## Where we are today

- `accounts` has no balance column. Nothing in the database stores a balance.
- **Akahu returns a balance** on every account read. `parseAccount()` in `src/lib/bank/akahu.ts`
  only checks that `balance.currency === 'NZD'` and then drops the value. The daily sync already
  calls `provider.account()` twice per run (`src/lib/bank/sync.ts`), so capturing the balance
  costs no extra API calls.
- **Statements:** ANZ CSV exports have no balance column (`bank-formats.ts`); Westpac's does. The
  PDF import prompt tells Claude to _exclude_ opening and closing balances
  (`src/lib/actions/import.ts:115`).
- **Production, read-only check on 2026-12-08:**

  | Account               | Type     | Akahu link                                                                | Transactions                                                         |
  | --------------------- | -------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------- |
  | Shared Spending (ANZ) | spending | Yes, `Spending · 4-00`, cutover 2026-12-05, last recent import 2026-12-08 | 672 CSV + 161 PDF, 2026-04-01 to 2026-12-04, no bank-source rows yet |
  | Savings (ANZ)         | saving   | Not linked                                                                | None                                                                 |

## Why this matters beyond the connector

| Area                        | Benefit                                                                                                                                                                                                                                                                                                                                       | Consequence to handle                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage and gaps           | **Balance reconciliation.** Between two known balances, `later − earlier` should equal the sum of transactions in between. A mismatch is unexplained money: missing statements (Sept/Oct), partial imports (July stops 9 Jul), or duplicates. This is the strongest gap signal the app could have, and it checks the Akahu backfill directly. | Pending transactions and timing (balance read time vs settled date) cause small expected differences, so a tolerance and a clear status are needed. |
| Net position                | "What do we have across accounts?" (Phase 5's "Multi-account view" item).                                                                                                                                                                                                                                                                     | Savings has no data; it needs a balance source (link it in Akahu, or enter it by hand).                                                             |
| Chat, summary, weekly email | Balance context ("spending is up, but the account is still $X above last month").                                                                                                                                                                                                                                                             | Out of scope for slice 0. Wiring balances into prompts is a separate change, and the email stays behind its flag.                                   |
| Transfers                   | Savings balance going up while spending's goes down confirms transfers.                                                                                                                                                                                                                                                                       | Not in this slice.                                                                                                                                  |
| Alerts                      | Low-balance push alerts become possible.                                                                                                                                                                                                                                                                                                      | Push stays behind `PUSH_NOTIFICATIONS_ENABLED`; not in this slice.                                                                                  |
| Security                    | Balances are more sensitive than category totals.                                                                                                                                                                                                                                                                                             | Household RLS as for transactions. The connector's read-only guard must cover the new table (connector slice B).                                    |

## Approach

### Data model: a balance history table, not a column

`public.account_balances`, one row per observation:

| Column          | Type        | Notes                                                                                                   |
| --------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| id              | uuid PK     |                                                                                                         |
| account_id      | uuid        | FK → accounts, cascade delete, not null                                                                 |
| household_id    | uuid        | FK → households, not null; must match the account (trigger, as for other tables)                        |
| as_of           | timestamptz | When the balance was true: Akahu's `refreshed.balance`, or end of day for statements and manual entries |
| as_of_date      | date        | The NZ calendar date of `as_of`. The balance is **after** all of that day's settled transactions.       |
| balance_cents   | bigint      | Signed. Negative means overdrawn. Integer cents.                                                        |
| available_cents | bigint      | Nullable. Akahu `balance.available` (includes pending and overdraft).                                   |
| source          | text        | `akahu` \| `manual` \| `statement`                                                                      |
| note            | text        | Nullable, for example "ANZ statement closing balance"                                                   |
| created_by      | uuid        | Nullable. The user, for manual entries.                                                                 |
| created_at      | timestamptz |                                                                                                         |

- Unique on `(account_id, as_of_date, source)`: one Akahu balance per account per day, updated
  in place by later syncs that day. A manual and an Akahu value for the same day can coexist, and
  the difference between them is itself a reconciliation signal.
- Read: RLS lets household members `select` through the account's household, as for
  transactions. Write:
  - **Akahu rows:** written only by a service-role RPC `record_bank_balance(p_link, p_as_of,
p_balance, p_available)`, called from `syncLink` after `finish_bank_sync`. Execute is revoked
    from client roles, as for the other bank RPCs.
  - **Manual and statement rows:** written by an authenticated `security definer` RPC
    `set_account_balance(p_account, p_date, p_balance_cents, p_note)`. It checks account
    ownership via `get_my_household_id()`, and also a date not in the future and not before 2000. A matching `delete_account_balance(p_id)` handles manual and statement rows only.
- History, not overwrite: every day of the daily sync adds one Akahu point, so balance trends
  build up from day one.

### Sources (v1)

1. **Akahu (automatic).** Extend `parseAccount` to return `balanceCents`, `availableCents` and
   `balanceRefreshedAt` (`refreshed.balance`, falling back to `refreshed.transactions`). Validate
   them like transaction amounts: finite numbers and exact cents. A malformed balance is skipped
   and logged, and never fails the transaction sync. `syncLink` records the balance from the
   `after` read it already makes. **Field names and pending semantics must be checked against a
   real response** (see open questions). Only linked accounts get this, and only once
   `BANK_SYNC_ENABLED` is on in production; manual "sync now" also records.
2. **Manual entry.** On Settings → Accounts, each `AccountCard` gets a "Set balance" dialog: amount,
   as-of date (default today), optional note. This covers Savings, and lets you type closing
   balances from old PDF statements to create anchors for the April–November history. That is
   how the July, September and October gaps get measured.
3. **Statement balances (deferred).** Asking the PDF parser for opening and closing balances
   touches the import pipeline and its Claude prompt. Manual entry covers the same need for a
   handful of statements. Revisit only if typing them becomes tedious.

### Derived figures (pure functions, `src/lib/finance/balances.ts`)

- `latestBalance(points)`: newest point per account (Akahu wins over manual for the same day).
  Shows `as_of` and the source, and is stale after 36 h for Akahu (reuses the `bankStatus`
  freshness idea).
- `reconcile(points, transactions)`: for each pair of consecutive anchor points on an account,
  `expected = earlier + Σ amount_cents (earlier.as_of_date, later.as_of_date]`. It uses
  **all non-removed transactions, including transfers**, because a balance is real cash
  movement, unlike spending analysis. It returns
  `{ from, to, expected_cents, actual_cents, unexplained_cents, status: 'ok'|'small'|'gap' }`,
  where `small` means within a tolerance (default $1, plus any `available − current` pending
  amount on Akahu points).
- `balanceSeries(points, transactions, from, to)`: daily balance worked backwards from the
  nearest anchor. Used later for trends and the connector; computed only within a reconciled
  (`ok`) span, so a gap never produces an invented balance.

### UI (small)

- **Settings → Accounts card:** balance, "as of 8 Dec, 6:10am · from ANZ" (or "entered
  manually"), a stale badge, and the "Set balance" dialog.
- **Reconciliation list** under each account card (collapsed): one row per anchor pair with the
  unexplained amount, for example "1 Jul → 31 Jul: $2,140 unexplained (July statement looks
  partial)". Shown only when an account has two or more anchors.
- No dashboard card in this slice. The multi-account view is a separate Phase 5 item, and it gets
  easier once this exists.

### Connector follow-through (in the connector plan, not built here)

- `get_account_activity` returns `balance` (latest point) and reconciliation results.
- `get_data_coverage` includes `unexplained_cents` gaps as coverage warnings.
- The connector's slice B read-only guard adds `account_balances` and the two balance RPCs to its
  lists.

## Steps

1. Migration `YYYYMMDD000000_account_balances.sql`: table, constraints, household-match
   trigger, RLS select policy, `record_bank_balance` (service role) and `set_account_balance` /
   `delete_account_balance` (authenticated, ownership-checked). The migration runs with the
   deploy. Update `docs/schema/current.md`.
2. `akahu.ts`: parse and validate balance fields per the step 0 findings; unit tests with real-shaped fixtures, including
   missing `refreshed.balance`, non-NZD, fractional cents and negative (overdrawn) balances.
3. `sync.ts`: record the balance after a successful finish. A failure is logged with
   `logBankError` and doesn't affect the run result. Extend `tests/bank*.test.cjs`.
4. `src/lib/finance/balances.ts`, pure functions, plus `tests/finance.test.cjs` cases:
   reconciliation ok, a gap from a missing month, a duplicate import (negative unexplained),
   transfers included, removed rows excluded, Akahu and manual on the same day.
5. `src/lib/queries/balances.ts` (RLS read) and server actions `setAccountBalance` /
   `deleteAccountBalance` returning `{ data, error }`.
6. UI: `AccountCard` balance line, `SetBalanceDialog` (shadcn; amount through a controlled input
   into a hidden field), and a collapsed `ReconciliationList`. Each stays under 150 lines.
7. PGlite tests: household isolation, a client can't call `record_bank_balance`, a manual write
   to another household's account is refused, and a future date is refused.
8. Docs: schema, architecture (no new dependency), roadmap tick, this work log's "What
   happened".
9. `pnpm lint`, `pnpm type-check`, `pnpm test`. Revert any `tsconfig.json` change from `next lint`.

**Estimate:** about 1.5 days.

## Test plan (manual, after deploy)

- [ ] Akahu: after the next sync, Shared Spending shows a balance and "from ANZ" with today's
      time. A second sync the same day updates the same row; the next day adds a new one.
- [ ] Compare with the ANZ app: the balance matches the current (not available) balance.
- [ ] Manual: set Savings to today's balance; it shows "entered manually". Edit and delete work.
- [ ] Anchors: enter the closing balances from the 30 June and 31 July statements. The July pair
      shows a large unexplained amount (July stops 9 Jul). The June pair (complete CSV) shows
      `ok` or `small`.
- [ ] An Akahu point on 8 Dec and a manual point entered for 4 Dec reconcile across 5–8 Dec
      bank rows.
- [ ] Mobile width (375px): the card and dialog fit without horizontal scroll.

## Out of scope

- PDF opening and closing balance extraction.
- Balances in the chat context, monthly summary, weekly email or push alerts.
- Dashboard net-position card (Phase 5 multi-account view).
- Linking the Savings account to Akahu. Agreed, but it's an operator step on Settings → Bank after
  deploy, and it needs `BANK_SYNC_ENABLED` and the production activation in `docs/anz-setup.md`.
  Pick its cutover with the Akahu backfill item in mind: anything before the cutover comes only
  from statements or a later backfill.

## Step 0: check a real Akahu response (owner, before building)

**What Akahu's docs confirm** (developers.akahu.nz, "The account model" and the `GET /accounts/{id}`
reference, read 2026-12-08):

- `balance.currency` (required), `balance.current` (required, number), `balance.available`
  (optional), `balance.limit` (optional, only when the bank provides it) and `balance.overdrawn`
  (boolean).
- "A negative balance indicates the amount owed to the account issuer."
- `refreshed.balance` is "the ISO 8601 timestamp when the balance was last retrieved", separate
  from `refreshed.transactions`.

**What the docs don't say**, which only a real response can settle:

- Whether amounts are dollars as decimals. The examples suggest so, and transaction `amount` is
  already treated as dollars in `parseBankRow`.
- Whether `current` includes pending transactions, and how `available` differs. This decides what
  reconciliation compares against settled transactions.

**How to check (about 5 minutes, nothing written anywhere):** on your own machine, with the two
tokens from Vercel's env (`AKAHU_APP_TOKEN`, `AKAHU_USER_TOKEN`). This prints balances and
timestamps only, no transactions:

```bash
curl -s https://api.akahu.io/v1/accounts \
  -H "Authorization: Bearer $AKAHU_USER_TOKEN" -H "X-Akahu-Id: $AKAHU_APP_TOKEN" \
  | jq '.items[] | {name, type, status, balance, refreshed}'
```

Then compare with the ANZ app, ideally while a card purchase is still **pending**:

1. Does `current` equal ANZ's "Balance" or its "Available" figure?
2. Is the pending purchase reflected in `current`, in `available`, or in neither?
3. Are the values dollars (for example `1234.56`)?
4. Is `refreshed.balance` present for both Spending and Savings? Savings may appear even though it
   isn't linked in Tide yet.

Paste the answers, or the `jq` output with the numbers blurred if you prefer, and I'll lock the
parser and reconciliation rule:

- **If `current` excludes pending:** reconcile `current` against settled transactions; the
  tolerance stays $1.
- **If `current` includes pending:** reconcile against `current − pending`, where pending is
  estimated from `available` or skipped, and mark same-day points as approximate.

## Notes for the Akahu backfill item

`Akahu.identity()` already sets `earliestDate = access_granted_at − 730 days`, so the app assumes
about two years of history is available. That partly answers the backfill item's open question
about history depth. Confirm with Akahu for ANZ.

---

## What actually happened (2026-12-08)

**Step 0 moved to after deploy.** The owner couldn't run the curl check, so the build stores
everything needed to adjust afterwards rather than guessing:

- Both `balance.current` (stored as `balance_cents`) and `balance.available` (stored as
  `available_cents`) are kept, along with `refreshed.balance` (stored as `as_of`, falling back to
  `refreshed.transactions`).
- Amounts are read as dollars, like Akahu transaction amounts already are.
- Reconciliation compares settled transactions against `current`. Any difference between
  `available` and `current` widens that span's tolerance, so pending purchases can't produce a
  false "gap" either way.
- **Post-deploy check (on a phone):** after the first sync, compare Tide's balance with the ANZ
  app. If it matches ANZ's "Available" rather than "Balance", swap which field is stored. That is
  a one-line change in `parseBalance`.

**Simpler than the plan:**

- **No `household_id` column and no household-match trigger.** RLS reaches the household through
  `accounts`, so there's nothing to keep in sync.
- **Manual writes go through RLS policies, not `set_account_balance` / `delete_account_balance`
  RPCs.** Policies restrict authenticated writes to `source = 'manual'`, the caller's own
  `created_by` and active-household accounts. The server action validates the date (not in the
  future, not before 2000) and the amount (`parseMoney`), and sets `as_of` to the end of the NZ
  day.
- **`source` is `akahu` | `manual` only.** Typed statement balances are manual entries with a
  note; `statement` can be added if PDF extraction ever lands.
- **`balanceSeries` is not built.** Nothing uses it yet; it belongs to the connector's
  `get_account_activity`.
- **Reconciliation lives in a "History" dialog** on each account card (shadcn Dialog), not a
  collapsible list, because there is no shadcn Collapsible in `components/ui`. The card shows a
  danger badge with the count of unexplained gaps.

**Behaviour:**

- `syncLink` records the balance from the first successful `provider.account()` read of each
  invocation. A failure is logged with `logBankError` and doesn't change the sync result; the
  balance is recorded even if transaction paging then fails.
- A malformed balance (missing `current`, fractional cents, non-numeric, over 10¹¹ dollars, or no
  usable timestamp) is dropped. `parseAccount` still returns the account, so linking and
  transaction sync never depend on it.
- One anchor per NZ day; Akahu wins over a manual entry on the same day.
- Reconciliation uses all non-removed transactions (transfers included) dated after the earlier
  anchor, up to and including the later one. Status is `ok` (exact), `small` (within $1 plus the
  pending allowance) or `gap`.
- Reconciliation reads `financial_snapshot`, so it covers at most the latest 1460 days of
  anchors.

**Files:**

- Migration `supabase/migrations/20261208000000_account_balances.sql`.
- `src/lib/bank/akahu.ts` (`parseBalance`, `BankAccount.balance`) and `src/lib/bank/sync.ts`
  (`recordBalance`).
- `src/lib/finance/balances.ts` (pure), `src/lib/queries/balances.ts`,
  `src/lib/actions/balances.ts`.
- UI: `src/components/accounts/{AccountBalanceSummary,SetBalanceDialog,BalanceHistoryDialog}.tsx`
  and `balance-format.ts`; `AccountCard` and `AccountsContent` wiring; the settings page loads
  balances and shows "Balances are unavailable" if that load fails.
- Tests: `tests/balances.test.cjs` (reconciliation, anchors, parsing),
  `tests/balances-database.test.cjs` (RLS, service-only bank rows, newer-only upsert), and an
  extended worker test in `tests/bank-database.test.cjs` (the balance is recorded during a real
  sync run).

**Verification:** `pnpm test` gives 90/90. `pnpm lint` is clean. `pnpm type-check` passes once
`next-env.d.ts` exists. `pnpm build` succeeds. The `tsconfig.json` changes from lint and build
were reverted. The UI has not been checked in a browser here: this sandbox has no Supabase
credentials, so the settings page can't render real data.

---

## Follow-up (2026-12-09): first live sync

- **Akahu's `balance.current` is ANZ's settled "Balance".** On 8 Dec 9:51 pm the feed gave
  current −$1,730.65 and available $269.35. That's a $2,000 overdraft, so `available − current`
  is mostly the **overdraft limit**, not pending purchases.
- **Bug fixed:** reconciliation had widened the tolerance by `available − current`, so any span
  touching a bank-feed balance would silently accept up to $2,000 of missing money. The
  allowance is removed; the tolerance is a flat $1 (`fix/balance-reconcile-tolerance`).
- **First real span:** the manual −$1,738.65 at the end of 9 Dec, with no transactions after the
  8 Dec feed reading, now shows an $8 unexplained gap. That's a pending purchase or a typo, and it
  resolves on the next sync.
- The card shows the newest anchor. Akahu's balance only becomes the newest once Akahu refreshes
  after a same-day manual entry.
