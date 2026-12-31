import {useState} from 'react';
import {economies,countyStats,number,sources} from '@shared/economy.ts';
export function Economics({id}:{id:string}){
 const a=countyStats(id),[other,choose]=useState('');
 if(!a)return null;
 const b=countyStats(other===id?'':other);
 const cols=b?[a,b]:[a];
 const indicators= (x:typeof a)=>[number(x!.pop25),x!.change.toFixed(1)+'%','$'+number(x!.income),x!.poverty+'%',number(x!.labor),x!.rate+'%',number(x!.farms),'$'+number(x!.perAcre)];
 return <section className="regional-box economics"><div className="pair"><h3>Local economy</h3><select aria-label="Compare county economics" value={b?.id??''} onChange={e=>choose(e.target.value)}><option value="">Compare county</option>{economies.filter(v=>v.id!==id).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
 <p>Use county conditions to plan workforce outreach, restoration and community benefits.</p>
 <table><thead><tr><th>County measure</th>{cols.map(x=><th key={x.id}>{x.name}</th>)}</tr></thead><tbody>
 {['Residents · 2025','Change · 2020–25','Median household income · 2024','Poverty · 2024','Labor force · 2025','Unemployment · 2025','Farms · 2022','Farm land + buildings / acre · 2022'].map((k,i)=><tr key={k}><td>{k}</td>{cols.map(x=><td key={x.id}>{indicators(x)[i]}</td>)}</tr>)}
 </tbody></table><p>County averages include land outside the study area. Farm values include structures and cannot establish a tract price or funding eligibility.</p>
 <details><summary>Estimate ranges & source files</summary>{cols.map(x=><p key={x.id}>{x.name} · 90% confidence intervals for income and poverty are ${number(x.low)}–${number(x.high)} and {x.pLow}–{x.pHigh}%. {number(x.employed)} employed, {number(x.unemployed)} unemployed in the 2025 annual average.</p>)}{Object.entries(sources).map(([name,url])=><a key={name} href={url} target="_blank" rel="noreferrer">{name} ↗</a>)}</details>
 </section>;
}
