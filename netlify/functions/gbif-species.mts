import type { Config, Context } from '@netlify/functions';
import { fetchGbifCulturalSpecies } from '../../shared/screeningEngine.ts';

export default async (req: Request, _context: Context) => {
  try {
    const url = new URL(req.url);
    const species = url.searchParams.get('species') ?? undefined;
    const result = await fetchGbifCulturalSpecies(species);
    return Response.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=3600',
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
