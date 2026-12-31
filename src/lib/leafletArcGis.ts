import L from 'leaflet';

/**
 * Custom dynamic ArcGIS ImageServer layer for USGS 3DEP Bare-Earth raster functions
 * (Multidirectional Hillshade, Slope Map, 5ft Contours) without extra Leaflet plugins.
 */
export function createArcGisImageOverlay(
  serviceUrl: string,
  options: {
    renderingRule?: Record<string, unknown>;
    opacity?: number;
    zIndex?: number;
    attribution?: string;
    format?: string;
  } = {},
): L.Layer {
  const DynamicLayer = L.Layer.extend({
    onAdd(map: L.Map) {
      this._map = map;
      this._img = L.DomUtil.create('img', 'leaflet-image-layer leaflet-zoom-hide') as HTMLImageElement;
      this._img.alt = '';
      this._img.style.opacity = String(options.opacity ?? 0.75);
      this._img.style.pointerEvents = 'none';
      this._img.style.position = 'absolute';
      this._img.style.visibility = 'hidden';
      this._img.addEventListener('load', () => {
        if (this._img) this._img.style.visibility = 'visible';
      });
      this._img.addEventListener('error', () => {
        if (this._img) this._img.style.visibility = 'hidden';
      });
      if (options.zIndex !== undefined) {
        this._img.style.zIndex = String(options.zIndex);
      }
      const pane = this.getPane() ?? map.getPane('overlayPane');
      pane?.appendChild(this._img);
      this._update = this._update.bind(this);
      map.on('moveend zoomend resize', this._update);
      this._update();
    },

    onRemove(map: L.Map) {
      map.off('moveend zoomend resize', this._update);
      if (this._img?.parentNode) {
        this._img.parentNode.removeChild(this._img);
      }
      this._img = null;
      this._map = null;
    },

    setOpacity(opacity: number) {
      if (this._img) this._img.style.opacity = String(opacity);
    },

    _update() {
      const map: L.Map | null = this._map;
      const img: HTMLImageElement | null = this._img;
      if (!map || !img) return;
      const bounds = map.getBounds();
      const size = map.getSize();
      const nw = map.latLngToLayerPoint(bounds.getNorthWest());
      const se = map.latLngToLayerPoint(bounds.getSouthEast());

      const sw3857 = L.CRS.EPSG3857.project(bounds.getSouthWest());
      const ne3857 = L.CRS.EPSG3857.project(bounds.getNorthEast());

      const params = new URLSearchParams({
        bbox: `${sw3857.x},${sw3857.y},${ne3857.x},${ne3857.y}`,
        bboxSR: '3857',
        imageSR: '3857',
        size: `${Math.min(1600, Math.round(size.x))},${Math.min(1600, Math.round(size.y))}`,
        format: options.format ?? 'png32',
        f: 'image',
      });
      if (options.renderingRule) {
        params.set('renderingRule', JSON.stringify(options.renderingRule));
      }

      L.DomUtil.setPosition(img, nw);
      img.style.width = `${se.x - nw.x}px`;
      img.style.height = `${se.y - nw.y}px`;
      img.src = `${serviceUrl}/exportImage?${params.toString()}`;
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new (DynamicLayer as any)({ attribution: options.attribution ?? '' }) as L.Layer;
}

/**
 * Custom dynamic ArcGIS MapServer export overlay (NHD, USFWS NWI, BLM PLSS)
 * supporting crisp transparency and instant opacity sliders.
 */
export function createArcGisMapExportOverlay(
  serviceUrl: string,
  options: {
    layers?: string;
    opacity?: number;
    zIndex?: number;
    attribution?: string;
    minZoom?: number;
  } = {},
): L.Layer {
  const DynamicMapLayer = L.Layer.extend({
    onAdd(map: L.Map) {
      this._map = map;
      this._img = L.DomUtil.create('img', 'leaflet-image-layer leaflet-zoom-hide') as HTMLImageElement;
      this._img.alt = '';
      this._img.style.opacity = String(options.opacity ?? 0.78);
      this._img.style.pointerEvents = 'none';
      this._img.style.position = 'absolute';
      this._img.style.visibility = 'hidden';
      this._img.addEventListener('load', () => {
        if (this._img) this._img.style.visibility = 'visible';
      });
      this._img.addEventListener('error', () => {
        if (this._img) this._img.style.visibility = 'hidden';
      });
      if (options.zIndex !== undefined) {
        this._img.style.zIndex = String(options.zIndex);
      }
      const pane = this.getPane() ?? map.getPane('overlayPane');
      pane?.appendChild(this._img);
      this._update = this._update.bind(this);
      map.on('moveend zoomend resize', this._update);
      this._update();
    },

    onRemove(map: L.Map) {
      map.off('moveend zoomend resize', this._update);
      if (this._img?.parentNode) {
        this._img.parentNode.removeChild(this._img);
      }
      this._img = null;
      this._map = null;
    },

    setOpacity(opacity: number) {
      if (this._img) this._img.style.opacity = String(opacity);
    },

    _update() {
      const map: L.Map | null = this._map;
      const img: HTMLImageElement | null = this._img;
      if (!map || !img) return;
      if (options.minZoom && map.getZoom() < options.minZoom) {
        img.style.display = 'none';
        return;
      }
      img.style.display = 'block';
      const bounds = map.getBounds();
      const size = map.getSize();
      const nw = map.latLngToLayerPoint(bounds.getNorthWest());
      const se = map.latLngToLayerPoint(bounds.getSouthEast());

      const sw3857 = L.CRS.EPSG3857.project(bounds.getSouthWest());
      const ne3857 = L.CRS.EPSG3857.project(bounds.getNorthEast());

      const params = new URLSearchParams({
        bbox: `${sw3857.x},${sw3857.y},${ne3857.x},${ne3857.y}`,
        bboxSR: '3857',
        imageSR: '3857',
        size: `${Math.min(1600, Math.round(size.x))},${Math.min(1600, Math.round(size.y))}`,
        transparent: 'true',
        format: 'png32',
        f: 'image',
      });
      if (options.layers) {
        params.set('layers', options.layers);
      }

      L.DomUtil.setPosition(img, nw);
      img.style.width = `${se.x - nw.x}px`;
      img.style.height = `${se.y - nw.y}px`;
      img.src = `${serviceUrl}/export?${params.toString()}`;
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new (DynamicMapLayer as any)({ attribution: options.attribution ?? '' }) as L.Layer;
}

/**
 * Generates clean custom SVG DivIcon markers (never relies on broken Leaflet PNG asset paths).
 */
export function createSvgMarkerIcon(color: string, label = '', size = 26): L.DivIcon {
  const html = label
    ? `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);display:grid;place-items:center;color:#fff;font:700 10px 'JetBrains Mono',monospace;">${label}</div>`
    : `<svg width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35))"><circle cx="14" cy="14" r="10" fill="${color}" stroke="#ffffff" stroke-width="2.5"/><circle cx="14" cy="14" r="3" fill="#ffffff"/></svg>`;
  return L.divIcon({
    html,
    className: 'custom-svg-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function createTargetReticleIcon(): L.DivIcon {
  return L.divIcon({
    html: `<svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true" style="filter:drop-shadow(0 2px 5px rgba(0,0,0,0.38))">
      <circle cx="19" cy="19" r="12" fill="rgba(158,74,44,0.18)" stroke="#9e4a2c" stroke-width="2.5"/>
      <circle cx="19" cy="19" r="3.5" fill="#9e4a2c" stroke="#fff" stroke-width="1.5"/>
      <line x1="19" y1="2" x2="19" y2="9" stroke="#fff" stroke-width="2.5"/>
      <line x1="19" y1="29" x2="19" y2="36" stroke="#fff" stroke-width="2.5"/>
      <line x1="2" y1="19" x2="9" y2="19" stroke="#fff" stroke-width="2.5"/>
      <line x1="29" y1="19" x2="36" y2="19" stroke="#fff" stroke-width="2.5"/>
    </svg>`,
    className: 'custom-svg-marker',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}
