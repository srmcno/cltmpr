import type {
  ElevationTransectResult,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  ParcelScreeningResult,
  ScoreWeights,
  ScreeningResult,
  SnappedPlssParcel,
} from '@shared/types.ts';

async function parseApiJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const errField =
      parsed && typeof parsed === 'object' && 'error' in parsed ? String((parsed as { error?: unknown }).error) : null;
    throw new Error(errField || `${fallbackMsg} (HTTP ${res.status})`);
  }
  if (parsed === null) {
    throw new Error(`${fallbackMsg}: received non-JSON response.`);
  }
  return parsed as T;
}

export async function apiFetchBoundary(): Promise<{ geojson: GeoJsonFeatureCollection; source: 'live' | 'fallback' }> {
  const res = await fetch('/api/choctaw-boundary');
  return parseApiJson<{ geojson: GeoJsonFeatureCollection; source: 'live' | 'fallback' }>(res, 'Boundary fetch failed');
}

export async function apiScreenPoint(
  lat: number,
  lon: number,
  weights: ScoreWeights,
  acreage = 0,
  signal?: AbortSignal,
): Promise<ScreeningResult> {
  const res = await fetch('/api/screen-point', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lon, weights, acreage }),
    signal,
  });
  return parseApiJson<ScreeningResult>(res, 'Point screening failed');
}

export async function apiScreenParcel(
  polygon: GeoJsonPolygon,
  weights: ScoreWeights,
  signal?: AbortSignal,
): Promise<ParcelScreeningResult> {
  const res = await fetch('/api/screen-parcel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ polygon, weights }),
    signal,
  });
  return parseApiJson<ParcelScreeningResult>(res, 'Parcel screening failed');
}

export async function apiSnapPlss(
  lat: number,
  lon: number,
  level: 'aliquot' | 'section' = 'aliquot',
  signal?: AbortSignal,
): Promise<SnappedPlssParcel> {
  const res = await fetch('/api/snap-plss', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lon, level }),
    signal,
  });
  return parseApiJson<SnappedPlssParcel>(res, 'PLSS snap failed');
}

export async function apiElevationProfile(
  coords: [number, number][],
  signal?: AbortSignal,
): Promise<ElevationTransectResult> {
  const res = await fetch('/api/elevation-profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coords }),
    signal,
  });
  return parseApiJson<ElevationTransectResult>(res, 'Elevation transect failed');
}

export async function apiFetchGbifSpecies(
  scientificName: string,
  signal?: AbortSignal,
): Promise<{ species: string; count: number; records: GbifRecord[] }> {
  const p = new URLSearchParams({ species: scientificName });
  const res = await fetch(`/api/gbif-species?${p.toString()}`, { signal });
  return parseApiJson<{ species: string; count: number; records: GbifRecord[] }>(res, 'GBIF lookup failed');
}

export async function apiFetchAllGbifCounts(signal?: AbortSignal): Promise<Record<string, number>> {
  const res = await fetch('/api/gbif-species?countsOnly=1', { signal });
  const data = await parseApiJson<{ counts: Record<string, number> }>(res, 'GBIF counts lookup failed');
  return data.counts ?? {};
}
