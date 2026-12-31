import { CHOCTAW_CULTURAL_SPECIES } from '@shared/choctawData.ts';
import { polygonAreaAcres } from '@shared/geometry.ts';
import type {
  CandidateParcel,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  ParcelScreeningResult,
  ScreeningResult,
} from '@shared/types.ts';
import {
  createArcGisImageOverlay,
  createArcGisMapExportOverlay,
  createSvgMarkerIcon,
  createTargetReticleIcon,
} from '@/lib/leafletArcGis.ts';
import L from 'leaflet';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Layers,
  Pentagon,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export type BasemapId = 'usgs-imagery' | 'usgs-topo' | 'esri-imagery' | 'osm';
export type ScreeningPresetId = 'rivercane' | 'lidar' | 'terrain';

export interface OverlayState {
  hillshade: boolean;
  slope: boolean;
  contours: boolean;
  nhd: boolean;
  nwi: boolean;
  ssurgo: boolean;
  nlcd: boolean;
  plss: boolean;
  gbif: boolean;
  parcels: boolean;
  boundary: boolean;
}

interface MapWorkspaceProps {
  boundaryGeoJson: GeoJsonFeatureCollection | null;
  parcels: CandidateParcel[];
  screeningResult: ScreeningResult | ParcelScreeningResult | null;
  gbifSpecies: string;
  gbifRecords: GbifRecord[];
  onGbifSpeciesChange: (sciName: string) => void;
  focusTarget: { lat: number; lon: number; zoom: number; preset?: ScreeningPresetId; nonce: number } | null;
  onPointSelected: (lat: number, lon: number) => void;
  onPolygonCompleted: (polygon: GeoJsonPolygon) => void;
  onOpenParcelDossier: (parcel: CandidateParcel) => void;
  onAnnounce: (msg: string) => void;
  requestedPreset: { id: ScreeningPresetId; nonce: number } | null;
}

const DEFAULT_OVERLAYS: OverlayState = {
  hillshade: false,
  slope: false,
  contours: false,
  nhd: true,
  nwi: true,
  ssurgo: false,
  nlcd: false,
  plss: true,
  gbif: false,
  parcels: true,
  boundary: true,
};

export function MapWorkspace({
  boundaryGeoJson,
  parcels,
  screeningResult,
  gbifSpecies,
  gbifRecords,
  onGbifSpeciesChange,
  focusTarget,
  onPointSelected,
  onPolygonCompleted,
  onOpenParcelDossier,
  onAnnounce,
  requestedPreset,
}: MapWorkspaceProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayersRef = useRef<Record<string, L.Layer>>({});
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  const parcelGroupRef = useRef<L.LayerGroup | null>(null);
  const gbifGroupRef = useRef<L.LayerGroup | null>(null);
  const boundaryLayerRef = useRef<L.GeoJSON | null>(null);
  const drawGroupRef = useRef<L.LayerGroup | null>(null);

  const [mode, setMode] = useState<'point' | 'draw'>('point');
  const [basemap, setBasemap] = useState<BasemapId>('usgs-imagery');
  const [activePreset, setActivePreset] = useState<ScreeningPresetId>('rivercane');
  const [overlays, setOverlays] = useState<OverlayState>(DEFAULT_OVERLAYS);
  const [opacities, setOpacities] = useState<Record<string, number>>({
    hillshade: 0.78,
    slope: 0.6,
    contours: 0.75,
    nhd: 0.85,
    nwi: 0.55,
    ssurgo: 0.55,
    nlcd: 0.5,
    plss: 0.75,
  });
  const [dockOpen, setDockOpen] = useState(() => (typeof window !== 'undefined' ? window.innerHeight >= 800 : true));
  const [drawPoints, setDrawPoints] = useState<[number, number][]>([]);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const applyPreset = (preset: ScreeningPresetId) => {
    setActivePreset(preset);
    if (preset === 'rivercane') {
      setBasemap('usgs-imagery');
      setOverlays((o) => ({
        ...o,
        hillshade: false,
        slope: false,
        contours: false,
        nhd: true,
        nwi: true,
        ssurgo: true,
        nlcd: false,
        plss: true,
        gbif: true,
      }));
      onAnnounce('Applied Rivercane & Riparian preset (Imagery + NHD + NWI + SSURGO + GBIF).');
    } else if (preset === 'lidar') {
      setBasemap('usgs-topo');
      setOverlays((o) => ({
        ...o,
        hillshade: true,
        slope: false,
        contours: true,
        nhd: true,
        nwi: false,
        ssurgo: false,
        nlcd: false,
        plss: true,
      }));
      onAnnounce('Applied LiDAR Archaeological Relief preset (3DEP Multidirectional Hillshade + 5ft Contours + PLSS).');
    } else {
      setBasemap('usgs-topo');
      setOverlays((o) => ({
        ...o,
        hillshade: false,
        slope: true,
        contours: false,
        nhd: true,
        nwi: false,
        ssurgo: false,
        nlcd: true,
        plss: true,
      }));
      onAnnounce('Applied Terrain & Soils preset (3DEP Slope Map + NLCD Land Cover + PLSS).');
    }
  };

  // Respond to external preset switch (e.g., from InspectorPanel "LiDAR Relief" button)
  useEffect(() => {
    if (!requestedPreset) return;
    applyPreset(requestedPreset.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedPreset?.nonce]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      center: [34.48, -95.48],
      zoom: 8,
      zoomControl: false,
      preferCanvas: true,
    });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomright', imperial: true, metric: true }).addTo(map);

    markerGroupRef.current = L.layerGroup().addTo(map);
    parcelGroupRef.current = L.layerGroup().addTo(map);
    gbifGroupRef.current = L.layerGroup().addTo(map);
    drawGroupRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (modeRef.current === 'point') {
        onPointSelected(e.latlng.lat, e.latlng.lng);
      } else {
        setDrawPoints((prev) => [...prev, [e.latlng.lng, e.latlng.lat]]);
      }
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap switcher
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (basemapLayerRef.current) {
      map.removeLayer(basemapLayerRef.current);
    }

    const configs: Record<BasemapId, { url: string; attribution: string; maxZoom: number }> = {
      'usgs-imagery': {
        url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Imagery © USGS National Map',
        maxZoom: 16,
      },
      'usgs-topo': {
        url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Topo © USGS National Map',
        maxZoom: 16,
      },
      'esri-imagery': {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Tiles © Esri, USDA, USGS',
        maxZoom: 19,
      },
      osm: {
        url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
      },
    };
    const cfg = configs[basemap];
    const layer = L.tileLayer(cfg.url, { attribution: cfg.attribution, maxZoom: cfg.maxZoom });
    layer.addTo(map);
    layer.bringToBack();
    basemapLayerRef.current = layer;
  }, [basemap]);

  // Dynamic ArcGIS & WMS Overlays
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const defs: Record<string, () => L.Layer> = {
      hillshade: () =>
        createArcGisImageOverlay('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer', {
          renderingRule: { rasterFunction: 'Hillshade Multidirectional' },
          opacity: opacities.hillshade,
          attribution: '3DEP LiDAR © USGS',
        }),
      slope: () =>
        createArcGisImageOverlay('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer', {
          renderingRule: { rasterFunction: 'Slope Map' },
          opacity: opacities.slope,
        }),
      contours: () =>
        createArcGisImageOverlay('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer', {
          renderingRule: { rasterFunction: 'Preset 5ft Contour Interval' },
          opacity: opacities.contours,
        }),
      nhd: () =>
        createArcGisMapExportOverlay('https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer', {
          opacity: opacities.nhd,
          attribution: 'NHD © USGS',
        }),
      nwi: () =>
        createArcGisMapExportOverlay('https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer', {
          opacity: opacities.nwi,
          attribution: 'NWI © USFWS',
        }),
      ssurgo: () =>
        L.tileLayer.wms('https://sdmdataaccess.nrcs.usda.gov/Spatial/SDM.wms', {
          layers: 'MapunitPoly',
          format: 'image/png',
          transparent: true,
          opacity: opacities.ssurgo,
          attribution: 'SSURGO © USDA NRCS',
        }),
      nlcd: () =>
        L.tileLayer.wms('https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms', {
          layers: 'NLCD_2021_Land_Cover_L48',
          format: 'image/png',
          transparent: true,
          opacity: opacities.nlcd,
          attribution: 'NLCD 2021 © MRLC',
        }),
      plss: () =>
        createArcGisMapExportOverlay('https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer', {
          layers: 'show:1,2',
          opacity: opacities.plss,
          minZoom: 10,
          attribution: 'PLSS © BLM',
        }),
    };

    for (const [key, factory] of Object.entries(defs)) {
      const enabled = overlays[key as keyof OverlayState];
      const existing = overlayLayersRef.current[key];
      if (enabled && !existing) {
        const layer = factory();
        layer.addTo(map);
        overlayLayersRef.current[key] = layer;
      } else if (!enabled && existing) {
        map.removeLayer(existing);
        delete overlayLayersRef.current[key];
      } else if (enabled && existing && 'setOpacity' in existing && typeof (existing as L.TileLayer).setOpacity === 'function') {
        (existing as L.TileLayer).setOpacity(opacities[key] ?? 0.7);
      }
    }
  }, [overlays, opacities]);

  // Choctaw Reservation Boundary
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (boundaryLayerRef.current) {
      map.removeLayer(boundaryLayerRef.current);
      boundaryLayerRef.current = null;
    }
    if (boundaryGeoJson && overlays.boundary) {
      const layer = L.geoJSON(boundaryGeoJson as GeoJSON.GeoJsonObject, {
        style: {
          color: '#1f4e3d',
          weight: 2.5,
          dashArray: '7,5',
          fillColor: '#1f4e3d',
          fillOpacity: 0.04,
        },
        interactive: false,
      }).addTo(map);
      boundaryLayerRef.current = layer;
    }
  }, [boundaryGeoJson, overlays.boundary]);

  // Saved Candidate Parcels Layer
  useEffect(() => {
    const grp = parcelGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!overlays.parcels) return;

    for (const p of parcels) {
      const color = p.compositeScore >= 80 ? '#1f6b48' : p.compositeScore >= 65 ? '#255f7d' : '#9e4a2c';
      if (p.boundary) {
        const poly = L.geoJSON(p.boundary as GeoJSON.GeoJsonObject, {
          style: { color, weight: 2.2, fillColor: color, fillOpacity: 0.22 },
        });
        poly.bindPopup(
          `<strong>${p.name}</strong><br/>${p.county} County · ${p.acreage.toFixed(1)} ac<br/>Score: <b>${p.compositeScore}/100</b> (${p.status})`,
        );
        poly.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          onOpenParcelDossier(p);
        });
        poly.addTo(grp);
      }
      const marker = L.marker([p.centroid.lat, p.centroid.lon], {
        icon: createSvgMarkerIcon(color, String(p.compositeScore), 28),
      });
      marker.bindTooltip(`${p.name} (${p.compositeScore}/100)`);
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onOpenParcelDossier(p);
      });
      marker.addTo(grp);
    }
  }, [parcels, overlays.parcels, onOpenParcelDossier]);

  // Active Screened Target Reticle & Polygon
  useEffect(() => {
    const grp = markerGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!screeningResult) return;

    if ('polygon' in screeningResult && screeningResult.polygon) {
      L.geoJSON(screeningResult.polygon as GeoJSON.GeoJsonObject, {
        style: { color: '#9e4a2c', weight: 2.5, fillColor: '#9e4a2c', fillOpacity: 0.16, dashArray: '4,4' },
        interactive: false,
      }).addTo(grp);
    }
    L.marker([screeningResult.coordinates.lat, screeningResult.coordinates.lon], {
      icon: createTargetReticleIcon(),
      interactive: false,
    }).addTo(grp);
  }, [screeningResult]);

  // Live GBIF Occurrences Layer
  useEffect(() => {
    const grp = gbifGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!overlays.gbif) return;

    const meta = CHOCTAW_CULTURAL_SPECIES.find((s) => s.scientificName.toLowerCase() === gbifSpecies.toLowerCase());
    const pinColor = meta?.markerColor ?? '#1F5E45';
    for (const r of gbifRecords) {
      const m = L.circleMarker([r.lat, r.lon], {
        radius: 6,
        fillColor: pinColor,
        color: '#ffffff',
        weight: 1.5,
        fillOpacity: 0.88,
      });
      m.bindPopup(
        `<strong>${r.commonName ?? r.scientificName}</strong><br/><em>${r.scientificName}</em><br/>` +
          `${r.locality ?? r.county ?? 'SE Oklahoma'}<br/>` +
          `Date: ${r.eventDate ? r.eventDate.slice(0, 10) : 'Unknown'}<br/>` +
          `Source: ${r.basisOfRecord ?? 'GBIF'}`,
      );
      m.addTo(grp);
    }
  }, [gbifRecords, gbifSpecies, overlays.gbif]);

  // Draw Polygon Preview
  useEffect(() => {
    const grp = drawGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (drawPoints.length === 0) return;

    const latLngs = drawPoints.map(([lon, lat]) => [lat, lon] as [number, number]);
    for (const ll of latLngs) {
      L.circleMarker(ll, { radius: 5, fillColor: '#9e4a2c', color: '#fff', weight: 2, fillOpacity: 1 }).addTo(grp);
    }
    if (latLngs.length >= 2) {
      L.polygon(latLngs, { color: '#9e4a2c', weight: 2, fillColor: '#9e4a2c', fillOpacity: 0.14 }).addTo(grp);
    }
  }, [drawPoints]);

  // Quick Jump Pan/Zoom
  useEffect(() => {
    if (!focusTarget || !mapRef.current) return;
    mapRef.current.flyTo([focusTarget.lat, focusTarget.lon], focusTarget.zoom, { duration: 0.7 });
    if (focusTarget.preset) {
      applyPreset(focusTarget.preset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget?.nonce]);

  const finishPolygon = () => {
    if (drawPoints.length < 3) {
      onAnnounce('Click at least 3 corners on the map before finishing a tract polygon.');
      return;
    }
    const ring = [...drawPoints, drawPoints[0]];
    const polygon: GeoJsonPolygon = { type: 'Polygon', coordinates: [ring] };
    setDrawPoints([]);
    setMode('point');
    onPolygonCompleted(polygon);
  };

  const handleGeoJsonUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text) as {
        type: string;
        geometry?: GeoJsonPolygon;
        coordinates?: number[][][];
        features?: { geometry?: GeoJsonPolygon }[];
      };
      let poly: GeoJsonPolygon | null = null;
      if (json.type === 'Polygon' && Array.isArray(json.coordinates)) {
        poly = { type: 'Polygon', coordinates: json.coordinates };
      } else if (json.type === 'Feature' && json.geometry?.type === 'Polygon') {
        poly = json.geometry;
      } else if (json.type === 'FeatureCollection' && json.features?.[0]?.geometry?.type === 'Polygon') {
        poly = json.features[0].geometry;
      }
      if (!poly) {
        onAnnounce('GeoJSON file did not contain a supported Polygon geometry.');
        return;
      }
      const ring = poly.coordinates[0];
      if (ring.length > 0 && mapRef.current) {
        const bounds = L.latLngBounds(ring.map(([lon, lat]) => [lat, lon] as [number, number]));
        mapRef.current.fitBounds(bounds, { padding: [50, 50] });
      }
      onPolygonCompleted(poly);
    } catch {
      onAnnounce('Failed to parse GeoJSON file.');
    }
  };

  const draftAcres =
    drawPoints.length >= 3
      ? polygonAreaAcres({ type: 'Polygon', coordinates: [[...drawPoints, drawPoints[0]]] })
      : 0;

  return (
    <div className="map-pane">
      <div ref={mapElRef} className="map-container" aria-label="Interactive Choctaw Nation GIS Map" />

      {/* Floating Map Mode & Import Toolbar */}
      <div className="map-toolbar">
        <div className="map-tool-group" role="group" aria-label="Screening tools">
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'point'}
            onClick={() => {
              setMode('point');
              setDrawPoints([]);
            }}
          >
            <Crosshair size={14} aria-hidden="true" />
            <span>Screen Point</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'draw'}
            onClick={() => {
              setMode('draw');
              setDrawPoints([]);
            }}
          >
            <Pentagon size={14} aria-hidden="true" />
            <span>Draw Tract</span>
          </button>
        </div>

        <label className="map-tool-group" style={{ cursor: 'pointer', padding: '4px 10px', fontSize: 12, fontWeight: 600 }}>
          <Upload size={14} aria-hidden="true" />
          <span>Import GeoJSON</span>
          <input
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="visually-hidden"
            onChange={(e) => {
              void handleGeoJsonUpload(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {mode === 'draw' && (
        <div className="map-hint-banner" role="status">
          <span>
            Click tract corners ({drawPoints.length} pts
            {draftAcres > 0 ? ` · ~${draftAcres.toFixed(1)} ac` : ''})
          </span>
          <button type="button" className="btn btn-sm btn-earth" disabled={drawPoints.length < 3} onClick={finishPolygon}>
            <Check size={13} aria-hidden="true" />
            <span>Screen Tract</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setDrawPoints([]);
              setMode('point');
            }}
          >
            <Trash2 size={13} aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>
      )}

      {/* Collapsible Layer Control & Preset Dock */}
      <div className="layer-dock">
        <button
          type="button"
          className="layer-dock-toggle"
          aria-expanded={dockOpen}
          onClick={() => setDockOpen((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Layers size={14} aria-hidden="true" />
            <span>GIS Layers &amp; Presets</span>
          </span>
          {dockOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
        </button>

        {dockOpen && (
          <div className="layer-dock-body">
            <div>
              <div className="layer-section-label">Screening Presets</div>
              <div className="preset-row">
                <button
                  type="button"
                  className="preset-btn"
                  aria-pressed={activePreset === 'rivercane'}
                  onClick={() => applyPreset('rivercane')}
                >
                  Rivercane
                </button>
                <button
                  type="button"
                  className="preset-btn"
                  aria-pressed={activePreset === 'lidar'}
                  onClick={() => applyPreset('lidar')}
                >
                  LiDAR Relief
                </button>
                <button
                  type="button"
                  className="preset-btn"
                  aria-pressed={activePreset === 'terrain'}
                  onClick={() => applyPreset('terrain')}
                >
                  Terrain/Soil
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="basemap-select" className="layer-section-label" style={{ display: 'block' }}>
                Basemap
              </label>
              <select
                id="basemap-select"
                value={basemap}
                onChange={(e) => setBasemap(e.target.value as BasemapId)}
                style={{ width: '100%', height: 30, borderRadius: 6, border: '1px solid var(--border-strong)', padding: '0 8px', fontSize: 12 }}
              >
                <option value="usgs-imagery">USGS National Map Imagery</option>
                <option value="usgs-topo">USGS Topographic Map</option>
                <option value="esri-imagery">Esri World Imagery (High-Zoom)</option>
                <option value="osm">OpenStreetMap</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="layer-section-label">Federal Remote-Sensing Overlays</div>
              {(
                [
                  ['hillshade', '3DEP LiDAR Multidirectional Hillshade'],
                  ['slope', '3DEP Bare-Earth Slope Map'],
                  ['contours', '3DEP 5-ft Contours'],
                  ['nhd', 'USGS NHD Hydrography'],
                  ['nwi', 'USFWS NWI Wetlands'],
                  ['ssurgo', 'USDA SSURGO Soils (WMS)'],
                  ['nlcd', 'NLCD 2021 Land Cover (WMS)'],
                  ['plss', 'BLM PLSS Sections (Zoom ≥10)'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="layer-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={overlays[key]}
                      onChange={(e) => setOverlays((prev) => ({ ...prev, [key]: e.target.checked }))}
                    />
                    <span>{label}</span>
                  </label>
                  {overlays[key] && (
                    <div className="layer-opacity-row">
                      <span>Opacity</span>
                      <input
                        type="range"
                        aria-label={`${label} opacity`}
                        min={0.15}
                        max={1}
                        step={0.05}
                        value={opacities[key] ?? 0.7}
                        onChange={(e) => setOpacities((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
              <div className="layer-section-label">Vectors &amp; Occurrences</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={overlays.boundary}
                  onChange={(e) => setOverlays((prev) => ({ ...prev, boundary: e.target.checked }))}
                />
                <span>Choctaw Nation Reservation (OTSA)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={overlays.parcels}
                  onChange={(e) => setOverlays((prev) => ({ ...prev, parcels: e.target.checked }))}
                />
                <span>Pipeline Candidate Tracts ({parcels.length})</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={overlays.gbif}
                  onChange={(e) => setOverlays((prev) => ({ ...prev, gbif: e.target.checked }))}
                />
                <span>Live GBIF Flora Pins ({gbifRecords.length})</span>
              </label>
              {overlays.gbif && (
                <select
                  aria-label="GBIF cultural plant species"
                  value={gbifSpecies}
                  onChange={(e) => onGbifSpeciesChange(e.target.value)}
                  style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border-strong)', padding: '0 6px', fontSize: 11.5 }}
                >
                  {CHOCTAW_CULTURAL_SPECIES.map((s) => (
                    <option key={s.id} value={s.scientificName}>
                      {s.commonName} ({s.scientificName})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
