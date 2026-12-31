import type { GeoJsonMultiPolygon, GeoJsonPolygon } from './types.ts';

export type Shape = GeoJsonMultiPolygon | GeoJsonPolygon;
export type Mine = { id: string; areaId: string; county: string; name: string; editedAt: string | null; geometry: Shape };
type Reading = { station_id: string; param: string; value: number | null; observed_at: string; unit: string };
type Gauge = { id: string; source: string; name: string; kind: string; lat: number; lon: number };
type Drought = { fips: string; map_date: string; d1_pct: number | null; d2_pct: number | null; d3_pct: number | null; d4_pct: number | null };
type Series = [string,string,string,string,string,number,number,string,string,number,string[]];
type Cover = [number,string,number,number][];
type Source = {
  public_quality_sites: {sites: {id:string;lat:string;lon:string;name:string;county:string;measures:Series[]}[];seriesColumns:string[];newestColumns:string[]};
  wsm_landscape: {barriers: Record<string,{total_road_crossings:number;unsurveyed_road_crossings:number;ranked_small_barriers:number}>;cdl:Record<string,Record<string,Cover>>};
  owrm_spills: {rows: string[][];years:number[];missing:number};
  small_dams: {dams:{columns:string[];rows: (string|null)[][];checkedAt:string;status:string}};
  algal_blooms: {points:{lake:string;county:string|null;queryLat:number;queryLon:number;id:string;lastDetectionDate:string|null}[]};
  ecological_habitat: {features:{id:string;commonName:string;counties:string[];geometry:Shape}[]};
};
const ids = ['40005','40013','40023','40029','40061','40063','40077','40079','40089','40121','40127'];
const names = ['Atoka','Bryan','Choctaw','Coal','Haskell','Hughes','Latimer','Le Flore','McCurtain','Pittsburg','Pushmataha'];
const countyKey = (s?:string|null) => s?.replace(/\s/g,'').toLowerCase();
const countyId = (s?:string|null) => ids[names.findIndex(n=>countyKey(s)===countyKey(n))];
const valid = (s: string | number | null) => s != null && String(s).trim() !== '' && Number.isFinite(Number(s));
const pointOK = (lat: string|number, lon:string|number) => valid(lat) && valid(lon) && +lat>33 && +lat<37 && +lon< -94 && +lon> -99;

// Fixed public projections only. No location, parcel, notes or user identifier enters this request.
export async function readRegion(url: string, key: string) {
  if (!url || !key) throw Error('Regional connection unavailable');
  const signal = AbortSignal.timeout(13500);
  async function rows<T>(query:string):Promise<T[]> {
    const res = await fetch(url + '/rest/v1/' + query,{headers:{apikey:key},signal});
    if(!res.ok) throw Error('Regional feed unavailable');
    const data = await res.json();
    if(!Array.isArray(data) || !data.length || data.length>=1000) throw Error('Incomplete public feed');
    return data;
  }
  const [context, datasets, gauges, observations, drought] = await Promise.all([
    rows<{data:{records:Mine[];publicationDate:string};retrieved_at:string}>('context_datasets?select=data,retrieved_at&id=eq.abandoned_mine_areas'),
    rows<{id:keyof Source;data:Source[keyof Source];generated_at:string}>('published_datasets?select=id,data,generated_at&id=in.(public_quality_sites,wsm_landscape,owrm_spills,small_dams,algal_blooms,ecological_habitat)'),
    rows<Gauge>('stations?select=id,source,name,kind,lat,lon&source=in.(usgs,cwms)&kind=in.(stream_gauge,lake_gauge,reservoir)&lat=gte.33.5&lat=lte.35.7&lon=gte.-96.6&lon=lte.-94.3&order=id'),
    rows<Reading>('latest_observations?select=station_id,param,observed_at,value,unit&param=in.(stage_ft,discharge_cfs,lake_elev_ft,inflow_cfs,outflow_cfs,pct_conservation_full,water_temp_c)&order=station_id,param'),
    rows<Drought>('drought_weekly?select=fips,map_date,d1_pct,d2_pct,d3_pct,d4_pct&fips=in.('+ids.join(',')+')&order=map_date.desc,fips&limit=572')
  ]);
  const data = Object.fromEntries(datasets.map(x=>[x.id,x.data])) as Source;
  const {wsm_landscape:land,public_quality_sites:q,small_dams:{dams},owrm_spills:spills} = data;
  if(dams.status!=='ok'||dams.columns[2]!=='county'||q.seriesColumns[8]!=='last'||q.newestColumns[3]!=='value') throw Error('Source layout changed');
  const mines = context[0].data.records.filter(r=>countyId(r.county)).map(({id,areaId,name,county,editedAt,geometry})=>({id,areaId,name,county,editedAt,geometry}));
  const quality = q.sites.filter(s=>ids.includes('40'+s.county)&&pointOK(s.lat,s.lon)).map(s=>({
    id:s.id,name:s.name,lat:Number(s.lat),lon:Number(s.lon),fips:'40'+s.county,
    results:s.measures.map(([,name,fraction,speciation,unit,count,,,date,,v])=>({
      name:[name,fraction,speciation].filter(Boolean).join(' · '), unit:unit==='None'?'':unit, count, date,
      resultId:v[0], value:v[3]||null, qualifier:[v[4],v[5],v[6]&&[v[8],v[6],v[7]].join(' '),v[9]].filter(Boolean).join(' · ')
    })).sort((a,b)=>b.date.localeCompare(a.date))
  }));
  const stations=gauges.filter(s=>pointOK(s.lat,s.lon)).map(g=>({...g,observations:observations.filter(o=>o.station_id===g.id)}));
  const lakes=data.algal_blooms.points.filter(p=>countyId(p.county)&&pointOK(p.queryLat,p.queryLon)).map(p=>({
    id:p.id,name:p.lake,lat:p.queryLat,lon:p.queryLon,fips:countyId(p.county),date:p.lastDetectionDate
  }));
  const habitat=data.ecological_habitat.features.filter(f=>f.counties.some(id=>ids.includes(id))).map(({id,commonName,geometry})=>({id,name:commonName,geometry}));
  const counties=ids.map((id,i)=>{
    const b=land.barriers[id];
    return {
      id,name:names[i],drought:drought.filter(d=>d.fips===id),
      crossings:b?.total_road_crossings??null,unsurveyed:b?.unsurveyed_road_crossings??null,barriers:b?.ranked_small_barriers??null,
      cover:land.cdl[id],dams:dams.rows.filter(d=>countyId(d[2])===id).length,
      spills:spills.rows.filter(s=>countyId(s[1])===id).map(([ref,,date,material,medium])=>({ref,date,material,medium})),
      mines:new Set(mines.filter(r=>countyId(r.county)===id).map(r=>r.areaId)).size,
      stations:quality.filter(s=>s.fips===id).length
    };
  });
  if(!mines.length||!quality.length||!stations.length||!habitat.length||counties.some(c=>!c.cover||!c.drought.length)) throw Error('Regional feeds incomplete');
  return {version:1,checked:new Date().toISOString(),dates:{...Object.fromEntries(datasets.map(d=>[d.id,d.generated_at])) as Record<keyof Source,string>,small_dams:dams.checkedAt,mines:context[0].retrieved_at,publication:context[0].data.publicationDate},
    spillYears:spills.years,missingSpills:spills.missing,mines,quality,stations,lakes,habitat,counties};
}
export type Region = Awaited<ReturnType<typeof readRegion>>;
export type County = Region['counties'][number];
