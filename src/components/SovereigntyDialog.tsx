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
        <h1 id="sovereignty-title">Public-Data PoC &amp; Sovereignty Guardrails</h1>
        <button type="button" className="btn btn-icon" aria-label="Close sovereignty notice" onClick={() => dialogRef.current?.close('')}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog-body" style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
        <p>
          <strong>CLTMPR is an independent proof of concept built exclusively on public federal and state geospatial datasets</strong> (USGS 3DEP, USDA SSURGO, USGS NHD, USFWS NWI, BLM PLSS, Census TIGERweb, GBIF, and MRLC NLCD).
        </p>
        <div className="disclaimer-box">
          <strong>Key Protections &amp; Limitations</strong>
          <span>• Does NOT contain or expose restricted Oklahoma Archaeological Survey (OAS) or Choctaw Nation THPO site records.</span>
          <span>• Cultural sensitivity scores highlight flood-free alluvial landforms and historic survey contexts—never confirmed burial or artifact locations.</span>
          <span>• For real-world land acquisition, consult the Choctaw Nation Historic Preservation Department (THPO) and Land &amp; Title Office inside a private access-controlled instance.</span>
          <span>• Included Supabase schema enforces Postgres Row-Level Security isolating <code>thpo_restricted</code> rows strictly to authorized <code>thpo_reviewer</code> and <code>admin</code> roles.</span>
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
