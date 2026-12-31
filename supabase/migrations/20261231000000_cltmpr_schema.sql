-- CLTMPR: Choctaw Nation Land Acquisition & Cultural-Ecological Screening Platform
-- Supabase PostGIS Schema with Indigenous Data Sovereignty Row-Level Security (RLS)

create extension if not exists postgis;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 1. User profiles with granular Tribal stewardship & THPO clearance roles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role text not null default 'public_poc'
    check (role in ('public_poc', 'land_analyst', 'thpo_reviewer', 'admin')),
  department text,
  created_at timestamptz not null default now()
);

create index profiles_role_idx on public.profiles (role);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

-- Helper inside non-exposed schema to avoid per-row policy overhead and recursive RLS
create or replace function private.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.role from public.profiles p where p.id = (select auth.uid())),
    'anon'
  );
$$;

revoke execute on function private.current_user_role() from public, anon, authenticated, service_role;

-- 2. Candidate acquisition parcels
create table public.candidate_parcels (
  id bigint generated always as identity primary key,
  owner_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  county text not null,
  plss_description text,
  acreage numeric(12, 2) not null default 0 check (acreage >= 0),
  centroid geometry(Point, 4326) not null,
  boundary geometry(Polygon, 4326),
  status text not null default 'Identified'
    check (status in (
      'Identified',
      'Screening',
      'THPO Review',
      'Grant Matching',
      'Due Diligence',
      'Negotiation',
      'Acquired',
      'Deferred'
    )),
  sensitivity_tier text not null default 'public_poc'
    check (sensitivity_tier in ('public_poc', 'internal_acquisition', 'thpo_restricted')),
  is_sample_poc boolean not null default false,
  composite_score integer not null default 0 check (composite_score between 0 and 100),
  rivercane_score integer not null default 0 check (rivercane_score between 0 and 100),
  cultural_score integer not null default 0 check (cultural_score between 0 and 100),
  feasibility_score integer not null default 0 check (feasibility_score between 0 and 100),
  screening_payload jsonb,
  checklist jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index candidate_parcels_owner_id_idx on public.candidate_parcels (owner_id);
create index candidate_parcels_sensitivity_tier_idx on public.candidate_parcels (sensitivity_tier);
create index candidate_parcels_county_status_idx on public.candidate_parcels (county, status);
create index candidate_parcels_centroid_gist_idx on public.candidate_parcels using gist (centroid);
create index candidate_parcels_boundary_gist_idx on public.candidate_parcels using gist (boundary);

alter table public.candidate_parcels enable row level security;
alter table public.candidate_parcels force row level security;

-- 3. Historical screening snapshots (tracks score changes as weights or APIs update)
create table public.screening_snapshots (
  id bigint generated always as identity primary key,
  parcel_id bigint not null references public.candidate_parcels (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  weights jsonb not null,
  result_payload jsonb not null,
  created_at timestamptz not null default now()
);

create index screening_snapshots_parcel_id_idx on public.screening_snapshots (parcel_id);
create index screening_snapshots_created_by_idx on public.screening_snapshots (created_by);

alter table public.screening_snapshots enable row level security;
alter table public.screening_snapshots force row level security;

-- 4. Ground-truth field verifications (rivercane confirmation, THPO walkover notes)
create table public.field_verifications (
  id bigint generated always as identity primary key,
  parcel_id bigint not null references public.candidate_parcels (id) on delete cascade,
  recorded_by uuid references auth.users (id) on delete set null,
  observation_type text not null
    check (observation_type in ('rivercane_survey', 'botanical_inventory', 'thpo_walkover', 'esa_inspection')),
  confirmed boolean not null default false,
  species_observed text[] not null default '{}',
  notes text not null default '',
  observed_at timestamptz not null default now()
);

create index field_verifications_parcel_id_idx on public.field_verifications (parcel_id);
create index field_verifications_recorded_by_idx on public.field_verifications (recorded_by);

alter table public.field_verifications enable row level security;
alter table public.field_verifications force row level security;

-- 5. Matched acquisition & restoration grants per parcel
create table public.acquisition_grants (
  id bigint generated always as identity primary key,
  parcel_id bigint not null references public.candidate_parcels (id) on delete cascade,
  program_name text not null,
  agency text not null,
  estimated_match_usd numeric(12, 2) check (estimated_match_usd is null or estimated_match_usd >= 0),
  status text not null default 'Potential'
    check (status in ('Potential', 'Evaluating', 'Applied', 'Awarded', 'Declined')),
  deadline date,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index acquisition_grants_parcel_id_idx on public.acquisition_grants (parcel_id);

alter table public.acquisition_grants enable row level security;
alter table public.acquisition_grants force row level security;

-- Keep updated_at current
create or replace function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger candidate_parcels_set_updated_at
  before update on public.candidate_parcels
  for each row execute function private.set_updated_at();

-- Row-Level Security Policies
-- Profiles
create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.current_user_role()) = 'admin');

create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()) and role = 'public_poc');

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and role = (select private.current_user_role()));

-- Candidate parcels: strictly isolate thpo_restricted rows to thpo_reviewer / admin
create policy parcels_select_public_poc on public.candidate_parcels
  for select to anon
  using (sensitivity_tier = 'public_poc');

create policy parcels_select_authenticated on public.candidate_parcels
  for select to authenticated
  using (
    sensitivity_tier = 'public_poc'
    or (sensitivity_tier = 'internal_acquisition' and (select private.current_user_role()) in ('land_analyst', 'thpo_reviewer', 'admin'))
    or (sensitivity_tier = 'thpo_restricted' and (select private.current_user_role()) in ('thpo_reviewer', 'admin'))
    or owner_id = (select auth.uid())
  );

create policy parcels_insert_authenticated on public.candidate_parcels
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      sensitivity_tier = 'public_poc'
      or (sensitivity_tier = 'internal_acquisition' and (select private.current_user_role()) in ('land_analyst', 'thpo_reviewer', 'admin'))
      or (sensitivity_tier = 'thpo_restricted' and (select private.current_user_role()) in ('thpo_reviewer', 'admin'))
    )
  );

create policy parcels_update_authorized on public.candidate_parcels
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    or (sensitivity_tier = 'internal_acquisition' and (select private.current_user_role()) in ('land_analyst', 'admin'))
    or (select private.current_user_role()) in ('thpo_reviewer', 'admin')
  )
  with check (
    sensitivity_tier = 'public_poc'
    or (sensitivity_tier = 'internal_acquisition' and (select private.current_user_role()) in ('land_analyst', 'thpo_reviewer', 'admin'))
    or (sensitivity_tier = 'thpo_restricted' and (select private.current_user_role()) in ('thpo_reviewer', 'admin'))
  );

create policy parcels_delete_owner_or_admin on public.candidate_parcels
  for delete to authenticated
  using (owner_id = (select auth.uid()) or (select private.current_user_role()) = 'admin');

-- Screening snapshots inherit visibility of their parent parcel
create policy snapshots_select on public.screening_snapshots
  for select to authenticated
  using (
    exists (
      select 1 from public.candidate_parcels cp
      where cp.id = parcel_id
    )
  );

create policy snapshots_insert on public.screening_snapshots
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.candidate_parcels cp
      where cp.id = parcel_id
    )
  );

-- Field verifications inherit parcel RLS; THPO walkover restricted to thpo_reviewer/admin
create policy verifications_select on public.field_verifications
  for select to authenticated
  using (
    (observation_type <> 'thpo_walkover' or (select private.current_user_role()) in ('thpo_reviewer', 'admin'))
    and exists (select 1 from public.candidate_parcels cp where cp.id = parcel_id)
  );

create policy verifications_insert on public.field_verifications
  for insert to authenticated
  with check (
    recorded_by = (select auth.uid())
    and (observation_type <> 'thpo_walkover' or (select private.current_user_role()) in ('thpo_reviewer', 'admin'))
    and exists (select 1 from public.candidate_parcels cp where cp.id = parcel_id)
  );

-- Acquisition grants inherit parcel RLS
create policy grants_select on public.acquisition_grants
  for select to authenticated
  using (exists (select 1 from public.candidate_parcels cp where cp.id = parcel_id));

create policy grants_modify on public.acquisition_grants
  for all to authenticated
  using (
    (select private.current_user_role()) in ('land_analyst', 'thpo_reviewer', 'admin')
    and exists (select 1 from public.candidate_parcels cp where cp.id = parcel_id)
  )
  with check (
    (select private.current_user_role()) in ('land_analyst', 'thpo_reviewer', 'admin')
    and exists (select 1 from public.candidate_parcels cp where cp.id = parcel_id)
  );
