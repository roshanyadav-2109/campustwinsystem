(function(){
  var D=window.OV,$=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return [].slice.call((r||document).querySelectorAll(s))};
  var calm=matchMedia("(prefers-reduced-motion:reduce)"),MOOD="../assets/moods/",ART="../assets/art/";
  var MON=["January","February","March","April","May","June","July","August","September","October","November","December"],DAY=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  function parse(k){var p=k.split("-");return new Date(+p[0],p[1]-1,+p[2])}
  function short(k){var d=parse(k);return d.getDate()+" "+MON[d.getMonth()].slice(0,3)}

  /* frame */
  var I={Home:'<path d="M3 8.75L10 3.25L17 8.75V17H12.25V12H7.75V17H3V8.75Z"/>',Academics:'<path d="M2.75 3.5H17.25V13H2.75V3.5Z"/><path d="M6.5 13L4.75 16.75M13.5 13L15.25 16.75"/><path d="M6 7.25H11M6 9.75H9"/>',Profile:'<path d="M10 4L2.5 7.75L10 11.5L17.5 7.75L10 4Z"/><path d="M5.5 9.5V13.5C5.5 14.6 7.5 15.75 10 15.75C12.5 15.75 14.5 14.6 14.5 13.5V9.5"/><path d="M17.5 7.75V12.25"/>',Fees:'<path d="M4.5 2.75H15.5V17.25L13.65 16L11.8 17.25L10 16L8.15 17.25L6.35 16L4.5 17.25V2.75Z"/><path d="M7.5 7H12.5M7.5 10H12.5M7.5 13H10"/>',Campus:'<path d="M3 17V7.5L9 4.75V17"/><path d="M9 9.25H17V17"/><path d="M2 17.25H18"/><path d="M5.5 9.5H6.5M5.5 12.5H6.5M12 12H14M12 14.75H14"/>',TALK:'<path d="M3.5 4.5H16.5V13.5H9L5.5 16.5V13.5H3.5V4.5Z"/><path d="M7 8H13"/><path d="M7 10.5H11"/>'};
  $(".rail").innerHTML='<span class="vu" aria-hidden="true">VU</span>'+Object.keys(I).map(function(k){return '<a href="'+(k==="Fees"?"student-fees.html":"#")+'"'+(k==="Home"?' aria-current="page"':"")+'><svg viewBox="0 0 20 20" aria-hidden="true">'+I[k]+"</svg>"+k+"</a>"}).join("");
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
    for(var d=1;d<=n;d++){var x=new Date(y,m,d),k=key(x),f=info(x),t=f.list&&f.past?f.m.missed?"orange":f.m.leave?"off":"green":"";
      var lab=DAY[x.getDay()]+" "+d+" "+MON[m]+(t?f.m.missed?", missed "+f.m.missed.map(full).join(" and "):f.m.leave?", on leave for 2 classes":", all classes attended":"")+(D.special[k]?", "+D.special[k].title:"")+(k==="2026-12-20"?", 3 assignments due":"");
      h+='<button type="button" data-d="'+k+'" aria-label="'+lab+'" title="'+lab+'" aria-pressed="'+(k===key(sel))+'"'+(k===T?' aria-current="date"':"")+">"+d+(t?'<u class="t-'+t+'"></u>':mark[k]?'<u class="ev t-'+mark[k]+'"></u>':"")+"</button>"}
    $(".cal").innerHTML=h;$(".cal-h h2").textContent=MON[m]+" "+y;$('[data-mon="-1"]').disabled=m===11;$('[data-mon="1"]').disabled=m===0}

  var cur,path=$(".path"),box=$(".info");
  function say(st,name,lines,next){box.innerHTML='<p class="st" style="color:var(--ink)">'+st+"</p><h3>"+name+"</h3>"+lines.filter(Boolean).map(function(l){return "<p>"+l+"</p>"}).join("")+(next?'<p class="nx">'+next+"</p>":"")}
  /* the sky follows the class you are looking at: soft morning, clear noon, warm late afternoon */
  var day=$(".day"),HOUR=[.0,.35,.75,1,1.1,1.25,1.5,1.8,2];
  function light(i){var h=HOUR[i],s=$$(".stop")[i]||$(".free img");day.style.setProperty("--am",Math.max(0,1-h));day.style.setProperty("--pm",Math.max(0,h-1));
    var x=s?s.getBoundingClientRect().left+s.offsetWidth/2-day.getBoundingClientRect().left:day.offsetWidth*.72;day.style.setProperty("--x",x+"px")}
  addEventListener("resize",function(){var s=$('.stop[aria-pressed="true"]');light(s?+s.dataset.i:3)});
  function pick(i){light(i);var c=cur.list[i],n=cur.list[i+1];$$(".stop").forEach(function(s,k){s.setAttribute("aria-pressed",k===i)});
    say({now:"Now, "+c.left,here:c.short==="Lunch"?"Lunch":"Attended",miss:"Missed",off:"On leave"}[c.st]||"Starts "+c.at,c.name,[c.room,c.by],c.st==="now"&&n?"<b>Next at "+n.at+"</b><span>"+n.name+", "+n.room+"</span>":"")}
  function open(d){sel=d;cur=info(d);var k=key(d);
    if(d.getMonth()!==shown.getMonth()){shown=new Date(d.getFullYear(),d.getMonth(),1);calendar()}
    $$(".cal button").forEach(function(b){b.setAttribute("aria-pressed",b.dataset.d===k)});
    $(".date").textContent=DAY[d.getDay()]+" "+d.getDate()+" "+MON[d.getMonth()];
    $(".back").hidden=k===T;$('[data-step="-1"]').disabled=d<=first;$('[data-step="1"]').disabled=d>=last;
    path.classList.remove("go");void path.offsetWidth;
    if(cur.free){path.innerHTML='<div class="free"><img src="'+ART+cur.free.art+'.png" alt=""></div>';say(cur.free.note,cur.free.title,[])}
    else{path.innerHTML=cur.list.map(function(c,i){return '<button type="button" class="stop '+c.st+'" data-i="'+i+'" style="--i:'+i+'" aria-pressed="false" aria-label="'+c.at+", "+c.name+({here:", attended",miss:", missed",off:", on leave",now:", now"}[c.st]||"")+'"><span class="pop"><img src="'+MOOD+(c.st==="now"?"xl/":"")+c.mood+'.webp" alt="" draggable="false"></span><span class="seg"></span><span class="tag"><b>'+c.at+"</b>"+(c.short==="Communication"?"Comm.":c.short)+"</span></button>"}).join("");
      if(k===T)pick(D.now);
      else if(cur.past){var a=cur.m.missed||[],l=cur.m.leave||[],n=8-a.length-l.length;say("Attended",n+" of 8 classes",a.length?["Missed:"].concat(a.map(full)):l.length?["On leave:"].concat(l.map(full)):[])}
      else say("Timetable","8 classes",["First at 9:00",cur.list[0].name,cur.list[0].room]);
      var now=$(".stop.now");path.scrollLeft=now?now.offsetLeft-path.offsetLeft-(path.clientWidth-now.offsetWidth)/2:0}
    if(!$('.stop[aria-pressed="true"]'))light(3);path.classList.add("go")}
  calendar();open(today);

  $(".agenda").innerHTML=D.agenda.map(function(a){return '<li><button type="button" class="t-'+a.tone+'" data-d="'+a.date+'"><span>'+a.when+"</span><b>"+a.title+"</b><em>"+a.tag+"</em></button></li>"}).join("");
  $(".msgs").innerHTML=D.notices.map(function(n,i){return '<li><button type="button" id="n'+i+'" data-n="'+i+'">'+(n.person?'<img src="'+ART+'dp-student-male.webp" alt="">':'<span class="orb o-'+n.orb+'"></span>')+"<span><b>"+n.title+'</b><span class="m">'+(n.tag?'<em class="u">'+n.tag+"</em>":"")+"<span>"+n.from+"</span><span>"+n.date+"</span></span></span></button></li>"}).join("");
  function notice(i){var a=D.notices[i];panel('<p class="k">'+a.from+'</p><h2 id="pt">'+a.title+"</h2>"+facts([["Shared",a.date]].concat(a.tag?[["Priority",'<em class="u">'+a.tag+"</em>"]]:[]))+'<p class="bd">'+a.body+"</p>"+(D.notices[i+1]?'<div class="ft"><button class="btn two" type="button" data-n="'+(i+1)+'">Next message</button></div>':""),"#n"+i)}

  /* attendance */
  function pct(s){return Math.floor(s.present/s.total*100)}
  var subs=D.attendance.subjects.slice().sort(function(a,b){return pct(a)-pct(b)});
  $(".subs").innerHTML=subs.slice(0,4).map(function(s){var p=pct(s);return '<li><button type="button" data-act="att" class="'+(p<75?"short":"")+'"><span>'+s.short+"</span><b>"+p+'%</b><i style="--p:'+p+'"></i></button></li>'}).join("");
  function attendance(){panel('<p class="k">Semester 7</p><h2 id="pt">Attendance</h2>'+facts([["Present","225 of 256, 88%"],["Absent","29"],["Leave","2"],["Minimum","75%"]])+'<p class="must"><b>Project Phase I</b> Attend the next 4 classes. The first is today at 1:20.</p><ul class="meter">'+subs.map(function(s){var p=pct(s);return '<li style="--p:'+p+";--b:var(--"+(p<75?"orange":"green")+')"><span>'+full(s.short)+"</span><span>"+s.present+" of "+s.total+" <b>"+p+"%</b></span><i></i></li>"}).join("")+"</ul>")}

  /* results: the semester menu and the chart are the same control */
  var sem=7,ss=$("#sem"),tr=$(".trend"),N=D.trend.length;
  ss.innerHTML=D.trend.map(function(v,i){return "<option value="+(i+1)+">Semester "+(i+1)+(i===6?", 2026–27":"")+"</option>"}).reverse().join("");
  tr.innerHTML=D.trend.map(function(v,i){return '<button type="button" data-sem="'+(i+1)+'" aria-label="Semester '+(i+1)+", SGPA "+v.toFixed(1)+'">Sem '+(i+1)+"</button>"}).join("")+'<svg aria-hidden="true"></svg>';
  function draw(){var W=tr.clientWidth,H=tr.clientHeight,c=W/N,P=D.trend.map(function(v,i){return [c*(i+.5),H-58-(v-7)/.9*(H-86)]});
    var line=P.map(function(p){return p.join(" ")}).join("L"),x0=c*(sem-1);
    $("svg",tr).innerHTML='<defs><clipPath id="tc"><rect x="'+x0+'" y="0" width="'+c+'" height="'+H+'"/></clipPath></defs><path d="M'+line+'" fill="none" stroke-width="2.5"/><path class="tl" clip-path="url(#tc)" d="M'+line+'" fill="none" stroke-width="2.5"/>'+P.map(function(p,i){var on=i===sem-1,z=on?6:4.5;return '<rect class="'+(on?"me":"")+'" x="'+(p[0]-z)+'" y="'+(p[1]-z)+'" width="'+z*2+'" height="'+z*2+'" stroke-width="2"/><text class="'+(on?"on":"")+'" x="'+p[0]+'" y="'+(p[1]+(i&&D.trend[i]<D.trend[i-1]&&!(D.trend[i+1]<D.trend[i])?25:-14))+'">'+D.trend[i].toFixed(1)+"</text>"}).join("")}
  function semester(n){sem=+n;ss.value=sem;var x=D.semesters[sem-1];$(".res dl").innerHTML=[["SGPA",D.trend[sem-1].toFixed(1)],["Grade",x[0]],["Average",x[1]+"%"]].map(function(f){return "<div><dt>"+f[0]+"</dt><dd>"+f[1]+"</dd></div>"}).join("");
    $$("[data-sem]").forEach(function(b){b.setAttribute("aria-pressed",+b.dataset.sem===sem)});draw()}
  semester(7);new ResizeObserver(draw).observe(tr);ss.onchange=function(){semester(ss.value)};
  function results(){var x=D.semesters[sem-1];panel('<p class="k">Semester '+sem+'</p><h2 id="pt">Results</h2>'+facts([["SGPA",D.trend[sem-1].toFixed(1)],["Grade",x[0]],["Average",x[1]+"%"]])+(sem===7?'<ul class="meter">'+D.results.subjects.slice().sort(function(a,b){return b.score-a.score}).map(function(s){return '<li style="--p:'+s.score+'"><span>'+s.name+"</span><b>"+s.score+"%</b><i></i></li>"}).join("")+"</ul>":"")+'<div class="ft" style="margin-top:18px"><a class="btn two" href="student-results.html">Open results</a></div>')}

  /* assignments: view or submit, nothing else */
  var G={"Not started":["idle",'<circle class="line" cx="8" cy="8" r="6.25" fill="none" stroke-width="1.5"/>'],"Draft saved":["you",'<circle class="line" cx="8" cy="8" r="6.25" fill="none" stroke-width="1.5"/><path class="fill" d="M8 4a4 4 0 0 1 0 8Z"/>'],
    Submitted:["sent",'<circle class="fill" cx="8" cy="8" r="7"/><path class="in" d="M8 11.2V5M5.4 7.4L8 4.8L10.6 7.4" fill="none" stroke-width="1.6"/>'],Graded:["done",'<circle class="fill" cx="8" cy="8" r="7"/><path class="in" d="M5 8.2L7.2 10.4L11.2 6" fill="none" stroke-width="1.6"/>'],
    Missed:["fail",'<circle class="fill" cx="8" cy="8" r="7"/><path class="in" d="M5.6 5.6L10.4 10.4M10.4 5.6L5.6 10.4" stroke-width="1.6"/>'],"Not sent":["fail",'<circle class="fill" cx="8" cy="8" r="7"/><path class="in" d="M8 4.4V8.8M8 11V11.4" stroke-width="1.7"/>'],
    Sending:["sent",'<path class="line" d="M8 1.8A6.2 6.2 0 1 1 1.8 8" fill="none" stroke-width="1.8"/>'],"Waiting for approval":["sent",'<circle class="fill" cx="8" cy="8" r="7"/><path class="in" d="M8 4.4V8.2L10.6 9.8" fill="none" stroke-width="1.6"/>']};
  function sign(w){return '<span class="st k-'+G[w][0]+'"><svg viewBox="0 0 16 16" aria-hidden="true"'+(w==="Sending"?' class="spin"':"")+">"+G[w][1]+"</svg>"+w+"</span>"}
  /* buttons: rest, sending, done, failed */
  var ICO={up:'<path d="M8 10.5V2.8M4.8 5.8L8 2.6L11.2 5.8M2.8 10.2V13.2H13.2V10.2"/>',ok:'<path d="M3.2 8.6L6.5 11.8L12.8 4.8"/>',go:'<path d="M8 2.2A5.8 5.8 0 1 1 2.2 8"/>',no:'<path d="M12.9 6.2A5.3 5.3 0 1 0 13.2 9.4M13.2 2.8V6.4H9.6"/>'};
  function face(p,label,done){return p==="go"?["is-go",ICO.go,"Sending"]:p==="ok"?["is-ok",ICO.ok,done||"Submitted"]:p==="no"?["is-no",ICO.no,"Try again"]:["","",label]}
  function button(p,label,cls,attr,ico,done){var x=face(p,label,done),i=x[1]||ico||"";return '<button class="btn '+cls+" "+x[0]+'" '+attr+(p==="go"?' aria-busy="true"':"")+">"+(i?'<svg viewBox="0 0 16 16" aria-hidden="true">'+i+"</svg>":"")+"<span>"+x[2]+"</span></button>"}
  var W=D.work.map(function(a,i){return Object.assign({id:i},a)}),ORDER=["Draft saved","Not started","Submitted","Graded","Missed"],sort="due",dir=-1,all=false,file=$("#file"),at=0,fs=$("#fs"),fj=$("#fj");
  function todo(a){return a.status==="Not started"||a.status==="Draft saved"}
  function stat(a){return sign(a.phase==="go"?"Sending":a.phase==="no"?"Not sent":a.status)}
  fj.innerHTML+=W.map(function(a){return a.subject}).filter(function(s,i,l){return l.indexOf(s)===i}).map(function(s){return "<option>"+s+"</option>"}).join("");
  function list(){var v={subject:function(a){return a.subject},title:function(a){return a.title},due:function(a){return a.due},status:function(a){return ORDER.indexOf(a.status)},mark:function(a){return a.mark||0}}[sort];
    var r=W.filter(function(a){return (!fs.value||(fs.value==="todo"?todo(a)||a.phase:a.status===fs.value))&&(!fj.value||a.subject===fj.value)}).sort(function(a,b){var x=v(a),y=v(b);return (x>y?1:x<y?-1:0)*dir||a.id-b.id});
    var n=W.filter(todo).length;$(".wh").innerHTML="Assignments<span>"+(n?'<i class="duel"></i>'+n+" due Sunday":"All handed in")+"</span>";
    var cols=[["subject","Subject"],["title","Work"],["due","Due"],["status","Status"],["mark","Marks"]],vis=all?r:r.slice(0,7);
    $(".list").innerHTML='<div class="row h" role="row">'+cols.map(function(c){return '<span role="columnheader"'+(c[0]===sort?' aria-sort="'+(dir>0?"ascending":"descending")+'"':"")+'><button type="button" data-sort="'+c[0]+'"'+(c[0]===sort?' aria-sort="'+(dir>0?"ascending":"descending")+'"':"")+">"+c[1]+"</button></span>"}).join("")+'<span class="sr" role="columnheader">Action</span></div>'+
      vis.map(function(a){return '<div class="row" role="row" id="w'+a.id+'" data-w="'+a.id+'"><button type="button" class="nm" role="cell">'+a.subject+'</button><span class="ti" role="cell">'+a.title+'</span><span class="du'+(todo(a)?" soon":"")+'" role="cell">'+(todo(a)?"Sun, ":"")+short(a.due)+'</span><span role="cell">'+stat(a)+'</span><span class="mk" role="cell">'+(a.mark?a.mark+" / 20":"")+'</span><span class="act" role="cell">'+(todo(a)||a.phase?button(a.phase,"Submit","two",'type="button" data-s="'+a.id+'"'):"")+"</span></div>"}).join("")+(r.length?"":'<p class="none">Nothing here. '+(fs.value==="todo"?"You are all caught up.":"Try another filter.")+"</p>");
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
    else if(x=g("[data-d]")){open(parse(x.dataset.d));if(innerWidth<=980||!x.closest(".right"))$(".day").scrollIntoView({block:"center",behavior:calm.matches?"auto":"smooth"})}
    else if(x=g("[data-i]"))pick(+x.dataset.i);
    else if(x=g("[data-step]"))open(new Date(sel.getFullYear(),sel.getMonth(),sel.getDate()+(+x.dataset.step)));
    else if(g(".back"))open(today);
    else if(x=g("[data-mon]")){shown=new Date(shown.getFullYear(),shown.getMonth()+(+x.dataset.mon),1);calendar()}
    else if(x=g("[data-act]")){({att:attendance,res:results,leave:leave,submit:function(){var a=W.find(todo);if(a)work(a.id);else{fs.value="";list()}}})[x.dataset.act]()}});
})();
