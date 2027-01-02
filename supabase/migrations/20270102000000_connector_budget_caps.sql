-- The Claude connector may set one budget cap at a time. See
-- docs/decisions/014-connector-can-set-budget-caps.md.
begin;

-- As connector_receipt_access: no rows until a person turns it on in Tide's settings.
create table public.connector_budget_access (
 user_id uuid not null references auth.users(id) on delete cascade,
 client_id text not null check (length(client_id) between 1 and 200),
 created_at timestamptz not null default now(),
 primary key (user_id, client_id)
);
alter table public.connector_budget_access enable row level security;
revoke all on public.connector_budget_access from public, anon, authenticated;
grant select, insert, delete on public.connector_budget_access to authenticated;
grant all on public.connector_budget_access to service_role;
create policy "Own connector budget access" on public.connector_budget_access for all to authenticated
 using (user_id = auth.uid()) with check (user_id = auth.uid());
create trigger oauth_read_only before insert or update or delete on public.connector_budget_access
 for each row execute function public.reject_oauth_client_write();
create trigger oauth_read_only_truncate before truncate on public.connector_budget_access
 for each statement execute function public.reject_oauth_client_write();

-- Every cap an app changed, so a person can see it and put it back.
create table public.connector_budget_changes (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 user_id uuid references auth.users(id) on delete set null,
 client_id text not null check (length(client_id) <= 200),
 category_id uuid not null references public.categories(id) on delete cascade,
 old_cents integer,
 new_cents integer not null,
 created_at timestamptz not null default now()
);
create index idx_connector_budget_changes_household
 on public.connector_budget_changes(household_id, created_at desc);
alter table public.connector_budget_changes enable row level security;
revoke all on public.connector_budget_changes from public, anon, authenticated;
grant select on public.connector_budget_changes to authenticated;
grant all on public.connector_budget_changes to service_role;
create policy "Household members can view connector cap changes" on public.connector_budget_changes
 for select to authenticated using (household_id = public.get_my_household_id());

-- As reject_oauth_receipt_write, with its own flag, so neither door opens the other.
create function public.reject_oauth_budget_write() returns trigger
language plpgsql set search_path = '' as $$
begin
 if public.oauth_client_id() is null then return coalesce(new, old); end if;
 if current_user not in ('authenticated', 'anon') then
  if exists (select 1 from connector_private.receipt_key
    where key::text = current_setting('tide.connector_budget', true)) then
   return coalesce(new, old);
  end if;
 end if;
 raise exception 'Connected apps have read-only access' using errcode = '42501';
end $$;
revoke all on function public.reject_oauth_budget_write() from public, anon, authenticated;
drop trigger oauth_read_only on public.budgets;
create trigger oauth_read_only before insert or update or delete on public.budgets
 for each row execute function public.reject_oauth_budget_write();
create trigger oauth_read_only before insert or update or delete on public.connector_budget_changes
 for each row execute function public.reject_oauth_budget_write();
create trigger oauth_read_only_truncate before truncate on public.connector_budget_changes
 for each statement execute function public.reject_oauth_client_write();

-- Sets one cap, only if it is still p_expected (null for no cap).
create function public.connector_set_budget_cap(p_category uuid, p_cents integer, p_expected integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_old integer;
begin
 if auth.uid() is null or public.oauth_client_id() is null then raise exception 'Not a connector session'; end if;
 if not exists (select 1 from public.connector_budget_access where user_id = auth.uid()
   and client_id = public.oauth_client_id()) then
  raise exception 'Budget caps are not turned on for this app' using errcode = '42501';
 end if;
 if v_household is null then raise exception 'No active household'; end if;
 if p_cents is null or p_cents not between 1 and 100000000 then raise exception 'Invalid cap'; end if;
 if not exists (select 1 from public.categories where id = p_category and household_id = v_household
   and type = 'expense') then raise exception 'Category not found'; end if;
 select amount_cents into v_old from public.budgets
  where household_id = v_household and category_id = p_category for update;
 if v_old is distinct from p_expected then raise exception 'The cap has changed'; end if;
 if v_old = p_cents then return; end if;
 perform set_config('tide.connector_budget', (select key::text from connector_private.receipt_key), true);
 if v_old is null then
  insert into public.budgets(household_id, category_id, amount_cents) values (v_household, p_category, p_cents)
  on conflict (household_id, category_id) do nothing;
  if not found then raise exception 'The cap has changed'; end if;
 else
  update public.budgets set amount_cents = p_cents where household_id = v_household and category_id = p_category;
 end if;
 insert into public.connector_budget_changes(household_id, user_id, client_id, category_id, old_cents, new_cents)
 values (v_household, auth.uid(), left(public.oauth_client_id(), 200), p_category, v_old, p_cents);
 perform set_config('tide.connector_budget', '', true);
end $$;
revoke all on function public.connector_set_budget_cap(uuid, integer, integer) from public, anon;
grant execute on function public.connector_set_budget_cap(uuid, integer, integer) to authenticated;

-- One more tool name. Otherwise as in 20270101000001_receipts_connector.sql.
create or replace function public.log_mcp_call(p_tool text, p_params jsonb, p_status text, p_row_count integer, p_duration_ms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_client text := public.oauth_client_id();
begin
 if auth.uid() is null or v_household is null or v_client is null then raise exception 'Not a connector session'; end if;
 if p_tool not in ('get_data_coverage','get_financial_overview','get_spending_by_category','get_budget_vs_actual',
   'get_category_detail','get_merchant_history','search_transactions','get_account_activity',
   'get_recurring_payments','list_categories','get_receipts','save_receipt','file_receipt',
   'set_budget_cap') then raise exception 'Unknown tool'; end if;
 if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 2000 then raise exception 'Invalid params'; end if;
 insert into public.mcp_call_log(household_id, user_id, client_id, tool, params, status, row_count, duration_ms)
 values (v_household, auth.uid(), left(v_client, 200), p_tool, p_params, left(coalesce(p_status, 'unknown'), 40),
  greatest(p_row_count, 0), greatest(p_duration_ms, 0));
 delete from public.mcp_call_log where household_id = v_household and created_at < now() - interval '180 days';
end $$;

commit;
