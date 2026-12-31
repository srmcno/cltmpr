// Standalone, display-only Google basemap. The caller retains all overlay geometry.
const browserKey=String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY||'').trim();
let attached=false;
addEventListener('message',(event:MessageEvent)=>{
 if(attached||event.source!==parent||parent===window||event.data!=='attach-viewport-1'||event.ports.length!==1)return;
 attached=true;
 const channel=event.ports[0], fail=()=>channel.postMessage('unavailable');
 if(!browserKey){fail();return}
 let view:google.maps.Map|undefined;
 let camera:google.maps.CameraOptions|undefined;
 let base:google.maps.MapTypeId|string='hybrid';
 function apply(){
   if(!camera||typeof google==='undefined'||!google.maps?.Map)return;
   if(!view){
     view=new google.maps.Map(document.getElementById('imagery')!,{
       ...camera,mapTypeId:base,renderingType:google.maps.RenderingType.RASTER,disableDefaultUI:true,
       clickableIcons:false,gestureHandling:'none',keyboardShortcuts:false,tilt:0,heading:0,
       fullscreenControl:false,streetViewControl:false,rotateControl:false,isFractionalZoomEnabled:false
     });
     google.maps.event.addListenerOnce(view,'tilesloaded',()=>channel.postMessage('ready'));
   }else{
     if(view.getMapTypeId()!==base)view.setMapTypeId(base);
     view.moveCamera(camera);
   }
 }
 channel.onmessage=({data:v})=>{
   if(!Array.isArray(v)||v.length!==4)return;
   const [lat,lng,zoom,mode]=v;
   if(![lat,lng,zoom].every(Number.isFinite)||Math.abs(lat)>85.1||Math.abs(lng)>180||!Number.isInteger(zoom)||zoom<4||zoom>21)return;
   if(!['hybrid','satellite','roadmap','terrain'].includes(mode))return;
   camera={center:{lat,lng},zoom,tilt:0,heading:0};base=mode;
   apply();
 };
 Object.assign(window,{gm_authFailure:fail,showBasemap:apply});
 const script=document.createElement('script');
 script.async=true;script.onerror=fail;
 script.src='https://maps.googleapis.com/maps/api/js?loading=async&callback=showBasemap&v=quarterly&key='+encodeURIComponent(browserKey);
 document.head.append(script);
},{once:false});
export {};
