import type { Config, Context } from '@netlify/functions';
import { fetchElevationTransect } from '../../shared/screeningEngine.ts';

export default async (req: Request, _context: Context) => {
  try {
    const body = (await req.json()) as { coords?: [number, number][] };
    if (!body.coords || !Array.isArray(body.coords) || body.coords.length < 2) {
      return Response.json(
        { error: 'Request body must include "coords" with at least 2 [lon, lat] points.' },
        { status: 400 },
      );
    }

    const profile = await fetchElevationTransect(body.coords);
    return Response.json(profile, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Elevation profile failed.';
    const status = msg.includes('Oklahoma bounds') || msg.includes('At least 2') ? 400 : 500;
    return Response.json({ error: msg }, { status });
  }
};

export const config: Config = {
  path: '/api/elevation-profile',
  method: ['POST'],
};
