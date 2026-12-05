-- Fix live-tracking RLS recursion without disabling RLS or deleting data.
-- SECURITY DEFINER helpers read authorization tables outside caller RLS.

create or replace function public.is_trip_owner(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trips t
    where t.id = p_trip_id
      and t.owner_id = auth.uid()
  );
$$;

create or replace function public.is_authorized_trip_viewer(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_viewers v
    where v.trip_id = p_trip_id
      and v.viewer_user_id = auth.uid()
      and v.can_view_locations
  );
$$;

create or replace function public.is_active_trip_owner(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trips t
    where t.id = p_trip_id
      and t.owner_id = auth.uid()
      and t.status = 'active'
  );
$$;

revoke all on function public.is_trip_owner(uuid) from public;
revoke all on function public.is_authorized_trip_viewer(uuid) from public;
revoke all on function public.is_active_trip_owner(uuid) from public;
grant execute on function public.is_trip_owner(uuid) to anon, authenticated;
grant execute on function public.is_authorized_trip_viewer(uuid) to anon, authenticated;
grant execute on function public.is_active_trip_owner(uuid) to anon, authenticated;

alter table public.trips enable row level security;
alter table public.vehicle_locations enable row level security;
alter table public.trip_events enable row level security;
alter table public.trip_viewers enable row level security;

-- Trip policies use helper functions instead of cross-table policy recursion.
drop policy if exists trip_owner_select on public.trips;
drop policy if exists trip_owner_insert on public.trips;
drop policy if exists trip_owner_update on public.trips;
drop policy if exists trip_owner_delete on public.trips;
drop policy if exists authorized_trip_viewer_select on public.trips;
create policy trip_owner_select on public.trips for select using (public.is_trip_owner(id));
create policy trip_owner_insert on public.trips for insert with check (owner_id = auth.uid());
create policy trip_owner_update on public.trips for update using (public.is_trip_owner(id)) with check (public.is_trip_owner(id));
create policy trip_owner_delete on public.trips for delete using (public.is_trip_owner(id));
create policy authorized_trip_viewer_select on public.trips for select using (public.is_authorized_trip_viewer(id));

-- Location insert/read policies remain owner/viewer-specific.
drop policy if exists location_owner_insert on public.vehicle_locations;
drop policy if exists location_authorized_select on public.vehicle_locations;
create policy location_owner_insert on public.vehicle_locations for insert with check (
  device_user_id = auth.uid()
  and public.is_active_trip_owner(trip_id)
);
create policy location_authorized_select on public.vehicle_locations for select using (
  public.is_trip_owner(trip_id)
  or public.is_authorized_trip_viewer(trip_id)
);

-- Events follow the same authorization model.
drop policy if exists event_owner_insert on public.trip_events;
drop policy if exists event_authorized_select on public.trip_events;
create policy event_owner_insert on public.trip_events for insert with check (
  public.is_trip_owner(trip_id)
);
create policy event_authorized_select on public.trip_events for select using (
  public.is_trip_owner(trip_id)
  or public.is_authorized_trip_viewer(trip_id)
);

-- trip_viewers has no policy that reads trips; it uses the owner helper only.
drop policy if exists trip_owner_manage_viewers on public.trip_viewers;
drop policy if exists viewer_read_own_access on public.trip_viewers;
create policy trip_owner_manage_viewers on public.trip_viewers for all using (
  public.is_trip_owner(trip_id)
) with check (
  public.is_trip_owner(trip_id)
);
create policy viewer_read_own_access on public.trip_viewers for select using (
  viewer_user_id = auth.uid()
);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.trips to anon, authenticated;
grant select, insert on public.vehicle_locations to anon, authenticated;
grant select, insert on public.trip_events to anon, authenticated;
grant select, insert, delete on public.trip_viewers to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

notify pgrst, 'reload schema';
