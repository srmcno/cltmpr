import { BriefButton } from './BriefButton.tsx';
import { LOCAL_CONTEXT_LABELS } from '@shared/choctawData.ts';
import { computeGrantStackEstimate } from '@shared/scoring.ts';
import { attachDialogLightDismiss } from '@/lib/dialogFallback.ts';
import { isSensitiveForExternalExport, exportParcelsToGpx, exportParcelsToKml } from '@/lib/fieldExport.ts';
import type { AcquisitionStatus, CandidateParcel, ExportSovereigntyMode, LocalContextLabelId, SensitivityTier } from '@shared/types.ts';
import { DollarSign, Download, ExternalLink, MapPin, Printer, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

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

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
}

function mercatorBbox(lat: number, lon: number, radiusM: number): string {
  const x = (lon * 20037508.34) / 180;
  const rad = (lat * Math.PI) / 180;
  const y = (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 20037508.34) / Math.PI;
  const dy = radiusM * 0.625;
  return `${(x - radiusM).toFixed(1)},${(y - dy).toFixed(1)},${(x + radiusM).toFixed(1)},${(y + dy).toFixed(1)}`;
}

interface ParcelDossierDialogProps {
  parcel: CandidateParcel | null;
  onClose: () => void;
  onSave: (parcel: CandidateParcel) => Promise<void>;
  onDelete: (id: string) => void;
  onFocusOnMap: (parcel: CandidateParcel) => void;
  onReScreen: (parcel: CandidateParcel) => void;
  reScreening: boolean;
}

export function ParcelDossierDialog({
  parcel,
  onClose,
  onSave,
  onDelete,
  onFocusOnMap,
  onReScreen,
  reScreening,
}: ParcelDossierDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [saveError,setSaveError]=useState('');
  const [draft, setDraft] = useState<CandidateParcel | null>(null);

  useEffect(() => {
    setSaveError('');
    setDraft(
      parcel
        ? {
            ...parcel,
            checklist: parcel.checklist.map((c) => ({ ...c })),
            localContextLabels: [...(parcel.localContextLabels ?? [])],
          }
        : null,
    );
  }, [parcel]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const detach = attachDialogLightDismiss(dialog);
    const onDialogClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', onDialogClose);
    return () => {
      detach();
      dialog.removeEventListener('close', onDialogClose);
    };
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (parcel && !dialog.open) dialog.showModal();
    else if (!parcel && dialog.open) dialog.close('');
  }, [parcel]);

  const handleToggleChecklist = (itemId: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      checklist: draft.checklist.map((c) => (c.id === itemId ? { ...c, completed: !c.completed } : c)),
    });
  };

  const handleToggleLabel = (id: LocalContextLabelId) => {
    if (!draft) return;
    const curr = draft.localContextLabels ?? [];
    setDraft({
      ...draft,
      localContextLabels: curr.includes(id) ? curr.filter((x) => x !== id) : [...curr, id],
    });
  };

  const completedCount = draft ? draft.checklist.filter((c) => c.completed).length : 0;

  const priced=draft&&(draft.askingPriceTotal!=null||(draft.acreage>0&&draft.estimatedPricePerAcre!=null));
  const grantEstimate = draft
    ? computeGrantStackEstimate({
        acreage: draft.acreage,
        pricePerAcre: draft.estimatedPricePerAcre ?? 0,
        askingPriceTotal: draft.askingPriceTotal,
        rivercaneScore: draft.rivercaneScore,
        culturalScore: draft.culturalScore,
        inReservation: draft.screening ? draft.screening.boundary.inChoctawReservation : true,
        isSfhaOrWetland: draft.screening
          ? Boolean(draft.screening.femaFlood?.isSpecialFloodHazardArea || draft.screening.wetlands.wetlandsWithin1km > 0)
          : draft.rivercaneScore >= 72,
        hasImpairedWater: Boolean(draft.screening?.impairedWaters?.hasImpairedWaterWithin5km),
        hasCriticalHabitat: Boolean(draft.screening?.criticalHabitat?.hasCriticalHabitatWithin5km),
      })
    : null;

  const exportMode: ExportSovereigntyMode =
    draft && isSensitiveForExternalExport(draft)
      ? 'external_redacted'
      : 'internal_exact';

  const shouldGeneralizePrintCoords = Boolean(
    draft && isSensitiveForExternalExport(draft),
  );

  const printPanels = draft && !shouldGeneralizePrintCoords
    ? (() => {
        const bbox = mercatorBbox(draft.centroid.lat, draft.centroid.lon, 600);
        const common = `bbox=${encodeURIComponent(bbox)}&bboxSR=3857&imageSR=3857&size=480,300&format=jpg&f=image`;
        const commonPng = `bbox=${encodeURIComponent(bbox)}&bboxSR=3857&imageSR=3857&size=480,300&format=png32&f=image`;
        return [
          {
            title: 'Satellite (Esri Imagery)',
            url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?${common}`,
          },
          {
            title: 'NAIP Color-Infrared (CIR)',
            url: `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?${common}&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'FalseColorComposite' }))}`,
          },
          {
            title: '3DEP LiDAR Hillshade',
            url: `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?${commonPng}&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'Hillshade Multidirectional' }))}`,
          },
          {
            title: '3DEP Slope Map',
            url: `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?${commonPng}&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'Slope Map' }))}`,
          },
        ];
      })()
    : [];

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby="dossier-title">
      {draft && (
        <>
          <div className="dialog-header">
            <div>
              <h1 id="dossier-title">{draft.name}</h1>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <span className="badge badge-forest">{draft.county} County</span>
                {draft.historicDistrict && draft.historicDistrict !== 'Outside Choctaw Districts' && (
                  <span className="badge badge-earth">{draft.historicDistrict} District</span>
                )}
                <span className="badge badge-river">{draft.acreage > 0 ? `${draft.acreage.toFixed(1)} acres` : 'Point Candidate'}</span>
                {draft.isSamplePoc && <span className="badge badge-gold">Demo tract</span>}
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{draft.plssDescription}</span>
              </div>
            </div>
            <button type="button" className="btn btn-icon no-print" aria-label="Close dossier" onClick={() => dialogRef.current?.close('')}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="dialog-body">
            <div className="score-sub-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              <div className="score-mini">
                <div className="score-mini-label">Composite</div>
                <div className="score-mini-val" style={{ color: 'var(--accent-forest)' }}>{draft.compositeScore}</div>
              </div>
              <div className="score-mini">
                <div className="score-mini-label">Rivercane</div>
                <div className="score-mini-val" style={{ color: 'var(--accent-forest)' }}>{draft.rivercaneScore}</div>
              </div>
              <div className="score-mini">
                <div className="score-mini-label">Cultural</div>
                <div className="score-mini-val" style={{ color: 'var(--accent-earth)' }}>{draft.culturalScore}</div>
              </div>
              <div className="score-mini">
                <div className="score-mini-label">Feasibility</div>
                <div className="score-mini-val" style={{ color: 'var(--accent-river)' }}>{draft.feasibilityScore}</div>
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="dossier-name">Tract Name</label>
                <input id="dossier-name" type="text" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoFocus />
              </div>
              <div className="form-field">
                <label htmlFor="dossier-status">Acquisition Status</label>
                <select id="dossier-status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as AcquisitionStatus })}>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="dossier-tier">Data Sovereignty Tier</label>
                <select id="dossier-tier" value={draft.sensitivityTier} onChange={(e) => setDraft({ ...draft, sensitivityTier: e.target.value as SensitivityTier })}>
                  <option value="public_poc">Public screening</option>
                  <option value="internal_acquisition">Internal • generalize external location</option>
                  <option value="thpo_restricted">Restricted • exclude from external exports</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="dossier-acres">Estimated Acreage</label>
                <input id="dossier-acres" type="number" min={0} step={0.1} value={draft.acreage} onChange={(e) => setDraft({ ...draft, acreage: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
            </div>

            <section className="regional-box">
              <h3>Field plan</h3>
              <div className="field-plan">
                <label>Next action<input placeholder="e.g. Verify access with realty staff" value={draft.nextAction??''} onChange={e=>setDraft({...draft,nextAction:e.target.value})}/></label>
                <label>Follow up by<input type="date" value={draft.followUpDate??''} onChange={e=>setDraft({...draft,followUpDate:e.target.value})}/></label>
              </div>
              <div className="field-checks">
                {['Access confirmed','Boundary reviewed','Drainage checked','Vegetation recorded','Disturbance documented','Follow-up logged'].map(label=><label key={label}>
                <input type="checkbox" checked={draft.fieldChecks?.includes(label)??false} onChange={e=>{const old=draft.fieldChecks??[];setDraft({...draft,fieldChecks:e.target.checked?[...old,label]:old.filter(k=>k!==label)})}}/>{label}</label>)}
              </div>
              <p>Record only non-sensitive observations. Save changes to update the follow-up list in Tracts.</p>
            </section>
            {/* Reclamation Capital & Federal Grant-Stack Estimator */}
            {grantEstimate && (
              <section className="panel-box" aria-label="Reclamation Capital and Federal Grant-Stack Estimator">
                <div className="panel-box-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <DollarSign size={14} aria-hidden="true" style={{ color: 'var(--accent-forest)' }} />
                    <span>Cost scenario · unconfirmed funding</span>
                  </span>
                  <span className="badge badge-neutral">{priced?'Illustration only':'Enter a price'}</span>
                </div>
                <div className="form-grid" style={{ marginBottom: 10 }}>
                  <div className="form-field">
                    <label htmlFor="dossier-price-acre">Estimated $/Acre</label>
                    <input
                      id="dossier-price-acre"
                      type="number"
                      min={0}
                      step={50}
                      placeholder="Unknown" value={draft.estimatedPricePerAcre ?? ''}
                      onChange={(e) => setDraft({ ...draft, estimatedPricePerAcre:e.target.value===''?undefined:Math.max(0,Number(e.target.value)) })}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="dossier-asking-total">Total Asking Price Override ($)</label>
                    <input
                      id="dossier-asking-total"
                      type="number"
                      min={0}
                      step={1000}
                      placeholder="Optional override"
                      value={draft.askingPriceTotal ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraft({ ...draft, askingPriceTotal: raw === '' ? undefined : Math.max(0, Number(raw) || 0) });
                      }}
                    />
                  </div>
                </div>
                {priced&&<><p className="fine">Illustrative assumptions only. No award, appraisal, program eligibility or combined funding has been verified.</p>
                <div className="telemetry-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))' }}>
                  <div className="telemetry-cell">
                    <div className="telemetry-key">Gross Acquisition Cost</div>
                    <div className="telemetry-val mono">{formatUsd(grantEstimate.grossCost)}</div>
                  </div>
                  <div className="telemetry-cell">
                    <div className="telemetry-key">NRCS WRE Offset</div>
                    <div className="telemetry-val mono" style={{ color: 'var(--accent-forest)' }}>−{formatUsd(grantEstimate.wreEasementOffset)}</div>
                  </div>
                  <div className="telemetry-cell">
                    <div className="telemetry-key">EQIP (90%) / EPA 319</div>
                    <div className="telemetry-val mono" style={{ color: 'var(--accent-forest)' }}>−{formatUsd(grantEstimate.eqipAnd319CostShare)}</div>
                  </div>
                  <div className="telemetry-cell">
                    <div className="telemetry-key">USFWS TWG + NPS HPF</div>
                    <div className="telemetry-val mono" style={{ color: 'var(--accent-forest)' }}>−{formatUsd(grantEstimate.wildlifeAndHeritageGrants)}</div>
                  </div>
                  <div className="telemetry-cell" style={{ background: 'rgba(13, 110, 76, 0.08)' }}>
                    <div className="telemetry-key">Net Tribal Capital</div>
                    <div className="telemetry-val mono" style={{ color: 'var(--accent-forest)', fontWeight: 800 }}>
                      {formatUsd(grantEstimate.netTribalCapital)}
                    </div>
                  </div>
                </div>
                <ul style={{ margin: '8px 0 0', paddingLeft: 16, fontSize: 11, color: 'var(--ink-muted)' }}>
                  {grantEstimate.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul></>}
              </section>
            )}

            {/* Local Contexts TK / BC Governance Labels */}
            <section className="panel-box">
              <div className="panel-box-title">
                <span>Local Contexts TK / BC Stewardship Labels</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {LOCAL_CONTEXT_LABELS.map((lbl) => {
                  const active = (draft.localContextLabels ?? []).includes(lbl.id);
                  return (
                    <button
                      key={lbl.id}
                      type="button"
                      className="tk-chip"
                      aria-pressed={active}
                      title={lbl.description}
                      onClick={() => handleToggleLabel(lbl.id)}
                    >
                      <span>{lbl.code}</span>
                      <span style={{ fontWeight: 400 }}>{lbl.name}</span>
                    </button>
                  );
                })}
              </div>
              <div className="form-field">
                <label htmlFor="dossier-place-context">Choctaw Place-Name / Oral History Context (Optional)</label>
                <input
                  id="dossier-place-context"
                  type="text"
                  placeholder="Public watershed or land-use reference only"
                  value={draft.choctawPlaceContext ?? ''}
                  onChange={(e) => setDraft({ ...draft, choctawPlaceContext: e.target.value })}
                />
              </div>
            </section>

            <div className="form-field">
              <label htmlFor="dossier-notes">Stewardship &amp; Acquisition Notes</label>
              <textarea id="dossier-notes" rows={3} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
            </div>

            <section className="panel-box">
              <div className="panel-box-title">
                <span>BIA Fee-to-Trust &amp; Due Diligence Checklist (25 CFR Part 151)</span>
                <span className="badge badge-forest">{completedCount}/{draft.checklist.length} Done</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {draft.checklist.map((item) => (
                  <label key={item.id} className="checklist-item" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={item.completed} onChange={() => handleToggleChecklist(item.id)} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                        {item.label} <span className="badge badge-neutral" style={{ marginLeft: 4 }}>{item.cfrRef}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{item.notes}</div>
                    </div>
                  </label>
                ))}
              </div>
            </section>

            {draft.screening && (
              <section className="panel-box">
                <div className="panel-box-title"><span>Saved findings &amp; archival links</span></div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
                  Soil: <strong>{draft.screening.soil.muname ?? 'Unavailable'}</strong> · Land Cover: <strong>{draft.screening.landCover?.nlcdClass ?? 'N/A'}</strong> ({draft.screening.landCover?.treeCanopyPct ?? '—'}% canopy) · Road: <strong>{draft.screening.roadAccess?.accessClass ?? 'N/A'}</strong> · OCC Wells: <strong>{draft.screening.environmentalRisk?.riskLevel ?? 'N/A'}</strong> · FEMA: <strong>{draft.screening.dataSources.find(x=>x.id==='fema-nfhl')?.status==='ok'?draft.screening.femaFlood.zone:'Unverified'}</strong>
                </div>
                <div className="links-grid">
                  <a className="link-tile" href={draft.screening.researchLinks.blmGloPlats} target="_blank" rel="noreferrer">
                    <span>BLM GLO 1895 Plats</span><ExternalLink size={12} aria-hidden="true" />
                  </a>
                  <a className="link-tile" href={draft.screening.researchLinks.okMaps} target="_blank" rel="noreferrer">
                    <span>OKMaps 1930s–50s Aerials</span><ExternalLink size={12} aria-hidden="true" />
                  </a>
                </div>
              </section>
            )}
          </div>

          {saveError&&<div className="coverage limited" role="alert">{saveError}</div>}
          <div className="dialog-footer">
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginRight: 'auto', color: 'var(--status-err)', borderColor: '#e2b5b5' }}
              onClick={() => {
                if(!window.confirm('Remove this tract and its saved notes?'))return;
                onDelete(draft.id);
                dialogRef.current?.close('');
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Remove</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title={exportMode === 'external_redacted' ? 'Exported redacted per TK-CS / THPO Restricted tier' : 'Export exact GPS waypoint & perimeter'}
              onClick={() => downloadBlob(`${draft.id}.gpx`, exportParcelsToGpx([draft], exportMode), 'application/gpx+xml')}
            >
              <Download size={13} aria-hidden="true" />
              <span>GPX</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title={exportMode === 'external_redacted' ? 'Exported redacted per TK-CS / THPO Restricted tier' : 'Export exact KML placemark & perimeter'}
              onClick={() => downloadBlob(`${draft.id}.kml`, exportParcelsToKml([draft], exportMode), 'application/vnd.google-earth.kml+xml')}
            >
              <Download size={13} aria-hidden="true" />
              <span>KML</span>
            </button>
            <button type="button" className="btn btn-sm" disabled={reScreening} onClick={() => onReScreen(draft)}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>{reScreening ? 'Re-Screening…' : 'Re-Screen'}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onFocusOnMap(draft);
                dialogRef.current?.close('');
              }}
            >
              <MapPin size={14} aria-hidden="true" />
              <span>Locate</span>
            </button>
            <BriefButton parcel={draft}/>
            <button type="button" className="btn btn-sm" disabled={draft.sensitivityTier==='thpo_restricted'} onClick={() => window.print()}>
              <Printer size={14} aria-hidden="true" />
              <span>Print Brief</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={async () => {
                try{await onSave(draft)}catch{setSaveError('Unable to save. Check browser storage and retry.');return}
                dialogRef.current?.close('');
              }}
            >
              Save Changes
            </button>
          </div>

          {/* Dedicated Executive Print Brief Packet (visible only in @media print) */}
          <div className="print-brief-sheet" aria-hidden="true">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #0d231c', paddingBottom: 8 }}>
              <div>
                <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#0d6e4c', fontWeight: 700 }}>
                  Choctaw Nation Tribal Land Reclamation · 25 CFR Part 151 Screening Packet
                </div>
                <h1>{shouldGeneralizePrintCoords?'Generalized tract':draft.name}</h1>
                <div style={{ fontSize: 11, color: '#333' }}>
                  {draft.county} County, OK · District: {draft.historicDistrict ?? 'Unclassified'} · PLSS: {shouldGeneralizePrintCoords?'Withheld':draft.plssDescription || 'Pending'}
                </div>
                <div style={{ fontSize: 10, color: '#555', marginTop: 2 }}>
                  Coordinates:{' '}
                  {shouldGeneralizePrintCoords
                    ? 'Withheld'
                    : `${draft.centroid.lat.toFixed(5)}°N, ${Math.abs(draft.centroid.lon).toFixed(5)}°W`}{' '}
                  · Acreage: {draft.acreage.toFixed(1)} ac · Status: {draft.status}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 10, color: '#555' }}>
                <div><strong>Tribal Land Reclamation · Planning draft</strong></div>
                <div>Generated: {new Date().toLocaleDateString('en-US')}</div>
                <div>Tier: {draft.sensitivityTier}</div>
              </div>
            </div>

            <h2>Field plan</h2>
            {!shouldGeneralizePrintCoords&&<p>{draft.nextAction||'Next action pending'} · {draft.followUpDate||'No due date'}</p>}
            <p>{draft.fieldChecks?.join(' · ')||'No field checks recorded'}</p>
            <p>{draft.screening?'Screened '+draft.screening.timestamp.slice(0,10)+' · Verify '+(draft.screening.dataSources.filter(x=>x.status==='error'||x.status==='fallback'||(x.id==='fema-nfhl'&&x.status!=='ok')).map(x=>x.agency).join(', ')||'agency records before use'):'Screening pending'}</p>
            <h2>Screening Scores</h2>
            <div className="print-grid-4">
              <div className="print-kpi"><div>Composite</div><strong style={{ fontSize: 18 }}>{draft.compositeScore}/100</strong></div>
              <div className="print-kpi"><div>Rivercane &amp; Flora</div><strong style={{ fontSize: 18 }}>{draft.rivercaneScore}/100</strong></div>
              <div className="print-kpi"><div>Cultural Sensitivity</div><strong style={{ fontSize: 18 }}>{draft.culturalScore}/100</strong></div>
              <div className="print-kpi"><div>Feasibility / ESA</div><strong style={{ fontSize: 18 }}>{draft.feasibilityScore}/100</strong></div>
            </div>

            {!shouldGeneralizePrintCoords&&<h2>Satellite and terrain · 600 m radius</h2>}
            <div className="print-grid-4">
              {printPanels.map((p) => (
                <div key={p.title} className="print-img-card">
                  <img src={p.url} alt={p.title} />
                  <div style={{ padding: '3px 5px', fontSize: 9.5, fontWeight: 700, background: '#f4f7f5' }}>{p.title}</div>
                </div>
              ))}
            </div>

            <div className="print-grid-2">
              <div>
                <h2>Illustrative costs · funding unverified</h2>
                {!priced&&<p>Price unknown</p>}
                {priced&&grantEstimate && (
                  <div style={{ fontSize: 10.5, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div><strong>Gross Cost:</strong> {formatUsd(grantEstimate.grossCost)}</div>
                    <div><strong>NRCS WRE Offset:</strong> −{formatUsd(grantEstimate.wreEasementOffset)}</div>
                    <div><strong>EQIP / EPA 319:</strong> −{formatUsd(grantEstimate.eqipAnd319CostShare)}</div>
                    <div><strong>USFWS TWG / NPS HPF:</strong> −{formatUsd(grantEstimate.wildlifeAndHeritageGrants)}</div>
                    <div><strong>Net Tribal Capital:</strong> {formatUsd(grantEstimate.netTribalCapital)} ({grantEstimate.leverageMultiplier.toFixed(2)}× leverage)</div>
                  </div>
                )}
              </div>
              <div>
                <h2>Environmental screening summary</h2>
                {draft.screening ? (
                  <div style={{ fontSize: 10.5, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div><strong>Soil (SSURGO):</strong> {draft.screening.soil.muname ?? 'N/A'} ({draft.screening.soil.drainageClass ?? '—'})</div>
                    <div><strong>Land Cover (NLCD):</strong> {draft.screening.landCover?.nlcdClass ?? 'N/A'} · Canopy {draft.screening.landCover?.treeCanopyPct ?? '—'}%</div>
                    <div><strong>Road Access (TIGERweb):</strong> {draft.screening.roadAccess?.accessClass ?? 'N/A'}</div>
                    <div><strong>OCC Wells / EPA FRS:</strong> {draft.screening.environmentalRisk?.riskLevel ?? 'Unknown'} / {draft.screening.dataSources.some(x=>x.id==='epa-frs'&&x.status==='error')?'Unknown':draft.screening.epaFacilities?.brownfieldOrSuperfundCount??'Unknown'} brownfield(s)</div>
                    <div><strong>FEMA / USFWS ESA:</strong> {draft.screening.dataSources.find(x=>x.id==='fema-nfhl')?.status==='ok'?draft.screening.femaFlood.zone:'Unverified'} / {draft.screening.dataSources.some(x=>x.id==='usfws-ch'&&x.status==='error')?'Unverified':draft.screening.criticalHabitat?.hasCriticalHabitatWithin5km ? 'Critical Habitat ≤5 km' : 'None ≤5 km'}</div>
                  </div>
                ) : (
                  <div style={{ fontSize: 10.5, color: '#555' }}>Pending screening refresh.</div>
                )}
              </div>
            </div>

            <h2>25 CFR Part 151 Fee-to-Trust Checklist ({completedCount}/{draft.checklist.length} Complete)</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, fontSize: 10 }}>
              {draft.checklist.map((item) => (
                <div key={item.id}>
                  [{item.completed ? 'X' : ' '}] <strong>{item.label}</strong> ({item.cfrRef})
                </div>
              ))}
            </div>

            <p style={{ marginTop: 12, fontSize: 9.5, color: '#444', borderTop: '1px solid #ccc', paddingTop: 6 }}>
              <strong>ARPA / NHPA §304 / CARE Data Sovereignty Notice:</strong> Generated from public federal and state geospatial datasets only.
              Does not contain or disclose protected Oklahoma Archaeological Survey (OAS) or Choctaw Nation THPO site records.
              Verify all boundaries, title, mineral severance, and cultural clearances internally prior to closing or ground disturbance.
            </p>

            <div className="print-signoff">
              <div className="print-line">Choctaw Nation Land Office / Acquisition Lead — Signature &amp; Date</div>
              <div className="print-line">Choctaw Nation Historic Preservation (THPO) — Review &amp; Date</div>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}
