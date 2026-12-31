import { LANDMARK_PRESETS } from '@shared/choctawData.ts';
import { computeCompositeScore, scoreToTier } from '@shared/scoring.ts';
import type { LandmarkPreset, ParcelScreeningResult, ScoreBreakdown, ScoreWeights, ScreeningResult } from '@shared/types.ts';
import {
  AlertTriangle,
  BookmarkPlus,
  ExternalLink,
  Layers,
  MapPin,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';

interface InspectorPanelProps {
  result: ScreeningResult | ParcelScreeningResult | null;
  loading: boolean;
  loadingLabel: string;
  error: string | null;
  weights: ScoreWeights;
  onWeightsChange: (w: ScoreWeights) => void;
  onSaveParcel: (result: ScreeningResult | ParcelScreeningResult) => void;
  onSelectLandmark: (lm: LandmarkPreset) => void;
  onSwitchToLidar: () => void;
  onHighlightSpecies: (scientificName: string) => void;
}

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

function ScoreFactorCard({
  title,
  breakdown,
  accentColor,
}: {
  title: string;
  breakdown: ScoreBreakdown;
  accentColor: string;
}) {
  return (
    <details className="panel-box" open>
      <summary
        style={{
          cursor: 'pointer',
          listStyle: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontWeight: 600,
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
  result,
  loading,
  loadingLabel,
  error,
  weights,
  onWeightsChange,
  onSaveParcel,
  onSelectLandmark,
  onSwitchToLidar,
  onHighlightSpecies,
}: InspectorPanelProps) {
  const [showWeights, setShowWeights] = useState(false);

  if (loading) {
    return (
      <aside className="inspector-pane" aria-label="Screening Inspector">
        <div className="loading-box">
          <h3>Querying Public Federal GIS APIs</h3>
          <p style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>{loadingLabel}</p>
          <progress aria-label="Screening progress" />
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--ink-muted)' }}>
            <li>USGS 3DEP Bare-Earth Elevation, Slope &amp; Aspect</li>
            <li>USDA NRCS SSURGO Soil Data Access</li>
            <li>USGS NHD Hydrography Flowlines (2 km)</li>
            <li>USFWS National Wetlands Inventory (1 km)</li>
            <li>BLM PLSS CadNSDI (Indian Meridian)</li>
            <li>U.S. Census TIGERweb &amp; GBIF Flora Occurrences</li>
          </ul>
        </div>
      </aside>
    );
  }

  if (error) {
    return (
      <aside className="inspector-pane" aria-label="Screening Inspector">
        <div className="inspector-empty">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--status-err)',
              fontWeight: 600,
            }}
            role="alert"
          >
            <AlertTriangle size={18} aria-hidden="true" />
            <span>Screening Error</span>
          </div>
          <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{error}</p>
          <p style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Tip: Click inside Oklahoma (33.4–37.1°N, 103.1–94.3°W), or choose a Choctaw Nation corridor below.
          </p>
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

  if (!result) {
    return (
      <aside className="inspector-pane" aria-label="Screening Inspector">
        <div className="inspector-empty">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-forest)', fontWeight: 700, fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            <Sparkles size={14} aria-hidden="true" />
            <span>Live Public-Data Screening</span>
          </div>
          <h2>Click anywhere in Choctaw Nation to screen a site</h2>
          <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
            Every click runs real-time spatial queries across 7 public federal services—scoring Giant Rivercane &amp; cultural flora suitability, flood-free terrace archaeological potential, and Fee-to-Trust acquisition readiness.
          </p>

          <div className="panel-box" style={{ background: 'var(--bg-canvas)' }}>
            <div className="panel-box-title">
              <span>Quick Start Corridors</span>
            </div>
            <div className="sample-chip-grid">
              {LANDMARK_PRESETS.slice(0, 6).map((lm) => (
                <button key={lm.id} type="button" className="landmark-card-btn" onClick={() => onSelectLandmark(lm)}>
                  <div className="landmark-card-top">
                    <span>{lm.name}</span>
                    <span className="badge badge-forest">{lm.county}</span>
                  </div>
                  <span className="landmark-card-sub">{lm.summary}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="disclaimer-box">
            <strong>Indigenous Data Sovereignty Note</strong>
            <span>
              This public PoC uses only open federal/state data. Restricted Oklahoma Archaeological Survey (OAS) and Choctaw Nation THPO site databases are legally protected and intentionally excluded.
            </span>
          </div>
        </div>
      </aside>
    );
  }

  const liveComposite = computeCompositeScore(
    result.rivercaneBreakdown.score,
    result.culturalBreakdown.score,
    result.feasibilityBreakdown.score,
    weights,
  );
  const compositeTier = scoreToTier(liveComposite);
  const parcelInfo = isParcelResult(result) ? result : null;
  const totalWeight = Math.max(1, weights.rivercane + weights.cultural + weights.feasibility);

  return (
    <aside className="inspector-pane" aria-label="Screening Inspector">
      <div className="inspector-inner">
        {/* Hero Score Card */}
        <section className="score-hero" aria-label="Composite screening score">
          <div className="score-hero-top">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                <span className={result.boundary.inChoctawReservation ? 'badge badge-forest' : 'badge badge-warn'}>
                  {result.boundary.inChoctawReservation ? 'Inside Choctaw OTSA' : 'Outside Choctaw OTSA'}
                </span>
                {parcelInfo && (
                  <span className="badge badge-river">{parcelInfo.acreage.toFixed(1)} ac tract</span>
                )}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>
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
            <div style={{ textAlign: 'right' }}>
              <div className="composite-number">{liveComposite}</div>
              <span className={tierBadgeClass(compositeTier)}>{compositeTier}</span>
            </div>
          </div>

          <div className="score-sub-grid">
            <div className="score-mini">
              <div className="score-mini-label">Rivercane &amp; Flora</div>
              <div className="score-mini-val" style={{ color: 'var(--accent-forest)' }}>
                {result.rivercaneBreakdown.score}
              </div>
              <div className="score-bar-track">
                <div
                  className="score-bar-fill"
                  style={{ width: `${result.rivercaneBreakdown.score}%`, background: 'var(--accent-forest)' }}
                />
              </div>
            </div>
            <div className="score-mini">
              <div className="score-mini-label">Cultural Potential</div>
              <div className="score-mini-val" style={{ color: 'var(--accent-earth)' }}>
                {result.culturalBreakdown.score}
              </div>
              <div className="score-bar-track">
                <div
                  className="score-bar-fill"
                  style={{ width: `${result.culturalBreakdown.score}%`, background: 'var(--accent-earth)' }}
                />
              </div>
            </div>
            <div className="score-mini">
              <div className="score-mini-label">Feasibility</div>
              <div className="score-mini-val" style={{ color: 'var(--accent-river)' }}>
                {result.feasibilityBreakdown.score}
              </div>
              <div className="score-bar-track">
                <div
                  className="score-bar-fill"
                  style={{ width: `${result.feasibilityBreakdown.score}%`, background: 'var(--accent-river)' }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onSaveParcel(result)}>
              <BookmarkPlus size={14} aria-hidden="true" />
              <span>Save to Pipeline</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onSwitchToLidar}>
              <Layers size={14} aria-hidden="true" />
              <span>LiDAR Relief</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-expanded={showWeights}
              onClick={() => setShowWeights((v) => !v)}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>Weights</span>
            </button>
          </div>

          {showWeights && (
            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginBottom: 4 }}>
                Adjust acquisition priority weights (updates composite score live):
              </div>
              {(
                [
                  ['rivercane', 'Rivercane/Flora'],
                  ['cultural', 'Cultural Site'],
                  ['feasibility', 'Feasibility'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="weight-row">
                  <label htmlFor={`weight-${key}`}>{label}</label>
                  <input
                    id={`weight-${key}`}
                    type="range"
                    min={0}
                    max={100}
                    value={weights[key]}
                    onChange={(e) => onWeightsChange({ ...weights, [key]: Number(e.target.value) })}
                  />
                  <span className="mono" style={{ textAlign: 'right' }}>
                    {Math.round((weights[key] / totalWeight) * 100)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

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
                <div
                  key={s.label}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 11.5,
                    background: 'var(--bg-canvas)',
                    padding: '5px 8px',
                    borderRadius: 5,
                  }}
                >
                  <span>
                    <strong>{s.label}</strong> · {s.slopeDeg !== null ? `${s.slopeDeg.toFixed(1)}°` : '—'} ·{' '}
                    {s.floodFrequency ?? 'No flood data'}
                  </span>
                  <span className="mono">
                    RC {s.rivercaneScore} / CS {s.culturalScore}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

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
                {result.terrain.elevationM !== null
                  ? `${result.terrain.elevationM.toFixed(1)} m (${Math.round(result.terrain.elevationFt ?? 0)} ft)`
                  : 'Unavailable'}
              </div>
            </div>
            <div className="telemetry-cell">
              <div className="telemetry-key">Slope &amp; Aspect</div>
              <div className="telemetry-val mono">
                {result.terrain.slopeDeg !== null
                  ? `${result.terrain.slopeDeg.toFixed(1)}° · ${result.terrain.aspectCardinal ?? '—'}`
                  : 'Unavailable'}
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
                Flood: {result.soil.floodFrequency ?? 'N/A'} · Hydric: {result.soil.hydricRating ?? 'N/A'} · Order:{' '}
                {result.soil.taxOrder ?? 'N/A'}
              </div>
            </div>
            <div className="telemetry-cell">
              <div className="telemetry-key">Nearest NHD Stream</div>
              <div className="telemetry-val">
                {result.hydrology.nearestStreamDistanceM !== null
                  ? `${result.hydrology.nearestStreamDistanceM} m`
                  : '> 2,000 m'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                {result.hydrology.nearestNamedStream ?? `${result.hydrology.streamsWithin2km} channels within 2 km`}
              </div>
            </div>
            <div className="telemetry-cell">
              <div className="telemetry-key">NWI Wetlands (1 km)</div>
              <div className="telemetry-val">
                {result.wetlands.wetlandsWithin1km > 0
                  ? `${result.wetlands.wetlandsWithin1km} (${result.wetlands.totalAcresWithin1km.toFixed(1)} ac)`
                  : 'None mapped'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                {result.wetlands.dominantType ?? 'Upland context'}
              </div>
            </div>
          </div>
        </section>

        {/* Factor-by-factor Breakdowns */}
        <ScoreFactorCard
          title="Rivercane & Riparian Flora"
          breakdown={result.rivercaneBreakdown}
          accentColor="var(--accent-forest)"
        />
        <ScoreFactorCard
          title="Predictive Cultural Sensitivity"
          breakdown={result.culturalBreakdown}
          accentColor="var(--accent-earth)"
        />
        <ScoreFactorCard
          title="Acquisition & Grant Feasibility"
          breakdown={result.feasibilityBreakdown}
          accentColor="var(--accent-river)"
        />

        {/* Historical & Archival Links */}
        <section className="panel-box" aria-label="Historical and county research links">
          <div className="panel-box-title">
            <span>Archival &amp; Parcel Lookup Links</span>
          </div>
          <div className="links-grid">
            <a className="link-tile" href={result.researchLinks.blmGloPlats} target="_blank" rel="noreferrer">
              <span>BLM GLO 1895 Plats</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a className="link-tile" href={result.researchLinks.okMaps} target="_blank" rel="noreferrer">
              <span>OKMaps Aerials/LiDAR</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a className="link-tile" href={result.researchLinks.usgsTopoView} target="_blank" rel="noreferrer">
              <span>USGS TopoView</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a className="link-tile" href={result.researchLinks.usdaWebSoilSurvey} target="_blank" rel="noreferrer">
              <span>Web Soil Survey</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            {result.researchLinks.countyAssessor && (
              <a
                className="link-tile"
                href={result.researchLinks.countyAssessor}
                target="_blank"
                rel="noreferrer"
                style={{ gridColumn: '1 / -1' }}
              >
                <span>{result.researchLinks.countyAssessorLabel}</span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
          </div>
        </section>

        {/* 10-Species Suitability */}
        <section className="panel-box" aria-label="Choctaw culturally significant flora suitability">
          <div className="panel-box-title">
            <span>Cultural Flora Suitability (10 Species)</span>
          </div>
          <div>
            {result.speciesSuitability.map((sp) => (
              <div key={sp.speciesId} className="species-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>
                    {sp.commonName}{' '}
                    <span style={{ fontStyle: 'italic', fontWeight: 400, color: 'var(--ink-muted)' }}>
                      {sp.scientificName}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                    {sp.detectionMethod === 'Direct (LiDAR + Leaf-Off NIR)' ? 'Direct/LiDAR • ' : 'Modeled • '}
                    {sp.reasons.slice(0, 2).join(', ')}
                  </div>
                  {sp.gbifNearbyCount > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginTop: 4, minHeight: 22, padding: '1px 7px', fontSize: 10.5 }}
                      onClick={() => onHighlightSpecies(sp.scientificName)}
                    >
                      Show {sp.gbifNearbyCount} GBIF pin(s)
                    </button>
                  )}
                </div>
                <span className={tierBadgeClass(sp.tier)}>{sp.score}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Matched Grants */}
        <section className="panel-box" aria-label="Matched conservation and Tribal grants">
          <div className="panel-box-title">
            <span>Matched Funding &amp; Grant Programs</span>
          </div>
          <div className="factor-list">
            {result.matchedGrants.map((g) => (
              <div key={g.id} className="factor-item">
                <div className="factor-head">
                  <a href={g.url} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>
                    {g.name}
                  </a>
                  <span
                    className={
                      g.priority === 'Strong Match'
                        ? 'badge badge-ok'
                        : g.priority === 'Eligible'
                          ? 'badge badge-river'
                          : 'badge badge-neutral'
                    }
                  >
                    {g.priority}
                  </span>
                </div>
                <p className="factor-note">{g.matchReason}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Due Diligence Flags */}
        <section className="panel-box" aria-label="Due diligence flags">
          <div className="panel-box-title">
            <span>Due Diligence Flags</span>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 5 }}>
            {result.dueDiligenceFlags.map((flag, i) => (
              <li key={i}>{flag}</li>
            ))}
          </ul>
        </section>

        {/* API Provenance */}
        <section className="panel-box" aria-label="Data source status">
          <div className="panel-box-title">
            <span>Live Data Source Provenance</span>
          </div>
          <div className="provenance-row">
            {result.dataSources.map((src) => (
              <span
                key={src.id}
                className={
                  src.status === 'ok'
                    ? 'badge badge-ok'
                    : src.status === 'fallback'
                      ? 'badge badge-warn'
                      : src.status === 'empty'
                        ? 'badge badge-neutral'
                        : 'badge badge-err'
                }
                title={`${src.agency}: ${src.message} (${src.latencyMs}ms)`}
              >
                {src.agency} {src.id.replace(/^[a-z]+-/, '').toUpperCase()} · {src.status}
              </span>
            ))}
          </div>
        </section>

        {/* Disclaimers */}
        <div className="disclaimer-box">
          <strong>Important Public-Data Disclaimers</strong>
          {result.disclaimers.map((d, i) => (
            <span key={i}>• {d}</span>
          ))}
        </div>
      </div>
    </aside>
  );
}
