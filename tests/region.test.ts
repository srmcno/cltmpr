import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {nearby,distanceToShape} from '../src/lib/region.ts';
import type {Region,Shape} from '../shared/region.ts';

const snapshot:Region=JSON.parse(readFileSync('public/region-v1.json','utf8'));
const square=(s:number)=>[[-s,-s],[s,-s],[s,s],[-s,s],[-s,-s]];
const geometry:Shape={type:'Polygon',coordinates:[square(.04),square(.01)]};

it('uses distance to a boundary for holes and zero inside the polygon',()=>{
 expect(distanceToShape({lat:0,lon:0},geometry)).toBeGreaterThan(1000);
 expect(distanceToShape({lat:0,lon:.02},geometry)).toBe(0);
});
it('retains one nearest match per mine area across overlapping shapes',()=>{
 const mine={...snapshot.mines[0],geometry};
 const result=nearby({...snapshot,mines:[mine,{...mine,id:'another'}]},{lat:0,lon:.02});
 expect(result.mines.map(x=>x.m)).toEqual([0]);
});
it('ships all regional feeds needed for fallback screening',()=>{
 expect(snapshot.counties).toHaveLength(11);
 for(const records of [snapshot.mines,snapshot.quality,snapshot.stations,snapshot.lakes,snapshot.habitat])expect(records.length).toBeGreaterThan(0);
 expect(Number.isFinite(Date.parse(snapshot.checked))).toBe(true);
});
