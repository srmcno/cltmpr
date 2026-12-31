import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'
import {countyStats,economies} from './economy.ts'
import {CHOCTAW_COUNTIES} from './choctawData.ts'
import base from './locator.json'
import countyBoundaries from './county-outlines.json'

const clean=(v:any)=>String(v??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/→/g,'to').replace(/[^\x20-\x7e\xa0-\xff–—“”‘’•…]/g,' ').replace(/\s+/g,' ').trim()
const color=(s:string)=>rgb(...[0,2,4].map(i=>parseInt(s.slice(i,i+2),16)/255) as [number,number,number])
const [pine,teal,ink,muted,line,pale,amber,white,blue,soft]=['103E39','176557','192E30','506562','D3E0DA','EDF4F0','BA863D','FFFFFF','337889','D0E7DB'].map(color)
const num=(x:number)=>x.toLocaleString('en-US',{maximumFractionDigits:1})
async function regionalMap(loc:any,area:boolean){
 const img=new Image();img.src=base;await img.decode()
 const canvas=document.createElement('canvas');canvas.width=1420;canvas.height=904
 const g=canvas.getContext('2d')!
 const left=-96.95,right=-94.32,south=33.46,north=35.63
 const valid=loc&&loc.lat>=south&&loc.lat<=north&&loc.lon>=left&&loc.lon<=right
 const range=valid?1.16:right-left
 const dh=range*.83*canvas.height/canvas.width
 const west=valid?Math.min(right-range,Math.max(left,loc.lon-range/2)):left
 const top=valid?Math.max(south+dh,Math.min(north,loc.lat+dh/2)):35.19
 const pt=(lon:number,lat:number)=>[(lon-west)*1420/range,(top-lat)*904/dh]
 g.drawImage(img,(west-left)/(right-left)*img.width,(north-top)/(north-south)*img.height,range/(right-left)*img.width,dh/(north-south)*img.height,0,0,1420,904)
 g.fillStyle='rgba(7,35,32,.27)';g.fillRect(0,0,1420,904)
 g.strokeStyle='#ffffffbf';g.lineWidth=3;g.setLineDash([14,10])
 for(const f of countyBoundaries.features){
  const geom=f.geometry
  for(const poly of (geom.type==='Polygon'?[geom.coordinates]:geom.coordinates) as any[]){
   for(const ring of poly){g.beginPath();ring.forEach(([x,y]:number[],i:number)=>{const [u,v]=pt(x,y);i?g.lineTo(u,v):g.moveTo(u,v)});g.stroke()}
  }
 }
 g.setLineDash([]);g.textAlign='center';g.lineJoin='round'
 const [mx,my]=valid?pt(loc.lon,loc.lat):[-200,-200]
 for(const c of CHOCTAW_COUNTIES){
  const [x,y]=pt(c.center.lon,c.center.lat)
  if(x<137||x>1280||y<70||y>854||Math.hypot(x-mx,y-my)<130)continue
  g.font='38px "Segoe UI", sans-serif';g.lineWidth=8;g.strokeStyle='#142e2bdd';g.fillStyle='#fff'
  g.strokeText(c.name,x,y);g.fillText(c.name,x,y)
 }
 if(valid){
  g.beginPath();g.arc(mx,my,area?92:50,0,Math.PI*2);g.strokeStyle='#fff';g.lineWidth=5;g.fillStyle='#fec97945';g.fill();g.stroke()
  g.beginPath();g.arc(mx,my,area?14:21,0,Math.PI*2);g.fillStyle='#ffcd79';g.strokeStyle='#133631';g.lineWidth=8;g.fill();g.stroke()
 }
 return {bytes:canvas.toDataURL('image/jpeg',.91),valid}
}
export async function visualReport(s:any){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),display=await doc.embedFont(StandardFonts.TimesRoman),seal=await doc.embedPng(s.seal)
 doc.setTitle(clean(s.title));doc.setSubject('Tribal Land Reclamation | Preliminary land review');doc.setCreator('Tribal Land Reclamation')
 const econ=countyStats(s.county),date=new Date().toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})
 const map=await regionalMap(s.loc,!!s.context),image=await doc.embedJpg(map.bytes)
 let page:any,top=0
 const rect=(x:number,t:number,w:number,h:number,c=pale)=>page.drawRectangle({x,y:792-t-h,width:w,height:h,color:c})
 const rule=(x:number,t:number,X:number,T:number,c=line,thickness=.7)=>page.drawLine({start:{x,y:792-t},end:{x:X,y:792-T},color:c,thickness})
 const tx=(v:any,x:number,t:number,size=10,c=ink,f=font)=>page.drawText(clean(v),{x,y:792-t,size,color:c,font:f})
 const mark=(x:number,t:number,r=4,c=amber)=>page.drawSvgPath('M0 -'+r+' L'+r+' 0 L0 '+r+' L-'+r+' 0 Z',{x,y:792-t,color:c})
 const wrap=(v:any,w:number,sz=10,f=font)=>{
   const out=[];let row=''
   for(let word of clean(v).split(' ')){
    if(row&&f.widthOfTextAtSize(row+' '+word,sz)>w){out.push(row);row=''}
    while(f.widthOfTextAtSize(word,sz)>w){let i=1;while(i<word.length&&f.widthOfTextAtSize(word.slice(0,i+1),sz)<=w)i++;out.push(word.slice(0,i));word=word.slice(i)}
    row+=(row?' ':'')+word
   }
   if(row)out.push(row);return out
 }
 function paragraph(s:any,x:number,y:number,width:number,sz=10,gap=14,c=ink,max=99){
  const rows=wrap(s,width,sz)
  rows.slice(0,max).forEach((r,i)=>tx(i===max-1&&rows.length>max?r.replace(/.{4}$/,'…'):r,x,y+i*gap,sz,c))
  return y+gap*Math.min(rows.length,max)
 }
 function fit(v:any,x:number,y:number,w:number,size:number,c=ink,face=font){
  while(size>8&&face.widthOfTextAtSize(clean(v),size)>w)size-=.5
  const rows=wrap(v,w,size,face);tx(rows.length>1?rows[0].slice(0,-2)+'…':rows[0],x,y,size,c,face)
 }
 function start(title:string){
  page=doc.addPage([612,792])
  rect(0,0,612,62,pine);page.drawImage(seal,{x:36,y:738,width:46,height:46})
  tx('CHOCTAW NATION OF OKLAHOMA',96,24,8.2,soft);tx('Tribal Land Reclamation',95,46,19,white,display)
  for(let j=0;j<5;j++)mark(496+j*15,21,j===2?5:3,j%2?white:amber)
  tx(date,574-font.widthOfTextAtSize(date,9),45,9,white)
  rect(0,62,612,2,amber);rule(37,747,575,747);mark(42,765,3);fit(s.scope,52,768,316,8,muted)
  if(title){tx(title,38,103,25,pine,display);fit(s.title,38,122,520,10,muted);rule(38,134,574,134);top=161}
 }
 const shape=s.shape?.flat(2).filter((a:any)=>Number.isFinite(a[0])&&Number.isFinite(a[1]))||[]
 start('')
 tx(s.label.toUpperCase(),38,91,9,teal)
 let size=28;while(size>15&&wrap(s.title,535,size,display).length>2)size--
 const titles=wrap(s.title,535,size,display)
 titles.slice(0,2).forEach((v,i)=>tx(v,37,122+i*28,size,pine,display))
 const t=titles.length>1?168:141
 page.drawImage(image,{x:38,y:792-t-226,width:355,height:226})
 rect(38,t,355,23,pine);tx(map.valid?(s.context?'PROJECT REFERENCE AREA':'SITE LOCATOR'):'REGIONAL ORIENTATION',48,t+15,8,white);tx('N',372,t+15,8,white)
 rule(376,t+34,376,t+67,white,1.3);mark(376,t+34,4,white)
 rect(400,t,174,226,pale)
 if(shape.length>=3){
   tx('BOUNDARY DETAIL',414,t+22,8,teal)
   let a=180,b=-180,c=90,d=-90
   for(const [lon,lat] of shape){a=Math.min(a,lon);b=Math.max(b,lon);c=Math.min(c,lat);d=Math.max(d,lat)}
   const cx=(a+b)*.5,cy=(c+d)*.5,m=Math.cos(cy*Math.PI/180)
   const scale=Math.min(130/Math.max((b-a)*m,1e-7),125/Math.max(d-c,1e-7))
   for(let x=414;x<=562;x+=18)rule(x,t+35,x,t+176,white,.8)
   for(let y=t+35;y<t+177;y+=18)rule(414,y,560,y,white,.8)
   for(const poly of s.shape){
    let path=''
    for(const ring of poly){path+=ring.map(([lon,lat]:number[],i:number)=>(i?'L':'M')+((lon-cx)*m*scale).toFixed(2)+' '+((cy-lat)*scale).toFixed(2)).join(' ')+'Z '}
    page.drawSvgPath(path,{x:487,y:792-t-106,color:teal,opacity:.65,borderColor:pine,borderWidth:1.45})
   }
   const feet=110*111195*3.28084/scale
   rule(415,t+190,525,t+190,pine,1.3);rule(415,t+186,415,t+192,pine);rule(525,t+186,525,t+192,pine)
   tx('Approx. '+num(feet>=5280?feet/5280:Math.round(feet))+(feet>=5280?' miles':' feet'),415,t+205,8,teal)
 }else{
   tx('LOCATION EVIDENCE',414,t+22,8,teal)
   paragraph(s.context?.area||s.county||'Regional review',414,t+52,146,14,17,pine,3)
   paragraph(s.context?.status||(s.loc?'A point identifies a place to investigate. A survey or verified boundary is still needed.':'No precise site is shown. Confirm location evidence before making a parcel decision.'),414,t+115,143,10,13.5,muted,7)
 }
 fit('USGS NAIPPlus  /  Census county outlines  /  '+(map.valid?(s.context?'Area marker only':'Locator only'):'No site marker')+'  /  Verify survey and title separately.',38,t+240,535,8,muted)
 s.stats.slice(0,3).forEach(([k,v]:string[],i:number)=>{const x=38+182*i;rect(x,t+256,172,59,i===0?pine:pale);tx(k.toUpperCase(),x+12,t+274,8,i===0?soft:teal);fit(v,x+12,t+301,145,18,i===0?white:pine)})
 const band=t+340
 mark(43,band-5,4);tx('First steps',56,band,19,pine,display)
 const tail=paragraph(s.summary,38,band+21,531,11,15,ink,5)
 const highlights=s.highlights||['Confirm the tract and the interest offered.','Check access, evidence gaps and field conditions.','Document the next action before committing funds.']
 const compare=s.comparison?.length>1?s.comparison:s.scores?s.metrics:[]
 const strips=(compare||[]).filter((x:any)=>Number.isFinite(x[1])).slice(0,3)
 let y=tail+9
 if(strips.length>=2&&y+strips.length*19<631){
    const max=s.scores?100:Math.max(1,...strips.map((x:any)=>x[1]))
    for(const [i,[label,v]] of strips.entries()){
      fit(label,38,y+7,123,10,ink)
      rect(168,y,294,7,pale);rect(168,y,294*v/max,7,[blue,teal,amber][i])
      fit(v.toLocaleString('en-US',{maximumFractionDigits:2})+(s.scores?' / 100':' acres'),474,y+7,99,10,ink)
      y+=19
    }
 }
 const baseY=Math.max(y+6,613)
 rule(38,baseY,574,baseY)
 highlights.slice(0,3).forEach((v:any,i:number)=>{const x=38+i*182;tx(['01    LAND','02    EVIDENCE','03    FOLLOW-UP'][i],x,baseY+21,8.5,teal);paragraph(v,x,baseY+40,161,10.2,13.4,ink,5)})
 start(s.scores?'Screening results':'Environmental and economic context')
 const chart=(s.metrics||[]).filter((v:any)=>Number.isFinite(v[1]))
 if(chart.length){
  const bound=s.scores?100:Math.max(1,...chart.map((v:any)=>v[1]))
  tx(s.scores?'Screening indicators':'Closest mapped evidence',38,top,18,pine,display);top+=22
  paragraph(s.scores?'Scores are indicators for field review. Each bar uses a 100-point scale.':'Approximate miles from the locator to the closest feature in the available regional records.',38,top,530,10,13,muted);top+=24
  for(const [name,value] of chart.slice(0,5)){tx(name,40,top+8,10);rect(172,top,320,8,pale);rect(172,top,Math.max(0,320*value/bound),8,teal);mark(172+320*value/bound,top+4,4,amber);tx(num(value)+(s.scores?' / 100':' mi'),507,top+8,9.6,pine);top+=21}
  top+=16
 }
 if(s.coverage?.length===2){
   const [ok,missing]=s.coverage,total=ok+missing
   if(total>0){
     tx('Source coverage',38,top,18,pine,display);top+=16
     rect(38,top,535,10,amber)
     if(ok>0)rect(38,top,535*ok/total,10,teal)
     top+=28
     mark(43,top-4,4,teal);tx(ok+' checks reported OK',56,top,10,teal)
     mark(294,top-4,4,amber);tx(missing+' need review',306,top,10,ink);top+=26
   }
 }
 if(econ){
  tx(econ.name+' County  /  economic context',38,top,18,pine,display);top+=20
  tx('The gold diamond marks this county. Blue marks show the 11 study counties on each scale.',38,top,9.8,muted);top+=25
  for(const [key,label,format] of [['income','Household income  ·  2024','dollar'],['rate','Unemployment  ·  2025','percent'],['poverty','Poverty  ·  2024','percent'],['perAcre','Farm real estate / ac  ·  2022','dollar']] as const){
    const values=economies.map(x=>x[key]).filter(Number.isFinite),lo=Math.min(...values),hi=Math.max(...values),v=econ[key]
    const fmt=(x:number)=>format==='dollar'?'$'+num(x):num(x)+'%'
    if(!Number.isFinite(v))continue
    tx(label,38,top+8,9.6);tx(fmt(v),202,top+8,10.7,teal);rule(278,top+4,569,top+4,line,3)
    const xx=(n:number)=>278+291*(n-lo)/(hi-lo||1)
    values.forEach(n=>mark(xx(n),top+4,2.6,blue));mark(xx(v),top+4,5.2,amber)
    tx(fmt(lo),270,top+20,7.6,muted);tx(fmt(hi),570-font.widthOfTextAtSize(fmt(hi),7.6),top+20,7.6,muted);top+=32
  }
  top=paragraph('Sources include Census, BLS and USDA. Farm real estate includes buildings. This county average cannot establish a tract value. Countywide estimates cover all county residents.',38,top+4,525,9.4,12,muted)+16
 }
 const section=(heading:string)=>{mark(43,top-5,4);fit(heading,55,top,516,16,pine,display);top+=21}
 const next=()=>start('Findings and next steps')
 for(const block of s.sections){
  const lines=block.lines.filter(Boolean);if(!lines.length)continue
  const fine=block.heading.includes('disclaimer'),size=fine?9.5:10.9,lh=fine?13:15
  const need=lines.reduce((n:number,x:string)=>n+wrap(x,510,size).length*lh+5,32)
  if(top+32+Math.min(5,wrap(lines[0],510,size).length)*lh>731||(need<185&&top+need>731))next()
  section(block.heading)
  for(const content of lines){
   const chunks=wrap(content,510,size)
   if(top+lh*Math.min(3,chunks.length)>730){next();section(block.heading+'  /  continued')}
   rect(40,top-7,5,2,amber)
   for(const chunk of chunks){if(top>731){next();section(block.heading+'  /  continued')}tx(chunk,56,top,size,fine?muted:ink);top+=lh}
   top+=5
  }
  top+=11
 }
 if(top<515){
    const y=Math.min(538,Math.max(394,top+16))
    rule(38,y,574,y)
    tx('Field review notes',38,y+31,19,pine,display)
    tx('Record a source or a next step for each open question.',38,y+50,10,muted)
    const labels=['Boundary and access','Environmental review','Cultural review','Costs and funding','Lead and follow-up date']
    labels.forEach((txt,i)=>{
     const yy=y+78+i*29
     rect(38,yy-10,11,11,pale);rule(38,yy+2,49,yy+2,teal,1)
     tx(txt,58,yy,10,teal);rule(199,yy+2,574,yy+2)
    })
 }
 const pages=doc.getPages()
 pages.forEach((p,i)=>{page=p;tx('PRELIMINARY     /     '+(i+1)+'   OF   '+pages.length,465,768,8,teal)})
 return new Blob([new Uint8Array(await doc.save())],{type:'application/pdf'})
}
