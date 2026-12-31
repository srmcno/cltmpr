import { CHOCTAW_COUNTIES, LOCAL_CONTEXT_LABELS } from '@shared/choctawData.ts';
import { parseBatchParcelFile } from '@/lib/batchImport.ts';
import { exportParcelsToGpx, exportParcelsToKml } from '@/lib/fieldExport.ts';
import { exportParcelsToCsv, exportParcelsToGeoJson } from '@/lib/storage.ts';
import type { AcquisitionStatus, CandidateParcel, ExportSovereigntyMode } from '@shared/types.ts';
import { ArrowUpDown, Columns2, Download, Eye, KanbanSquare, MapPin, RefreshCw, RotateCcw, ShieldCheck, Table2, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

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
  onCompareSelected: (selected: CandidateParcel[]) => void;
  reScreeningId: string | null;
  onImportParcels: (items: CandidateParcel[]) => void;
  onBatchScreenUnscreened: () => void;
  onQuickStatusChange: (parcelId: string, status: AcquisitionStatus) => void;
  batchScreening: boolean;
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

function formatUsdCompact(amount: number): string {
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${Math.round(amount / 1_000)}k`;
  return `$${Math.round(amount)}`;
}

export function PipelineView({
  parcels,
  onOpenDossier,
  onFocusOnMap,
  onResetSamples,
  onReScreenParcel,
  onCompareSelected,
  reScreeningId,
  onImportParcels,
  onBatchScreenUnscreened,
  onQuickStatusChange,
  batchScreening,
}: PipelineViewProps) {
  const [search, setSearch] = useState('');
  const [countyFilter, setCountyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [minScore, setMinScore] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>('compositeScore');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');
  const [exportMode, setExportMode] = useState<ExportSovereigntyMode>('internal_exact');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev,
    );
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parcels
      .filter((p) => {
        if (countyFilter && p.county.toLowerCase() !== countyFilter.toLowerCase()) return false;
        if (statusFilter && p.status !== statusFilter) return false;
        if (p.compositeScore < minScore) return false;
        if (q) {
          const hay = `${p.name} ${p.county} ${p.historicDistrict ?? ''} ${p.plssDescription} ${p.notes} ${p.choctawPlaceContext ?? ''}`.toLowerCase();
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

  const selectedParcels = parcels.filter((p) => selectedIds.includes(p.id));
  const totalAcres = filtered.reduce((sum, p) => sum + p.acreage, 0);
  const avgScore = filtered.length > 0 ? Math.round(filtered.reduce((sum, p) => sum + p.compositeScore, 0) / filtered.length) : 0;
  const highPriority = filtered.filter((p) => p.compositeScore >= 75).length;
  const estCapital = filtered.reduce((sum, p) => {
    if (p.askingPriceTotal && p.askingPriceTotal > 0) return sum + p.askingPriceTotal;
    return sum + p.acreage * (p.estimatedPricePerAcre ?? 3400);
  }, 0);
  const unscreenedCount = parcels.filter((p) => !p.screening).length;
  const suffix = exportMode === 'external_redacted' ? '-redacted' : '';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseBatchParcelFile(file.name, content);
      if (parsed.length === 0) {
        setImportFeedback(`No valid Oklahoma tracts found in "${file.name}".`);
        return;
      }
      onImportParcels(parsed);
      setImportFeedback(`Imported ${parsed.length} tract(s) from "${file.name}".`);
    } catch (err) {
      setImportFeedback(`Import failed: ${err instanceof Error ? err.message : 'invalid file'}`);
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Tribal Land Reclamation Pipeline</h2>
          <p className="page-lead">
            Track candidate tracts across the 25 CFR Part 151 Fee-to-Trust lifecycle, switch between Table and Kanban stages, import GeoJSON/KML/GPX/CSV batches, or export sovereignty-redacted Field Walkover Kits.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'inline-flex', border: '1px solid var(--border-subtle)', borderRadius: 7, overflow: 'hidden' }} role="group" aria-label="Pipeline view mode">
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'table' ? 'btn-primary' : ''}`}
              style={{ border: 'none', borderRadius: 0 }}
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
            >
              <Table2 size={13} aria-hidden="true" />
              <span>Table</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'kanban' ? 'btn-primary' : ''}`}
              style={{ border: 'none', borderRadius: 0 }}
              onClick={() => setViewMode('kanban')}
              aria-pressed={viewMode === 'kanban'}
            >
              <KanbanSquare size={13} aria-hidden="true" />
              <span>Kanban</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.json,.kml,.gpx,.csv"
            style={{ display: 'none' }}
            onChange={(e) => void handleFileChange(e)}
          />
          <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()} title="Import .geojson, .json, .kml, .gpx, or .csv tracts">
            <Upload size={14} aria-hidden="true" />
            <span>Import</span>
          </button>

          {unscreenedCount > 0 && (
            <button type="button" className="btn btn-sm btn-earth" disabled={batchScreening} onClick={onBatchScreenUnscreened}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>{batchScreening ? 'Screening…' : `Screen Unscreened (${unscreenedCount})`}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm btn-earth"
            disabled={selectedParcels.length < 2}
            onClick={() => onCompareSelected(selectedParcels)}
          >
            <Columns2 size={14} aria-hidden="true" />
            <span>Compare ({selectedParcels.length})</span>
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--ink-secondary)' }}>
            <ShieldCheck size={13} aria-hidden="true" style={{ color: 'var(--accent-forest)' }} />
            <span className="visually-hidden">Export Sovereignty Mode</span>
            <select
              aria-label="Export sovereignty mode"
              value={exportMode}
              onChange={(e) => setExportMode(e.target.value as ExportSovereigntyMode)}
              style={{ height: 30, fontSize: 11.5, padding: '0 6px' }}
            >
              <option value="internal_exact">Internal Exact</option>
              <option value="external_redacted">External Redacted (ARPA / TK-CS)</option>
            </select>
          </label>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => downloadFile(`cltmpr-field-kit${suffix}.gpx`, exportParcelsToGpx(filtered, exportMode), 'application/gpx+xml')}
            title="Offline GPS waypoints & boundaries for Garmin, Gaia GPS, OsmAnd"
          >
            <Download size={14} aria-hidden="true" />
            <span>GPX</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => downloadFile(`cltmpr-field-kit${suffix}.kml`, exportParcelsToKml(filtered, exportMode), 'application/vnd.google-earth.kml+xml')}
            title="Google Earth, QField, OnX"
          >
            <Download size={14} aria-hidden="true" />
            <span>KML</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => downloadFile(`cltmpr-parcels${suffix}.geojson`, exportParcelsToGeoJson(filtered, exportMode), 'application/geo+json')}>
            <Download size={14} aria-hidden="true" />
            <span>GeoJSON</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => downloadFile(`cltmpr-parcels${suffix}.csv`, exportParcelsToCsv(filtered, exportMode), 'text/csv;charset=utf-8')}>
            <Download size={14} aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={onResetSamples} title="Restore 4 Choctaw Nation sample tracts">
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {importFeedback && (
        <div className="panel-box" style={{ marginBottom: 12, padding: '8px 12px', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} role="status">
          <span>{importFeedback}</span>
          <button type="button" className="btn btn-sm" onClick={() => setImportFeedback(null)}>Dismiss</button>
        </div>
      )}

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
        <div className="kpi-card">
          <div className="kpi-label">Est. Reclamation Capital</div>
          <div className="kpi-value">{formatUsdCompact(estCapital)}</div>
        </div>
      </div>

      <div className="filters-bar" role="search" aria-label="Filter candidate parcels">
        <label className="field-inline" style={{ flex: '1 1 210px' }}>
          Search tracts
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, PLSS, county, district, notes…" />
        </label>
        <label className="field-inline">
          County
          <select value={countyFilter} onChange={(e) => setCountyFilter(e.target.value)}>
            <option value="">All counties</option>
            {CHOCTAW_COUNTIES.map((c) => (
              <option key={c.fips} value={c.name}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="field-inline">
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="field-inline">
          Min score ({minScore})
          <input type="range" min={0} max={90} step={5} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} />
        </label>
      </div>

      {viewMode === 'kanban' ? (
        <div className="kanban-board" aria-label="Acquisition lifecycle Kanban board">
          {STATUS_OPTIONS.map((stage) => {
            const stageItems = filtered.filter((p) => p.status === stage);
            return (
              <section key={stage} className="kanban-col" aria-label={`${stage} stage (${stageItems.length})`}>
                <div className="kanban-col-head">
                  <span>{stage}</span>
                  <span className="badge badge-neutral">{stageItems.length}</span>
                </div>
                {stageItems.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', padding: '6px 2px' }}>No tracts</div>
                ) : (
                  stageItems.map((p) => (
                    <article key={p.id} className="kanban-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                        <strong style={{ fontSize: 12.5, lineHeight: 1.25 }}>{p.name}</strong>
                        <span className="mono badge badge-forest">{p.compositeScore}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                        {p.county} · {p.acreage > 0 ? `${p.acreage.toFixed(1)} ac` : 'Point'}
                        {p.historicDistrict && p.historicDistrict !== 'Outside Choctaw Districts' ? ` · ${p.historicDistrict}` : ''}
                      </div>
                      <label style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                        <span className="visually-hidden">Move {p.name} stage</span>
                        <select
                          value={p.status}
                          onChange={(e) => onQuickStatusChange(p.id, e.target.value as AcquisitionStatus)}
                          style={{ width: '100%', height: 26, fontSize: 11 }}
                        >
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                      <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
                        <button type="button" className="btn btn-sm btn-primary" style={{ flex: 1, minHeight: 26, fontSize: 11 }} onClick={() => onOpenDossier(p)}>
                          Dossier
                        </button>
                        <button type="button" className="btn btn-sm" style={{ minHeight: 26, padding: '0 7px' }} onClick={() => onFocusOnMap(p)} aria-label={`Locate ${p.name} on map`}>
                          <MapPin size={12} aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  ))
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-labelledby="pipeline-caption" className="table-wrapper">
          <table className="data-table">
            <caption id="pipeline-caption">Saved land acquisition candidates ({filtered.length} shown). Select checkboxes (up to 4) to compare side by side.</caption>
            <thead>
              <tr>
                <th scope="col" aria-label="Select for comparison">Cmp</th>
                <th scope="col">
                  <button type="button" className="sort-btn" onClick={() => toggleSort('name')}>Tract Name <ArrowUpDown size={12} aria-hidden="true" /></button>
                </th>
                <th scope="col">County / PLSS</th>
                <th scope="col">
                  <button type="button" className="sort-btn" onClick={() => toggleSort('acreage')}>Acres <ArrowUpDown size={12} aria-hidden="true" /></button>
                </th>
                <th scope="col">Status</th>
                <th scope="col">
                  <button type="button" className="sort-btn" onClick={() => toggleSort('compositeScore')}>Score <ArrowUpDown size={12} aria-hidden="true" /></button>
                </th>
                <th scope="col">
                  <button type="button" className="sort-btn" onClick={() => toggleSort('rivercaneScore')}>RC <ArrowUpDown size={12} aria-hidden="true" /></button>
                </th>
                <th scope="col">
                  <button type="button" className="sort-btn" onClick={() => toggleSort('culturalScore')}>CS <ArrowUpDown size={12} aria-hidden="true" /></button>
                </th>
                <th scope="col">Checklist</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                    No candidate parcels match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const done = p.checklist.filter((c) => c.completed).length;
                  const checked = selectedIds.includes(p.id);
                  return (
                    <tr key={p.id}>
                      <td data-label="Compare">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name} for comparison`}
                          checked={checked}
                          disabled={!checked && selectedIds.length >= 4}
                          onChange={() => toggleSelect(p.id)}
                          style={{ width: 16, height: 16, accentColor: 'var(--accent-forest)' }}
                        />
                      </td>
                      <th scope="row">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span>{p.name}</span>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {p.isSamplePoc && <span className="badge badge-gold">Sample PoC</span>}
                            {p.historicDistrict && p.historicDistrict !== 'Outside Choctaw Districts' && (
                              <span className="badge badge-neutral">{p.historicDistrict}</span>
                            )}
                            {(p.localContextLabels ?? []).map((id) => {
                              const meta = LOCAL_CONTEXT_LABELS.find((l) => l.id === id);
                              return <span key={id} className="badge badge-forest">{meta?.code ?? id}</span>;
                            })}
                          </div>
                        </div>
                      </th>
                      <td data-label="County / PLSS">
                        <div>{p.county}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{p.plssDescription || '—'}</div>
                      </td>
                      <td data-label="Acres" className="mono">{p.acreage > 0 ? p.acreage.toFixed(1) : 'Point'}</td>
                      <td data-label="Status">
                        <span className={p.status === 'Acquired' ? 'badge badge-ok' : p.status === 'THPO Review' ? 'badge badge-earth' : 'badge badge-river'}>
                          {p.status}
                        </span>
                      </td>
                      <td data-label="Score" className="mono" style={{ fontWeight: 700, color: 'var(--accent-forest)' }}>{p.compositeScore}</td>
                      <td data-label="RC" className="mono">{p.rivercaneScore}</td>
                      <td data-label="CS" className="mono">{p.culturalScore}</td>
                      <td data-label="Checklist" className="mono">{done}/{p.checklist.length}</td>
                      <td data-label="Actions" style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenDossier(p)}>
                            <Eye size={13} aria-hidden="true" />
                            <span>Dossier</span>
                          </button>
                          <button type="button" className="btn btn-sm" onClick={() => onFocusOnMap(p)} aria-label={`View ${p.name} on map`}>
                            <MapPin size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={reScreeningId === p.id}
                            onClick={() => onReScreenParcel(p)}
                            aria-label={`Re-screen ${p.name} live`}
                            title="Re-screen live against 15 public APIs"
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
      )}
    </div>
  );
}
