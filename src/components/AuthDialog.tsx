import { attachDialogLightDismiss } from '@/lib/dialogFallback.ts';
import { isSupabaseConfigured, supabase } from '@/lib/supabase.ts';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface AuthDialogProps {
  open: boolean;
  userEmail: string | null;
  onClose: () => void;
  onAuthChanged: () => void;
}

export function AuthDialog({ open, userEmail, onClose, onAuthChanged }: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setStatus(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setStatus(error.message);
    } else {
      setStatus('Signed in successfully.');
      onAuthChanged();
      dialogRef.current?.close('');
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    onAuthChanged();
    dialogRef.current?.close('');
  };

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby="auth-dialog-title" style={{ maxWidth: 460 }}>
      <div className="dialog-header">
        <h1 id="auth-dialog-title">Storage &amp; Supabase Auth</h1>
        <button type="button" className="btn btn-icon" aria-label="Close storage dialog" onClick={() => dialogRef.current?.close('')}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog-body">
        {!isSupabaseConfigured ? (
          <>
            <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
              Running in <strong>Public PoC Local Mode</strong>. Your saved candidate tracts persist in this browser&apos;s <code>localStorage</code> and can be exported to GeoJSON or CSV anytime.
            </p>
            <div className="panel-box" style={{ background: 'var(--bg-canvas)', fontSize: 12 }}>
              <strong>To enable multi-user Supabase PostGIS + RLS:</strong>
              <ol style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                <li>Create a Supabase project and run <code>supabase/migrations/20261231000000_cltmpr_schema.sql</code>.</li>
                <li>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in Netlify or local <code>.env</code>.</li>
                <li>Redeploy — CLTMPR connects automatically.</li>
              </ol>
            </div>
          </>
        ) : userEmail ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ fontSize: 13 }}>
              Connected to Supabase PostGIS as <strong>{userEmail}</strong>.
            </p>
            <button type="button" className="btn" onClick={() => void handleSignOut()}>
              Sign Out
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSignIn(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </div>
            <div className="form-field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {status && <p role="alert" style={{ fontSize: 12, color: 'var(--status-err)' }}>{status}</p>}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign In to Supabase'}
            </button>
          </form>
        )}
      </div>
      <div className="dialog-footer">
        <button type="button" className="btn btn-sm" onClick={() => dialogRef.current?.close('')}>
          Close
        </button>
      </div>
    </dialog>
  );
}
