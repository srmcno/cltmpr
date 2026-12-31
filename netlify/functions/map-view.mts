import type { Config } from '@netlify/functions';
export const config: Config={path:'/map-view',method:'GET'};
// Only the imagery surface may be framed. No app shell, storage or record endpoints.
export default () => new Response(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Google Maps imagery</title>
<style>html,body,#imagery{width:100%;height:100%;margin:0;background:#dfe8e4}</style></head>
<body><div id="imagery"></div><script defer src="/map-bridge.js"></script></body></html>`,{headers:{
 'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'strict-origin-when-cross-origin',
 'Permissions-Policy':'geolocation=(), camera=(), microphone=()','X-Content-Type-Options':'nosniff',
 'Content-Security-Policy':"default-src 'none'; script-src 'self' https://maps.googleapis.com https://maps.gstatic.com; img-src data: blob: https://*.gstatic.com https://*.googleapis.com https://*.google.com https://*.googleusercontent.com; connect-src https://*.google.com https://*.googleapis.com https://*.gstatic.com data: blob:; worker-src blob:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; object-src 'none'; form-action 'none'"
}});