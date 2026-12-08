-- Account balance history. One observation per account, NZ day and source.
-- Akahu rows come only from the service-role sync; manual rows come from household members
-- through RLS. Balances are signed integer cents (negative = owed/overdrawn).
begin;

create table public.account_balances (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id) on delete cascade,
 as_of timestamptz not null,
 as_of_date date not null,
 balance_cents bigint not null check (abs(balance_cents) < 100000000000000),
 available_cents bigint check (available_cents is null or abs(available_cents) < 100000000000000),
 source text not null check (source in ('akahu','manual')),
 note text check (note is null or length(note) <= 200),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 check (as_of_date >= date '2000-01-01'),
 check (source = 'akahu' or available_cents is null),
 unique (account_id, as_of_date, source)
);
create index idx_account_balances_account_date on public.account_balances(account_id, as_of_date);

alter table public.account_balances enable row level security;
revoke all on public.account_balances from public, anon, authenticated;
grant select, insert, update, delete on public.account_balances to authenticated;
grant all on public.account_balances to service_role;

create policy "Read household balances" on public.account_balances for select to authenticated
 using (exists (select 1 from public.accounts a where a.id = account_id and a.household_id = public.get_my_household_id()));
create policy "Members add manual balances" on public.account_balances for insert to authenticated
 with check (source = 'manual' and created_by = auth.uid()
  and exists (select 1 from public.accounts a where a.id = account_id and a.household_id = public.get_my_household_id()));
create policy "Members edit manual balances" on public.account_balances for update to authenticated
 using (source = 'manual' and exists (select 1 from public.accounts a where a.id = account_id and a.household_id = public.get_my_household_id()))
 with check (source = 'manual' and created_by = auth.uid()
  and exists (select 1 from public.accounts a where a.id = account_id and a.household_id = public.get_my_household_id()));
create policy "Members remove manual balances" on public.account_balances for delete to authenticated
 using (source = 'manual' and exists (select 1 from public.accounts a where a.id = account_id and a.household_id = public.get_my_household_id()));

-- A balance row cannot be moved to another account.
create function public.prevent_balance_account_move() returns trigger
language plpgsql set search_path = '' as $$
begin
 if new.account_id is distinct from old.account_id or new.source is distinct from old.source then
  raise exception 'Balance account and source cannot change';
 end if;
 return new;
end $$;
revoke all on function public.prevent_balance_account_move() from public, anon, authenticated;
create trigger account_balance_immutable_account before update on public.account_balances
 for each row execute function public.prevent_balance_account_move();

-- The sync records the provider balance for a link's account. A same-day reading replaces an
-- older one; a stale reading never overwrites a newer one.
create function public.record_bank_balance(p_link uuid, p_as_of timestamptz, p_balance bigint, p_available bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_account uuid;
begin
 select account_id into v_account from public.bank_links where id = p_link;
 if v_account is null then raise exception 'Unknown bank link'; end if;
 if p_as_of is null or p_balance is null or p_as_of > now() + interval '1 hour' then raise exception 'Invalid balance'; end if;
 insert into public.account_balances(account_id, as_of, as_of_date, balance_cents, available_cents, source)
 values (v_account, p_as_of, (p_as_of at time zone 'Pacific/Auckland')::date, p_balance, p_available, 'akahu')
 on conflict (account_id, as_of_date, source) do update
  set as_of = excluded.as_of, balance_cents = excluded.balance_cents, available_cents = excluded.available_cents
  where public.account_balances.as_of <= excluded.as_of;
end $$;
revoke all on function public.record_bank_balance(uuid, timestamptz, bigint, bigint) from public, anon, authenticated;
grant execute on function public.record_bank_balance(uuid, timestamptz, bigint, bigint) to service_role;

commit;
