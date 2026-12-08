# Plan: Tide MCP server / Claude custom connector

Date: 2026-12-08 · Status: **approach agreed 2026-12-08; on the roadmap as the next item; no
code yet.** Slice 0 (stored account balances) gets its own plan first.

### Decisions (2026-12-08)

| Question                 | Decision                                                                                                                                                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account balances         | **Slice 0**, planned separately: stored balances affect more of the app than the connector. `get_account_activity` returns balances once slice 0 has shipped (§3).                                                            |
| Roadmap                  | Added as the next item in `docs/roadmap.md` ("Next enhancements").                                                                                                                                                            |
| Supabase plan            | The project is on the **Free plan**. Supabase lists the OAuth 2.1 Server (public beta since Nov 2025) as included on Free at no separate charge. OAuth sign-ins count toward MAU (50k on Free). Beta risk noted in §2.        |
| Claude OAuth client mode | Researched (§2): use Claude's **"Use your own OAuth client"** option with a client pre-registered in Supabase. Supabase's docs don't list support for Claude's preferred CIMD method, and DCR stays off.                      |
| Transaction notes        | **Included** in tool output (as in the in-app chat), and treated as untrusted text.                                                                                                                                           |
| Who can connect          | **Owner only (Peter)**, changed 2026-12-08: Megan doesn't use Claude. Enforced by a user allowlist (`MCP_ALLOWED_USER_IDS`) at consent and on every request. Adding her later means adding her user ID; nothing else changes. |
| Audit log                | **Yes**: an `mcp_call_log` table (§4).                                                                                                                                                                                        |
| Historical caps          | **Yes**: surface the archived per-month caps for months before the 2026-08-31 switch to standing caps (§3, tool 4).                                                                                                           |
| One-off thresholds       | **Accepted** as the starting rule; tune them against real data during slice D.                                                                                                                                                |

## Goal

Let the household owner ask Claude about the household's finances from claude.ai on web and
mobile, through a **read-only** remote MCP server. The server must:

- show only the signed-in user's active household, enforced by RLS on the user's own token,
  never the service role;
- not need the user to approve each call, because every tool is read-only and safe to allow
  always;
- give the same figures as the app (dashboard, budgets, summary, chat) for the same period;
- say when data is missing, for example statements not imported for Sept/Oct 2026, so a gap is
  never read as low spending.

The first real question was "How did we do last month on groceries vs budget?". Answering it
needs the category total for the month against the standing cap, the merchants behind it, any
large one-offs (a Costco Christmas shop) and whether the month has full data. Questions like
"how are our finances going?" and comparisons with outside benchmarks are likely next.

> Roadmap: "Next enhancements" item 3 (with slice 0 first). When building, write ADR 010 and a
> work log `docs/work/YYYY-MM-DD-mcp-connector.md`.

---

## 0. How the app computes figures today (the rules the tools must follow)

I read these from the code. The MCP tools must reuse these functions, not reimplement them.

| Concern                   | Where                                                                                                                                                                                                      | Rule                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data source for reporting | `financial_snapshot(p_from, p_to)` RPC (`supabase/migrations/20260907000000_financial_reliability.sql`, amended in `20260918000000_anz_bank_sync.sql`); TS wrapper `src/lib/queries/financial-snapshot.ts` | `security invoker`, so RLS applies. Returns active household, all categories, expense caps, `bankLinks` and every transaction in the range as **one JSON value**, so PostgREST's row limit cannot truncate it. The range can be at most 1461 days.                                                       |
| Removed rows              | Same RPC; `src/lib/queries/transactions.ts`, `actions/recurring.ts`, `actions/import.ts`                                                                                                                   | `bank_removed_at is not null` rows are excluded from every financial read. Any direct `.from('transactions')` query in the MCP code must add `.is('bank_removed_at', null)`.                                                                                                                             |
| Sign                      | DB convention                                                                                                                                                                                              | `amount_cents` is signed integer NZD cents. Negative means a debit.                                                                                                                                                                                                                                      |
| Spend                     | `expenseCents()` in `src/lib/finance/amounts.ts`                                                                                                                                                           | Transfer or income category gives 0. Expense category gives `-amount`, so an expense-category **credit is a refund and reduces spend** (a category total can go negative). Uncategorised gives `max(0, -amount)`, so an uncategorised debit counts as spend.                                             |
| Income                    | `incomeCents()`                                                                                                                                                                                            | Transfer or expense category gives 0. Income category gives `amount`, so an income-category **debit reverses income**. Uncategorised gives `max(0, amount)`, so an uncategorised credit counts as **provisional income** that callers must label. `received_income_cents` counts income-typed rows only. |
| Transfers                 | `categories.type = 'transfer'` (for example "Savings Transfer", plus user-defined ones)                                                                                                                    | Excluded from income, spend, category charts, top merchants, recurring and fixed costs. Transfers are classified by the category's **current** type, so recategorising one changes history.                                                                                                              |
| Budgets                   | `getBudgetsWithActuals` / `capTargets` in `src/lib/queries/budgets.ts`; ADR 003                                                                                                                            | **Standing caps**: one cap per expense category, applied to every month. The old monthly caps are archived in `archive.budgets_monthly`, which is not exposed. The tools return the archived monthly cap for months before 2026-09 (see §3).                                                             |
| Budget state              | `budgetState()`                                                                                                                                                                                            | `over` / `at` / `approaching` (≥80%) / `percent`; a 0 cap with any spend counts as 100% progress.                                                                                                                                                                                                        |
| Merchant key              | dashboard, summary, chat                                                                                                                                                                                   | `merchant_name ?? description`. `merchant_name` is already normalised (`src/lib/parsers/normalise.ts`).                                                                                                                                                                                                  |
| Partial month             | `monthStatus()` in `src/lib/utils/month.ts`; `summaryFromSnapshot()` in `src/lib/finance/summary-calc.ts`                                                                                                  | Months are calendar months in **Pacific/Auckland**. A month in progress is compared with the prior month cut off at the same day of the month.                                                                                                                                                           |
| Recurring                 | `is_recurring` flag. Detection is in `actions/recurring.ts`: same account and merchant, at least 2 distinct months, amounts within 10%, debits only, transfers and income excluded.                        | Readers sum `expenseCents` of flagged rows.                                                                                                                                                                                                                                                              |
| Bank freshness            | `bankStatus` / `bankWarnings` / `bankContext` in `src/lib/bank/status.ts`                                                                                                                                  | Stale, paused or incomplete feeds produce warnings. The prompt rule is: "do not interpret low spending or missing income as financial performance".                                                                                                                                                      |
| Account balances          | (none)                                                                                                                                                                                                     | **No balance is stored.** `accounts` has no balance column. Akahu's balance is validated in `lib/bank/akahu.ts` but not persisted, and PDF and CSV closing balances are dropped at import. Slice 0 addresses this (separate plan).                                                                       |

---

## 1. Hosting: inside the existing Next.js app (recommended)

**Recommendation:** run a stateless Streamable HTTP MCP endpoint in the existing Next.js app on
Vercel, using Vercel's `mcp-handler` adapter (with `@modelcontextprotocol/sdk`).

|                                                                                            | In-app route (`mcp-handler`)                                                            | Separate service (Cloudflare Worker, Fly, etc.)                              |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Reuses `financial_snapshot`, `amounts.ts`, `summary-calc.ts`, `month.ts`, `bank/status.ts` | Directly, same build                                                                    | Copies the code or needs a shared package, so figures can drift from the app |
| Deploy, env, secrets                                                                       | Same Vercel project and env vars; deploys with the app (migrations run with the deploy) | Second deploy pipeline, second set of secrets                                |
| OAuth consent UI                                                                           | Must live in a web app with the Supabase session anyway, so it fits here                | Still needs the Next.js app for consent, so it spans two places              |
| Cost and ops                                                                               | No extra cost                                                                           | Another thing to run                                                         |
| Isolation                                                                                  | Shares the app's blast radius (mitigated by read-only design and DB guard, §4)          | Better isolation                                                             |

Shape:

- `src/app/api/mcp/[transport]/route.ts`: `createMcpHandler(registerTools, {}, { basePath: '/api/mcp', maxDuration: 30, disableSse: true })`,
  wrapped in `withMcpAuth(handler, verifyToken, { required: true, resourceMetadataPath: '/.well-known/oauth-protected-resource' })`.
  Use Streamable HTTP only and stateless mode, so **no Redis** is needed (Redis is only used
  for the legacy SSE transport). The connector URL is `https://<app-domain>/api/mcp/mcp`.
- `src/app/.well-known/oauth-protected-resource/route.ts`: `protectedResourceHandler({ authServerUrls: ['https://ynsywxqgtsubzhibdjdz.supabase.co/auth/v1'] })`.
  Vercel's framework root is `src/`, so this must sit under `src/app`, not repo-root `public/`.
- `src/app/oauth/consent/page.tsx`: consent screen (§2).
- `src/lib/mcp/`: `server.ts` (registers tools), `auth.ts` (token verification and DB client),
  `tools/*.ts` (pure calculators over a `FinancialSnapshot`, plus thin handlers).
- **Middleware** (`src/lib/supabase/middleware.ts`): add `/api/mcp` and `/.well-known/` to
  `SELF_AUTH_PATHS`. Without that they 307 to `/login` (see the CLAUDE.md gotcha). `/oauth/consent`
  stays cookie-authenticated, but the login redirect must preserve the return URL (today it drops
  it): add `?next=` support to `/login` and the auth callback, restricted to same-origin paths.

**Dependencies to add** (check against `docs/architecture.md`): `mcp-handler`,
`@modelcontextprotocol/sdk`. Confirm that both accept the project's `zod@4.4.3` before
committing. If they don't, keep tool schemas on the SDK's supported zod import and keep them
separate from the app's.

---

## 2. Auth: OAuth 2.1 with Supabase Auth as the authorization server

Claude custom connectors use the MCP authorization spec: OAuth 2.1 with PKCE, discovery through
protected-resource metadata, then authorization-server metadata. **Supabase Auth's OAuth 2.1
Server** covers the authorization-server side. Supabase's docs confirm it supports MCP
authentication, so no third-party identity provider is needed.

### Research findings (2026-12-08)

- **Supabase:** the OAuth 2.1 Server is in **public beta** and **included on the Free plan**.
  Supabase's MCP guide supports two client modes: a **pre-registered client** or **dynamic
  client registration** (DCR). It warns that DCR "allows any MCP client to register with your
  project". Supabase's docs don't mention CIMD (client ID metadata documents).
- **Claude custom connectors** offer three OAuth client modes when you add one:
  - _Use Claude's published identity_ (CIMD), which Claude recommends but the server must
    support;
  - _Register automatically_ (DCR);
  - _Use your own OAuth client_: enter a client ID, plus a secret if the server needs one.
    The redirect URL to register is **`https://claude.ai/api/mcp/auth_callback`**.

  Other constraints:
  - The server must be HTTPS on port 443.
  - OAuth settings **can't be edited** after adding: remove the connector and add it again.
  - Claude requests `offline_access` (refresh tokens) only when the authorization server's
    metadata lists it in `scopes_supported`. Check Supabase's discovery document. If it isn't
    listed, sessions may need reconnecting when the access token expires; test this in slice E.
  - Custom connectors are available on all Claude plans, but **Free is limited to one custom
    connector**.
  - Connections run from Anthropic's cloud for every Claude client, including the mobile apps.
  - Tool permissions per connector include "Always allow" and "Blocked". The docs don't say
    whether `readOnlyHint` changes prompting, so set Always allow by hand.

- **Decision:** pre-register one Supabase OAuth client for Claude and choose **"Use your own
  OAuth client"** in Claude. DCR stays off.
- **Beta risk:** the API names (`supabase.auth.oauth.*`) and dashboard paths may change. Pin the
  `@supabase/supabase-js` version used in slice C, and keep the consent page thin so a change
  stays local.

### Setup (operator, once)

1. Supabase Dashboard → Authentication → **OAuth Server**: enable it and set the Authorization
   Path to `/oauth/consent`. Make sure Site URL is the production app URL. Leave **Allow dynamic
   registration off**.
2. Move JWT signing to **asymmetric keys (ES256/RS256)** if it isn't already. Then the MCP route
   can verify tokens locally against `https://ynsywxqgtsubzhibdjdz.supabase.co/auth/v1/.well-known/jwks.json`
   with `supabase.auth.getClaims(token)`, with no network round trip per call. Supabase rotates
   keys with a standby key, so existing sessions keep working. Do it as its own step before
   slice C, and check that sign-in, the cron routes and the weekly email still work afterwards.
3. **Register the Claude OAuth client** (Authentication → OAuth Server → Clients): name
   `Claude`, redirect URI `https://claude.ai/api/mcp/auth_callback`, confidential client
   (`client_secret_post`, which is how Claude sends the secret). Record the client ID and secret in the operator's password manager
   only. Put the client ID in Vercel as `MCP_ALLOWED_CLIENT_IDS`.
4. Discovery: `https://ynsywxqgtsubzhibdjdz.supabase.co/.well-known/oauth-authorization-server/auth/v1`.
   Check that `scopes_supported` includes `offline_access`.

### Flow

1. Claude calls `/api/mcp/mcp` without a token. `withMcpAuth` returns 401 with
   `WWW-Authenticate: Bearer resource_metadata="https://<app>/.well-known/oauth-protected-resource"`.
2. Claude reads the metadata, finds Supabase as the authorization server and starts
   authorization code with PKCE.
3. Supabase redirects to `https://<app>/oauth/consent?authorization_id=…`. The page:
   - sends the user to `/login?next=…` if they have no session;
   - calls `supabase.auth.oauth.getAuthorizationDetails(authorization_id)`;
   - **refuses** unless the `client_id` is on an env allowlist (`MCP_ALLOWED_CLIENT_IDS`), the
     redirect URI is `https://claude.ai/api/mcp/auth_callback`, and the user has an active
     household (`get_my_household_id()` is not null), and the user ID is in
     `MCP_ALLOWED_USER_IDS` (owner only for now);
   - shows "Claude wants **read-only** access to <household name>" with Approve and Deny buttons,
     wired to `approveAuthorization` and `denyAuthorization`. These calls go through a server
     action (the rule against direct Supabase calls from components still applies).
4. Claude exchanges the code. The access token is a normal Supabase JWT (`sub`, `role:
authenticated`, `aud: authenticated`) plus **`client_id`**. Refresh tokens rotate per Supabase
   settings.

### Per-request verification and data scoping

`verifyToken(req, bearer)` in `src/lib/mcp/auth.ts`:

- `getClaims(bearer)` checks the signature, `exp` and `iss`. It must also check `role ===
'authenticated'`, that `client_id` is in `MCP_ALLOWED_CLIENT_IDS`, that `sub` is in `MCP_ALLOWED_USER_IDS`, and `aal` if MFA is later
  required. Anything else gets a 401.
- Returns `AuthInfo { token, clientId, scopes: ['tide:read'], extra: { userId } }`.

Tool handlers build a **per-request Supabase client with the anon key and the user's bearer
token** (`createClient(url, anonKey, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false } })`).
Every query therefore runs as `authenticated` with that user's `auth.uid()`. Existing RLS and
`get_my_household_id()` limit it to the **active household**. The service role key is never
imported under `src/lib/mcp/`, and a test enforces that (§4).

Refactor needed: `getFinancialSnapshot` is bound to the cookie client and React `cache`. Split it
into `snapshotWith(client, from, to)` (pure, client injected), with the existing cached cookie
wrapper calling that. The app's behaviour stays the same.

**Audience caveat:** Supabase tokens have `aud: authenticated`, so the token Claude holds also
works directly against PostgREST with the user's full privileges. That is why the read-only
guarantee is enforced **in the database** (§4), not only in the MCP code. Optionally, add a
Custom Access Token Hook that sets `aud` to the MCP resource URL for this `client_id`, and
validate it in `verifyToken`. Check first that PostgREST still accepts such tokens for RLS: it
needs `aud` to match the configured JWT audience, so the hook may break DB access. Treat this as
a spike, not a requirement.

---

## 3. Tools

### Shared conventions

- **Periods:** `month: "YYYY-MM"` or `from` / `to` (`YYYY-MM-DD`), resolved in Pacific/Auckland.
  "Last month" is computed by Claude, but every response echoes the resolved range. Ranges are
  capped at 1461 days by the RPC; the tools cap them at 24 months unless stated.
- **Money:** every amount is returned as integer `*_cents` **and** a formatted `"$1,234.56"`
  string, so the model never does float maths.
- **Coverage block on every aggregate tool:** `coverage: { complete: boolean, warnings: string[] }`
  built from (a) `bankWarnings(bankLinks)` and (b) months in range where **no account has any
  transaction**, or where an account that has data on both sides of the month has none in it.
  "No transactions for Sept 2026 or Oct 2026" must reach Claude even when the tool asked was
  `get_budget_vs_actual`.
- **Treatment block** (short static text in each tool description and in the server
  `instructions`): refunds reduce spend; transfers are excluded; uncategorised credits are
  provisional income; caps are standing values since 2026-08-31, and earlier months can also show
  their archived monthly cap; bank feeds hold settled transactions only.
- **Untrusted text:** merchant names, descriptions and notes come from bank statements. They are
  returned in fields named `description` / `merchant` / `note`, and the server instructions say
  they are data, never instructions. This is the same principle as ADR 006. It matters more on
  claude.ai, where other connectors (Gmail, Drive) can write. See §4.
- **Errors:** typed `{ error: { code, message } }` returned as `isError: true` tool results with a
  safe message: `invalid_range`, `no_household`, `unavailable`, `too_large`. Exceptions are never
  swallowed; they are logged with `console.error` server-side.
- All tools carry the annotations `readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, `openWorldHint: false`.

### Tool list (v1)

| #   | Tool                                                       | Input                                                                                                                                                                                                                     | Output (abridged)                                                                                                                                                                                                                                                                                                                                                                                               | Implementation                                                                                                                      |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `get_data_coverage`                                        | `from?`, `to?` (default last 18 months)                                                                                                                                                                                   | Per account: `name`, `type`, `institution`, `sources` (`csv`/`pdf`/`bank` counts), `first_date`, `last_date`, `months: [{month, tx_count}]`, `gap_months[]`, `bank_status` (from `bankStatus`), `last_import_at` (`import_history`). Household: `months_with_no_data[]`, `uncategorised_count` per month.                                                                                                       | Snapshot plus `accounts`, `import_history` and `bank_links` selects (RLS).                                                          |
| 2   | `get_financial_overview` ("how are we going")              | `from_month`, `to_month` (≤24)                                                                                                                                                                                            | Per month: `income_cents` (with `provisional_income_cents`, the uncategorised-credit part, shown separately), `received_income_cents`, `expected_income_cents`, `spend_cents`, `net_cents`, `savings_rate` (net ÷ income, null if income ≤ 0), `status` (closed/in_progress), `uncategorised_count`, `has_data`. Totals and averages over complete months only. Top 5 categories by spend over the period.      | Same loops as `getDashboardData`, per month.                                                                                        |
| 3   | `get_spending_by_category`                                 | `from`, `to`, `group_by: 'total'\|'month'`                                                                                                                                                                                | `[{category_id, category, spend_cents, share, tx_count, refund_cents}]` plus an `Uncategorised` row; with `month`, a series per category.                                                                                                                                                                                                                                                                       | `expenseCents` per row, keyed as the dashboard does.                                                                                |
| 4   | `get_budget_vs_actual`                                     | `month`                                                                                                                                                                                                                   | Per expense category: `cap_cents\|null`, `actual_cents`, `remaining_cents`, `state` (`budgetState`), `percent`; for a month in progress also `pace_cents` (cap × day/days) and `projected_cents` (labelled estimate). Totals for capped and uncapped categories; Uncategorised spend listed apart (no cap). For months before 2026-09 also `archived_cap_cents` and `cap_source` (see "Historical caps" below). | Wraps `getBudgetsWithActuals` logic on the injected snapshot.                                                                       |
| 5   | `get_category_detail` (the groceries question in one call) | `category` (id or case-insensitive name; ambiguous names return candidates), `month` or `from`/`to`, `compare_months` (default 6)                                                                                         | `actual_cents`, `cap_cents`, `state`; `merchants: [{merchant, spend_cents, tx_count, share}]`; `largest: [{date, merchant, amount_cents, account, note}]` (top 10); `one_offs[]` (see below); `baseline: {avg_cents, median_cents, months_used}` over prior _complete, covered_ months; `excluding_one_offs_cents`.                                                                                             | Snapshot covering compare window plus target.                                                                                       |
| 6   | `get_merchant_history`                                     | `merchant` (substring, case-insensitive, matched against normalised name and description), `from`, `to`                                                                                                                   | Matched merchant keys, monthly totals, count, average ticket, first and last seen, category or categories.                                                                                                                                                                                                                                                                                                      | Snapshot filter.                                                                                                                    |
| 7   | `search_transactions`                                      | `query?`, `from`, `to`, `category?`, `account?`, `min_cents?`, `max_cents?`, `direction?: 'debit'\|'credit'`, `include_transfers` (default `true`, flagged), `uncategorised_only?`, `limit` (≤200, default 50), `cursor?` | Rows: `id, date, merchant, description, amount_cents, category, category_type, account, is_recurring, source, note`; `total_matched`, `next_cursor`. Removed rows never appear.                                                                                                                                                                                                                                 | Snapshot range (≤1461 d) filtered in memory. Same reasoning as `transactions.ts`: local matching avoids PostgREST filter injection. |
| 8   | `get_account_activity`                                     | `from`, `to`                                                                                                                                                                                                              | Per account per month: `money_in_cents`, `money_out_cents`, `transfers_in_cents`, `transfers_out_cents`, `net_cents`, `tx_count`. Balance fields come from **slice 0** (separate plan); until it ships, `balance: null` with "balances are not stored yet".                                                                                                                                                     | Snapshot grouped by `account_id`.                                                                                                   |
| 9   | `get_recurring_payments`                                   | `months` (default 3, ≤12)                                                                                                                                                                                                 | Merchants with `is_recurring` rows (transfers excluded): `merchant, category, account, avg_cents, last_cents, last_date, months_seen, expected_this_month` (seen in each of the last N complete months), `missing_this_month`; `total_monthly_cents`.                                                                                                                                                           | Same filter as `getFixedCostsSummary`. Uses stored flags only; does not rerun detection.                                            |
| 10  | `list_categories`                                          | none                                                                                                                                                                                                                      | `[{id, name, type, cap_cents}]`                                                                                                                                                                                                                                                                                                                                                                                 | Snapshot with a one-day window, as `getBudgetCapTargets` does.                                                                      |

**One-off flag (tool 5, also usable in 3 and 6):** an expense debit is a one-off when
`amount ≥ max(3 × median transaction in that category over the baseline window, 25% of the
category's monthly baseline average)` **and** its merchant isn't flagged `is_recurring`. The
output gives the rule used, so Claude can explain why the Costco shop was flagged. This rule is
the agreed starting point; tune it against real data in slice D (fixture test). The Phase 5
"Unusual transaction flagging" item has its own rules (2× category average, $300 new-merchant
floor). Keep the MCP rule in `src/lib/finance/` so that item can reuse it or replace it, rather
than ending up with two rules.

**Historical caps (tool 4, and `cap_cents` in tool 5):** the 2026-08-31 migration copied every
per-month cap row into `archive.budgets_monthly` (columns as the old `public.budgets`, including
`household_id`, `category_id`, `month`, `amount_cents`, `updated_at`). `archive` isn't exposed
through the Data API and must stay that way. Add a narrow, RLS-equivalent read function:

- `public.archived_budget_caps(p_month text) returns table(category_id uuid, amount_cents integer)`:
  `security definer`, `stable`, empty `search_path`. It returns rows only for
  `household_id = public.get_my_household_id()` and the given month. Execute is granted to
  `authenticated` only. This is a read, so the OAuth read-only guard doesn't affect it.
- In tool output, `cap_source` is `"standing"` (today's cap, the only kind from 2026-09 onward)
  or `"archived_monthly"`. For months up to 2026-08, return **both** `archived_cap_cents` and the
  current standing `cap_cents`, and let `state` use the archived cap when one exists.
- Caveat to carry in the output, from the migration's own comment: **July and August 2026 kept
  only 6 stale categories** because of the old auto-seed bug. For those two months, a category
  with no archived row reports `archived_cap_cents: null` with the note "monthly cap not recorded
  for this month". It does not fall back to the standing cap silently.
- Add `archived_budget_caps` to the static guard's allowlist of RPCs. PGlite test: a member of
  household A can't see B's archived caps.

**Deferred to v2:** `get_benchmarks`. The roadmap's plan is a static Stats NZ HES snapshot (median
spend by category and household size) bundled as a JSON file and served as an MCP **resource** and
a tool. On claude.ai, Claude can web-search benchmarks in the meantime; the server instructions
say Tide doesn't provide benchmarks and that categories may not match HES ones.

**Server `instructions`:** a short version of the treatment block, "call `get_data_coverage`
before drawing conclusions about periods with missing data", household timezone and currency, and
the untrusted-text rule.

### Code reuse and refactor scope

- Pull the per-month totals in `dashboard.ts`, `budgets.ts` and `recurring.ts` into pure functions
  over `FinancialTransaction[]` in `src/lib/finance/`, so the app pages and MCP tools call the
  same code. The existing callers become wrappers.
- No change to `financial_snapshot` SQL in v1, except the optional DB guard below.

---

## 4. Read-only guarantees, rate limiting and logging

### Read-only, at three layers

1. **MCP code:** the tool handlers call only `rpc('financial_snapshot')` and `select` on
   `accounts`, `categories`, `import_history` and `bank_links`. A test in `tests/mcp.test.cjs`
   statically scans `src/lib/mcp/**` and fails on `.insert(`, `.update(`, `.upsert(`, `.delete(`,
   any `rpc(` other than `financial_snapshot` / `get_my_household_id` /
   `archived_budget_caps` / `log_mcp_call`, or any import of the service-role key or
   `@/lib/actions/*`. `log_mcp_call` is the only write, and it can only append to the audit log
   (see Logging).
2. **Tool annotations:** every tool is marked `readOnlyHint: true`, so Claude's UI can treat it
   as safe to allow always.
3. **Database (the real guarantee, because the token also works against PostgREST directly):**
   a migration `YYYYMMDD_oauth_client_read_only.sql` that
   - adds a **restrictive** policy on every write-capable public table the `authenticated` role
     can write (transactions, accounts, categories, budgets, merchant_category_map, households,
     household_members, profiles, email_prefs, push_subscriptions, uploads, import_history,
     import_drafts):
     `create policy oauth_clients_read_only on public.<t> as restrictive for insert|update|delete to authenticated using/with check ((auth.jwt() ->> 'client_id') is null);`
   - adds the same check at the top of every `security definer` RPC granted to `authenticated`
     that writes (`set_transaction_category`, `apply_automatic_categories`,
     `apply_recurring_detection`, `stage_import`, `commit_import`, household/invite RPCs, and so
     on). Security definer bypasses RLS, so policies alone don't cover these. List them with
     `select proname from pg_proc … where prosecdef and has_function_privilege('authenticated', oid, 'execute')`.
   - PGlite test: a synthetic JWT with `client_id` can read through `financial_snapshot` but gets
     an error on every write path. A JWT without `client_id` (the normal app session) is
     unaffected.
   - This migration runs with the deploy, like every migration. Update `docs/schema/current.md`.
4. Other schemas (`forkcast`, `stacks`, `backup`, `archive`) are not reachable: the MCP code
   only queries `public` through PostgREST with an `authenticated` token. Check during
   implementation that the Data API's exposed schemas don't include them; if they do, that is a
   separate pre-existing issue to raise, not something this feature changes.

Optional hardening: create `public.mcp_snapshot(date,date)` as `stable security invoker` and call
it with `rpc(..., { get: true })`, so PostgREST runs it in a **read-only transaction**. Check that
PostgREST accepts GET for it. Worth doing only if it's cheap.

### Rate limiting and cost caps

- The household has one or two real callers, so the main risks are a runaway loop or a leaked
  token. Plan:
  - A **Vercel Firewall rate-limit rule** on `/api/mcp/*`: for example 60 requests per minute per
    IP, returning 429. Configured in the dashboard, no code or new dependency.
  - **In-code limits:** date range ≤24 months (≤1461 days for coverage), `limit` ≤200 rows,
    response ≤ ~100 KB (truncate with `next_cursor`), `maxDuration: 30`.
  - Per-user token bucket in the DB: **not in v1**. Revisit if logs show abuse.
- Token lifetime follows Supabase's settings (default 1 h access token, rotating refresh). The
  owner revokes access by disconnecting the connector in Claude and, from the Supabase OAuth
  Server page, deleting the client or its grants.

### Logging

- CLAUDE.md rules: no `console.log`; `console.error` for real errors only; no Axiom.
- v1: `console.error` with `{ tool, code, userIdHash }` on tool errors and auth failures, never
  token contents or financial values. Vercel's own request logs already record path, status and
  duration for each call.
- **Audit log (agreed):** a `public.mcp_call_log` table:
  - **Columns:** `id uuid`, `household_id` FK, `user_id` FK, `client_id text`, `tool text`,
    `params jsonb`, `status text` (`ok` / error code), `row_count int`, `duration_ms int`,
    `created_at`.
  - **`params` is limited:** date range, month, category id, account id, limit and flags only.
    It never stores the free-text `query` or `merchant` string, financial values or tokens.
  - **Write path:** `public.log_mcp_call(p_tool, p_params, p_status, p_row_count, p_duration_ms)`,
    a `security definer` function granted to `authenticated`. It takes user, household and
    `client_id` from `auth.uid()`, `get_my_household_id()` and `auth.jwt()`, never from
    arguments. It is the **one write the OAuth read-only guard allows**, because it can only
    append a row about the caller. It checks `p_tool` against the fixed tool-name list and caps
    the size of `p_params`.
  - **Access:** RLS enabled, with no insert, update or delete policies, so the function is the
    only writer. A select policy lets household members read their household's rows (a "Claude
    access" list in Settings could come later).
  - **Retention:** the function deletes the caller's household rows older than 180 days on each
    call (cheap; no new cron).
  - **Failure handling:** if logging fails, the tool call still succeeds; the failure goes to
    `console.error`.
  - **Not logged:** chat content, which the server never sees anyway.
- Chat content is never stored (session-only rule): the MCP server sees tool arguments only,
  never the conversation.

---

## 5. Adding the connector in Claude, and test plan

### Connect (owner)

1. Deploy to production. Vercel preview URLs sit behind Deployment Protection and won't work for
   claude.ai without a bypass, so test previews with MCP Inspector and a bypass token (below).
2. Finish the Supabase setup in §2 and set the Vercel env vars `MCP_ALLOWED_CLIENT_IDS` and
   (existing) `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. claude.ai → **Settings → Connectors → Add custom connector**.
   - Name: `Tide`. URL: `https://<app-domain>/api/mcp/mcp` (HTTPS, port 443).
   - OAuth client: **Use your own OAuth client**. Enter the client ID and secret from the Supabase
     registration. Leave Transport on its default (Streamable HTTP).
   - These settings can't be edited later. To change them, remove the connector and add it again.
4. Click **Connect**. Claude opens the Tide consent page; sign in if asked, then Approve.
5. On the connector's page, under **Tool permissions**, set each Tide tool to **Always allow**, so
   there are no prompts. They're all read-only.
6. Mobile: the connection runs from Anthropic's cloud, so it works in the iOS and Android apps on
   the same Claude account. Enable Tide from the chat's tools menu if it isn't on.
7. Owner only: Megan doesn't use Claude. If that changes, add her user ID to
   `MCP_ALLOWED_USER_IDS`, and she connects with her own Claude account and Tide login.

### Test plan

**Unit (node test runner, `tests/mcp.test.cjs`, fixture snapshots):**

- Parity: on the same fixture snapshot, `get_financial_overview` totals equal `getDashboardData`,
  `get_budget_vs_actual` equals `getBudgetsWithActuals`, and `get_recurring_payments` total
  equals `getFixedCostsSummary`.
- Treatment: an expense refund reduces category spend; a transfer pair is excluded from
  income, spend, merchants and recurring but appears in `search_transactions` with
  `category_type: 'transfer'` and in account-activity transfer columns; an uncategorised credit is
  in `provisional_income_cents`; an income-category debit reduces income; a removed row never
  appears (from the RPC fixture).
- Coverage: a fixture with no rows in Sept or Oct 2026 gives `complete: false` and names both
  months in every aggregate tool; stale `bankLinks` surface the `bankWarnings` text.
- Partial month: the pace and projection fields appear only for the month in progress;
  Pacific/Auckland month boundaries hold around 00:00 NZT on the 1st.
- One-off detection: a fixture Costco $900 grocery shop against a ~$250 median is flagged; a
  regular weekly supermarket shop is not.
- Input validation: bad month or date strings, ranges over the cap, and `limit > 200` all return
  typed errors.
- Static guard: the no-writes and no-service-role scan of `src/lib/mcp/**`.

**Database (PGlite, existing `tests/database.test.cjs` pattern):**

- Restrictive policies and RPC guards: a `client_id` JWT can't write anywhere; the normal session
  still can. A user in household A with a `client_id` token can't read household B.

**Integration (local `pnpm dev` and a production-like preview):**

- `npx @modelcontextprotocol/inspector`, pointed at `/api/mcp/mcp`:
  - with no token: 401 with a correct `WWW-Authenticate` and resource metadata;
  - a forged or expired token, or one with a wrong `client_id`: 401;
  - a valid token: `tools/list` shows 10 tools, all `readOnlyHint`;
  - each tool's output on real data matches the app's `/dashboard`, `/budgets` and `/summary`
    for the same month.
- Middleware: `/api/mcp/*` and `/.well-known/oauth-protected-resource` don't 307 to `/login`;
  `/oauth/consent` without a session goes to `/login?next=` and back.
- Consent: a non-allowlisted `client_id` is refused; Deny returns an error to the client.

**Acceptance (claude.ai web and mobile):**

1. "How did we do last month on groceries vs budget?" The answer matches `/budgets` for that
   month, lists the top merchants, calls out large one-offs and notes the cap is the current
   standing cap.
2. "How are our finances going this year?" The answer mentions the Sept/Oct 2026 gap (or
   whatever gap is real by then) and doesn't treat it as savings.
3. "Find the Costco transactions from December." Search works; no removed rows.
4. No permission prompts after "Allow always" is set; nothing in Tide changes.
5. Disconnect the connector and revoke in Supabase; the next call is refused.

---

## 6. Effort and open questions

### Effort (one developer and Claude Code, small slices)

| Slice | Work                                                                                                                                                                    | Estimate    |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 0     | **Stored account balances**: separate plan (`docs/work/…-account-balances.md`); affects more than the connector                                                         | own plan    |
| A     | Refactor snapshot to take an injected client; pull dashboard, budget and recurring calculators into pure functions; no behaviour change                                 | 0.5 day     |
| B     | DB migration: OAuth read-only guard (restrictive policies and RPC guards), `archived_budget_caps`, `mcp_call_log` and `log_mcp_call`; PGlite tests; schema doc          | 1 day       |
| C     | Asymmetric signing keys (operator), Supabase OAuth server config and client, consent page, `?next=` login return, middleware bypasses, resource metadata, `verifyToken` | 1 day       |
| D     | MCP route plus 10 tools with coverage, one-off, historical-cap and treatment logic; audit logging; unit tests                                                           | 2 days      |
| E     | Inspector and claude.ai testing (web, mobile), refresh-token check, threshold tuning, ADR 010, roadmap, architecture and schema docs                                    | 0.5 day     |
|       | **Total (excluding slice 0)**                                                                                                                                           | **~5 days** |

These could ship as two PRs (A+B as a "foundation" PR, then C+D+E). CLAUDE.md says one roadmap
item per PR, so confirm the preference when slice A starts.

### Still open

1. **PR split:** one PR, or foundation (A+B) then connector (C–E)?
2. **Refresh tokens:** whether Supabase's discovery document lists `offline_access`. If it
   doesn't, check how often Claude makes you reconnect; Supabase's access-token lifetime
   (default 1 h) may need raising. Checked in slice C.
3. **Benchmarks (v2):** is a static Stats NZ HES snapshot enough, and for which household-size
   profile?

Settled on 2026-12-08: account balances (slice 0), roadmap placement, Supabase Free plan, Claude
OAuth client mode, notes included, owner-only access, audit log, historical caps, one-off thresholds.
See the Decisions table at the top.
