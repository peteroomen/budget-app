-- Claude connector (MCP) database foundation. See docs/mcp-connector-plan.md and ADR 010.
--
-- 1. OAuth-client tokens are read-only. Supabase OAuth access tokens carry a `client_id`
--    claim; ordinary app sessions and the service role do not. A trigger (not an RLS policy)
--    enforces this so it also covers security-definer RPCs, which bypass RLS, and TRUNCATE,
--    which RLS does not cover. Every public table gets it except the MCP audit log.
--    tests/mcp-database.test.cjs fails if a later migration adds a table without it.
-- 2. archived_budget_caps: read-only access to the pre-2026-09 monthly caps, household-scoped.
-- 3. mcp_call_log + log_mcp_call: append-only audit of connector tool calls.
begin;

create function public.oauth_client_id() returns text
language sql stable set search_path = '' as $$
 select nullif(coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                        nullif(current_setting('request.jwt.claims', true), ''))::jsonb ->> 'client_id', '')
$$;
grant execute on function public.oauth_client_id() to authenticated, service_role;

create function public.reject_oauth_client_write() returns trigger
language plpgsql set search_path = '' as $$
begin
 if public.oauth_client_id() is not null then
  raise exception 'Connected apps have read-only access' using errcode = '42501';
 end if;
 return case when tg_level = 'ROW' then coalesce(new, old) else null end;
end $$;
revoke all on function public.reject_oauth_client_write() from public, anon, authenticated;

-- Audit log first, so the loop below can skip it by name.
create table public.mcp_call_log (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 user_id uuid references auth.users(id) on delete set null,
 client_id text not null check (length(client_id) <= 200),
 tool text not null,
 params jsonb not null default '{}'::jsonb,
 status text not null check (length(status) <= 40),
 row_count integer check (row_count is null or row_count >= 0),
 duration_ms integer check (duration_ms is null or duration_ms >= 0),
 created_at timestamptz not null default now()
);
create index idx_mcp_call_log_household_time on public.mcp_call_log(household_id, created_at desc);
alter table public.mcp_call_log enable row level security;
revoke all on public.mcp_call_log from public, anon, authenticated;
grant select on public.mcp_call_log to authenticated;
grant all on public.mcp_call_log to service_role;
create policy "Read household connector log" on public.mcp_call_log for select to authenticated
 using (household_id = public.get_my_household_id());

do $$ declare t record; begin
 for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'mcp_call_log' loop
  execute format('create trigger oauth_read_only before insert or update or delete on public.%I for each row execute function public.reject_oauth_client_write()', t.relname);
  execute format('create trigger oauth_read_only_truncate before truncate on public.%I for each statement execute function public.reject_oauth_client_write()', t.relname);
 end loop;
end $$;

-- The only write a connector token can make: one row about its own call.
create function public.log_mcp_call(p_tool text, p_params jsonb, p_status text, p_row_count integer, p_duration_ms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_client text := public.oauth_client_id();
begin
 if auth.uid() is null or v_household is null or v_client is null then raise exception 'Not a connector session'; end if;
 if p_tool not in ('get_data_coverage','get_financial_overview','get_spending_by_category','get_budget_vs_actual',
   'get_category_detail','get_merchant_history','search_transactions','get_account_activity',
   'get_recurring_payments','list_categories') then raise exception 'Unknown tool'; end if;
 if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 2000 then raise exception 'Invalid params'; end if;
 insert into public.mcp_call_log(household_id, user_id, client_id, tool, params, status, row_count, duration_ms)
 values (v_household, auth.uid(), left(v_client, 200), p_tool, p_params, left(coalesce(p_status, 'unknown'), 40),
  greatest(p_row_count, 0), greatest(p_duration_ms, 0));
 delete from public.mcp_call_log where household_id = v_household and created_at < now() - interval '180 days';
end $$;
revoke all on function public.log_mcp_call(text, jsonb, text, integer, integer) from public, anon;
grant execute on function public.log_mcp_call(text, jsonb, text, integer, integer) to authenticated;

-- Monthly caps archived by 20260831000000_global_budget_caps. `archive` stays unexposed.
create function public.archived_budget_caps(p_month text)
returns table(category_id uuid, amount_cents integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id();
begin
 if v_household is null then raise exception 'No active household'; end if;
 if p_month is null or p_month !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' then raise exception 'Invalid month'; end if;
 return query select b.category_id, b.amount_cents from archive.budgets_monthly b
  where b.household_id = v_household and b.month = p_month;
end $$;
revoke all on function public.archived_budget_caps(text) from public, anon;
grant execute on function public.archived_budget_caps(text) to authenticated;

commit;
