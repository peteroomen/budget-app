-- A person corrects a receipt: its header and its lines, in one step.
begin;

-- Lines keep their ids, because Forkcast's stock refers to them. p_items holds only changed lines
-- (with an id) and new ones (without), so two people who edit at once keep each other's changes.
create function public.save_receipt_edit(p_receipt uuid, p_store text, p_date date, p_total integer,
 p_items jsonb, p_removed uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_changed integer; v_count integer; v_last integer; v_kind text;
begin
 -- Checks the household and takes the locks.
 perform public.confirm_receipt(p_receipt, p_store, p_date, p_total);
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 300
  or exists (select 1 from jsonb_array_elements(p_items) i
   where (i ->> 'amount_cents') is null or (i ->> 'amount_cents')::integer not between -10000000 and 10000000) then
  raise exception 'Invalid receipt items';
 end if;
 delete from public.receipt_items where receipt_id = p_receipt and id = any (coalesce(p_removed, '{}'));
 update public.receipt_items r set name = trim(i ->> 'name'), amount_cents = (i ->> 'amount_cents')::integer,
  unsure = false
 from jsonb_array_elements(p_items) i where r.receipt_id = p_receipt and r.id = (i ->> 'id')::uuid;
 get diagnostics v_changed = row_count;
 if v_changed <> (select count(*) from jsonb_array_elements(p_items) i where i ->> 'id' is not null) then
  raise exception 'The receipt has changed';
 end if;
 select coalesce(max(position), 0) into v_last from public.receipt_items where receipt_id = p_receipt;
 -- A missed line is most likely the same kind of thing as the rest.
 select kind into v_kind from public.receipt_items where receipt_id = p_receipt and kind <> 'discount'
  group by kind order by count(*) desc, kind limit 1;
 insert into public.receipt_items(receipt_id, position, raw_text, name, amount_cents, kind)
 select p_receipt, v_last + i.ord, trim(i.item ->> 'name'), trim(i.item ->> 'name'),
  (i.item ->> 'amount_cents')::integer,
  case when (i.item ->> 'amount_cents')::integer < 0 then 'discount' else coalesce(v_kind, 'other') end
 from jsonb_array_elements(p_items) with ordinality i(item, ord) where i.item ->> 'id' is null;
 select count(*) into v_count from public.receipt_items where receipt_id = p_receipt;
 if v_count > 300 then raise exception 'Invalid receipt items'; end if;
end $$;
revoke all on function public.save_receipt_edit(uuid, text, date, integer, jsonb, uuid[]) from public, anon;
grant execute on function public.save_receipt_edit(uuid, text, date, integer, jsonb, uuid[]) to authenticated;

commit;
