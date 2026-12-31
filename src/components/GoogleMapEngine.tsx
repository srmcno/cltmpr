import { HISTORIC_CHOCTAW_DISTRICTS_GEOJSON } from '@shared/choctawData.ts';
import type {
  CandidateParcel,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  ParcelScreeningResult,
  ScreeningResult,
} from '@shared/types.ts';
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
import type { OverlayState } from './MapWorkspace.tsx';

export type GoogleMapTypeId = 'hybrid' | 'satellite' | 'terrain' | 'roadmap';

interface GoogleMapEngineProps {
  apiKey: string;
  center: { lat: number; lon: number };
  zoom: number;
  cameraNonce: number;
  googleMapType: GoogleMapTypeId;
  onGoogleMapTypeChange: (t: GoogleMapTypeId) => void;
  overlays: OverlayState;
  opacities: Record<string, number>;
  boundaryGeoJson: GeoJsonFeatureCollection | null;
  parcels: CandidateParcel[];
  gbifRecords: GbifRecord[];
  screeningResult: ScreeningResult | ParcelScreeningResult | null;
  drawPoints: [number, number][];
  measurePoints: [number, number][];
  onMapCoordClick: (lat: number, lon: number) => void;
  onOpenParcelDossier: (parcel: CandidateParcel) => void;
  onViewportChange?: (center: { lat: number; lon: number }, zoom: number) => void;
  onSwitchToEsri?: () => void;
}

const ORIGIN_SHIFT = 20037508.342789244;

function tileBbox3857(x: number, y: number, z: number): string {
  const numTiles = 1 << z;
  const tileM = (ORIGIN_SHIFT * 2) / numTiles;
  const minX = -ORIGIN_SHIFT + x * tileM;
  const maxX = minX + tileM;
  const maxY = ORIGIN_SHIFT - y * tileM;
  const minY = maxY - tileM;
  return `${minX.toFixed(2)},${minY.toFixed(2)},${maxX.toFixed(2)},${maxY.toFixed(2)}`;
}

function makeArcGisImageTileType(
  name: string,
  baseUrl: string,
  opacity: number,
  renderingRule?: Record<string, unknown>,
  isMapExport = false,
  extraParams: Record<string, string> = {},
  minZoom = 0,
): google.maps.ImageMapType {
  return new google.maps.ImageMapType({
    name,
    tileSize: new google.maps.Size(256, 256),
    opacity,
    getTileUrl: (coord, zoom) => {
      if (zoom < minZoom || !coord) return '';
      const bbox = tileBbox3857(coord.x, coord.y, zoom);
      const params = new URLSearchParams({
        bbox,
        bboxSR: '3857',
        imageSR: '3857',
        size: '256,256',
        format: 'png32',
        transparent: 'true',
        f: 'image',
        ...extraParams,
      });
      if (renderingRule) params.set('renderingRule', JSON.stringify(renderingRule));
      return `${baseUrl}/${isMapExport ? 'export' : 'exportImage'}?${params.toString()}`;
    },
  });
}

function makeWmsTileType(name: string, baseUrl: string, layers: string, opacity: number): google.maps.ImageMapType {
  return new google.maps.ImageMapType({
    name,
    tileSize: new google.maps.Size(256, 256),
    opacity,
    getTileUrl: (coord, zoom) => {
      if (!coord) return '';
      const bbox = tileBbox3857(coord.x, coord.y, zoom);
      const params = new URLSearchParams({
        SERVICE: 'WMS',
        VERSION: '1.1.1',
        REQUEST: 'GetMap',
        LAYERS: layers,
        STYLES: '',
        SRS: 'EPSG:3857',
        BBOX: bbox,
        WIDTH: '256',
        HEIGHT: '256',
        FORMAT: 'image/png',
        TRANSPARENT: 'true',
      });
      return `${baseUrl}?${params.toString()}`;
    },
  });
}

function makeXyzTileType(name: string, template: string, opacity: number, maxZoom = 16): google.maps.ImageMapType {
  return new google.maps.ImageMapType({
    name,
    tileSize: new google.maps.Size(256, 256),
    opacity,
    getTileUrl: (coord, zoom) => {
      if (!coord || zoom > maxZoom) return '';
      return template.replace('{z}', String(zoom)).replace('{y}', String(coord.y)).replace('{x}', String(coord.x));
    },
  });
}

/**
 * Full GIS overlay stack rendered natively on top of Google Satellite Hybrid via overlayMapTypes.
 */
function GoogleTileOverlays({ overlays, opacities }: { overlays: OverlayState; opacities: Record<string, number> }) {
  const map = useMap();

  useEffect(() => {
    if (!map || typeof google === 'undefined') return;
    map.overlayMapTypes.clear();

    const pushIf = (enabled: boolean, factory: () => google.maps.ImageMapType) => {
      if (enabled) map.overlayMapTypes.push(factory());
    };

    pushIf(overlays.historicTopo, () =>
      makeXyzTileType(
        'USA Topo',
        'https://services.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer/tile/{z}/{y}/{x}',
        opacities.historicTopo ?? 0.72,
        15,
      ),
    );
    pushIf(overlays.hillshade, () =>
      makeArcGisImageTileType(
        '3DEP Hillshade',
        'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer',
        opacities.hillshade ?? 0.72,
        { rasterFunction: 'Hillshade Multidirectional' },
      ),
    );
    pushIf(overlays.slope, () =>
      makeArcGisImageTileType(
        '3DEP Slope',
        'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer',
        opacities.slope ?? 0.58,
        { rasterFunction: 'Slope Map' },
      ),
    );
    pushIf(overlays.contours, () =>
      makeArcGisImageTileType(
        '3DEP Contours',
        'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer',
        opacities.contours ?? 0.75,
        { rasterFunction: 'Preset 5ft Contour Interval' },
      ),
    );
    pushIf(overlays.nlcd, () =>
      makeWmsTileType(
        'NLCD 2021',
        'https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms',
        'NLCD_2021_Land_Cover_L48',
        opacities.nlcd ?? 0.48,
      ),
    );
    pushIf(overlays.ssurgo, () =>
      makeWmsTileType(
        'SSURGO Soils',
        'https://sdmdataaccess.nrcs.usda.gov/Spatial/SDM.wms',
        'MapunitPoly',
        opacities.ssurgo ?? 0.52,
      ),
    );
    pushIf(overlays.nwi, () =>
      makeArcGisImageTileType(
        'USFWS NWI',
        'https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer',
        opacities.nwi ?? 0.55,
        undefined,
        true,
      ),
    );
    pushIf(overlays.nhd, () =>
      makeArcGisImageTileType(
        'USGS NHD',
        'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer',
        opacities.nhd ?? 0.85,
        undefined,
        true,
      ),
    );
    pushIf(overlays.plss, () =>
      makeArcGisImageTileType(
        'BLM PLSS',
        'https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer',
        opacities.plss ?? 0.78,
        undefined,
        true,
        { layers: 'show:1,2,3' },
        10,
      ),
    );

    return () => {
      map.overlayMapTypes.clear();
    };
  }, [map, overlays, opacities]);

  return null;
}

function GoogleVectorOverlays({
  boundaryGeoJson,
  showBoundary,
  showDistricts,
  parcels,
  showParcels,
  screeningResult,
  drawPoints,
  measurePoints,
  onOpenParcelDossier,
  onMapCoordClick,
}: {
  boundaryGeoJson: GeoJsonFeatureCollection | null;
  showBoundary: boolean;
  showDistricts: boolean;
  parcels: CandidateParcel[];
  showParcels: boolean;
  screeningResult: ScreeningResult | ParcelScreeningResult | null;
  drawPoints: [number, number][];
  measurePoints: [number, number][];
  onOpenParcelDossier: (p: CandidateParcel) => void;
  onMapCoordClick: (lat: number, lon: number) => void;
}) {
  const map = useMap();

  // Reservation OTSA boundary + Historic Choctaw Districts
  useEffect(() => {
    if (!map) return;
    map.data.forEach((f) => map.data.remove(f));
    if (showDistricts) {
      map.data.addGeoJson(HISTORIC_CHOCTAW_DISTRICTS_GEOJSON as object);
    }
    if (showBoundary && boundaryGeoJson) {
      map.data.addGeoJson(boundaryGeoJson as object);
    }
    map.data.setStyle((feature) => {
      const districtName = feature.getProperty('name');
      if (districtName) {
        const col = String(feature.getProperty('color') ?? '#0d6e4c');
        return {
          fillColor: col,
          fillOpacity: 0.08,
          strokeColor: col,
          strokeWeight: 1.8,
          clickable: false,
        };
      }
      return {
        fillColor: '#0d6e4c',
        fillOpacity: 0.04,
        strokeColor: '#24d191',
        strokeWeight: 2.5,
        clickable: false,
      };
    });
    return () => {
      map.data.forEach((f) => map.data.remove(f));
    };
  }, [map, boundaryGeoJson, showBoundary, showDistricts]);

  // Saved candidate parcel polygons
  useEffect(() => {
    if (!map || !showParcels || typeof google === 'undefined') return;
    const polys: google.maps.Polygon[] = [];
    for (const p of parcels) {
      if (!p.boundary?.coordinates?.[0] || p.boundary.coordinates[0].length < 3) continue;
      const color = p.compositeScore >= 80 ? '#0d6e4c' : p.compositeScore >= 65 ? '#0e6d94' : '#c46d1b';
      const poly = new google.maps.Polygon({
        paths: p.boundary.coordinates[0].map(([lon, lat]) => ({ lat, lng: lon })),
        strokeColor: color,
        strokeOpacity: 0.95,
        strokeWeight: 2.2,
        fillColor: color,
        fillOpacity: 0.22,
        map,
      });
      poly.addListener('click', () => onOpenParcelDossier(p));
      polys.push(poly);
    }
    return () => {
      for (const poly of polys) poly.setMap(null);
    };
  }, [map, parcels, showParcels, onOpenParcelDossier]);

  // Active screened parcel / snapped PLSS boundary polygon
  useEffect(() => {
    if (!map || typeof google === 'undefined') return;
    const hasPoly = screeningResult && 'polygon' in screeningResult && (screeningResult as { polygon?: GeoJsonPolygon }).polygon;
    if (!hasPoly) return;
    const ring = (screeningResult as ParcelScreeningResult).polygon.coordinates[0] ?? [];
    if (ring.length < 3) return;
    const poly = new google.maps.Polygon({
      paths: ring.map(([lon, lat]) => ({ lat, lng: lon })),
      strokeColor: '#f59e0b',
      strokeOpacity: 1,
      strokeWeight: 3,
      fillColor: '#f59e0b',
      fillOpacity: 0.2,
      clickable: false,
      map,
    });
    return () => poly.setMap(null);
  }, [map, screeningResult]);

  // Draft polygon drawing preview
  useEffect(() => {
    if (!map || typeof google === 'undefined' || drawPoints.length === 0) return;
    const path = drawPoints.map(([lon, lat]) => ({ lat, lng: lon }));
    const overlay =
      drawPoints.length >= 2
        ? new google.maps.Polygon({
            paths: path,
            strokeColor: '#f59e0b',
            strokeWeight: 2.5,
            fillColor: '#f59e0b',
            fillOpacity: 0.22,
            map,
          })
        : null;
    overlay?.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (e.latLng) onMapCoordClick(e.latLng.lat(), e.latLng.lng());
    });
    return () => overlay?.setMap(null);
  }, [map, drawPoints, onMapCoordClick]);

  // Measure / Valley transect polyline preview
  useEffect(() => {
    if (!map || typeof google === 'undefined' || measurePoints.length < 2) return;
    const line = new google.maps.Polyline({
      path: measurePoints.map(([lon, lat]) => ({ lat, lng: lon })),
      strokeColor: '#38bdf8',
      strokeWeight: 3.5,
      clickable: false,
      map,
    });
    return () => line.setMap(null);
  }, [map, measurePoints]);

  return null;
}

function CameraController({ lat, lon, zoom, nonce }: { lat: number; lon: number; zoom: number; nonce: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map || nonce <= 0) return;
    map.panTo({ lat, lng: lon });
    map.setZoom(zoom);
    // Snap camera strictly on explicit programmatic jumps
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
        <strong>Google Maps API key error ({status}).</strong> Verify <code>VITE_GOOGLE_MAPS_API_KEY</code> and ensure Maps JavaScript API is enabled. Switch to <strong>Esri</strong> in the toolbar for zero-key satellite imagery.
      </div>
    );
  }
  return null;
}

/**
 * Permanent-default, ToS-compliant Google Maps Platform Satellite / Hybrid engine
 * with native ArcGIS/WMS raster overlays, parcel polygons, GBIF pins, drawing, and PLSS snapping.
 */
export function GoogleMapEngine({
  apiKey,
  center,
  zoom,
  cameraNonce,
  googleMapType,
  onGoogleMapTypeChange,
  overlays,
  opacities,
  boundaryGeoJson,
  parcels,
  gbifRecords,
  screeningResult,
  drawPoints,
  measurePoints,
  onMapCoordClick,
  onOpenParcelDossier,
  onViewportChange,
  onSwitchToEsri,
}: GoogleMapEngineProps) {
  const [mapReady, setMapReady] = useState(true);

  return (
    <APIProvider apiKey={apiKey} language="en" region="US" onLoad={() => setMapReady(true)}>
      <div style={{ width: '100%', height: '100%', position: 'relative' }}>
        <LoadingStatusGuard />
        {mapReady && (
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={{ lat: center.lat, lng: center.lon }}
            defaultZoom={zoom}
            mapTypeId={googleMapType}
            gestureHandling="greedy"
            mapTypeControl={false}
            streetViewControl={true}
            fullscreenControl={false}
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
              if (ll) onMapCoordClick(ll.lat, ll.lng);
            }}
          >
            <CameraController lat={center.lat} lon={center.lon} zoom={zoom} nonce={cameraNonce} />
            <GoogleTileOverlays overlays={overlays} opacities={opacities} />
            <GoogleVectorOverlays
              boundaryGeoJson={boundaryGeoJson}
              showBoundary={overlays.boundary}
              showDistricts={overlays.historicDistricts}
              parcels={parcels}
              showParcels={overlays.parcels}
              screeningResult={screeningResult}
              drawPoints={drawPoints}
              measurePoints={measurePoints}
              onOpenParcelDossier={onOpenParcelDossier}
              onMapCoordClick={onMapCoordClick}
            />

            {overlays.parcels &&
              parcels.map((p) => (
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

            {overlays.gbif &&
              gbifRecords.slice(0, 80).map((rec) => (
                <AdvancedMarker
                  key={`gbif-${rec.key}`}
                  position={{ lat: rec.lat, lng: rec.lon }}
                  title={`${rec.commonName ?? rec.scientificName} (${rec.eventDate ?? 'undated'})`}
                  onClick={() => onMapCoordClick(rec.lat, rec.lon)}
                >
                  <div
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: '#34d399',
                      border: '1.5px solid #064e3b',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                    }}
                  />
                </AdvancedMarker>
              ))}

            {drawPoints.map(([lon, lat], idx) => (
              <AdvancedMarker key={`dp-${idx}`} position={{ lat, lng: lon }} title={`Corner ${idx + 1}`}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#f59e0b', border: '2px solid #fff' }} />
              </AdvancedMarker>
            ))}

            {measurePoints.map(([lon, lat], idx) => (
              <AdvancedMarker key={`mp-${idx}`} position={{ lat, lng: lon }} title={`Transect pt ${idx + 1}`}>
                <div style={{ width: 9, height: 9, borderRadius: '50%', background: '#0ea5e9', border: '2px solid #fff' }} />
              </AdvancedMarker>
            ))}

            {screeningResult && (
              <AdvancedMarker
                position={{ lat: screeningResult.coordinates.lat, lng: screeningResult.coordinates.lon }}
                title="Active Screened Reclamation Site"
              >
                <Pin background="#c43434" glyphColor="#ffffff" borderColor="#ffffff" />
              </AdvancedMarker>
            )}
          </GoogleMap>
        )}

        <div
          role="group"
          aria-label="Google basemap style and Esri comparison"
          style={{
            position: 'absolute',
            right: 12,
            bottom: 26,
            zIndex: 430,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 5,
            padding: '4px 6px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-strong)',
            borderRadius: 9,
            boxShadow: '0 4px 14px rgba(15, 23, 20, 0.16)',
          }}
        >
          {(
            [
              ['hybrid', 'Hybrid'],
              ['satellite', 'Satellite'],
              ['terrain', 'Terrain'],
              ['roadmap', 'Map'],
            ] as const
          ).map(([id, label]) => {
            const active = googleMapType === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onGoogleMapTypeChange(id)}
                style={{
                  height: 25,
                  padding: '0 8px',
                  borderRadius: 6,
                  border: active ? '1px solid var(--accent-forest)' : '1px solid transparent',
                  background: active ? 'var(--accent-forest)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--ink-primary)',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            );
          })}
          {onSwitchToEsri && (
            <button
              type="button"
              onClick={onSwitchToEsri}
              title="Switch to Esri / Leaflet for NAIP CIR/NDVI, Wayback Leaf-Off & Swipe Compare"
              style={{
                height: 25,
                padding: '0 8px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-elevated)',
                color: 'var(--ink-primary)',
                fontSize: 11,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <Layers size={11} aria-hidden="true" style={{ color: 'var(--accent-forest)' }} />
              <span>NAIP / Swipe</span>
            </button>
          )}
        </div>
      </div>
    </APIProvider>
  );
}
