/* Design workspace: background variant switcher (A/B/C/D), remembered in this browser. */
(function(){
  var opts=[["a","Blue-grey"],["b","Slate"],["c","White page"],["d","Light grey"]];
  function get(){try{return localStorage.getItem("ct-design-v")||"a"}catch(e){return "a"}}
  function set(v){try{localStorage.setItem("ct-design-v",v)}catch(e){} document.documentElement.setAttribute("data-v",v); paint();}
  document.documentElement.setAttribute("data-v",get());
  var box;
  function paint(){ if(!box) return; var cur=get(); Array.prototype.forEach.call(box.querySelectorAll("button"),function(b){var on=b.getAttribute("data-k")===cur; b.style.background=on?"#111":"#fff"; b.style.color=on?"#fff":"#111";}); }
  function mount(){
    box=document.createElement("div");
    box.setAttribute("style","position:fixed;right:16px;bottom:16px;z-index:9999;display:flex;gap:4px;padding:6px;background:#fff;border:1px solid #d5dae0;border-radius:10px;font:500 12px/1 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.08)");
    var l=document.createElement("span"); l.textContent="Background"; l.setAttribute("style","align-self:center;padding:0 6px;color:#5f6368"); box.appendChild(l);
    opts.forEach(function(o){var b=document.createElement("button"); b.type="button"; b.textContent=o[1]; b.setAttribute("data-k",o[0]); b.setAttribute("style","border:1px solid #d5dae0;border-radius:7px;padding:6px 9px;cursor:pointer"); b.onclick=function(){set(o[0])}; box.appendChild(b);});
    document.body.appendChild(box); paint();
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",mount); else mount();
})();
