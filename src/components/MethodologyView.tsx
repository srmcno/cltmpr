import { Sources } from './Regional.tsx';
export function MethodologyView(){
 return <div className="page-container">
  <div className="page-header"><div><div className="eyebrow">Field guide</div><h2>From a map to a field visit</h2><p className="page-lead">Use public locations only. Consult authorized Tribal staff for land status and cultural review.</p></div></div>
  <div className="doc-grid">
   <article className="doc-card"><h3>1 · Find a starting point</h3>
    <p>In Counties, choose a county and search the historical mine area index or browse water samples. Screen a boundary or station to inspect that public reference point. It is not an acquisition candidate by itself.</p>
    <p>On Map, enter latitude and longitude in decimal degrees, or search for a county or county seat. Select a point, draw a tract, or use a nominal 40 or 640 acre PLSS division. Verify surveyed boundaries and legal descriptions independently.</p>
   </article>
   <article className="doc-card"><h3>2 · Examine the evidence</h3>
    <p>Overview shows a weighted planning score for rivercane, modeled cultural sensitivity and feasibility. Weights are adjustable. A high score can indicate a need for review. It cannot confirm a cultural site, vegetation, funding or readiness to acquire.</p>
    <p>Nearby shows the HUC12 subwatershed, mine geography and nearby water measurements. Compare conditions in Habitat. Research has historical and county links. Sources shows errors and missing coverage. Treat any incomplete result as provisional.</p>
   </article>
   <article className="doc-card"><h3>3 · Verify in the field</h3>
    <p>Use Map layers to compare terrain, recent vegetation, wetlands and historical imagery. A transect estimates changes in elevation. Gauge readings describe that station at the stated time. They cannot establish safe access.</p>
    <p>Choose Save tract to record your next action and date. Open Tracts for follow-ups, comparisons, imports and field kits. Prices are optional. Cost scenarios are illustrations only. Obtain permission before a visit.</p>
   </article>
   <article className="doc-card"><h3>4 · Protect sensitive information</h3>
    <p>This public app sends locations to mapping and screening providers. Never enter confidential locations, personal details, restricted site information or internal records. Data-use labels are reminders, not access controls.</p>
    <p>Saved work stays in this browser in on-device mode. External redaction excludes restricted tracts and generalizes sensitive ones. Review exports before sharing. Internal Exact includes precise locations. Cache coverage varies, so export before losing connectivity.</p>
   </article>
  </div>
  <Sources/>
 </div>
}
