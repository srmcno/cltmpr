import entries from './economy.json';
export const economies=Object.entries(entries).map(([id,v])=>({...v,id,change:100*(v.pop25/v.pop20-1)}));
export const countyStats=(name?:string|null)=>economies.find(x=>x.id===name||x.name.toLowerCase().replaceAll(' ','')===name?.toLowerCase().replace(/ county$/,'').replaceAll(' ',''));
export const number=(n:number)=>n.toLocaleString('en-US');
export const sources={
  'Census • income and poverty':'https://www.census.gov/data/datasets/2024/demo/saipe/2024-state-and-county.html',
  'BLS • county employment':'https://www.bls.gov/lau/laucnty25.xlsx',
  'Census • population':'https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/counties/totals/co-est2025-alldata.csv',
  'USDA • farm summary':'https://www.nass.usda.gov/sites/default/files/publications/agcensus/2022/Full_Report/Volume_1,_Chapter_2_County_Level/Oklahoma/st40_2_001_001.pdf'
};
export function economicText(name?:string|null){
 const e=countyStats(name);
 if(!e)return ['County economics unavailable for this location. Verify the county before applying any benchmark.'];
 return [
  e.name+' County had '+number(e.pop25)+' residents in 2025, a '+Math.abs(e.change).toFixed(1)+'% '+(e.change>=0?'increase':'decrease')+' from 2020. Look at service access, nearby employment and local participation when comparing reuse options.',
  'Median household income was $'+number(e.income)+' in 2024 (90% interval $'+number(e.low)+' to $'+number(e.high)+'). Estimated poverty was '+e.poverty+'% ('+e.pLow+'% to '+e.pHigh+'%). These estimates describe the entire county, not individual households or Tribal members.',
  'In 2025 the annual average labor force was '+number(e.labor)+', including '+number(e.employed)+' employed and '+number(e.unemployed)+' unemployed residents. The reported unemployment rate was '+e.rate+'%. Confirm skills and contractor availability locally.',
  'USDA counted '+number(e.farms)+' farms covering '+number(e.farmAcres)+' acres in 2022. Average estimated farm land and building value was $'+number(e.perAcre)+' per acre. Buildings are included. Use recent comparable sales and an appraisal for negotiations.',
  'Sources • Census SAIPE 2024 and county population estimates, 2025 vintage. BLS Local Area Unemployment Statistics, 2025 annual averages. USDA Census of Agriculture 2022, Oklahoma Table 1, page '+e.page+' of the table.'
 ];
}
