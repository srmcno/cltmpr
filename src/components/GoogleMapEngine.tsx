import type { CandidateParcel, GeoJsonFeatureCollection, ParcelScreeningResult, ScreeningResult } from '@shared/types.ts';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { Layers } from 'lucide-react';
import { useEffect, useState } from 'react';

type GoogleMapTypeId = 'hybrid' | 'satellite' | 'terrain';

interface GoogleMapEngineProps {
  apiKey: string;
  center: { lat: number; lon: number };
  zoom: number;
  cameraNonce: number;
  boundaryGeoJson: GeoJsonFeatureCollection | null;
  parcels: CandidateParcel[];
  screeningResult: ScreeningResult | ParcelScreeningResult | null;
  onPointSelected: (lat: number, lon: number) => void;
  onOpenParcelDossier: (parcel: CandidateParcel) => void;
  onViewportChange?: (center: { lat: number; lon: number }, zoom: number) => void;
  onSwitchToEsri?: () => void;
}

function BoundaryOverlay({ boundaryGeoJson }: { boundaryGeoJson: GeoJsonFeatureCollection | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !boundaryGeoJson) return;
    map.data.forEach((f) => map.data.remove(f));
    map.data.addGeoJson(boundaryGeoJson as object);
    map.data.setStyle({
      fillColor: '#0d6e4c',
      fillOpacity: 0.05,
      strokeColor: '#24a876',
      strokeWeight: 2.5,
      clickable: false,
    });
    return () => {
      map.data.forEach((f) => map.data.remove(f));
    };
  }, [map, boundaryGeoJson]);
  return null;
}

function CameraController({ lat, lon, zoom, nonce }: { lat: number; lon: number; zoom: number; nonce: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map || nonce <= 0) return;
    map.panTo({ lat, lng: lon });
    map.setZoom(zoom);
    // Only snap the camera on explicit programmatic jumps (nonce increments)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, nonce]);
  return null;
}

function LoadingStatusGuard() {
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div
        role="alert"
        style={{
          position: 'absolute',
          inset: '68px 16px auto 16px',
          zIndex: 460,
          background: 'var(--status-err-bg)',
          color: 'var(--status-err)',
          border: '1px solid var(--status-err)',
          borderRadius: 8,
          padding: '10px 14px',
          fontSize: 12.5,
          maxWidth: 420,
        }}
      >
        <strong>Google Maps API key error ({status}).</strong> Verify <code>VITE_GOOGLE_MAPS_API_KEY</code> and ensure Maps JavaScript API is enabled. Switch back to <strong>Esri Clarity</strong> in the toolbar for zero-key satellite imagery.
      </div>
    );
  }
  return null;
}

/**
 * ToS-compliant Google Maps Platform Satellite / Hybrid engine using @vis.gl/react-google-maps.
 * Activates only when VITE_GOOGLE_MAPS_API_KEY is supplied (supports free Maps Demo Key or production key).
 */
export function GoogleMapEngine({
  apiKey,
  center,
  zoom,
  cameraNonce,
  boundaryGeoJson,
  parcels,
  screeningResult,
  onPointSelected,
  onOpenParcelDossier,
  onViewportChange,
  onSwitchToEsri,
}: GoogleMapEngineProps) {
  const [googleMapType, setGoogleMapType] = useState<GoogleMapTypeId>('hybrid');

  return (
    <APIProvider
      apiKey={apiKey}
      language="en"
      region="US"
    >
      <div style={{ width: '100%', height: '100%', position: 'relative' }}>
        <LoadingStatusGuard />
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={{ lat: center.lat, lng: center.lon }}
          defaultZoom={zoom}
          mapTypeId={googleMapType}
          gestureHandling="greedy"
          style={{ width: '100%', height: '100%' }}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          onIdle={(e) => {
            const m = e.map;
            const c = m.getCenter();
            const z = m.getZoom();
            if (c && typeof z === 'number' && Number.isFinite(z)) {
              onViewportChange?.({ lat: c.lat(), lon: c.lng() }, z);
            }
          }}
          onClick={(e) => {
            const ll = e.detail.latLng;
            if (ll) onPointSelected(ll.lat, ll.lng);
          }}
        >
          <CameraController lat={center.lat} lon={center.lon} zoom={zoom} nonce={cameraNonce} />
          <BoundaryOverlay boundaryGeoJson={boundaryGeoJson} />
          {parcels.map((p) => (
            <AdvancedMarker
              key={p.id}
              position={{ lat: p.centroid.lat, lng: p.centroid.lon }}
              title={`${p.name} (${p.compositeScore}/100)`}
              onClick={() => onOpenParcelDossier(p)}
            >
              <Pin
                background={p.compositeScore >= 80 ? '#0d6e4c' : p.compositeScore >= 65 ? '#0e6d94' : '#c46d1b'}
                glyphColor="#ffffff"
                borderColor="#ffffff"
                glyphText={String(p.compositeScore)}
              />
            </AdvancedMarker>
          ))}
          {screeningResult && (
            <AdvancedMarker
              position={{ lat: screeningResult.coordinates.lat, lng: screeningResult.coordinates.lon }}
              title="Active Screened Point"
            >
              <Pin background="#c43434" glyphColor="#ffffff" borderColor="#ffffff" />
            </AdvancedMarker>
          )}
        </GoogleMap>

        <div
          role="group"
          aria-label="Google basemap style and Esri GIS switch"
          style={{
            position: 'absolute',
            left: 12,
            bottom: 28,
            zIndex: 430,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
            padding: '5px 7px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 10,
            boxShadow: '0 4px 14px rgba(15, 23, 20, 0.14)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            {(
              [
                ['hybrid', 'Hybrid'],
                ['satellite', 'Satellite'],
                ['terrain', 'Terrain'],
              ] as const
            ).map(([id, label]) => {
              const active = googleMapType === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGoogleMapType(id)}
                  style={{
                    height: 26,
                    padding: '0 9px',
                    borderRadius: 6,
                    border: active ? '1px solid var(--accent-forest)' : '1px solid transparent',
                    background: active ? 'var(--accent-forest)' : 'transparent',
                    color: active ? '#ffffff' : 'var(--ink-primary)',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {onSwitchToEsri && (
            <button
              type="button"
              onClick={onSwitchToEsri}
              style={{
                height: 26,
                padding: '0 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-elevated)',
                color: 'var(--ink-primary)',
                fontSize: 11.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer',
              }}
            >
              <Layers size={12} aria-hidden="true" style={{ color: 'var(--accent-forest)' }} />
              <span>Esri + LiDAR / NAIP</span>
            </button>
          )}
        </div>
      </div>
    </APIProvider>
  );
}
