-- Focus goals: a small set of expense categories the household has chosen to cut back on.
-- See docs/decisions/011-focus-targets-on-versioned-goal-rows.md.
--
-- The target lives on the goal row, not the standing cap. Changing a target ends the active row
-- and starts a new one (update_focus_target), so a past month is judged by the row that was
-- active then. A row covers [started_on, ended_on); ended_on null means active. Rows are never
-- deleted, and an ended row is frozen.
begin;

create table public.focus_goals (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 category_id uuid not null references public.categories(id) on delete cascade,
 baseline_cents integer not null check (baseline_cents > 0),
 baseline_months text[] not null default '{}'
  check (cardinality(baseline_months) <= 24
   and array_position(baseline_months, null) is null
   and array_to_string(baseline_months, ',')
    ~ '^$|^[1-9][0-9]{3}-(0[1-9]|1[0-2])(,[1-9][0-9]{3}-(0[1-9]|1[0-2]))*$'),
 target_cents integer not null check (target_cents > 0),
 style text not null check (style in ('lumpy','one_off')),
 started_on date not null,
 ended_on date,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 check (ended_on is null or ended_on >= started_on)
);
create unique index focus_goals_one_active on public.focus_goals(household_id, category_id)
 where ended_on is null;
create index idx_focus_goals_household_started on public.focus_goals(household_id, started_on);

alter table public.focus_goals enable row level security;
revoke all on public.focus_goals from public, anon, authenticated;
grant select, insert, update on public.focus_goals to authenticated;
grant all on public.focus_goals to service_role;

-- Mirrors budgets: household members of the active household. No delete policy: ending a goal
-- sets ended_on.
create policy "Household members can view focus goals" on public.focus_goals for select
 to authenticated using (household_id = public.get_my_household_id());
create policy "Household members can add focus goals" on public.focus_goals for insert
 to authenticated with check (household_id = public.get_my_household_id() and created_by = auth.uid());
create policy "Household members can update focus goals" on public.focus_goals for update
 to authenticated using (household_id = public.get_my_household_id())
 with check (household_id = public.get_my_household_id());

-- The category must belong to the goal's household and be an expense category.
create function public.check_focus_goal_category() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if not exists (select 1 from public.categories where id = new.category_id
   and household_id = new.household_id and type = 'expense') then
  raise exception 'Focus goals need an expense category in this household';
 end if;
 return new;
end $$;
revoke all on function public.check_focus_goal_category() from public, anon, authenticated;
create trigger focus_goal_category before insert or update of household_id, category_id
 on public.focus_goals for each row execute function public.check_focus_goal_category();

-- History is append-only: an ended row never changes, and a row's identity never moves.
-- Only ended_on (and, before the goal starts, the target) may change on an active row.
create function public.protect_focus_goal_history() returns trigger
language plpgsql set search_path = '' as $$
begin
 if old.ended_on is not null then raise exception 'An ended focus goal cannot change'; end if;
 if new.household_id is distinct from old.household_id or new.category_id is distinct from old.category_id
   or new.created_by is distinct from old.created_by or new.started_on is distinct from old.started_on
   or new.baseline_cents is distinct from old.baseline_cents
   or new.baseline_months is distinct from old.baseline_months or new.style is distinct from old.style
   or new.created_at is distinct from old.created_at then
  raise exception 'Only the end date or target of a focus goal can change';
 end if;
 if new.target_cents is distinct from old.target_cents
   and old.started_on < (now() at time zone 'Pacific/Auckland')::date then
  raise exception 'Change a started goal''s target with update_focus_target';
 end if;
 return new;
end $$;
revoke all on function public.protect_focus_goal_history() from public, anon, authenticated;
create trigger focus_goal_history before update on public.focus_goals
 for each row execute function public.protect_focus_goal_history();

-- A new target from today (Pacific/Auckland). Ends the active row and inserts its successor in
-- one transaction, so there is never a moment with no active goal or two. A goal that has not
-- started yet has no history to keep, so its target is changed in place.
-- Security invoker: RLS and the triggers above apply to the caller.
create function public.update_focus_target(p_goal uuid, p_target_cents integer)
returns public.focus_goals
language plpgsql security invoker set search_path = '' as $$
declare
 v_old public.focus_goals;
 v_new public.focus_goals;
 v_today date := (now() at time zone 'Pacific/Auckland')::date;
begin
 if p_target_cents is null or p_target_cents <= 0 then raise exception 'Target must be positive'; end if;
 select * into v_old from public.focus_goals where id = p_goal and ended_on is null for update;
 if not found then raise exception 'No active focus goal'; end if;
 if v_old.started_on >= v_today then
  update public.focus_goals set target_cents = p_target_cents where id = p_goal returning * into v_new;
  return v_new;
 end if;
 update public.focus_goals set ended_on = v_today where id = p_goal;
 insert into public.focus_goals(household_id, category_id, baseline_cents, baseline_months,
  target_cents, style, started_on, created_by)
 values (v_old.household_id, v_old.category_id, v_old.baseline_cents, v_old.baseline_months,
  p_target_cents, v_old.style, v_today, auth.uid())
 returning * into v_new;
 return v_new;
end $$;
revoke all on function public.update_focus_target(uuid, integer) from public, anon;
grant execute on function public.update_focus_target(uuid, integer) to authenticated;

-- ADR 010: connector (OAuth client) tokens are read-only on every public table.
create trigger oauth_read_only before insert or update or delete on public.focus_goals
 for each row execute function public.reject_oauth_client_write();
create trigger oauth_read_only_truncate before truncate on public.focus_goals
 for each statement execute function public.reject_oauth_client_write();

commit;
