(function(){
  var D=window.OV,$=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return [].slice.call((r||document).querySelectorAll(s))};
  var calm=matchMedia("(prefers-reduced-motion:reduce)"),MOOD="../assets/moods/",ART="../assets/art/";
  var MON=["January","February","March","April","May","June","July","August","September","October","November","December"],DAY=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  function parse(k){var p=k.split("-");return new Date(+p[0],p[1]-1,+p[2])}
  function short(k){var d=parse(k);return d.getDate()+" "+MON[d.getMonth()].slice(0,3)}

  /* frame */
  /* icons: Phosphor (MIT), one weight, saved in assets/icons/phosphor; fill marks the selected area */
  function ph(n,w){return '<svg class="ph" viewBox="0 0 256 256" aria-hidden="true"><use href="../assets/icons/phosphor/'+(w||"bold")+".svg#"+n+'"/></svg>'}
  var I={Home:"house",Academics:"chalkboard",Profile:"graduation-cap",Fees:"receipt",Campus:"buildings",TALK:"chat-text"};
  $(".rail").innerHTML='<span class="vu" aria-hidden="true">VU</span>'+Object.keys(I).map(function(k){return '<a href="'+(k==="Fees"?"student-fees.html":"#")+'"'+(k==="Home"?' aria-current="page"':"")+'>'+ph(I[k],k==="Home"?"fill":"")+k+"</a>"}).join("");
  $(".side nav").innerHTML=["Overview","New request","Grievance","Certificates","Announcements","Forms and surveys","Calendar","Who to contact"].map(function(p,i){return '<a href="#"'+(i?"":' aria-current="page"')+">"+p+"</a>"}).join("");
  var menu=$(".menu"),side=$(".side");
  function drawer(o){side.classList.toggle("open",o);menu.setAttribute("aria-expanded",o)}

  /* one side panel */
  var pan=$(".panel"),pb=$(".pb"),from=null;
  function panel(html,sel){if(pan.hidden)from=document.activeElement;pb.innerHTML=html;pan.hidden=false;pan.scrollTop=0;$$(".sel").forEach(function(e){e.classList.remove("sel")});chosen=sel||"";if(sel){var s=$(sel);if(s)s.classList.add("sel")}pan.focus({preventScroll:true})}
  function shut(){if(pan.hidden)return;pan.hidden=true;chosen="";$$(".sel").forEach(function(e){e.classList.remove("sel")});if(from&&document.contains(from))from.focus({preventScroll:true})}
  var chosen="";
  function facts(o){return '<dl class="facts">'+o.map(function(x){return "<dt>"+x[0]+"</dt><dd>"+x[1]+"</dd>"}).join("")+"</dl>"}

  /* timetable */
  function key(d){return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2)}
  var today=new Date(D.today.y,D.today.m-1,D.today.d),first=new Date(2026,11,1),last=new Date(2027,0,31),T=key(today);
  var classes=D.day.filter(function(c){return c.short!=="Lunch"});
  function full(s){return classes.find(function(c){return c.short===s}).name}
  function info(d){var k=key(d),w=d.getDay(),s=D.special[k];
    if(s)return {free:s};
    if(w===0||w===6)return {free:{title:"No classes",note:k==="2026-12-20"?"3 assignments due by 11:59 pm":"Weekend",art:k==="2026-12-20"?"act-submit-homework":"state-no-classes"}};
    if(d>new Date(2027,0,4))return {free:{title:"End-semester exams",note:"No classes",art:"ql-exam-timetable"}};
    var m=D.month[k]||{},past=d<today,miss=(m.missed||[]).slice(),off=(m.leave||[]).slice();
    var list=D.day.map(function(c,i){if(k===T||c.short==="Lunch")return Object.assign({},c);var x=classes[((i>4?i-1:i)+w*3)%8];return {at:c.at,mood:c.mood,short:x.short,name:x.name,room:x.room,by:x.by}});
    list.forEach(function(c,i){if(k===T)c.st=i<D.now?"here":i===D.now?"now":"";else if(!past)c.st="";else{var a=miss.indexOf(c.short),b=off.indexOf(c.short);if(a>-1){c.st="miss";miss.splice(a,1)}else if(b>-1){c.st="off";off.splice(b,1)}else c.st="here"}});
    return {list:list,past:past,m:m}}

  var shown=new Date(2026,11,1),sel=today,mark={};D.agenda.forEach(function(a){mark[a.date]=a.tone});
  function calendar(){var y=shown.getFullYear(),m=shown.getMonth(),n=new Date(y,m+1,0).getDate(),pad=(shown.getDay()+6)%7,h=["M","T","W","T","F","S","S"].map(function(x){return '<span aria-hidden="true">'+x+"</span>"}).join("");
    for(var i=0;i<pad;i++)h+="<i></i>";
    for(var d=1;d<=n;d++){var x=new Date(y,m,d),k=key(x),f=info(x),t=f.list&&f.past?f.m.missed?"orange":f.m.leave?"off":"":"";
      var lab=DAY[x.getDay()]+" "+d+" "+MON[m]+(f.list&&f.past?f.m.missed?", missed "+f.m.missed.map(full).join(" and "):f.m.leave?", on leave for 2 classes":", all classes attended":"")+(D.special[k]?", "+D.special[k].title:"")+(k==="2026-12-20"?", 3 assignments due":"");
      h+='<button type="button" data-d="'+k+'" aria-label="'+lab+'" title="'+lab+'" aria-pressed="'+(k===key(sel))+'"'+(k===T?' aria-current="date"':"")+">"+d+(t?'<u class="t-'+t+'"></u>':mark[k]?'<u class="ev t-'+mark[k]+'"></u>':"")+"</button>"}
    $(".cal").innerHTML=h;$(".cal-h h2").textContent=MON[m]+" "+y;$('[data-mon="-1"]').disabled=m===11;$('[data-mon="1"]').disabled=m===0}

  var cur,path=$(".path"),box=$(".info");
  function say(st,name,lines,done){box.innerHTML=(st?"<p>"+st+"</p>":"")+"<h3>"+name+"</h3>"+lines.filter(Boolean).map(function(l){return "<p>"+l+"</p>"}).join("")+(done?'<p class="left"><i style="--v:'+done+'" aria-hidden="true"></i>'+D.day[D.now].left+"</p>":"")}
  /* the soft disc rises behind the class you are looking at */
  var day=$(".day");
  function light(i){var s=$$(".stop")[i]||$(".free img");day.style.setProperty("--x",(s?s.getBoundingClientRect().left+s.offsetWidth/2-day.getBoundingClientRect().left:day.offsetWidth*.7)+"px")}
  addEventListener("resize",function(){var s=$('.stop[aria-pressed="true"]');light(s?+s.dataset.i:3)});
  function pick(i){light(i);var c=cur.list[i];$$(".stop").forEach(function(s,k){s.setAttribute("aria-pressed",k===i)});
    say(c.st==="now"?"":{here:c.short==="Lunch"?"Lunch":"Attended",miss:"Missed",off:"On leave"}[c.st]||"Starts "+c.at,c.name,[c.room,c.by],c.st==="now"?18:0)}
  function long(d){return DAY[d.getDay()]+" "+d.getDate()+" "+MON[d.getMonth()]}
  function open(d){sel=d;cur=info(d);var k=key(d);
    if(d.getMonth()!==shown.getMonth()){shown=new Date(d.getFullYear(),d.getMonth(),1);calendar()}
    $$(".cal button").forEach(function(b){b.setAttribute("aria-pressed",b.dataset.d===k)});
    $(".date").textContent=DAY[d.getDay()]+" "+d.getDate()+" "+MON[d.getMonth()];
    $(".back").hidden=k===T;$('[data-step="-1"]').disabled=d<=first;$('[data-step="1"]').disabled=d>=last;
    path.classList.remove("go");void path.offsetWidth;
    if(cur.free){path.innerHTML='<div class="free"><img src="'+ART+cur.free.art+'.png" alt=""></div>';say(long(d),cur.free.title,[cur.free.note])}
    else{path.innerHTML=cur.list.map(function(c,i){return '<button type="button" class="stop '+c.st+'" data-i="'+i+'" style="--i:'+i+'" aria-pressed="false" aria-label="'+c.at+", "+c.name+({here:", attended",miss:", missed",off:", on leave",now:", now"}[c.st]||"")+'"><span class="pop"><img src="'+MOOD+(c.st==="now"?"xl/":"")+c.mood+'.webp" alt="" draggable="false"></span><span class="seg"></span><span class="tag"><b>'+c.at+"</b><span>"+(c.short==="Communication"?"Comm.":c.short)+"</span></span></button>"}).join("");
      if(k===T)pick(D.now);
      else if(cur.past){var a=cur.m.missed||[],l=cur.m.leave||[],n=8-a.length-l.length;say(long(d),n+" of 8 attended",a.length?a.map(function(s){return "Missed "+full(s)}):l.length?l.map(function(s){return "On leave for "+full(s)}):[])}
      else say(long(d),"8 classes",["First at 9:00"]);
      var now=$(".stop.now");path.scrollLeft=now?now.offsetLeft-path.offsetLeft-(path.clientWidth-now.offsetWidth)/2:0}
    if(!$('.stop[aria-pressed="true"]'))light(3);path.classList.add("go")}
  calendar();open(today);

  function events(l){return l.map(function(a){return '<li><button type="button" data-d="'+a.date+'"><span class="leaf" aria-label="'+a.when+'"><b>'+parse(a.date).getDate()+"</b><small>"+MON[parse(a.date).getMonth()].slice(0,3)+"</small></span>"+a.title+(a.tag==="Exam"?"<em>"+Math.round((parse(a.date)-today)/864e5)+" days</em>":"")+"</button></li>"}).join("")}
  function letters(l){return l.map(function(n){var i=D.notices.indexOf(n);return '<li><button type="button" data-n="'+i+'">'+'<span class="pic">'+(n.person?'<img src="'+ART+'dp-student-male.webp" alt="">':'<span class="orb o-'+n.orb+'"></span>')+(n.tag?ph("warning-circle","fill")+'<span class="sr">'+n.tag+"</span>":"")+'</span><span><b>'+n.title+'</b><span class="m">'+n.from+"</span></span></button></li>"}).join("")}
  /* work that is due is already under Assignments, so it is not repeated here */
  $(".agenda").innerHTML=events(D.agenda.filter(function(a){return a.tag!=="Assignments"}).slice(0,3));$(".msgs").innerHTML=letters(D.notices.slice(0,2));
  function agenda(){panel('<p class="k"></p><h2 id="pt">Agenda</h2><ul class="agenda">'+events(D.agenda)+"</ul>")}
  function inbox(){panel('<p class="k"></p><h2 id="pt">Messages</h2><ul class="msgs">'+letters(D.notices)+"</ul>")}
  function me(){var s=D.student;panel('<p class="k">Student</p><h2 id="pt">'+s.name+"</h2>"+facts([["Class",s.group],["Roll",s.roll],["Semester",s.semester],["Session",s.session]])+'<div class="ft"><a class="btn two" href="student-details.html">Personal details</a></div>')}
  function notice(i){var a=D.notices[i];panel('<p class="k">'+a.from+'</p><h2 id="pt">'+a.title+"</h2>"+facts([["Shared",a.date]].concat(a.tag?[["Priority",'<em class="u">'+a.tag+"</em>"]]:[]))+'<p class="bd">'+a.body+"</p>"+(D.notices[i+1]?'<div class="ft"><button class="btn two" type="button" data-n="'+(i+1)+'">Next message</button></div>':""))}

  /* attendance */
  function pct(s){return Math.floor(s.present/s.total*100)}
  var subs=D.attendance.subjects.slice().sort(function(a,b){return pct(a)-pct(b)});

  function attendance(){panel('<p class="k">Semester 7</p><h2 id="pt">Attendance</h2>'+facts([["Present","225 of 256, 88%"],["Absent","29"],["Leave","2"],["Minimum","75%"]])+'<p class="warn">'+ph("warning-circle")+'<span>Attend the next 4 Project classes. The first is today at 1:20.</span></p><ul class="meter">'+subs.map(function(s){var p=pct(s);return '<li style="--v:'+p+";--b:var(--"+(p<75?"orange-bright":"green-bright")+')"><span>'+full(s.short)+"</span><span>"+s.present+" of "+s.total+" <b>"+p+"%</b></span><i></i></li>"}).join("")+"</ul>")}

  /* results: the semester menu and the chart are the same control */
  var sem=7,ss=$("#sem"),tr=$(".trend"),N=D.trend.length;
  ss.innerHTML=D.trend.map(function(v,i){return "<option value="+(i+1)+">Semester "+(i+1)+"</option>"}).reverse().join("");
  tr.innerHTML=D.trend.map(function(v,i){return '<button type="button" data-sem="'+(i+1)+'" aria-label="Semester '+(i+1)+", SGPA "+v.toFixed(1)+'">Sem '+(i+1)+"</button>"}).join("")+'<svg aria-hidden="true"></svg>';
  function draw(){var W=tr.clientWidth,H=tr.clientHeight,c=W/N,P=D.trend.map(function(v,i){return [c*(i+.5),H-44-(v-7)/.9*(H-76)]});
    var best=D.trend.indexOf(Math.max.apply(0,D.trend));
    $("svg",tr).innerHTML='<path d="M'+P.map(function(p){return p.join(" ")}).join("L")+'"/>'+P.map(function(p,i){var on=i===sem-1,k=i===0||i===best,z=on?6:4.5;return '<rect class="p'+(i+1)+(on?" me":k?" k":"")+'" x="'+(p[0]-z)+'" y="'+(p[1]-z)+'" width="'+z*2+'" height="'+z*2+'"/><text class="p'+(i+1)+(k&&!on?" k":"")+'" x="'+p[0]+'" y="'+(p[1]-14)+'">'+D.trend[i].toFixed(1)+"</text>"}).join("");
    $$("[data-sem]").forEach(function(b,i){b.classList.toggle("show",i===0||i===best||i===sem-1)})}
  function semester(n){sem=+n;ss.value=sem;$(".sg").textContent=D.trend[sem-1].toFixed(1);
    $$("[data-sem]").forEach(function(b){b.setAttribute("aria-pressed",+b.dataset.sem===sem)});draw()}
  semester(7);new ResizeObserver(draw).observe(tr);ss.onchange=function(){semester(ss.value)};
  function results(){var x=D.semesters[sem-1];panel('<p class="k">Semester '+sem+'</p><h2 id="pt">Results</h2>'+facts([["SGPA",D.trend[sem-1].toFixed(1)],["Grade",x[0]],["Average",x[1]+"%"]])+(sem===7?'<ul class="meter">'+D.results.subjects.slice().sort(function(a,b){return b.score-a.score}).map(function(s){return '<li style="--v:'+s.score+'"><span>'+s.name+"</span><b>"+s.score+"%</b><i></i></li>"}).join("")+"</ul>":"")+'<div class="ft" style="margin-top:18px"><a class="btn two" href="student-results.html">Open results</a></div>')}

  /* assignments: view or submit, nothing else */
  var G={"Not started":["idle","circle"],"Draft saved":["you","circle-half"],Submitted:["sent","arrow-circle-up"],Graded:["done","check-circle"],Missed:["fail","x-circle"],"Not sent":["fail","warning-circle"],Sending:["sent","circle-notch"],"Waiting for approval":["sent","clock"]};
  function sign(w,q){return '<span class="st k-'+G[w][0]+(w==="Sending"?" spin":"")+'">'+ph(G[w][1])+(q?'<span class="sr">'+w+"</span>":w)+"</span>"}
  /* buttons: rest, sending, done, failed */
  var ICO={up:"upload-simple",ok:"check",go:"circle-notch",no:"arrow-clockwise"};
  function face(p,label,done){return p==="go"?["is-go",ICO.go,"Sending"]:p==="ok"?["is-ok",ICO.ok,done||"Submitted"]:p==="no"?["is-no",ICO.no,"Try again"]:["","",label]}
  function button(p,label,cls,attr,ico,done){var x=face(p,label,done),i=x[1]||ico||"";return '<button class="btn '+cls+" "+x[0]+'" '+attr+(p==="go"?' aria-busy="true"':"")+">"+(i?ph(i):"")+"<span>"+x[2]+"</span></button>"}
  var W=D.work.map(function(a,i){return Object.assign({id:i},a)}),ORDER=["Draft saved","Not started","Submitted","Graded","Missed"],sort="due",dir=-1,all=false,file=$("#file"),at=0,fs=$("#fs"),fj=$("#fj");
  function todo(a){return a.status==="Not started"||a.status==="Draft saved"}
  function stat(a,q){return sign(a.phase==="go"?"Sending":a.phase==="no"?"Not sent":a.status,q)}
  fj.innerHTML+=W.map(function(a){return a.subject}).filter(function(s,i,l){return l.indexOf(s)===i}).map(function(s){return "<option>"+s+"</option>"}).join("");
  function list(){var v={subject:function(a){return a.subject},title:function(a){return a.title},due:function(a){return a.due},status:function(a){return ORDER.indexOf(a.status)},mark:function(a){return a.mark||0}}[sort];
    var r=W.filter(function(a){return (!fs.value||(fs.value==="todo"?todo(a)||a.phase:a.status===fs.value))&&(!fj.value||a.subject===fj.value)}).sort(function(a,b){var x=v(a),y=v(b);return (x>y?1:x<y?-1:0)*dir||a.id-b.id});
    var n=W.filter(todo).length,simple=fs.value==="todo"&&!fj.value;$(".wh").innerHTML="Assignments<span"+(n?">"+n+" due Sunday":' class="all">All handed in')+"</span>";$(".list").classList.toggle("simple",simple);$(".fj").hidden=fs.value==="todo"&&!fj.value;
    var cols=[["subject","Subject"],["title","Work"],["due","Due"],["status","Status"],["mark","Marks"]],vis=all?r:r.slice(0,7);
    $(".list").innerHTML=(simple?"":'<div class="row h" role="row">'+cols.map(function(c){return '<span role="columnheader"'+(c[0]===sort?' aria-sort="'+(dir>0?"ascending":"descending")+'"':"")+'><button type="button" data-sort="'+c[0]+'"'+(c[0]===sort?' aria-sort="'+(dir>0?"ascending":"descending")+'"':"")+">"+c[1]+"</button></span>"}).join("")+'<span class="sr" role="columnheader">Action</span></div>')+
      vis.map(function(a){return '<div class="row" role="row" id="w'+a.id+'" data-w="'+a.id+'">'+(simple?'<span class="stc" role="cell" title="'+(a.phase==="no"?"Not sent":a.status)+'">'+stat(a,1)+"</span>":"")+'<button type="button" class="nm" role="cell">'+a.subject+'</button>'+(simple?"":'<span class="ti" role="cell">'+a.title+'</span><span class="du" role="cell">'+short(a.due)+"</span>")+''+(simple?"":'<span class="stc" role="cell">'+stat(a)+'</span><span class="mk" role="cell">'+(a.mark?a.mark+" / 20":"")+"</span>")+'<span class="act" role="cell">'+(todo(a)||a.phase?button(a.phase,"Submit","two",'type="button" data-s="'+a.id+'"'):"")+"</span></div>"}).join("")+(r.length?"":'<p class="none">Nothing here. '+(fs.value==="todo"?"You are all caught up.":"Try another filter.")+"</p>");
    var m=$(".more");m.hidden=r.length<=7;m.textContent=all?"Show fewer":"Show all "+r.length;if(chosen&&$(chosen))$(chosen).classList.add("sel")}
  function work(i){var a=W[i];panel('<p class="k">'+a.title+'</p><h2 id="pt">'+a.subject+"</h2>"+facts([["Status",stat(a)],["Due",DAY[parse(a.due).getDay()]+", "+short(a.due)+", 11:59 pm"]].concat(a.mark?[["Marks",a.mark+" / 20"]]:[],a.file?[["File",a.file]]:[]))+(a.ask?'<p class="bd">'+a.ask+"</p>":"")+(a.why?'<p class="bd">'+a.why+"</p>":"")+(todo(a)||a.phase?'<div class="ft">'+button(a.phase,"Choose file","",'type="button" data-s="'+i+'"',ICO.up)+"</div>":""),"#w"+i)}
  list();fs.onchange=fj.onchange=function(){all=false;list()};
  /* press, sending, then submitted or failed. Files over 25 MB, or no connection, fail for real. */
  function step(a,p){a.phase=p;var f=document.activeElement,mine=f&&f.closest&&f.closest("#w"+a.id),inp=pan.contains(f);list();if(mine){var b=$("#w"+a.id+" .nm");if(b)b.focus({preventScroll:true})}if(!pan.hidden&&chosen==="#w"+a.id)work(a.id);
    $("#live").textContent=a.subject+", "+a.title+": "+({go:"sending",ok:"submitted",no:"not sent"}[p]||"submitted")}
  function send(a,f){var bad=!navigator.onLine?"You are offline. Connect and try again.":f.size>25*1048576?"This file is over 25 MB. Choose a smaller one.":"";a.why="";a.file=esc(f.name);step(a,"go");
    setTimeout(function(){if(bad){a.why=bad;step(a,"no");return}a.status="Submitted";step(a,"ok");setTimeout(function(){step(a,"")},1800)},1100)}
  function esc(t){var n=document.createElement("i");n.textContent=t;return n.innerHTML}
  file.onchange=function(){if(file.files.length)send(W[at],file.files[0])};

  function leave(){panel('<p class="k">New request</p><h2 id="pt">Apply leave</h2><form><label>From<input type="date" name="a" required min="2026-12-16" value="2026-12-17"></label><label>To<input type="date" name="b" required min="2026-12-16" value="2026-12-17"></label><label>Reason<textarea name="r" rows="4" required></textarea></label>'+button("","Send request","",'type="submit"',ICO.up)+'</form>')}
  pan.addEventListener("submit",function(e){e.preventDefault();var f=e.target;if(f.b.value<f.a.value){f.b.setCustomValidity("Pick a date on or after the first day.");f.b.reportValidity();f.b.oninput=function(){f.b.setCustomValidity("")};return}var a=short(f.a.value),b=short(f.b.value),h=function(p){var o=$(".btn",f);if(o)o.outerHTML=button(p,"","",'type="button"',"","Sent")};h("go");
    setTimeout(function(){h("ok");setTimeout(function(){if(pan.hidden||!pan.contains(f))return;panel('<p class="k">New request</p><h2 id="pt">Leave request</h2>'+facts([["Status",sign("Waiting for approval")],["From",a],["To",b]]))},1100)},1000)});

  /* search */
  var q=$("#q"),hits=$(".hits"),bank=W.slice(0,6).map(function(a){return [a.subject+", "+a.title,"Assignment",'data-w="'+a.id+'"']}).concat(D.notices.map(function(n,i){return [n.title,"Message",'data-n="'+i+'"']}),D.agenda.map(function(a){return [a.title,a.when,'data-d="'+a.date+'"']}),[["Attendance","Page",'data-act="att"'],["Results","Page",'data-act="res"'],["Apply leave","Request",'data-act="leave"']]);
  q.oninput=function(){var t=q.value.trim().toLowerCase();hits.hidden=!t;if(!t)return;var r=bank.filter(function(b){return b[0].toLowerCase().indexOf(t)>-1}).slice(0,6);hits.innerHTML=r.length?r.map(function(b){return '<li><button type="button" '+b[2]+">"+b[0]+"<span>"+b[1]+"</span></button></li>"}).join(""):"<li><p>No matches</p></li>"};
  q.onkeydown=function(e){if(e.key==="Enter"){var b=$("button",hits);if(!hits.hidden&&b)b.click()}};

  document.addEventListener("keydown",function(e){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();q.focus()}
    if(e.key==="Escape"){if(!hits.hidden){hits.hidden=true;return}drawer(false);shut()}});
  document.addEventListener("click",function(e){var g=function(s){return e.target.closest(s)},x;
    if(g(".x"))return shut();
    if(g(".menu"))return drawer(!side.classList.contains("open"));
    if(g(".hits button")){hits.hidden=true;q.value=""}else if(!g(".find"))hits.hidden=true;
    if(!g(".side"))drawer(false);
    if(g(".bell"))notice(0);
    else if(x=g("[data-s]")){if(W[+x.dataset.s].phase==="go")return;at=+x.dataset.s;file.value="";file.click()}
    else if(x=g("[data-w]"))work(+x.dataset.w);
    else if(x=g("[data-n]"))notice(+x.dataset.n);
    else if(x=g("[data-sort]")){if(sort===x.dataset.sort)dir=-dir;else{sort=x.dataset.sort;dir=sort==="due"||sort==="mark"?-1:1}list();$('[data-sort="'+sort+'"]').focus()}
    else if(g(".more")){all=!all;list()}
    else if(x=g("[data-sem]"))semester(x.dataset.sem);
    else if(x=g("[data-d]")){if(x.closest(".panel"))shut();open(parse(x.dataset.d));if(innerWidth<=980||!x.closest(".right"))$(".day").scrollIntoView({block:"center",behavior:calm.matches?"auto":"smooth"})}
    else if(x=g("[data-i]"))pick(+x.dataset.i);
    else if(x=g("[data-step]"))open(new Date(sel.getFullYear(),sel.getMonth(),sel.getDate()+(+x.dataset.step)));
    else if(g(".back"))open(today);
    else if(x=g("[data-mon]")){shown=new Date(shown.getFullYear(),shown.getMonth()+(+x.dataset.mon),1);calendar()}
    else if(x=g("[data-act]")){({att:attendance,res:results,leave:leave,submit:function(){var a=W.find(todo);if(a)work(a.id);else{fs.value="";list()}},me:me,agenda:agenda,msgs:inbox})[x.dataset.act]()}});
})();
