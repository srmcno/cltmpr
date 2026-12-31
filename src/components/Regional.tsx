import { Economics } from './Economics.tsx';
import { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Database, Droplets, ExternalLink, MapPinned, Mountain, Trees, Waves } from 'lucide-react';
import type { Region, County, Mine } from '@shared/region.ts';
import type { ScreeningResult } from '@shared/types.ts';
import { CHOCTAW_COUNTIES } from '@shared/choctawData.ts';
import { nearby, type RegionState, type LayerId } from '../lib/region.ts';

type Jump=(lat:number,lon:number,layer:LayerId)=>void;
const day=(s?:string|null)=>s?.slice(0,10)??'Date unavailable';
const fmt=(v?:number|null)=>v==null?'—':v.toLocaleString('en-US',{maximumFractionDigits:2});
const pct=(v?:number|null)=>v==null?'—':fmt(v)+'%';
const dist=(m:number)=>m<1?'At point':m<1000?Math.round(m)+' m':(m/1000).toFixed(1)+' km';
const noMine='Unmapped hazards may exist. Confirm current conditions and reclamation history before field entry.';
const resources=[
 ['Oklahoma mine maps','https://okmaps.org/OGI/RestDataAccessItem.aspx?UUID=fcb580da-ad88-403e-872c-9d31d35bea7c'],
 ['USGS water data','https://waterdata.usgs.gov/'],
 ['Water Quality Portal','https://www.waterqualitydata.us/'],
 ['US Drought Monitor','https://droughtmonitor.unl.edu/'],
 ['USDA Cropland Data Layer','https://croplandcros.scinet.usda.gov/'],
 ['Aquatic barriers','https://aquaticbarriers.org/'],
 ['National Inventory of Dams','https://nid.sec.usace.army.mil/'],
 ['EPA How’s My Waterway','https://mywaterway.epa.gov/'],
 ['National Response Center','https://nrc.uscg.mil/'],
 ['USFWS IPaC','https://ipac.ecosphere.fws.gov/'],
 ['FEMA flood maps','https://msc.fema.gov/portal/home'],
 ['BIA land into trust','https://www.bia.gov/bia/ots/fee-to-trust'],
 ['BLM land records','https://glorecords.blm.gov/'],
 ['Oklahoma Historical Society • Dawes Rolls','https://www.okhistory.org/research/dawes'],
 ['National Archives • Dawes records','https://www.archives.gov/research/native-americans/dawes'],
 ['USGS historical maps','https://ngmdb.usgs.gov/topoview/'],
 ['EPA CyAN','https://www.epa.gov/water-research/cyanobacteria-assessment-network-cyan']
];

export function Sources({d}:{d?:Region}){
 return <section className="regional-box"><h3>Research & verification</h3>
 <p>Use agency records to confirm a finding. Census and survey grids cannot establish ownership, jurisdiction, trust status or permission to enter.</p>
 <div className="source-grid">{resources.map(([label,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{label}<ExternalLink size={13}/></a>)}</div>
 {d&&<details><summary>Regional source dates</summary>
 {Object.entries({'Mine layer published':d.dates.publication,'Mine layer retrieved':d.dates.mines,'Water quality':d.dates.public_quality_sites,'Habitat':d.dates.ecological_habitat,'County land cover & crossings':d.dates.wsm_landscape,'Dam inventory':d.dates.small_dams,'Spill reports':d.dates.owrm_spills,'Satellite detections':d.dates.algal_blooms}).map(([k,v])=><div className="pair" key={k}>{k}<b>{day(v)}</b></div>)}
 </details>}</section>
}

export function Feed({state}:{state:RegionState}){
 const d=state.data;
 return <div className={'feed '+state.mode} role="status"><Database size={14}/>{state.mode==='missing'?'Regional data unavailable':state.mode==='loading'?'Checking regional sources…':(state.mode==='saved'?'Saved regional data · ':'Regional data checked · ')+new Date(d!.checked).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}</div>
}

export function AtlasEntry({state,open}:{state:RegionState;open:()=>void}){
 const d=state.data;
 return <button type="button" className="atlas-entry" onClick={open}><span>Explore by county <ArrowRight size={17}/></span>
 {d&&<div className="totals">{[[new Set(d.mines.map(x=>x.areaId)).size,'Mine areas'],[d.quality.length,'Quality sites'],[d.stations.length,'Gauges & lakes']].map(([n,l])=><div key={l}><strong>{n}</strong>{l}</div>)}</div>}
 <Feed state={state}/></button>
}

function DroughtView({c}:{c:County}){
 const series=c.drought,latest=series[0];
 return <div className="dry"><div className="pair"><strong>Severe drought or worse</strong><b>{pct(latest?.d2_pct)}</b></div>
 <div className="bars" aria-label="Weekly percentage of county in D2 to D4">{[...series].reverse().map(x=><i key={x.map_date} title={x.map_date+' · '+pct(x.d2_pct)} style={{height:x.d2_pct==null?'100%':Math.max(2,x.d2_pct)+'%',background:x.d2_pct==null?'transparent':x.d2_pct===0?'var(--border-strong)':undefined}}/>)}</div>
 <div className="pair fine">{series.at(-1)?.map_date}<span>{latest?.map_date}</span></div>
 <p>US Drought Monitor · County area by week. Check soil moisture and water access before planting.</p></div>
}
function Quality({s}:{s:Region['quality'][number]}){
 return <details><summary>{s.name} · {s.results.length} series</summary><small>{s.id} · latest result in each series</small>
 {s.results.map((r,i)=><div className="sample-line" key={i}><strong>{r.name}</strong> · {r.value??'No reported value'} {r.value!=null?r.unit:''}
 <small>{r.date} · {r.qualifier} · {r.resultId}</small></div>)}</details>
}
function Gauge({s}:{s:Region['stations'][number]}){
 return <details open><summary>{s.name}</summary><small>{s.id} · {s.source==='cwms'?'USACE':'USGS'}</small>
 {s.observations.length?s.observations.map(o=><div className="sample-line" key={o.param}><div className="pair">{o.param.replace(/_(cfs|ft|c)$/,'').replaceAll('_',' ')}<strong>{fmt(o.value)} {o.unit}</strong></div><small>{new Date(o.observed_at).toLocaleString()} {Date.now()-Date.parse(o.observed_at)>86400000?' · Over 24 hours old':''}</small></div>):<p>No current reading in this feed.</p>}</details>
}

export function SiteContext({state,result,open}:{state:RegionState;result:ScreeningResult;open:(id?:string)=>void}){
 const d=state.data;
 const near=useMemo(()=>d&&nearby(d,result.coordinates),[d,result]);
 const c=d?.counties.find(x=>x.id===result.boundary.countyFips);
 return <div className="context-stack">
 <section className="regional-box"><h3><Waves size={18}/>Subwatershed</h3>
 <b>{result.watershed?.name??'Unverified'}</b>
 {result.watershed&&<p>USGS HUC12 · {result.watershed.huc12}<br/>Downstream · {result.watershed.downstream??'Unknown'}</p>}
 {result.impairedWaters?.impairedUnits.map((u,i)=><div className="pair" key={i}><span>{u.name}<small>{u.sourceId}</small></span><b>{u.status}</b></div>)}
 <p>EPA assessments within 5 km. Check the cause and upstream connection before planning a buffer.</p></section>
 <Feed state={state}/>
 {near&&d&&<>
 <p className="fine">Distances use the selected point or tract center. Nearby features can lie across a drainage divide or outside the tract.</p>
 <section className="regional-box"><h3><Mountain size={18}/>Legacy mining · 5 km</h3>
 {near.mines.length?near.mines.map(({item,m})=><div className="pair" key={item.id}><span>{item.name}<small>{item.areaId} · {item.county}</small></span><b>{m<1?'Mapped overlap':dist(m)}</b></div>):<p>No intersection or nearby area found in this historical layer.</p>}
 <p>OKMaps · {day(d.dates.publication)}. {noMine}</p></section>
 <section className="regional-box"><h3><Trees size={18}/>Habitat · 5 km</h3>
 {near.habitat.map(({item,m})=><div className="pair" key={item.id}>{item.name}<b>{dist(m)}</b></div>)}
 <p>{!near.habitat.length&&'No nearby features in this regional subset. '}USFWS generalized polygons · {day(d.dates.ecological_habitat)}. Check IPaC before planning disturbance.</p></section>
 <section className="regional-box"><h3><Droplets size={18}/>Water monitoring</h3>
 <h4>Closest gauge within 50 km</h4>
 {near.stations[0]?<><p>{dist(near.stations[0].m)} away · Verify stream connectivity.</p><Gauge s={near.stations[0].item}/></>:<p>No gauge in range in this feed.</p>}
 <h4>Water quality within 25 km</h4>
 {near.quality.slice(0,3).map(({item,m})=><div key={item.id}><small>{dist(m)} away</small><Quality s={item}/></div>)}
 <p>{near.quality.length?'Up to three nearest WQP stations. Each sample represents its collection time and location.':'No sites in range in the WQP subset.'}</p>
 {near.lakes.map(({item,m})=><p key={item.id}>{item.name} · {dist(m)} · Latest EPA CyAN detection in feed {day(item.date)}. Satellite estimate only. No toxin test.</p>)}</section>
 {c&&<section className="regional-box"><h3>{c.name} County</h3><DroughtView c={c}/><button className="btn" onClick={()=>open(c.id)}>County details <ArrowRight size={15}/></button></section>}
 </>}
 <Sources d={d}/></div>
}

function MineSearch({items,jump}:{items:Mine[];jump:Jump}){
 const [q,setQ]=useState('');
 const areas=items.filter((x,i)=>items.findIndex(a=>a.areaId===x.areaId)===i).filter(x=>(x.name+' '+x.areaId).toLowerCase().includes(q.toLowerCase()));
 return <section className="regional-box"><h3><Mountain size={18}/>Mine area index</h3><p>One entry per problem area. Screen the first mapped boundary point to start a review. {noMine}</p>
 {items.length>0&&<input type="search" className="atlas-search" aria-label="Filter mine areas" placeholder="Find a mine name or area ID" value={q} onChange={e=>setQ(e.target.value)}/>}
 <div className="record-list">{areas.map(m=>{
 const [lon,lat]=m.geometry.type==='Polygon'?m.geometry.coordinates[0][0]:m.geometry.coordinates[0][0][0];
 return <button className="record" key={m.areaId} onClick={()=>jump(lat,lon,'mines')}><span>{m.name}<small>{m.areaId} · Screen boundary</small></span><ChevronRight size={16}/></button>})}
 {!areas.length&&<p>{q?'No matches.':'No mapped areas in this county subset.'}</p>}</div></section>
}

function Cover({c}:{c:County}){
 const years=Object.keys(c.cover).sort(),[year,setYear]=useState(years.at(-1)!);
 const rows=[...(c.cover[year]??[])].sort((a,b)=>b[3]-a[3]),total=rows.reduce((v,r)=>v+r[3],0);
 return <section className="regional-box"><h3><Trees size={17}/>Land cover</h3><p>USDA Cropland Data Layer · share of classified county area</p>
 <div className="series-nav">{years.map(y=><button key={y} aria-pressed={year===y} onClick={()=>setYear(y)}>{y}</button>)}</div>
 <div className="record-list">{rows.map(([id,label,,ac])=><div className="cover" key={id}><div className="pair">{label}<b>{total>0?pct(ac/total*100):'—'}</b></div><div><i style={{width:(total>0?ac/total*100:0)+'%'}}/></div></div>)}</div>
 <p>Year-to-year classifications can change. Verify actual land conversion with imagery and field evidence.</p></section>
}

export function Atlas({state,id,setId,jump,onCounty}:{state:RegionState;id:string;setId:(s:string)=>void;jump:Jump;onCounty:(lat:number,lon:number)=>void}){
 const d=state.data;
 if(!d)return <div className="page-container"><Feed state={state}/><Sources/></div>;
 const c=d.counties.find(x=>x.id===id)??d.counties[0],meta=CHOCTAW_COUNTIES.find(x=>x.fips===c.id)!;
 const mines=d.mines.filter(x=>x.county.replaceAll(' ','')===c.name.replaceAll(' ',''));
 return <div className="page-container atlas">
 <div className="atlas-head"><div><div className="eyebrow">Regional evidence</div><h2>County explorer</h2><p>Compare whole counties, then open a public record on the map. County totals include land outside the Choctaw statistical area.</p></div><Feed state={state}/></div>
 <div className="county-nav">{d.counties.map(x=><button key={x.id} aria-pressed={x.id===c.id} onClick={()=>setId(x.id)}>{x.name}</button>)}</div>
 <div key={c.id} className="atlas-grid">
 <section className="county-banner"><div><h2>{c.name} County</h2><p>{meta.seat} · FIPS {c.id}</p></div>
 {[[c.mines,'Mine areas'],[c.stations,'Quality sites'],[c.dams,'Dam records'],[c.crossings,'Road crossings']].map(([n,l])=><div key={l}><strong>{fmt(n as number)}</strong><small>{l}</small></div>)}
 <button className="btn" onClick={()=>onCounty(meta.center.lat,meta.center.lon)}><MapPinned size={16}/>View county</button></section>
 <div className="context-stack"><Economics id={c.id}/><MineSearch items={mines} jump={jump}/>
 <section className="regional-box"><h3>Stream connectivity</h3><p>National Aquatic Barrier Inventory · {day(d.dates.wsm_landscape)}</p>
 <div className="pair">Unsurveyed road crossings<b>{fmt(c.unsurveyed)}</b></div><div className="pair">Ranked small barriers<b>{fmt(c.barriers)}</b></div>
 <p>Review crossing condition and fish passage. Dam counts above use the separate USACE inventory.</p></section></div>
 <div className="context-stack"><section className="regional-box"><h3>Planting conditions</h3><DroughtView c={c}/></section><Cover c={c}/></div>
 <div className="context-stack"><section className="regional-box"><h3><Droplets size={17}/>Water quality sites</h3><p>View the latest sample in each series or screen a station location.</p>
 <div className="record-list">{d.quality.filter(s=>s.fips===c.id).map(s=><div className="station" key={s.id}><Quality s={s}/><button className="btn btn-sm" onClick={()=>jump(s.lat,s.lon,'quality')}>Screen <ArrowRight size={13}/></button></div>)}{!c.stations&&<p>No sites returned in this subset.</p>}</div></section>
 <section className="regional-box"><h3>Spill reports · {c.spills.length}</h3><p>National Response Center · {d.spillYears.join('–')} through {day(d.dates.owrm_spills)}. Partial county reports only. No parcel attribution or confirmed impact.</p><div className="record-list">{c.spills.map((s,i)=><div key={i} className="sample-line">{s.material||'Unspecified material'} · {s.medium||'Unknown medium'}<small>{s.date} · NRC {s.ref}</small></div>)}</div></section></div>
 </div><Sources d={d}/></div>
}
