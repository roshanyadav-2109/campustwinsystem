(function(){
  var D=window.OV,$=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return [].slice.call((r||document).querySelectorAll(s))};
  var calm=matchMedia("(prefers-reduced-motion:reduce)");
  document.documentElement.classList.add("js");

  /* frame */
  var I={Home:'<path d="M3 8.75L10 3.25L17 8.75V17H12.25V12H7.75V17H3V8.75Z"/>',Academics:'<path d="M2.75 3.5H17.25V13H2.75V3.5Z"/><path d="M6.5 13L4.75 16.75M13.5 13L15.25 16.75"/><path d="M6 7.25H11M6 9.75H9"/>',Profile:'<path d="M10 4L2.5 7.75L10 11.5L17.5 7.75L10 4Z"/><path d="M5.5 9.5V13.5C5.5 14.6 7.5 15.75 10 15.75C12.5 15.75 14.5 14.6 14.5 13.5V9.5"/><path d="M17.5 7.75V12.25"/>',Fees:'<path d="M4.5 2.75H15.5V17.25L13.65 16L11.8 17.25L10 16L8.15 17.25L6.35 16L4.5 17.25V2.75Z"/><path d="M7.5 7H12.5M7.5 10H12.5M7.5 13H10"/>',Campus:'<path d="M3 17V7.5L9 4.75V17"/><path d="M9 9.25H17V17"/><path d="M2 17.25H18"/><path d="M5.5 9.5H6.5M5.5 12.5H6.5M12 12H14M12 14.75H14"/>',TALK:'<path d="M3.5 4.5H16.5V13.5H9L5.5 16.5V13.5H3.5V4.5Z"/><path d="M7 8H13"/><path d="M7 10.5H11"/>'};
  $(".rail").innerHTML='<span class="vu" aria-hidden="true">VU</span>'+Object.keys(I).map(function(k){return '<a href="'+(k==="Fees"?"student-fees.html":"#")+'"'+(k==="Home"?' aria-current="page"':"")+'><svg viewBox="0 0 20 20" aria-hidden="true">'+I[k]+"</svg>"+k+"</a>"}).join("");
  $(".pages nav").innerHTML=["Overview","New request","Grievance","Certificates","Announcements","Forms and surveys","Calendar","Who to contact"].map(function(p,i){return '<a href="#"'+(i?"":' aria-current="page"')+">"+p+"</a>"}).join("");
  var menu=$(".menu"),pages=$("#pages");
  function panel(open){pages.hidden=!open;menu.setAttribute("aria-expanded",open)}
  menu.onclick=function(){panel(pages.hidden)};
  document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!pages.hidden){panel(false);menu.focus()}});
  document.addEventListener("click",function(e){if(!pages.hidden&&!e.target.closest("#pages,.menu"))panel(false)});

  /* the day */
  var path=$(".path");
  D.day.forEach(function(c,i){
    var b=document.createElement("button");b.type="button";b.className="stop"+(i<D.now?" past":"")+(c.need?" must":"");b.style.setProperty("--i",i);
    b.setAttribute("aria-label",c.at+", "+c.name+(i===D.now?", now":i<D.now?", over":""));
    b.innerHTML='<span class="pop"><img src="../assets/moods/xl/'+c.mood+'.webp" alt="" draggable="false"></span><span class="tag"><b>'+(i===D.now?"Now":c.at)+"</b>"+c.short+"</span>";
    b.onclick=function(){pick(i,true)};path.appendChild(b)});
  var stops=$$(".stop"),line=$(".ground i");
  function reach(){var s=stops[D.now],w=$(".ground").offsetWidth,g=0,cs=getComputedStyle(path),inner=w-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
    if(getComputedStyle(s).flexShrink==="0"){line.style.setProperty("--to",(s.offsetLeft+s.offsetWidth/2)/w);return}
    var total=stops.length+2.5,at=stops.findIndex(function(x){return x.getAttribute("aria-pressed")==="true"});
    for(var k=0;k<D.now;k++)g+=k===at?3.5:1;g+=(D.now===at?3.5:1)/2;
    line.style.setProperty("--to",(parseFloat(cs.paddingLeft)+g/total*inner)/w)}
  function pick(i,user){var c=D.day[i];
    stops.forEach(function(s,k){s.setAttribute("aria-pressed",k===i)});
    $(".line").textContent=c.line;$(".cls").textContent=c.name;
    $(".meta").innerHTML=[c.room,c.by,c.left||(i<D.now?"Done":"Starts "+c.at)].filter(Boolean).map(function(t){return "<span>"+t+"</span>"}).join("");
    if(user&&!calm.matches){$$(".say>*").forEach(function(e){e.classList.remove("swap");void e.offsetWidth;e.classList.add("swap")});
      if(stops[i].animate)$("img",stops[i]).animate([{transform:"scale(1)"},{transform:"scale(1.12,.84)"},{transform:"scale(.95,1.07)"},{transform:"scale(1)"}],{duration:560,easing:"ease-out"})}
    reach()}
  pick(D.now);path.scrollLeft=stops[D.now].offsetLeft-(path.clientWidth-stops[D.now].offsetWidth)/2;addEventListener("resize",reach);

  /* objects */
  $(".objects").innerHTML=[["Hall ticket","ql-hall-ticket"],["Submit work","act-submit-homework","#work"],["Apply leave","act-apply-leave"],["Fee receipt","ql-fee-receipt"],["Re-evaluation","act-reevaluation"],["Certificates","doc-certificate"]].map(function(o){return '<a href="'+(o[2]||"#")+'"><img src="../assets/art/'+o[1]+'.png" alt="">'+o[0]+"</a>"}).join("");
  $(".slots").innerHTML=[0,1,2,3].map(function(i){return '<i style="--i:'+i+'"></i>'}).join("");

  /* results */
  var sc=D.results.subjects.map(function(s){return s.score}),hi=Math.max.apply(0,sc),lo=Math.min.apply(0,sc);
  $(".cols").innerHTML=D.results.subjects.map(function(s,i){return '<li class="'+(s.score===hi?"hi":s.score===lo?"lo":"")+'" title="'+s.name+'" style="--s:'+s.score+";--i:"+i+'"><b>'+s.score+"</b><i>"+s.short+"</i></li>"}).join("");

  /* assignments: view or submit, nothing else */
  var due=D.assignments.list.map(function(a){return Object.assign({},a)}),dlg=$(".sheet"),file=$("#file"),cur=0;
  function sheets(){$(".sheets").innerHTML=due.map(function(a,i){return '<article class="paper"><h3>'+a.subject+'</h3><p class="t">'+a.title+'</p><p class="s">'+a.state+'</p><div class="a">'+(a.done?"":'<button class="btn" type="button" data-s="'+i+'">Submit</button>')+'<button class="link" type="button" data-v="'+i+'">View</button></div></article>'}).join("");
    var n=due.filter(function(a){return !a.done}).length;$(".work h2").innerHTML=n?'<span class="n">'+n+"</span> due Sunday":"All handed in"}
  sheets();
  function open(k,t,b,act){$(".d-k").textContent=k;$("#dt").textContent=t;$(".d-b").textContent=b;$(".d-a").innerHTML=act||"";dlg.showModal()}
  document.addEventListener("click",function(e){var s=e.target.closest("[data-s]"),v=e.target.closest("[data-v]"),n=e.target.closest("[data-n]"),a;
    if(s){cur=+s.dataset.s;file.value="";file.click()}
    if(v){a=due[+v.dataset.v];open(a.title,a.subject,a.ask,a.done?a.state:'<button class="btn" type="button" data-s="'+v.dataset.v+'">Submit</button>')}
    if(n){a=D.notices[+n.dataset.n];open(a.from+", "+a.date,a.title,a.body)}
    if(e.target===dlg)dlg.close()});
  file.onchange=function(){if(!file.files.length)return;due[cur].done=true;due[cur].state="Submitted";if(dlg.open)dlg.close();sheets()};

  /* notices */
  $(".notes ul").innerHTML=D.notices.map(function(n,i){return '<li><button type="button" data-n="'+i+'">'+(n.person?'<img src="../assets/art/dp-student-male.webp" alt="">':'<span class="orb '+n.orb+'"></span>')+"<span><h3>"+n.title+"</h3><p>"+n.from+(n.tag?'<span class="u">'+n.tag+"</span>":"")+"</p></span><time>"+n.date+"</time></button></li>"}).join("");

  /* shapes rise once, when seen */
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}})},{threshold:.35});
  $$(".att,.need,.res").forEach(function(e){io.observe(e)});
})();
