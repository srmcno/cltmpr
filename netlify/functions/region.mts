import type { Config } from '@netlify/functions';
import { readRegion } from '../../shared/region.ts';

export const config: Config = {path:'/api/region',method:'GET'};
export default async () => {
  try {
    const data = await readRegion(process.env.REGION_SUPABASE_URL ?? '',process.env.REGION_SUPABASE_PUBLIC_KEY ?? '');
    return Response.json(data,{headers:{
      'Cache-Control':'public, max-age=300',
      'Netlify-CDN-Cache-Control':'public, durable, s-maxage=1800, stale-while-revalidate=3600'
    }});
  } catch {
    return Response.json({error:'Regional update unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
  }
};
