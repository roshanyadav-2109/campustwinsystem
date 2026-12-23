/* Design workspace: compare the student overview designs (owner, 17 Dec). One floating bar, bottom centre, on
   student-home-ref.html (New A / New B), student-home.html (Previous Mix) and student-home-original.html (Original).
   Choices are kept in localStorage "ct-compare"; on the new page they set html data attributes read by its CSS. */
(function(){
  var THM={th1:["art","sky"],th2:["cr","crimson"],th3:["ch","grey"],th4:["pe","grey"]};var COMBO={"1":["ct3","pearl","sky"],"2":["ct1","sand","sky"],"3":["ct3","dark","sky"],"4":["ct2","pearl","sand"],"5":["ct3","pearl","mint"]};var K="ct-compare", el=document.currentScript, page=(el&&el.getAttribute("data-page"))||"ref", root=document.documentElement;var PG=page==="res"||page==="st"||page==="at"||page==="sys";
  var URL={a:"student-home-ref.html",b:"student-home-ref.html",c:"student-home-ref.html",mix:"student-home.html",orig:"student-home-original.html"};
  var st={d:"a",pal:"light",r:"10",gap:"8",cv:"grey",tt:"hi",rc:"line",uc:"1",sw:"b",bt:"sky0",combo:"3",qd:"art",tm:"t6",tk:"dark",qf:"",rd:"r0",rc2:"c0",tmr:"blocks",pl:"straight",od:"o1",tc:"sky",th:"th1",sh:"match",as:"as1",icl:"ours",v:"35",es:"off",dp:"real",sp:"off",al:"regular"};
  try{var s=JSON.parse(localStorage.getItem(K)||"{}");var ver=+s.v||0;if(ver<5){delete s.pal;delete s.r;delete s.cv;delete s.rc;delete s.ac}if(ver<6){delete s.uc}if(ver<8){delete s.tt}if(ver<9){delete s.sw}if(ver<11){delete s.bt}if(ver<12){delete s.combo;s.bt="ct3"}if(ver<15){delete s.qd}if(ver<17){delete s.tm}if(ver<18){delete s.tt}if(ver<19){delete s.rc2}if(ver<20){delete s.rd}if(ver<21){delete s.tt}if(ver<22){delete s.qd;delete s.tc;delete s.th;s.qf="1"}if(ver<24){delete s.sh}if(ver<25){delete s.cv}if(ver<28){delete s.bt}if(ver<30){delete s.qd;s.qf="1"}if(ver<33){delete s.bt}if(ver<34){delete s.qd;s.qf="1"}if(ver<35){delete s.al}if(s.al==="standard")s.al="regular";s.v="35";for(var k in s)if(k in st)st[k]=String(s[k])}catch(e){}
  if(page==="ref"){if(st.d!=="a"&&st.d!=="b"&&st.d!=="c")st.d="a"}else if(page!=="res"&&page!=="st"&&page!=="at"&&page!=="sys")st.d=page;
  function save(){try{localStorage.setItem(K,JSON.stringify(st))}catch(e){}}
  function apply(){if(page!=="ref"&&page!=="res"&&page!=="st"&&page!=="at")return;root.setAttribute("data-lay",st.d);root.setAttribute("data-pal",st.pal);root.setAttribute("data-r",st.r);root.setAttribute("data-gap",st.gap);root.setAttribute("data-cv",st.cv);root.setAttribute("data-tt",st.tt);root.setAttribute("data-rc",st.rc);root.setAttribute("data-uc",st.uc);root.setAttribute("data-sw",st.sw);root.setAttribute("data-bt",st.bt);var cb=COMBO[st.combo]||COMBO["1"];root.setAttribute("data-combo",st.combo);root.setAttribute("data-ql",st.qf==="1"?"dark":cb[1]);root.setAttribute("data-idc",cb[2]);root.setAttribute("data-qd",st.qd);root.setAttribute("data-tm",st.tm);root.setAttribute("data-tk",st.tk);root.setAttribute("data-rd",st.rd);root.setAttribute("data-rc2",st.rc2);root.setAttribute("data-tmr",st.tmr);root.setAttribute("data-pl",st.pl);root.setAttribute("data-od",st.od);root.setAttribute("data-tc",st.tc);root.setAttribute("data-th",st.th);root.setAttribute("data-as",st.as);root.setAttribute("data-icl",st.icl);root.setAttribute("data-es",st.es);root.setAttribute("data-dp",st.dp);root.setAttribute("data-sp",QS.get("sp")||st.sp);root.setAttribute("data-al",st.al);root.setAttribute("data-shell",st.sh==="match"?({th1:"graphite",th2:"wine",th3:"black",th4:"light"}[st.th]||"black"):st.sh)}
  var QS=new URLSearchParams(location.search),EMBED=QS.get("embed")==="1";if(EMBED)root.classList.add("ct-embed");
  save();apply();
  var CSS=".ctcmp{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:9999;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;max-width:calc(100vw - 24px);padding:5px;background:#fff;border:1px solid #d5dae0;border-radius:12px;font:500 12px/1 system-ui,'Segoe UI',sans-serif;color:#1b1d1c;box-shadow:0 4px 16px rgb(16 24 40 / .12);transition:left .2s ease}"+
    "@media (min-width:1024px){html.tw-open .ctcmp{left:calc((100% - var(--tw-w,360px)) / 2)}}@media (prefers-reduced-motion:reduce){.ctcmp{transition:none}}@media print{.ctcmp{display:none}}"+
    ".ctcmp-l{padding:0 4px 0 6px;color:#5f6368}.ctcmp-seg{display:flex;gap:2px;padding:2px;border-radius:8px;background:#f1f3f4}"+
    ".ctcmp-seg button{border:0;border-radius:6px;background:none;padding:6px 9px;font:inherit;color:#3c4043;cursor:pointer;white-space:nowrap}.ctcmp-seg button:hover{background:#e6e8eb}"+
    ".ctcmp-seg button[aria-pressed=true]{background:#111;color:#fff}"+
    ".ctcmp-opt{height:32px;padding:0 12px;border:1px solid #d5dae0;border-radius:8px;background:#fff;font:inherit;color:#1b1d1c;cursor:pointer}.ctcmp-opt:hover{background:#f1f3f4}"+
    ".ctcmp-p{position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);display:grid;grid-template-columns:repeat(2,minmax(180px,1fr));gap:10px 12px;width:max-content;max-width:calc(100vw - 24px);padding:12px;background:#fff;border:1px solid #d5dae0;border-radius:12px;box-shadow:0 8px 28px rgb(16 24 40 / .18)}.ctcmp-p[hidden]{display:none}"+
    ".ctcmp-f{display:flex;flex-direction:column;gap:4px;font-size:11px;color:#5f6368}.ctcmp-f select{width:100%}"+
    ".ctcmp select{height:28px;border:1px solid #d5dae0;border-radius:8px;background:#fff;padding:0 6px;font:inherit;color:#1b1d1c;cursor:pointer}"+
    ".ctcmp :focus-visible{outline:2px solid #0b63ce;outline-offset:1px}.ctcmp .ctcmp-p{max-height:calc(100vh - 96px);overflow-y:auto}";
  function mount(){
    var sty=document.createElement("style");sty.textContent=CSS;document.head.appendChild(sty);
    var bar=document.createElement("div");bar.className="ctcmp";bar.setAttribute("role","group");bar.setAttribute("aria-label","Compare designs");bar.setAttribute("data-nosnippet","true");
    var l=document.createElement("span");l.className="ctcmp-l";l.textContent=PG?"Page":"Design";bar.appendChild(l);
    var seg=document.createElement("div");seg.className="ctcmp-seg";bar.appendChild(seg);
    (PG?[["ov","Overview"],["res","Results"],["at","Attendance"],["st","States"],["sys","System"]]:[["a","New A"],["b","New B"],["c","New C"],["mix","Previous Mix"],["orig","Original"],["at","Attendance"],["st","States"],["sys","System"]]).forEach(function(o){
      var b=document.createElement("button");b.type="button";b.textContent=o[1];b.setAttribute("data-k",o[0]);
      b.onclick=function(){if(PG){var U={ov:"student-home-ref.html",res:"student-results.html",at:"student-attendance.html",st:"student-states.html",sys:"system.html"};if(o[0]!==page)location.href=U[o[0]];return}if(o[0]==="sys"){location.href="system.html";return}if(o[0]==="st"){location.href="student-states.html";return}if(o[0]==="at"){location.href="student-attendance.html";return}if(page==="ref"&&(o[0]==="a"||o[0]==="b"||o[0]==="c")){st.d=o[0];save();apply();paint()}else if(o[0]!==st.d){st.d=o[0];save();location.href=URL[o[0]]}};
      seg.appendChild(b)});
    function paint(){Array.prototype.forEach.call(seg.children,function(b){b.setAttribute("aria-pressed",PG?b.getAttribute("data-k")===page:b.getAttribute("data-k")===st.d)})}
    if(page==="ref"||page==="res"||page==="st"||page==="at"){
      var opt=document.createElement("button");opt.type="button";opt.className="ctcmp-opt";opt.setAttribute("aria-expanded","false");opt.setAttribute("aria-controls","ctcmp-p");opt.textContent="Options \u25b4";bar.appendChild(opt);
      var pan=document.createElement("div");pan.className="ctcmp-p";pan.id="ctcmp-p";pan.hidden=true;bar.appendChild(pan);
      opt.onclick=function(){var o=pan.hidden;pan.hidden=!o;opt.setAttribute("aria-expanded",o);opt.textContent=o?"Options \u25be":"Options \u25b4"};
      document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!pan.hidden){pan.hidden=true;opt.setAttribute("aria-expanded","false");opt.textContent="Options \u25b4";opt.focus()}});
      document.addEventListener("click",function(e){if(!pan.hidden&&!bar.contains(e.target)){pan.hidden=true;opt.setAttribute("aria-expanded","false");opt.textContent="Options \u25b4"}});
      [["tm","Timetable",[["t6","Timetable: T6 Energy path"],["t2","Timetable: T2 Hour column"],["t1","Timetable: T1 Path"],["t3","Timetable: T3 Cards row"],["t4","Timetable: T4 Day dial"],["t5","Timetable: T5 Calendly"],["ribbon","Timetable: Now + ribbon"],["old","Timetable: Old"]]],
       ["uc","Updates",[["1","Updates: 1 Time river"],["2","Updates: 2 Stacked deck"],["3","Updates: 3 Calendar"],["4","Updates: 4 Earlier"]]],
       ["pl","Path layout",[["straight","Path layout: Straight"],["snake","Path layout: Snake"]]],
       ["rd","Road",[["r0","Road: Track"],["r1","Road: R1 Clay tube"],["r2","Road: R2 Sunrise to sunset"],["r3","Road: R3 Stepping stones"],["r4","Road: R4 Candy ribbon"]]],
       ["rc2","Road colour",[["c0","Road colour: C0 Silver"],["c1","Road colour: C1 Neutral clay"],["c2","Road colour: C2 Warm only"],["c3","Road colour: C3 Ink"]]],
       ["tmr","Timer",[["blocks","Timer: Blocks"],["ring","Timer: Ring"]]],
       ["tk","Tickets",[["dark","Tickets: Dark"],["cream","Tickets: Cream"]]],
       ["sw","Switch",[["b","Switch: B Flip card"],["a","Switch: A Board + stubs"]]],
       ["combo","Combo",[["3","Combo 3: Sand / Dark / Sky"],["1","Combo 1: Sand / Pearl / Sky"],["2","Combo 2: Pearl / Sand / Sky"],["4","Combo 4: Ice / Pearl / Sand"],["5","Combo 5: Sand / Pearl / Mint"]]],
       ["al","Layout",[["regular","Layout: Regular grid"],["bento","Layout: Bento"]]],
       ["sp","State preview",[["off","State preview: Off"],["ontrack","State: All on track"],["classes","State: No classes today"],["holiday","State: Holiday"],["notices","State: No notices"],["assignments","State: Nothing due"],["attendance","State: No attendance yet"],["results","State: Results not published"],["offline","State: Offline banner"],["loading","State: Loading"]]],
       ["dp","Profile photos",[["real","Profile photos: Real"],["def","Profile photos: Default"]]],
       ["es","Empty states",[["off","Empty states: Hide"],["on","Empty states: Preview"]]],
       ["icl","Icons",[["ours","Icons: Ours"],["phd","Icons: Phosphor Duotone"],["phf","Icons: Phosphor Fill"],["tb","Icons: Tabler"],["io","Icons: Iconoir"],["ri","Icons: Remix (fill)"],["hg","Icons: Hugeicons"],["ms","Icons: Material Symbols Rounded"],["fl","Icons: Fluent UI"],["f7","Icons: iOS style (Framework7)"]]],
       ["as","Assignments",[["as1","Assignments: Blocks"],["as2","Assignments: Split bar"],["as3","Assignments: Tiles"],["rings","Assignments: Rings"]]],
       ["sh","Shell",[["match","Shell: Match theme"],["light","Shell: Light"],["graphite","Shell: Graphite"],["black","Shell: Black"],["slate","Shell: Slate"],["navy","Shell: Navy"]]],
       ["th","Theme",[["th1","Theme: Neutral + Blue"],["th2","Theme: Crimson brand"],["th3","Theme: Neutral + Charcoal"],["th4","Theme: All neutral"]]],
       ["qd","Quick links",[["art","Quick links: Illustrated cards"],["ab","Quick links: App blue"],["ti","Quick links: Tiles"],["ch","Quick links: Charcoal"],["pe","Quick links: Pearl"],["cr","Quick links: 9 Crimson"],["sf","Quick links: 1 Salesforce blue"],["zo","Quick links: 2 Royal blue"],["co","Quick links: 3 Cobalt"],["oc","Quick links: 4 Ocean"],["sg","Quick links: 5 Sea green"],["ed","Quick links: 6 Emerald deep"],["cd","Quick links: 7 Coral deep"],["bo","Quick links: 8 Burnt orange"],["rp","Quick links: 10 Ruby pink"],["tb","Quick links: 11 Teal blue"],["st","Quick links: 12 Steel blue"]]],
       ["bt","Buttons",[["sky0","Buttons: Original sky"],["bt8","Buttons: BT8 Faded"],["bt7","Buttons: BT7 Muse + grey"],["bt6","Buttons: BT6 Apple"],["bt1","Buttons: BT1 Sky glossy"],["bt2","Buttons: BT2 Muse aurora"],["bt3","Buttons: BT3 Liquid glass"],["bt4","Buttons: BT4 Pearl"],["bt5","Buttons: BT5 Champagne"],["ct3","Buttons: Sand"],["ps","Buttons: Graphite"]]],
       ["tt","Card titles",[["hi","Titles: Highlighted"],["plain","Titles: Plain"]]],
       ["tc","Title colour",[["sky","Title colour: Sky"],["sand","Title colour: Sand"],["grey","Title colour: Grey"],["mint","Title colour: Mint"],["crimson","Title colour: Crimson"]]],
       ["gap","Gap",[["8","Gap 8"],["12","Gap 12"],["20","Gap 20"]]],
       ["cv","Background",[["white","White + grey border"],["grey","Light grey canvas (reference)"]]]].filter(function(g){return page==="ref"||(page==="at"?["al","th","sh","icl","cv","tt","tc","bt","es","dp","sp"]:page==="res"?["th","sh","icl","cv","tt","tc","bt","es","dp","sp"]:["th","sh","icl","cv","tt","tc","bt","dp"]).indexOf(g[0])>=0}).forEach(function(g){
        var s=document.createElement("select");s.setAttribute("aria-label",g[1]);s.setAttribute("data-k",g[0]);s.title=g[1];
        g[2].forEach(function(o){var op=document.createElement("option");op.value=o[0];op.textContent=o[1];s.appendChild(op)});
        s.value=st[g[0]];s.onchange=function(){st[g[0]]=s.value;if(g[0]==="qd")st.qf="1";if(g[0]==="th"){var T=THM[s.value];st.qd=T[0];st.tc=T[1];st.qf="1";["qd","tc"].forEach(function(k){var x=bar.querySelector('select[data-k="'+k+'"]');if(x)x.value=st[k]})}if(g[0]==="combo"){st.qf="";st.bt=COMBO[s.value][0];var bs=bar.querySelector('select[data-k="bt"]');if(bs)bs.value=st.bt}save();apply()};var lb=document.createElement("label");lb.className="ctcmp-f";var t=document.createElement("span");t.textContent=g[1];lb.appendChild(t);lb.appendChild(s);pan.appendChild(lb)});
    }
    document.body.appendChild(bar);paint();
    /* the older direction switcher (Mix page) also sits bottom centre: lift it above this bar */
    Array.prototype.forEach.call(document.body.children,function(n){if(n!==bar&&n.tagName==="DIV"&&/bottom:\s*16px/.test(n.getAttribute("style")||"")&&/^Design/.test(n.textContent||""))n.style.bottom=(bar.offsetHeight+24)+"px"});
  }
  if(!EMBED){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount);else mount();}
})();
