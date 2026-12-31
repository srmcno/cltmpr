import { CHOCTAW_CULTURAL_SPECIES } from '@shared/choctawData.ts';
import { apiFetchGbifSpecies } from '@/lib/api.ts';
import { MapPin, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

interface FloraGuideViewProps {
  onHighlightOnMap: (scientificName: string) => void;
}

export function FloraGuideView({ onHighlightOnMap }: FloraGuideViewProps) {
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [loadingCounts, setLoadingCounts] = useState(false);

  const loadGbifCounts = async () => {
    setLoadingCounts(true);
    const next: Record<string, number | null> = {};
    await Promise.allSettled(
      CHOCTAW_CULTURAL_SPECIES.map(async (sp) => {
        try {
          const res = await apiFetchGbifSpecies(sp.scientificName);
          next[sp.scientificName] = res.count;
        } catch {
          next[sp.scientificName] = null;
        }
      }),
    );
    setCounts(next);
    setLoadingCounts(false);
  };

  useEffect(() => {
    void loadGbifCounts();
  }, []);

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Choctaw Cultural Flora Guide</h2>
          <p className="page-lead">
            Ten culturally significant plants screened by CLTMPR across southeastern Oklahoma—contrasting species detectable directly via LiDAR/leaf-off imagery against understory and herbaceous plants evaluated through habitat suitability modeling.
          </p>
        </div>
        <button type="button" className="btn btn-sm" disabled={loadingCounts} onClick={() => void loadGbifCounts()}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>{loadingCounts ? 'Refreshing GBIF…' : 'Refresh SE OK Counts'}</span>
        </button>
      </div>

      <div className="card-grid">
        {CHOCTAW_CULTURAL_SPECIES.map((sp) => {
          const gbifCount = counts[sp.scientificName];
          const isDirect = sp.detectionMethod.startsWith('Direct');
          return (
            <article key={sp.id} className="flora-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <h3>{sp.commonName}</h3>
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
                {gbifCount !== undefined && gbifCount !== null && (
                  <span className="badge badge-gold">{gbifCount} GBIF SE OK</span>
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
            </article>
          );
        })}
      </div>
    </div>
  );
}
