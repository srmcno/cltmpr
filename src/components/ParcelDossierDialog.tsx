import { LOCAL_CONTEXT_LABELS } from '@shared/choctawData.ts';
import { attachDialogLightDismiss } from '@/lib/dialogFallback.ts';
import { exportParcelsToGpx, exportParcelsToKml } from '@/lib/fieldExport.ts';
import type { AcquisitionStatus, CandidateParcel, LocalContextLabelId, SensitivityTier } from '@shared/types.ts';
import { Download, ExternalLink, MapPin, Printer, RefreshCw, Trash2, X } from 'lucide-react';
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

interface ParcelDossierDialogProps {
  parcel: CandidateParcel | null;
  onClose: () => void;
  onSave: (parcel: CandidateParcel) => void;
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
  const [draft, setDraft] = useState<CandidateParcel | null>(null);

  useEffect(() => {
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

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby="dossier-title">
      {draft && (
        <>
          <div className="dialog-header">
            <div>
              <h1 id="dossier-title">{draft.name}</h1>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <span className="badge badge-forest">{draft.county} County</span>
                <span className="badge badge-river">{draft.acreage > 0 ? `${draft.acreage.toFixed(1)} acres` : 'Point Candidate'}</span>
                {draft.isSamplePoc && <span className="badge badge-gold">Sample PoC Tract</span>}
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
                  <option value="public_poc">public_poc (Open PoC Data)</option>
                  <option value="internal_acquisition">internal_acquisition (Land Office / Analyst)</option>
                  <option value="thpo_restricted">thpo_restricted (THPO / Admin Only in Supabase)</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="dossier-acres">Estimated Acreage</label>
                <input id="dossier-acres" type="number" min={0} step={0.1} value={draft.acreage} onChange={(e) => setDraft({ ...draft, acreage: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
            </div>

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
                  placeholder="Historic community name, watershed note, or family allotment context…"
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
                <div className="panel-box-title"><span>Live Telemetry &amp; Archival Links</span></div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
                  Soil: <strong>{draft.screening.soil.muname ?? 'Unavailable'}</strong> · Flood: {draft.screening.soil.floodFrequency ?? 'N/A'} · OCC Wells:{' '}
                  <strong>{draft.screening.environmentalRisk?.riskLevel ?? 'N/A'}</strong> · FEMA: <strong>{draft.screening.femaFlood?.zone ?? 'N/A'}</strong>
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

          <div className="dialog-footer">
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginRight: 'auto', color: 'var(--status-err)', borderColor: '#e2b5b5' }}
              onClick={() => {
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
              onClick={() => downloadBlob(`${draft.id}.gpx`, exportParcelsToGpx([draft]), 'application/gpx+xml')}
            >
              <Download size={13} aria-hidden="true" />
              <span>GPX</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => downloadBlob(`${draft.id}.kml`, exportParcelsToKml([draft]), 'application/vnd.google-earth.kml+xml')}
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
            <button type="button" className="btn btn-sm" onClick={() => window.print()}>
              <Printer size={14} aria-hidden="true" />
              <span>Print Brief</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                onSave(draft);
                dialogRef.current?.close('');
              }}
            >
              Save Changes
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
