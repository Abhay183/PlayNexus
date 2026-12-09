import { PREFS_KEY } from "./preferences";

/**
 * Tiny inline script (runs in <head> before first paint) that mirrors preferences.ts:
 * reads the saved preferences and writes the same data-attributes onto <html>, so a saved
 * text size / reduced-motion choice never flashes the default first.
 * Keep the tier thresholds identical to recommend() in preferences.ts.
 */
export const BOOT_SCRIPT = `(function(){try{
var p={};try{p=JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_KEY)})||"{}")||{};}catch(e){}
var n=navigator,c=n.connection||{},mm=function(q){return window.matchMedia&&window.matchMedia(q).matches;};
var cores=n.hardwareConcurrency>0?n.hardwareConcurrency:null,mem=typeof n.deviceMemory==="number"?n.deviceMemory:null;
var q=p.quality;
if(q!=="high"&&q!=="balanced"&&q!=="performance"){
q=(mem!==null&&mem<=2)||(cores!==null&&cores<=2)||c.saveData===true?"performance":(mem!==null&&mem<=4)||(cores!==null&&cores<=4)||mm("(pointer: coarse)")?"balanced":"high";}
var rm=p.motion==="reduce"||(p.motion!=="full"&&mm("(prefers-reduced-motion: reduce)"));
var t=p.textSize===112||p.textSize===125?p.textSize:100;
var h=document.documentElement;
h.setAttribute("data-quality",q);
h.setAttribute("data-motion",rm?"reduce":"full");
h.setAttribute("data-effects",p.reduceEffects===true||q==="performance"?"reduced":"full");
h.setAttribute("data-bandwidth",p.lowBandwidth===true?"low":"normal");
h.setAttribute("data-text",String(t));
h.setAttribute("data-touch",p.largeTouch===true?"large":"normal");
}catch(e){}})();`;
