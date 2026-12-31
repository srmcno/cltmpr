import { attachDialogLightDismiss } from '@/lib/dialogFallback.ts';
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface SovereigntyDialogProps {
  open: boolean;
  onClose: () => void;
}

export function SovereigntyDialog({ open, onClose }: SovereigntyDialogProps) {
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
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close('');
  }, [open]);

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby="sovereignty-title" style={{ maxWidth: 560 }}>
      <div className="dialog-header">
        <h1 id="sovereignty-title">Data use &amp; Tribal sovereignty</h1>
        <button type="button" className="btn btn-icon" aria-label="Close sovereignty notice" onClick={() => dialogRef.current?.close('')}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog-body" style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
        <p>
          This public planning tool combines public agency maps with regional Supabase data. Only screen public locations. Coordinates are sent to public map services. Saved tracts in local mode are visible to other users of this browser profile.
        </p>
        <div className="disclaimer-box">
          <strong>CARE Principles, ARPA / NHPA §304 &amp; Export Guardrails</strong>
          <span>• Does NOT contain or expose restricted Oklahoma Archaeological Survey (OAS) or Choctaw Nation THPO site records.</span>
          <span>• Cultural sensitivity scores highlight flood-free alluvial landforms and historic survey contexts — never confirmed burial or artifact locations.</span>
          <span>• Setting Tracts exports (GPX/KML/GeoJSON/CSV) to <strong>External Redacted</strong> strips <code>thpo_restricted</code> tracts and generalizes <code>tk-cs</code>, <code>internal_acquisition</code>, and high-cultural-sensitivity (CS ≥ 75) coordinates to 2 decimal places while omitting parcel rings and oral history notes.</span>
          <span>• Deep-link coordinate sharing is automatically disabled for sites with a high sensitivity score (75 or above) or protected tract labels.</span>
          <span>• For real-world Fee-to-Trust reclamation (2024 25 CFR Part 151), consult the Choctaw Nation Historic Preservation Department (THPO) and Land &amp; Title Office inside a private access-controlled instance.</span>
          <span>• Keep protected records in approved Tribal systems. Review every export before sharing. Generalized locations can still be identifiable.</span>
        </div>
      </div>
      <div className="dialog-footer">
        <button type="button" className="btn btn-sm btn-primary" autoFocus onClick={() => dialogRef.current?.close('')}>
          Understood
        </button>
      </div>
    </dialog>
  );
}
