# CLTMPR • Tribal land reclamation

Start in **Map** to explore public evidence, choose a county in **Counties** for regional context, and return to **Tracts** to compare candidates and plan field visits. The research and sources panels keep agency links, dates and failed checks with each review. Ground-truth and verify title, boundaries, conservation status and cultural concerns with the relevant authorities before acting.

- Regional evidence includes mine problem areas, water-quality stations, gauges, reservoirs, cyanobacteria imagery, habitat, drought, land cover, dams, road crossings and partial spill coverage. Point proximity is a lead. It does not establish an intersection, exposure, ownership or eligibility.
- The region function reads allowlisted public agency data through a publishable Supabase key. Set REGION_SUPABASE_URL and REGION_SUPABASE_PUBLIC_KEY for Netlify Functions. The packaged public/region-v1.json snapshot displays its check time when the live request fails. Each feed has its own observation period.
- Keep confidential locations, notes, records and attachments out of this public workstation. Maps and checks send coordinates to service providers. Browser storage and redacted exports are conveniences, not security boundaries. The optional parcel database is separate from regional reads. Never expose a service role key.
- Compare two to four tracts. Export a field walk as GPX, KML, GeoJSON or CSV. Review the chosen sensitivity and export mode before sharing.

### Economic comparisons and land briefs

Compare counties by household income, poverty, population, employment, farm count and estimated farm land and building value. County, year, source and estimate ranges matter. The economic figures are from Census SAIPE (2024), Census county population estimates (2025 vintage), BLS LAUS annual averages (2025) and USDA Census of Agriculture Oklahoma Table 1 (2022). Original sources are linked in the county view. These values never alter tract suitability scores.

Use **Land PDF** from a screen or saved tract to generate a preliminary review in the browser. Generalized reports omit the exact location and geometry. The export is disabled for restricted dossiers. No report is sent automatically.

## Quick Start

```bash
npm install
npm test
npm run dev
```

## Optional Environment Variables (`.env`)

- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` — enable Supabase PostGIS + Role-Based Row-Level Security (`supabase/migrations/20261231000000_cltmpr_schema.sql` + `20261231010000_cltmpr_v2_tk_labels.sql`).
- `VITE_GOOGLE_MAPS_API_KEY` — enable optional Google Satellite/Hybrid map engine (`Maps JavaScript API`). For free prototyping, mint a Demo Key at https://mapsplatform.google.com/maps-demo-key?utm_campaign=gmp_git_agentskills_v1. Production usage may incur Google Cloud billing costs; restrict keys by HTTP referrer via https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys.

## Deploy on Netlify

Connect `srmcno/cltmpr` to Netlify — `netlify.toml` configures `npm run build`, publish dir `dist`, and serverless functions under `netlify/functions/`.
