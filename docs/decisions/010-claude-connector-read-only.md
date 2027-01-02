# ADR 010: The Claude connector is read-only, enforced in the database

Date: 2026-12-08
Status: Accepted. ADR 013 and 014 add narrow exceptions for receipts and budget caps.

## Context

The owner wants to ask Claude about household finances from claude.ai (web and mobile)
through a remote MCP server ("custom connector"), without permission prompts. Claude's
connectors authenticate with OAuth 2.1. We use Supabase Auth's OAuth 2.1 server, so the
connector receives an ordinary Supabase access token for the user, with an extra
`client_id` claim (plan: `docs/mcp-connector-plan.md`).

That token is valid wherever a user session is: through the MCP route **and directly
against PostgREST**, with the user's full RLS privileges, which include writes. Making the
MCP tools read-only does not make the token read-only. The connector also brings untrusted
statement text (merchant names, descriptions, notes) into a Claude conversation that may
have write-capable connectors from other services. This is the same injection concern as
ADR 006.

## Decision

- **Read-only is a database property of OAuth-client tokens.** A `before insert/update/delete`
  row trigger and a `before truncate` statement trigger on every public table raise
  `42501` when the request's JWT has a `client_id`. It is a trigger rather than an RLS
  policy because security-definer RPCs bypass RLS, and RLS does not govern TRUNCATE. Normal
  app sessions and the service role carry no `client_id` and are unaffected.
- **One exception:** `mcp_call_log`, written only through `log_mcp_call`, which takes the
  user, household and client from the token, not from its arguments.
- **New tables must get the trigger.** `tests/mcp-database.test.cjs` fails if any public table
  lacks it. A migration adding a table adds both triggers.
- **Scope stays RLS.** The MCP server uses the user's bearer token with the anon key, never
  the service role, so `get_my_household_id()` limits every read to the active household.
- Archived monthly caps are exposed only through `archived_budget_caps(month)`, which is
  household-scoped. The `archive` schema stays unexposed.
- Access is limited to an allowlist of OAuth client IDs and user IDs (owner only for now),
  checked at consent and on every MCP request.

## Consequences

- Granting Claude access cannot change data, even if the token leaks or a prompt injection
  steers the model, and even through APIs the MCP server does not use.
- Every future public table needs two triggers; the test makes forgetting loud.
- Supabase Auth endpoints (`/auth/v1/user`) are outside the database. Whether an OAuth
  token can change the user's email or password there is governed by Supabase Auth, not
  this guard. Check before go-live and record the result here.
- Any future connector write feature would need a deliberate, narrow exception like
  `log_mcp_call`, with its own confirmation design (compare ADR 006).
