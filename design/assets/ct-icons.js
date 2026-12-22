/* Icon library switcher for the student overview design page (owner, 22 Dec). One semantic map: each icon on the page
   is matched to a meaning (home, calendar, send ...) and, when a library other than "Ours" is picked in Options > Icons,
   its SVG is swapped for that library's icon from a snapshot file in assets/icons/<lib>.js (loaded only when picked).
   Sizes stay the same; colours follow the original (currentColor, or the original fill colour for filled glyphs). */
(function(){
  var root=document.documentElement,busy=false,loading={};
  function q(s,r){return [].slice.call((r||document).querySelectorAll(s))}
  function q1(s){return document.querySelector(s)}
  var SIG={"M3.25 12.25V16.25H16.75V12.25":"download","M11.75 3.25H16.75V8.25":"open","M5.25 5.25L14.75 14.75":"close","M16.25 10H4.75":"back","M12.25 4.75L7 10L12.25 15.25":"chl","M7.75 4.75L13 10L7.75 15.25":"chr","M4.75 12.5L10 7.25L15.25 12.5":"chu","M5.75 8.25L10 12.5L14.25 8.25":"chd"};
  function targets(){var out=[];function add(el,sem){if(el&&sem&&!el.__icx)out.push([el,sem])}
    var RAIL={Home:"home",Academics:"academics",Profile:"profile",Fees:"fees",Campus:"campus",TALK:"talk"};
    q('aside nav[aria-label="Areas"] a').forEach(function(a){add(a.querySelector("svg"),RAIL[a.textContent.trim()])});
    add(q1('button[aria-label="Sign out"] svg'),"logout");
    q(".ct-navgrp-head svg").forEach(function(s){add(s,"chu")});
    var QL={"Hall ticket":"ticket","Exam timetable":"timetable","Fee receipt":"receipt","Results":"chart"};
    q(".rf-qc").forEach(function(a){add(a.querySelector("svg"),QL[a.textContent.trim()])});
    q(".rf-ib").forEach(function(b){var l=b.getAttribute("aria-label")||"";add(b.querySelector("svg"),/calendar|timetable/i.test(l)?"calendar":/^More/.test(l)?"more":/results/i.test(l)?"open":/^Previous/.test(l)?"chl":/^Next/.test(l)?"chr":null)});
    q(".rf-btn").forEach(function(b){var t=b.textContent;add(b.querySelector("svg"),/homework/i.test(t)?"send":/fees/i.test(t)?"card":/leave/i.test(t)?"leave":null)});
    add(q1(".eh2-room svg"),"door");add(q1(".eh2-who svg"),"person");
    q(".rc-kpi").forEach(function(a){var t=a.textContent;add(a.querySelector("svg"),/Attendance/.test(t)?"calcheck":/Average/.test(t)?"chart":/Assignments/.test(t)?"doc":/Fees/.test(t)?"card":null)});
    add(q1(".rf-search svg"),"search");
    add(q1('.ct-frame-top [class*="h-12"] > span[aria-hidden="true"]'),"search");
    add(q1('.ct-frame-top a[aria-label="Notifications"] svg'),"bell");
    add(q1('.tw-ib[data-tw="close"] svg'),"close");add(q1('.tw-ib[data-tw="new"] svg'),"compose");add(q1('.tw-ib[aria-label="Attach a file"] svg'),"attach");add(q1(".tw-send svg"),"send");
    q(".rc-ac a svg").forEach(function(s){add(s,"edit")});q(".rc-ac button svg").forEach(function(s){add(s,"trash")});
    var IDX=["school","idcard","mail","phone"];q(".rf-id-x > span > svg").forEach(function(s,i){add(s,IDX[i])});add(q1(".rf-id-ed svg"),"edit");
    var ACT=["check","doc","star","card","flag"];q(".rc-ai svg").forEach(function(s,i){add(s,ACT[i%5])});
    q(".rc-chip svg").forEach(function(s){add(s,"chd")});
    q(".eps-a.is-l svg,.cy-a[aria-label^=Previous] svg").forEach(function(s){add(s,"chl")});q(".eps-a.is-r svg,.cy-a[aria-label^=Next] svg").forEach(function(s){add(s,"chr")});
    q(".uc-pull svg").forEach(function(s){add(s,"chu")});
    /* anything else drawn in our rail style, recognised by its first path (panel arrows, close, attachment actions) */
    q('svg[viewBox="0 0 20 20"]').forEach(function(s){if(s.__icx)return;var p=s.querySelector("path");if(!p)return;var d=p.getAttribute("d")||"";for(var k in SIG)if(d.indexOf(k)===0){add(s,SIG[k]);break}});
    return out}
  function swap(lib){var M=window.__ICL&&window.__ICL[lib];if(!M)return;
    targets().forEach(function(t){var el=t[0],ic=M[t[1]];if(!ic)return;var cs=getComputedStyle(el);
      var w=parseFloat(el.getAttribute("width"))||parseFloat(cs.width)||16,h=parseFloat(el.getAttribute("height"))||parseFloat(cs.height)||w;
      var n=document.createElementNS("http://www.w3.org/2000/svg","svg");n.setAttribute("viewBox",ic[0]);n.setAttribute("width",w);n.setAttribute("height",h);n.setAttribute("aria-hidden","true");n.setAttribute("focusable","false");
      var cl=((el.getAttribute("class")||"").split(/\s+/).filter(function(c){return c&&c!=="rf-gl3"&&c!=="ph"}).concat("icx")).join(" ");n.setAttribute("class",cl);
      n.innerHTML=ic[1];
      var fp=el.querySelector&&el.querySelector("path[fill]"),f=fp&&fp.getAttribute("fill");
      var col=(f&&f!=="none"&&f!=="currentColor")?getComputedStyle(fp).fill:(el.tagName.toLowerCase()==="span"?cs.backgroundColor:"");
      if(col)n.style.color=col;n.style.display=cs.display==="inline"?"inline-block":cs.display;n.style.flexShrink="0";if(cs.verticalAlign)n.style.verticalAlign=cs.verticalAlign;
      if(cs.marginTop!=="0px")n.style.marginTop=cs.marginTop;if(cs.position==="relative"){n.style.position="relative";n.style.top=cs.top}
      n.__orig=el;n.__icx=1;el.__icx=1;el.replaceWith(n)})}
  function restore(){q("svg.icx").forEach(function(n){if(n.__orig){n.__orig.__icx=0;n.replaceWith(n.__orig)}})}
  function lib(){return root.getAttribute("data-icl")||"ours"}
  function run(){if(busy)return;busy=true;try{restore();var L=lib();if(L==="ours")return;
      if(!(window.__ICL&&window.__ICL[L])){if(!loading[L]){loading[L]=1;var s=document.createElement("script");s.src="../assets/icons/"+L+".js?v=1";s.onload=function(){run()};document.head.appendChild(s)}return}
      swap(L)}finally{busy=false}}
  var tm=0;function later(){clearTimeout(tm);tm=setTimeout(function(){if(lib()!=="ours"&&window.__ICL&&window.__ICL[lib()]&&!busy){busy=true;try{swap(lib())}finally{busy=false}}},80)}
  new MutationObserver(function(){run()}).observe(root,{attributes:true,attributeFilter:["data-icl","data-qd","data-ql","data-th","data-shell","data-lay"]});
  new MutationObserver(function(ms){if(busy)return;for(var i=0;i<ms.length;i++)if(ms[i].addedNodes.length){later();return}}).observe(document.body,{childList:true,subtree:true});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
  window.addEventListener("load",function(){setTimeout(run,300)});
})();
