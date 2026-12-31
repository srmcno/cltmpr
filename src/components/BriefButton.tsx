import {useState} from 'react';
import {FileDown} from 'lucide-react';
import type {CandidateParcel,ScreeningResult,ParcelScreeningResult} from '@shared/types.ts';
import {economicText} from '@shared/economy.ts';
import {isSensitiveForExternalExport} from '../lib/fieldExport.ts';
import type {Brief, Section} from '@shared/landBrief.ts';
export function BriefButton({parcel:p,result:r=p?.screening,score}:{parcel?:CandidateParcel;result?:ScreeningResult|null;score?:number}){
 const [status,set]=useState('');
 const restricted=p?.sensitivityTier==='thpo_restricted';
 const hidden=!!(p&&isSensitiveForExternalExport(p))||Number(r?.culturalBreakdown.score)>=75;
 async function make(){
  if(restricted)return;
  set('Preparing…');
  try{
   const lib=await import('@shared/landBrief.ts');
   const res=await fetch('/seal-white.png');if(!res.ok)throw Error();
   const seal=await new Promise<string>((ok,no)=>{const f=new FileReader();f.onerror=no;f.onload=()=>ok(String(f.result));void res.blob().then(b=>f.readAsDataURL(b),no)});
   const tract=r&&'polygon' in r?r as ParcelScreeningResult:null;
   const county=r?.boundary.countyName||p?.county||'County unverified',shape=p?.boundary??tract?.polygon;
   const title=hidden?'Generalized land review':p?.name||county+' • '+(tract?'Tract review':'Site review');
   const issues=r?.dataSources.filter(s=>s.status!=='ok')??[];
   const sections:Section[]=[];
   const add=(heading:string,...lines:(string|undefined|null|false)[])=>sections.push({heading,lines:lines.filter((v):v is string=>!!v)});
   const coord=r?.coordinates??p?.centroid;
   if(!hidden)add('Location and follow-up',coord&&'Locator • '+coord.lat.toFixed(5)+', '+coord.lon.toFixed(5)+'. Verify the exact tract before ordering maps or fieldwork.',p?.plssDescription||r?.plss.legalDescription,tract?.variabilityNote,p?.nextAction&&'Next action • '+p.nextAction,p?.followUpDate&&'Follow up • '+p.followUpDate);
   if(r){
    add('Recommended next steps',...r.playbook.recommendedSteps.map((v,i)=>(i+1)+'. '+v),!hidden&&r.playbook.riskAlert);
    add('Screening reliability','Screened '+String(r.timestamp).slice(0,10)+'. Scores help organize review. They cannot verify title, establish a cultural site or confirm eligibility.',issues.length?issues.length+' checks were incomplete, empty or used a fallback. Obtain source records before relying on affected results.':'Consult the original layers to confirm coverage and dates.',...issues.map(v=>v.label+' • '+v.status));
    if(!hidden){
     add('Site conditions',r.soil.muname&&'Soils • '+r.soil.muname+'. Drainage • '+(r.soil.drainageClass||'unknown')+'.',r.watershed&&'Watershed • '+r.watershed.name+' (HUC12 '+r.watershed.huc12+').',r.hydrology.nearestNamedStream&&'Nearby stream • '+r.hydrology.nearestNamedStream+'. Confirm stream access and bank condition in person.',r.femaFlood.summary, r.environmentalRisk.riskLevel!=='Unknown'?'Oil and gas screening • '+r.environmentalRisk.riskLevel+'. Check well records and past use before committing funds.':'Oil and gas screening is unavailable. Verify well records.',...r.dueDiligenceFlags);
     for(const [name,d] of [['Rivercane habitat',r.rivercaneBreakdown],['Cultural review indicators',r.culturalBreakdown],['Feasibility',r.feasibilityBreakdown]] as const)add(name+'  /  '+Math.round(d.score)+' of 100',...d.factors.map(f=>f.label+' • '+f.rationale));
    }else add('Location protection','Precise coordinates, boundaries, individual environmental observations, site names and free-text notes are omitted. Review the original evidence with authorized staff.');
    add('Funding leads to verify',...r.matchedGrants.map(g=>g.agency+' • '+g.name+'. '+g.focus+' '+g.typicalMatchNote),'Check current notices, applicant requirements, allowable costs and deadlines independently.');
    add('Source record',...r.dataSources.filter(s=>s.status==='ok').map(s=>s.agency+' • '+s.label));
   }
   if(p&&!hidden)add('Field and title review',...p.checklist.map(c=>(c.completed?'Recorded complete • ':'Check • ')+c.label));
   add('Economy and community context',...economicText(r?.boundary.countyFips||county));
   add('Before a decision','Obtain current title, boundary and access records. Check competing interests and restrictions. Coordinate cultural, environmental and legal review before site work. No acquisition, valuation or clearance is authorized by this brief.');
   const ac=tract?.acreage??p?.acreage;
   const spec:Brief={title,seal,loc:hidden?undefined:coord,county:hidden?undefined:county,scores:true,metrics:r&&!hidden?[['Rivercane habitat',r.rivercaneBreakdown.score],['Cultural review',r.culturalBreakdown.score],['Feasibility',r.feasibilityBreakdown.score]]:[],steps:hidden&&r?r.dataSources.slice(0,5).map((s,i)=>['Check '+(i+1),s.status==='ok'] as [string,boolean]):undefined,scope:'PUBLIC DATA   /   RESEARCH COPY',label:(p?.isSamplePoc?'Demonstration • ':'')+(hidden?'Generalized screening':tract?'Tract screening':'Land screening'),summary:hidden?'The location is generalized. Start with an authorized records review and document what can be verified before fieldwork.':r?.playbook.summary||'No current site screening is attached. Confirm the site location and run a screen before assessing feasibility.',stats:[['Screening score',r?Math.round(score??r.compositeScore)+' / 100':'Pending'],['Acres',hidden?'Withheld':ac==null?'Unknown':ac.toFixed(2)],['Source checks',!r?'Pending':issues.length+' to review']],sections,shape:!hidden&&shape?[shape.coordinates]:undefined};
   lib.saveBrief(await lib.renderBrief(spec),'Land-review-'+(hidden?'generalized':title));set('');
  }catch{set('Retry PDF')}
 }
 return <button type="button" className="btn btn-sm btn-primary" onClick={make} disabled={restricted||status==='Preparing…'} title={restricted?'Restricted records cannot be exported':hidden?'Download a generalized PDF':'Download the site analysis as a PDF'}><FileDown size={14}/>{restricted?'PDF restricted':status||(hidden?'Generalized PDF':'Land PDF')}</button>
}
