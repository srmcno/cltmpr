import { CHOCTAW_COUNTIES, LANDMARK_PRESETS } from '@shared/choctawData.ts';
import { BookOpen, MapPinned, Compass, Database, FileSpreadsheet, Moon, ShieldCheck, Sprout, Sun, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

export type ActiveTab = 'map' | 'atlas' | 'pipeline' | 'flora' | 'methodology';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onQuickJump: (lat: number, lon: number, zoom: number, preset?: 'rivercane' | 'lidar' | 'terrain', label?: string) => void;
  storageMode: 'supabase' | 'local';
  isSupabaseConfigured: boolean;
  userEmail: string | null;
  parcelCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onOpenSovereignty: () => void;
}

export function Header({
  activeTab,
  onTabChange,
  onQuickJump,
  storageMode,
  isSupabaseConfigured,
  userEmail,
  parcelCount,
  theme,
  onToggleTheme,
  onOpenAuth,
  onOpenSovereignty,
}: HeaderProps) {
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleJumpChange = (value: string) => {
    if (!value) return;
    const [kind, id] = value.split(':');
    if (kind === 'landmark') {
      const lm = LANDMARK_PRESETS.find((l) => l.id === id);
      if (lm) {
        onQuickJump(lm.center.lat, lm.center.lon, lm.zoom, lm.recommendedPreset, lm.name);
        onTabChange('map');
      }
    } else if (kind === 'county') {
      const c = CHOCTAW_COUNTIES.find((ct) => ct.fips === id);
      if (c) {
        onQuickJump(c.center.lat, c.center.lon, 11, undefined, `${c.name} County`);
        onTabChange('map');
      }
    }
  };

  return (
    <header className="app-header">
      <div className="brand-group">
        <img className="brand-mark" src="/seal-white.png" alt="Great Seal of the Choctaw Nation" />
        <div className="brand-title">
          <h1>Tribal Land Reclamation</h1>
          <span className="brand-subtitle">Choctaw Nation of Oklahoma</span>
        </div>
      </div>

      <nav className="primary-nav" aria-label="Primary" role="tablist">
        <button type="button" role="tab" aria-selected={activeTab === 'map'} className="nav-tab" onClick={() => onTabChange('map')}>
          <Compass size={15} aria-hidden="true" />
          <span>Map</span>
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'atlas'} className="nav-tab" onClick={() => onTabChange('atlas')}>
          <MapPinned size={16} aria-hidden="true" /><span>Counties</span>
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'pipeline'} className="nav-tab" onClick={() => onTabChange('pipeline')}>
          <FileSpreadsheet size={15} aria-hidden="true" />
          <span>Tracts{parcelCount>0?' · '+parcelCount:''}</span>
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'flora'} className="nav-tab" onClick={() => onTabChange('flora')}>
          <Sprout size={15} aria-hidden="true" />
          <span>Flora</span>
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'methodology'} className="nav-tab" onClick={() => onTabChange('methodology')}>
          <BookOpen size={15} aria-hidden="true" />
          <span>Guide</span>
        </button>
      </nav>

      <div className="header-controls">
        {!isOnline && (
          <span className="badge badge-warn" role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <WifiOff size={12} aria-hidden="true" />
            Offline Field Mode
          </span>
        )}
        <label htmlFor="quick-jump-select" className="visually-hidden">
          Jump to study area or county
        </label>
        <select
          id="quick-jump-select"
          className="quick-jump-select"
          defaultValue=""
          onChange={(e) => {
            handleJumpChange(e.target.value);
            e.target.value = '';
          }}
        >
          <option value="">Quick jump…</option>
          <optgroup label="Study Corridors">
            {LANDMARK_PRESETS.map((lm) => (
              <option key={lm.id} value={`landmark:${lm.id}`}>
                {lm.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Study counties">
            {CHOCTAW_COUNTIES.map((c) => (
              <option key={c.fips} value={`county:${c.fips}`}>
                {c.name} County ({c.seat})
              </option>
            ))}
          </optgroup>
        </select>

        <button
          type="button"
          className="header-btn"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'light' ? 'dark satellite' : 'light'} mode`}
          title={`Switch to ${theme === 'light' ? 'dark satellite' : 'light'} mode`}
        >
          {theme === 'light' ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
        </button>

        <button type="button" className="header-btn" aria-label="Data use and sovereignty" onClick={onOpenSovereignty} title="Indigenous Data Sovereignty Guardrails">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>Data use</span>
        </button>

        <button type="button" className="header-btn" aria-label={userEmail?'Account':isSupabaseConfigured?'Sign in':'On-device storage'} onClick={onOpenAuth}>
          <Database size={14} aria-hidden="true" />
          <span>
            {userEmail ? userEmail.split('@')[0] : storageMode === 'supabase' ? 'Supabase' : isSupabaseConfigured ? 'Sign In' : 'On device'}
          </span>
        </button>
      </div>
    </header>
  );
}
