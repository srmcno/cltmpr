import { LOCAL_CONTEXT_LABELS } from '@shared/choctawData.ts';
import { attachDialogLightDismiss } from '@/lib/dialogFallback.ts';
import type { CandidateParcel } from '@shared/types.ts';
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface CompareParcelsDialogProps {
  parcels: CandidateParcel[];
  open: boolean;
  onClose: () => void;
}

export function CompareParcelsDialog({ parcels, open, onClose }: CompareParcelsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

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
    if (open && parcels.length >= 2 && !dialog.open) dialog.showModal();
    if ((!open || parcels.length < 2) && dialog.open) dialog.close('');
  }, [open, parcels.length]);

  const maxOf = (fn: (p: CandidateParcel) => number) => Math.max(...parcels.map(fn));

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby="compare-title" style={{ maxWidth: 960 }}>
      <div className="dialog-header">
        <div>
          <h1 id="compare-title">Side-by-Side Tract Comparison</h1>
          <p style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
            Comparing {parcels.length} candidate parcels across priority scores, scale, risk, and stewardship readiness.
          </p>
        </div>
        <button type="button" className="btn btn-icon" aria-label="Close comparison" onClick={() => dialogRef.current?.close('')}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog-body">
        <div tabIndex={0} role="region" aria-label="Tract comparison matrix" className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Metric</th>
                {parcels.map((p) => (
                  <th key={p.id} scope="col">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Composite Score</th>
                {parcels.map((p) => {
                  const best = p.compositeScore === maxOf((x) => x.compositeScore);
                  return (
                    <td key={p.id} className="mono" style={{ fontWeight: 700, color: best ? 'var(--status-ok)' : undefined }}>
                      {p.compositeScore}/100 {best ? '★' : ''}
                    </td>
                  );
                })}
              </tr>
              <tr>
                <th scope="row">Rivercane &amp; Flora</th>
                {parcels.map((p) => {
                  const best = p.rivercaneScore === maxOf((x) => x.rivercaneScore);
                  return (
                    <td key={p.id} className="mono" style={{ fontWeight: best ? 700 : 400 }}>
                      {p.rivercaneScore}/100
                    </td>
                  );
                })}
              </tr>
              <tr>
                <th scope="row">Cultural Sensitivity</th>
                {parcels.map((p) => {
                  const best = p.culturalScore === maxOf((x) => x.culturalScore);
                  return (
                    <td key={p.id} className="mono" style={{ fontWeight: best ? 700 : 400 }}>
                      {p.culturalScore}/100
                    </td>
                  );
                })}
              </tr>
              <tr>
                <th scope="row">Feasibility &amp; ESA</th>
                {parcels.map((p) => (
                  <td key={p.id} className="mono">
                    {p.feasibilityScore}/100
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">County / PLSS</th>
                {parcels.map((p) => (
                  <td key={p.id}>
                    <div>{p.county} County</div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{p.plssDescription || '—'}</div>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Acreage</th>
                {parcels.map((p) => (
                  <td key={p.id} className="mono">
                    {p.acreage > 0 ? `${p.acreage.toFixed(1)} ac` : 'Point'}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Status</th>
                {parcels.map((p) => (
                  <td key={p.id}>
                    <span className="badge badge-river">{p.status}</span>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">25 CFR Checklist</th>
                {parcels.map((p) => (
                  <td key={p.id} className="mono">
                    {p.checklist.filter((c) => c.completed).length}/{p.checklist.length} done
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">TK / BC Labels</th>
                {parcels.map((p) => (
                  <td key={p.id}>
                    {p.localContextLabels?.length ? (
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {p.localContextLabels.map((id) => {
                          const meta = LOCAL_CONTEXT_LABELS.find((l) => l.id === id);
                          return (
                            <span key={id} className="badge badge-forest">
                              {meta?.code ?? id}
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--ink-muted)' }}>None assigned</span>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="dialog-footer">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => dialogRef.current?.close('')}>
          Close Comparison
        </button>
      </div>
    </dialog>
  );
}
