/* Design workspace: content direction switcher (5 Mix = default, 1 Studio, 2 Console, 3 Bold, 4 Flat), remembered in this browser. */
(function(){
  var opts=[["5","Mix"],["1","Mercury"],["2","Console"],["3","Bold"],["4","Flat"]];
  var KEY="ct-design-dir";
  function ok(v){for(var i=0;i<opts.length;i++){if(opts[i][0]===v)return true}return false}
  function get(){var v;try{v=localStorage.getItem(KEY)}catch(e){} return ok(v)?v:"5"}
  function set(v){try{localStorage.setItem(KEY,v)}catch(e){} document.documentElement.setAttribute("data-v",v); paint();}
  document.documentElement.setAttribute("data-v",get());
  var box;
  function paint(){ if(!box) return; var cur=get(); Array.prototype.forEach.call(box.querySelectorAll("button"),function(b){var on=b.getAttribute("data-k")===cur; b.style.background=on?"#111":"#fff"; b.style.color=on?"#fff":"#111"; b.style.borderColor=on?"#111":"#d5dae0";}); }
  function mount(){
    box=document.createElement("div");
    box.setAttribute("style","position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:9999;display:flex;gap:4px;padding:6px;background:#fff;border:1px solid #d5dae0;border-radius:10px;font:500 12px/1 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.08)");
    var l=document.createElement("span"); l.textContent="Design"; l.setAttribute("style","align-self:center;padding:0 6px;color:#5f6368"); box.appendChild(l);
    opts.forEach(function(o){var b=document.createElement("button"); b.type="button"; b.textContent=o[0]+" "+o[1]; b.setAttribute("data-k",o[0]); b.setAttribute("style","border:1px solid #d5dae0;border-radius:7px;padding:6px 10px;cursor:pointer"); b.onclick=function(){set(o[0])}; box.appendChild(b);});
    document.body.appendChild(box); paint();
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",mount); else mount();
})();
