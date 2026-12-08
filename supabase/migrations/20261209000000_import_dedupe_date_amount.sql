-- Import duplicate detection matches on (date, amount) occurrence counts, not description.
-- ANZ describes the same transaction differently in CSV exports and statement PDFs, so an
-- exact-description match re-inserted every overlapping row when formats were mixed.
-- Mirrors selectNewOccurrences in src/lib/import/duplicates.ts.
begin;
do $$ declare definition text; begin
 select pg_get_functiondef('public.commit_import(uuid)'::regprocedure) into definition;
 if position('value->>''amountCents'', value->>''description'' order by ordinality' in definition)=0
   or position('and t.description = i.tx->>''description''' in definition)=0
 then raise exception 'Unexpected import definition'; end if;
 definition:=replace(definition,'value->>''amountCents'', value->>''description'' order by ordinality','value->>''amountCents'' order by ordinality');
 execute replace(definition,'and t.description = i.tx->>''description''','');
end $$;
commit;
