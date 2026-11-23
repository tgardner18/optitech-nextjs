/**
 * "Behind the Page" DXP Inspector: in-browser recorder (inline script).
 *
 * Injected into <head> by app/layout.tsx ONLY when the inspector gate is open, right after the
 * ODP stub, so it is in place before any tracking call runs. It never changes what a call does:
 * every wrapper records a small summary and then hands the original arguments to the original
 * function, and every recording step is wrapped in try/catch.
 *
 * It fills window.__dxi, which the drawer reads (lib/inspector/probes.ts):
 *   odp[]      every zaius.event / customer / anonymize / consent call, with time and data keys
 *   fx[]       conversion events seen by the FX browser client (fed from lib/fx/browser-client.ts)
 *   scripts{}  load / error state of the ODP tracker and the Web Experimentation snippet
 *
 * Plain ES5 on purpose: it is a string that runs before the app bundle.
 */
export const PROBE_SCRIPT = `(function(){
try{
var w=window;
if(w.__dxi)return;
var d=w.__dxi={v:0,odp:[],fx:[],scripts:{}};
var now=function(){return Math.round(performance.now())};
function clip(x,depth){
  depth=depth||0;
  if(x==null)return x;
  var t=typeof x;
  if(t==='string')return x.length>120?x.slice(0,120)+'\\u2026':x;
  if(t==='number'||t==='boolean')return x;
  if(t==='function')return '[function]';
  if(Array.isArray(x))return depth>1?'[\\u2026]':x.slice(0,10).map(function(i){return clip(i,depth+1)});
  if(t==='object'){
    if(depth>1)return '{\\u2026}';
    var o={},n=0;
    for(var k in x){if(!Object.prototype.hasOwnProperty.call(x,k))continue;if(n++>=20)break;o[k]=clip(x[k],depth+1)}
    return o
  }
  return String(x)
}
function add(list,rec){if(list.length<100){list.push(rec);d.v++}}
d.clip=clip;
d.add=add;

/* ODP: record calls on window.zaius without changing them */
var HOOKED=['event','customer','anonymize','consent','identify'];
function record(m,args){
  try{
    var a=Array.prototype.slice.call(args);
    if(m==='event')add(d.odp,{m:m,t:now(),name:String(a[0]),data:clip(a[1])});
    else if(m==='customer')add(d.odp,{m:m,t:now(),ids:clip(a[0]),attrs:clip(a[1])});
    else add(d.odp,{m:m,t:now()});
  }catch(e){}
}
function hook(z){
  if(!z||z.__dxiHooked)return;
  try{Object.defineProperty(z,'__dxiHooked',{value:true})}catch(e){return}
  HOOKED.forEach(function(m){
    var cur=z[m];
    var wrap=function(fn){
      if(typeof fn!=='function'||fn.__dxi)return fn;
      var f=function(){try{record(m,arguments)}catch(e){}return fn.apply(this,arguments)};
      f.__dxi=true;
      return f
    };
    cur=wrap(cur);
    try{Object.defineProperty(z,m,{configurable:true,enumerable:true,get:function(){return cur},set:function(v){cur=wrap(v)}})}catch(e){}
  })
}
d.hook=hook;
hook(w.zaius);

/* Script load / error: the ODP tracker and the Web Experimentation snippet */
function watch(el){
  try{
    var src=el.src||'';
    var key=/zaius-min\\.js/.test(src)?'odp':/cdn\\.optimizely\\.com\\/js\\//.test(src)?'web':null;
    if(!key||d.scripts[key])return;
    d.scripts[key]={state:'pending',t:now()};
    el.addEventListener('load',function(){d.scripts[key]={state:'loaded',t:now()};d.v++});
    el.addEventListener('error',function(){d.scripts[key]={state:'error',t:now()};d.v++})
  }catch(e){}
}
Array.prototype.forEach.call(document.getElementsByTagName('script'),watch);
if(typeof MutationObserver==='function'){
  new MutationObserver(function(ms){
    ms.forEach(function(m){Array.prototype.forEach.call(m.addedNodes,function(n){if(n&&n.tagName==='SCRIPT')watch(n)})})
  }).observe(document.documentElement,{childList:true,subtree:true})
}
}catch(e){}
})();`
