-- The Claude connector may set transaction categories and notes, and correct receipt lines. See
-- docs/decisions/015-connector-can-correct-transactions.md.
begin;

-- As connector_receipt_access: no rows until a person turns it on in Tide's settings.
create table public.connector_transaction_access (
 user_id uuid not null references auth.users(id) on delete cascade,
 client_id text not null check (length(client_id) between 1 and 200),
 created_at timestamptz not null default now(),
 primary key (user_id, client_id)
);
alter table public.connector_transaction_access enable row level security;
revoke all on public.connector_transaction_access from public, anon, authenticated;
grant select, insert, delete on public.connector_transaction_access to authenticated;
grant all on public.connector_transaction_access to service_role;
create policy "Own connector transaction access" on public.connector_transaction_access for all to authenticated
 using (user_id = auth.uid()) with check (user_id = auth.uid());
create trigger oauth_read_only before insert or update or delete on public.connector_transaction_access
 for each row execute function public.reject_oauth_client_write();
create trigger oauth_read_only_truncate before truncate on public.connector_transaction_access
 for each statement execute function public.reject_oauth_client_write();

-- One row per call. `detail` holds the old and new values that undo_connector_change needs.
create table public.connector_changes (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 user_id uuid references auth.users(id) on delete set null,
 client_id text not null check (length(client_id) <= 200),
 kind text not null check (kind in ('categories', 'note', 'receipt')),
 summary text not null check (length(summary) between 1 and 200),
 detail jsonb not null,
 created_at timestamptz not null default now(),
 undone_at timestamptz
);
create index idx_connector_changes_household on public.connector_changes(household_id, created_at desc);
alter table public.connector_changes enable row level security;
revoke all on public.connector_changes from public, anon, authenticated;
grant select on public.connector_changes to authenticated;
grant all on public.connector_changes to service_role;
create policy "Household members can view connector changes" on public.connector_changes
 for select to authenticated using (household_id = public.get_my_household_id());

-- As reject_oauth_receipt_write. The trigger names the flag, so no door opens another.
create function public.reject_oauth_flagged_write() returns trigger
language plpgsql set search_path = '' as $$
begin
 if public.oauth_client_id() is null then return coalesce(new, old); end if;
 if current_user not in ('authenticated', 'anon') then
  if exists (select 1 from connector_private.receipt_key where key::text = current_setting(tg_argv[0], true)) then
   return coalesce(new, old);
  end if;
 end if;
 raise exception 'Connected apps have read-only access' using errcode = '42501';
end $$;
revoke all on function public.reject_oauth_flagged_write() from public, anon, authenticated;
drop trigger oauth_read_only on public.transactions;
create trigger oauth_read_only before insert or update or delete on public.transactions
 for each row execute function public.reject_oauth_flagged_write('tide.connector_transaction');
drop trigger oauth_read_only on public.merchant_category_map;
create trigger oauth_read_only before insert or update or delete on public.merchant_category_map
 for each row execute function public.reject_oauth_flagged_write('tide.connector_transaction');
create trigger oauth_read_only before insert or update or delete on public.connector_changes
 for each row execute function public.reject_oauth_flagged_write('tide.connector_change');
create trigger oauth_read_only_truncate before truncate on public.connector_changes
 for each statement execute function public.reject_oauth_client_write();

create function public.require_connector_transaction_access() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id();
begin
 if auth.uid() is null or public.oauth_client_id() is null then raise exception 'Not a connector session'; end if;
 if not exists (select 1 from public.connector_transaction_access where user_id = auth.uid()
   and client_id = public.oauth_client_id()) then
  raise exception 'Transactions are not turned on for this app' using errcode = '42501';
 end if;
 if v_household is null then raise exception 'No active household'; end if;
 return v_household;
end $$;
revoke all on function public.require_connector_transaction_access() from public, anon, authenticated;

create function public.record_connector_change(p_household uuid, p_kind text, p_summary text, p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 perform set_config('tide.connector_change', (select key::text from connector_private.receipt_key), true);
 insert into public.connector_changes(household_id, user_id, client_id, kind, summary, detail)
 values (p_household, auth.uid(), left(public.oauth_client_id(), 200), p_kind, left(p_summary, 200), p_detail);
 perform set_config('tide.connector_change', '', true);
end $$;
revoke all on function public.record_connector_change(uuid, text, text, jsonb) from public, anon, authenticated;

-- Sets 1 to 25 categories, all or none. Each change is {transaction_id, category_id,
-- expected_category_id, remember}. Returns what changed, with any shop rule it replaced.
create function public.connector_set_categories(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.require_connector_transaction_access();
 c record; t public.transactions; m public.merchant_category_map; v_shop text; v_category text;
 v_done jsonb := '[]'; v_rules jsonb := '[]'; v_remember jsonb := '{}'; v_summary text; v_result jsonb;
begin
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 25 then
  raise exception 'Invalid changes';
 end if;
 if (select count(distinct (i ->> 'transaction_id')::uuid) from jsonb_array_elements(p_changes) i)
  <> jsonb_array_length(p_changes) then raise exception 'Each transaction once'; end if;
 -- The bank sync and imports lock the account before its transactions. Do the same, or they can deadlock.
 perform 1 from public.accounts where household_id = v_household and id in (select account_id
  from public.transactions where id in (select (i ->> 'transaction_id')::uuid from jsonb_array_elements(p_changes) i))
  order by id for update;
 perform set_config('tide.connector_transaction', (select key::text from connector_private.receipt_key), true);
 for c in select (i ->> 'transaction_id')::uuid as id, (i ->> 'category_id')::uuid as category,
   (i ->> 'expected_category_id')::uuid as expected, coalesce((i ->> 'remember')::boolean, false) as remember
  from jsonb_array_elements(p_changes) i order by 1 loop
  select name into v_category from public.categories where id = c.category and household_id = v_household;
  if not found then raise exception 'Category not found'; end if;
  select tx.* into t from public.transactions tx join public.accounts a on a.id = tx.account_id
   where tx.id = c.id and a.household_id = v_household and tx.bank_removed_at is null for update of tx;
  if not found then raise exception 'Transaction not found'; end if;
  if t.category_id is distinct from c.expected then raise exception 'The category has changed: %', c.id; end if;
  v_shop := coalesce(t.merchant_name, t.description);
  if t.category_id is distinct from c.category then
   update public.transactions set category_id = c.category, category_source = 'manual' where id = c.id;
   v_done := v_done || jsonb_build_object('transaction_id', c.id, 'shop', v_shop, 'category', v_category,
    'old_category_id', t.category_id, 'old_source', t.category_source, 'new_category_id', c.category);
  end if;
  continue when not c.remember;
  if t.merchant_name is null then raise exception 'No shop name to remember: %', c.id; end if;
  if (v_remember ->> t.merchant_name)::uuid <> c.category then
   raise exception 'Two categories for one shop: %', c.id;
  end if;
  v_remember := v_remember || jsonb_build_object(t.merchant_name, c.category);
  select * into m from public.merchant_category_map where household_id = v_household
   and merchant_name = t.merchant_name for update;
  continue when found and m.category_id = c.category and m.is_manual;
  insert into public.merchant_category_map(household_id, merchant_name, category_id, is_manual)
  values (v_household, t.merchant_name, c.category, true)
  on conflict (household_id, merchant_name) do update set category_id = excluded.category_id, is_manual = true;
  v_rules := v_rules || jsonb_build_object('shop', t.merchant_name, 'category', v_category,
   'old_category_id', m.category_id, 'old_manual', m.is_manual, 'new_category_id', c.category);
 end loop;
 perform set_config('tide.connector_transaction', '', true);
 v_result := jsonb_build_object('transactions', v_done, 'rules', v_rules);
 if v_done <> '[]' or v_rules <> '[]' then
  v_summary := concat_ws(', ', case jsonb_array_length(v_done) when 0 then null
    when 1 then left(v_done -> 0 ->> 'shop', 60) || ' → ' || left(v_done -> 0 ->> 'category', 60)
    else jsonb_array_length(v_done) || ' transactions sorted' end,
   case when v_rules = '[]' then null when v_done = '[]' and jsonb_array_length(v_rules) = 1
     then left(v_rules -> 0 ->> 'shop', 60) || ' → ' || left(v_rules -> 0 ->> 'category', 60) || ', shop remembered'
    when jsonb_array_length(v_rules) = 1 then 'shop remembered'
    else jsonb_array_length(v_rules) || ' shops remembered' end);
  perform public.record_connector_change(v_household, 'categories', v_summary, v_result);
 end if;
 return v_result;
end $$;
revoke all on function public.connector_set_categories(jsonb) from public, anon;
grant execute on function public.connector_set_categories(jsonb) to authenticated;

-- Adds or replaces one note, only if it is still p_expected (null for no note).
create function public.connector_set_note(p_transaction uuid, p_note text, p_expected text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.require_connector_transaction_access(); t public.transactions;
 v_note text := trim(p_note);
begin
 if v_note is null or length(v_note) not between 1 and 500 then raise exception 'Invalid note'; end if;
 select tx.* into t from public.transactions tx join public.accounts a on a.id = tx.account_id
  where tx.id = p_transaction and a.household_id = v_household and tx.bank_removed_at is null for update of tx;
 if not found then raise exception 'Transaction not found'; end if;
 if t.notes is distinct from p_expected then raise exception 'The note has changed'; end if;
 if t.notes = v_note then return; end if;
 perform set_config('tide.connector_transaction', (select key::text from connector_private.receipt_key), true);
 update public.transactions set notes = v_note where id = p_transaction;
 perform set_config('tide.connector_transaction', '', true);
 perform public.record_connector_change(v_household, 'note',
  'Note on ' || left(coalesce(t.merchant_name, t.description), 100),
  jsonb_build_object('transaction_id', p_transaction, 'old_note', t.notes, 'new_note', v_note));
end $$;
revoke all on function public.connector_set_note(uuid, text, text) from public, anon;
grant execute on function public.connector_set_note(uuid, text, text) to authenticated;

-- Corrects names and prices of existing lines, all or none. Each line is {line_id, old_name,
-- old_amount_cents, name, amount_cents}. New prices must add up to the total, or keep the sum: a
-- gift card can pay part, and then the lines never add up to the amount on the card.
create function public.connector_correct_receipt(p_receipt uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); r public.receipts; l record; i public.receipt_items;
 v_before bigint; v_after bigint; v_done jsonb := '[]';
begin
 perform public.require_connector_receipt_access();
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
  raise exception 'Invalid receipt lines';
 end if;
 if (select count(distinct (x ->> 'line_id')::uuid) from jsonb_array_elements(p_lines) x)
  <> jsonb_array_length(p_lines) then raise exception 'Invalid receipt lines'; end if;
 perform pg_advisory_xact_lock(hashtextextended('receipts:' || v_household::text, 0));
 select * into r from public.receipts where id = p_receipt and household_id = v_household
  and status = 'ready' for update;
 if not found then raise exception 'Receipt not found'; end if;
 select sum(amount_cents) into v_before from public.receipt_items where receipt_id = p_receipt;
 perform set_config('tide.connector_receipt', (select key::text from connector_private.receipt_key), true);
 for l in select (x ->> 'line_id')::uuid as id, x ->> 'old_name' as old_name, trim(x ->> 'name') as name,
   (x ->> 'old_amount_cents')::integer as old_cents, (x ->> 'amount_cents')::integer as cents
  from jsonb_array_elements(p_lines) x loop
  if l.name is null or length(l.name) not between 1 and 120 or l.cents is null
   or l.cents not between -10000000 and 10000000 then raise exception 'Invalid receipt lines'; end if;
  select * into i from public.receipt_items where id = l.id and receipt_id = p_receipt;
  if not found or (i.name, i.amount_cents) is distinct from (l.old_name, l.old_cents) then
   raise exception 'The receipt has changed';
  end if;
  continue when (i.name, i.amount_cents) = (l.name, l.cents);
  update public.receipt_items set name = l.name, amount_cents = l.cents, unsure = false where id = l.id;
  v_done := v_done || jsonb_build_object('line_id', l.id, 'old_name', i.name, 'old_cents', i.amount_cents,
   'old_unsure', i.unsure, 'new_name', l.name, 'new_cents', l.cents);
 end loop;
 select sum(amount_cents) into v_after from public.receipt_items where receipt_id = p_receipt;
 if v_after <> v_before and v_after is distinct from r.total_cents then
  raise exception 'The lines do not add up: %', v_after;
 end if;
 if r.review_reason = 'total' and v_after = r.total_cents then
  update public.receipts set review_reason = null where id = p_receipt;
 end if;
 perform set_config('tide.connector_receipt', '', true);
 if v_done = '[]' then return; end if;
 perform public.record_connector_change(v_household, 'receipt', left(coalesce(r.store, 'Receipt'), 100) || ': '
  || jsonb_array_length(v_done) || case when jsonb_array_length(v_done) = 1 then ' line' else ' lines' end,
  jsonb_build_object('receipt_id', p_receipt, 'old_review_reason', r.review_reason, 'lines', v_done));
end $$;
revoke all on function public.connector_correct_receipt(uuid, jsonb) from public, anon;
grant execute on function public.connector_correct_receipt(uuid, jsonb) to authenticated;

-- A person puts back what an app changed. Anything changed again since stays as it is, and stays in
-- the change, so that undoing a later change first is not the only order that works. Returns how
-- many values went back and how many did not. A receipt goes back whole or not at all, so that its
-- lines still add up.
create function public.undo_connector_change(p_change uuid) returns table(restored integer, kept integer)
language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); c public.connector_changes; x jsonb; v_old uuid;
 v_restored integer := 0; v_kept integer := 0; v_receipt uuid; v_left jsonb := '{"transactions": [], "rules": []}';
begin
 if auth.uid() is null or public.oauth_client_id() is not null then raise exception 'Not allowed' using errcode = '42501'; end if;
 select * into c from public.connector_changes where id = p_change and household_id = v_household
  and undone_at is null for update;
 if not found then raise exception 'Change not found'; end if;
 if c.kind = 'categories' then
  for x in select value from jsonb_array_elements(c.detail -> 'transactions') order by value ->> 'transaction_id' loop
   -- The old category may be deleted by now. Then the transaction has none, as after any delete.
   select id into v_old from public.categories where id = (x ->> 'old_category_id')::uuid and household_id = v_household;
   update public.transactions set category_id = v_old,
    category_source = case when v_old is not null then x ->> 'old_source' end
   where id = (x ->> 'transaction_id')::uuid and category_id = (x ->> 'new_category_id')::uuid
    and category_source = 'manual' and account_id in (select id from public.accounts where household_id = v_household);
   if found then v_restored := v_restored + 1;
   else v_kept := v_kept + 1; v_left := jsonb_set(v_left, '{transactions}', (v_left -> 'transactions') || x); end if;
  end loop;
  for x in select value from jsonb_array_elements(c.detail -> 'rules') loop
   select id into v_old from public.categories where id = (x ->> 'old_category_id')::uuid and household_id = v_household;
   if v_old is null then
    delete from public.merchant_category_map where household_id = v_household and merchant_name = x ->> 'shop'
     and category_id = (x ->> 'new_category_id')::uuid and is_manual;
   else
    update public.merchant_category_map set category_id = v_old, is_manual = (x ->> 'old_manual')::boolean
     where household_id = v_household and merchant_name = x ->> 'shop'
     and category_id = (x ->> 'new_category_id')::uuid and is_manual;
   end if;
   if found then v_restored := v_restored + 1;
   else v_kept := v_kept + 1; v_left := jsonb_set(v_left, '{rules}', (v_left -> 'rules') || x); end if;
  end loop;
 elsif c.kind = 'note' then
  update public.transactions set notes = c.detail ->> 'old_note'
   where id = (c.detail ->> 'transaction_id')::uuid and notes = c.detail ->> 'new_note'
   and account_id in (select id from public.accounts where household_id = v_household);
  if found then v_restored := 1; else v_kept := 1; end if;
 else
  perform pg_advisory_xact_lock(hashtextextended('receipts:' || v_household::text, 0));
  select id into v_receipt from public.receipts where id = (c.detail ->> 'receipt_id')::uuid
   and household_id = v_household for update;
  select count(*) filter (where i.id is not null), count(*) filter (where i.id is null) into v_restored, v_kept
   from jsonb_array_elements(c.detail -> 'lines') l left join public.receipt_items i on i.receipt_id = v_receipt
   and i.id = (l ->> 'line_id')::uuid and i.name = l ->> 'new_name' and i.amount_cents = (l ->> 'new_cents')::integer;
  if v_kept > 0 then
   v_kept := v_kept + v_restored; v_restored := 0;
  else
   update public.receipt_items i set name = l ->> 'old_name', amount_cents = (l ->> 'old_cents')::integer,
    unsure = (l ->> 'old_unsure')::boolean
   from jsonb_array_elements(c.detail -> 'lines') l where i.receipt_id = v_receipt and i.id = (l ->> 'line_id')::uuid;
   update public.receipts set review_reason = c.detail ->> 'old_review_reason'
    where id = v_receipt and review_reason is null and c.detail ->> 'old_review_reason' = 'total';
  end if;
 end if;
 if v_kept = 0 then
  update public.connector_changes set undone_at = now() where id = p_change;
 elsif v_restored > 0 then
  update public.connector_changes set detail = v_left where id = p_change;
 end if;
 return query select v_restored, v_kept;
end $$;
revoke all on function public.undo_connector_change(uuid) from public, anon;
grant execute on function public.undo_connector_change(uuid) to authenticated;

-- Three more tool names. Otherwise as in 20270102000000_connector_budget_caps.sql.
create or replace function public.log_mcp_call(p_tool text, p_params jsonb, p_status text, p_row_count integer, p_duration_ms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_client text := public.oauth_client_id();
begin
 if auth.uid() is null or v_household is null or v_client is null then raise exception 'Not a connector session'; end if;
 if p_tool not in ('get_data_coverage','get_financial_overview','get_spending_by_category','get_budget_vs_actual',
   'get_category_detail','get_merchant_history','search_transactions','get_account_activity',
   'get_recurring_payments','list_categories','get_receipts','save_receipt','file_receipt',
   'set_budget_cap','set_transaction_categories','set_transaction_note','correct_receipt') then raise exception 'Unknown tool'; end if;
 if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 2000 then raise exception 'Invalid params'; end if;
 insert into public.mcp_call_log(household_id, user_id, client_id, tool, params, status, row_count, duration_ms)
 values (v_household, auth.uid(), left(v_client, 200), p_tool, p_params, left(coalesce(p_status, 'unknown'), 40),
  greatest(p_row_count, 0), greatest(p_duration_ms, 0));
 delete from public.mcp_call_log where household_id = v_household and created_at < now() - interval '180 days';
end $$;

commit;
