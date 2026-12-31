export function MethodologyView() {
  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Methodology, Data Sources &amp; Sovereignty</h2>
          <p className="page-lead">
            Full transparency into every live public geospatial service queried by CLTMPR, how suitability and sensitivity scores are calculated, and the Indigenous Data Sovereignty guardrails protecting Tribal heritage.
          </p>
        </div>
      </div>

      <div className="doc-grid">
        <article className="doc-card">
          <h3>Live Public Federal &amp; State GIS Services</h3>
          <ul>
            <li><strong>USGS 3DEP Bare-Earth ImageServer:</strong> Multi-resolution LiDAR elevation, slope degrees, aspect degrees, Multidirectional Hillshade, and 5-ft contours (fallback: USGS EPQS).</li>
            <li><strong>USDA NRCS SSURGO Soil Data Access:</strong> Live SQL intersection via <code>post.rest</code> returning dominant map unit, drainage class, hydric rating, soil order, and flooding frequency.</li>
            <li><strong>USGS National Hydrography Dataset (NHD):</strong> Flowlines within 2 km distinguishing perennial vs. intermittent channels and named rivers/creeks.</li>
            <li><strong>USFWS National Wetlands Inventory (NWI):</strong> Forested (PFO), shrub (PSS), emergent (PEM), and riverine wetlands within 1 km.</li>
            <li><strong>BLM PLSS CadNSDI:</strong> Exact Oklahoma Indian Meridian (Code 17) Section, Township, and Range for pre-filled 1895–1899 GLO Dawes-era plat links.</li>
            <li><strong>U.S. Census TIGERweb:</strong> Live Choctaw Nation OTSA boundary (Layer 7) and county polygons.</li>
            <li><strong>GBIF Botanical Occurrences:</strong> Verified public herbarium and observation records across SE Oklahoma for 10 Choctaw cultural species.</li>
            <li><strong>MRLC NLCD 2021 Land Cover &amp; USDA SDM WMS:</strong> Live map overlays for canopy, wetland, and soil unit boundaries.</li>
            <li><strong>USGS National Map Imagery &amp; Topo / OKMaps.org:</strong> High-resolution base imagery plus deep links to 1930s–1950s Oklahoma historical aerials and QL2 LiDAR archives.</li>
          </ul>
        </article>

        <article className="doc-card">
          <h3>Scoring Models (Default Weights: 40 / 35 / 25)</h3>
          <ul>
            <li>
              <strong>Rivercane &amp; Riparian Flora (0–100, default 40%):</strong> Combines riparian water proximity (25), SSURGO floodplain/alluvial soil regime (25), NWI wetland connectivity (20), 3DEP slope/valley elevation (15), and nearby GBIF cultural flora records (15).
            </li>
            <li>
              <strong>Predictive Cultural Sensitivity (0–100, default 35%):</strong> Models elevated flood-free terrace/bench landforms favored for historic habitation and foraging: perennial water &amp; confluence proximity (30), flood-free gentle slope (25), well-drained loamy/alluvial soils (20), wetland resource ecotone (15), and PLSS archival readiness (10).
            </li>
            <li>
              <strong>Acquisition &amp; Grant Feasibility (0–100, default 25%):</strong> Evaluates on-reservation 25 CFR §151.10 status (30), conservation easement/grant match leverage (25), tract acreage utility (25), and floodplain pricing advantage (20).
            </li>
          </ul>
        </article>
      </div>

      <div className="doc-grid">
        <article className="doc-card">
          <h3>Indigenous Data Sovereignty &amp; Anti-Looting Guardrails</h3>
          <ul>
            <li><strong>CARE Principles Alignment:</strong> Designed for Collective Benefit, Authority to Control, Responsibility, and Ethics. Any transition from public PoC to Tribal operations should be governed under Choctaw Nation data sovereignty protocols.</li>
            <li><strong>Legal Exclusions (ARPA &amp; NHPA §304):</strong> Official archaeological, mound, and burial site coordinates held by the Oklahoma Archaeological Survey (OAS) and Choctaw Nation THPO are legally restricted and are <em>never</em> queried or exposed in this public tool.</li>
            <li><strong>Dual-Use Mitigation:</strong> Predictive sensitivity flags landforms rather than confirmed artifacts. Production deployments should restrict access to authorized Tribal staff via Supabase Auth + Row-Level Security (<code>thpo_restricted</code> tier enforced in Postgres).</li>
          </ul>
        </article>

        <article className="doc-card">
          <h3>Production Deployment &amp; Upgrade Checklist</h3>
          <ol>
            <li><strong>Deploy on Netlify:</strong> Connect <code>srmcno/cltmpr</code> to Netlify. Build command <code>npm run build</code>, publish <code>dist</code>, functions auto-detected in <code>netlify/functions/</code>.</li>
            <li><strong>Connect Supabase PostGIS:</strong> Run <code>supabase/migrations/20261231000000_cltmpr_schema.sql</code> in the Supabase SQL Editor, then set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in Netlify environment variables.</li>
            <li><strong>Add County Assessor Parcels:</strong> Optionally ingest licensed county parcel polygons (Atoka, Pushmataha, McCurtain, Le Flore, etc.) into <code>candidate_parcels</code> for exact willing-seller &amp; tax-delinquency screening.</li>
            <li><strong>Upgrade Rivercane Detection:</strong> Add a batch Python/GDAL pipeline processing leaf-off winter Sentinel-2 NIR composites + raw USGS/OKMaps QL2 LiDAR LAS point clouds (2–6 m mid-story height band) masked to SSURGO floodplains.</li>
          </ol>
        </article>
      </div>
    </div>
  );
}
