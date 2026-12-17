/* Design workspace: compare the student overview designs (owner, 17 Dec). One floating bar, bottom centre, on
   student-home-ref.html (New A / New B), student-home.html (Previous Mix) and student-home-original.html (Original).
   Choices are kept in localStorage "ct-compare"; on the new page they set html data attributes read by its CSS. */
(function(){
  var K="ct-compare", el=document.currentScript, page=(el&&el.getAttribute("data-page"))||"ref", root=document.documentElement;
  var URL={a:"student-home-ref.html",b:"student-home-ref.html",mix:"student-home.html",orig:"student-home-original.html"};
  var st={d:"a",pal:"light",r:"10",gap:"8",cv:"white",tt:"hi",rc:"line",uc:"1",sw:"b",bt:"ct1",v:"10"};
  try{var s=JSON.parse(localStorage.getItem(K)||"{}");var ver=+s.v||0;if(ver<5){delete s.pal;delete s.r;delete s.cv;delete s.rc;delete s.ac}if(ver<6){delete s.uc}if(ver<8){delete s.tt}if(ver<9){delete s.sw}if(ver<10){delete s.bt}s.v="10";for(var k in s)if(k in st)st[k]=String(s[k])}catch(e){}
  if(page==="ref"){if(st.d!=="a"&&st.d!=="b")st.d="a"}else st.d=page;
  function save(){try{localStorage.setItem(K,JSON.stringify(st))}catch(e){}}
  function apply(){if(page!=="ref")return;root.setAttribute("data-lay",st.d);root.setAttribute("data-pal",st.pal);root.setAttribute("data-r",st.r);root.setAttribute("data-gap",st.gap);root.setAttribute("data-cv",st.cv);root.setAttribute("data-tt",st.tt);root.setAttribute("data-rc",st.rc);root.setAttribute("data-uc",st.uc);root.setAttribute("data-sw",st.sw);root.setAttribute("data-bt",st.bt)}
  save();apply();
  var CSS=".ctcmp{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:9999;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;max-width:calc(100vw - 24px);padding:5px;background:#fff;border:1px solid #d5dae0;border-radius:12px;font:500 12px/1 system-ui,'Segoe UI',sans-serif;color:#1b1d1c;box-shadow:0 4px 16px rgb(16 24 40 / .12);transition:left .2s ease}"+
    "@media (min-width:1024px){html.tw-open .ctcmp{left:calc((100% - var(--tw-w,360px)) / 2)}}@media (prefers-reduced-motion:reduce){.ctcmp{transition:none}}@media print{.ctcmp{display:none}}"+
    ".ctcmp-l{padding:0 4px 0 6px;color:#5f6368}.ctcmp-seg{display:flex;gap:2px;padding:2px;border-radius:8px;background:#f1f3f4}"+
    ".ctcmp-seg button{border:0;border-radius:6px;background:none;padding:6px 9px;font:inherit;color:#3c4043;cursor:pointer;white-space:nowrap}.ctcmp-seg button:hover{background:#e6e8eb}"+
    ".ctcmp-seg button[aria-pressed=true]{background:#111;color:#fff}"+
    ".ctcmp select{height:28px;border:1px solid #d5dae0;border-radius:8px;background:#fff;padding:0 6px;font:inherit;color:#1b1d1c;cursor:pointer}"+
    ".ctcmp :focus-visible{outline:2px solid #0b63ce;outline-offset:1px}";
  function mount(){
    var sty=document.createElement("style");sty.textContent=CSS;document.head.appendChild(sty);
    var bar=document.createElement("div");bar.className="ctcmp";bar.setAttribute("role","group");bar.setAttribute("aria-label","Compare designs");bar.setAttribute("data-nosnippet","true");
    var l=document.createElement("span");l.className="ctcmp-l";l.textContent="Design";bar.appendChild(l);
    var seg=document.createElement("div");seg.className="ctcmp-seg";bar.appendChild(seg);
    [["a","New A"],["b","New B"],["mix","Previous Mix"],["orig","Original"]].forEach(function(o){
      var b=document.createElement("button");b.type="button";b.textContent=o[1];b.setAttribute("data-k",o[0]);
      b.onclick=function(){if(page==="ref"&&(o[0]==="a"||o[0]==="b")){st.d=o[0];save();apply();paint()}else if(o[0]!==st.d){st.d=o[0];save();location.href=URL[o[0]]}};
      seg.appendChild(b)});
    function paint(){Array.prototype.forEach.call(seg.children,function(b){b.setAttribute("aria-pressed",b.getAttribute("data-k")===st.d)})}
    if(page==="ref"){
      [["uc","Updates",[["1","Updates: 1 Time river"],["2","Updates: 2 Stacked deck"],["3","Updates: 3 Calendar"],["4","Updates: 4 Earlier"]]],
       ["sw","Switch",[["b","Switch: B Flip card"],["a","Switch: A Board + stubs"]]],
       ["bt","Buttons",[["ct1","Buttons: CT 1 Pearl"],["ct2","Buttons: CT 2 Ice"],["ct3","Buttons: CT 3 Sand"],["mix","Buttons: Mix"],["sky","Buttons: Sky"],["screen","Buttons: By screen"],["muse","Buttons: Muse"]]],
       ["tt","Card titles",[["hi","Titles: Highlighted"],["plain","Titles: Plain"]]],
       ["gap","Gap",[["8","Gap 8"],["12","Gap 12"],["20","Gap 20"]]],
       ["cv","Background",[["white","White + grey border"],["grey","Soft grey canvas"]]]].forEach(function(g){
        var s=document.createElement("select");s.setAttribute("aria-label",g[1]);s.title=g[1];
        g[2].forEach(function(o){var op=document.createElement("option");op.value=o[0];op.textContent=o[1];s.appendChild(op)});
        s.value=st[g[0]];s.onchange=function(){st[g[0]]=s.value;save();apply()};bar.appendChild(s)});
    }
    document.body.appendChild(bar);paint();
    /* the older direction switcher (Mix page) also sits bottom centre: lift it above this bar */
    Array.prototype.forEach.call(document.body.children,function(n){if(n!==bar&&n.tagName==="DIV"&&/bottom:\s*16px/.test(n.getAttribute("style")||"")&&/^Design/.test(n.textContent||""))n.style.bottom=(bar.offsetHeight+24)+"px"});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount);else mount();
})();
