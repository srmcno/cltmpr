import type { Config, Context } from '@netlify/functions';
import { fetchAllGbifSpeciesCounts, fetchGbifCulturalSpecies } from '../../shared/screeningEngine.ts';

export default async (req: Request, _context: Context) => {
  try {
    const url = new URL(req.url);
    if (url.searchParams.get('countsOnly') === '1') {
      const counts = await fetchAllGbifSpeciesCounts();
      return Response.json(
        { counts },
        {
          status: 200,
          headers: {
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
          },
        },
      );
    }
    const species = url.searchParams.get('species') ?? undefined;
    const result = await fetchGbifCulturalSpecies(species);
    return Response.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'GBIF species lookup failed.' },
      { status: 500 },
    );
  }
};

export const config: Config = {
  path: '/api/gbif-species',
  method: ['GET'],
};
