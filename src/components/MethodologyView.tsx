export function MethodologyView() {
  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Methodology, Satellite Imagery &amp; Data Sovereignty</h2>
          <p className="page-lead">
            CLTMPR v2 combines 11 live public federal and Oklahoma geospatial APIs, sub-meter satellite &amp; spectral imagery, open-source archaeological visualization workflows, and Indigenous Data Sovereignty governance patterns.
          </p>
        </div>
      </div>

      <div className="doc-grid">
        <article className="doc-card">
          <h3>11 Live Public Federal &amp; State APIs</h3>
          <ul>
            <li><strong>USGS 3DEP Bare-Earth LiDAR DEM:</strong> Elevation, slope, aspect, Multidirectional Hillshade, Slope Map, and 5-ft contours (EPQS fallback).</li>
            <li><strong>USDA NRCS SSURGO Soils:</strong> Live map unit intersection via <code>post.rest</code> (drainage, hydric rating, taxonomy, flood frequency) + WMS.</li>
            <li><strong>USGS NHD Hydrography:</strong> Flowlines within 2 km distinguishing perennial vs. intermittent channels &amp; named creeks/rivers.</li>
            <li><strong>USFWS NWI Wetlands:</strong> Forested (PFO), shrub (PSS), emergent (PEM), and riverine polygons within 1 km.</li>
            <li><strong>BLM PLSS CadNSDI:</strong> Oklahoma Indian Meridian (Code 17) legal descriptions + pre-filled 1895–1899 GLO Dawes-era plat links.</li>
            <li><strong>U.S. Census TIGERweb:</strong> Live Choctaw Nation OTSA boundary and 10.5-county lookup.</li>
            <li><strong>GBIF Botanical Records:</strong> Verified southeastern Oklahoma occurrences across 10 culturally significant Choctaw plant taxa.</li>
            <li><strong>OCC RBDMS Oil/Gas &amp; Orphan Wells (v2):</strong> Screens ~1 km envelope for active, inactive, plugged, and orphan wells during Phase I ESA.</li>
            <li><strong>FEMA NFHL Flood Hazard Zones (v2):</strong> Official floodway &amp; SFHA (<code>AE</code>/<code>A</code>/<code>X</code>) lookup.</li>
            <li><strong>USGS PAD-US Protected Corridors (v2):</strong> Detects adjacent National Forests, WMAs, State Parks &amp; USACE lands (excluding OTSA self-match).</li>
            <li><strong>EPA ATTAINS 303(d) Impaired Waters (v2):</strong> Identifies impaired waterways ≤5 km to boost EPA 319 rivercane buffer grant competitiveness.</li>
          </ul>
        </article>

        <article className="doc-card">
          <h3>Satellite, Spectral &amp; Google Maps Engines</h3>
          <ul>
            <li><strong>Esri World Imagery Clarity (Default):</strong> Sharp sub-meter satellite photography (up to zoom 19) paired with Esri Hybrid Reference Labels (zero API key required).</li>
            <li><strong>USGS NAIP Plus (0.6m Aerial &amp; Spectral):</strong> Natural Color, <strong>Color-Infrared (FalseColorComposite)</strong> where vigorous vegetation glows red, and <strong>Live NDVI</strong>.</li>
            <li><strong>Esri Wayback Time Machine:</strong> Compares <strong>Winter Leaf-Off</strong> (Feb/Dec 2026) vs. <strong>Summer Leaf-On</strong> (Aug 2026) vs. <strong>Historical Leaf-Off</strong> (Feb 2014) to spot evergreen rivercane under bare hardwood canopy.</li>
            <li><strong>Google Maps Hybrid/Satellite (Optional, ToS-Compliant):</strong> Powered by <code>@vis.gl/react-google-maps</code> when <code>VITE_GOOGLE_MAPS_API_KEY</code> is set. Free prototyping key: <a href="https://mapsplatform.google.com/maps-demo-key?utm_campaign=gmp_git_agentskills_v1" target="_blank" rel="noreferrer">Google Maps Demo Key</a>. Production usage may incur Google Cloud billing costs; restrict keys by HTTP referrer via <a href="https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys" target="_blank" rel="noreferrer">Google Cloud API Key Restrictions</a>.</li>
          </ul>
        </article>
      </div>

      <div className="doc-grid">
        <article className="doc-card">
          <h3>Open-Source Inspiration &amp; Governance</h3>
          <ul>
            <li><strong>RVT &amp; lidar-relief-qgis-plugin:</strong> Inspired the 4-Panel Contact Sheet (Satellite | NAIP CIR | 3DEP Hillshade | Slope) and Swipe Compare slider for multi-angle micro-topography interpretation.</li>
            <li><strong>Local Contexts (TK / BC Labels):</strong> Supports tagging parcels with Traditional Knowledge &amp; Biocultural provenance labels alongside Choctaw place-name context.</li>
            <li><strong>lidar2map &amp; CoMapeo Offline Pattern:</strong> One-click GPX 1.1 &amp; KML 2.2 Field Walkover Kits for Garmin, Gaia GPS, OsmAnd, and QField in zero-signal rural territories.</li>
            <li><strong>ARPA &amp; NHPA §304 Guardrails:</strong> Official archaeological/burial coordinates (OAS / Choctaw THPO) are legally restricted and excluded. Supabase RLS isolates <code>thpo_restricted</code> records strictly to authorized roles.</li>
          </ul>
        </article>

        <article className="doc-card">
          <h3>Deployment &amp; Upgrade Checklist</h3>
          <ol>
            <li><strong>Netlify Deploy:</strong> Connect <code>srmcno/cltmpr</code> — build <code>npm run build</code>, publish <code>dist</code>, functions in <code>netlify/functions/</code>.</li>
            <li><strong>Supabase PostGIS:</strong> Apply <code>20261231000000_cltmpr_schema.sql</code> and <code>20261231010000_cltmpr_v2_tk_labels.sql</code>, then set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.</li>
            <li><strong>Optional Google Maps Satellite:</strong> Set <code>VITE_GOOGLE_MAPS_API_KEY</code> (Demo Key or restricted GCP key with Maps JavaScript API enabled) and click <strong>Google</strong> in the Map toolbar.</li>
            <li><strong>Next Level:</strong> Ingest County Assessor parcel shapefiles and run batch Python/GDAL leaf-off Sentinel-2 + raw QL2 LiDAR LAS classification across the Kiamichi/Little River basins.</li>
          </ol>
        </article>
      </div>
    </div>
  );
}
