-- The Claude connector may add a receipt, and file or undo one. Nothing else changes: connector
-- tokens stay read-only everywhere (ADR 010), including on receipts outside these functions.
-- See docs/decisions/013-connector-can-add-receipts.md.
begin;

-- A receipt read in a chat has no photo here.
alter table public.receipts drop constraint receipts_photo_count_check;
alter table public.receipts add constraint receipts_photo_count_check check (photo_count between 0 and 8);

-- As reject_oauth_client_write, but it lets the two functions below through. Both conditions are
-- needed: the setting is only ever turned on inside them, and a client's own statements run as
-- `authenticated`, so even a client that could turn it on would still be refused.
create function public.reject_oauth_receipt_write() returns trigger
language plpgsql set search_path = '' as $$
begin
 if public.oauth_client_id() is not null
   and (coalesce(current_setting('tide.connector_receipt', true), '') <> 'on'
    or current_user in ('authenticated', 'anon')) then
  raise exception 'Connected apps have read-only access' using errcode = '42501';
 end if;
 return coalesce(new, old);
end $$;
revoke all on function public.reject_oauth_receipt_write() from public, anon, authenticated;
do $$ declare t text; begin
 foreach t in array array['receipts', 'receipt_items'] loop
  execute format('drop trigger oauth_read_only on public.%I', t);
  execute format('create trigger oauth_read_only before insert or update or delete on public.%I for each row execute function public.reject_oauth_receipt_write()', t);
 end loop;
end $$;

-- Adds a receipt that Claude read in a chat, then files whatever is clear. Sending the same
-- purchase again, or one already scanned in the app, returns the receipt that is there.
create function public.connector_add_receipt(p_read jsonb)
returns table(receipt_id uuid, already_saved boolean)
language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_id uuid;
begin
 if auth.uid() is null or v_household is null or public.oauth_client_id() is null then
  raise exception 'Not a connector session';
 end if;
 if (p_read ->> 'store') is null or (p_read ->> 'purchased_on') is null or (p_read ->> 'total_cents') is null then
  raise exception 'Store, date and total are needed';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('receipts:' || v_household::text, 0));
 select r.id into v_id from public.receipts r where r.household_id = v_household and r.status = 'ready'
  and r.total_cents = (p_read ->> 'total_cents')::integer and r.purchased_on = (p_read ->> 'purchased_on')::date
  and left(public.receipt_store_key(r.store), 4) = left(public.receipt_store_key(p_read ->> 'store'), 4)
  order by r.created_at limit 1;
 if found then return query select v_id, true; return; end if;
 if (select count(*) from public.receipts r where r.household_id = v_household
   and r.created_at > now() - interval '1 day') >= 40 then
  raise exception 'Too many receipts today';
 end if;
 perform set_config('tide.connector_receipt', 'on', true);
 insert into public.receipts(household_id, created_by, photo_count)
 values (v_household, auth.uid(), 0) returning id into v_id;
 perform public.save_receipt_read(v_id, p_read);
 perform public.match_receipts();
 perform set_config('tide.connector_receipt', '', true);
 return query select v_id, false;
end $$;
revoke all on function public.connector_add_receipt(jsonb) from public, anon;
grant execute on function public.connector_add_receipt(jsonb) to authenticated;

-- Files a receipt against a transaction, or undoes that with a null transaction.
create function public.connector_link_receipt(p_receipt uuid, p_transaction uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if public.oauth_client_id() is null then raise exception 'Not a connector session'; end if;
 perform set_config('tide.connector_receipt', 'on', true);
 perform public.link_receipt(p_receipt, p_transaction);
 perform set_config('tide.connector_receipt', '', true);
end $$;
revoke all on function public.connector_link_receipt(uuid, uuid) from public, anon;
grant execute on function public.connector_link_receipt(uuid, uuid) to authenticated;

-- Three more tool names. Otherwise as in 20261208000001_mcp_read_only.sql.
create or replace function public.log_mcp_call(p_tool text, p_params jsonb, p_status text, p_row_count integer, p_duration_ms integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_client text := public.oauth_client_id();
begin
 if auth.uid() is null or v_household is null or v_client is null then raise exception 'Not a connector session'; end if;
 if p_tool not in ('get_data_coverage','get_financial_overview','get_spending_by_category','get_budget_vs_actual',
   'get_category_detail','get_merchant_history','search_transactions','get_account_activity',
   'get_recurring_payments','list_categories','get_receipts','save_receipt','file_receipt') then raise exception 'Unknown tool'; end if;
 if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 2000 then raise exception 'Invalid params'; end if;
 insert into public.mcp_call_log(household_id, user_id, client_id, tool, params, status, row_count, duration_ms)
 values (v_household, auth.uid(), left(v_client, 200), p_tool, p_params, left(coalesce(p_status, 'unknown'), 40),
  greatest(p_row_count, 0), greatest(p_duration_ms, 0));
 delete from public.mcp_call_log where household_id = v_household and created_at < now() - interval '180 days';
end $$;

commit;
