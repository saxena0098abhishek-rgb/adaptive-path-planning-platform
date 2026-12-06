-- Exact identity fix for trip creation.
-- RLS remains enabled. Only the owner of the authenticated Supabase session may insert.

alter table public.trips enable row level security;

-- Remove any old policy with this stable name, then recreate it explicitly.
drop policy if exists trip_owner_insert on public.trips;
create policy trip_owner_insert
on public.trips
for insert
to authenticated
with check (
  auth.uid() is not null
  and owner_id = auth.uid()
);

-- Remove the anon role's direct trips privileges. Supabase anonymous sign-in
-- users receive the authenticated role and JWT auth.uid() for RLS checks.
revoke all on table public.trips from anon;

-- The API role can execute INSERT; RLS must still match owner_id to auth.uid().
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant usage, select on all sequences in schema public to authenticated;

notify pgrst, 'reload schema';
