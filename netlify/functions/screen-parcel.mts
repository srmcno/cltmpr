import type { Config, Context } from '@netlify/functions';
import { DEFAULT_SCORE_WEIGHTS } from '../../shared/choctawData.ts';
import { screenParcel } from '../../shared/screeningEngine.ts';
import type { GeoJsonPolygon, ScoreWeights } from '../../shared/types.ts';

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
    const body = (await req.json()) as { polygon?: GeoJsonPolygon; weights?: unknown };
    if (!body.polygon || body.polygon.type !== 'Polygon') {
      return Response.json({ error: 'Request body must include a GeoJSON Polygon under "polygon".' }, { status: 400 });
    }

    const result = await screenParcel(body.polygon, parseWeights(body.weights));
    return Response.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Parcel screening failed.';
    const status = msg.includes('outside Oklahoma') || msg.includes('valid closed GeoJSON') ? 400 : 500;
    return Response.json({ error: msg }, { status });
  }
};

export const config: Config = {
  path: '/api/screen-parcel',
  method: ['POST'],
};
