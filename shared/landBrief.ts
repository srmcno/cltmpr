import {PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont} from 'pdf-lib';
export type Section={heading:string;lines:string[]};
export type Brief={title:string;label:string;scope:string;seal:string;stats:string[][];summary:string;sections:Section[];shape?:number[][][][];caption?:string};
const clean=(s:string)=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/\u2192/g,'to').replace(/[^\x20-\x7e\xa0-\xff–—“”‘’•…]/g,' ').replace(/\s+/g,' ').trim();
const green=rgb(.047,.21,.19),teal=rgb(.04,.36,.30),gold=rgb(.76,.52,.18),ink=rgb(.1,.19,.19),sub=rgb(.26,.36,.36),light=rgb(.92,.95,.93),white=rgb(1,1,1);
export async function renderBrief(spec:Brief){
 const pdf=await PDFDocument.create(),normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold),serif=await pdf.embedFont(StandardFonts.TimesRomanBold);
 const seal=await pdf.embedPng(spec.seal);
 pdf.setTitle(clean(spec.title));pdf.setSubject('Land reclamation • preliminary research');pdf.setCreator('Land reclamation workspace');
 let page:PDFPage,y=0;
 function line(x:number,top:number,u:number,v:number,color=light,w=1){page.drawLine({start:{x,y:792-top},end:{x:u,y:792-v},color,thickness:w})}
 function text(s:string,x:number,top:number,size=10,font=normal,color=ink){page.drawText(clean(s),{x,y:792-top,size,font,color})}
 function rect(x:number,t:number,w:number,h:number,color=light){page.drawRectangle({x,y:792-t-h,width:w,height:h,color})}
 function mark(x:number,t:number,size=4,color=gold){page.drawSvgPath('M0 -'+size+' L'+size+' 0 L0 '+size+' L-'+size+' 0 Z',{x,y:792-t,color})}
 function wrap(value:string,limit=520,font:PDFFont=normal,size=10.5){
  const rows:string[]=[];let row='';
  for(let word of clean(value).split(' ')){
   if(row&&font.widthOfTextAtSize(row+' '+word,size)>limit){rows.push(row);row=''}
   while(font.widthOfTextAtSize(word,size)>limit){let n=Math.min(word.length,Math.ceil(limit/size*2));while(n>1&&font.widthOfTextAtSize(word.slice(0,n),size)>limit)n--;rows.push(word.slice(0,n));word=word.slice(n)}
   row+= (row?' ':'')+word;
  }
  if(row)rows.push(row);
  return rows
 }
 function start(){
  page=pdf.addPage([612,792]);rect(0,0,612,76,green);rect(0,76,612,2.2,gold);
  page.drawImage(seal,{x:39,y:727,width:54,height:54});
  text('CHOCTAW NATION OF OKLAHOMA',107,32,9,bold,rgb(.83,.9,.84));
  text('Tribal Land Reclamation',106,55,21,serif,white);
  for(let i=0;i<5;i++)mark(496+i*15,28,i===2?6:3.5,i%2?white:gold)
  text('LAND REVIEW   /   '+new Date().toISOString().slice(0,10),439,54,9,bold,white);
  line(42,746,570,746,teal,.8);mark(47,763,3);text(spec.scope,58,766,8,bold,sub);
  y=108;
 }
 function header(s:string){mark(48,y-5,5);text(s,61,y,14,bold,teal);y+=20}
 function write(s:string){
  const rows=wrap(s,510);
  if(!rows.length)return;
  if(y+Math.min(rows.length,3)*14>737)start();
  rect(45,y-7,3,3,gold);
  for(const r of rows){if(y>731)start();text(r,58,y,10.5);y+=14}
  y+=5
 }
 start();text(spec.label.toUpperCase().slice(0,76),43,y,9.5,bold,teal);y+=32;
 for(const r of wrap(spec.title,522,serif,26)){if(y>690)start();text(r,42,y,26,serif,green);y+=28}
 if(y>635)start();
 const stats=spec.stats.slice(0,3);
 stats.forEach(([k,v],i)=>{let x=42+i*178;rect(x,y-6,171,54);text(k.toUpperCase(),x+11,y+10,8.5,bold,teal);let size=16;while(size>9&&bold.widthOfTextAtSize(clean(v),size)>149)size--;text(wrap(v,148,bold,size)[0]||'Unknown',x+11,y+33,size,bold,green)});
 y+=74;header('What matters first');write(spec.summary);
 if(spec.shape?.length){
  const pts=spec.shape.flat(2).filter(q=>Number.isFinite(q[0])&&Number.isFinite(q[1]));
  if(pts.length>2){
   if(y+170>728)start();
   let west=180,east=-180,south=90,north=-90;
   for(const [x,t] of pts){west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,t);north=Math.max(north,t)}
   const c=Math.cos((north+south)*Math.PI/360),s=Math.min(286/Math.max(.000001,(east-west)*c),113/Math.max(.000001,north-south));
   rect(42,y,528,151,light);
   for(let i=0;i<8;i++)line(55+39*i,y+9,55+39*i,y+142,white,.65);
   for(let i=0;i<4;i++)line(51,y+19+i*36,355,y+19+i*36,white,.65);
   for(const poly of spec.shape)for(const ring of poly){
    const path=ring.map(([x,t])=>[((x-(west+east)/2)*c*s).toFixed(2),(((north+south)/2-t)*s).toFixed(2)].join(',')).join(' L');
    if(path)page!.drawSvgPath('M'+path+' Z',{x:201,y:792-y-75,borderColor:teal,borderWidth:1.4})
   }
   text('N',61,y+23,9,bold);line(64,y+27,64,y+43,teal,1.3);mark(64,y+27,2.7);
   text('Boundary sketch',373,y+30,13,bold,green);
   wrap(spec.caption||'North is up. This outline is for orientation only. Verify the legal description and survey before relying on it.',171,normal,10).slice(0,7).forEach((v,i)=>text(v,373,y+51+i*13,10,normal,sub));
   y+=175;
  }
 }
 for(const block of spec.sections){
  if(!block.lines.filter(Boolean).length)continue;
  if(y+Math.min(76,35+wrap(block.lines.filter(Boolean)[0],510).length*14)>731)start();
  y+=7;header(block.heading);for(const s of block.lines)if(s)write(s);y+=5;
 }
 const pages=pdf.getPages();
 pages.forEach((p,i)=>{page=p;text('PRELIMINARY     /     '+(i+1)+'  of  '+pages.length,454,766,8,bold,teal)});
 return new Blob([new Uint8Array(await pdf.save())],{type:'application/pdf'});
}
export function saveBrief(blob:Blob,name='land-review'){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name.replace(/[^A-Za-z0-9-]+/g,'-').slice(0,68)+'.pdf';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),120000);
}
