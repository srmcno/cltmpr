import { CHOCTAW_CULTURAL_SPECIES, LANDMARK_PRESETS } from '@shared/choctawData.ts';
import { computeCompositeScore, scoreToTier } from '@shared/scoring.ts';
import type {
  ElevationTransectResult,
  LandmarkPreset,
  ParcelScreeningResult,
  ScoreBreakdown,
  ScoreWeights,
  ScreeningResult,
} from '@shared/types.ts';
import { ElevationProfileCard } from './ElevationProfileCard.tsx';
import {
  AlertTriangle,
  BookmarkPlus,
  ExternalLink,
  Eye,
  Grid2x2,
  Layers,
  MapPin,
  Mountain,
  Route,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  ChevronRight, Compass, ArrowLeft, X,
  Sprout,
  Trees,
  Waves,
} from 'lucide-react';
import { BriefButton } from './BriefButton.tsx';
import { useState } from 'react';
import { AtlasEntry, SiteContext, Sources } from './Regional.tsx';
import type { RegionState } from '../lib/region.ts';
import type { CandidateParcel } from '@shared/types.ts';

interface InspectorPanelProps {
  region:RegionState;
  saved?:CandidateParcel;
  onAtlas:(id?:string)=>void;
  onClear:()=>void;
  onShowMap:()=>void;
  result: ScreeningResult | ParcelScreeningResult | null;
  loading: boolean;
  loadingLabel: string;
  error: string | null;
  weights: ScoreWeights;
  onWeightsChange: (w: ScoreWeights) => void;
  onSaveParcel: (result: ScreeningResult | ParcelScreeningResult) => void;
  onSelectLandmark: (lm: LandmarkPreset) => void;
  onSwitchToLidar: () => void;
  onOpenContactSheet: () => void;
  onHighlightSpecies: (scientificName: string) => void;
  transectProfile: ElevationTransectResult | null;
  transectLoading: boolean;
  onClearTransect: () => void;
  onRunQuickTransect: () => void;
  onSnapAliquotAtCurrent: () => void;
  onCopyShareLink: () => void;
}

const SPECIES_BY_ID = new Map(CHOCTAW_CULTURAL_SPECIES.map((sp) => [sp.id, sp]));

function isParcelResult(r: ScreeningResult | ParcelScreeningResult): r is ParcelScreeningResult {
  return 'polygon' in r && 'acreage' in r && r.acreage > 0;
}

function tierBadgeClass(tier: ScoreBreakdown['tier']): string {
  switch (tier) {
    case 'Very High':
      return 'badge badge-ok';
    case 'High':
      return 'badge badge-forest';
    case 'Moderate':
      return 'badge badge-warn';
    default:
      return 'badge badge-neutral';
  }
}

function RadialScoreGauge({ score, tier }: { score: number; tier: string }) {
  const r = 32;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.max(0, Math.min(100, score)) / 100) * circ;
  const strokeColor = score >= 80 ? 'var(--status-ok)' : score >= 60 ? 'var(--accent-forest)' : score >= 40 ? 'var(--accent-earth)' : 'var(--ink-muted)';
  return (
    <div className="radial-gauge" aria-label={`Composite priority score ${score} out of 100 (${tier})`}>
      <svg viewBox="0 0 78 78" aria-hidden="true">
        <circle cx="39" cy="39" r={r} fill="none" stroke="var(--bg-surface-muted)" strokeWidth="7" />
        <circle
          cx="39"
          cy="39"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="radial-gauge-label">
        <span className="radial-gauge-num">{score}</span>
        <span className="radial-gauge-tier">{tier}</span>
      </div>
    </div>
  );
}

function ScoreFactorCard({ title, breakdown, accentColor }: { title: string; breakdown: ScoreBreakdown; accentColor: string }) {
  return (
    <details className="panel-box">
      <summary
        style={{
          cursor: 'pointer',
          listStyle: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontWeight: 700,
          fontSize: 13,
        }}
      >
        <span>{title}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="mono" style={{ color: accentColor, fontWeight: 700 }}>
            {breakdown.score}/100
          </span>
          <span className={tierBadgeClass(breakdown.tier)}>{breakdown.tier}</span>
        </span>
      </summary>
      <div className="factor-list" style={{ marginTop: 10 }}>
        {breakdown.factors.map((f) => (
          <div key={f.id} className="factor-item">
            <div className="factor-head">
              <span>{f.label}</span>
              <span className="mono">
                {f.points}/{f.maxPoints}
              </span>
            </div>
            <p className="factor-note">{f.rationale}</p>
          </div>
        ))}
      </div>
    </details>
  );
}

export function InspectorPanel({
  region, saved, onAtlas, onClear, onShowMap,
  result,
  loading,
  loadingLabel,
  error,
  weights,
  onWeightsChange,
  onSaveParcel,
  onSelectLandmark,
  onSwitchToLidar,
  onOpenContactSheet,
  onHighlightSpecies,
  transectProfile,
  transectLoading,
  onClearTransect,
  onRunQuickTransect,
  onSnapAliquotAtCurrent,
  onCopyShareLink,
}: InspectorPanelProps) {
  const [panel,setPanel]=useState('Overview');
  const [showWeights, setShowWeights] = useState(false);

  if (loading) {
    return (
      <aside className="inspector-pane" aria-label="Screening Inspector">
        <div className="loading-box">
          <h3>Checking location and site conditions</h3>
          <button className="btn" onClick={onClear}>Cancel</button>
          <p style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>{loadingLabel}</p>
          <progress aria-label="Screening progress" />
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--ink-muted)' }}>
            <li>USGS 3DEP Bare-Earth Elevation, Slope &amp; Valley Transect</li>
            <li>USDA NRCS SSURGO Soils &amp; USGS NHD Streams</li>
            <li>USFWS NWI Wetlands, Critical Habitat &amp; FEMA NFHL</li>
            <li>BLM PLSS 40-ac Dawes Aliquot &amp; Census TIGERweb Roads</li>
            <li>OCC RBDMS Oil/Gas &amp; EPA FRS / Brownfields (Phase I ESA)</li>
            <li>MRLC NLCD 2021 + Tree Canopy, PAD-US, EPA 303(d) &amp; GBIF</li>
          </ul>
        </div>
      </aside>
    );
  }

  if (error) {
    return (
      <aside className="inspector-pane" aria-label="Screening Inspector">
        <div className="inspector-empty">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--status-err)', fontWeight: 700 }} role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <span>Screening unavailable</span><button className="btn" onClick={onClear}>Start over</button>
          </div>
          <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{error}</p>
          <div className="sample-chip-grid">
            {LANDMARK_PRESETS.slice(0, 4).map((lm) => (
              <button key={lm.id} type="button" className="landmark-card-btn" onClick={() => onSelectLandmark(lm)}>
                <div className="landmark-card-top">
                  <span>{lm.name}</span>
                  <span className="badge badge-neutral">{lm.county}</span>
                </div>
                <span className="landmark-card-sub">{lm.summary}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  if(!result)return <aside className="inspector-pane" aria-label="Start a site review">
    <div className="start">
      <div className="eyebrow"><Compass size={16}/>Choctaw Nation · Southeast Oklahoma</div>
      <h2>Where should we look?</h2>
      <p>Pick a point on the map, draw a tract or choose a river corridor. Review the evidence before adding a candidate.</p>
      <button className="btn btn-primary mobile-map" onClick={onShowMap}>Choose a point on the map</button>
      {transectProfile&&<ElevationProfileCard profile={transectProfile} onClear={onClearTransect}/>}
      <AtlasEntry state={region} open={()=>onAtlas()}/>
      <h3>Start with a corridor</h3>
      <div className="routes">{LANDMARK_PRESETS.map((lm,i)=><button key={lm.id} title={lm.summary} onClick={()=>onSelectLandmark(lm)}>
        <span className="route-id">{String(i+1).padStart(2,'0')}</span>
        <span>{lm.name}<small>{lm.county} County</small></span><ChevronRight size={16}/></button>)}</div>
      <p className="fine">Use public locations only. Screening sends coordinates to map services. Keep restricted records in approved Tribal systems. Saved work stays in this browser unless signed in to configured storage.</p>
    </div>
  </aside>;

  const liveComposite = computeCompositeScore(
    result.rivercaneBreakdown.score,
    result.culturalBreakdown.score,
    result.feasibilityBreakdown.score,
    weights,
  );
  const compositeTier = scoreToTier(liveComposite);
  const parcelInfo = isParcelResult(result) ? result : null;
  const totalWeight = Math.max(1, weights.rivercane + weights.cultural + weights.feasibility);
  const highCulturalSensitivity = result.culturalBreakdown.score >= 75 || Boolean(saved&&(saved.sensitivityTier!=='public_poc'||saved.localContextLabels?.includes('tk-cs')));
  const unavailable=(id:string)=>{const s=result.dataSources.find(x=>x.id===id);return !s||s.status==='error'||(s.status==='empty'&&['fema-nfhl','mrlc-nlcd'].includes(id))};
  const incomplete=result.dataSources.filter(x=>unavailable(x.id)||x.status==='fallback');
  const section=(name:string)=>{setPanel(name);document.querySelector('.inspector-pane')?.scrollTo({top:0});if(matchMedia('(max-width: 960px)').matches)window.scrollTo(0,0)};
  const hasHistoricDistrict =
    result.historicDistrict && result.historicDistrict.district !== 'Outside Choctaw Districts';

  return (
    <aside className="inspector-pane" aria-label="Screening Inspector">
      <div className="review-nav">
        <div className="review-title"><button onClick={onClear}><ArrowLeft size={15}/>New site</button><b>{saved?.name??(parcelInfo?'Tract review':'Point review')}</b><button aria-label="Close results" onClick={onClear}><X size={17}/></button></div>
        <div className="series-nav">{['Overview','Nearby','Habitat','Research','Sources'].map(name=><button key={name} aria-pressed={panel===name} onClick={()=>section(name)}>{name}</button>)}</div>
      </div>
      <div className="inspector-inner">
        {panel==='Nearby'&&<SiteContext state={region} result={result} open={onAtlas}/>}
        {panel==='Overview'&&<>
        <button className={'coverage '+(incomplete.length?'limited':'')} onClick={()=>section('Sources')}>
          {incomplete.length?incomplete.length+(incomplete.length===1?' source needs review':' sources need review')+' · provisional score':'Review all '+result.dataSources.length+' source checks'} <ChevronRight size={15}/>
        </button>
        {/* Hero Score Card with Radial Gauge */}
        <section className="score-hero" aria-label="Composite screening score">
          <div className="score-hero-top">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginBottom: 4 }}>
                <span className={result.boundary.inChoctawReservation ? 'badge badge-forest' : 'badge badge-warn'}>
                  {unavailable('census-tiger')?'Area unverified':result.boundary.inChoctawReservation ? 'Choctaw OTSA' : 'Outside Choctaw OTSA'}
                </span>
                {hasHistoricDistrict && (
                  <span className="badge badge-earth" title={result.historicDistrict!.capitalNote}>
                    {result.historicDistrict!.district} District
                  </span>
                )}
                {parcelInfo && <span className="badge badge-river">{parcelInfo.acreage.toFixed(1)} ac</span>}
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                {result.boundary.countyName ? `${result.boundary.countyName} County, OK` : 'Southeastern Oklahoma'}
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                {result.coordinates.lat.toFixed(5)}°N, {Math.abs(result.coordinates.lon).toFixed(5)}°W
              </div>
              {result.plss.legalDescription && (
                <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 2 }}>
                  {result.plss.legalDescription}
                </div>
              )}
            </div>
            <RadialScoreGauge score={liveComposite} tier={compositeTier} />
          </div>

          <div className="score-sub-grid">
            <div className="score-mini">
              <div className="score-mini-label">Rivercane</div>
              <div className="score-mini-val" style={{ color: 'var(--accent-forest)' }}>{result.rivercaneBreakdown.score}</div>
              <div className="score-bar-track">
                <div className="score-bar-fill" style={{ width: `${result.rivercaneBreakdown.score}%`, background: 'var(--accent-forest)' }} />
              </div>
            </div>
            <div className="score-mini">
              <div className="score-mini-label">Cultural</div>
              <div className="score-mini-val" style={{ color: 'var(--accent-earth)' }}>{result.culturalBreakdown.score}</div>
              <div className="score-bar-track">
                <div className="score-bar-fill" style={{ width: `${result.culturalBreakdown.score}%`, background: 'var(--accent-earth)' }} />
              </div>
            </div>
            <div className="score-mini">
              <div className="score-mini-label">Feasibility</div>
              <div className="score-mini-val" style={{ color: 'var(--accent-river)' }}>{result.feasibilityBreakdown.score}</div>
              <div className="score-bar-track">
                <div className="score-bar-fill" style={{ width: `${result.feasibilityBreakdown.score}%`, background: 'var(--accent-river)' }} />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onSaveParcel(result)}>
              <BookmarkPlus size={14} aria-hidden="true" />
              <span>{saved?'Open tract':'Save tract'}</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onSnapAliquotAtCurrent} title="Snap and multi-point screen exact 40-ac Dawes-era PLSS aliquot">
              <Grid2x2 size={14} aria-hidden="true" />
              <span>Snap 40ac</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={transectLoading}
              onClick={onRunQuickTransect}
              title="Sample a 600 m bare-earth USGS 3DEP LiDAR elevation profile centered on this site"
            >
              <Mountain size={14} aria-hidden="true" />
              <span>{transectLoading ? 'Sampling…' : '600m Transect'}</span>
            </button>
            <BriefButton result={result} parcel={saved} score={liveComposite}/>
            <button type="button" className="btn btn-earth btn-sm" onClick={onOpenContactSheet}>
              <Eye size={14} aria-hidden="true" />
              <span>4-Panel Sheet</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onSwitchToLidar}>
              <Layers size={14} aria-hidden="true" />
              <span>LiDAR</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={highCulturalSensitivity}
              onClick={onCopyShareLink}
              title={
                highCulturalSensitivity
                  ? 'Sharing disabled for a sensitive or internal review.'
                  : 'Copy deep link to this map coordinate'
              }
            >
              <Share2 size={13} aria-hidden="true" />
              <span>Share Link</span>
            </button>
            <button type="button" className="btn btn-sm" aria-expanded={showWeights} onClick={() => setShowWeights((v) => !v)}>
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>Weights</span>
            </button>
          </div>

          {showWeights && (
            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginBottom: 4 }}>
                Adjust priority weights (updates radial score live):
              </div>
              {([['rivercane', 'Rivercane/Flora'], ['cultural', 'Cultural Site'], ['feasibility', 'Feasibility']] as const).map(([key, label]) => (
                <div key={key} className="weight-row">
                  <label htmlFor={`weight-${key}`}>{label}</label>
                  <input id={`weight-${key}`} type="range" min={0} max={100} value={weights[key]} onChange={(e) => onWeightsChange({ ...weights, [key]: Number(e.target.value) })} />
                  <span className="mono" style={{ textAlign: 'right' }}>{Math.round((weights[key] / totalWeight) * 100)}%</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {transectProfile && <ElevationProfileCard profile={transectProfile} onClear={onClearTransect} />}

        <button className="near-link" onClick={()=>section('Nearby')}><Waves size={19}/><span>{result.watershed?.name??'Regional evidence'}<small>Mine areas, water samples, gauges & drought</small></span><ChevronRight size={16}/></button>
        {result.landCover?.nlcdCode===11&&<div className="coverage limited">The land-cover pixel is open water. Check the bank location before ranking habitat.</div>}
        {/* Spatial Action Playbook */}
        {result.playbook && (
          <section className={`playbook-card ${result.playbook.riskAlert ? 'playbook-alert' : ''}`} aria-label="Recommended acquisition playbook">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700, color: result.playbook.riskAlert ? 'var(--status-err)' : 'var(--accent-forest)' }}>
                Tribal Reclamation Action Playbook
              </span>
              {result.playbook.riskAlert && <span className="badge badge-err">ESA Alert</span>}
            </div>
            <div className="playbook-title">{result.playbook.primaryStrategy}</div>
            <p style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{result.playbook.summary}</p>
            <ol style={{ margin: '2px 0 0', paddingLeft: 18, fontSize: 11.5, color: 'var(--ink-primary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {result.playbook.recommendedSteps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </section>
        )}

        {/* v3 8-Tile Risk, Access, Habitat & Corridor Intelligence Strip */}
        <section className="risk-grid" aria-label="Environmental liability, access, and corridor intelligence">
          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>OCC Wells (1 km)</span>
              <ShieldAlert size={13} aria-hidden="true" />
            </div>
            {unavailable('occ-wells')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700 }}>
              <span className={result.environmentalRisk?.riskLevel === 'High' ? 'badge badge-err' : result.environmentalRisk?.riskLevel === 'Moderate' ? 'badge badge-warn' : 'badge badge-ok'}>
                {result.environmentalRisk?.riskLevel==='Clear'?'No records':result.environmentalRisk?.riskLevel??'Unknown'}
              </span>{' '}
              <span className="mono">{result.environmentalRisk?.wellsWithin1km ?? 0} well(s)</span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.environmentalRisk?.orphanWells ?? 0} orphan · {result.environmentalRisk?.activeWells ?? 0} active · {result.environmentalRisk?.pluggedWells ?? 0} plugged
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>FEMA Flood Zone</span>
              <Waves size={13} aria-hidden="true" />
            </div>
            {unavailable('fema-nfhl')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700 }}>
              <span className={result.femaFlood?.isSpecialFloodHazardArea ? 'badge badge-river' : 'badge badge-neutral'}>
                {result.femaFlood?.zone ?? 'Unknown'}
              </span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.femaFlood?.summary}
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>PAD-US Corridors</span>
              <Trees size={13} aria-hidden="true" />
            </div>
            {unavailable('usgs-padus')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700 }}>
              {(result.protectedCorridor?.adjacentUnitsCount ?? 0) > 0
                ? `${result.protectedCorridor.adjacentUnitsCount} adjacent`
                : 'Standalone'}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.protectedCorridor?.nearestUnitName ?? 'No public/protected unit ≤3 km'}
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>EPA assessed waters</span>
              <Waves size={13} aria-hidden="true" />
            </div>
            {unavailable('epa-attains')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700 }}>
              <span className={result.impairedWaters?.hasImpairedWaterWithin5km ? 'badge badge-warn' : 'badge badge-ok'}>
                {result.impairedWaters?.hasImpairedWaterWithin5km ? 'Impaired ≤5 km' : 'No flag returned'}
              </span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.impairedWaters?.hasImpairedWaterWithin5km ? 'Check listed causes' : 'Confirm coverage in ATTAINS'}
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>NLCD &amp; Canopy</span>
              <Sprout size={13} aria-hidden="true" />
            </div>
            {unavailable('mrlc-nlcd')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700, fontSize: 12 }}>
              {result.landCover?.nlcdClass ?? 'N/A'}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.landCover?.treeCanopyPct !== null && result.landCover?.treeCanopyPct !== undefined
                ? `${result.landCover.treeCanopyPct}% canopy · `
                : ''}
              {result.landCover?.restorationPosture ?? 'Unavailable'}
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>Mapped local road</span>
              <Route size={13} aria-hidden="true" />
            </div>
            {unavailable('tiger-roads')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700, fontSize: 12 }}>
              <span
                className={
                  result.roadAccess?.accessClass === 'Direct Frontage'
                    ? 'badge badge-ok'
                    : result.roadAccess?.accessClass === 'Near Road'
                      ? 'badge badge-river'
                      : 'badge badge-warn'
                }
              >
                {result.roadAccess?.accessClass==='Direct Frontage'?'Road nearby':result.roadAccess?.accessClass??'N/A'}
              </span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.roadAccess?.nearestRoadDistanceM !== null && result.roadAccess?.nearestRoadDistanceM !== undefined
                ? `${result.roadAccess.nearestRoadDistanceM} m · ${result.roadAccess.nearestRoadName ?? 'Unnamed road'}`
                : 'No mapped road ≤1.5 km'}
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>EPA FRS / Brownfields</span>
              <ShieldAlert size={13} aria-hidden="true" />
            </div>
            {unavailable('epa-frs')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700 }}>
              <span
                className={
                  (result.epaFacilities?.brownfieldOrSuperfundCount ?? 0) > 0
                    ? 'badge badge-err'
                    : (result.epaFacilities?.enforcementCount ?? 0) > 0
                      ? 'badge badge-warn'
                      : 'badge badge-ok'
                }
              >
                {(result.epaFacilities?.brownfieldOrSuperfundCount ?? 0) > 0 ? 'Brownfield/SF' : 'No cleanup flag'}
              </span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.epaFacilities?.facilitiesWithin1500m ?? 0} facility · {result.epaFacilities?.enforcementCount ?? 0} enforcement ≤1.5 km
            </div></>}
          </div>

          <div className="risk-tile">
            <div className="risk-tile-head">
              <span>USFWS Critical Habitat</span>
              <Trees size={13} aria-hidden="true" />
            </div>
            {unavailable('usfws-ch')?<strong className="unknown">Unverified · check source</strong>:<>            <div style={{ fontWeight: 700 }}>
              <span className={result.criticalHabitat?.hasCriticalHabitatWithin5km ? 'badge badge-earth' : 'badge badge-neutral'}>
                {result.criticalHabitat?.hasCriticalHabitatWithin5km ? 'Designated ≤5 km' : 'None ≤5 km'}
              </span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {result.criticalHabitat?.hasCriticalHabitatWithin5km
                ? result.criticalHabitat.habitats.map((h) => h.commonName).slice(0, 2).join(', ')
                : 'No ESA critical habitat ≤5 km'}
            </div></>}
          </div>
        </section>

        <p className="fine">Approximate screening buffers and full feature areas. Road proximity does not establish access. Confirm title, flood risk and cultural review separately.</p>
        </>}
        {panel==='Habitat'&&<>
        {/* Parcel Multi-Point Summary */}
        {parcelInfo && (
          <section className="panel-box" aria-label="Tract sampling variability">
            <div className="panel-box-title">
              <span>Multi-Point Tract Analysis</span>
              <span className="badge badge-river">{parcelInfo.sampleCount} samples</span>
            </div>
            <p style={{ fontSize: 12, color: 'var(--ink-secondary)', marginBottom: 8 }}>{parcelInfo.variabilityNote}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {parcelInfo.samples.map((s) => (
                <div key={s.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, background: 'var(--bg-canvas)', padding: '5px 8px', borderRadius: 5 }}>
                  <span>
                    <strong>{s.label}</strong> · {s.slopeDeg !== null ? `${s.slopeDeg.toFixed(1)}°` : '—'} · {s.floodFrequency ?? 'No flood data'}
                  </span>
                  <span className="mono">
                    RC {s.rivercaneScore} / CS {s.culturalScore}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="regional-box">
          <h3>Soil & erosion planning</h3>
          <p>NRCS map unit {result.soil.mukey??'unavailable'} · dominant component {result.soil.componentName??'unverified'}</p>
          {Object.entries({'Farmland class':result.soil.farmland,'Hydrologic group':result.soil.hydrologicGroup,'Typical slope (%)':result.soil.componentSlopePct,'Nonirrigated capability':result.soil.capability,'Soil loss tolerance (T)':result.soil.soilLossTolerance,'Minimum water table (cm)':result.soil.waterTableDepthCm}).map(([label,v])=><div key={label} className="pair">{label}<strong>{v??'—'}</strong></div>)}
          <p>Check actual drainage, surface compaction and exposed soil before selecting a restoration treatment.</p>
        </section>
        {/* Raw Federal Telemetry */}
        <section className="panel-box" aria-label="Site telemetry">
          <div className="panel-box-title">
            <span>Federal Site Telemetry</span>
            <MapPin size={14} aria-hidden="true" />
          </div>
          <div className="telemetry-grid">
            <div className="telemetry-cell">
              <div className="telemetry-key">Elevation (3DEP)</div>
              <div className="telemetry-val mono">
                {result.terrain.elevationM !== null ? `${result.terrain.elevationM.toFixed(1)} m (${Math.round(result.terrain.elevationFt ?? 0)} ft)` : 'Unavailable'}
              </div>
            </div>
            <div className="telemetry-cell">
              <div className="telemetry-key">Slope &amp; Aspect</div>
              <div className="telemetry-val mono">
                {result.terrain.slopeDeg !== null ? `${result.terrain.slopeDeg.toFixed(1)}° · ${result.terrain.aspectCardinal ?? '—'}` : 'Unavailable'}
              </div>
            </div>
            <div className="telemetry-cell" style={{ gridColumn: '1 / -1' }}>
              <div className="telemetry-key">Landform Classification</div>
              <div className="telemetry-val">{result.terrain.landformClass}</div>
            </div>
            <div className="telemetry-cell" style={{ gridColumn: '1 / -1' }}>
              <div className="telemetry-key">SSURGO Dominant Soil Unit</div>
              <div className="telemetry-val">
                {result.soil.muname ?? 'No SSURGO map unit'}
                {result.soil.drainageClass ? ` · ${result.soil.drainageClass}` : ''}
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                Flood: {result.soil.floodFrequency ?? 'N/A'} · Hydric: {result.soil.hydricRating ?? 'N/A'} · Order: {result.soil.taxOrder ?? 'N/A'}
              </div>
            </div>
            <div className="telemetry-cell">
              <div className="telemetry-key">Nearest NHD Stream</div>
              <div className="telemetry-val">{unavailable('usgs-nhd')?'Unavailable':result.hydrology.nearestStreamDistanceM !== null ? `${result.hydrology.nearestStreamDistanceM} m` : '> 2,000 m'}</div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{unavailable('usgs-nhd')?'Check source':result.hydrology.nearestNamedStream ?? `${result.hydrology.streamsWithin2km} channels within 2 km`}</div>
            </div>
            <div className="telemetry-cell">
              <div className="telemetry-key">NWI Wetlands (1 km)</div>
              <div className="telemetry-val">{unavailable('usfws-nwi')?'Unavailable':result.wetlands.wetlandsWithin1km > 0 ? `${result.wetlands.wetlandsWithin1km} features · ${result.wetlands.dominantType??'Type unknown'}` : 'None mapped'}</div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{result.wetlands.dominantType ?? 'Upland context'}</div>
            </div>
          </div>
        </section>

        <ScoreFactorCard title="Rivercane & Riparian Flora" breakdown={result.rivercaneBreakdown} accentColor="var(--accent-forest)" />
        <ScoreFactorCard title="Predictive Cultural Sensitivity" breakdown={result.culturalBreakdown} accentColor="var(--accent-earth)" />
        <ScoreFactorCard title="Acquisition, Corridor & ESA Feasibility" breakdown={result.feasibilityBreakdown} accentColor="var(--accent-river)" />

        </>}
        {panel==='Research'&&<>
        {/* Archival & Parcel Links */}
        <section className="panel-box" aria-label="Historical and county research links">
          <div className="panel-box-title"><span>Archival &amp; Parcel Lookup Links</span></div>
          <div className="links-grid">
            <a className="link-tile" href={result.researchLinks.blmGloPlats} target="_blank" rel="noreferrer">
              <span>BLM GLO 1895 Plats</span><ExternalLink size={12} aria-hidden="true" />
            </a>
            <a className="link-tile" href={result.researchLinks.okMaps} target="_blank" rel="noreferrer">
              <span>OKMaps Aerials/LiDAR</span><ExternalLink size={12} aria-hidden="true" />
            </a>
            <a className="link-tile" href={result.researchLinks.usgsTopoView} target="_blank" rel="noreferrer">
              <span>USGS TopoView</span><ExternalLink size={12} aria-hidden="true" />
            </a>
            <a className="link-tile" href={result.researchLinks.usdaWebSoilSurvey} target="_blank" rel="noreferrer">
              <span>Web Soil Survey</span><ExternalLink size={12} aria-hidden="true" />
            </a>
            {result.researchLinks.countyAssessor && (
              <a className="link-tile" href={result.researchLinks.countyAssessor} target="_blank" rel="noreferrer" style={{ gridColumn: '1 / -1' }}>
                <span>{result.researchLinks.countyAssessorLabel}</span><ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
          </div>
        </section>

        </>}
        {panel==='Habitat'&&<>
        {/* 15-Species Suitability */}
        <section className="panel-box" aria-label="Choctaw culturally significant flora suitability">
          <div className="panel-box-title"><span>Cultural Flora Suitability (15 Species)</span></div>
          <div>
            {result.speciesSuitability.map((sp) => {
              const meta = SPECIES_BY_ID.get(sp.speciesId);
              return (
                <div key={sp.speciesId} className="species-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>
                      {sp.commonName}
                      {meta?.choctawName && (
                        <span style={{ fontWeight: 600, color: 'var(--accent-forest)', marginLeft: 5, fontSize: 11.5 }}>
                          ({meta.choctawName})
                        </span>
                      )}{' '}
                      <span style={{ fontStyle: 'italic', fontWeight: 400, color: 'var(--ink-muted)' }}>{sp.scientificName}</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                      {sp.detectionMethod === 'Direct (LiDAR + Leaf-Off NIR)' ? 'Direct/LiDAR • ' : 'Modeled • '}
                      {meta?.seasonalWindow ? `${meta.seasonalWindow} • ` : ''}
                      {sp.reasons.slice(0, 2).join(', ')}
                    </div>
                    {sp.gbifNearbyCount > 0 && (
                      <button type="button" className="btn btn-sm" style={{ marginTop: 4, minHeight: 22, padding: '1px 7px', fontSize: 10.5 }} onClick={() => onHighlightSpecies(sp.scientificName)}>
                        Show {sp.gbifNearbyCount} GBIF pin(s)
                      </button>
                    )}
                  </div>
                  <span className={tierBadgeClass(sp.tier)}>{sp.score}</span>
                </div>
              );
            })}
          </div>
        </section>

        </>}
        {panel==='Research'&&<>
        <p className="fine">Funding leads only. Confirm open cycles, applicant eligibility, match and cost-sharing rules with the agency.</p>
        {/* Matched Grants */}
        <section className="panel-box" aria-label="Matched conservation and Tribal grants">
          <div className="panel-box-title"><span>Potential funding programs</span></div>
          <div className="factor-list">
            {result.matchedGrants.map((g) => (
              <div key={g.id} className="factor-item">
                <div className="factor-head">
                  <a href={g.url} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>{g.name}</a>
                  <span className={g.priority === 'Strong Match' ? 'badge badge-ok' : g.priority === 'Eligible' ? 'badge badge-river' : 'badge badge-neutral'}>
                    {g.priority==='Eligible'?'Review':g.priority}
                  </span>
                </div>
                <p className="factor-note">{g.matchReason}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Due Diligence Flags */}
        <section className="panel-box" aria-label="Due diligence flags">
          <div className="panel-box-title"><span>Due Diligence Flags</span></div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 5 }}>
            {result.dueDiligenceFlags.map((flag, i) => (
              <li key={i}>{flag}</li>
            ))}
          </ul>
        </section>

        <Sources d={region.data}/>
        </>}
        {panel==='Sources'&&<>
        <div className="fine">Screened {new Date(result.timestamp).toLocaleString()}. Empty means no returned match. Unavailable or partial checks need verification. A score is a planning aid only.</div>
        {/* API Provenance */}
        <section className="panel-box" aria-label="Data source status">
          <div className="panel-box-title"><span>Live Data Source Provenance ({result.dataSources.length})</span></div>
          <div>{result.dataSources.map(s=><div className="source-item" key={s.id}><div className="pair"><b>{s.label}</b>
              <span className={'badge '+(s.status==='ok'?'badge-ok':s.status==='empty'?'badge-neutral':'badge-warn')}>{s.status}</span></div>
            <small>{s.agency} · {s.message}</small></div>)}</div>
        </section>
        <Sources d={region.data}/>
        <div className="disclaimer-box">
          <strong>Important Public-Data Disclaimers</strong>
          {result.disclaimers.map((d, i) => (
            <span key={i}>• {d}</span>
          ))}
        </div>
        </>}
      </div>
    </aside>
  );
}
