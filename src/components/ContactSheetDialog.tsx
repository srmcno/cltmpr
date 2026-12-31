import { WAYBACK_VINTAGES } from '@shared/choctawData.ts';
import { attachDialogLightDismiss } from '@/lib/dialogFallback.ts';
import type { ScreeningResult } from '@shared/types.ts';
import { Eye, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface ContactSheetDialogProps {
  result: ScreeningResult | null;
  open: boolean;
  onClose: () => void;
}

/**
 * Computes Web Mercator (EPSG:3857) bounding box centered on (lat, lon) with half-width `radiusM`.
 */
function mercatorBbox(lat: number, lon: number, radiusM: number): string {
  const x = (lon * 20037508.34) / 180;
  const rad = (lat * Math.PI) / 180;
  const y = (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 20037508.34) / Math.PI;
  const dy = radiusM * 0.625; // 16:10 aspect
  return `${(x - radiusM).toFixed(1)},${(y - dy).toFixed(1)},${(x + radiusM).toFixed(1)},${(y + dy).toFixed(1)}`;
}

/**
 * 2x2 Synchronized Visual Contact Sheet inspired by EarthObservation/RVT & lidar-relief-qgis-plugin.
 * Displays High-Res Satellite, NAIP Color-Infrared, 3DEP Multidirectional Hillshade, and 3DEP Slope Map side by side.
 */
export function ContactSheetDialog({ result, open, onClose }: ContactSheetDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [radiusM, setRadiusM] = useState(600);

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
    if (open && result && !dialog.open) dialog.showModal();
    if ((!open || !result) && dialog.open) dialog.close('');
  }, [open, result]);

  const panels = result
    ? (() => {
        const bbox = mercatorBbox(result.coordinates.lat, result.coordinates.lon, radiusM);
        const common = `bbox=${encodeURIComponent(bbox)}&bboxSR=3857&imageSR=3857&size=640,400&format=jpg&f=image`;
        const commonPng = `bbox=${encodeURIComponent(bbox)}&bboxSR=3857&imageSR=3857&size=640,400&format=png32&f=image`;
        return [
          {
            id: 'sat',
            title: '1. Esri World Imagery (True Color)',
            tag: 'Canopy & Access',
            url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?${common}`,
          },
          {
            id: 'cir',
            title: '2. USGS NAIP Color-Infrared (CIR)',
            tag: 'Healthy Vegetation = Red',
            url: `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?${common}&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'FalseColorComposite' }))}`,
          },
          {
            id: 'hillshade',
            title: '3. USGS 3DEP Bare-Earth LiDAR Hillshade',
            tag: 'Mounds / Trails / Terraces',
            url: `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?${commonPng}&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'Hillshade Multidirectional' }))}`,
          },
          {
            id: 'slope',
            title: '4. USGS 3DEP Bare-Earth Slope Map',
            tag: 'Flat Benches vs. Ridges',
            url: `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?${commonPng}&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: 'Slope Map' }))}`,
          },
        ];
      })()
    : [];

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby="contact-sheet-title" style={{ maxWidth: 960 }}>
      <div className="dialog-header">
        <div>
          <h1 id="contact-sheet-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Eye size={19} aria-hidden="true" />
            <span>4-Panel Archaeological &amp; Ecological Contact Sheet</span>
          </h1>
          {result && (
            <p style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 3 }}>
              {result.boundary.countyName ?? 'OK'} County ·{' '}
              <span className="mono">
                {result.coordinates.lat.toFixed(5)}°N, {Math.abs(result.coordinates.lon).toFixed(5)}°W
              </span>
              {result.plss.legalDescription ? ` · ${result.plss.legalDescription}` : ''}
            </p>
          )}
        </div>
        <button type="button" className="btn btn-icon" aria-label="Close contact sheet" onClick={() => dialogRef.current?.close('')}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog-body">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Inspired by <strong>RVT</strong> &amp; <strong>lidar-relief-qgis-plugin</strong>: cross-check canopy, infrared vigor, bare-earth relief, and slope together before prioritizing field surveys.
          </div>
          <div style={{ display: 'inline-flex', gap: 5 }}>
            {[250, 600, 1500].map((r) => (
              <button
                key={r}
                type="button"
                className={`btn btn-sm ${radiusM === r ? 'btn-primary' : ''}`}
                onClick={() => setRadiusM(r)}
              >
                {r} m
              </button>
            ))}
          </div>
        </div>

        <div className="contact-sheet-grid">
          {panels.map((p) => (
            <figure key={p.id} className="contact-panel" style={{ margin: 0 }}>
              <figcaption className="contact-panel-head">
                <span>{p.title}</span>
                <span className="badge badge-neutral">{p.tag}</span>
              </figcaption>
              <div className="contact-panel-img">
                <img src={p.url} alt={`${p.title} centered on target coordinates`} />
                <span className="contact-crosshair" aria-hidden="true" />
              </div>
            </figure>
          ))}
        </div>

        <div className="panel-box" style={{ background: 'var(--bg-canvas)', fontSize: 12 }}>
          <strong>Analyst Interpretation Prompts (Public-Data Check)</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: 'var(--ink-secondary)' }}>
            <li><strong>Linear scars / old roadbeds:</strong> Check Panel 3 (Hillshade) for subtle straight or terraced cuts invisible under canopy in Panel 1.</li>
            <li><strong>Flood-free terraces / benches:</strong> Confirm flat light-green/pale bands on Panel 4 (Slope) directly bordering river corridors.</li>
            <li><strong>Evergreen rivercane clues:</strong> Look for vivid crimson strips along floodplains on Panel 2 (NAIP CIR) — then cross-check with <em>{WAYBACK_VINTAGES.winter2026.label}</em> on the live map.</li>
          </ul>
        </div>
      </div>
      <div className="dialog-footer">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => dialogRef.current?.close('')}>
          Close Contact Sheet
        </button>
      </div>
    </dialog>
  );
}
