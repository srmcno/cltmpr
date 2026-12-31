-- CLTMPR v2 Additive Migration: Local Contexts TK/BC Labels, Choctaw Place Context & ESA Risk Level
alter table public.candidate_parcels
  add column if not exists local_context_labels text[] not null default '{}',
  add column if not exists choctaw_place_context text not null default '',
  add column if not exists esa_risk_level text not null default 'Clear'
    check (esa_risk_level in ('Clear', 'Low', 'Moderate', 'High'));

create index if not exists candidate_parcels_tk_labels_gin_idx
  on public.candidate_parcels using gin (local_context_labels);
