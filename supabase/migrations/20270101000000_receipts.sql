-- Receipts: photographed once, read by Claude, filed against the matching bank transaction.
-- See docs/decisions/012-receipts-shared-with-forkcast.md.
--
-- Forkcast reads these tables with the same user's session, so household RLS here covers both
-- apps. Links to transactions change only through match_receipts and link_receipt.
begin;

create table public.receipts (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 created_by uuid references auth.users(id) on delete set null,
 status text not null default 'reading' check (status in ('reading','ready','failed')),
 -- Which reading is current, and when it started. A late, failed one must not undo a later one.
 reads smallint not null default 1,
 read_started_at timestamptz not null default now(),
 photo_count smallint not null check (photo_count between 1 and 8),
 store text check (length(store) between 1 and 120),
 purchased_on date,
 -- What was charged to the card (positive), which is what the bank will show.
 total_cents integer check (total_cents > 0),
 card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
 review_reason text check (review_reason in ('missing','total','duplicate')),
 transaction_id uuid unique references public.transactions(id) on delete set null,
 match_source text check (match_source in ('auto','manual')),
 matched_at timestamptz,
 -- Undone matches, so the matcher never repeats one.
 rejected_transaction_ids uuid[] not null default '{}',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index idx_receipts_household on public.receipts(household_id, created_at desc);
create trigger receipts_updated_at before update on public.receipts
 for each row execute function public.handle_updated_at();

create table public.receipt_items (
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null references public.receipts(id) on delete cascade,
 position smallint not null,
 raw_text text not null check (length(raw_text) between 1 and 200),
 name text not null check (length(name) between 1 and 120),
 quantity numeric not null default 1 check (quantity > 0 and quantity <= 1000),
 -- Size of one: 813 g of apples, 2000 ml of oil, 6 rolls. Null when not printed.
 size_amount numeric check (size_amount > 0 and size_amount <= 1000000),
 size_unit text check (size_unit in ('g','ml','count')),
 amount_cents integer not null,
 kind text not null check (kind in ('food','household','other','discount')),
 unsure boolean not null default false,
 check ((size_amount is null) = (size_unit is null)),
 unique (receipt_id, position)
);

alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
revoke all on public.receipts, public.receipt_items from public, anon, authenticated;
grant select, delete on public.receipts to authenticated;
grant insert (id, household_id, created_by, photo_count) on public.receipts to authenticated;
grant select on public.receipt_items to authenticated;
grant all on public.receipts, public.receipt_items to service_role;

create policy "Household members can view receipts" on public.receipts for select
 to authenticated using (household_id = public.get_my_household_id());
create policy "Household members can add receipts" on public.receipts for insert
 to authenticated with check (household_id = public.get_my_household_id() and created_by = auth.uid());
create policy "Household members can delete receipts" on public.receipts for delete
 to authenticated using (household_id = public.get_my_household_id());
create policy "Household members can view receipt items" on public.receipt_items for select
 to authenticated using (exists (select 1 from public.receipts r where r.id = receipt_id
  and r.household_id = public.get_my_household_id()));

-- One row per reading that was started, so the daily limit counts what was paid for, whether or
-- not the receipt still exists. Internal: clients have no access.
create table public.receipt_reads (
 id bigint generated always as identity primary key,
 household_id uuid not null references public.households(id) on delete cascade,
 started_at timestamptz not null default now()
);
create index idx_receipt_reads_household on public.receipt_reads(household_id, started_at);
alter table public.receipt_reads enable row level security;
revoke all on public.receipt_reads from public, anon, authenticated;
grant all on public.receipt_reads to service_role;

-- Takes one of the household's 40 readings a day, or refuses. The lock means two requests cannot
-- both take the last one.
create function public.reserve_receipt_read(p_household uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('receipt-reads:' || p_household::text, 0));
 delete from public.receipt_reads where household_id = p_household and started_at < now() - interval '1 day';
 if (select count(*) from public.receipt_reads where household_id = p_household) >= 40 then
  raise exception 'Too many receipts today';
 end if;
 insert into public.receipt_reads(household_id) values (p_household);
end $$;
revoke all on function public.reserve_receipt_read(uuid) from public, anon, authenticated;

-- Adding a receipt starts its first reading.
create function public.reserve_first_receipt_read() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 perform public.reserve_receipt_read(new.household_id);
 return null;
end $$;
revoke all on function public.reserve_first_receipt_read() from public, anon, authenticated;
create trigger receipts_reserve_read after insert on public.receipts
 for each row execute function public.reserve_first_receipt_read();

-- Letters and digits only: "PAK'nSAVE North Road" and "Pak N Save C" share a start.
create function public.receipt_store_key(p_text text) returns text
language sql immutable set search_path = '' as $$
 select regexp_replace(upper(coalesce(p_text, '')), '[^A-Z0-9]', '', 'g')
$$;
revoke all on function public.receipt_store_key(text) from public, anon, authenticated;

-- Starts another reading of a receipt that failed or got stuck. Returns its number, or null if
-- one is still running, the receipt is already read, or it has been tried five times. Each
-- reading is a paid request.
create function public.start_receipt_read(p_receipt uuid) returns smallint
language plpgsql security definer set search_path = '' as $$
declare v_reads smallint; v_household uuid := public.get_my_household_id();
begin
 update public.receipts set status = 'reading', reads = reads + 1, read_started_at = now()
 where id = p_receipt and household_id = v_household and reads < 5
  and (status = 'failed' or (status = 'reading' and read_started_at < now() - interval '5 minutes'))
 returning reads into v_reads;
 if v_reads is not null then perform public.reserve_receipt_read(v_household); end if;
 return v_reads;
end $$;
revoke all on function public.start_receipt_read(uuid) from public, anon;
grant execute on function public.start_receipt_read(uuid) to authenticated;

-- Marks one reading as failed, unless it finished or another has started since. Returns the
-- receipt's real status.
create function public.fail_receipt_read(p_receipt uuid, p_read smallint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
 update public.receipts set status = 'failed' where id = p_receipt
  and household_id = public.get_my_household_id() and status = 'reading' and reads = p_read;
 select status into v_status from public.receipts where id = p_receipt
  and household_id = public.get_my_household_id();
 return v_status;
end $$;
revoke all on function public.fail_receipt_read(uuid, smallint) from public, anon;
grant execute on function public.fail_receipt_read(uuid, smallint) to authenticated;

-- Stores one reading, replacing any earlier one. Never touches a link.
create function public.save_receipt_read(p_receipt uuid, p_read jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
 v public.receipts;
 v_reason text := p_read ->> 'review_reason';
 v_store text := p_read ->> 'store';
 v_date date := (p_read ->> 'purchased_on')::date;
 v_total integer := (p_read ->> 'total_cents')::integer;
begin
 -- One at a time per household, so two phones scanning the same receipt at once cannot both miss
 -- the other. Taken before the row lock, in the same order as the matcher.
 perform pg_advisory_xact_lock(hashtextextended('receipts:' || public.get_my_household_id()::text, 0));
 select * into v from public.receipts where id = p_receipt
  and household_id = public.get_my_household_id() for update;
 if not found then raise exception 'Receipt not found'; end if;
 if v.status <> 'reading' then raise exception 'Receipt is not being read'; end if;
 if jsonb_typeof(p_read -> 'items') is distinct from 'array' or jsonb_array_length(p_read -> 'items') > 300 then
  raise exception 'Invalid receipt items';
 end if;
 -- Comes before a warning about the items: a second scan that also misread a line must not
 -- compete with the first one for its transaction.
 if exists (select 1 from public.receipts d where d.household_id = v.household_id
   and d.id <> v.id and d.status = 'ready' and d.total_cents = v_total and d.purchased_on = v_date
   and left(public.receipt_store_key(d.store), 4) = left(public.receipt_store_key(v_store), 4)) then
  v_reason := 'duplicate';
 end if;
 delete from public.receipt_items where receipt_id = p_receipt;
 insert into public.receipt_items(receipt_id, position, raw_text, name, quantity, size_amount,
  size_unit, amount_cents, kind, unsure)
 select p_receipt, i.ord, i.item ->> 'raw_text', i.item ->> 'name', (i.item ->> 'quantity')::numeric,
  (i.item ->> 'size_amount')::numeric, i.item ->> 'size_unit', (i.item ->> 'amount_cents')::integer,
  i.item ->> 'kind', coalesce((i.item ->> 'unsure')::boolean, false)
 from jsonb_array_elements(p_read -> 'items') with ordinality i(item, ord);
 update public.receipts set status = 'ready', store = v_store, purchased_on = v_date,
  total_cents = v_total, card_last4 = p_read ->> 'card_last4', review_reason = v_reason
 where id = p_receipt;
end $$;
revoke all on function public.save_receipt_read(uuid, jsonb) from public, anon;
grant execute on function public.save_receipt_read(uuid, jsonb) to authenticated;

-- Unfiled receipts and the transactions each could belong to. `clear` means the store or card
-- agrees as well as the exact amount and date window, and the cards do not differ. A different
-- card is only a suggestion: phone payments print the phone's card number, not the bank's.
create function public.receipt_candidates(p_household uuid)
returns table(receipt_id uuid, transaction_id uuid, clear boolean)
language sql stable security definer set search_path = '' as $$
 select r.id, t.id,
  c.last4 = r.card_last4 is true
   or ((c.last4 is null or r.card_last4 is null)
    and length(k.store) = 4 and position(k.store in k.merchant) > 0)
 from public.receipts r
 join public.accounts a on a.household_id = r.household_id
 join public.transactions t on t.account_id = a.id and t.amount_cents = -r.total_cents
  and t.date between r.purchased_on - 1 and r.purchased_on + 7
  and t.bank_removed_at is null and t.id <> all (r.rejected_transaction_ids)
 cross join lateral (select substring(t.description from '\*{4}[ -]+([0-9]{4})(?![0-9])') as last4) c
 cross join lateral (select left(public.receipt_store_key(r.store), 4) as store,
  public.receipt_store_key(t.description) as merchant) k
 where r.household_id = p_household and r.status = 'ready' and r.transaction_id is null
  and not exists (select 1 from public.receipts o where o.transaction_id = t.id)
$$;
revoke all on function public.receipt_candidates(uuid) from public, anon, authenticated;

-- Files every receipt with exactly one clear transaction that no other receipt also fits.
-- A signed-in caller always works on their active household; only the service role names one.
create function public.match_receipts(p_household uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
 v_household uuid := case when auth.uid() is null then p_household else public.get_my_household_id() end;
 v_count integer;
begin
 if v_household is null then raise exception 'No household'; end if;
 perform pg_advisory_xact_lock(hashtextextended('receipts:' || v_household::text, 0));
 -- The bank replaced this transaction (for example, it settled). Look again.
 update public.receipts r set transaction_id = null, match_source = null, matched_at = null
 from public.transactions t
 where r.household_id = v_household and t.id = r.transaction_id and t.bank_removed_at is not null;
 with pairs as (
  select c.*, count(*) over (partition by c.receipt_id) as per_receipt,
   count(*) over (partition by c.transaction_id) as per_transaction
  from public.receipt_candidates(v_household) c
  join public.receipts r on r.id = c.receipt_id
  where c.clear and r.review_reason is distinct from 'duplicate'
 )
 update public.receipts r set transaction_id = p.transaction_id, match_source = 'auto', matched_at = now()
 from pairs p where p.receipt_id = r.id and p.per_receipt = 1 and p.per_transaction = 1;
 get diagnostics v_count = row_count;
 return v_count;
end $$;
revoke all on function public.match_receipts(uuid) from public, anon;
grant execute on function public.match_receipts(uuid) to authenticated, service_role;

-- A person checked the header. Clears the review flag, so a "duplicate" can be kept. If a detail
-- that matching uses has changed, an automatic match is worked out again in the same step, so a
-- receipt never stays on a transaction that no longer fits. A match made by hand is kept.
create function public.confirm_receipt(p_receipt uuid, p_store text, p_date date, p_total integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.receipts; v_household uuid := public.get_my_household_id();
begin
 if p_store is null or p_date is null or p_total is null then raise exception 'Store, date and total are needed'; end if;
 -- The matcher's lock first, so the two always lock in the same order.
 perform pg_advisory_xact_lock(hashtextextended('receipts:' || v_household::text, 0));
 select * into v from public.receipts where id = p_receipt and household_id = v_household
  and status = 'ready' for update;
 if not found then raise exception 'Receipt not found'; end if;
 update public.receipts set store = trim(p_store), purchased_on = p_date, total_cents = p_total,
  review_reason = null where id = p_receipt;
 if v.match_source = 'auto' and (v.store, v.purchased_on, v.total_cents) is distinct from (trim(p_store), p_date, p_total) then
  update public.receipts set transaction_id = null, match_source = null, matched_at = null where id = p_receipt;
 end if;
 perform public.match_receipts();
end $$;
revoke all on function public.confirm_receipt(uuid, text, date, integer) from public, anon;
grant execute on function public.confirm_receipt(uuid, text, date, integer) to authenticated;

-- What a person could file one receipt against, best first.
create function public.receipt_suggestions(p_receipt uuid)
returns table(transaction_id uuid, clear boolean)
language sql stable security definer set search_path = '' as $$
 select c.transaction_id, c.clear from public.receipt_candidates(public.get_my_household_id()) c
 where c.receipt_id = p_receipt order by c.clear desc
$$;
revoke all on function public.receipt_suggestions(uuid) from public, anon;
grant execute on function public.receipt_suggestions(uuid) to authenticated;

-- Receipts with something for a person to choose from.
create function public.receipts_with_suggestions() returns setof uuid
language sql stable security definer set search_path = '' as $$
 select distinct receipt_id from public.receipt_candidates(public.get_my_household_id())
$$;
revoke all on function public.receipts_with_suggestions() from public, anon;
grant execute on function public.receipts_with_suggestions() to authenticated;

-- File by hand, or undo with a null transaction. The amount may differ: a gift card can pay part.
create function public.link_receipt(p_receipt uuid, p_transaction uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.receipts; v_household uuid := public.get_my_household_id();
begin
 select * into v from public.receipts where id = p_receipt and household_id = v_household for update;
 if not found then raise exception 'Receipt not found'; end if;
 if p_transaction is null then
  if v.transaction_id is null then return; end if;
  update public.receipts set transaction_id = null, match_source = null, matched_at = null,
   rejected_transaction_ids = array_append(array_remove(rejected_transaction_ids, v.transaction_id), v.transaction_id)
  where id = p_receipt;
  return;
 end if;
 if not exists (select 1 from public.transactions t join public.accounts a on a.id = t.account_id
   where t.id = p_transaction and a.household_id = v_household and t.amount_cents < 0
   and t.bank_removed_at is null) then raise exception 'Transaction not found'; end if;
 if exists (select 1 from public.receipts where transaction_id = p_transaction and id <> p_receipt) then
  raise exception 'That transaction already has a receipt';
 end if;
 update public.receipts set transaction_id = p_transaction, match_source = 'manual', matched_at = now(),
  rejected_transaction_ids = array_remove(rejected_transaction_ids, p_transaction)
 where id = p_receipt;
end $$;
revoke all on function public.link_receipt(uuid, uuid) from public, anon;
grant execute on function public.link_receipt(uuid, uuid) to authenticated;

-- ADR 010: connector (OAuth client) tokens are read-only on every public table.
do $$ declare t text; begin
 foreach t in array array['receipts', 'receipt_items', 'receipt_reads'] loop
  execute format('create trigger oauth_read_only before insert or update or delete on public.%I for each row execute function public.reject_oauth_client_write()', t);
  execute format('create trigger oauth_read_only_truncate before truncate on public.%I for each statement execute function public.reject_oauth_client_write()', t);
 end loop;
end $$;

-- Photos: private bucket, one folder per household. Connector tokens get no access at all,
-- because the ADR 010 triggers do not cover the storage schema. Skipped where there is no
-- storage schema (the PGlite tests).
do $$ begin
 if to_regclass('storage.buckets') is null then return; end if;
 insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('receipts', 'receipts', false, 4194304, array['image/jpeg','image/png','image/webp'])
 on conflict (id) do nothing;
 execute $p$create policy "Household receipt photos" on storage.objects for all to authenticated
  using (bucket_id = 'receipts' and public.oauth_client_id() is null
   and (storage.foldername(name))[1] = public.get_my_household_id()::text)
  with check (bucket_id = 'receipts' and public.oauth_client_id() is null
   and (storage.foldername(name))[1] = public.get_my_household_id()::text)$p$;
end $$;

commit;
