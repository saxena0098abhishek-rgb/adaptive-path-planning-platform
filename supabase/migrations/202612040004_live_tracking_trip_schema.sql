-- Canonical live GPS tracking schema repair for the map page.
-- This migration is additive and replaces only policy definitions.
-- It does not drop tables or delete existing data.

create extension if not exists pgcrypto;

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  start_name text,
  destination_name text,
  start_lat double precision,
  start_lon double precision,
  destination_lat double precision,
  destination_lon double precision,
  planned_route jsonb,
  status text not null default 'active',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);

alter table public.trips add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.trips add column if not exists start_name text;
alter table public.trips add column if not exists destination_name text;
alter table public.trips add column if not exists start_lat double precision;
alter table public.trips add column if not exists start_lon double precision;
alter table public.trips add column if not exists destination_lat double precision;
alter table public.trips add column if not exists destination_lon double precision;
alter table public.trips add column if not exists planned_route jsonb;
alter table public.trips add column if not exists status text not null default 'active';
alter table public.trips add column if not exists expires_at timestamptz;
alter table public.trips add column if not exists created_at timestamptz not null default now();
alter table public.trips add column if not exists started_at timestamptz;
alter table public.trips add column if not exists ended_at timestamptz;

create table if not exists public.vehicle_locations (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  device_user_id uuid not null references auth.users(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  speed_mps double precision,
  heading_deg double precision,
  gps_timestamp timestamptz,
  received_at timestamptz not null default now()
);

alter table public.vehicle_locations add column if not exists trip_id uuid references public.trips(id) on delete cascade;
alter table public.vehicle_locations add column if not exists device_user_id uuid references auth.users(id) on delete cascade;
alter table public.vehicle_locations add column if not exists latitude double precision;
alter table public.vehicle_locations add column if not exists longitude double precision;
alter table public.vehicle_locations add column if not exists accuracy_m double precision;
alter table public.vehicle_locations add column if not exists speed_mps double precision;
alter table public.vehicle_locations add column if not exists heading_deg double precision;
alter table public.vehicle_locations add column if not exists gps_timestamp timestamptz;
alter table public.vehicle_locations add column if not exists received_at timestamptz not null default now();

create table if not exists public.trip_events (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  event_type text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.trip_events add column if not exists trip_id uuid references public.trips(id) on delete cascade;
alter table public.trip_events add column if not exists event_type text not null;
alter table public.trip_events add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.trip_events add column if not exists created_at timestamptz not null default now();

create table if not exists public.trip_viewers (
  trip_id uuid not null references public.trips(id) on delete cascade,
  viewer_user_id uuid not null references auth.users(id) on delete cascade,
  can_view_locations boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (trip_id, viewer_user_id)
);

alter table public.trip_viewers add column if not exists trip_id uuid references public.trips(id) on delete cascade;
alter table public.trip_viewers add column if not exists viewer_user_id uuid references auth.users(id) on delete cascade;
alter table public.trip_viewers add column if not exists can_view_locations boolean not null default true;
alter table public.trip_viewers add column if not exists created_at timestamptz not null default now();

create index if not exists trips_owner_created_idx on public.trips(owner_id, created_at desc);
create index if not exists vehicle_locations_trip_received_idx on public.vehicle_locations(trip_id, received_at desc);
create index if not exists trip_events_trip_created_idx on public.trip_events(trip_id, created_at desc);

alter table public.trips enable row level security;
alter table public.vehicle_locations enable row level security;
alter table public.trip_events enable row level security;
alter table public.trip_viewers enable row level security;

-- Owner policies. Anonymous sign-in creates an authenticated auth.users identity.
drop policy if exists trip_owner_select on public.trips;
drop policy if exists trip_owner_insert on public.trips;
drop policy if exists trip_owner_update on public.trips;
drop policy if exists trip_owner_delete on public.trips;
drop policy if exists authorized_trip_viewer_select on public.trips;
create policy trip_owner_select on public.trips for select using (owner_id = auth.uid());
create policy trip_owner_insert on public.trips for insert with check (owner_id = auth.uid());
create policy trip_owner_update on public.trips for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy trip_owner_delete on public.trips for delete using (owner_id = auth.uid());
create policy authorized_trip_viewer_select on public.trips for select using (
  exists (
    select 1 from public.trip_viewers v
    where v.trip_id = id and v.viewer_user_id = auth.uid()
  )
);

-- GPS positions may only be inserted by the active trip owner/device.
drop policy if exists location_owner_insert on public.vehicle_locations;
drop policy if exists location_authorized_select on public.vehicle_locations;
create policy location_owner_insert on public.vehicle_locations for insert with check (
  device_user_id = auth.uid()
  and exists (
    select 1 from public.trips t
    where t.id = trip_id and t.owner_id = auth.uid() and t.status = 'active'
  )
);
create policy location_authorized_select on public.vehicle_locations for select using (
  exists (
    select 1 from public.trips t
    where t.id = trip_id and (
      t.owner_id = auth.uid()
      or exists (
        select 1 from public.trip_viewers v
        where v.trip_id = t.id
          and v.viewer_user_id = auth.uid()
          and v.can_view_locations
      )
    )
  )
);

-- Trip events are private unless access is explicitly authorized.
drop policy if exists event_owner_insert on public.trip_events;
drop policy if exists event_authorized_select on public.trip_events;
create policy event_owner_insert on public.trip_events for insert with check (
  exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = auth.uid())
);
create policy event_authorized_select on public.trip_events for select using (
  exists (
    select 1 from public.trips t
    where t.id = trip_id and (
      t.owner_id = auth.uid()
      or exists (
        select 1 from public.trip_viewers v
        where v.trip_id = t.id and v.viewer_user_id = auth.uid()
      )
    )
  )
);

-- Only a trip owner can grant or revoke viewers.
drop policy if exists trip_owner_manage_viewers on public.trip_viewers;
drop policy if exists viewer_read_own_access on public.trip_viewers;
create policy trip_owner_manage_viewers on public.trip_viewers for all using (
  exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = auth.uid())
) with check (
  exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = auth.uid())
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

-- Add location and trip tables to Realtime only when missing.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'vehicle_locations'
  ) then
    alter publication supabase_realtime add table public.vehicle_locations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'trips'
  ) then
    alter publication supabase_realtime add table public.trips;
  end if;
end $$;

notify pgrst, 'reload schema';
