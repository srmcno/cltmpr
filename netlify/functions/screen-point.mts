import type { Config, Context } from '@netlify/functions';
import { DEFAULT_SCORE_WEIGHTS } from '../../shared/choctawData.ts';
import { isValidFiniteCoord, isWithinOklahomaBounds } from '../../shared/geometry.ts';
import { screenPoint } from '../../shared/screeningEngine.ts';
import type { ScoreWeights } from '../../shared/types.ts';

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

export default async (req: Request, _context: Context) => {
  try {
    let lat: number;
    let lon: number;
    let weights = DEFAULT_SCORE_WEIGHTS;
    let acreage = 0;

    if (req.method === 'POST') {
      const body = (await req.json()) as { lat?: unknown; lon?: unknown; weights?: unknown; acreage?: unknown };
      lat = Number(body.lat);
      lon = Number(body.lon);
      weights = parseWeights(body.weights);
      acreage = typeof body.acreage === 'number' && Number.isFinite(body.acreage) && body.acreage >= 0 ? body.acreage : 0;
    } else {
      const url = new URL(req.url);
      lat = Number(url.searchParams.get('lat'));
      lon = Number(url.searchParams.get('lon'));
    }

    if (!isValidFiniteCoord(lat, lon)) {
      return Response.json({ error: 'Valid numeric lat and lon query/body parameters are required.' }, { status: 400 });
    }
    if (!isWithinOklahomaBounds(lat, lon)) {
      return Response.json(
        { error: 'Coordinates fall outside Oklahoma bounds (33.4–37.1°N, 103.1–94.3°W).' },
        { status: 400 },
      );
    }

    const result = await screenPoint(lat, lon, weights, acreage);
    return Response.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=120',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Point screening failed.' },
      { status: 500 },
    );
  }
};

export const config: Config = {
  path: '/api/screen-point',
  method: ['GET', 'POST'],
};
