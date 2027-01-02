# Current Database Schema

> Auto-maintained. Update this file after every migration.

**Migrations:** up to `20270104000000_connector_corrections.sql` (production status of each migration: check deploy history)
**Last updated:** 2027-01-03

---

## Tables

### households

| Column                        | Type        | Notes                                                                                      |
| ----------------------------- | ----------- | ------------------------------------------------------------------------------------------ |
| id                            | uuid (PK)   | Default gen_random_uuid()                                                                  |
| name                          | text        | Not null                                                                                   |
| expected_monthly_income_cents | integer     | Nullable. Single household-wide projected monthly income used for dashboards + AI context. |
| created_at                    | timestamptz | Default now()                                                                              |
| updated_at                    | timestamptz | Auto-updated via trigger                                                                   |

### profiles

| Column       | Type        | Notes                                                                                             |
| ------------ | ----------- | ------------------------------------------------------------------------------------------------- |
| id           | uuid (PK)   | FK → auth.users(id), cascade delete                                                               |
| household_id | uuid        | FK → households(id), nullable. **Active** household pointer (user may belong to many — see below) |
| email        | text        | Not null                                                                                          |
| display_name | text        | Nullable                                                                                          |
| created_at   | timestamptz | Default now()                                                                                     |
| updated_at   | timestamptz | Auto-updated via trigger                                                                          |

Auto-created via trigger on `auth.users` insert.

### household_members

| Column       | Type        | Notes                                          |
| ------------ | ----------- | ---------------------------------------------- |
| user_id      | uuid        | FK → auth.users(id), cascade delete            |
| household_id | uuid        | FK → households(id), cascade delete            |
| role         | text        | Default 'member'. CHECK in ('owner', 'member') |
| created_at   | timestamptz | Default now()                                  |

Primary key: `(user_id, household_id)`. A user may belong to many households; `profiles.household_id` records which one is currently active.

### accounts

| Column       | Type              | Notes                                         |
| ------------ | ----------------- | --------------------------------------------- |
| id           | uuid (PK)         | Default gen_random_uuid()                     |
| household_id | uuid              | FK → households(id), cascade delete, not null |
| name         | text              | Not null                                      |
| institution  | text              | Nullable                                      |
| currency     | text              | Default 'NZD'                                 |
| type         | account_type enum | 'spending', 'saving'                          |
| created_at   | timestamptz       | Default now()                                 |
| updated_at   | timestamptz       | Auto-updated via trigger                      |

### categories

| Column       | Type        | Notes                                                                                                                                                                                                                                 |
| ------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id           | uuid (PK)   | Default gen_random_uuid()                                                                                                                                                                                                             |
| household_id | uuid        | FK → households(id), cascade delete, not null                                                                                                                                                                                         |
| name         | text        | Not null                                                                                                                                                                                                                              |
| color        | text        | Nullable                                                                                                                                                                                                                              |
| icon         | text        | Nullable                                                                                                                                                                                                                              |
| is_system    | boolean     | Default false                                                                                                                                                                                                                         |
| type         | text        | Default 'expense'. CHECK in ('income', 'expense', 'transfer'). Income category seeded as 'income'; existing `Savings` system row renamed to `Savings Transfer` and flipped to 'transfer' by `20260527000001_savings_to_transfer.sql`. |
| created_at   | timestamptz | Default now()                                                                                                                                                                                                                         |
| updated_at   | timestamptz | Auto-updated via trigger                                                                                                                                                                                                              |

Unique constraint: `(household_id, name)`

### transactions

| Column          | Type        | Notes                                                               |
| --------------- | ----------- | ------------------------------------------------------------------- |
| id              | uuid (PK)   | Default gen_random_uuid()                                           |
| account_id      | uuid        | FK → accounts(id), cascade delete, not null                         |
| date            | date        | Not null                                                            |
| amount_cents    | integer     | Not null. Natural sign: income +, expense −                         |
| description     | text        | Not null (raw from statement)                                       |
| merchant_name   | text        | Nullable (normalised)                                               |
| category_id     | uuid        | FK → categories(id), set null on delete                             |
| category_source | text        | Nullable. 'claude' \| 'manual' \| 'map' — how category was assigned |
| is_recurring    | boolean     | Default false                                                       |
| notes           | text        | Nullable                                                            |
| source          | text        | 'csv', 'pdf' or 'bank'                                              |
| created_at      | timestamptz | Default now()                                                       |
| updated_at      | timestamptz | Auto-updated via trigger                                            |

### merchant_category_map

| Column        | Type        | Notes                                                                                       |
| ------------- | ----------- | ------------------------------------------------------------------------------------------- |
| id            | uuid (PK)   | Default gen_random_uuid()                                                                   |
| household_id  | uuid        | FK → households(id), cascade delete, not null                                               |
| merchant_name | text        | Not null (normalised)                                                                       |
| category_id   | uuid        | FK → categories(id), cascade delete, not null                                               |
| is_manual     | boolean     | Default false. True when set via manual override; prevents recategoriseAll from overwriting |
| created_at    | timestamptz | Default now()                                                                               |
| updated_at    | timestamptz | Auto-updated via trigger                                                                    |

Unique constraint: `(household_id, merchant_name)`

### budgets

| Column       | Type        | Notes                                         |
| ------------ | ----------- | --------------------------------------------- |
| id           | uuid (PK)   | Default gen_random_uuid()                     |
| household_id | uuid        | FK → households(id), cascade delete, not null |
| category_id  | uuid        | FK → categories(id), cascade delete, not null |
| amount_cents | integer     | Not null                                      |
| created_at   | timestamptz | Default now()                                 |
| updated_at   | timestamptz | Auto-updated via trigger                      |

Unique constraint: `(household_id, category_id)`

Caps are **global** — one standing value per category, applying to every month. The `month`
column was dropped in `20260831000000_global_budget_caps.sql`; the pre-collapse per-month rows
are retained in `archive.budgets_monthly` (the `archive` schema is not exposed via PostgREST).

### uploads

| Column      | Type               | Notes                                        |
| ----------- | ------------------ | -------------------------------------------- |
| id          | uuid (PK)          | Default gen_random_uuid()                    |
| account_id  | uuid               | FK → accounts(id), **nullable**              |
| filename    | text               | Not null                                     |
| file_type   | file_type enum     | 'csv' or 'pdf'                               |
| uploaded_at | timestamptz        | Default now()                                |
| row_count   | integer            | Nullable                                     |
| status      | upload_status enum | 'pending', 'processing', 'complete', 'error' |
| created_at  | timestamptz        | Default now()                                |
| updated_at  | timestamptz        | Auto-updated via trigger                     |

### import_history

| Column              | Type        | Notes                                                        |
| ------------------- | ----------- | ------------------------------------------------------------ |
| id                  | uuid (PK)   | Default gen_random_uuid()                                    |
| household_id        | uuid        | FK → households(id), cascade delete, not null                |
| account_id          | uuid        | FK → accounts(id), set null on delete, nullable              |
| filename            | text        | Not null                                                     |
| file_type           | text        | 'csv' or 'pdf', not null                                     |
| bank_format         | text        | Nullable. 'ANZ' \| 'ASB' \| 'Westpac' \| 'BNZ' \| null (pdf) |
| imported_count      | integer     | Transactions inserted. Default 0                             |
| duplicates_count    | integer     | Transactions skipped as duplicates. Default 0                |
| from_map_count      | integer     | Categorised from merchant map. Default 0                     |
| from_claude_count   | integer     | Categorised by Claude AI. Default 0                          |
| uncategorised_count | integer     | No category assigned. Default 0                              |
| imported_at         | timestamptz | Default now()                                                |
| created_at          | timestamptz | Default now()                                                |

Note: new imports write to `import_history` only. The older `uploads` table is preserved for historical records but no longer written to by new code.

---

## Enums

- `account_type`: spending, saving
- `upload_status`: pending, processing, complete, error
- `file_type`: csv, pdf

## Functions

- `handle_updated_at()` — trigger function, sets `updated_at = now()` on update
- `handle_new_user()` — trigger function, inserts a `profiles` row when `auth.users` row is created
- `get_my_household_id()` — helper for RLS policies, returns the **active** household for the current user. Validates that `profiles.household_id` is still a real membership row in `household_members`; falls back to the oldest membership if not; returns null if the user has no memberships.
- `seed_default_categories(p_household_id uuid)` — inserts the Tide default category set (system flag = true, Income → type='income', Savings Transfer → type='transfer' to match `20260527000001_savings_to_transfer.sql`, everything else → type='expense'). Callable only internally by `create_household` (execution revoked from public, anon and authenticated); safe to call repeatedly thanks to ON CONFLICT DO NOTHING.
- `create_household(p_name text)` — `security definer` RPC that atomically inserts a new household, makes the calling user its owner via `household_members`, seeds default categories, and flips `profiles.household_id` to the new id. Returns the new `uuid`. Used by the `createHousehold` server action; bypasses RLS for the multi-step setup so no `households` INSERT policy is needed.

## RLS

All tables have RLS enabled. Policies enforce household-level isolation via `get_my_household_id()` (the active household). Transactions and uploads are scoped through their parent account's household_id. `import_history` is scoped directly by `household_id`.

- `households` SELECT is broader: a user can read **any** household they belong to (powers the switcher). UPDATE on households remains scoped to the active household.
- `household_members` permits only SELECT of the current user's memberships. Membership creation is restricted to `create_household`; direct self-enrolment is forbidden. No UPDATE/DELETE policies.

## Reliability migration

- `transactions.recurring_source`: nullable text, `manual` or `detected`. All existing flags are preserved as `manual`; newly imported rows start null.
- `import_drafts`: internal table with UUID `id`, `user_id` (auth FK), `account_id` (account FK), `filename`, `file_type`, `bank_format`, `rows` JSONB, nullable `result` JSONB and `created_at`. RLS enabled; no client table grants or policies. Rows are cleared on successful commit; results support durable retries.
- `stage_import(uuid,jsonb,text,text,text)`: validates account ownership and each row, creates a one-day preview and removes the caller's abandoned previews older than two days.
- `commit_import(uuid)`: validates draft ownership and active household; locks draft/account; reconciles occurrence counts on (date, amount) — description is ignored because CSV and PDF word the same transaction differently; atomically writes transactions, non-overwriting merchant memory, history and cached result.
- `financial_snapshot(date,date)`: security-invoker/RLS JSON aggregate of the active household, categories, expense caps and all transactions in a bounded date range. One MVCC snapshot, unaffected by the PostgREST result-row limit.
- `set_transaction_category(uuid,uuid)`: atomic manual category/merchant-memory update, deriving the merchant from the owned transaction. A null category is an explicit manual choice.
- `apply_automatic_categories(jsonb)`: atomically applies automatic suggestions while preserving both manual merchant mappings and manual transaction categories.
- `apply_recurring_detection(uuid[],uuid[])`: atomically writes detection results, excluding manual decisions at write time.
- Category ownership triggers enforce household consistency on transaction, budget and merchant-map writes. New budget category references must be expense categories. Account/category household IDs cannot be moved.
- Upload access requires an account in the active household. Legacy orphan uploads are no longer globally visible.
- Security-definer functions use an empty search path and schema-qualified references. Internal seed/trigger functions are not callable by clients.
- Index: `transactions(account_id,date)`.

The preceding `20260831000000_global_budget_caps.sql` migration removes `budgets.month`, archives old monthly rows to `archive.budgets_monthly`, and enforces one standing cap per `(household_id,category_id)`. Historical migration/production status must be checked before deployment.

## ANZ bank sync

- `transactions.source` also accepts `bank`; `bank_removed_at` soft-removes provider-deleted rows, `bank_revision` counts material changes and `bank_changed_at` records their time. Financial snapshots and transaction queries exclude bank-removed rows. File-import duplicate checks also exclude them.
- `bank_links`: UUID ID; unique account FK; household and owner FKs; provider user/account IDs (external account unique); display name; enabled flag; cutover date and history cursor; bank refresh time, last successful import, last recent-window date and safe error code. Authenticated users can read active-household status; only service code writes links.
- `bank_sync_runs`: UUID ID, link FK, recent/history kind, fixed date range, provider refresh timestamp, current/seen cursors, page count, page-completion flag, state, expiring UUID lease, cached result and creation/finish timestamps. One fetching run per link/kind.
- `bank_sync_items`: run FK plus provider ID composite key, validated bank payload. Staging is cleared after a successful commit or invalidated provider refresh.
- `bank_records`: link/provider composite key, unique nullable transaction FK (set null on deletion), original provider payload, last provider-seen timestamp, removal and user-hidden timestamps. Deletion tombstones prevent resurrection on retries.
- All four tables have RLS. Only `bank_links` has client SELECT access; raw records, staging and run state are service-only.
- Service-only security-definer RPCs: `link_bank_account`, `claim_bank_sync`, `stage_bank_page`, `finish_bank_sync`. Membership and account scope are checked at mapping and commit. Completion applies corrections, conservative statement adoption, removals, run result and link status atomically.
- `bank_delete_tombstone` is a before-delete transaction trigger. Trigger/RPC execution is revoked from anonymous and authenticated callers except explicitly granted service RPCs.

No production bank connection is enabled by this migration alone. See `docs/anz-setup.md` for activation steps.

Bank status also stores `recent_refreshed_at` (separate from any history refresh), `initial_history_complete`, `sync_pending` and `last_attempt_at`. The worker rotates attempts fairly and returns a distinct busy/continuing result. `financial_snapshot` includes household-scoped `bankLinks` in the same MVCC snapshot, so recap/chat can qualify stale or incomplete data.

## Weekly email

- `email_prefs`: PK `(household_id, user_id)`; `weekly_opt_in` boolean default true;
  `unsubscribe_token` uuid unique default `gen_random_uuid()`; timestamps with an
  `updated_at` touch trigger. RLS: a member reads, inserts and updates only their own row,
  and insert requires membership of that household. The service role bypasses RLS.
- `email_send_log`: UUID id; `household_id` FK; `kind`; `period_key` (ISO week);
  `recipients` jsonb; `status`; nullable `error`; `sent_at`; `created_at`. UNIQUE
  `(household_id, kind, period_key)` enforces one send per week per household. Service-only
  (RLS enabled, no client policies).
- `household_financial_snapshot(uuid, date, date)`: `security definer` variant of
  `financial_snapshot` that takes the household explicitly (no user session), excludes
  `bank_removed_at` rows and includes household-scoped `bankLinks`. Execute is revoked from
  public/anon/authenticated and granted only to the service role. It serves the weekly-email
  cron.

No email is sent by this migration alone. See `docs/weekly-email-setup.md` for activation.

## Push notifications

- `push_subscriptions`: UUID id; `user_id` FK; `household_id` FK; `endpoint` unique; `p256dh`;
  `auth`; `created_at`; nullable `failed_at`. RLS: a user reads, inserts and updates (membership
  required) and deletes only their own rows. The service role reads all to send and prunes dead endpoints.
- `notification_events`: UUID id; `household_id` FK; `type`; `subject_key`; `period_key`;
  `created_at`. UNIQUE `(household_id, type, subject_key, period_key)` makes each event fire
  once. Service-only (RLS enabled, no client policies).

No push is sent by this migration alone. See `docs/push-setup.md` for activation.

## Account balances

- `account_balances`: UUID id; `account_id` FK (cascade delete); `as_of` timestamptz; `as_of_date`
  (NZ date; the balance is after that day's settled transactions); `balance_cents` bigint
  (signed, negative = owed or overdrawn); nullable `available_cents` (bank feed only);
  `source` `akahu` | `manual`; nullable `note` (≤200 chars); nullable `created_by` (auth FK);
  `created_at`. UNIQUE `(account_id, as_of_date, source)`. Index `(account_id, as_of_date)`.
- RLS: household members read rows for their active household's accounts. They insert, update
  and delete **manual** rows only, with `created_by = auth.uid()`. A trigger blocks changing a
  row's account or source. The service role writes bank-feed rows.
- `record_bank_balance(uuid, timestamptz, bigint, bigint)`: service-only security definer. Maps
  a bank link to its account and upserts that NZ day's Akahu reading; an older reading never
  replaces a newer one. It rejects timestamps more than an hour in the future.
- Bank-feed balances are recorded only when live bank sync runs (`BANK_SYNC_ENABLED`, see
  `docs/anz-setup.md`) or on a manual "Sync now".

## Claude connector (read-only guard)

- `oauth_client_id()`: the `client_id` claim of the request JWT, or null. Supabase OAuth access
  tokens carry it; app sessions and the service role do not.
- `reject_oauth_client_write()` runs as two triggers on **every public table except
  `mcp_call_log`**: `oauth_read_only` (before insert/update/delete, per row) and
  `oauth_read_only_truncate` (before truncate). They raise `42501` for OAuth-client tokens.
  Triggers also cover security-definer RPCs, which bypass RLS. **New tables must add both
  triggers**; `tests/mcp-database.test.cjs` enforces this. See ADR 010.
- `mcp_call_log`: UUID id; `household_id` FK; nullable `user_id`; `client_id`; `tool`;
  `params` jsonb (structured filters only, never free text or figures); `status`; `row_count`;
  `duration_ms`; `created_at`. RLS: household members read; no client write grants.
- `log_mcp_call(text, jsonb, text, integer, integer)`: security definer, connector sessions only.
  It derives the user, household and client from the token, checks the tool name against the
  tool names, caps `params` at 2 kB, and deletes that household's rows older than 180 days.
- `archived_budget_caps(text)`: stable security definer. Returns `(category_id, amount_cents)`
  from `archive.budgets_monthly` for the active household and a `YYYY-MM` month. `archive`
  stays unexposed.
- `connector_set_budget_cap(uuid, integer, integer)` (`20270102000000_connector_budget_caps.sql`,
  ADR 014): sets one expense cap if it still has the expected value (null for no cap). `budgets` and
  `connector_budget_changes` use `reject_oauth_budget_write()` for their `oauth_read_only` trigger,
  which lets only this function through.
- `connector_budget_access`: `(user_id, client_id)`, who may use it. RLS: own rows. Off by default.
- `connector_budget_changes`: one row per cap an app changed (`category_id`, nullable `old_cents`,
  `new_cents`, `user_id`, `client_id`). RLS: household members read. Nobody but the function writes.
- `20270104000000_connector_corrections.sql` (ADR 015) adds `connector_set_categories(jsonb)`,
  `connector_set_note(uuid, text, text)` and `connector_correct_receipt(uuid, jsonb)`. The first two
  check `connector_transaction_access` and the third `connector_receipt_access`. `transactions`,
  `merchant_category_map` and `connector_changes` use `reject_oauth_flagged_write(flag)` for their
  `oauth_read_only` trigger.
- `connector_transaction_access`: `(user_id, client_id)`. RLS: own rows. Off by default.
- `connector_changes`: one row per call. `kind` `categories` | `note` | `receipt`; `summary`;
  `detail` jsonb (old and new values); nullable `undone_at`; `user_id`; `client_id`. RLS: household
  members read. Nobody but the functions writes.
- `undo_connector_change(uuid)`: app sessions only. Puts back what nobody has changed since, and
  returns `(restored, kept)`. The change stays open while anything is kept. A receipt goes back whole or not at all.

## Focus goals

`20261209000001_focus_goals.sql`. See ADR 011.

### focus_goals

| Column          | Type        | Notes                                                                     |
| --------------- | ----------- | ------------------------------------------------------------------------- |
| id              | uuid (PK)   | Default gen_random_uuid()                                                 |
| household_id    | uuid        | FK → households(id), cascade delete, not null                             |
| category_id     | uuid        | FK → categories(id), cascade delete, not null. Expense category (trigger) |
| baseline_cents  | integer     | Not null, > 0. "Old normal", snapshotted when the goal starts             |
| baseline_months | text[]      | Not null, default `{}`. `YYYY-MM` months the median used; empty = manual  |
| target_cents    | integer     | Not null, > 0                                                             |
| style           | text        | Not null. CHECK in ('lumpy', 'one_off')                                   |
| started_on      | date        | Not null. Pacific/Auckland date; may be in the future                     |
| ended_on        | date        | Nullable. Null = active. CHECK ended_on >= started_on                     |
| created_by      | uuid        | FK → auth.users(id), not null                                             |
| created_at      | timestamptz | Default now()                                                             |

- A row covers the half-open range `[started_on, ended_on)`. A month is judged by the row
  that started last among those active on any day of it (`goalsForMonth`).
- Partial unique index `focus_goals_one_active` on `(household_id, category_id) where ended_on
is null`: one active goal per category. Index `(household_id, started_on)`.
- RLS: household members of the active household select, insert (`created_by = auth.uid()`)
  and update. No delete policy or grant; ending a goal sets `ended_on`. Clients have no
  TRUNCATE grant.
- `focus_goal_category` trigger (`check_focus_goal_category()`, security definer): the
  category must be an expense category of the goal's household.
- `focus_goal_history` trigger (`protect_focus_goal_history()`): an ended row never changes;
  household, category, creator, start, baseline, months, style and created_at never change;
  a started row's target changes only through `update_focus_target`.
- `update_focus_target(uuid, integer)`: security invoker. Ends the active row today
  (Pacific/Auckland) and inserts its successor with the same baseline and style from today,
  in one transaction. A goal that has not started yet is updated in place. Execute granted
  to authenticated.
- `oauth_read_only` and `oauth_read_only_truncate` triggers (ADR 010).

## Receipts

`20270101000000_receipts.sql`. See ADR 012. Forkcast reads both tables with the same user's session.

- `receipts`: UUID id; `household_id` FK; nullable `created_by`; `status` `reading` | `ready` |
  `failed`; `photo_count`; `store`; `purchased_on`; `total_cents` (positive, the amount charged);
  `card_last4`; `review_reason` `missing` | `total` | `duplicate`; `transaction_id` FK (unique, set
  null on delete); `match_source` `auto` | `manual`; `matched_at`; `rejected_transaction_ids`;
  `reads` and `read_started_at` (the current reading); timestamps. RLS: active household. Clients
  insert a new row and delete. All other changes go through the functions below.
- `receipt_items`: `receipt_id` FK (cascade); `position`; `raw_text` as printed; plain `name`;
  `quantity`; `size_amount` and `size_unit` (`g`, `ml`, `count`) of one; `amount_cents` for the
  line (negative for a special); `kind` `food` | `household` | `other` | `discount`; `unsure`.
- `start_receipt_read(uuid)` and `fail_receipt_read(uuid, smallint)`: start another reading of a
  failed or stuck receipt (five at most), and mark one reading failed without undoing a later one.
- `save_receipt_read(uuid, jsonb)`: replaces the reading of a receipt in `reading`, and flags a
  second scan of the same purchase as `duplicate`.
- `receipt_reads`: one row per reading started in the last day, for the limit of 40 per household.
  Internal: no client access. A new receipt and `start_receipt_read` each take one through
  `reserve_receipt_read(uuid)`.
- `confirm_receipt(uuid, text, date, integer)`: a person's corrected store, date and total. Works
  out an automatic match again if they changed.
- `save_receipt_edit(uuid, text, date, integer, jsonb, uuid[])`: `confirm_receipt`, and in the same step
  changes, adds and removes lines. Lines keep their ids, because Forkcast's stock refers to them.
- `match_receipts(uuid)`: files clear matches and returns how many. A signed-in caller always
  works on their active household. The service role names one.
- `receipt_suggestions(uuid)`: transactions a person could choose for one receipt.
- `receipts_with_suggestions()`: receipts that have any.
- `link_receipt(uuid, uuid)`: files by hand, or undoes with a null transaction.
- `connector_receipt_access`: `(user_id, client_id)`, the people and apps that may use the two
  functions below. RLS: own rows. Off by default.
- `connector_add_receipt(jsonb, boolean)` and `connector_link_receipt(uuid, uuid)`
  (`20270101000001_receipts_connector.sql`, ADR 013): the only writes a connector token can make
  apart from its call log. `receipts` and `receipt_items` use `reject_oauth_receipt_write()` for
  their `oauth_read_only` trigger, which lets these two through. They hold the key in
  `connector_private.receipt_key`, which no client can read. `photo_count` is 0 for these.
- Private storage bucket `receipts`, path `{household_id}/{receipt_id}/{n}.jpg`. Household members
  only, and never connector tokens.
