export function MethodologyView() {
  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Methodology, Tribal Land Reclamation &amp; Data Sovereignty</h2>
          <p className="page-lead">
            CLTMPR v3 supports Choctaw Nation Tribal Land Reclamation (<em>Chahta Yakni</em>) by uniting 15 live public federal and Oklahoma geospatial APIs, permanent Google Satellite Hybrid default mapping with full GIS overlay parity, Dawes-era PLSS aliquot snapping, 3DEP LiDAR valley transects, and CARE / ARPA / NHPA §304 data sovereignty guardrails.
          </p>
        </div>
      </div>

      <div className="doc-grid">
        <article className="doc-card">
          <h3>15 Live Public Federal &amp; State APIs</h3>
          <ul>
            <li><strong>USGS 3DEP Bare-Earth LiDAR DEM:</strong> Elevation, slope, aspect, Multidirectional Hillshade, Slope Map, 5-ft contours &amp; <strong>600 m Valley Transect Profiles</strong> (EPQS fallback).</li>
            <li><strong>USDA NRCS SSURGO Soils:</strong> Live map unit intersection via <code>post.rest</code> (drainage, hydric rating, taxonomy, flood frequency) + WMS.</li>
            <li><strong>USGS NHD Hydrography:</strong> Flowlines within 2 km distinguishing perennial vs. intermittent channels &amp; named creeks/rivers.</li>
            <li><strong>USFWS NWI Wetlands:</strong> Forested (PFO), shrub (PSS), emergent (PEM), and riverine polygons within 1 km.</li>
            <li><strong>BLM PLSS CadNSDI:</strong> Oklahoma Indian Meridian (Code 17) legal descriptions, <strong>Snap 40-ac Aliquot / 640-ac Section</strong> boundary extraction, &amp; pre-filled 1895–1899 GLO Dawes-era plat links.</li>
            <li><strong>U.S. Census TIGERweb Boundaries:</strong> Live Choctaw Nation OTSA boundary, 10.5-county lookup &amp; 3 Historic Choctaw Districts (<em>Apuckshunnubbee, Pushmataha, Moshulatubbee</em>).</li>
            <li><strong>U.S. Census TIGERweb Roads (v3):</strong> Measures nearest public road distance and flags interior parcels requiring deeded ingress/egress easement review.</li>
            <li><strong>MRLC NLCD 2021 Land Cover (v3):</strong> Classifies forest/wetland/pasture/developed condition to tailor restoration posture.</li>
            <li><strong>MRLC Tree Canopy Cover 2021 (v3):</strong> Live canopy % for under-canopy rivercane interplanting vs. open-land reforestation.</li>
            <li><strong>GBIF Botanical Records:</strong> Single batched southeastern Oklahoma query across <strong>15 culturally significant Choctaw plant taxa</strong>.</li>
            <li><strong>OCC RBDMS Oil/Gas &amp; Orphan Wells:</strong> Screens ~1 km envelope for active, inactive, plugged, and orphan wells during Phase I ESA.</li>
            <li><strong>EPA FRS / Brownfields (v3):</strong> Detects Superfund, brownfield, and enforcement records within 1.5 km and matches CERCLA §128(a) funds.</li>
            <li><strong>FEMA NFHL Flood Hazard Zones:</strong> Official floodway &amp; SFHA (<code>AE</code>/<code>A</code>/<code>X</code>) lookup for NRCS WRE easement leverage.</li>
            <li><strong>USGS PAD-US Protected Corridors:</strong> Detects adjacent National Forests, WMAs, State Parks &amp; USACE lands for JSO 3403 co-stewardship.</li>
            <li><strong>EPA ATTAINS 303(d) &amp; USFWS Critical Habitat (v3):</strong> Identifies impaired waters &amp; ESA critical habitat ≤5 km (e.g., Leopard darter) to strengthen EPA 319 &amp; USFWS TWG grants.</li>
          </ul>
        </article>

        <article className="doc-card">
          <h3>Google Satellite Hybrid Default &amp; Full GIS Parity</h3>
          <ul>
            <li><strong>Google Maps Satellite Hybrid (Permanent Default):</strong> Active by default whenever <code>VITE_GOOGLE_MAPS_API_KEY</code> is configured, with full <code>ImageMapType</code> overlay parity (3DEP Hillshade, Slope, Contours, USA Historical Topo, NLCD, SSURGO, NWI, NHD, PLSS), OTSA &amp; Historic Districts vectors, clickable saved parcel polygons, Snap PLSS, Draw Tract, Transect, and GBIF markers. Never auto-switches away from Google.</li>
            <li><strong>Esri Clarity &amp; NAIP / Swipe Mode (Explicit Toggle):</strong> Click <strong>Esri</strong> or <strong>NAIP / Swipe</strong> in the toolbar to compare <strong>USGS NAIP Plus Color-Infrared / Live NDVI</strong> or <strong>Esri Wayback Winter Leaf-Off (Feb 2026)</strong> vs. <strong>Summer Leaf-On (Aug 2026)</strong> vs. <strong>Feb 2014</strong>.</li>
            <li><strong>Tribal Land Reclamation Framing:</strong> Targets healing Dawes/Curtis Act allotment checkerboard fragmentation through willing-seller Fee-to-Trust acquisitions (streamlined 2024 <strong>25 CFR §151.10</strong> on-reservation rules), <strong>Joint Secretarial Order 3403</strong> co-stewardship, and federal grant-stack leverage (NRCS WRE, EQIP, EPA 319, EPA Brownfields, USFWS TWG, NPS HPF).</li>
            <li><strong>Google Maps Compliance:</strong> Uses <code>@vis.gl/react-google-maps</code>. Demo key info: <a href="https://mapsplatform.google.com/maps-demo-key?utm_campaign=gmp_git_agentskills_v1" target="_blank" rel="noreferrer">Google Maps Demo Key</a>. Production keys should be referrer-restricted via <a href="https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys" target="_blank" rel="noreferrer">Google Cloud API Key Restrictions</a>.</li>
          </ul>
        </article>
      </div>

      <div className="doc-grid">
        <article className="doc-card">
          <h3>Data Sovereignty, CARE &amp; Export Redaction</h3>
          <ul>
            <li><strong>CARE Principles &amp; Local Contexts (TK / BC):</strong> Supports Traditional Knowledge &amp; Biocultural provenance labels alongside Choctaw place-name context.</li>
            <li><strong>External Redacted Exports:</strong> Switching Pipeline exports (GPX, KML, GeoJSON, CSV) to <strong>External Redacted (ARPA / TK-CS)</strong> excludes <code>thpo_restricted</code> tracts and generalizes <code>tk-cs</code>, <code>internal_acquisition</code>, and high-cultural-sensitivity (CS ≥ 75) coordinates to 2 decimal places while stripping parcel rings and oral history notes.</li>
            <li><strong>Deep-Link Protection:</strong> Map coordinate Share Links are disabled automatically when a screened site scores Cultural Sensitivity ≥ 85.</li>
            <li><strong>ARPA &amp; NHPA §304 Guardrails:</strong> Official archaeological/burial coordinates (OAS / Choctaw THPO) are legally restricted and excluded. Supabase RLS isolates <code>thpo_restricted</code> records strictly to authorized roles.</li>
          </ul>
        </article>

        <article className="doc-card">
          <h3>Field Readiness, Offline PWA &amp; Architecture</h3>
          <ol>
            <li><strong>Installable Offline Field PWA:</strong> Caches app shell and the Choctaw Nation OTSA boundary via Service Worker (<code>sw.js</code>) for rural field connectivity without violating cross-origin tile ToS.</li>
            <li><strong>Multi-Format Batch Import:</strong> Load county parcels or GPS walkover tracks from <code>.geojson</code>, <code>.json</code>, <code>.kml</code>, <code>.gpx</code>, or <code>.csv</code> directly in the Map or Pipeline tabs and batch-screen live.</li>
            <li><strong>Executive Print Packet:</strong> Each Parcel Dossier compiles a dedicated 25 CFR Part 151 screening packet with 4-Panel imagery, grant-stack capital estimate, 15-source risk summary, and THPO sign-off lines.</li>
            <li><strong>Resilient Serverless Engine:</strong> Netlify Functions include fast retry with jitter and a 5-minute LRU cache across all 15 upstream APIs.</li>
          </ol>
        </article>
      </div>
    </div>
  );
}
