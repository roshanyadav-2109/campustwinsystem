/* CampusTwin design system behaviour (owner, 23 Dec): friendly tooltips, count-ups, dropdown pills.
   Pairs with ct-system.css. Calm when idle; respects reduced motion. */
(function(){
  var RM=false;try{RM=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
  document.documentElement.classList.add("sy-on");
  function ready(f){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",f);else f()}
  ready(function(){
    /* tooltips: any [data-tip] inside .sy */
    var tip=document.createElement("div");tip.className="sy-tip";tip.setAttribute("role","tooltip");document.body.appendChild(tip);var cur=null;
    function show(el){cur=el;tip.textContent=el.getAttribute("data-tip");var r=el.getBoundingClientRect();tip.classList.add("is-on");var w=tip.offsetWidth,h=tip.offsetHeight;
      var x=Math.min(Math.max(8,r.left+r.width/2-w/2),innerWidth-w-8),y=r.top-h-8;if(y<8)y=r.bottom+8;tip.style.left=x+"px";tip.style.top=y+"px"}
    function hide(){cur=null;tip.classList.remove("is-on")}
    document.addEventListener("mouseover",function(e){var el=e.target.closest&&e.target.closest(".sy [data-tip]");if(el&&el!==cur)show(el);else if(!el&&cur)hide()});
    document.addEventListener("focusin",function(e){var el=e.target.closest&&e.target.closest(".sy [data-tip]");if(el)show(el)});
    document.addEventListener("focusout",hide);addEventListener("scroll",hide,true);
    /* count-ups: .sy-count[data-to] (keeps decimals and suffix from data-suf) */
    document.querySelectorAll(".sy-count[data-to]").forEach(function(n){var to=parseFloat(n.getAttribute("data-to")),d=(n.getAttribute("data-to").split(".")[1]||"").length,suf=n.getAttribute("data-suf")||"";
      if(RM){n.textContent=to.toFixed(d)+suf;return}var t0=0,D=900;function f(t){if(!t0)t0=t;var k=Math.min(1,(t-t0)/D),e=1-Math.pow(1-k,3);n.textContent=(to*e).toFixed(d)+suf;if(k<1)requestAnimationFrame(f)}requestAnimationFrame(f)});
    /* replay entry motion (system page) */
    document.querySelectorAll(".sy-replay").forEach(function(b){b.addEventListener("click",function(){var c=b.closest(".sy-card");if(!c)return;c.querySelectorAll(".sy-rise,.sy-mdot").forEach(function(n){n.style.animation="none";void n.offsetWidth;n.style.animation=""})})});
    /* dropdown pills */
    document.querySelectorAll(".sy-pill").forEach(function(w){var b=w.querySelector(".sy-pill-b"),l=w.querySelector(".sy-pill-l");if(!b||!l)return;
      b.addEventListener("click",function(e){e.stopPropagation();l.hidden=!l.hidden;b.setAttribute("aria-expanded",!l.hidden)});
      l.addEventListener("click",function(e){var li=e.target.closest("li");if(!li)return;[].forEach.call(l.children,function(x){x.setAttribute("aria-selected",x===li)});b.textContent=li.textContent;l.hidden=true;b.setAttribute("aria-expanded","false")});
      document.addEventListener("click",function(e){if(!w.contains(e.target)){l.hidden=true;b.setAttribute("aria-expanded","false")}});
      document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!l.hidden){l.hidden=true;b.setAttribute("aria-expanded","false");b.focus()}})});
  });
})();
