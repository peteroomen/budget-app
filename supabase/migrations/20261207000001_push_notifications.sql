begin;

create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth         text not null,
  created_at   timestamptz not null default now(),
  failed_at    timestamptz
);

create table public.notification_events (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  type         text not null,
  subject_key  text not null,
  period_key   text not null,
  created_at   timestamptz not null default now(),
  unique (household_id, type, subject_key, period_key)
);

alter table public.push_subscriptions enable row level security;
alter table public.notification_events enable row level security;

-- A user manages only their own browser subscriptions, for a household they belong to.
create policy "Read own push subscriptions" on public.push_subscriptions
  for select to authenticated
  using (user_id = auth.uid());

create policy "Insert own push subscriptions" on public.push_subscriptions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.household_members m
      where m.household_id = push_subscriptions.household_id and m.user_id = auth.uid()
    )
  );

create policy "Update own push subscriptions" on public.push_subscriptions
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.household_members m
      where m.household_id = push_subscriptions.household_id and m.user_id = auth.uid()
    )
  );

create policy "Delete own push subscriptions" on public.push_subscriptions
  for delete to authenticated
  using (user_id = auth.uid());

-- notification_events: service-only; no authenticated policies.

commit;
