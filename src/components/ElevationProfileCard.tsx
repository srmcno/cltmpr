import type { ElevationTransectResult } from '@shared/types.ts';
import { Mountain, X } from 'lucide-react';

interface ElevationProfileCardProps {
  profile: ElevationTransectResult;
  onClear?: () => void;
}

const ZONE_COLOR: Record<ElevationTransectResult['samples'][number]['zone'], string> = {
  'Channel / Riparian Edge': '#0e6d94',
  'Active Floodplain (Cane Zone)': '#0d6e4c',
  'Flood-Free Terrace Bench': '#c46d1b',
  'Upland Slope': '#667882',
};

export function ElevationProfileCard({ profile, onClear }: ElevationProfileCardProps) {
  const w = 380;
  const h = 132;
  const padL = 36;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const minE = profile.minElevationFt;
  const spanE = Math.max(1, profile.maxElevationFt - minE);
  const maxD = Math.max(1, profile.totalDistanceFt);

  const pts = profile.samples.map((s) => ({
    x: padL + (s.distanceFt / maxD) * innerW,
    y: padT + innerH - ((s.elevationFt - minE) / spanE) * innerH,
    s,
  }));

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${(padT + innerH).toFixed(1)} L${padL},${(padT + innerH).toFixed(1)} Z`;

  return (
    <section className="panel-box" aria-label="Bare-earth LiDAR elevation transect">
      <div className="panel-box-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Mountain size={13} aria-hidden="true" style={{ color: 'var(--accent-earth)' }} />
          <span>3DEP Bare-Earth Valley Transect</span>
        </span>
        {onClear && (
          <button type="button" className="btn btn-sm" style={{ minHeight: 22, padding: '1px 6px' }} onClick={onClear} aria-label="Clear elevation profile">
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block', background: 'var(--bg-canvas)', borderRadius: 6 }}
        role="img"
        aria-label={`Elevation transect spanning ${profile.totalDistanceFt} feet horizontally with ${profile.reliefFt} feet vertical relief`}
      >
        <path d={areaD} fill="rgba(13, 110, 76, 0.14)" />
        <path d={lineD} fill="none" stroke="var(--accent-forest)" strokeWidth="2.2" />
        {pts.map((p) => (
          <circle key={p.s.index} cx={p.x} cy={p.y} r="3" fill={ZONE_COLOR[p.s.zone]}>
            <title>{`${p.s.distanceFt} ft · ${p.s.elevationFt} ft elev · ${p.s.slopeDeg}° · ${p.s.zone}`}</title>
          </circle>
        ))}
        <text x={padL - 4} y={padT + 4} textAnchor="end" fontSize="8.5" fill="var(--ink-muted)">
          {Math.round(profile.maxElevationFt)} ft
        </text>
        <text x={padL - 4} y={padT + innerH} textAnchor="end" fontSize="8.5" fill="var(--ink-muted)">
          {Math.round(profile.minElevationFt)} ft
        </text>
        <text x={padL} y={h - 6} fontSize="8.5" fill="var(--ink-muted)">
          0 ft
        </text>
        <text x={w - padR} y={h - 6} textAnchor="end" fontSize="8.5" fill="var(--ink-muted)">
          {profile.totalDistanceFt.toLocaleString()} ft
        </text>
      </svg>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7, fontSize: 10 }}>
        {(['Channel / Riparian Edge', 'Active Floodplain (Cane Zone)', 'Flood-Free Terrace Bench', 'Upland Slope'] as const).map((z) => (
          <span key={z} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--ink-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: ZONE_COLOR[z], display: 'inline-block' }} />
            {z.replace(' (Cane Zone)', '')}
          </span>
        ))}
      </div>

      <p style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 6 }}>
        <strong>Relief:</strong> {profile.reliefFt} ft · <strong>50-ft cane buffer:</strong> ≈ {profile.rivercaneBufferAcres50ft} ac. {profile.summary}
      </p>
    </section>
  );
}
