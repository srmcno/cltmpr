import type { Config, Context } from '@netlify/functions';
import { fetchChoctawBoundary } from '../../shared/screeningEngine.ts';

export default async (_req: Request, _context: Context) => {
  try {
    const result = await fetchChoctawBoundary();
    return Response.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Failed to load Choctaw Nation boundary.' },
      { status: 500 },
    );
  }
};

export const config: Config = {
  path: '/api/choctaw-boundary',
  method: ['GET'],
};
