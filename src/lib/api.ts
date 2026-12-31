import type { GbifRecord, GeoJsonFeatureCollection, GeoJsonPolygon, ParcelScreeningResult, ScoreWeights, ScreeningResult } from '@shared/types.ts';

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
): Promise<ScreeningResult> {
  const res = await fetch('/api/screen-point', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lon, weights, acreage }),
  });
  return parseApiJson<ScreeningResult>(res, 'Point screening failed');
}

export async function apiScreenParcel(polygon: GeoJsonPolygon, weights: ScoreWeights): Promise<ParcelScreeningResult> {
  const res = await fetch('/api/screen-parcel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ polygon, weights }),
  });
  return parseApiJson<ParcelScreeningResult>(res, 'Parcel screening failed');
}

export async function apiFetchGbifSpecies(scientificName: string): Promise<{ species: string; count: number; records: GbifRecord[] }> {
  const p = new URLSearchParams({ species: scientificName });
  const res = await fetch(`/api/gbif-species?${p.toString()}`);
  return parseApiJson<{ species: string; count: number; records: GbifRecord[] }>(res, 'GBIF lookup failed');
}
