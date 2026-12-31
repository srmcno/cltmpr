import { createDefaultFeeToTrustChecklist } from '@shared/choctawData.ts';
import { getPolygonCentroid, isValidFiniteCoord, isWithinOklahomaBounds, polygonAreaAcres } from '@shared/geometry.ts';
import type { CandidateParcel, GeoJsonPolygon } from '@shared/types.ts';

function makeBaseParcel(
  name: string,
  lat: number,
  lon: number,
  boundary: GeoJsonPolygon | null,
  notes: string,
): CandidateParcel {
  const now = new Date().toISOString();
  const acreage = boundary ? Number(polygonAreaAcres(boundary).toFixed(2)) : 0;
  return {
    id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'Imported Tract',
    county: 'Unknown',
    plssDescription: '',
    acreage,
    centroid: { lat, lon },
    boundary,
    status: 'Identified',
    sensitivityTier: 'public_poc',
    isSamplePoc: false,
    compositeScore: 0,
    rivercaneScore: 0,
    culturalScore: 0,
    feasibilityScore: 0,
    screening: null,
    checklist: createDefaultFeeToTrustChecklist(),
    localContextLabels: [],
    notes,
    createdAt: now,
    updatedAt: now,
  };
}

function closeRing(ring: number[][]): number[][] {
  if (ring.length < 3) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) return [...ring, first];
  return ring;
}

function parseGeoJson(raw: string): CandidateParcel[] {
  const obj = JSON.parse(raw) as {
    type?: string;
    geometry?: { type?: string; coordinates?: unknown };
    coordinates?: unknown;
    properties?: Record<string, unknown>;
    features?: { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[];
  };
  const features =
    obj.type === 'FeatureCollection' && Array.isArray(obj.features)
      ? obj.features
      : obj.type === 'Feature'
        ? [obj]
        : obj.type === 'Polygon' || obj.type === 'Point'
          ? [{ geometry: obj, properties: {} }]
          : [];

  const out: CandidateParcel[] = [];
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const props = f.properties ?? {};
    const name = String(props.name ?? props.NAME ?? props.title ?? `Imported Tract ${i + 1}`);
    const note = String(props.notes ?? props.description ?? 'Imported via GeoJSON batch loader. Click Re-Screen Live.');
    const g = f.geometry;
    if (g?.type === 'Polygon' && Array.isArray(g.coordinates)) {
      const rings = (g.coordinates as number[][][]).map(closeRing);
      if (rings[0]?.length >= 4) {
        const poly: GeoJsonPolygon = { type: 'Polygon', coordinates: rings };
        const c = getPolygonCentroid(poly);
        if (isWithinOklahomaBounds(c.lat, c.lon)) out.push(makeBaseParcel(name, c.lat, c.lon, poly, note));
      }
    } else if (g?.type === 'Point' && Array.isArray(g.coordinates)) {
      const [lon, lat] = g.coordinates as [number, number];
      if (isValidFiniteCoord(lat, lon) && isWithinOklahomaBounds(lat, lon)) {
        out.push(makeBaseParcel(name, lat, lon, null, note));
      }
    }
  }
  return out;
}

function parseKml(raw: string): CandidateParcel[] {
  const out: CandidateParcel[] = [];
  const placemarks = raw.match(/<Placemark[\s\S]*?<\/Placemark>/gi) ?? [];
  for (let i = 0; i < placemarks.length; i++) {
    const pm = placemarks[i];
    const nameMatch = pm.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
    const descMatch = pm.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
    const coordsMatch = pm.match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i);
    if (!coordsMatch) continue;
    const pts = coordsMatch[1]
      .trim()
      .split(/\s+/)
      .map((pair) => {
        const [lonS, latS] = pair.split(',');
        return [Number(lonS), Number(latS)] as [number, number];
      })
      .filter(([lon, lat]) => isValidFiniteCoord(lat, lon));
    if (pts.length === 0) continue;
    const name = nameMatch ? nameMatch[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : `KML Tract ${i + 1}`;
    const desc = descMatch ? descMatch[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : 'Imported from KML.';
    if (pts.length >= 3 && pm.toLowerCase().includes('<polygon')) {
      const poly: GeoJsonPolygon = { type: 'Polygon', coordinates: [closeRing(pts)] };
      const c = getPolygonCentroid(poly);
      if (isWithinOklahomaBounds(c.lat, c.lon)) out.push(makeBaseParcel(name, c.lat, c.lon, poly, desc));
    } else if (isWithinOklahomaBounds(pts[0][1], pts[0][0])) {
      out.push(makeBaseParcel(name, pts[0][1], pts[0][0], null, desc));
    }
  }
  return out;
}

function parseGpx(raw: string): CandidateParcel[] {
  const out: CandidateParcel[] = [];
  const wpts = raw.match(/<wpt[^>]*>[\s\S]*?<\/wpt>/gi) ?? [];
  for (let i = 0; i < wpts.length; i++) {
    const w = wpts[i];
    const latM = w.match(/lat=["'](-?\d+(?:\.\d+)?)["']/i);
    const lonM = w.match(/lon=["'](-?\d+(?:\.\d+)?)["']/i);
    if (!latM || !lonM) continue;
    const lat = Number(latM[1]);
    const lon = Number(lonM[1]);
    if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) continue;
    const nameM = w.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
    const descM = w.match(/<desc[^>]*>([\s\S]*?)<\/desc>/i);
    out.push(makeBaseParcel(nameM?.[1]?.trim() ?? `GPX Waypoint ${i + 1}`, lat, lon, null, descM?.[1]?.trim() ?? 'Imported from GPX.'));
  }
  const trks = raw.match(/<trk[\s\S]*?<\/trk>/gi) ?? [];
  for (let i = 0; i < trks.length; i++) {
    const t = trks[i];
    const pts: number[][] = [];
    const regex = /<trkpt[^>]*lat=["'](-?\d+(?:\.\d+)?)["'][^>]*lon=["'](-?\d+(?:\.\d+)?)["']/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(t)) !== null) {
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      if (isValidFiniteCoord(lat, lon)) pts.push([lon, lat]);
    }
    if (pts.length >= 3) {
      const poly: GeoJsonPolygon = { type: 'Polygon', coordinates: [closeRing(pts)] };
      const c = getPolygonCentroid(poly);
      if (isWithinOklahomaBounds(c.lat, c.lon)) {
        const nameM = t.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
        out.push(makeBaseParcel(nameM?.[1]?.trim() ?? `GPX Track ${i + 1}`, c.lat, c.lon, poly, 'Imported from GPX track perimeter.'));
      }
    }
  }
  return out;
}

function parseCsv(raw: string): CandidateParcel[] {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const latIdx = headers.findIndex((h) => h === 'lat' || h.includes('latitude'));
  const lonIdx = headers.findIndex((h) => h === 'lon' || h === 'lng' || h.includes('longitude'));
  const nameIdx = headers.findIndex((h) => h.includes('name') || h.includes('tract'));
  const notesIdx = headers.findIndex((h) => h.includes('note') || h.includes('desc'));
  if (latIdx < 0 || lonIdx < 0) return [];

  const out: CandidateParcel[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const lat = Number(cols[latIdx]);
    const lon = Number(cols[lonIdx]);
    if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) continue;
    const name = nameIdx >= 0 && cols[nameIdx] ? cols[nameIdx] : `CSV Tract ${i}`;
    const note = notesIdx >= 0 ? cols[notesIdx] : 'Imported via CSV.';
    out.push(makeBaseParcel(name, lat, lon, null, note));
  }
  return out;
}

/**
 * Multi-format batch importer for candidate Tribal reclamation tracts (.geojson, .json, .kml, .gpx, .csv).
 */
export function parseBatchParcelFile(filename: string, content: string): CandidateParcel[] {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (ext === 'geojson' || ext === 'json') return parseGeoJson(content);
  if (ext === 'kml') return parseKml(content);
  if (ext === 'gpx') return parseGpx(content);
  if (ext === 'csv') return parseCsv(content);
  // Fallback auto-detect
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) return parseGeoJson(content);
  if (trimmed.includes('<kml')) return parseKml(content);
  if (trimmed.includes('<gpx')) return parseGpx(content);
  return parseCsv(content);
}
