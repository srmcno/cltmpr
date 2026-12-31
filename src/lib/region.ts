import { useEffect, useState } from 'react';
import { distancePointToPolylineM, haversineDistanceM, pointInRing } from '@shared/geometry.ts';
import type { Coordinates } from '@shared/types.ts';
import type { Region, Shape } from '@shared/region.ts';

export type RegionState = {data?:Region; mode:'loading'|'saved'|'connected'|'missing'};
export type LayerId = 'mines'|'quality'|'stations'|'lakes'|'habitat';
export const layers:Record<LayerId,[string,string]>={
  mines:['Coal mine areas','#f19b32'],quality:['Quality sites','#46d1fc'],stations:['Gauges','#3680f8'],lakes:['Lake imagery','#c2e85e'],habitat:['Critical habitat','#cf91ff']
};
const getData=async(path:string):Promise<Region>=>{
  const res=await fetch(path,{signal:AbortSignal.timeout(17000)});
  if(!res.ok)throw Error();
  const data=await res.json();
  if(data?.version!==1||data.counties?.length!==11||!data.mines?.length||!data.quality?.length||!data.stations?.length)throw Error();
  return data;
};
let pending: Promise<Region> | undefined;
export function useRegion(){
  const [state,set]=useState<RegionState>({mode:'loading'});
  useEffect(()=>{
    let active=true;
    async function update(){
      try {
        pending??=getData('/api/region').finally(()=>{pending=undefined});
        const data=await pending;
        if(active)set({data,mode:Date.now()-Date.parse(data.checked)>7200000?'saved':'connected'});
      } catch {
        if(!active)return;
        try {
          const data=await getData('/region-v1.json');
          if(active)set(prev=>({mode:'saved',data:prev.data??data}));
        }catch{if(active)set(prev=>prev.data?{...prev,mode:'saved'}:{mode:'missing'})}
      }
    }
    void update();
    const timer=window.setInterval(()=>{if(!document.hidden)void update()},1800000);
    window.addEventListener('online',update);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('online',update)};
  },[]);
  return state;
}

export function distanceToShape(p:Coordinates,g:Shape){
  const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
  let distance=Infinity;
  for(const poly of polys){
    if(pointInRing(p,poly[0])&&!poly.slice(1).some(h=>pointInRing(p,h)))return 0;
    for(const ring of poly)distance=Math.min(distance,distancePointToPolylineM(p,ring));
  }
  return distance;
}

export function nearby(d:Region,p:Coordinates){
  function rank<T extends {id:string}>(items:T[],distance:(v:T)=>number,max:number){
    return items.map(item=>({item,m:distance(item)})).filter(x=>x.m<=max).sort((a,b)=>a.m-b.m);
  }
  const dist=(item:Coordinates)=>haversineDistanceM(p,item);
  const geometry=(x:{geometry:Shape})=>distanceToShape(p,x.geometry);
  const seen=new Set<string>();
  return {
    mines:rank(d.mines,geometry,5000).filter(x=>!seen.has(x.item.areaId)&&seen.add(x.item.areaId)),
    habitat:rank(d.habitat,geometry,5000),quality:rank(d.quality,dist,25000),
    stations:rank(d.stations,dist,50000),lakes:rank(d.lakes,dist,25000)
  };
}
