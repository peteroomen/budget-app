# Claude connector (read-only MCP server): work log

**Date:** 2026-12-08
**Roadmap:** "Next enhancements" item 3. Plan: `docs/mcp-connector-plan.md` (#62). Setup:
`docs/mcp-setup.md`. Security: ADR 010.

## Slices and PRs (stacked)

| Slice | PR       | What                                                                                                                                |
| ----- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0     | #60      | Stored account balances and reconciliation                                                                                          |
| A     | #61      | `snapshotWith(client)`; pure dashboard, budget and fixed-cost calculators                                                           |
| B     | #63      | DB guard: OAuth-client tokens can't write (triggers on every public table); `mcp_call_log` + `log_mcp_call`; `archived_budget_caps` |
| C     | #65      | Consent page, `/login?next=`, middleware bypass, protected-resource metadata, `verifyMcpToken`                                      |
| D     | this PR  | `/api/mcp/mcp` route and the 10 tools                                                                                               |
| E     | not code | Operator setup and live testing in claude.ai (`docs/mcp-setup.md`); blocked on the owner                                            |

## Slice D: what was built

- **Transport:** `@modelcontextprotocol/sdk` 1.32.2 directly. One `McpServer` and one
  `WebStandardStreamableHTTPServerTransport` per POST, in stateless mode with JSON responses.
  GET and DELETE return 405. No sessions, no Redis.
  - **Deviation from the plan:** no `mcp-handler`. Its current 2.x major needs the new split
    `@modelcontextprotocol/server` packages plus OpenTelemetry peers, and the SDK alone does the
    same job here.
- **Route `src/app/api/mcp/mcp/route.ts`:**
  - 404 when the connector is disabled.
  - 401 with `WWW-Authenticate: Bearer resource_metadata=…` (plus `error="invalid_token"` when a
    token was sent).
  - 413 above 64 kB.
  - Otherwise `verifyMcpToken`, then a per-request anon-key client carrying the bearer token, so
    RLS and the read-only trigger apply.
- **Tools (`src/lib/mcp/tools/`):**
  - `get_data_coverage`
  - `get_financial_overview`
  - `get_spending_by_category`
  - `get_budget_vs_actual`
  - `get_category_detail`
  - `get_merchant_history`
  - `search_transactions`
  - `get_account_activity`
  - `get_recurring_payments`
  - `list_categories`

  All are annotated read-only, idempotent and closed-world. Figures come from the app's own
  calculators (`dashboardFromSnapshot`, `budgetsWithActuals`, `expenseCents`, `reconcile`).

- **Coverage (`src/lib/mcp/coverage.ts`)** is on every aggregate tool and flags:
  - closed months with no transactions at all;
  - per-account gap months;
  - possibly partial months (under 40% of the account's median month);
  - no rows in the last 10 days of a recent period;
  - bank-feed warnings;
  - balance reconciliation gaps.
- **Category detail:**
  - The one-off rule as agreed (3× the baseline median debit, or 25% of the baseline monthly
    average, non-recurring merchants only).
  - The baseline skips months with no household data and lists them in `skipped_months`.
  - The cap shows the archived monthly cap up to 2026-08, or a "not recorded" note.
- **Audit:** every call (including errors) is logged through `log_mcp_call`. `logParams` holds
  dates, months, ids, limits and flags only. A search records `has_query`, never the text.
- **Errors:** `ToolError` codes (`invalid_input`, `invalid_range`, `not_found`, `no_household`,
  `unavailable`) come back as `isError` results. Ambiguous names return `candidates`.
  Unexpected errors get a generic message and are logged with `console.error`.
- **Server instructions:** the treatment rules, coverage handling, the untrusted-text rule and
  the benchmark caveat.

## Verification

- `pnpm test` gives 109/109. `tests/mcp-tools.test.cjs` covers:
  - parity with the app calculators;
  - the groceries / Costco scenario;
  - archived caps;
  - coverage (the Sept gap, a partial July, a reconciliation gap);
  - search filters, paging and typed errors;
  - recurring "missing this month";
  - generic errors;
  - an in-process MCP protocol round trip (initialize, tools/list with read-only annotations,
    tools/call);
  - route 404, 401 and 405;
  - a static guard: no writes, no service role and only allowed RPCs under `src/lib/mcp` and
    `src/app/api/mcp`.
- Lint, type-check and production build pass.
- `next start` smoke test:
  - no token: 401;
  - bad token: 401 with the challenge;
  - metadata served at both paths;
  - signed-out consent: 307 to `/login?next=…`;
  - GET: 405.
- **Not yet tested:** a real Supabase OAuth token or claude.ai. That needs the operator steps
  in `docs/mcp-setup.md`.

## Remaining (slice E, needs the owner)

1. The Supabase steps in `docs/mcp-setup.md`: signing keys, OAuth server, client, env vars.
2. Deploy the stack (#60 → #61 → #63 → #65 → this PR) and check that the migrations ran with
   the deploy.
3. Connect in claude.ai, set Always allow, then run the acceptance questions from the plan
   (groceries vs budget, "how are our finances going", Costco search), on web and mobile.
4. Check the `/auth/v1/user` question in ADR 010, `offline_access`, and the Vercel firewall
   rule.
5. Tune the one-off and partial-month thresholds on real data.
