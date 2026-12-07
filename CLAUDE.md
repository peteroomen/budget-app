# Budget App (Tide)

A private household budgeting app for two users (Peter + Megan). Import bank statements, let
Claude categorise transactions, set budget caps, and chat with the data. Do not overbuild. Ship
small slices.

## Docs

- `docs/roadmap.md` — phases and what to build next. Do not build outside the current phase.
- `docs/architecture.md` — stack and tech decisions. Read it before you add a dependency.
- `docs/decisions/` — ADRs. Add one for a significant architectural decision.
- `docs/schema/current.md` — current DB schema. Update it after every migration.
- `docs/work/` — per-feature plans and work logs.

For a bigger feature, write a short plan in `docs/work/YYYY-MM-DD-{slug}.md` and confirm the
approach first. Small changes go straight ahead.

## Safety rules

- Never add `execute` to `setBudgetCap` / `clearBudgetCap` in `src/lib/ai/budget-tools.ts`. The
  chat context holds statement text, so only the UI confirmation card gates the write (ADR 006).
- `WEEKLY_EMAIL_ENABLED` stays false until a Resend domain is verified, `RESEND_API_KEY`,
  `EMAIL_FROM` and `APP_BASE_URL` are set in Vercel, and a `force=1` test send is checked
  (`docs/weekly-email-setup.md`).
- `BANK_SYNC_ENABLED` stays false until the production migration and config are done and the
  user approves the first manual statement comparison (`docs/anz-setup.md`).
- Migrations run with the deploy, not before. Do not apply one to production by hand.
- Do not persist chat history to the DB. Chat is session-only by design.
- Do not add Axiom or other observability tooling yet.

## Gotchas

- Vercel's framework root is `src/`, so repo-root `public/` is not served in production. Put
  static assets under `src/app` (or import them so they emit to `/_next/static`).
- Routes fetched without a session (manifest, `sw.js`, `offline`) are excluded in the
  `src/middleware.ts` matcher. Self-authenticating routes (`/api/cron/`,
  `/api/email/unsubscribe`) bypass it in `src/lib/supabase/middleware.ts`. Add new ones there,
  or they 307 to `/login`.
- Use `TIDE_ANTHROPIC_API_KEY`, not `ANTHROPIC_API_KEY`. Claude Desktop shadows the standard
  name with an empty value on macOS (ADR 002).
- Node 22 is required. On a Mac, run `source ~/.nvm/nvm.sh && nvm use 22` before pnpm scripts.
- `next lint` rewrites `tsconfig.json`. Revert that change before you commit.
- Keep Next.js at `15.5.18` or later. Do not downgrade: Vercel blocks 15.3.3 for a CVE.

## Conventions

- Store money as integer `amount_cents`. Never use floats for money.
- Normalise merchant names before you store or look them up (`src/lib/parsers/normalise.ts`).
- No direct Supabase client in components. All DB access goes through server actions or API
  routes.
- Use shadcn/ui components, not raw HTML equivalents. shadcn `Select` does not write to native
  form data: in a server-action form, use controlled `useState` + `<input type="hidden">`.
- Return typed errors (`{ data, error }`). Do not swallow errors.
- No `console.log` in committed code. Use `console.error` for real errors in server code only.
- Keep components small. Split a component at about 150 lines.
- Theme: `font-display` (Fraunces) for H1s, CardTitles and hero metrics. `font-mono` (JetBrains
  Mono) for tabular numbers. Badge variants: `accent`, `warn`, `danger`, `outline`.

## Git

- Never commit directly to `main`. Branch prefixes: `feature/`, `fix/`, `chore/`, `docs/`,
  `refactor/`.
- Use conventional commit messages (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`).
- One roadmap item = one branch = one PR.
- Run `pnpm lint` and `pnpm type-check` before you commit. Do not bypass the Husky hooks.
