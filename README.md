# CLTMPR — Choctaw Nation Land Acquisition & Cultural-Ecological Screening (v2)

A public-data geospatial screening workstation for evaluating land acquisition candidates across the 10.5-county **Choctaw Nation of Oklahoma Reservation** — scoring **Giant Rivercane (*Arundinaria gigantea*) & culturally significant flora**, **predictive archaeological/cultural terraces**, **OCC oil/gas & orphan-well Phase I ESA risk**, **FEMA flood zones**, **USGS PAD-US protected corridors**, **EPA 303(d) impaired waters**, and **BIA Fee-to-Trust (25 CFR Part 151)** readiness.

> **Indigenous Data Sovereignty & Legal Notice:** Uses **only open federal and state datasets**. Under ARPA and NHPA Section 304, official archaeological, mound, and burial site records maintained by the Oklahoma Archaeological Survey (OAS) and the Choctaw Nation Historic Preservation Department (THPO) are legally restricted and intentionally excluded.

## Highlights (v2)

- **Typography & Theme:** `Gill Sans Nova` / `Gill Sans MT` (with `Lato` fallback) + `JetBrains Mono` in a **Modern Choctaw Pine & Clean Slate** Light Mode default with 1-click **Dark Satellite Mode**.
- **Best-Quality Satellite & Spectral Imagery (Zero API Key):**
  - Default **Esri World Imagery Clarity** sub-meter satellite + toggleable **Esri Hybrid Reference Labels**
  - **USGS NAIP Plus (0.6 m):** Natural Color, **Color-Infrared (`FalseColorComposite`)**, and **Live NDVI**
  - **Esri Wayback Time Machine:** Winter Leaf-Off (Feb/Dec 2026) vs. Summer Leaf-On (Aug 2026) vs. Historical Leaf-Off (Feb 2014)
- **Optional ToS-Compliant Google Maps Hybrid/Satellite Engine (`@vis.gl/react-google-maps`):** Activates when `VITE_GOOGLE_MAPS_API_KEY` is provided (works with a free Maps Demo Key or HTTP-referrer-restricted production key).
- **11 Live Federal & Oklahoma APIs (Parallel Screening):** USGS 3DEP Bare-Earth DEM, USDA NRCS SSURGO, USGS NHD, USFWS NWI, BLM PLSS CadNSDI (Indian Meridian + 1895–1899 GLO plat links), U.S. Census TIGERweb, GBIF, **OCC RBDMS Oil/Gas & Orphan Wells**, **FEMA NFHL Flood Zones**, **USGS PAD-US Protected Corridors**, and **EPA ATTAINS 303(d) Impaired Waters**.
- **Field & Analyst Workflows:**
  - **4-Panel Archaeological & Ecological Contact Sheet** (Satellite | NAIP CIR | 3DEP Hillshade | 3DEP Slope — inspired by `RVT` & `lidar-relief-qgis-plugin`)
  - **Interactive Split-Screen Swipe Compare** slider
  - **Recommended Acquisition Action Playbook** (Spatial Action Mapping)
  - **Coordinate / County Search**, **Draw Tract Polygon**, **GeoJSON Import**, and **Distance + 50-ft Rivercane Buffer Ruler**
  - **Side-by-Side Tract Comparison** (2–4 parcels)
  - **Local Contexts-Inspired TK/BC Labels** + **Choctaw Place-Name Context**
  - **Offline Field Walkover Export:** **GPX 1.1**, **KML 2.2**, **GeoJSON**, and **CSV**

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

Connect `srmcno/cltmpr` to Netlify — `netlify.toml` configures `npm run build`, publish dir `dist`, and 4 serverless functions under `netlify/functions/`.
