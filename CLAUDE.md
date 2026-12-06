# Budget App — Claude Code Instructions

This file is read automatically by Claude Code at the start of every session.
**Do not skip it. Do not start writing code before completing the pre-session checklist below.**

---

## What This Project Is

A personal household budgeting web app for two users (Peter + Megan).
Core loop: import bank statements → AI categorises transactions → set budgets per category → chat with your data.

**This is a private tool for two people. Do not overbuild. Ship small slices.**

---

## Key Docs

| Doc          | Path                     | Purpose                                                               |
| ------------ | ------------------------ | --------------------------------------------------------------------- |
| Roadmap      | `docs/roadmap.md`        | Phases, features, build order — the source of truth for what to build |
| Architecture | `docs/architecture.md`   | Stack, repo structure, tech decisions, git workflow                   |
| Work logs    | `docs/work/`             | Per-session plan files — read the most recent before starting         |
| Decisions    | `docs/decisions/`        | Architecture decision records (ADRs)                                  |
| DB schema    | `docs/schema/current.md` | Always-current schema — update after any migration                    |

---

## Current State

> **Update this section at the end of every session.**

- **Current phase:** Phase 5 — Polish (in progress). Phases 1–4 fully complete.
- **Weekly email digest, 2026-12-07 (branch `feature/weekly-email-digest`):** First
  notifications slice. A daily Vercel cron (`src/app/api/cron/weekly-email/route.ts`, Bearer
  `CRON_SECRET`) sends a deterministic Monday (Pacific/Auckland) summary — income, spend, net,
  categories over/near cap, review count, bank-freshness — via **Resend's HTTP API with
  `fetch` (no SDK dep)**. Reuses the summary maths: extracted to a pure
  `src/lib/finance/summary-calc.ts` that `getSummaryContext` and the digest both call. Service
  access through a new `security definer` RPC `household_financial_snapshot(uuid,date,date)`
  (service-role grant only). Migration `20261207000000_weekly_email.sql`: `email_prefs`
  (per-member opt-in + unsubscribe token, user-managed via RLS) and `email_send_log` (UNIQUE
  `(household_id,kind,period_key)` → one send per ISO week). Tokenised
  `/api/email/unsubscribe`; both new routes bypass the Supabase middleware. Per-member toggle
  in Settings → Household. 56 tests pass (3 new files), lint + type-check + build pass.
  ⚠️ **Ships off.** `WEEKLY_EMAIL_ENABLED` stays false until a Resend domain is verified,
  `RESEND_API_KEY`/`EMAIL_FROM`/`APP_BASE_URL` are set in Vercel, and a `force=1` test send is
  checked. Migration not yet applied to production (runs with the deploy). See
  `docs/work/2026-12-07-weekly-email-digest.md`, `docs/weekly-email-setup.md` + ADR 008.
- **Push notifications, 2026-12-07 (branch `feature/push-notifications`, stacked on
  weekly-email):** Second notifications slice. Web push (VAPID, new `web-push` dep) for budget
  events — cap crossing 80%/100%, a large single expense, a transaction imported with no
  category. Evaluated after `finish_bank_sync` in the bank-sync cron and after `commitImport`,
  via a pure classifier `src/lib/push/classify.ts` + an orchestrator `evaluate.ts` (DI repo +
  sender) + service entry `service.ts`; reuses `summary-calc`/`household_financial_snapshot`.
  Migration `20261207000001_push_notifications.sql`: `push_subscriptions` (user-managed via RLS)
  and `notification_events` (UNIQUE `(household_id,type,subject_key,period_key)` → fire once).
  Service worker gained `push` + `notificationclick` handlers. Settings → Household has a
  per-device subscribe + "Send test" control. Deterministic content, no AI. 69 tests pass
  (push.test + push-database), lint + type-check + build pass. ⚠️ **Ships off.**
  `PUSH_NOTIFICATIONS_ENABLED` stays false, and real after-sync evaluation stays off, until the
  live bank feed is confirmed; VAPID keys are operator-generated (`npx web-push
generate-vapid-keys`), never committed. **Depends on the weekly-email migration/code** (the
  RPC + `summary-calc`), so it is stacked on that branch. See
  `docs/work/2026-12-07-notifications-push-events.md`, `docs/push-setup.md` + ADR 009.
- **Mobile header + settings tabs, 2026-12-07 (branch `fix/mobile-header-settings-tabs`):** Two
  CSS-only clips found in the logged-in mobile sweep at 375px. (1) The app header bell was clipped
  ~13px past the right edge — `grid-cols-[1fr_auto_1fr]` tracks could not shrink. Fix: side tracks
  `minmax(0,1fr)`, `min-w-0` on the brand cells, and the "Tide" header wordmark hidden below `sm`
  (logo + drawer still brand it). (2) The settings `TabsList` was `overflow-x: visible`, so "Danger
  zone" was clipped and unreachable. Fix: `w-full max-w-full justify-start overflow-x-auto` at the
  call site (`src/components/settings/SettingsTabs.tsx`). Verified at 375px against the live DOM
  (no local Supabase creds). lint + type-check pass. No migration. See
  `docs/work/2026-12-07-mobile-header-settings-tabs.md`.
  ⚠️ **Prod config still open:** Summary and Chat fail on production — `TIDE_ANTHROPIC_API_KEY` is
  not set in the Vercel project env. Set it before relying on the AI features.
- **PWA mobile sweep done, 2026-12-07:** The logged-in sweep of all six authenticated screens at
  375px found no page-level horizontal overflow. The two clips above were fixed; the AI-key config
  gap and the empty-looking transactions filter dropdowns remain.
- **ANZ CSV fix, 2026-12-06 (PR #42, merged):** The ANZ parser dropped rows whose only text was
  the `Type` column (e.g. `Debit Interest`, bank fees), which aborted the whole import. Fixed by
  falling back to `Type` in the ANZ description (`src/lib/parsers/bank-formats.ts`); the old
  `Details` fallback was dead code. Regression test added. No migration.
- **PWA install, 2026-12-06 (PR #43, merged; fix branch `fix/pwa-assets-vercel-root`):** Tide is
  now installable (Android + iOS home screen). No new deps — Next `app/manifest.ts` +
  `app/apple-icon.png` conventions, a conservative service worker (cache-first for `/_next/static/`
  only, network-first navigations, `/offline` fallback), registered in production from
  `src/components/pwa/ServiceWorkerRegister.tsx`.
  ⚠️ **Vercel gotcha (fixed after #43):** Vercel's framework root is `src/`, so the repo-root
  `public/` folder is NOT served in production (the old `public/*.svg` 404 there too). #43 put
  `sw.js`/`offline.html`/icons in `public/` → all 404 on prod. The fix serves every PWA asset from
  `src/app`: icons imported into `manifest.ts` from `src/app/_pwa/` (emitted under
  `/_next/static/media/`), and `sw.js`/`offline` as Route Handlers (`src/app/sw.js/route.ts`,
  `src/app/offline/route.ts`). **Put any new static asset under `src/app` or `/_next/static`, never
  repo-root `public/`.** Manifest/sw/offline are excluded from the Supabase middleware matcher —
  otherwise logged-out fetches 307 to `/login`.
  ✅ The logged-in mobile visual sweep (375px, all six authenticated screens) ran on 2026-12-07.
  No page-level horizontal overflow. It found two small clips, now fixed on branch
  `fix/mobile-header-settings-tabs` (see the 2026-12-07 entry above).
  See `docs/work/2026-12-06-pwa-install.md` + ADR 007. No migration.
- **Chat write actions, 2026-09-01 (PR #39):** Chat write actions: budget caps (branch `claude/chat-budget-write-tool`).
  The chat assistant can now propose setting or clearing a category's cap. Two AI SDK tools
  (`setBudgetCap`, `clearBudgetCap` in `src/lib/ai/budget-tools.ts`) declared **without an
  `execute` function** — the call streams to the client, Assistant UI renders a confirmation card,
  and the write only runs on click through the existing `upsertBudget` / `deleteBudget` server
  actions. ⚠️ **Do not add `execute` to those tools** — that removes the safety gate. The chat
  context injects statement-derived text (merchant names, descriptions), so a prompted "always
  confirm" rule would not hold; the UI gate is the mechanism. Chat model moved from
  `claude-sonnet-4-5` to **`claude-opus-5`**. `zod` promoted to a direct dependency (it was already
  `ai`'s resolved peer at 4.4.3 but not resolvable under pnpm's strict layout). No migration.
  See `docs/work/2026-09-01-chat-budget-write-tool.md` + ADR 006.
- **Cap strip, 2026-09-01 (PR #38):** — Category cap strip on the transactions screen (branch
  `claude/tx-category-cap-strip`). When `/transactions` is filtered to a category (`?cat=…`), a new
  server component `CategoryCapStrip` (`src/components/transactions/CategoryCapStrip.tsx`) shows
  that category's standing cap, the month's spend against it, a `Progress` bar and a % badge —
  same thresholds/colours as `BudgetList` so the two screens agree. The page calls
  `getBudgetsWithActuals(month)` only when `cat` is set. Two decisions carried over from triage:
  the strip shows the **full-month** spend (not the filtered subtotal, which a search term would
  change and put it out of step with the Budgets page), and it renders **nothing** for categories
  with no cap and for income/transfer categories (`getBudgetsWithActuals` is expense-only). No
  migration. See `docs/work/2026-09-01-tx-category-cap-strip.md`.
  ⚠️ Not manually tested — no Supabase data in the build container.
- **ANZ completion, 2026-09-18:** PR #41 now includes Settings → Accounts linking/cutover, sync/pause/resume and Akahu reconnect access; global bank freshness warnings; same-snapshot recap/chat notices; fair resumable worker scheduling and integration coverage. Local 39 tests, lint/types and production build pass; mobile/desktop component flows checked with synthetic actions. See `docs/anz-setup.md` and the work log. Ready-for-review transition follows remote CI. BANK_SYNC_ENABLED stays false until production migration/configuration and the first manual statement comparison are approved. No live bank, paid AI or email calls made. Weekly emails remain after transaction catch-up.
- **Reliability session:** 2026-09-07 — branch `fix/financial-data-integrity`; approved by the user after the audit. Atomic staged imports, household boundary enforcement, consistent full financial snapshots and refund accounting, manual override protection, NZ dates, visible error states, strict parsing and local PostgreSQL regression tests. See `docs/work/2026-09-07-financial-data-integrity.md` and ADR 004. Migration `20260907000000` is **not applied to production** and requires the preceding global-caps migration. Existing recurring flags are conservatively preserved as manual; new activity remains eligible for detection. Bank feeds, catch-up and weekly emails remain separate stages.
- **Last session:** 2026-08-31 — Global budget caps (branch `claude/budget-caps-global-monthly-bli79e`).
  Dropped `budgets.month`; caps are now one standing value per category applying to every month.
  Migration `20260831000000` archives the per-month rows to `archive.budgets_monthly`, collapses to
  one row per `(household_id, category_id)`, and re-keys the unique constraint. Removed the
  auto-seed machinery (`findMostRecentBudgetMonth`, `seedBudgetsFromMonth`, `SeededFromBanner`) and
  the write-during-server-render it caused. Added `deleteBudget` + "Remove budget". Also applied a
  one-off **production data patch** copying June's 16 caps into July/August (backup:
  `backup.budgets_20260831`). See `docs/work/2026-08-31-global-budget-caps.md` + ADR 003.
  ⚠️ **The migration has not been applied to production** — it must run with the deploy, not before.
- **Session before that:** 2026-06-02 — UX polish, issues #33/#34/#35 (PR #36). `GlobalMonthPicker` in
  the app header (month now persists across pages via month-aware nav links + Suspense-wrapped
  `SidebarNavLinks` / `BottomTabBar`); per-page month selectors deleted (`MonthSelector`,
  `SummaryMonthSelector`, `MonthPicker`); system categories can now be deleted; budget rows drill
  through to `/transactions?cat=…&month=…`. See `docs/work/2026-06-02-ux-polish-issues-33-34-35.md`.
- **Previous sessions (all merged):**
  - 2026-05-29 — Month picker enhancement (PR #31). New `MonthJumpPopover` shared component (`src/components/ui/month-jump-popover.tsx`); replaces the static month label in `SummaryMonthSelector` and `MonthPicker` with a clickable trigger that opens a year+month grid Popover. Dashboard uses new `DashboardMonthNav` (H1 as the popover trigger, flanked by prev/next arrows — replaces the old separate `MonthSelector` widget). `allowFuture` controls whether future months are enabled. See `docs/work/2026-05-29-month-picker-enhancement.md`.
  - 2026-05-28 — Multi-household membership + profile-chip switcher (PR #30). New `household_members` join table; `profiles.household_id` as active pointer; `get_my_household_id()` validates membership; `create_household(text)` RPC; `switchHousehold` server action; sidebar/drawer profile chip with household switcher + create + settings. See `docs/work/2026-05-28-multi-household.md`.
  - 2026-05-27 — Transaction notes UI + Claude awareness (PR #28). New `setTransactionNote` server action + `NotePopover` (shadcn Popover + Input + sonner toast). Desktop = hover-revealed pencil when no note, inline pencil next to italic note line when set; mobile = always-visible pencil next to merchant. Notes injected as `— note: …` per transaction in chat context and as a "Transactions with notes" section in the summary prompt. See `docs/work/2026-05-27-transaction-notes-ui.md`.
  - 2026-05-27 — Transfer exclusion (Phase 5 Item C, PR #29). `Savings` → `Savings Transfer`, `type='transfer'`; transfers excluded from dashboard totals, summary, chat context, recurring, fixed costs. Category Type picker in create/edit dialogs. See `docs/work/2026-05-27-transfer-exclusion.md`.
  - 2026-05-27 — Projected income (Phase 5 Items A + B, PR #26). `categories.type`, `households.expected_monthly_income_cents`, Household settings tab, AllocationPanel on budgets, income-vs-expected + spend-vs-budgeted dashboard cards, income injected into chat + summary context. See `docs/work/2026-05-27-projected-income.md`.
  - 2026-05-27 — Per-row transaction delete (PR #27). `deleteTransaction` server action + `DeleteTransactionButton` with Dialog confirm + sonner toast. Desktop = hover-revealed trash; mobile = always-visible. See `docs/work/2026-05-27-tx-row-delete.md`.
  - 2026-05-26 — Vercel edge middleware hotfix (PR #25 + manual deploy). Fixed `MIDDLEWARE_INVOCATION_FAILED` / `ReferenceError: __dirname`. Production healthy: `dpl_6axT7v2xMMvzBqm2iXQc9XW13ptK`.
  - 2026-05-24 — Thorough mobile nav (PR #24). Bottom sheet drawer, tab bar, viewport fixes.
- **All merged to main (build order + extras — PRs #1–#29):**
  - #1 Scaffold · #2 Auth + household · #3 Accounts CRUD
  - #4 CSV import · #5 PDF import · #6 Transaction list
  - #7 Category system · #8 Merchant memory · #9 AI categorisation
  - #10 Dashboard charts · #11 Budget management
  - #12 Recurring detection — auto-detect, manual toggle, Fixed Costs card
  - #13 Chat interface — Assistant UI + Vercel AI SDK, streaming, markdown
  - #14 Chat context injection — transactions, budgets, categories, 3-month trends, recurring
  - #15 Monthly summary — Claude-generated recap page
  - #16 Polish pass — skeletons (6 pages), empty states, mobile overflow, accessibility
  - category_source + is_manual tracking columns
  - Admin page — `/admin` (role-gated), delete-all-transactions + delete-all-merchant-mappings
  - Budget auto-seed — auto-copy from previous month; dismissible Alert banner
  - Nav/layout restructure — sidebar primary/secondary split, mobile bottom tab bar + Sheet drawer
  - Tide design system (PRs #21 + #22 + #23) — CSS tokens, dark mode, Fraunces + JetBrains Mono, per-page passes, import dropzone, chat chips, budget KPI stats, summary compare bars, sidebar dark-mode row + sign-out, `TIDE_ANTHROPIC_API_KEY` fix
  - Thorough mobile nav (PR #24) — bottom sheet drawer, tab bar, viewport fixes
  - Mobile bugfixes (PR #25)
  - Projected income (PR #26) — Phase 5 Items A + B: `categories.type`, declared income, allocation panel, dashboard cards, chat/summary context
  - Per-row transaction delete (PR #27)
  - Transaction notes UI + Claude awareness (PR #28) — `NotePopover`, notes in chat + summary context
  - Transfer exclusion (PR #29) — Phase 5 Item C: `type='transfer'`, excluded from all spend aggregation, Type picker in category UI
  - Multi-household membership + profile-chip switcher (PR #30) — `household_members` join table, `create_household` RPC, `switchHousehold` action, sidebar/drawer profile chip
  - Month picker enhancement (PR #31) — `MonthJumpPopover`, `DashboardMonthNav`, year+month grid popover on dashboard/budgets/summary
  - Import summary preview/confirm (PR #32, build order #17) — `import_history` table, `analyseImport` + `commitImport` actions, 3-step UI, "Recent imports" card
- **Open PRs at session start:** #38 transaction category cap strip, #39 chat budget write tool. Reliability PR being opened from `fix/financial-data-integrity`.
- **Vercel / build config (main branch):**
  - `vercel.json`: `buildCommand: "pnpm run build"`, `outputDirectory: ".next"` (resolves to `src/.next` from Vercel's `src/` framework root)
  - `next.config.ts`: `distDir: 'src/.next'` + `NormalModuleReplacementPlugin` replacing `testmode/context.js` with noop for edge runtime
  - `scripts/patch-testmode.js`: prebuild that overwrites `node_modules/next/dist/experimental/testmode/context.js` with a noop (busts webpack cache on Vercel)
  - `eslint.config.mjs`: `{ ignores: ['src/.next/**'] }` prevents linting of build artifacts
  - Next.js `15.5.18` — do NOT downgrade; 15.3.3 is Vercel-blocked for CVE
- **Remaining build order items:**
  - ~~**#17** Import summary~~ — shipped in PR #32. All 17 build order items now complete.
- **Deferred (not blocking):**
  - Auto-run recurring detection after each import (currently manual-trigger only)
  - Summary "Regenerate" button
  - Dashboard bottom row (recent transactions + quick actions)
  - Header search, notification bell (roadmapped, not built yet)
  - Set `TIDE_ANTHROPIC_API_KEY` in Vercel project env before deploying to production
- **Known issues:** Node 22 required. On a local Mac: `source ~/.nvm/nvm.sh && nvm use 22` before pnpm scripts. In the Claude Code remote container there is no nvm — Node 22 is already on PATH at `/opt/node22/bin`, so skip that step. `next lint` rewrites `tsconfig.json` as a side effect; revert it before committing.
- **Components available:** `Skeleton`, `Tooltip`, `Avatar`, `Sheet`, `Badge`, `Switch`, `Popover`, `MonthJumpPopover` (all in `src/components/ui/`). Chat write confirmations: `BudgetCapCard` / `BudgetCapToolUI` in `src/components/chat/`. `Textarea` is **not** installed — single-line `Input` is used for notes.
- **Prop convention:** `SummaryMonthSelector`, `MonthPicker`, and `MonthJumpPopover` use `allowFuture` (not `isAdmin`) — the page passes `allowFuture={isAdmin}` so the selector stays role-agnostic. `DashboardMonthNav` still accepts `isAdmin` (converts internally to `allowFuture`).
- **Theme:** `font-display` = Fraunces (serif, use on H1s + CardTitles + hero metrics). `font-mono` = JetBrains Mono (use on tabular numerics). Badge variants: `accent` (sage wash), `warn` (gold), `danger` (rust), `outline`.
- **Env vars:** Use `TIDE_ANTHROPIC_API_KEY` (not `ANTHROPIC_API_KEY`) — Claude Desktop shadows the standard name with an empty value on macOS. See `docs/decisions/002-tide-anthropic-api-key-env-var.md`.

---

## ⚠️ Pre-Session Checklist — Complete Before Writing Any Code

You must complete every step in order. Do not proceed to code until the plan file exists and has been confirmed.

**1. Orient**

- [ ] Read `docs/roadmap.md` — identify the current phase and the specific item being worked on today
- [ ] Read the most recent file in `docs/work/` — understand what was done last session and what was deferred
- [ ] Read `docs/schema/current.md` — know the current DB shape before touching anything data-related

**2. Clarify**

- [ ] If the task is ambiguous, ask one focused clarifying question before proceeding. Do not make assumptions and build the wrong thing.

**3. Plan**

- [ ] Write a plan file to `docs/work/YYYY-MM-DD-{slug}.md` using the format below
- [ ] Plan must include a **Manual test steps** section — happy path + at least one edge/failure case
- [ ] Present the plan as a summary to the user and get explicit confirmation before writing code
- [ ] **Do not write a single line of application code until the plan is confirmed**

**4. Branch**

- [ ] `git checkout -b feature/{name}` (unless this is the very first scaffold commit to main)

---

## Plan File Format

Filename: `docs/work/YYYY-MM-DD-{short-slug}.md`
Example: `docs/work/2026-05-22-csv-import.md`

```markdown
# {Feature / Task Name}

**Date:** YYYY-MM-DD  
**Branch:** feature/{name}  
**Roadmap item:** Phase N — {item name}

## Goal

One sentence: what does "done" look like for this session?

## Approach

How will this be built? Key technical decisions made upfront.
Call out anything non-obvious or where multiple approaches were considered.

## Steps

- [ ] Step 1
- [ ] Step 2
- [ ] Step 3
      (Be specific — vague steps lead to vague output)

## Manual test steps

How to verify this works end-to-end after the code is written.
Cover the happy path and at least one failure/edge case.

- [ ] Test step 1 (e.g. navigate to X, do Y, expect Z)
- [ ] Test step 2
- [ ] Edge case: what happens if …

## Out of scope for this session

Explicitly list anything related but not being done today.

---

<!-- Fill in below during/after the session -->

## What actually happened

(decisions made, approaches changed, surprises)

## Files created / modified

(list key files)

## Deferred to next session

(anything punted — be specific so next session picks it up cleanly)

## Status

- [ ] In progress
- [ ] Complete
- [ ] Partial — see deferred
```

---

## Post-Session Checklist

Do not close the session without completing these steps:

- [ ] Fill in the "What actually happened", "Files changed", and "Deferred" sections of the plan file
- [ ] Update the **Current State** section of this file (`CLAUDE.md`)
- [ ] Update `docs/schema/current.md` if any migrations were added or changed
- [ ] Add an ADR to `docs/decisions/` if a significant architectural decision was made
- [ ] Run `pnpm lint` — fix any errors before committing
- [ ] Run `pnpm type-check` — fix any type errors before committing
- [ ] Commit with a conventional commit message and push the branch

---

## Stack (quick reference)

```
Next.js 15 (App Router) · TypeScript (strict) · Supabase · shadcn/ui · Tailwind CSS
Vercel AI SDK · Assistant UI · Anthropic Claude API
papaparse (CSV) · Claude API native PDF support (PDF parsing — pass file as base64 document block, no extraction lib needed)
pnpm · ESLint · Prettier · Husky + lint-staged · Git + GitHub · Vercel
```

Full details in `docs/architecture.md`.

---

## Coding Conventions

- **TypeScript strict mode** — no `any`, no `@ts-ignore` without a comment explaining why
- **No direct `supabase` client in components** — all DB access goes through server actions or API routes
- **Amount handling** — always store as `amount_cents` (integer). Never floats for money.
- **Merchant names** — always normalise before storing or looking up (uppercase, strip trailing digits/card numbers). See `lib/parsers/normalise.ts`
- **Errors** — use typed error returns (`{ data, error }` pattern from Supabase), don't swallow errors silently
- **Components** — small and focused. If a component exceeds ~150 lines, split it
- **shadcn/ui always** — never use raw HTML equivalents (`<select>`, `<input>` outside of shadcn) when a shadcn component exists. shadcn `Select` doesn't wire to native form data — use a controlled `useState` + `<input type="hidden">` pattern when inside a server-action form
- **No `console.log` in committed code** — use `console.error` for genuine errors in server code only

---

## Git Conventions

- **Never commit directly to `main`** after the initial scaffold commit
- Feature branches: `feature/`, `fix/`, `chore/`, `docs/`, `refactor/`
- Conventional commit messages: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`
- One roadmap item = one branch = one PR
- Husky runs lint-staged on pre-commit — fix lint errors before committing, do not bypass the hook

---

## ADR Format

Create at `docs/decisions/NNN-{title}.md` (e.g. `docs/decisions/001-pdf-parsing-approach.md`):

```markdown
# ADR NNN: {Title}

Date: YYYY-MM-DD
Status: Accepted

## Context

Why did this decision need to be made?

## Decision

What was decided?

## Consequences

What are the trade-offs? What does this make easier or harder?
```

---

## Things Not To Do

- Don't start writing code before the plan file exists and is confirmed
- Don't add new dependencies without checking `docs/architecture.md` first
- Don't build features outside the current phase — check the roadmap
- Don't persist chat history to the DB (session-only by design — see roadmap)
- Bank integration is now approved in the roadmap: ANZ through a single-user Akahu Personal App only. Additional banks and broader access remain deferred.
- Don't add Axiom or other observability tooling yet
- Don't add tests in Phase 1–2 — add Vitest at Phase 3 for parsing/categorisation logic
- Don't bypass Husky hooks
