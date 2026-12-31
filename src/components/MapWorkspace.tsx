import {
  CHOCTAW_COUNTIES,
  CHOCTAW_CULTURAL_SPECIES,
  HISTORIC_CHOCTAW_DISTRICTS_GEOJSON,
  LANDMARK_PRESETS,
  WAYBACK_VINTAGES,
} from '@shared/choctawData.ts';
import { haversineDistanceM, isValidFiniteCoord, isWithinOklahomaBounds, polygonAreaAcres } from '@shared/geometry.ts';
import type {
  CandidateParcel,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  ParcelScreeningResult,
  ScreeningResult,
} from '@shared/types.ts';
import { parseBatchParcelFile } from '@/lib/batchImport.ts';
import {
  createArcGisImageOverlay,
  createArcGisMapExportOverlay,
  createSvgMarkerIcon,
  createTargetReticleIcon,
} from '@/lib/leafletArcGis.ts';
import { GoogleMapEngine, type GoogleMapTypeId } from './GoogleMapEngine.tsx';
import L from 'leaflet';
import type { Region } from '@shared/region.ts';
import { layers, type LayerId } from '../lib/region.ts';
const textNode=(text:string)=>{const el=document.createElement('span');el.textContent=text;return el};
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Crosshair,
  Globe,
  Grid2x2,
  Layers,
  Mountain,
  Pentagon,
  Ruler,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

export type BasemapId =
  | 'esri-clarity'
  | 'esri-imagery'
  | 'naip-natural'
  | 'naip-cir'
  | 'naip-ndvi'
  | 'wayback-winter-2026'
  | 'wayback-summer-2026'
  | 'wayback-historic-2014'
  | 'usa-topo'
  | 'usgs-topo'
  | 'osm';

export type ScreeningPresetId = 'rivercane' | 'lidar' | 'terrain';
export type SwipeLayerId = 'off' | 'hillshade' | 'naip-cir' | 'naip-ndvi' | 'wayback-2014' | 'usa-topo';
export type MapToolMode = 'point' | 'snap-aliquot' | 'snap-section' | 'draw' | 'measure';

export interface OverlayState {
  hybridLabels: boolean;
  hillshade: boolean;
  slope: boolean;
  contours: boolean;
  historicTopo: boolean;
  nhd: boolean;
  nwi: boolean;
  ssurgo: boolean;
  nlcd: boolean;
  plss: boolean;
  gbif: boolean;
  parcels: boolean;
  boundary: boolean;
  historicDistricts: boolean;
}

interface MapWorkspaceProps {
  boundaryGeoJson: GeoJsonFeatureCollection | null;
  region?:Region;
  activeLayers:LayerId[];
  setActiveLayers:(ids:LayerId[])=>void;
  parcels: CandidateParcel[];
  screeningResult: ScreeningResult | ParcelScreeningResult | null;
  gbifSpecies: string;
  gbifRecords: GbifRecord[];
  onGbifSpeciesChange: (sciName: string) => void;
  focusTarget: { lat: number; lon: number; zoom: number; preset?: ScreeningPresetId; nonce: number } | null;
  onPointSelected: (lat: number, lon: number) => void;
  onSnapPlssRequested: (lat: number, lon: number, level: 'aliquot' | 'section') => void;
  onPolygonCompleted: (polygon: GeoJsonPolygon) => void;
  onBatchImported: (imported: CandidateParcel[]) => void;
  onRunTransect: (coords: [number, number][]) => void;
  onOpenParcelDossier: (parcel: CandidateParcel) => void;
  onAnnounce: (msg: string) => void;
  requestedPreset: { id: ScreeningPresetId; nonce: number } | null;
}

const DEFAULT_OVERLAYS: OverlayState = {
  hybridLabels: true,
  hillshade: false,
  slope: false,
  contours: false,
  historicTopo: false,
  nhd: false,
  nwi: false,
  ssurgo: false,
  nlcd: false,
  plss: false,
  gbif: false,
  parcels: true,
  boundary: true,
  historicDistricts: false,
};

const GOOGLE_MAPS_API_KEY = ((import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '').trim();

export function MapWorkspace({
  region,activeLayers,setActiveLayers,
  boundaryGeoJson,
  parcels,
  screeningResult,
  gbifSpecies,
  gbifRecords,
  onGbifSpeciesChange,
  focusTarget,
  onPointSelected,
  onSnapPlssRequested,
  onPolygonCompleted,
  onBatchImported,
  onRunTransect,
  onOpenParcelDossier,
  onAnnounce,
  requestedPreset,
}: MapWorkspaceProps) {
  const mapPaneRef = useRef<HTMLDivElement | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapLayerRef = useRef<L.Layer | null>(null);
  const labelLayersRef = useRef<L.Layer[]>([]);
  const overlayLayersRef = useRef<Record<string, L.Layer>>({});
  const swipeLayerRef = useRef<L.Layer | null>(null);
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  const parcelGroupRef = useRef<L.LayerGroup | null>(null);
  const gbifGroupRef = useRef<L.LayerGroup | null>(null);
  const boundaryLayerRef = useRef<L.GeoJSON | null>(null);
  const districtLayerRef = useRef<L.GeoJSON | null>(null);
  const drawGroupRef = useRef<L.LayerGroup | null>(null);
  const measureGroupRef = useRef<L.LayerGroup | null>(null);

  // Permanent default: Google Satellite Hybrid whenever VITE_GOOGLE_MAPS_API_KEY is configured
  const [engine, setEngine] = useState<'leaflet' | 'google'>(() => (GOOGLE_MAPS_API_KEY ? 'google' : 'leaflet'));
  const [googleMapType, setGoogleMapType] = useState<GoogleMapTypeId>('hybrid');
  const [googleNotice, setGoogleNotice] = useState(false);
  const [mapCenter, setMapCenter] = useState({ lat: 34.48, lon: -95.48 });
  const [mapZoom, setMapZoom] = useState(8);
  const [cameraNonce, setCameraNonce] = useState(0);
  const viewportRef = useRef({ lat: 34.48, lon: -95.48, zoom: 8 });

  const [mode, setMode] = useState<MapToolMode>('point');
  const [basemap, setBasemap] = useState<BasemapId>('esri-clarity');
  const [activePreset, setActivePreset] = useState<ScreeningPresetId>('rivercane');
  const [overlays, setOverlays] = useState<OverlayState>(DEFAULT_OVERLAYS);
  const [swipeLayer, setSwipeLayer] = useState<SwipeLayerId>('off');
  const [swipePct, setSwipePct] = useState(52);
  const [opacities, setOpacities] = useState<Record<string, number>>({
    hillshade: 0.72,
    slope: 0.58,
    contours: 0.75,
    historicTopo: 0.72,
    nhd: 0.85,
    nwi: 0.55,
    ssurgo: 0.52,
    nlcd: 0.48,
    plss: 0.78,
  });
  const [dockOpen, setDockOpen] = useState(false);
  const [drawPoints, setDrawPoints] = useState<[number, number][]>([]);
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const handleMapCoordClick = useCallback(
    (lat: number, lon: number) => {
      const m = modeRef.current;
      if (m === 'point') {
        onPointSelected(lat, lon);
      } else if (m === 'snap-aliquot') {
        onSnapPlssRequested(lat, lon, 'aliquot');
      } else if (m === 'snap-section') {
        onSnapPlssRequested(lat, lon, 'section');
      } else if (m === 'draw') {
        setDrawPoints((prev) => [...prev, [lon, lat]]);
      } else {
        setMeasurePoints((prev) => [...prev, [lon, lat]]);
      }
    },
    [onPointSelected, onSnapPlssRequested],
  );

  const applyPreset = (preset: ScreeningPresetId) => {
    setActivePreset(preset);
    if (preset === 'rivercane') {
      setBasemap('esri-clarity');
      setOverlays((o) => ({
        ...o,
        hybridLabels: true,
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
      onAnnounce('Applied Rivercane & Riparian preset (Esri Clarity Satellite + NHD + NWI + SSURGO + GBIF).');
    } else if (preset === 'lidar') {
      setBasemap('esri-clarity');
      setOverlays((o) => ({
        ...o,
        hybridLabels: true,
        hillshade: true,
        slope: false,
        contours: true,
        nhd: true,
        nwi: false,
        ssurgo: false,
        nlcd: false,
        plss: true,
      }));
      onAnnounce('Applied LiDAR Relief preset (3DEP Multidirectional Hillshade + 5-ft Contours + PLSS).');
    } else {
      setBasemap('naip-cir');
      setOverlays((o) => ({
        ...o,
        hybridLabels: true,
        hillshade: false,
        slope: true,
        contours: false,
        nhd: true,
        nwi: false,
        ssurgo: false,
        nlcd: false,
        plss: true,
      }));
      onAnnounce('Applied Spectral & Terrain preset (NAIP Color-Infrared + 3DEP Slope + PLSS).');
    }
  };

  useEffect(() => {
    if (!requestedPreset) return;
    applyPreset(requestedPreset.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedPreset?.nonce]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (engine !== 'leaflet' || !mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      center: [viewportRef.current.lat, viewportRef.current.lon],
      zoom: viewportRef.current.zoom,
      zoomControl: false,
      preferCanvas: true,
    });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomright', imperial: true, metric: true }).addTo(map);

    // Create dedicated pane for Swipe Compare right-hand clipped layer
    const swipePane = map.createPane('swipePane');
    swipePane.style.zIndex = '390';
    swipePane.style.pointerEvents = 'none';

    markerGroupRef.current = L.layerGroup().addTo(map);
    parcelGroupRef.current = L.layerGroup().addTo(map);
    gbifGroupRef.current = L.layerGroup().addTo(map);
    drawGroupRef.current = L.layerGroup().addTo(map);
    measureGroupRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      handleMapCoordClick(e.latlng.lat, e.latlng.lng);
    });

    map.on('moveend zoomend', () => {
      const c = map.getCenter();
      const z = map.getZoom();
      viewportRef.current = { lat: c.lat, lon: c.lng, zoom: z };
      setMapCenter({ lat: c.lat, lon: c.lng });
      setMapZoom(z);
    });

    mapRef.current = map;
    const resize=new ResizeObserver(()=>map.invalidateSize({pan:false}));
    resize.observe(mapElRef.current);
    return () => {
      resize.disconnect();
      map.remove();
      mapRef.current = null;
      basemapLayerRef.current = null;
      labelLayersRef.current = [];
      overlayLayersRef.current = {};
      swipeLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  // Basemap switcher (Esri Clarity Satellite default + NAIP CIR/NDVI + Esri Wayback)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (basemapLayerRef.current) {
      map.removeLayer(basemapLayerRef.current);
      basemapLayerRef.current = null;
    }

    let layer: L.Layer;
    switch (basemap) {
      case 'esri-clarity':
        layer = L.tileLayer('https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
          attribution: 'Imagery © Esri World Imagery Clarity',
          maxZoom: 19,
        });
        break;
      case 'esri-imagery':
        layer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
          attribution: 'Imagery © Esri, USDA, USGS',
          maxZoom: 19,
        });
        break;
      case 'naip-natural':
        layer = createArcGisImageOverlay('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer', {
          renderingRule: { rasterFunction: 'NaturalColor' },
          opacity: 1,
          format: 'jpg',
          attribution: 'NAIP Plus 0.6m © USGS',
        });
        break;
      case 'naip-cir':
        layer = createArcGisImageOverlay('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer', {
          renderingRule: { rasterFunction: 'FalseColorComposite' },
          opacity: 1,
          format: 'jpg',
          attribution: 'NAIP Color-IR © USGS',
        });
        break;
      case 'naip-ndvi':
        layer = createArcGisImageOverlay('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer', {
          renderingRule: { rasterFunction: 'NDVI_Color' },
          opacity: 1,
          format: 'png32',
          attribution: 'NAIP NDVI © USGS',
        });
        break;
      case 'wayback-winter-2026':
        layer = L.tileLayer(WAYBACK_VINTAGES.winter2026.url, { attribution: 'Esri Wayback (Feb 2026)', maxZoom: 19 });
        break;
      case 'wayback-summer-2026':
        layer = L.tileLayer(WAYBACK_VINTAGES.summer2026.url, { attribution: 'Esri Wayback (Aug 2026)', maxZoom: 19 });
        break;
      case 'wayback-historic-2014':
        layer = L.tileLayer(WAYBACK_VINTAGES.historic2014.url, { attribution: 'Esri Wayback (Feb 2014)', maxZoom: 19 });
        break;
      case 'usa-topo':
        layer = L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer/tile/{z}/{y}/{x}', {
          attribution: 'Historical/USA Topo © USGS / Esri',
          maxZoom: 15,
        });
        break;
      case 'usgs-topo':
        layer = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', {
          attribution: 'Topo © USGS National Map',
          maxZoom: 16,
        });
        break;
      default:
        layer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© OpenStreetMap contributors',
          maxZoom: 19,
        });
    }
    layer.addTo(map);
    if ('bringToBack' in layer && typeof (layer as L.TileLayer).bringToBack === 'function') {
      (layer as L.TileLayer).bringToBack();
    }
    basemapLayerRef.current = layer;
  }, [basemap, engine]);

  // Hybrid Reference Labels (roads + boundaries + places over satellite)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const l of labelLayersRef.current) map.removeLayer(l);
    labelLayersRef.current = [];

    if (overlays.hybridLabels && basemap !== 'usgs-topo' && basemap !== 'usa-topo' && basemap !== 'osm') {
      const roads = L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        { opacity: 0.72, maxZoom: 19, zIndex: 350 },
      ).addTo(map);
      const places = L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { opacity: 0.9, maxZoom: 19, zIndex: 351 },
      ).addTo(map);
      labelLayersRef.current = [roads, places];
    }
  }, [overlays.hybridLabels, basemap, engine]);

  // Split-Screen Swipe Compare Layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (swipeLayerRef.current) {
      map.removeLayer(swipeLayerRef.current);
      swipeLayerRef.current = null;
    }
    if (swipeLayer === 'off') return;

    const swipePane = map.getPane('swipePane');
    let layer: L.Layer;
    if (swipeLayer === 'hillshade') {
      layer = createArcGisImageOverlay('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer', {
        renderingRule: { rasterFunction: 'Hillshade Multidirectional' },
        opacity: 1,
        format: 'png32',
        attribution: 'Swipe: 3DEP Hillshade',
      });
    } else if (swipeLayer === 'naip-cir') {
      layer = createArcGisImageOverlay('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer', {
        renderingRule: { rasterFunction: 'FalseColorComposite' },
        opacity: 1,
        format: 'jpg',
      });
    } else if (swipeLayer === 'naip-ndvi') {
      layer = createArcGisImageOverlay('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer', {
        renderingRule: { rasterFunction: 'NDVI_Color' },
        opacity: 1,
        format: 'png32',
      });
    } else if (swipeLayer === 'usa-topo') {
      layer = L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 15,
      });
    } else {
      layer = L.tileLayer(WAYBACK_VINTAGES.historic2014.url, { maxZoom: 19 });
    }
    // Place inside swipePane so CSS clip-path cleanly peels it horizontally
    if ('options' in layer && (layer as L.TileLayer).options) {
      (layer as L.TileLayer).options.pane = 'swipePane';
    }
    layer.addTo(map);
    if (swipePane) {
      swipePane.style.clipPath = `inset(0 0 0 ${swipePct}%)`;
    }
    swipeLayerRef.current = layer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swipeLayer, engine]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const swipePane = map.getPane('swipePane');
    if (swipePane) {
      swipePane.style.clipPath = swipeLayer === 'off' ? '' : `inset(0 0 0 ${swipePct}%)`;
    }
  }, [swipePct, swipeLayer]);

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
      historicTopo: () =>
        L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer/tile/{z}/{y}/{x}', {
          opacity: opacities.historicTopo ?? 0.72,
          maxZoom: 15,
          attribution: 'USA Topo © USGS / Esri',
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
          layers: 'show:1,2,3',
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
  }, [overlays, opacities, engine]);

  // Choctaw Reservation Boundary & Historic Districts
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (boundaryLayerRef.current) {
      map.removeLayer(boundaryLayerRef.current);
      boundaryLayerRef.current = null;
    }
    if (districtLayerRef.current) {
      map.removeLayer(districtLayerRef.current);
      districtLayerRef.current = null;
    }
    if (overlays.historicDistricts) {
      districtLayerRef.current = L.geoJSON(HISTORIC_CHOCTAW_DISTRICTS_GEOJSON as GeoJSON.GeoJsonObject, {
        style: (feat) => {
          const col = String(feat?.properties?.color ?? '#0d6e4c');
          return { color: col, weight: 1.8, fillColor: col, fillOpacity: 0.08 };
        },
        interactive: false,
      }).addTo(map);
    }
    if (boundaryGeoJson && overlays.boundary) {
      boundaryLayerRef.current = L.geoJSON(boundaryGeoJson as GeoJSON.GeoJsonObject, {
        style: {
          color: '#24a876',
          weight: 2.5,
          dashArray: '7,5',
          fillColor: '#0d6e4c',
          fillOpacity: 0.05,
        },
        interactive: false,
      }).addTo(map);
    }
  }, [boundaryGeoJson, overlays.boundary, overlays.historicDistricts, engine]);

  useEffect(()=>{
    const map=mapRef.current;
    if(!map || engine!=='leaflet'||!region)return;
    const group=L.layerGroup().addTo(map);
    for(const id of activeLayers){
      const color=layers[id][1];
      if(id==='mines'||id==='habitat'){
        for(const item of region[id]){
          const tip='areaId' in item?item.name+' · '+item.areaId:'Critical habitat · '+item.name;
          L.geoJSON(item.geometry as GeoJSON.GeoJsonObject,{style:{color,fillColor:color,fillOpacity:0.28,weight:2},interactive:mode==='point'})
            .bindTooltip(textNode(tip),{sticky:true}).addTo(group);
        }
      }else for(const item of region[id]){
        const label=item.name+' · '+item.id;
        const marker=L.circleMarker([item.lat,item.lon],{radius:5.5,fillOpacity:.98,fillColor:color,color:'#fff',weight:1.6,interactive:mode==='point',bubblingMouseEvents:false})
          .bindTooltip(textNode(label)).addTo(group);
        marker.on('click',()=>{if(mode==='point'){map.flyTo([item.lat,item.lon],Math.max(12,map.getZoom()));onPointSelected(item.lat,item.lon)}});
      }
    }
    return ()=>{map.removeLayer(group)};
  },[region,activeLayers,mode,engine,onPointSelected]);

  // Saved Candidate Parcels Layer
  useEffect(() => {
    const grp = parcelGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!overlays.parcels) return;

    for (const p of parcels) {
      const color = p.compositeScore >= 80 ? '#0d6e4c' : p.compositeScore >= 65 ? '#0e6d94' : '#c46d1b';
      if (p.boundary) {
        const poly = L.geoJSON(p.boundary as GeoJSON.GeoJsonObject, {
          style: { color, weight: 2.4, fillColor: color, fillOpacity: 0.24 },
        });
        poly.bindTooltip(textNode(p.name));
        poly.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          onOpenParcelDossier(p);
        });
        poly.addTo(grp);
      }
      const marker = L.marker([p.centroid.lat, p.centroid.lon], {
        icon: createSvgMarkerIcon(color, p.screening?String(p.compositeScore):'–', 28),
      });
      marker.bindTooltip(textNode(p.name+(p.screening?' · '+p.compositeScore+'/100':' · Awaiting screening')));
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onOpenParcelDossier(p);
      });
      marker.addTo(grp);
    }
  }, [parcels, overlays.parcels, onOpenParcelDossier, engine]);

  // Active Target Reticle & Polygon
  useEffect(() => {
    const grp = markerGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!screeningResult) return;

    if ('polygon' in screeningResult && screeningResult.polygon) {
      L.geoJSON(screeningResult.polygon as GeoJSON.GeoJsonObject, {
        style: { color: '#c46d1b', weight: 2.5, fillColor: '#c46d1b', fillOpacity: 0.16, dashArray: '4,4' },
        interactive: false,
      }).addTo(grp);
    }
    L.marker([screeningResult.coordinates.lat, screeningResult.coordinates.lon], {
      icon: createTargetReticleIcon(),
      interactive: false,
    }).addTo(grp);
  }, [screeningResult, engine]);

  // Live GBIF Occurrences Layer
  useEffect(() => {
    const grp = gbifGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!overlays.gbif) return;

    const meta = CHOCTAW_CULTURAL_SPECIES.find((s) => s.scientificName.toLowerCase() === gbifSpecies.toLowerCase());
    const pinColor = meta?.markerColor ?? '#0d6e4c';
    for (const r of gbifRecords) {
      L.circleMarker([r.lat, r.lon], {
        radius: 6,
        fillColor: pinColor,
        color: '#ffffff',
        weight: 1.5,
        fillOpacity: 0.9,
      })
        .bindPopup(textNode([r.commonName??r.scientificName,r.scientificName,r.locality??r.county??'SE Oklahoma',r.eventDate?.slice(0,10)].filter(Boolean).join(' · ')))
        .addTo(grp);
    }
  }, [gbifRecords, gbifSpecies, overlays.gbif, engine]);

  // Draw Polygon Preview
  useEffect(() => {
    const grp = drawGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (drawPoints.length === 0) return;

    const latLngs = drawPoints.map(([lon, lat]) => [lat, lon] as [number, number]);
    for (const ll of latLngs) {
      L.circleMarker(ll, { radius: 5, fillColor: '#c46d1b', color: '#fff', weight: 2, fillOpacity: 1 }).addTo(grp);
    }
    if (latLngs.length >= 2) {
      L.polygon(latLngs, { color: '#c46d1b', weight: 2, fillColor: '#c46d1b', fillOpacity: 0.16 }).addTo(grp);
    }
  }, [drawPoints, engine]);

  // Distance & Riparian Buffer Measure Preview
  useEffect(() => {
    const grp = measureGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (measurePoints.length === 0) return;

    const latLngs = measurePoints.map(([lon, lat]) => [lat, lon] as [number, number]);
    for (const ll of latLngs) {
      L.circleMarker(ll, { radius: 5, fillColor: '#0e6d94', color: '#fff', weight: 2, fillOpacity: 1 }).addTo(grp);
    }
    if (latLngs.length >= 2) {
      L.polyline(latLngs, { color: '#38a3cf', weight: 3, dashArray: '6,5' }).addTo(grp);
    }
  }, [measurePoints, engine]);

  // Quick Jump Pan/Zoom — NEVER switches the user away from their selected map engine
  useEffect(() => {
    if (!focusTarget) return;
    viewportRef.current = { lat: focusTarget.lat, lon: focusTarget.lon, zoom: focusTarget.zoom };
    setMapCenter({ lat: focusTarget.lat, lon: focusTarget.lon });
    setMapZoom(focusTarget.zoom);
    setCameraNonce((n) => n + 1);
    if (mapRef.current) {
      mapRef.current.stop().setView([focusTarget.lat,focusTarget.lon],focusTarget.zoom,{animate:false});
    }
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
    const polygon: GeoJsonPolygon = { type: 'Polygon', coordinates: [[...drawPoints, drawPoints[0]]] };
    setDrawPoints([]);
    setMode('point');
    onPolygonCompleted(polygon);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lon = Number(coordMatch[2]);
      if (isValidFiniteCoord(lat, lon) && isWithinOklahomaBounds(lat, lon)) {
        viewportRef.current = { lat, lon, zoom: 14 };
        setMapCenter({ lat, lon });
        setMapZoom(14);
        setCameraNonce((n) => n + 1);
        mapRef.current?.flyTo([lat, lon], 14, { duration: 0.6 });
        onPointSelected(lat, lon);
        return;
      }
      onAnnounce('Coordinates must be within Oklahoma (33.4–37.1°N, 103.1–94.3°W).');
      return;
    }

    const ql=q.toLowerCase().replace(/ county$/,'');
    const match=CHOCTAW_COUNTIES.find(c=>[c.name,c.seat].some(n=>n.toLowerCase().replaceAll(' ','')===ql.replaceAll(' ','')));
    if(match){viewportRef.current={...match.center,zoom:10};setMapCenter(match.center);setMapZoom(10);setCameraNonce(n=>n+1);mapRef.current?.flyTo([match.center.lat,match.center.lon],10);onAnnounce('Viewing '+match.name+' County. Pick a point to screen.');return}
    const lm = LANDMARK_PRESETS.find((l) => l.name.toLowerCase().includes(ql) || l.region.toLowerCase().includes(ql));
    if (lm) {
      viewportRef.current = { lat: lm.center.lat, lon: lm.center.lon, zoom: lm.zoom };
      setMapCenter({ lat: lm.center.lat, lon: lm.center.lon });
      setMapZoom(lm.zoom);
      setCameraNonce((n) => n + 1);
      mapRef.current?.flyTo([lm.center.lat, lm.center.lon], lm.zoom, { duration: 0.6 });
      onPointSelected(lm.center.lat, lm.center.lon);
      return;
    }
    const county = CHOCTAW_COUNTIES.find((c) => c.name.toLowerCase().includes(ql) || c.seat.toLowerCase().includes(ql));
    if (county) {
      viewportRef.current = { lat: county.center.lat, lon: county.center.lon, zoom: 11 };
      setMapCenter({ lat: county.center.lat, lon: county.center.lon });
      setMapZoom(11);
      setCameraNonce((n) => n + 1);
      mapRef.current?.flyTo([county.center.lat, county.center.lon], 11, { duration: 0.6 });
      onAnnounce(`Centered map on ${county.name} County.`);
      return;
    }
    onAnnounce('No matching county, corridor, or Oklahoma lat,lon found.');
  };

  const handleBatchUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseBatchParcelFile(file.name, text);
      if (imported.length === 0) {
        onAnnounce('No valid Oklahoma tract geometries found in uploaded file.');
        return;
      }
      if (imported.length === 1 && imported[0].boundary) {
        const poly = imported[0].boundary;
        const c = imported[0].centroid;
        viewportRef.current = { lat: c.lat, lon: c.lon, zoom: 14 };
        setMapCenter(c);
        setMapZoom(14);
        setCameraNonce((n) => n + 1);
        if (mapRef.current) {
          mapRef.current.fitBounds(
            L.latLngBounds(poly.coordinates[0].map(([lon, lat]) => [lat, lon] as [number, number])),
            { padding: [50, 50] },
          );
        }
        onPolygonCompleted(poly);
      } else {
        await onBatchImported(imported);
      }
    } catch {
      onAnnounce('Failed to parse uploaded file. Supported: .geojson, .json, .kml, .gpx, .csv.');
    }
  };

  const handleSwipeDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const pane = mapPaneRef.current;
    if (!pane) return;
    const onMove = (mv: PointerEvent) => {
      const r = pane.getBoundingClientRect();
      const pct = Math.max(8, Math.min(92, ((mv.clientX - r.left) / r.width) * 100));
      setSwipePct(pct);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const draftAcres =
    drawPoints.length >= 3
      ? polygonAreaAcres({ type: 'Polygon', coordinates: [[...drawPoints, drawPoints[0]]] })
      : 0;

  let measureDistM = 0;
  for (let i = 1; i < measurePoints.length; i++) {
    measureDistM += haversineDistanceM(
      { lon: measurePoints[i - 1][0], lat: measurePoints[i - 1][1] },
      { lon: measurePoints[i][0], lat: measurePoints[i][1] },
    );
  }
  const measureDistFt = measureDistM * 3.28084;
  const rivercaneBufferAcres = (measureDistFt * 50) / 43560;

  return (
    <div ref={mapPaneRef} className="map-pane">
      {engine === 'google' && GOOGLE_MAPS_API_KEY ? (
        <GoogleMapEngine
          apiKey={GOOGLE_MAPS_API_KEY}
          center={mapCenter}
          zoom={mapZoom}
          cameraNonce={cameraNonce}
          googleMapType={googleMapType}
          onGoogleMapTypeChange={setGoogleMapType}
          overlays={overlays}
          opacities={opacities}
          boundaryGeoJson={boundaryGeoJson}
          parcels={parcels}
          gbifRecords={gbifRecords}
          screeningResult={screeningResult}
          drawPoints={drawPoints}
          measurePoints={measurePoints}
          onMapCoordClick={handleMapCoordClick}
          onOpenParcelDossier={onOpenParcelDossier}
          onViewportChange={(c, z) => {
            viewportRef.current = { lat: c.lat, lon: c.lon, zoom: z };
            setMapCenter(c);
            setMapZoom(z);
          }}
          onSwitchToEsri={() => {
            setEngine('leaflet');
            setGoogleNotice(false);
            onAnnounce('Switched to Esri / Leaflet for NAIP CIR/NDVI, Wayback leaf-off & Swipe Compare.');
          }}
        />
      ) : (
        <div ref={mapElRef} className="map-container" aria-label="Interactive Choctaw Nation Satellite GIS Map" />
      )}

      {/* Draggable Split-Screen Swipe Handle (Esri / Leaflet mode) */}
      {engine === 'leaflet' && swipeLayer !== 'off' && (
        <div className="swipe-handle" style={{ left: `${swipePct}%` }}>
          <button
            type="button"
            className="swipe-knob"
            aria-label="Drag to compare satellite and overlay layer"
            onPointerDown={handleSwipeDrag}
          >
            <Columns2 size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Floating Toolbar */}
      <div className="map-toolbar">
        <div className="map-tool-group" role="group" aria-label="Screening tools">
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'point'}
            onClick={() => {
              setMode('point');
              setDrawPoints([]);
              setMeasurePoints([]);
            }}
          >
            <Crosshair size={13} aria-hidden="true" />
            <span>Point</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'snap-aliquot'}
            title="1-click snap surveyed BLM 40-acre Dawes-era quarter-quarter aliquot"
            onClick={() => {
              setMode('snap-aliquot');
              setDrawPoints([]);
              setMeasurePoints([]);
              onAnnounce('Snap 40-ac mode active: click any point to snap its surveyed BLM PLSS aliquot boundary.');
            }}
          >
            <Grid2x2 size={13} aria-hidden="true" />
            <span>40 ac</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'snap-section'}
            title="1-click snap surveyed BLM 640-acre PLSS section"
            onClick={() => {
              setMode('snap-section');
              setDrawPoints([]);
              setMeasurePoints([]);
              onAnnounce('Snap Section mode active: click any point to snap its surveyed 640-acre PLSS section.');
            }}
          >
            <Grid2x2 size={13} aria-hidden="true" />
            <span>640 ac</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'draw'}
            onClick={() => {
              setMode('draw');
              setDrawPoints([]);
              setMeasurePoints([]);
            }}
          >
            <Pentagon size={13} aria-hidden="true" />
            <span>Draw</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-pressed={mode === 'measure'}
            onClick={() => {
              setMode('measure');
              setDrawPoints([]);
              setMeasurePoints([]);
            }}
          >
            <Ruler size={13} aria-hidden="true" />
            <span>Transect</span>
          </button>
        </div>

        <form className="map-search-form" onSubmit={handleSearchSubmit}>
          <Search size={13} aria-hidden="true" style={{ color: 'var(--ink-muted)' }} />
          <label htmlFor="map-coord-search" className="visually-hidden">
            Search lat, lon or county/corridor
          </label>
          <input
            id="map-coord-search"
            className="map-search-input"
            type="search"
            placeholder="County, town or lat, lon"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button className="search-go" aria-label="Search map" type="submit">Go</button>
        </form>

        <label className="map-tool-group" style={{ cursor: 'pointer', padding: '4px 8px', fontSize: 12, fontWeight: 700 }} title="Import .geojson, .kml, .gpx, or .csv tracts">
          <Upload size={13} aria-hidden="true" />
          <span>Import</span>
          <input
            type="file"
            accept=".geojson,.json,.kml,.gpx,.csv,application/geo+json,application/json,text/csv"
            className="visually-hidden"
            onChange={(e) => {
              void handleBatchUpload(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
        </label>

        {GOOGLE_MAPS_API_KEY&&<div className="map-tool-group" role="group" aria-label="Satellite engine">
          <button
            type="button"
            className="tool-btn"
            aria-pressed={engine === 'google'}
            onClick={() => {
              if (GOOGLE_MAPS_API_KEY) {
                setEngine('google');
                setSwipeLayer('off');
                setGoogleNotice(false);
              } else {
                setGoogleNotice((v) => !v);
              }
            }}
          >
            <Globe size={13} aria-hidden="true" />
            <span>Google</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-pressed={engine === 'leaflet'}
            onClick={() => {
              setEngine('leaflet');
              setGoogleNotice(false);
            }}
          >
            <Layers size={13} aria-hidden="true" />
            <span>Esri</span>
          </button>
        </div>}
      </div>

      {googleNotice && !GOOGLE_MAPS_API_KEY && (
        <div className="map-hint-banner" role="status" style={{ maxWidth: 440 }}>
          <span>
            To enable Google Maps Satellite/Hybrid, add <code>VITE_GOOGLE_MAPS_API_KEY</code> (free Demo Key at{' '}
            <a
              href="https://mapsplatform.google.com/maps-demo-key?utm_campaign=gmp_git_agentskills_v1"
              target="_blank"
              rel="noreferrer"
              style={{ color: '#7ee0b8' }}
            >
              mapsplatform.google.com/maps-demo-key
            </a>
            ). Using crisp Esri Clarity sub-meter satellite right now.
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setGoogleNotice(false)}>
            OK
          </button>
        </div>
      )}

      {(mode === 'snap-aliquot' || mode === 'snap-section') && (
        <div className="map-hint-banner" role="status">
          <span>
            Click anywhere on the map to snap its surveyed BLM PLSS{' '}
            <strong>{mode === 'snap-aliquot' ? '40-acre Dawes-era aliquot' : '640-acre section'}</strong> &amp; run full multi-point screening.
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setMode('point')}>
            Done
          </button>
        </div>
      )}

      {mode === 'draw' && (
        <div className="map-hint-banner" role="status">
          <span>
            Click tract corners ({drawPoints.length} pts{draftAcres > 0 ? ` · ~${draftAcres.toFixed(1)} ac` : ''})
          </span>
          <button type="button" className="btn btn-sm btn-earth" disabled={drawPoints.length < 3} onClick={finishPolygon}>
            <Check size={13} aria-hidden="true" />
            <span>Screen Tract</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => { setDrawPoints([]); setMode('point'); }}>
            <Trash2 size={13} aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>
      )}

      {mode === 'measure' && (
        <div className="map-hint-banner" role="status">
          <span className="mono">
            {measurePoints.length} pts · {Math.round(measureDistFt).toLocaleString()} ft ({(measureDistM / 1609.34).toFixed(2)} mi)
            {measureDistM > 0 ? ` · 50-ft cane buffer ≈ ${rivercaneBufferAcres.toFixed(2)} ac` : ''}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-earth"
            disabled={measurePoints.length < 2}
            onClick={() => onRunTransect(measurePoints)}
          >
            <Mountain size={13} aria-hidden="true" />
            <span>3DEP Profile</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setMeasurePoints([])}>
            Clear
          </button>
          <button type="button" className="btn btn-sm" onClick={() => { setMeasurePoints([]); setMode('point'); }}>
            Done
          </button>
        </div>
      )}

      {/* Split-Screen Swipe Compare Selector (Esri/Leaflet engine) */}
      {engine === 'leaflet' && (
        <div className="swipe-controls-bar" role="group" aria-label="Split-screen swipe compare">
          <Columns2 size={14} aria-hidden="true" style={{ color: 'var(--accent-forest)' }} />
          <label htmlFor="swipe-layer-select" style={{ fontWeight: 700, fontSize: 11.5 }}>
            Swipe:
          </label>
          <select
            id="swipe-layer-select"
            value={swipeLayer}
            onChange={(e) => setSwipeLayer(e.target.value as SwipeLayerId)}
            style={{ height: 26, borderRadius: 5, border: '1px solid var(--border-strong)', background: 'var(--bg-surface-elevated)', fontSize: 11.5, padding: '0 6px' }}
          >
            <option value="off">Off</option>
            <option value="hillshade">3DEP LiDAR Hillshade</option>
            <option value="naip-cir">NAIP Color-Infrared (CIR)</option>
            <option value="naip-ndvi">NAIP Live NDVI</option>
            <option value="usa-topo">USGS Historical / USA Topo</option>
            <option value="wayback-2014">Wayback Feb 2014 (Leaf-Off)</option>
          </select>
        </div>
      )}

      {/* Universal Collapsible Layer Control & Preset Dock (works on BOTH Google and Esri!) */}
      <div className="layer-dock" style={{ bottom: engine === 'google' ? 24 : 16 }}>
        <button
          type="button"
          className="layer-dock-toggle"
          aria-expanded={dockOpen}
          onClick={() => setDockOpen((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Layers size={14} aria-hidden="true" />
            <span>Map layers</span>
            {!dockOpen&&engine==='leaflet'&&activeLayers.slice(0,2).map(id=><span className="legend" key={id}><i style={{background:layers[id][1]}}/>{layers[id][0]}</span>)}
          </span>
          {dockOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
        </button>

        {dockOpen && (
          <div className="layer-dock-body">
            <div className="layer-section-label">Regional evidence · Esri</div>
            {!region&&<p className="fine">Regional data pending or unavailable.</p>}
            {(Object.keys(layers) as LayerId[]).map(id=><label key={id} className="regional-layer">
              <input type="checkbox" checked={engine==='leaflet'&&activeLayers.includes(id)} onChange={e=>{setEngine('leaflet');setActiveLayers(e.target.checked?[...new Set([...activeLayers,id])]:activeLayers.filter(x=>x!==id))}}/>
              <i style={{background:layers[id][1]}}/>{layers[id][0]}<small>{region?.[id].length??'—'} {id==='mines'?'polygons':'records'}</small>
            </label>)}

            <div>
              <div className="layer-section-label">Reclamation Presets</div>
              <div className="preset-row">
                <button type="button" className="preset-btn" aria-pressed={activePreset === 'rivercane'} onClick={() => applyPreset('rivercane')}>
                  Rivercane
                </button>
                <button type="button" className="preset-btn" aria-pressed={activePreset === 'lidar'} onClick={() => applyPreset('lidar')}>
                  LiDAR Relief
                </button>
                <button type="button" className="preset-btn" aria-pressed={activePreset === 'terrain'} onClick={() => applyPreset('terrain')}>
                  Topo / Slope
                </button>
              </div>
            </div>

            {engine === 'leaflet' && (
              <div>
                <label htmlFor="basemap-select" className="layer-section-label" style={{ display: 'block' }}>
                  Esri / NAIP / Wayback Basemap
                </label>
                <select
                  id="basemap-select"
                  value={basemap}
                  onChange={(e) => setBasemap(e.target.value as BasemapId)}
                  style={{ width: '100%', height: 30, borderRadius: 6, border: '1px solid var(--border-strong)', background: 'var(--bg-surface-elevated)', padding: '0 8px', fontSize: 12 }}
                >
                  <optgroup label="High-Res Satellite">
                    <option value="esri-clarity">Esri Clarity Satellite (Sub-Meter)</option>
                    <option value="esri-imagery">Esri World Imagery</option>
                  </optgroup>
                  <optgroup label="USGS NAIP Plus (0.6m Aerial &amp; Spectral)">
                    <option value="naip-natural">NAIP Natural Color (0.6m)</option>
                    <option value="naip-cir">NAIP Color-Infrared (Vegetation = Red)</option>
                    <option value="naip-ndvi">NAIP Live NDVI Density</option>
                  </optgroup>
                  <optgroup label="Esri Wayback (Leaf-Off / Time Machine)">
                    <option value="wayback-winter-2026">Winter Leaf-Off (Feb 2026)</option>
                    <option value="wayback-summer-2026">Summer Leaf-On (Aug 2026)</option>
                    <option value="wayback-historic-2014">Historical Leaf-Off (Feb 2014)</option>
                  </optgroup>
                  <optgroup label="Historical &amp; Topo Reference">
                    <option value="usa-topo">USGS Historical / USA Topo Maps</option>
                    <option value="usgs-topo">USGS National Map Topo</option>
                    <option value="osm">OpenStreetMap</option>
                  </optgroup>
                </select>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="layer-section-label">GIS Overlays ({engine === 'google' ? 'on Google Hybrid' : 'on Esri'})</div>
              {engine === 'leaflet' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={overlays.hybridLabels}
                    onChange={(e) => setOverlays((prev) => ({ ...prev, hybridLabels: e.target.checked }))}
                  />
                  <span>Hybrid Roads, Towns &amp; Borders Labels</span>
                </label>
              )}
              {(
                [
                  ['hillshade', '3DEP LiDAR Multidirectional Hillshade'],
                  ['slope', '3DEP Bare-Earth Slope Map'],
                  ['contours', '3DEP 5-ft Contours'],
                  ['historicTopo', 'USGS Historical / USA Topo Overlay'],
                  ['nhd', 'USGS NHD Hydrography'],
                  ['nwi', 'USFWS NWI Wetlands'],
                  ['ssurgo', 'USDA SSURGO Soils (WMS)'],
                  ['nlcd', 'NLCD 2021 Land Cover (WMS)'],
                  ['plss', 'BLM PLSS Sections & Aliquots (Z≥10)'],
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
              <div className="layer-section-label">Boundaries, Districts &amp; Occurrences</div>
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
                  checked={overlays.historicDistricts}
                  onChange={(e) => setOverlays((prev) => ({ ...prev, historicDistricts: e.target.checked }))}
                />
                <span>Historic Choctaw Districts (3)</span>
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
                  style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border-strong)', background: 'var(--bg-surface-elevated)', padding: '0 6px', fontSize: 11.5 }}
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
