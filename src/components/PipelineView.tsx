import { CHOCTAW_COUNTIES } from '@shared/choctawData.ts';
import type { AcquisitionStatus, CandidateParcel } from '@shared/types.ts';
import { exportParcelsToCsv, exportParcelsToGeoJson } from '@/lib/storage.ts';
import { ArrowUpDown, Download, Eye, MapPin, RefreshCw, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';

const STATUS_OPTIONS: AcquisitionStatus[] = [
  'Identified',
  'Screening',
  'THPO Review',
  'Grant Matching',
  'Due Diligence',
  'Negotiation',
  'Acquired',
  'Deferred',
];

interface PipelineViewProps {
  parcels: CandidateParcel[];
  onOpenDossier: (parcel: CandidateParcel) => void;
  onFocusOnMap: (parcel: CandidateParcel) => void;
  onResetSamples: () => void;
  onReScreenParcel: (parcel: CandidateParcel) => void;
  reScreeningId: string | null;
}

type SortKey = 'compositeScore' | 'rivercaneScore' | 'culturalScore' | 'acreage' | 'name';

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function PipelineView({
  parcels,
  onOpenDossier,
  onFocusOnMap,
  onResetSamples,
  onReScreenParcel,
  reScreeningId,
}: PipelineViewProps) {
  const [search, setSearch] = useState('');
  const [countyFilter, setCountyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [minScore, setMinScore] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>('compositeScore');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parcels
      .filter((p) => {
        if (countyFilter && p.county.toLowerCase() !== countyFilter.toLowerCase()) return false;
        if (statusFilter && p.status !== statusFilter) return false;
        if (p.compositeScore < minScore) return false;
        if (q) {
          const hay = `${p.name} ${p.county} ${p.plssDescription} ${p.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const av = a[sortKey];
        const bv = b[sortKey];
        const cmp = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv);
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [parcels, search, countyFilter, statusFilter, minScore, sortKey, sortDir]);

  const totalAcres = filtered.reduce((sum, p) => sum + p.acreage, 0);
  const avgScore = filtered.length > 0 ? Math.round(filtered.reduce((sum, p) => sum + p.compositeScore, 0) / filtered.length) : 0;
  const highPriority = filtered.filter((p) => p.compositeScore >= 75).length;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Acquisition Pipeline</h2>
          <p className="page-lead">
            Track, prioritize, re-screen live against federal APIs, and export candidate tracts across the Choctaw Nation Reservation with built-in 25 CFR Part 151 Fee-to-Trust checklists.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => downloadFile('cltmpr-parcels.geojson', exportParcelsToGeoJson(filtered), 'application/geo+json')}
          >
            <Download size={14} aria-hidden="true" />
            <span>Export GeoJSON</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => downloadFile('cltmpr-parcels.csv', exportParcelsToCsv(filtered), 'text/csv;charset=utf-8')}
          >
            <Download size={14} aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={onResetSamples} title="Restore 4 Choctaw Nation PoC tracts">
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset Samples</span>
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-label">Candidate Tracts</div>
          <div className="kpi-value">{filtered.length}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Tracked Acreage</div>
          <div className="kpi-value">{totalAcres.toFixed(1)} ac</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Avg Priority Score</div>
          <div className="kpi-value">{avgScore}/100</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">High Priority (≥75)</div>
          <div className="kpi-value">{highPriority}</div>
        </div>
      </div>

      <div className="filters-bar" role="search" aria-label="Filter candidate parcels">
        <label className="field-inline" style={{ flex: '1 1 210px' }}>
          Search tracts
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, PLSS, county, notes…"
          />
        </label>

        <label className="field-inline">
          County
          <select value={countyFilter} onChange={(e) => setCountyFilter(e.target.value)}>
            <option value="">All counties</option>
            {CHOCTAW_COUNTIES.map((c) => (
              <option key={c.fips} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field-inline">
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>

        <label className="field-inline">
          Min score ({minScore})
          <input
            type="range"
            min={0}
            max={90}
            step={5}
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
          />
        </label>
      </div>

      <div tabIndex={0} role="region" aria-labelledby="pipeline-caption" className="table-wrapper">
        <table className="data-table">
          <caption id="pipeline-caption">
            Saved land acquisition candidates ({filtered.length} shown). Sample PoC tracts are labeled explicitly.
          </caption>
          <thead>
            <tr>
              <th scope="col">
                <button type="button" className="sort-btn" onClick={() => toggleSort('name')}>
                  Tract Name <ArrowUpDown size={12} aria-hidden="true" />
                </button>
              </th>
              <th scope="col">County / PLSS</th>
              <th scope="col">
                <button type="button" className="sort-btn" onClick={() => toggleSort('acreage')}>
                  Acres <ArrowUpDown size={12} aria-hidden="true" />
                </button>
              </th>
              <th scope="col">Status</th>
              <th scope="col">
                <button type="button" className="sort-btn" onClick={() => toggleSort('compositeScore')}>
                  Composite <ArrowUpDown size={12} aria-hidden="true" />
                </button>
              </th>
              <th scope="col">
                <button type="button" className="sort-btn" onClick={() => toggleSort('rivercaneScore')}>
                  Rivercane <ArrowUpDown size={12} aria-hidden="true" />
                </button>
              </th>
              <th scope="col">
                <button type="button" className="sort-btn" onClick={() => toggleSort('culturalScore')}>
                  Cultural <ArrowUpDown size={12} aria-hidden="true" />
                </button>
              </th>
              <th scope="col">Checklist</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                  No candidate parcels match the current filters. Screen a point or draw a tract on the Map Explorer to save one.
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const done = p.checklist.filter((c) => c.completed).length;
                return (
                  <tr key={p.id}>
                    <th scope="row">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <span>{p.name}</span>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {p.isSamplePoc && <span className="badge badge-gold">Sample PoC</span>}
                          <span className="badge badge-neutral">{p.sensitivityTier.replace('_', ' ')}</span>
                        </div>
                      </div>
                    </th>
                    <td data-label="County / PLSS">
                      <div>{p.county}</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {p.plssDescription || '—'}
                      </div>
                    </td>
                    <td data-label="Acres" className="mono">
                      {p.acreage > 0 ? p.acreage.toFixed(1) : 'Point'}
                    </td>
                    <td data-label="Status">
                      <span className={p.status === 'Acquired' ? 'badge badge-ok' : p.status === 'THPO Review' ? 'badge badge-earth' : 'badge badge-river'}>
                        {p.status}
                      </span>
                    </td>
                    <td data-label="Composite" className="mono" style={{ fontWeight: 700, color: 'var(--accent-forest)' }}>
                      {p.compositeScore}
                    </td>
                    <td data-label="Rivercane" className="mono">
                      {p.rivercaneScore}
                    </td>
                    <td data-label="Cultural" className="mono">
                      {p.culturalScore}
                    </td>
                    <td data-label="Checklist" className="mono">
                      {done}/{p.checklist.length}
                    </td>
                    <td data-label="Actions" style={{ whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenDossier(p)}>
                          <Eye size={13} aria-hidden="true" />
                          <span>Dossier</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onFocusOnMap(p)}
                          aria-label={`View ${p.name} on map`}
                        >
                          <MapPin size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={reScreeningId === p.id}
                          onClick={() => onReScreenParcel(p)}
                          aria-label={`Re-screen ${p.name} live`}
                          title="Re-screen live against federal GIS APIs"
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
