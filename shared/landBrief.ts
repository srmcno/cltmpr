export {visualReport as renderBrief} from './visual.ts';
export type Section={heading:string;lines:string[]};
export type Brief={title:string;label:string;scope:string;seal:string;stats:string[][];summary:string;sections:Section[];shape?:number[][][][];caption?:string;loc?:{lat:number;lon:number};county?:string;scores?:boolean;metrics?:[string,number][];coverage?:[number,number]};
export function saveBrief(blob:Blob,name='land-review'){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name.replace(/[^A-Za-z0-9-]+/g,'-').slice(0,68)+'.pdf';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),120000);
}
