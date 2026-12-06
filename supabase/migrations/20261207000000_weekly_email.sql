begin;

create table public.email_prefs (
  household_id      uuid not null references public.households(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  weekly_opt_in     boolean not null default true,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table public.email_send_log (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  kind         text not null,
  period_key   text not null,
  recipients   jsonb not null default '[]'::jsonb,
  status       text not null,
  error        text,
  sent_at      timestamptz,
  created_at   timestamptz not null default now(),
  unique (household_id, kind, period_key)
);

alter table public.email_prefs enable row level security;
alter table public.email_send_log enable row level security;

create policy "Read own email prefs" on public.email_prefs
  for select to authenticated
  using (user_id = auth.uid());

create policy "Insert own email prefs" on public.email_prefs
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.household_members m
      where m.household_id = email_prefs.household_id and m.user_id = auth.uid()
    )
  );

create policy "Update own email prefs" on public.email_prefs
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create function public.touch_email_prefs() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger email_prefs_touch
  before update on public.email_prefs
  for each row execute function public.touch_email_prefs();

create function public.household_financial_snapshot(p_household_id uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if p_household_id is null then raise exception 'No household'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1461 then raise exception 'Invalid date range'; end if;
  select jsonb_build_object(
    'bankLinks', coalesce((select jsonb_agg(l) from public.bank_links l where l.household_id = p_household_id), '[]'::jsonb),
    'household', (select to_jsonb(h) from public.households h where h.id = p_household_id),
    'categories', coalesce((select jsonb_agg(c order by c.name) from public.categories c where c.household_id = p_household_id), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(b) from public.budgets b join public.categories c on c.id=b.category_id
      where b.household_id = p_household_id and c.household_id = p_household_id and c.type='expense'), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('category',
      case when c.id is null then null else jsonb_build_object('name',c.name,'color',c.color,'type',c.type) end) order by t.date desc,t.id)
      from public.transactions t join public.accounts a on a.id=t.account_id
      left join public.categories c on c.id=t.category_id and c.household_id=p_household_id
      where a.household_id=p_household_id and t.bank_removed_at is null and t.date between p_from and p_to), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

revoke all on function public.household_financial_snapshot(uuid,date,date) from public, anon, authenticated;
grant execute on function public.household_financial_snapshot(uuid,date,date) to service_role;

commit;
