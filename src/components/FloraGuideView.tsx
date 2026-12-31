import { CHOCTAW_CULTURAL_SPECIES, SEASONAL_SURVEY_CALENDAR } from '@shared/choctawData.ts';
import type { CulturalPlantSpecies, SeasonalWindow } from '@shared/types.ts';
import { apiFetchAllGbifCounts } from '@/lib/api.ts';
import { CalendarDays, MapPin, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface FloraGuideViewProps {
  onHighlightOnMap: (scientificName: string) => void;
}

const CATEGORIES: ('All' | CulturalPlantSpecies['category'])[] = [
  'All',
  'Cultural Keystone & Craft',
  'Food & Forage',
  'Medicinal & Traditional',
  'Riparian & Timber',
];

const SEASONS: ('All' | SeasonalWindow)[] = [
  'All',
  'Winter (Leaf-Off)',
  'Spring',
  'Summer',
  'Autumn (Mast)',
];

export function FloraGuideView({ onHighlightOnMap }: FloraGuideViewProps) {
  const [partial, partialResult] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'All' | CulturalPlantSpecies['category']>('All');
  const [seasonFilter, setSeasonFilter] = useState<'All' | SeasonalWindow>('All');

  const loadGbifCounts = async () => {
    setLoadingCounts(true);
    try {
      const next = await apiFetchAllGbifCounts();
      partialResult(Object.keys(next).length!==CHOCTAW_CULTURAL_SPECIES.length);
      setCounts(prev=>({...prev,...next}));
    } catch {
      partialResult(true);
    } finally {
      setLoadingCounts(false);
    }
  };

  useEffect(() => {
    void loadGbifCounts();
  }, []);

  const filteredSpecies = useMemo(
    () =>
      CHOCTAW_CULTURAL_SPECIES.filter((sp) => {
        if (categoryFilter !== 'All' && sp.category !== categoryFilter) return false;
        if (seasonFilter !== 'All' && sp.seasonalWindow !== seasonFilter) return false;
        return true;
      }),
    [categoryFilter, seasonFilter],
  );

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Cultural flora guide · {CHOCTAW_CULTURAL_SPECIES.length} species</h2>
          <p className="page-lead">
            Use the calendar to plan a field visit. Public GBIF observations cover a regional search area in southeastern Oklahoma. A record or a habitat match cannot confirm a plant on a tract. Verify cultural guidance with CNO reviewers.
          </p>
        </div>
        <button type="button" className="btn btn-sm" disabled={loadingCounts} onClick={() => void loadGbifCounts()}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>{loadingCounts ? 'Refreshing GBIF…' : 'Refresh SE OK Counts'}</span>
        </button>
      </div>

      {partial && <p role="status" className="page-lead">Some counts did not refresh. Previous counts are retained where available. Missing data does not mean absence.</p>}
      {/* 4-Season Remote-Sensing & Field Walkover Calendar */}
      <section className="panel-box" style={{ marginBottom: 16 }} aria-label="4-Season Survey Calendar">
        <div className="panel-box-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <CalendarDays size={15} aria-hidden="true" style={{ color: 'var(--accent-forest)' }} />
            <span>4-Season Remote-Sensing &amp; Field Walkover Calendar</span>
          </span>
          <span className="badge badge-neutral">Click season to filter</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {SEASONAL_SURVEY_CALENDAR.map((entry) => {
            const active = seasonFilter === entry.season;
            return (
              <button
                key={entry.season}
                type="button"
                onClick={() => setSeasonFilter(active ? 'All' : entry.season)}
                aria-pressed={active}
                style={{
                  textAlign: 'left',
                  padding: 10,
                  borderRadius: 8,
                  border: active ? '2px solid var(--accent-forest)' : '1px solid var(--border-subtle)',
                  background: active ? 'rgba(13, 110, 76, 0.07)' : 'var(--bg-canvas)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>{entry.season}</strong>
                  <span className={`badge ${entry.badgeClass}`}>{entry.months}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                  <strong>Imagery:</strong> {entry.remoteSensing}
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{entry.fieldFocus}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Filter Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }} role="group" aria-label="Filter by cultural category">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`btn btn-sm ${categoryFilter === cat ? 'btn-primary' : ''}`}
              aria-pressed={categoryFilter === cat}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
        <label style={{ marginLeft: 'auto', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span>Season:</span>
          <select value={seasonFilter} onChange={(e) => setSeasonFilter(e.target.value as 'All' | SeasonalWindow)} style={{ height: 30, fontSize: 12 }}>
            {SEASONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="card-grid">
        {filteredSpecies.map((sp) => {
          const gbifCount = counts[sp.scientificName];
          const isDirect = sp.detectionMethod.startsWith('Direct');
          return (
            <article key={sp.id} className="flora-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <h3>
                    {sp.commonName}
                    {sp.choctawName && (
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-forest)', marginLeft: 6 }}>
                        ({sp.choctawName})
                      </span>
                    )}
                  </h3>
                  <div className="flora-latin">{sp.scientificName}</div>
                </div>
                <span
                  aria-hidden="true"
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: sp.markerColor,
                    flexShrink: 0,
                    marginTop: 5,
                    border: '2px solid #fff',
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.2)',
                  }}
                />
              </div>

              <div className="flora-meta-row">
                <span className={isDirect ? 'badge badge-ok' : 'badge badge-river'}>{sp.detectionMethod}</span>
                <span className="badge badge-neutral">{sp.category}</span>
                <span className="badge badge-earth">{sp.seasonalWindow}</span>
                {gbifCount === undefined ? <span className="badge badge-neutral">{loadingCounts ? "Checking GBIF…" : "GBIF unavailable"}</span> : (
                  <span className="badge badge-gold">{gbifCount} GBIF records</span>
                )}
              </div>

              <p style={{ fontSize: 12.5, color: 'var(--ink-primary)' }}>
                <strong>Cultural Context:</strong> {sp.choctawContext}
              </p>
              <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{sp.roleSummary}</p>

              <div className="flora-niche">
                <div>
                  <strong>Remote-Sensing Feasibility:</strong> {sp.remoteSensingNotes}
                </div>
                <div style={{ marginTop: 6 }}>
                  <strong>Habitat Envelope:</strong> {sp.preferredDrainage.slice(0, 2).join(', ')} · Slope{' '}
                  {sp.slopeRangeDeg[0]}–{sp.slopeRangeDeg[1]}° · Elev {sp.elevationRangeM[0]}–{sp.elevationRangeM[1]} m
                </div>
              </div>

              <div style={{ marginTop: 'auto', paddingTop: 4 }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => onHighlightOnMap(sp.scientificName)}>
                  <MapPin size={13} aria-hidden="true" />
                  <span>Highlight GBIF Records on Map</span>
                </button>
              </div>
            <details><summary>Source &amp; field verification</summary><a href={`https://www.gbif.org/species/${sp.gbifTaxonKey}`} target="_blank" rel="noreferrer">Review the GBIF taxon</a><p>Check observation dates and location accuracy. The map displays up to 100 records. Confirm identification in the field and keep sensitive locations internal.</p></details>
              </article>
          );
        })}
      </div>
    </div>
  );
}
