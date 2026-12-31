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
import { useEffect } from 'react';

interface GoogleMapEngineProps {
  apiKey: string;
  center: { lat: number; lon: number };
  zoom: number;
  boundaryGeoJson: GeoJsonFeatureCollection | null;
  parcels: CandidateParcel[];
  screeningResult: ScreeningResult | ParcelScreeningResult | null;
  onPointSelected: (lat: number, lon: number) => void;
  onOpenParcelDossier: (parcel: CandidateParcel) => void;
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

function CameraController({ lat, lon, zoom }: { lat: number; lon: number; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat, lng: lon });
    map.setZoom(zoom);
  }, [map, lat, lon, zoom]);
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
  boundaryGeoJson,
  parcels,
  screeningResult,
  onPointSelected,
  onOpenParcelDossier,
}: GoogleMapEngineProps) {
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
          mapTypeId="hybrid"
          gestureHandling="greedy"
          style={{ width: '100%', height: '100%' }}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          onClick={(e) => {
            const ll = e.detail.latLng;
            if (ll) onPointSelected(ll.lat, ll.lng);
          }}
        >
          <CameraController lat={center.lat} lon={center.lon} zoom={zoom} />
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
      </div>
    </APIProvider>
  );
}
