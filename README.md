# CLTMPR — Choctaw Nation Land Acquisition & Cultural-Ecological Screening (Public-Data PoC)

An independent, public-data geospatial proof of concept designed for screening candidate land acquisitions across the 10.5-county **Choctaw Nation of Oklahoma Reservation** — evaluating **Giant Rivercane (*Arundinaria gigantea*) & culturally significant flora suitability**, **predictive archaeological/cultural terrace sensitivity**, and **BIA Fee-to-Trust (25 CFR Part 151) acquisition readiness**.

> **Indigenous Data Sovereignty & Legal Notice:** This proof of concept queries **only open federal and state datasets**. Under ARPA and NHPA Section 304, official archaeological, mound, and burial site records maintained by the Oklahoma Archaeological Survey (OAS) and the Choctaw Nation Historic Preservation Department (THPO) are legally restricted and are intentionally excluded.

## Stack

- **Frontend:** React 19 + TypeScript + Vite + Leaflet (Vanilla CSS archival cartographic design system, native `<dialog>`, responsive `@container` tables)
- **Serverless API:** Netlify Functions (`.mts` modern Request/Context/Response API) in `netlify/functions/` — mirrored automatically in local `npm run dev` via `vite-api-plugin.ts`
- **Database (Optional):** Supabase PostGIS + Row-Level Security (`supabase/migrations/20261231000000_cltmpr_schema.sql`), with seamless zero-config `localStorage` fallback pre-seeded with 4 Choctaw Nation PoC demonstration tracts

## Live Public Geospatial Sources

1. **USGS 3DEP Bare-Earth ImageServer** — elevation, slope, aspect, Multidirectional Hillshade, Slope Map, 5-ft contours (fallback: USGS EPQS)
2. **USDA NRCS SSURGO Soil Data Access (`post.rest`)** — map unit, drainage class, hydric rating, soil order, flood frequency, plus WMS overlay
3. **USGS NHD Hydrography** — flowlines within 2 km, perennial vs. intermittent classification, named rivers/creeks
4. **USFWS National Wetlands Inventory (NWI)** — forested (`PFO`), shrub (`PSS`), emergent (`PEM`), and riverine wetlands within 1 km
5. **BLM PLSS CadNSDI** — exact Indian Meridian (`PRINMERCD=17`) Section, Township, and Range + pre-filled **1895–1899 GLO Dawes-era survey plat** links
6. **U.S. Census TIGERweb** — live Choctaw OTSA reservation boundary (Layer 7) and county polygons
7. **GBIF Occurrence API** — verified public botanical records across southeastern Oklahoma for 10 culturally significant Choctaw plant taxa
8. **MRLC NLCD 2021 Land Cover** (WMS overlay)
9. **USGS National Map Imagery & Topo** + deep links to **OKMaps.org** (1930s–1950s historical aerials & QL2 LiDAR) and **USGS TopoView**

## Quick Start (Local Development)

```bash
npm install
npm test
npm run dev
```

Open the printed local Vite URL (default `http://localhost:5173`). All `/api/*` screening endpoints run live inside the Vite dev server without needing Netlify CLI or environment variables.

## Deploy on Netlify

1. Connect `srmcno/cltmpr` to Netlify.
2. Netlify reads `netlify.toml` automatically:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Functions directory: `netlify/functions` (`esbuild` bundler)
3. Optional: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Netlify environment variables to enable multi-user PostGIS persistence and role-based RLS.

## Enable Supabase PostGIS + Row-Level Security

1. Create a Supabase project.
2. Execute `supabase/migrations/20261231000000_cltmpr_schema.sql` in the SQL Editor.
3. Copy `.env.example` to `.env` (local) or set the same vars in Netlify UI:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Notice the RLS policy isolates `thpo_restricted` tracts strictly to `thpo_reviewer` and `admin` roles at the Postgres database level.

## Scripts

- `npm run dev` — start Vite dev server with live `/api/*` federal GIS middleware
- `npm test` — run Vitest unit tests
- `npm run typecheck` — run `tsc --noEmit`
- `npm run build` — typecheck and build production bundle to `dist/`
