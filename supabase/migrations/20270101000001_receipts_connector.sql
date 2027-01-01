-- The Claude connector may add a receipt, and file or undo one. Nothing else changes: connector
-- tokens stay read-only everywhere (ADR 010), including on receipts outside these functions.
-- See docs/decisions/013-connector-can-add-receipts.md.
begin;

-- A receipt read in a chat has no photo here.
alter table public.receipts drop constraint receipts_photo_count_check;
alter table public.receipts add constraint receipts_photo_count_check check (photo_count between 0 and 8);

-- Who has let which app add and file receipts. Existing connections were approved as read-only, so
-- there are no rows until a person turns it on in Tide's settings. Connector tokens cannot write
-- here (ADR 010), so an app cannot give itself permission.
create table public.connector_receipt_access (
 user_id uuid not null references auth.users(id) on delete cascade,
 client_id text not null check (length(client_id) between 1 and 200),
 created_at timestamptz not null default now(),
 primary key (user_id, client_id)
);
alter table public.connector_receipt_access enable row level security;
revoke all on public.connector_receipt_access from public, anon, authenticated;
grant select, insert, delete on public.connector_receipt_access to authenticated;
grant all on public.connector_receipt_access to service_role;
create policy "Own connector receipt access" on public.connector_receipt_access for all to authenticated
 using (user_id = auth.uid()) with check (user_id = auth.uid());
create trigger oauth_read_only before insert or update or delete on public.connector_receipt_access
 for each row execute function public.reject_oauth_client_write();
create trigger oauth_read_only_truncate before truncate on public.connector_receipt_access
 for each statement execute function public.reject_oauth_client_write();

-- The key that opens the receipt tables to a connector, for the length of one call. Only the
-- functions below can read it, so a client cannot open them by setting the flag itself, not even
-- through the app's own receipt functions. New in every database, and never leaves it.
create schema connector_private;
revoke all on schema connector_private from public, anon, authenticated;
create table connector_private.receipt_key (
 only_row boolean primary key default true check (only_row),
 key uuid not null default gen_random_uuid()
);
revoke all on connector_private.receipt_key from public, anon, authenticated;
insert into connector_private.receipt_key default values;

-- As reject_oauth_client_write, but it lets a call that holds the key through.
create function public.reject_oauth_receipt_write() returns trigger
language plpgsql set search_path = '' as $$
begin
 if public.oauth_client_id() is null then return coalesce(new, old); end if;
 -- A client's own statements run as `authenticated`, which cannot read the key. Kept as its own
 -- step, because one combined condition would fail on that permission instead of this message.
 if current_user not in ('authenticated', 'anon') then
  if exists (select 1 from connector_private.receipt_key
    where key::text = current_setting('tide.connector_receipt', true)) then
   return coalesce(new, old);
  end if;
 end if;
 raise exception 'Connected apps have read-only access' using errcode = '42501';
end $$;
revoke all on function public.reject_oauth_receipt_write() from public, anon, authenticated;
do $$ declare t text; begin
 foreach t in array array['receipts', 'receipt_items', 'receipt_reads'] loop
  execute format('drop trigger oauth_read_only on public.%I', t);
  execute format('create trigger oauth_read_only before insert or update or delete on public.%I for each row execute function public.reject_oauth_receipt_write()', t);
 end loop;
end $$;

create function public.require_connector_receipt_access() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
 if auth.uid() is null or public.oauth_client_id() is null then raise exception 'Not a connector session'; end if;
 if not exists (select 1 from public.connector_receipt_access where user_id = auth.uid()
   and client_id = public.oauth_client_id()) then
  raise exception 'Receipts are not turned on for this app' using errcode = '42501';
 end if;
end $$;
revoke all on function public.require_connector_receipt_access() from public, anon, authenticated;

-- The printed lines and amounts, in any order, to tell a repeat from another basket.
create function public.receipt_basket(p_items jsonb) returns text[]
language sql immutable set search_path = '' as $$
 select coalesce(array_agg(line order by line), '{}') from (
  select public.receipt_store_key(i ->> 'raw_text') || ':' || (i ->> 'amount_cents') as line
  from jsonb_array_elements(p_items) i) l
$$;
revoke all on function public.receipt_basket(jsonb) from public, anon, authenticated;

-- Adds a receipt that Claude read in a chat, then files whatever is clear. The outcome is:
--  saved               it is new
--  already_saved       the same shop, day, total and lines are there, so this is a repeat
--  possible_duplicate  the same shop, day and total with other lines. Nothing is saved. A person
--                      has to say whether it is another purchase (p_different).
create function public.connector_add_receipt(p_read jsonb, p_different boolean default false)
returns table(receipt_id uuid, outcome text)
language plpgsql security definer set search_path = '' as $$
declare v_household uuid := public.get_my_household_id(); v_id uuid; v_same boolean;
begin
 perform public.require_connector_receipt_access();
 if v_household is null then raise exception 'No active household'; end if;
 if (p_read ->> 'store') is null or (p_read ->> 'purchased_on') is null or (p_read ->> 'total_cents') is null then
  raise exception 'Store, date and total are needed';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('receipts:' || v_household::text, 0));
 select r.id, b.same into v_id, v_same from public.receipts r
 cross join lateral (select public.receipt_basket(p_read -> 'items') = public.receipt_basket(coalesce(
   (select jsonb_agg(jsonb_build_object('raw_text', i.raw_text, 'amount_cents', i.amount_cents))
    from public.receipt_items i where i.receipt_id = r.id), '[]')) as same) b
 where r.household_id = v_household and r.status = 'ready'
  and r.total_cents = (p_read ->> 'total_cents')::integer and r.purchased_on = (p_read ->> 'purchased_on')::date
  and left(public.receipt_store_key(r.store), 4) = left(public.receipt_store_key(p_read ->> 'store'), 4)
  order by b.same desc, r.created_at limit 1;
 if v_same then return query select v_id, 'already_saved'; return; end if;
 if v_id is not null and not coalesce(p_different, false) then
  return query select v_id, 'possible_duplicate'; return;
 end if;
 perform set_config('tide.connector_receipt', (select key::text from connector_private.receipt_key), true);
 insert into public.receipts(household_id, created_by, photo_count)
 values (v_household, auth.uid(), 0) returning id into v_id;
 perform public.save_receipt_read(v_id, p_read);
 -- A person has said that this is another purchase. Keep any warning about its items.
 update public.receipts set review_reason = p_read ->> 'review_reason' where id = v_id and review_reason = 'duplicate';
 perform public.match_receipts();
 perform set_config('tide.connector_receipt', '', true);
 return query select v_id, 'saved';
end $$;
revoke all on function public.connector_add_receipt(jsonb, boolean) from public, anon;
grant execute on function public.connector_add_receipt(jsonb, boolean) to authenticated;

-- Files a receipt against a transaction, or undoes that with a null transaction.
create function public.connector_link_receipt(p_receipt uuid, p_transaction uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform public.require_connector_receipt_access();
 perform set_config('tide.connector_receipt', (select key::text from connector_private.receipt_key), true);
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
