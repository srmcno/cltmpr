import { CHOCTAW_COUNTIES } from './choctawData.ts';
import type { BoundingBox, Coordinates, CountyMetadata, GeoJsonPolygon, PlssLocation, ResearchLinks } from './types.ts';

const EARTH_RADIUS_M = 6378137;
const DEG_TO_RAD = Math.PI / 180;

/** Strict Oklahoma geographic bounding box guard before calling external WKT/GIS endpoints. */
export const OKLAHOMA_BOUNDS: BoundingBox = {
  west: -103.1,
  south: 33.4,
  east: -94.3,
  north: 37.1,
};

export function isValidFiniteCoord(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function isWithinOklahomaBounds(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return (
    lat >= OKLAHOMA_BOUNDS.south &&
    lat <= OKLAHOMA_BOUNDS.north &&
    lon >= OKLAHOMA_BOUNDS.west &&
    lon <= OKLAHOMA_BOUNDS.east
  );
}

export function haversineDistanceM(a: Coordinates, b: Coordinates): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Geodesic ring area using spherical excess approximation on WGS84 sphere (m²).
 * Handles both clockwise and counter-clockwise winding orders.
 */
function ringAreaSqM(ring: number[][]): number {
  const len = ring.length;
  if (len < 3) return 0;
  let total = 0;
  for (let i = 0; i < len - 1; i++) {
    const p1 = ring[i];
    const p2 = ring[i + 1];
    if (!p1 || !p2) continue;
    total += (p2[0] - p1[0]) * DEG_TO_RAD * (2 + Math.sin(p1[1] * DEG_TO_RAD) + Math.sin(p2[1] * DEG_TO_RAD));
  }
  // Ensure closed ring if last != first
  const first = ring[0];
  const last = ring[len - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
    total += (first[0] - last[0]) * DEG_TO_RAD * (2 + Math.sin(last[1] * DEG_TO_RAD) + Math.sin(first[1] * DEG_TO_RAD));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function polygonAreaSqM(polygon: GeoJsonPolygon): number {
  if (!polygon.coordinates || polygon.coordinates.length === 0) return 0;
  let area = ringAreaSqM(polygon.coordinates[0] ?? []);
  for (let i = 1; i < polygon.coordinates.length; i++) {
    area -= ringAreaSqM(polygon.coordinates[i] ?? []);
  }
  return Math.max(0, area);
}

export function sqMetersToAcres(sqM: number): number {
  return sqM / 4046.8564224;
}

export function polygonAreaAcres(polygon: GeoJsonPolygon): number {
  return sqMetersToAcres(polygonAreaSqM(polygon));
}

export function getPolygonBoundingBox(polygon: GeoJsonPolygon): BoundingBox {
  const ring = polygon.coordinates[0] ?? [];
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const pt of ring) {
    const [lon, lat] = pt;
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return { west, south, east, north };
}

export function pointInRing(pt: Coordinates, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > pt.lat !== yj > pt.lat && pt.lon < ((xj - xi) * (pt.lat - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getPolygonCentroid(polygon: GeoJsonPolygon): Coordinates {
  const ring = polygon.coordinates[0] ?? [];
  if (ring.length === 0) return { lat: 34.48, lon: -95.35 };
  let sumLon = 0;
  let sumLat = 0;
  let count = 0;
  const lastIdx =
    ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.length - 1
      : ring.length;
  for (let i = 0; i < lastIdx; i++) {
    sumLon += ring[i][0];
    sumLat += ring[i][1];
    count += 1;
  }
  const avg: Coordinates = { lat: sumLat / Math.max(1, count), lon: sumLon / Math.max(1, count) };
  if (pointInRing(avg, ring)) return avg;
  // Fallback for concave polygon: midpoint of bbox
  const bb = getPolygonBoundingBox(polygon);
  return { lat: (bb.south + bb.north) / 2, lon: (bb.west + bb.east) / 2 };
}

/**
 * Generates deterministic interior sample points (centroid + up to 4 quadrant points)
 * for multi-point tract screening without exceeding upstream federal API rate limits.
 */
export function samplePolygonInterior(polygon: GeoJsonPolygon, maxAdditional = 4): { label: string; coordinates: Coordinates }[] {
  const ring = polygon.coordinates[0] ?? [];
  const centroid = getPolygonCentroid(polygon);
  const samples: { label: string; coordinates: Coordinates }[] = [{ label: 'Centroid', coordinates: centroid }];

  const bb = getPolygonBoundingBox(polygon);
  const dLat = (bb.north - bb.south) * 0.25;
  const dLon = (bb.east - bb.west) * 0.25;
  if (dLat < 0.0004 && dLon < 0.0004) return samples;

  const candidates: { label: string; coordinates: Coordinates }[] = [
    { label: 'NW Quadrant', coordinates: { lat: centroid.lat + dLat, lon: centroid.lon - dLon } },
    { label: 'NE Quadrant', coordinates: { lat: centroid.lat + dLat, lon: centroid.lon + dLon } },
    { label: 'SE Quadrant', coordinates: { lat: centroid.lat - dLat, lon: centroid.lon + dLon } },
    { label: 'SW Quadrant', coordinates: { lat: centroid.lat - dLat, lon: centroid.lon - dLon } },
  ];

  for (const c of candidates) {
    if (samples.length >= 1 + maxAdditional) break;
    if (pointInRing(c.coordinates, ring)) {
      samples.push(c);
    }
  }

  return samples;
}

/** Approximate distance from a point to a polyline (array of [lon, lat] vertices) in meters. */
export function distancePointToPolylineM(pt: Coordinates, path: number[][]): number {
  let minDist = Infinity;
  for (let i = 0; i < path.length; i++) {
    const v = path[i];
    if (!v || v.length < 2) continue;
    const d = haversineDistanceM(pt, { lon: v[0], lat: v[1] });
    if (d < minDist) minDist = d;
    if (i < path.length - 1) {
      const next = path[i + 1];
      if (next && next.length >= 2) {
        // Orthogonal projection onto short segments in a local equirectangular plane.
        const scale = Math.cos(pt.lat * Math.PI / 180);
        const x = (next[0] - v[0]) * scale, y = next[1] - v[1];
        const length2 = x*x + y*y;
        if (length2 === 0) continue;
        const t = Math.max(0, Math.min(1, ((pt.lon - v[0])*scale*x + (pt.lat-v[1])*y)/length2));
        minDist = Math.min(minDist, haversineDistanceM(pt, {lon:v[0]+t*(next[0]-v[0]),lat:v[1]+t*y}));
      }
    }
  }
  return minDist;
}

export function aspectDegreesToCardinal(deg: number | null): string | null {
  if (deg === null || !Number.isFinite(deg)) return null;
  if (deg < 0) return 'Flat';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function findCountyMetadata(countyName: string | null): CountyMetadata | null {
  if (!countyName) return null;
  const norm = countyName.replace(/\s+County$/i, '').trim().toLowerCase();
  return CHOCTAW_COUNTIES.find((c) => c.name.toLowerCase() === norm) ?? null;
}

/**
 * Builds an exact BLM GLO Records search URL pre-filled with Oklahoma Indian Meridian
 * PLSS values when available, linking to 1895–1899 Dawes/GLO survey plats and field notes.
 */
export function buildBlmGloUrl(plss: PlssLocation | null): string {
  const base = 'https://glorecords.blm.gov/results/default.aspx?searchCriteria=';
  const params = new URLSearchParams();
  params.set('type', 'survey');
  params.set('st', 'OK');
  if (plss?.principalMeridianCode) {
    params.set('cty', '');
    params.set('mer', plss.principalMeridianCode); // 17 = Indian Meridian
  }
  if (plss?.townshipNo && plss?.townshipDir) {
    params.set('twn', String(parseInt(plss.townshipNo, 10) || plss.townshipNo));
    params.set('twndir', plss.townshipDir);
  }
  if (plss?.rangeNo && plss?.rangeDir) {
    params.set('rng', String(parseInt(plss.rangeNo, 10) || plss.rangeNo));
    params.set('rngdir', plss.rangeDir);
  }
  return `${base}${encodeURIComponent(params.toString().replace(/&/g, '|'))}`;
}

export function buildResearchLinks(lat: number, lon: number, plss: PlssLocation | null, countyName: string | null): ResearchLinks {
  const county = findCountyMetadata(countyName);
  const fLat = lat.toFixed(5);
  const fLon = lon.toFixed(5);
  return {
    blmGloPlats: buildBlmGloUrl(plss),
    usgsTopoView: `https://ngmdb.usgs.gov/topoview/viewer/#13/${fLat}/${fLon}`,
    okMaps: `https://okmaps.org/ogi/search.aspx?mapcenterlon=${fLon}&mapcenterlat=${fLat}&mapscale=13`,
    usdaWebSoilSurvey: 'https://websoilsurvey.nrcs.usda.gov/app/WebSoilSurvey.aspx',
    countyAssessor: county?.assessorUrl ?? null,
    countyAssessorLabel: county?.assessorLabel ?? null,
  };
}
