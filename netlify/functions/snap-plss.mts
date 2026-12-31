import type { Config, Context } from '@netlify/functions';
import { isValidFiniteCoord, isWithinOklahomaBounds } from '../../shared/geometry.ts';
import { snapPlssParcel } from '../../shared/screeningEngine.ts';

export default async (req: Request, _context: Context) => {
  try {
    let lat: number;
    let lon: number;
    let level: 'aliquot' | 'section' = 'aliquot';

    if (req.method === 'POST') {
      const body = (await req.json()) as { lat?: unknown; lon?: unknown; level?: unknown };
      lat = Number(body.lat);
      lon = Number(body.lon);
      if (body.level === 'section') level = 'section';
    } else {
      const url = new URL(req.url);
      lat = Number(url.searchParams.get('lat'));
      lon = Number(url.searchParams.get('lon'));
      if (url.searchParams.get('level') === 'section') level = 'section';
    }

    if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) {
      return Response.json({ error: 'Valid Oklahoma lat/lon coordinates are required.' }, { status: 400 });
    }

    const snapped = await snapPlssParcel(lat, lon, level);
    return Response.json(snapped, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'PLSS snap lookup failed.' },
      { status: 500 },
    );
  }
};

export const config: Config = {
  path: '/api/snap-plss',
  method: ['GET', 'POST'],
};
