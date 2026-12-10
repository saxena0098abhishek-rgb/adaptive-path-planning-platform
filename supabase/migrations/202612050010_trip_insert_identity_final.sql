-- Final owner identity guard for trip creation.
-- This migration is safe to run repeatedly and removes stale INSERT policies.

alter table public.trips enable row level security;

alter table public.trips
  alter column owner_id set default auth.uid();

do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'trips'
      and cmd = 'INSERT'
  loop
    execute format('drop policy %I on public.trips', policy_record.policyname);
  end loop;
end $$;

create policy trip_owner_insert
on public.trips
for insert
to authenticated
with check (
  (select auth.uid()) is not null
  and owner_id = (select auth.uid())
);

revoke all on table public.trips from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant usage, select on all sequences in schema public to authenticated;

notify pgrst, 'reload schema';
