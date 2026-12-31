import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { DEFAULT_SCORE_WEIGHTS } from './shared/choctawData.ts';
import { isValidFiniteCoord, isWithinOklahomaBounds } from './shared/geometry.ts';
import {
  fetchAllGbifSpeciesCounts,
  fetchChoctawBoundary,
  fetchElevationTransect,
  fetchGbifCulturalSpecies,
  screenParcel,
  screenPoint,
  snapPlssParcel,
} from './shared/screeningEngine.ts';
import type { GeoJsonPolygon, ScoreWeights } from './shared/types.ts';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

let boundaryCache: CacheEntry<Awaited<ReturnType<typeof fetchChoctawBoundary>>> | null = null;
let gbifCountsCache: CacheEntry<Record<string, number>> | null = null;
const gbifCache = new Map<string, CacheEntry<Awaited<ReturnType<typeof fetchGbifCulturalSpecies>>>>();

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

function parseWeights(raw: unknown): ScoreWeights {
  if (!raw || typeof raw !== 'object') return DEFAULT_SCORE_WEIGHTS;
  const w = raw as Record<string, unknown>;
  const r = Number(w.rivercane);
  const c = Number(w.cultural);
  const f = Number(w.feasibility);
  if (Number.isFinite(r) && Number.isFinite(c) && Number.isFinite(f) && r >= 0 && c >= 0 && f >= 0 && r + c + f > 0) {
    return { rivercane: r, cultural: c, feasibility: f };
  }
  return DEFAULT_SCORE_WEIGHTS;
}

/**
 * Vite dev server middleware mirroring the 6 Netlify Functions locally so `npm run dev`
 * serves live Oklahoma geospatial API data without needing the Netlify CLI.
 */
export function cltmprApiPlugin(): Plugin {
  return {
    name: 'cltmpr-local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next();
        const url = new URL(req.url, 'http://localhost');

        try {
          if (url.pathname === '/api/region') return sendJson(res,503,{error:'Use the bundled regional snapshot in development.'});
          if (url.pathname === '/api/choctaw-boundary' && req.method === 'GET') {
            if (!boundaryCache || boundaryCache.expiresAt < Date.now()) {
              const data = await fetchChoctawBoundary();
              boundaryCache = { value: data, expiresAt: Date.now() + 60 * 60 * 1000 };
            }
            return sendJson(res, 200, boundaryCache.value);
          }

          if (url.pathname === '/api/gbif-species' && req.method === 'GET') {
            if (url.searchParams.get('countsOnly') === '1') {
              if (!gbifCountsCache || gbifCountsCache.expiresAt < Date.now()) {
                const counts = await fetchAllGbifSpeciesCounts();
                gbifCountsCache = { value: counts, expiresAt: Date.now() + 60 * 60 * 1000 };
              }
              return sendJson(res, 200, { counts: gbifCountsCache.value });
            }
            const key = (url.searchParams.get('species') ?? 'Arundinaria gigantea').toLowerCase();
            const hit = gbifCache.get(key);
            if (hit && hit.expiresAt > Date.now()) {
              return sendJson(res, 200, hit.value);
            }
            const data = await fetchGbifCulturalSpecies(url.searchParams.get('species') ?? undefined);
            gbifCache.set(key, { value: data, expiresAt: Date.now() + 30 * 60 * 1000 });
            return sendJson(res, 200, data);
          }

          if (url.pathname === '/api/screen-point') {
            let lat: number;
            let lon: number;
            let weights = DEFAULT_SCORE_WEIGHTS;
            let acreage = 0;

            if (req.method === 'POST') {
              const body = (await readJsonBody(req)) as { lat?: unknown; lon?: unknown; weights?: unknown; acreage?: unknown };
              lat = Number(body.lat);
              lon = Number(body.lon);
              weights = parseWeights(body.weights);
              acreage = typeof body.acreage === 'number' && Number.isFinite(body.acreage) && body.acreage >= 0 ? body.acreage : 0;
            } else if (req.method === 'GET') {
              lat = Number(url.searchParams.get('lat'));
              lon = Number(url.searchParams.get('lon'));
            } else {
              return sendJson(res, 405, { error: 'Method not allowed' });
            }

            if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) {
              return sendJson(res, 400, { error: 'Coordinates must be finite and within Oklahoma bounds.' });
            }
            const result = await screenPoint(lat, lon, weights, acreage);
            return sendJson(res, 200, result);
          }

          if (url.pathname === '/api/screen-parcel' && req.method === 'POST') {
            const body = (await readJsonBody(req)) as { polygon?: GeoJsonPolygon; weights?: unknown };
            if (!body.polygon || body.polygon.type !== 'Polygon') {
              return sendJson(res, 400, { error: 'Request body must include a GeoJSON Polygon.' });
            }
            const result = await screenParcel(body.polygon, parseWeights(body.weights));
            return sendJson(res, 200, result);
          }

          if (url.pathname === '/api/snap-plss') {
            let lat: number;
            let lon: number;
            let level: 'aliquot' | 'section' = 'aliquot';
            if (req.method === 'POST') {
              const body = (await readJsonBody(req)) as { lat?: unknown; lon?: unknown; level?: unknown };
              lat = Number(body.lat);
              lon = Number(body.lon);
              if (body.level === 'section') level = 'section';
            } else {
              lat = Number(url.searchParams.get('lat'));
              lon = Number(url.searchParams.get('lon'));
              if (url.searchParams.get('level') === 'section') level = 'section';
            }
            if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) {
              return sendJson(res, 400, { error: 'Valid Oklahoma lat/lon coordinates are required.' });
            }
            const snapped = await snapPlssParcel(lat, lon, level);
            return sendJson(res, 200, snapped);
          }

          if (url.pathname === '/api/elevation-profile' && req.method === 'POST') {
            const body = (await readJsonBody(req)) as { coords?: [number, number][] };
            if (!body.coords || !Array.isArray(body.coords) || body.coords.length < 2) {
              return sendJson(res, 400, { error: 'At least 2 [lon, lat] points required.' });
            }
            const profile = await fetchElevationTransect(body.coords);
            return sendJson(res, 200, profile);
          }

          return sendJson(res, 404, { error: `Unknown API route: ${url.pathname}` });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Internal server error';
          const status = msg.includes('outside Oklahoma') || msg.includes('valid closed GeoJSON') || msg.includes('At least 2') ? 400 : 500;
          return sendJson(res, status, { error: msg });
        }
      });
    },
  };
}
