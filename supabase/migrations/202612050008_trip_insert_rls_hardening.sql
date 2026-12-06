-- Harden trip INSERT authorization and remove stale INSERT policies.
-- RLS remains enabled. Anonymous sign-in identities are authenticated and have auth.uid().

alter table public.trips enable row level security;

-- Canonical owner_id must be a UUID in the table; migration 005 establishes that schema.

-- Remove every INSERT policy on trips, including unexpectedly named legacy policies.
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

-- Browser users with anonymous Supabase sign-in use the authenticated role.
-- The anon role must not receive direct table privileges.
revoke all on table public.trips from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant usage, select on all sequences in schema public to authenticated;

notify pgrst, 'reload schema';
