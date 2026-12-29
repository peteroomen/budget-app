# Household Budget App — Product Roadmap

## Overview

A personal budgeting web app for two people. Core loop: import transactions → AI categorises → set budgets → chat with your data. Small, focused, genuinely useful.

**Stack:** Next.js 15 (App Router) · TypeScript · Supabase (Postgres + Auth + RLS) · shadcn/ui · Vercel · Anthropic API (Claude) · Vercel AI SDK · Assistant UI  
**Users:** Two (household/partner model, shared data)  
**Philosophy:** Ship small, use it, iterate. Defer anything that doesn't directly serve the core loop.

> **Docs & Obsidian:** This file lives at `docs/roadmap.md` in the project. The `docs/` folder is an Obsidian vault — session plans, ADRs, and schema notes all live here as markdown. Claude Code is instructed (via `CLAUDE.md`) to write a session plan before each coding session and update it on completion. Keep this roadmap up to date as phases are completed — tick off items and add notes.

---

## Data Model (Reference)

```
households
  └── id, name

users
  └── id, household_id, email

accounts
  └── id, household_id, name, institution, currency, type (checking | savings | credit)

transactions
  └── id, account_id, date, amount_cents, description (raw), merchant_name, category_id, is_recurring, notes, source (csv | pdf)

categories
  └── id, household_id, name, color, icon, is_system (bool)

merchant_category_map
  └── id, household_id, merchant_name (normalised), category_id
  -- Merchant memory: looked up before hitting Claude, updated on manual overrides

budgets
  └── id, household_id, category_id, month (YYYY-MM), amount_cents

uploads
  └── id, account_id, filename, file_type (csv | pdf), uploaded_at, row_count, status
```

---

## MVP — Phase 1: Foundation

> Goal: Two users can log in, upload a statement (CSV or PDF), and see their transactions in a clean list.

### Auth & Household

- [x] Supabase Auth (email/password — no OAuth needed yet)
- [x] `households` table + invite link so Megan can join the same household
- [x] RLS policies: users only see their household's data
- [x] Basic app shell: sidebar nav, header, shadcn theme
  - Design note: move profile/sign-out to bottom-left of sidebar (currently in header)

### Accounts

- [x] "Add account" form (name, bank/institution, type)
- [x] Account list view

### Statement Import (CSV + PDF)

- [x] Upload UI — drag & drop or file picker, accepts `.csv` and `.pdf`
- [x] **CSV path:** parse with papaparse, auto-detect bank format by headers (ANZ/ASB/Westpac/BNZ), handle format variations
  - Manual column mapping UI (for unrecognised bank formats) — deferred to Phase 5 Polish
- [x] **PDF path:** extract text with pdfjs-dist → pass raw text to Claude with a parsing prompt → Claude returns structured `{date, amount, description}[]` JSON
- [x] Normalise amounts: handle credit card sign conventions (credits positive, debits negative — consistent regardless of source)
- [x] Duplicate detection on import (same account + date + amount + description hash)
- [x] Transaction list view (sortable, filterable by account/date)

> **ANZ note:** PDF format is consistent across statements (as confirmed from real statement). CSV is available from online banking but not reliably from the mobile app — PDF is the more practical regular import path.

**Deliverable:** Can upload last month's ANZ statement (PDF or CSV) and see all transactions.

---

## Phase 2: AI Categorisation

> Goal: Every imported transaction gets a category automatically. Users can correct mistakes. Corrections are remembered forever.

### Categories

- [x] Seed a default category set: Groceries, Dining Out, Takeaways, Fuel, Transport, Utilities, Insurance, Childcare, Health, Pharmacy, Shopping, Kids, Entertainment, Subscriptions, Savings, Loan Repayments, Income, Other
- [x] Category management UI (add, rename, recolour, delete)

> **Future considerations — revisit in Phase 5**
>
> - **Unique names** ✅ Done — `UNIQUE (household_id, name)` constraint added; UI surfaces a friendly "A category with that name already exists" error.
> - **Colour vs icon — visual distinction at scale:** 18 categories is pushing the limit of what colours alone can distinguish. The `icon` column already exists in the schema (nullable text) for exactly this reason. Options: (a) expand colour presets beyond 16, (b) add icon picker using Lucide icons (already a shadcn dependency — no new packages needed), (c) emoji. Recommendation: add Lucide icon picker in Phase 5 Polish when the transaction list makes the visual density problem concrete.
> - **Editing system categories:** Currently the UI allows renaming and recolouring system (default) categories but not deleting them. Long-term: the AI categorisation prompt references category names by name, so renaming "Groceries" to something idiosyncratic could silently degrade quality. Possible middle ground: allow editing but add a **"Reset to default"** button. Also worth adding a `description` field per category (e.g. "Supermarkets, fresh food, online groceries") — useful as a UI hint and as extra context in the categorisation prompt.
> - **Revisit the default category set:** The seeded list was chosen upfront but real usage will reveal what's actually useful. Specific open questions: (a) ~~Are "Dining Out" and "Takeaways" worth keeping as separate categories?~~ **Decided 2026-05-25: merge into "Dining & Takeaways" — see Phase 5.** (b) Is "Transport" needed separately from "Fuel" for a household that mostly drives? (c) ~~Are there NZ-specific categories missing?~~ **Decided 2026-05-25: "Housing" added for mortgage/rent/rates — see Phase 5.** Other NZ-specific additions (ACC levies, KiwiSaver top-ups) still TBD from real usage.

### Merchant Memory

- [x] `merchant_category_map` table — stores `normalised_merchant_name → category_id` per household
- [x] On import: normalise merchant names (uppercase, strip card numbers/dates), check map first
- [x] If found in map: apply category instantly, no Claude call needed
- [x] If not found: add to Claude batch
- [x] On manual override: update the map (so it's remembered for next import)
- [x] "Forget this mapping" option per merchant if needed

### Auto-categorisation (for unmapped merchants)

- [x] Batch Claude API call with unrecognised merchant descriptions + category list
- [x] Prompt: few-shot NZ examples + full category list → return `{description, category}[]` JSON
- [x] Store result and populate merchant map for future imports
- [x] Inline category override in transaction list
- [x] "Re-categorise all" button (clears map and reruns — useful if categories change)

### Category source indicator (refinement — build after auto-categorisation)

- [x] Add `category_source` column to `transactions` — `'claude' | 'manual'`, nullable (uncategorised)
- [x] `setCategoryOverride` sets `'manual'`; AI categorisation sets `'claude'`
- [x] Transaction list: small pencil icon next to category name when `category_source = 'manual'` — no icon for Claude-assigned, nothing for uncategorised

### Locked merchant mappings (refinement — manual overrides survive re-categorise)

> **Current behaviour:** Manual overrides via the category dropdown update `merchant_category_map` and stick for future imports. But "Re-categorise all" wipes the whole map and reruns Claude, overwriting manual choices.
>
> **Proposed fix:** Add `is_manual boolean default false` to `merchant_category_map`. `setCategoryOverride` sets `is_manual = true`; `recategoriseAll` skips rows where `is_manual = true` so locked mappings are preserved. A "reset to AI" option per merchant would clear the flag.
>
> Migration: `ALTER TABLE merchant_category_map ADD COLUMN is_manual boolean NOT NULL DEFAULT false;`

**Deliverable:** Import statement, ~90%+ of transactions categorised instantly from memory, unknowns handled by Claude. Corrections stick.

---

## Phase 3: Dashboard & Budgets

> Goal: At a glance, know how the month is tracking.

### Monthly Dashboard

- [x] Current month spending by category (bar chart or donut — shadcn Charts)
- [x] Total spent vs total income this month
- [x] Month selector (navigate back through history)
- [x] Top 5 merchants this month

### Budgets

- [x] Set a budget cap per category (global standing cap — applies to every month; see ADR 003)
- [x] Budget vs actual bar for each category (green → amber → red as you approach/exceed)
- [x] "Over budget" callout cards on dashboard
- [~] ~~Rollover toggle (Phase 3b): unspent budget rolls to next month~~ — dropped 2026-08-31: caps are
  global, so there is no per-month allocation to roll over. See ADR 003.

### Recurring Transactions

- [x] Auto-detect recurring: same merchant + similar amount appearing monthly
- [x] Manual flag toggle on any transaction
- [x] "Fixed costs" summary card: total confirmed recurring per month (rent, ELC, loans, insurance, subscriptions)

> **Future enhancements to the Fixed Costs card — revisit in Phase 5**
>
> The current card shows a total + merchant count. Possible directions:
>
> - **Merchant breakdown list:** expand the card (or link to a panel) showing each recurring merchant with its typical amount — so you can see at a glance that it's Netflix $22.99, ELC $620, ANZ Homeloan $1,250, etc. rather than just a total.
> - **Month-over-month delta:** flag when a recurring amount changes (e.g. power bill went up $15 vs last month) — useful for catching subscription price creep.
> - **"Expected vs arrived" status:** for the current month, show which recurring payments have already hit vs which are still expected (based on historical day-of-month patterns). Helps with cash flow planning mid-month.
> - **Auto-run detection on import:** currently triggered manually; could run automatically after each CSV/PDF import.
> - **Category breakdown:** split fixed costs by category (Insurance, Subscriptions, Loans, Childcare, Utilities) so you can see the composition, not just the total.
> - **Annual projection:** fixed costs × 12 shown as a "committed annual spend" figure.

**Deliverable:** Open the app mid-month and know exactly where you stand.

---

## Phase 4: AI Chat

> Goal: Ask natural questions about your finances and get grounded, accurate answers.

### Chat Interface

- [x] Dedicated `/chat` route (or collapsible side panel — TBD)
- [x] Built with **Assistant UI** components (shadcn-compatible, sits on Vercel AI SDK)
- [x] Single conversation per session — **Clear chat** button resets it
- [x] No chat history persistence (session memory only — simpler, private)
- [x] Streaming responses via Vercel AI SDK

### Context Injection (RAG approach — no tool calls in v1)

On each message, inject into system context:

- Current month's transactions (all, with category + merchant + amount)
- Budget amounts per category + budget vs actual
- Last 3 months' category totals for trend comparison
- Recurring transactions list + total fixed costs
- Household name + current date

### System Prompt

- Budget assistant for a NZ household
- Always answers in NZD
- References specific transactions when helpful
- Honest about uncertainty (e.g. projections, future spending)
- Knows about upcoming automatic payments from statement

Example queries:

- _"Can I afford to buy a new guitar amp this month?"_
- _"How much have we spent on Chemist Warehouse this month?"_
- _"We're eating out a lot — what's the damage?"_
- _"What are our fixed costs every month?"_
- _"How does this month's groceries compare to last month?"_

**Deliverable:** Natural conversation about your finances without opening a spreadsheet.

### Chat v2 — Future Enhancements (deferred — revisit with requirements)

The chat interface is v1. Before building any of these, sit down and properly define what a great chat experience looks like for this household. Ideas captured so far:

- **Conversation hint chips** — suggested prompts shown below the input to help users discover what to ask
- **Historical data access** — current context only injects the current month; the agent needs a way to look up any month (or all-time summaries) to answer trend questions, year-to-date totals, or "how does this compare to six months ago?". Tool calls are probably the right mechanism — let Claude request the data it needs rather than injecting everything upfront
- **Tool calls** — live DB queries per message instead of a static context block
- **Rich responses** — inline charts and trend graphs rendered inside the chat thread
- **Summary cards** — structured cards for balances, budget snapshots, recurring costs
- **Write actions** — Claude adjusts budgets, recategorises transactions, or flags recurring items on request (with confirmation)
- **Account balances** — include current balances in context (requires balance tracking)

> Treat this whole section as a backlog to be shaped, not a build list.

---

## Phase 5: Polish & Quality of Life

> Goal: An app you actually want to open every month.

### Tide design system ✓ shipped

- [x] Foundation — CSS tokens, dark mode (next-themes), Fraunces + JetBrains Mono, primitives (Badge, Button, Progress, Card, Tabs, Input)
- [x] Per-page typography pass — Dashboard, Transactions, Budgets, Summary, Chat, Import, Settings
- [x] Budgets layout — desktop table with progress bars + pacing badges; mobile card grid
- [x] Transaction search + category filter — merchant text search (ilike) + category dropdown; URL param driven
- [x] Transaction month picker — month-scoped view (‹ May 2026 ›), relative dates, inline recurring/manual chips, "X of Y · Month" subheading
- [x] Import dropzone — drag-drop zone with dashed border, hover state, upload icon; DataTransfer API wires file to hidden input
- [x] Import "What we support" card — 2×2 grid: ANZ/ASB/Westpac/BNZ with supported formats
- [x] Import success redesign — centred stat grid (Imported / Duplicates skipped) + "Review transactions" CTA
- [x] Chat assistant bubble style — sparkle avatar (28px circle) + plain text; no `bg-muted` bubble
- [x] Chat prompt chips — 4 suggested prompts in empty state; `useAui().thread().append()` on click
- [x] Budgets KPI stats row — 4 mini stat cards (Total budget / Spent / Remaining / Over budget)
- [x] Summary inline stats — Spend / Income / Net row inside Spend Overview card; delta arrows
- [x] Summary compare bars — horizontal bars in vs-last-month card (prior = muted, current = primary)
- [x] Summary sparkles header — SparklesIcon + month label above headline paragraph
- [x] Dashboard quick-action links — "Manage budgets ↗" in chart card; "All ↗" in merchants card
- [ ] **Import history list** — log each import (filename, account, timestamp, row_count, source format); surface as "Recent imports" card. Requires migration.
- [ ] **Summary regenerate button** — clears cached result and re-calls Claude; needs route handler or revalidatePath trigger
- [ ] **Summary export** — download as plain text / copy to clipboard
- [ ] **Dashboard bottom row** — "Recent transactions" preview + "Quick actions" panel; low priority

### Other Phase 5 items

#### Income awareness + transfer handling

Three items that must be built in order — A is the schema foundation, B and C both depend on it.

- [x] **A — Schema: category type + declared income** — add `type text check (type in ('income','expense','transfer')) default 'expense'` to `categories`; seed "Income" → `'income'`, add new system categories "Savings Transfer" + "Credit Card Payment" with `type = 'transfer'`; add `expected_monthly_income_cents integer nullable` to `households`; Settings UI: a "Monthly income" input field (household-wide reference figure for budget planning). One migration + minimal UI. Also inject declared income into both chat context and summary prompt so Claude knows the household's expected income regardless of whether it has arrived in statements yet — presented as `Expected: $X | Received so far: $Y | Gap: $Z`. (Shipped 2026-05-27, PR #26.)

- [x] **B — Budget page: income exclusion + allocation panel** _(depends on A)_ — filter `type IN ('income','transfer')` categories out of the budget table and budget-setting flow entirely; add an income panel above the category rows showing: Expected income (declared, Option B) / Received so far (actual from income-category transactions this month, Option A) / Unallocated (declared minus total budgeted) / % allocated; horizontal allocation bar (budgeted | unallocated) using declared as denominator; warn state (amber/rust) if total budgeted exceeds declared income; graceful fallback to actual-only if declared income not yet set. (Shipped 2026-05-27, PR #26.)

- [x] **C — Transfer exclusion across spend analysis** _(depends on A)_ — exclude `type = 'transfer'` transactions from all spend aggregation: dashboard totals + category chart, budget "Spent" KPI calculations, monthly summary data passed to Claude, and chat context injection (transactions list, category totals, 3-month trends). Update AI categorisation prompt to include transfer categories with descriptions so Claude knows when to use them. Transaction list: muted visual treatment + a "Transfer" badge for transfer-type rows. Merchant memory works as normal for transfers. (Shipped 2026-05-27: existing `Savings` category renamed → `Savings Transfer` and flipped to `type='transfer'`; category create/edit UI now exposes a Type picker so users can self-define income/expense/transfer categories. Credit Card Payment intentionally not seeded.)

  > **Why this matters:** with both a spending account and a savings account imported, every savings transfer currently shows up twice (outgoing + incoming) and credit card payments are counted a third time on top of per-transaction spend. Transfer exclusion makes totals reflect real spend.

---

- [x] Monthly summary view — Claude-generated one-page recap (spend vs budget, vs prior month, notable patterns)
- [x] Full-text transaction search — shipped as part of Tide pass
- [x] **Multi-household + profile-chip switcher** — `household_members` join table, in-app create-household action, profile chip shows display name + active household subtitle, Popover menu lists memberships + create + settings + sign-out. Settings → Household tab gets a "Households" panel for create/switch. See `docs/work/2026-05-28-multi-household.md`.
- [ ] **Merge Dining Out + Takeaways → "Dining & Takeaways"** — the two categories overlap too much in practice. Migration: rename "Dining Out", reassign all transactions + merchant_category_map rows from "Takeaways", delete "Takeaways". One migration file.
- [ ] **Add "Housing" default category** — mortgage, rent, body corp, rates have no home. Add system category via migration; update AI categorisation prompt examples.
- [x] **Transaction notes UI + Claude awareness** — `notes` column exists but is invisible. (a) inline editable note on the transaction row; (b) inject non-empty notes into chat context + summary prompt so Claude sees annotations like "normal — dog vet, every 3 months". (Shipped 2026-05-27, PR #28.)
- [ ] **Unusual transaction flagging** — rule-based anomaly detection surfaces transactions that look out-of-place: amount >2× the historical average for that category, large one-off charges (configurable threshold, default $300) from a merchant never seen before, or amount/category mismatch (e.g. $1,000 categorised as Fuel). Flagged transactions appear in a "Flagged for review" section on the Summary page; dashboard shows a badge count linking through. Dismiss by adding a note to the transaction — a note means "user has acknowledged this", no flag shown again (uses the existing `notes` column, no new schema). Settings page: configurable thresholds (large-transaction floor, category-spike multiplier). Depends on transaction notes UI.
- [ ] **Import summary** — post-upload breakdown: X imported, X duplicates, X from merchant memory, X from Claude, X recurring, X uncategorised. Display inline on the import page.
- [ ] **Auto-run recurring detection after import** — currently manual trigger only; run automatically as a post-import step
- [x] **Category cap strip on the transactions screen** — shipped 2026-09-01, branch
      `claude/tx-category-cap-strip` (`CategoryCapStrip`). Both triage decisions implemented as
      settled. See `docs/work/2026-09-01-tx-category-cap-strip.md`. Original shaping:
      when the transactions list is filtered to a
      category (`?cat=<id>`), show that category's cap and progress on the page, on or around the
      filter bar. Everything needed is already on the page: `month`, `sp.cat`, and
      `getBudgetsWithActuals(month)` returns `{category, budget, actual_cents}` directly. Two
      decisions settled at triage: **(a)** show the category's _full month_ spend, not the
      currently-filtered spend — otherwise adding a search term makes the figure disagree with the
      Budgets page for the same category; **(b)** render nothing for income/transfer categories,
      which have no cap (`getBudgetsWithActuals` filters to `type = 'expense'`). Depends on global
      caps (PR #37) only in that it removes the "which month's cap?" question. ~half a session.

- [x] **Chat write actions: budget caps** _(first slice of the "Write actions" backlog item below)_ —
      **shipped 2026-09-01** — `setBudgetCap` + `clearBudgetCap`, no `execute`, confirmation card in
      the thread; chat model moved to `claude-opus-5`. See
      `docs/work/2026-09-01-chat-budget-write-tool.md` + ADR 006. Decisions settled at triage: - **Stay in the Vercel AI SDK.** `api/chat/route.ts` uses `streamText` + `@ai-sdk/anthropic`
      feeding Assistant UI; use the AI SDK's own `tools` + Zod surface. Dropping to the raw
      Anthropic SDK means rebuilding the streaming/UI plumbing for no gain. - **Confirmation is structural, not prompted.** Define the tool _without_ an `execute`
      function so the call streams to the client, Assistant UI renders a confirm card, and the
      write runs through the existing `upsertBudget` server action on click.
      **Why this is a hard requirement:** chat context injects merchant names and transaction
      descriptions, which come from imported bank statements — attacker-influenceable text. Once
      Claude can write, a crafted merchant name is a write primitive. A system-prompt rule to
      "always confirm" does not hold, because injected text competes with the system prompt on
      equal footing; a UI gate does. - **Resolve server-side.** The tool takes a category ID from an injected list; the handler
      re-derives `household_id` via `getHouseholdId()` exactly as `upsertBudget` does. Never
      trust a household or category supplied by the model. - **Caps only in v1.** Recategorising transactions and recurring flags come after the
      confirmation pattern is proven — different blast radius, different confirmation UI shape. - Global caps (PR #37) shrank this: the tool signature is `(categoryId, amountCents)` with no
      month argument and no "this month or every month after?" ambiguity to design around. - Bundle in: `route.ts:41` pins `claude-sonnet-4-5`, a 4.5-era model. Tool-calling reliability
      is exactly where the current Claude 5 family pulls ahead.

- [ ] In-app budget alerts: "You're 80% through Dining & Takeaways"
- [ ] Multi-account view (net position across all accounts)
- [ ] CSV export of filtered transactions
- [ ] Mobile-responsive polish pass
- [x] Dark mode — shipped in Tide foundation (next-themes + ThemeToggle)
- [ ] Persisted chat history (optional upgrade — store threads in Supabase)
- [ ] **Month picker enhancement** — click the month label to open a Popover year+month grid; jump directly instead of stepping one month at a time
- [ ] **Category icon picker** — Lucide icon picker in category management UI; `icon` column already exists in schema

---

## Design Direction: Dashboard vs Summary (Unresolved)

> **Status:** Discussed 2026-05-25. No code changes made yet — captured here for the next revisit.

### The problem

With `/dashboard` and `/summary` both existing, the current split is thin:

- Dashboard: charts + numbers (any month, via selector)
- Summary: AI narrative (any month, via selector)

They tell the same story in different formats, about the same data, for the same months. Navigating between them feels redundant rather than complementary.

### Proposed redesign: purpose-driven split

**Dashboard → "This Month" (status view)**

- Always current month, no month selector
- Answers: _"How are we tracking right now?"_
- Budget progress bars: % used per category, colour-coded green/amber/red
- Days remaining in the month + projected overspend at current pace (simple linear extrapolation)
- Top merchants month-to-date
- Fixed costs / recurring confirmed this month
- Fast: pure Supabase queries, no AI call
- Rename nav item to "This Month" to make the intent obvious

**Summary → "Monthly Recap" (historical view)**

- Past months only — current month could be hidden or shown as "in progress" with a caveat
- Answers: _"How did that month go?"_
- Claude-generated narrative as it is now: headline, over-budget, vs prior month, patterns
- The AI angle makes more sense for closed months — you're reflecting, not course-correcting
- Rename nav item to "Recap" or "Monthly Recap"

### Trade-offs to weigh before building

|                                 | In favour                                                      | Against                                                  |
| ------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| Lock dashboard to current month | Clear mental model, faster load                                | Lose ability to compare chart visuals across past months |
| AI on summary only              | Appropriate framing (retrospective), no latency on status view | Current month has no AI context — chat fills that gap    |
| Rename nav items                | More honest about purpose                                      | Minor churn, users (both of them) already know the app   |

### Open questions before committing

- Do we miss the ability to look at a past month's charts (bar chart breakdown)? If yes, keep dashboard's month selector but default to current.
- Does the current month deserve an AI "how are you tracking?" card too — a lightweight version, not a full recap? That would need a different prompt framing ("you're 18 days in, on this trajectory...").
- Is the "days remaining + projected overspend" projection actually useful or just noisy? Only real usage will tell.

### Recommended next step

Use the app for 1–2 months as-is. If the duplicate-page friction is felt in practice, implement the redesign as build order item #17. If you find yourself only using one of the two pages, that's the signal.

---

## Known bugs — high priority

- **Duplicate detection across import formats (HIGH, added 2026-12-08).**
  - **The bug:** `selectNewOccurrences` (`src/lib/import/duplicates.ts`) and `commit_import`
    match on the exact `(date, amount_cents, description)`. ANZ describes the same transaction
    differently in CSV exports ("4835-\*\*\*\*-\*\*\*\*-4715 Df The Warehous") and in
    statement PDFs ("EP THE WAREHOUSE …"). Re-importing overlapping months in the other format
    therefore inserts duplicates.
  - **Seen on 2026-12-08:** a 1,727-row PDF draft would have duplicated about 650 Apr–Aug rows.
    The 1,075 genuinely new rows were inserted by hand instead, on days with no existing
    transactions; every overlapping day matched exactly on count and sum.
  - **Direction:** match on `(date, amount_cents)` occurrence counts within the account, with
    the description used only as a tie-breaker. Treat a day whose count and sum already match
    as fully covered. Show likely duplicates in the preview rather than dropping them silently.
    The same matching should serve the Akahu backfill (item 4).
  - **Check after fixing:** account balance reconciliation (slice 0 of item 3) should show no
    unexplained amount across the re-imported months.

## Next enhancements — approved sequence

### Up next — Scan grocery receipts

Turn one supermarket charge into an itemised breakdown without counting the spend twice. Start with a phone photo of a PAK’nSAVE, Woolworths (Countdown) or Costco NZ receipt. No loyalty card or retailer app required.

- [ ] **Capture and review.** Extract store, date, total, products, quantities, weights, prices and discounts. Show the photo beside editable lines. Flag uncertain readings and any difference between the line sum and the printed total, in cents.
- [ ] **Match the bank charge.** Suggest an existing household transaction by merchant, amount and date. Let the user confirm, correct or leave it unmatched. Detect repeat scans. Keep the bank transaction as the sole source for spending totals and preserve manual categories.
- [ ] **Use confirmed items.** Show food versus household supplies and unit price changes in Tide. Extend the read-only MCP connector with household-scoped item summaries and coverage, so answers distinguish scanned purchases from total grocery spend. Keep receipt images, loyalty IDs and payment details out of tool responses.
- [ ] **Validate the first release.** Test a sample from each retailer, a weighted item, a discount, duplicate scans, ambiguous matches and cross-household access. Confirm that totals stay unchanged after linking or unlinking.

Consider Paperless-ngx for OCR and archiving after testing the photo flow. Require explicit opt-in before sending images to a hosted model.

### Other roadmap items

1. **Reliability — merged in PR #40.** Atomic imports, household isolation, consistent totals and protected manual choices. Production migration status still needs verification.
2. **ANZ automatic imports — merged in PR #41; live sync stays off (`BANK_SYNC_ENABLED=false`) until production activation (`docs/anz-setup.md`).** Akahu Personal App, explicit account mapping, settled transactions, resumable daily imports, correction/deletion reconciliation and visible bank-data freshness. CSV/PDF remains available. Live credentials and consent are deployment steps.
3. **Claude connector (read-only MCP server) — read-only endpoint and tools merged in PR #66.** Ask Claude about household finances from claude.ai (web and mobile) through a read-only remote MCP server inside the app (`/api/mcp`). Auth is Supabase Auth's OAuth 2.1 server, RLS-scoped to the user's household, with a database-level guard so OAuth-client tokens can never write. Ten tools: coverage, overview, category, budget-vs-actual with historical caps, category detail with one-offs, merchant history, search, account activity, recurring and categories. Includes an audit log. Owner-only access (Megan doesn't use Claude). Plan: `docs/mcp-connector-plan.md`.
   - **Slice 0 — stored account balances**: plan in `docs/work/2026-12-08-account-balances.md`. Real balances matter beyond the connector, for example net position, the multi-account view and statement reconciliation.
4. **Akahu backfill without duplicates — added 2026-12-08; order relative to catch-up to confirm.** The Shared Spending link's `cutover_date` is 2026-12-05. Everything earlier came from PDF/CSV statement imports. When this item was added, September and October 2026 had no transactions and July stopped on 9 July; a multi-statement PDF import on 2026-12-08 has since filled Oct 2025–Nov 2026, so check the remaining gaps with balance reconciliation first. Re-running the sync only fetches from the cutover, and moving the cutover earlier would duplicate the statement rows. The feature:
   - **Range:** the user picks a date range to backfill from Akahu for a linked account.
   - **Staging:** incoming records are staged with the existing run, lease and window machinery, outside the daily cron.
   - **Matching:** incoming records are matched against existing statement-imported rows (`source in ('csv','pdf')`, same account, not removed) on amount, date within ±1–2 days, and normalised merchant/description similarity. Matched rows are adopted (linked to the provider ID, keeping category, notes and recurring flags). Only genuinely missing rows are inserted.
   - **Preview before commit:** to insert, adopted, ambiguous (the user resolves or skips) and statement-only rows (present in the statement but not in Akahu).
   - **Commit:** atomic, like the other imports (ADR 004).

   This builds on the daily sync's conservative adoption, which today requires an exact single date, amount and description match and stops the whole window on ambiguity (`finish_bank_sync`, `docs/anz-setup.md`). It also closes the coverage gaps the Claude connector reports.
   - Open question: how far back Akahu returns transaction history for ANZ (and whether a Personal App can request older history than its first sync). The current code already assumes about 2 years (`earliestDate = access_granted_at − 730 days` in `src/lib/bank/akahu.ts`); confirm for ANZ. Account balances (slice 0 of item 3) let a backfill be checked against statement closing balances.

5. **Import upload experience — added 2026-12-08.** A 64-page, 9-statement PDF now imports
   correctly (PR #59, chunked reading), but takes a few minutes. The UI shows only a pending
   state. On a phone, the request was lost when the screen locked or the user switched apps,
   even though the server finished and staged a 1,727-row draft in `import_drafts`.
   - **Progress:** show visible progress, for example "Reading pages 13–18 of 64" or a chunk
     count; at minimum a spinner with elapsed time and "this can take a few minutes".
   - **Resilience:** run the analysis so it survives the client disconnecting (a background job
     with polling).
   - **Resume:** the import page offers "You have an analysed preview waiting — review it" for
     any unexpired, uncommitted draft of this user.
6. **Transaction catch-up on login.** A card-based review queue inspired by Tinder/Slack catch-up: confirm, correct category, skip and undo. Remember review progress; distinguish newly imported transactions from material bank corrections.
7. **Weekly update emails — merged in PR #46 behind `WEEKLY_EMAIL_ENABLED=false`; activation steps in `docs/weekly-email-setup.md`.** A short household update using automatically imported transactions: month-to-date income, spending and net position; categories doing well or exceeding budgets; budget remaining and clearly labelled spending-pace estimates; and the number of transactions needing review, linked to catch-up. Include bank freshness and incomplete-import warnings so missing data never reads as good performance. Reuse the same financial calculations as the app, including refunds and transfer exclusions. Send on a household-selected weekly schedule in Pacific/Auckland, with per-recipient opt-in/unsubscribe, household membership checks and duplicate-safe delivery/retries. Build after automatic imports and persisted review state. Email provider setup and live delivery are separate activation steps; no emails are enabled by this roadmap change.
8. **Focus categories: cut-back goals — shipped 2026-12-09 (#73–#79).** Groceries ($2,600), Shopping ($1,000) and Dining & Takeaways ($700), started in December. Shipped: merchant brand grouping (#74), focus goals and the Budgets toggle (#75; migration applied to production 2026-12-09), the dashboard Focus section (#76), the trend detail sheet (#79), focus push events and a weekly-email block (#77; sent once `PUSH_NOTIFICATIONS_ENABLED` is on), and focus awareness in chat, the monthly recap and the Claude connector (#78). Plans: `docs/work/2026-12-09-focus-categories.md` (why) and `docs/work/2026-12-09-focus-dashboard.md` (build); work logs for each PR in `docs/work/`.

   **Follow-ups (added 2026-12-09).** Small first, in rough priority order. One branch and one PR each unless noted.
   1. **Grouped store names everywhere.** `brandOf` is used in Top Merchants and the trend sheet only. Use it in the dashboard card notes (`src/lib/finance/focus-view.ts`), focus push messages (`src/lib/push/focus-events.ts`, e.g. "$86 at WOOLWORTHS" → "Woolworths") and the monthly recap's merchant totals (`src/lib/finance/summary-calc.ts`). Display only; stored names stay as they are.
   2. **Layout fixes from the first screenshots.** On phones, "14% above old normal" wraps onto two lines in the focus cards (`FocusCardStats`). The trend sheet's month axis needs the year once it spans two (Oct 2025 vs Oct 2026).
   3. **"Sync now" runs the push evaluator.** Today focus and spend alerts only follow the daily bank-sync cron (about 5–6am NZ), so a manual sync never notifies. Run the same evaluation after a successful manual sync, with the same dedupe.
   4. **Step-down link opens the target sheet.** The `focus_win` step-down push links to `/dashboard`. Deep-link to the category's target sheet with the suggested amount filled in (e.g. `/dashboard?focus=<category>&target=<cents>`).
   5. **Per-person notification preferences.** No `notification_prefs` model exists, so Peter and Megan both get every focus event. Add per-user, per-type opt-out (after-purchase, weekly check-in, pace, wins), shared with the existing cap and spend events. Needs a migration (ask before applying it).
   6. **Tune thresholds on real data after about a month.** Big shop ≥ $200 (or 2.5× the median), pace warning at 15% over, the one-off rule, the stale-data window (3 days) and the step-down rule (two months under, rounded up to $50). Check against December–January data before changing anything.
   7. **Planned purchases (later).** Mark a transaction as planned (Christmas, birthdays, school uniforms) so it counts toward the total but not toward pace warnings. Schema change plus a control on the transaction row. Revisit after a month or two of Shopping data.
   8. **Streaks and celebrations (later).** On-target week streaks for Groceries and a "first month under target" state, only on complete data. After the numbers have been trusted for a few weeks.
   9. **Cap history (later).** No longer blocks focus (targets live on the goal, ADR 011), but the Budgets page and the connector still read standing caps for past months. The original slice 0 in `docs/work/2026-12-09-focus-categories.md`.
   10. **Pay-cycle view (only if needed).** Payday-to-payday periods instead of calendar months. The rolling 4 weeks and 3-month average should cover the payday-shop problem; revisit only if they don't.

9. **Data health that explains itself — added and built 2026-12-10 (PR #82).** Warnings like "1 unexplained gap" and
   "Bank data is more than 36 hours old" are correct but give no reason and no next step.
   - **False gap from feed lag (do first).** Akahu's ANZ balance is current, but its settled
     transactions arrive about a day later. The newest bank balance therefore almost always
     disagrees with the imported transactions. On 2026-12-10 the 8 Dec → 9 Dec span showed
     $1,509.18 unexplained with 0 transactions, only because 9 Dec transactions were not in the
     feed yet. Show such a span as "Waiting for transactions" (neutral), not a gap. Use it when
     its end date is after the newest imported bank transaction and within about 3 days. Flag a
     gap only when it stays after the transactions arrive.
   - **Say what it means and what to do.** Each warning gets one plain sentence and an action:
     the dates, the amount, the likely cause (missing statement, duplicate import, pending
     purchase, wrong manual balance), and a button (import a CSV for these dates, sync now,
     edit or delete the manual balance, review possible duplicates).
   - **Severity.** Separate "expected, resolves itself" from "needs you". Only the second uses
     the danger badge and the dashboard banner.
   - **One data-health view.** Settings → Accounts lists per account: coverage by month,
     missing date ranges (for example 15 Oct – 1 Nov 2026 on Shared Spending), reconciliation
     spans, feed freshness, and accounts not shared with Akahu (Savings). Each row links to its
     fix.
   - **Plain wording.** Replace internal terms ("cutover", "anchor", "span", "settled") in the
     UI with everyday words, and add a short "How bank data works" explainer: daily feed, lag,
     settled versus pending, and what Tide can and can't backfill.

## Future / Far Future

| Feature                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Additional bank integrations | ANZ through Akahu is now in the approved sequence above. Other banks and broader app access remain deferred.                                                                                                                                                                                                                                                                                                                                                          |
| NZ spending benchmarks       | Stats NZ publishes Household Expenditure Survey (HES) data. No reliable live API — best approach is to pull HES table once, hardcode NZ median spend by category by household size, and inject into chat context + monthly summary as reference data. No external dependency, low maintenance. Could be a toggle in chat ("compare to NZ averages for a family of 4"). Stats NZ Infoshare API (`api.stats.govt.nz`) exists but is clunky — static snapshot preferred. |
| AA fuel price context        | AA NZ publishes weekly regional fuel prices. Could contextualise fuel spend vs pump price movements — useful if fuel is a notable budget line. Static weekly fetch + store, surfaced in chat context.                                                                                                                                                                                                                                                                 |
| RBNZ interest rate context   | RBNZ publishes the Official Cash Rate (OCR) and mortgage rate data. Useful context when mortgage refixes are coming up — Claude could flag "your fixed rate expires in 3 months, current 2-year rates are X%". Requires mortgage refix date as user input.                                                                                                                                                                                                            |
| Push notifications           | Built in PR #48 behind `PUSH_NOTIFICATIONS_ENABLED=false`, which stays off until the live bank feed is confirmed (`docs/push-setup.md`).                                                                                                                                                                                                                                                                                                                              |
| Axiom logging                | Only worthwhile if sharing with others or debugging production issues.                                                                                                                                                                                                                                                                                                                                                                                                |
| Mobile app                   | React Native / Expo once web is solid.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| OAuth login                  | Google/Apple login — useful if sharing with more people.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Multi-currency support       | Not needed for NZ household.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Unit / automated tests       | Overkill for now — worth adding Vitest for parsing and categorisation logic once the core is stable. Key targets: `lib/parsers/` (CSV format detection, normalisation), `lib/categorise.ts` (Claude response parsing), and any pure utility functions. E2E with Playwright if the app grows to have more users.                                                                                                                                                       |

---

## Claude Code Build Order

Suggested chunking — each is one focused Claude Code session:

1. **Project scaffold** — Next.js 15 + TS + Supabase + shadcn setup, env config, DB schema migrations
2. **Auth + household** — login page, invite link flow, RLS policies
3. **Accounts CRUD** — add/list/delete accounts UI
4. **CSV import pipeline** — upload → papaparse → normalise → store (no categorisation yet)
5. **PDF import pipeline** — upload → pdfjs text extract → Claude parse → store (reuse normalise logic)
6. **Transaction list UI** — table, sort, filter by account/date/category
7. **Category system** — seed defaults, management UI
8. **Merchant memory** — `merchant_category_map` table + lookup logic
9. **AI categorisation** — batch Claude call for unmapped merchants, map updates on override
10. **Dashboard charts** — monthly spend by category, income vs spend, month selector
11. **Budget management** — set/edit budgets, vs-actual bars
12. **Recurring detection** — auto-detect + manual flag, fixed costs card
13. **Chat interface** — Assistant UI setup, Vercel AI SDK route, streaming
14. **Chat agent** — context injection, system prompt, NZD-aware responses
15. **Monthly summary** — Claude-generated recap view
16. **Polish pass** — responsive, dark mode, edge cases, empty states
17. **Import summary** — post-upload breakdown (imported / duplicates / from map / from Claude / recurring / uncategorised)

> **Tip:** Each Claude Code session: one item from the list above + current DB schema as context. Never combine items. Smaller scope = fewer errors and easier debugging.

---

## Open Questions

- [ ] ANZ PDF column structure confirmed (yes — seen from real statement). Test Westpac/ASB PDFs if needed.
- [ ] Credit card sign convention: standardise on debits as positive spend in DB, or keep signed amounts? Decide before Phase 1.
- [ ] Default category set: use the seeded list above or customise before Phase 2?
- [ ] Chat placement: dedicated `/chat` route vs side panel — decide at Phase 4.
