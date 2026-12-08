# Plan: Tide MCP server / Claude custom connector

Date: 2026-12-08 · Status: **plan only, not approved, no code yet**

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

> This is not in the roadmap's approved sequence. If it goes ahead, add it to
> `docs/roadmap.md` ("Next enhancements"), write ADR 010 and a work log
> `docs/work/YYYY-MM-DD-mcp-connector.md`, and ship it as one branch and one PR.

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
| Budgets                   | `getBudgetsWithActuals` / `capTargets` in `src/lib/queries/budgets.ts`; ADR 003                                                                                                                            | **Standing caps**: one cap per expense category, applied to every month. The old monthly caps are archived in `archive.budgets_monthly`, which is not exposed. Comparing an old month against a cap therefore uses **today's** cap, and the tools must say so.                                           |
| Budget state              | `budgetState()`                                                                                                                                                                                            | `over` / `at` / `approaching` (≥80%) / `percent`; a 0 cap with any spend counts as 100% progress.                                                                                                                                                                                                        |
| Merchant key              | dashboard, summary, chat                                                                                                                                                                                   | `merchant_name ?? description`. `merchant_name` is already normalised (`src/lib/parsers/normalise.ts`).                                                                                                                                                                                                  |
| Partial month             | `monthStatus()` in `src/lib/utils/month.ts`; `summaryFromSnapshot()` in `src/lib/finance/summary-calc.ts`                                                                                                  | Months are calendar months in **Pacific/Auckland**. A month in progress is compared with the prior month cut off at the same day of the month.                                                                                                                                                           |
| Recurring                 | `is_recurring` flag. Detection is in `actions/recurring.ts`: same account and merchant, at least 2 distinct months, amounts within 10%, debits only, transfers and income excluded.                        | Readers sum `expenseCents` of flagged rows.                                                                                                                                                                                                                                                              |
| Bank freshness            | `bankStatus` / `bankWarnings` / `bankContext` in `src/lib/bank/status.ts`                                                                                                                                  | Stale, paused or incomplete feeds produce warnings. The prompt rule is: "do not interpret low spending or missing income as financial performance".                                                                                                                                                      |
| Account balances          | (none)                                                                                                                                                                                                     | **No balance is stored.** `accounts` has no balance column. Akahu's balance is validated in `lib/bank/akahu.ts` but not persisted, and PDF and CSV closing balances are dropped at import. See open questions.                                                                                           |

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

### Setup (operator, once)

1. Supabase Dashboard → Authentication → **OAuth Server**: enable it and set the Authorization
   Path to `/oauth/consent`. Make sure Site URL is the production app URL.
2. Move JWT signing to **asymmetric keys (ES256/RS256)** if it isn't already. Then the MCP route
   can verify tokens locally against `https://ynsywxqgtsubzhibdjdz.supabase.co/auth/v1/.well-known/jwks.json`
   with `supabase.auth.getClaims(token)`, with no network round trip per call.
3. **Register Claude as an OAuth client manually**: confidential client, redirect URI
   `https://claude.ai/api/mcp/auth_callback`. Keep **dynamic client registration off**, so only a
   client the owner registered can ever get a token. Enter the client ID and secret in Claude's
   connector "Advanced settings". If Claude's UI later requires DCR, enable it and rely on the
   consent-page allowlist below.
4. Discovery: `https://ynsywxqgtsubzhibdjdz.supabase.co/.well-known/oauth-authorization-server/auth/v1`.

### Flow

1. Claude calls `/api/mcp/mcp` without a token. `withMcpAuth` returns 401 with
   `WWW-Authenticate: Bearer resource_metadata="https://<app>/.well-known/oauth-protected-resource"`.
2. Claude reads the metadata, finds Supabase as the authorization server and starts
   authorization code with PKCE.
3. Supabase redirects to `https://<app>/oauth/consent?authorization_id=…`. The page:
   - sends the user to `/login?next=…` if they have no session;
   - calls `supabase.auth.oauth.getAuthorizationDetails(authorization_id)`;
   - **refuses** unless the `client_id` is on an env allowlist (`MCP_ALLOWED_CLIENT_IDS`) and the
     user has an active household (`get_my_household_id()` is not null);
   - shows "Claude wants **read-only** access to <household name>" with Approve and Deny buttons,
     wired to `approveAuthorization` and `denyAuthorization`. These calls go through a server
     action (the rule against direct Supabase calls from components still applies).
4. Claude exchanges the code. The access token is a normal Supabase JWT (`sub`, `role:
authenticated`, `aud: authenticated`) plus **`client_id`**. Refresh tokens rotate per Supabase
   settings.

### Per-request verification and data scoping

`verifyToken(req, bearer)` in `src/lib/mcp/auth.ts`:

- `getClaims(bearer)` checks the signature, `exp` and `iss`. It must also check `role ===
'authenticated'`, that `client_id` is in `MCP_ALLOWED_CLIENT_IDS`, and `aal` if MFA is later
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
  provisional income; caps are standing values (today's cap applied to past months); bank feeds
  hold settled transactions only.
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

| #   | Tool                                                       | Input                                                                                                                                                                                                                     | Output (abridged)                                                                                                                                                                                                                                                                                                                                                                                          | Implementation                                                                                                                      |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `get_data_coverage`                                        | `from?`, `to?` (default last 18 months)                                                                                                                                                                                   | Per account: `name`, `type`, `institution`, `sources` (`csv`/`pdf`/`bank` counts), `first_date`, `last_date`, `months: [{month, tx_count}]`, `gap_months[]`, `bank_status` (from `bankStatus`), `last_import_at` (`import_history`). Household: `months_with_no_data[]`, `uncategorised_count` per month.                                                                                                  | Snapshot plus `accounts`, `import_history` and `bank_links` selects (RLS).                                                          |
| 2   | `get_financial_overview` ("how are we going")              | `from_month`, `to_month` (≤24)                                                                                                                                                                                            | Per month: `income_cents` (with `provisional_income_cents`, the uncategorised-credit part, shown separately), `received_income_cents`, `expected_income_cents`, `spend_cents`, `net_cents`, `savings_rate` (net ÷ income, null if income ≤ 0), `status` (closed/in_progress), `uncategorised_count`, `has_data`. Totals and averages over complete months only. Top 5 categories by spend over the period. | Same loops as `getDashboardData`, per month.                                                                                        |
| 3   | `get_spending_by_category`                                 | `from`, `to`, `group_by: 'total'\|'month'`                                                                                                                                                                                | `[{category_id, category, spend_cents, share, tx_count, refund_cents}]` plus an `Uncategorised` row; with `month`, a series per category.                                                                                                                                                                                                                                                                  | `expenseCents` per row, keyed as the dashboard does.                                                                                |
| 4   | `get_budget_vs_actual`                                     | `month`                                                                                                                                                                                                                   | Per expense category: `cap_cents\|null`, `actual_cents`, `remaining_cents`, `state` (`budgetState`), `percent`; for a month in progress also `pace_cents` (cap × day/days) and `projected_cents` (labelled estimate). Totals for capped and uncapped categories; Uncategorised spend listed apart (no cap). Note: "caps are standing; this is today's cap".                                                | Wraps `getBudgetsWithActuals` logic on the injected snapshot.                                                                       |
| 5   | `get_category_detail` (the groceries question in one call) | `category` (id or case-insensitive name; ambiguous names return candidates), `month` or `from`/`to`, `compare_months` (default 6)                                                                                         | `actual_cents`, `cap_cents`, `state`; `merchants: [{merchant, spend_cents, tx_count, share}]`; `largest: [{date, merchant, amount_cents, account, note}]` (top 10); `one_offs[]` (see below); `baseline: {avg_cents, median_cents, months_used}` over prior _complete, covered_ months; `excluding_one_offs_cents`.                                                                                        | Snapshot covering compare window plus target.                                                                                       |
| 6   | `get_merchant_history`                                     | `merchant` (substring, case-insensitive, matched against normalised name and description), `from`, `to`                                                                                                                   | Matched merchant keys, monthly totals, count, average ticket, first and last seen, category or categories.                                                                                                                                                                                                                                                                                                 | Snapshot filter.                                                                                                                    |
| 7   | `search_transactions`                                      | `query?`, `from`, `to`, `category?`, `account?`, `min_cents?`, `max_cents?`, `direction?: 'debit'\|'credit'`, `include_transfers` (default `true`, flagged), `uncategorised_only?`, `limit` (≤200, default 50), `cursor?` | Rows: `id, date, merchant, description, amount_cents, category, category_type, account, is_recurring, source, note`; `total_matched`, `next_cursor`. Removed rows never appear.                                                                                                                                                                                                                            | Snapshot range (≤1461 d) filtered in memory. Same reasoning as `transactions.ts`: local matching avoids PostgREST filter injection. |
| 8   | `get_account_activity`                                     | `from`, `to`                                                                                                                                                                                                              | Per account per month: `money_in_cents`, `money_out_cents`, `transfers_in_cents`, `transfers_out_cents`, `net_cents`, `tx_count`. **`balance: null`, with "balances are not stored"** until the open question is decided.                                                                                                                                                                                  | Snapshot grouped by `account_id`.                                                                                                   |
| 9   | `get_recurring_payments`                                   | `months` (default 3, ≤12)                                                                                                                                                                                                 | Merchants with `is_recurring` rows (transfers excluded): `merchant, category, account, avg_cents, last_cents, last_date, months_seen, expected_this_month` (seen in each of the last N complete months), `missing_this_month`; `total_monthly_cents`.                                                                                                                                                      | Same filter as `getFixedCostsSummary`. Uses stored flags only; does not rerun detection.                                            |
| 10  | `list_categories`                                          | none                                                                                                                                                                                                                      | `[{id, name, type, cap_cents}]`                                                                                                                                                                                                                                                                                                                                                                            | Snapshot with a one-day window, as `getBudgetCapTargets` does.                                                                      |

**One-off flag (tool 5, also usable in 3 and 6):** an expense debit is a one-off when
`amount ≥ max(3 × median transaction in that category over the baseline window, 25% of the
category's monthly baseline average)` **and** its merchant isn't flagged `is_recurring`. The
output gives the rule used, so Claude can explain why the Costco shop was flagged. These
thresholds are first guesses; tune them against real data before shipping (fixture test).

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
   any `rpc(` other than `financial_snapshot` / `get_my_household_id`, or any import of the
   service-role key or `@/lib/actions/*`.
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
- Not in v1: a DB audit table (`mcp_call_log`: user, tool, range, row count, ts). It's cheap but
  adds a write path and stored state, so it's an open question.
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
   - Name: `Tide`. URL: `https://<app-domain>/api/mcp/mcp`.
   - Advanced settings: OAuth Client ID and Secret from the Supabase registration.
4. Click **Connect**. Claude opens the Tide consent page; sign in if asked, then Approve.
5. In the connector's tool permissions, set each Tide tool to **Allow always** (or the
   equivalent), so there are no prompts. They're all read-only.
6. Mobile: connectors added on the web are available in the Claude iOS and Android apps on the
   same account. Enable Tide from the chat's tools menu if it isn't on by default.
7. Megan: connects with her own Tide login. RLS gives her the same active household.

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

| Slice | Work                                                                                                                                    | Estimate      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| A     | Refactor snapshot to take an injected client; pull dashboard, budget and recurring calculators into pure functions; no behaviour change | 0.5 day       |
| B     | DB read-only guard migration (restrictive policies and RPC guards) with PGlite tests; schema doc                                        | 0.5–1 day     |
| C     | Supabase OAuth server config, consent page, `?next=` login return, middleware bypasses, protected-resource metadata, `verifyToken`      | 1 day         |
| D     | MCP route plus 10 tools with coverage, one-off and treatment logic; unit tests                                                          | 1.5–2 days    |
| E     | Inspector and claude.ai testing, threshold tuning, ADR 010, roadmap, architecture and schema docs                                       | 0.5 day       |
|       | **Total**                                                                                                                               | **~4–5 days** |

These could ship as two PRs (A+B as a "foundation" PR, then C+D+E). CLAUDE.md says one roadmap
item per PR, so confirm the preference.

### Open questions

1. **Roadmap placement:** this isn't in the approved sequence. Add it as the next item, ahead of
   transaction catch-up?
2. **Account balances:** store them? Options: (a) persist Akahu's `balance` on `bank_links` each
   sync (cheap, ANZ-linked accounts only); (b) parse closing balances from PDF statements
   (fragile); (c) leave balances out of v1. My recommendation is (a) as a separate small PR,
   behind `BANK_SYNC_ENABLED`'s existing activation.
3. **Supabase plan and feature status:** confirm the OAuth 2.1 Server is available on this
   project's plan and settle on asymmetric JWT signing keys. Switching signing keys affects the
   whole app's sessions, so plan the rotation.
4. **DCR:** does claude.ai's custom connector flow work with a pre-registered client
   (client ID and secret in Advanced settings) on this account type, or must dynamic client
   registration be on? If DCR is required, the consent allowlist must match on redirect URI
   rather than a fixed client ID.
5. **Notes field:** transaction notes are personal free text. Include them in MCP output (as the
   in-app chat does) or leave them out by default?
6. **Who connects:** owner only, or both members? If owner only, add `MCP_ALLOWED_USER_IDS` to
   the consent check.
7. **Audit log:** do you want a small `mcp_call_log` table (who, which tool, when; no figures)?
8. **Benchmarks (v2):** is a static Stats NZ HES snapshot enough, and for which household-size
   profile?
9. **Historical caps:** comparisons with past months use today's standing cap. Should
   `archive.budgets_monthly` be surfaced for months before the 2026-08-31 change? That would mean
   a new RLS-scoped view in `public`; the `archive` schema stays unexposed.
10. **One-off thresholds:** are the first-guess rules (3× median and 25% of the monthly baseline)
    right for how you think about "unusual"?
