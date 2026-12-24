/* Student dashboard, sample data. Everything opens and works on this one page; nothing is saved. */
(function () {
  var D = window.OV, $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var calm = matchMedia("(prefers-reduced-motion:reduce)"), ART = "../assets/art/", MOOD = "../assets/moods/";
  var MON = "January February March April May June July August September October November December".split(" "), DAY = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
  function ph(n, w, c) { return '<svg class="ph ' + (c || "") + '" viewBox="0 0 256 256" aria-hidden="true"><use href="../assets/icons/phosphor/' + (w || "bold") + ".svg#" + n + '"/></svg>'; }
  function art(n) { return '<img src="' + ART + n + '.png" alt="">'; }
  function esc(t) { var n = document.createElement("i"); n.textContent = t; return n.innerHTML; }
  function key(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function parse(k) { var p = k.split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
  function plus(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function long(d) { return DAY[d.getDay()] + " " + d.getDate() + " " + MON[d.getMonth()]; }
  function short(k) { var d = parse(k); return d.getDate() + " " + MON[d.getMonth()].slice(0, 3); }
  function facts(o) { return '<dl class="facts">' + o.map(function (x) { return "<dt>" + x[0] + "</dt><dd>" + x[1] + "</dd>"; }).join("") + "</dl>"; }
  function tell(t) { $("#live").textContent = t; }
  function title(t, page) { return '<div class="ct"><h2>' + (page ? '<a class="tl" href="' + page + '">' + t + ph("caret-right") + "</a>" : t) + "</h2></div>"; }
  var P = { att: "student-attendance.html", res: "student-results.html", work: "student-homework.html", not: "student-announcements.html", fees: "student-fees.html", exam: "student-exam-timetable.html" };
  if (!window.CTMENUS) ["att:attendance", "res:results", "fees:fees"].forEach(function (x) { x = x.split(":"); P[x[0]] = "dashboard-menus.html?menu=1#" + x[1]; });

  /* ---------- frame */
  var areas = { Home: "house", Academics: "chalkboard", Profile: "graduation-cap", Fees: "receipt", Campus: "buildings", TALK: "chat-text" };
  if (!window.CTMENUS) $(".rail").innerHTML = '<span class="vu" aria-hidden="true">VU</span>' + Object.keys(areas).map(function (k) { return '<a href="' + (k === "Home" ? "#" : "dashboard-menus.html?menu=1#" + k.toLowerCase()) + '"' + (k === "Home" ? ' aria-current="page"' : "") + ">" + ph(areas[k], k === "Home" ? "fill" : "") + k + "</a>"; }).join("");
  if (!window.CTMENUS) $(".tabs").innerHTML = [["Overview"], ["New request"], ["Grievance"], ["Certificates"], ["Notices", "student-announcements.html"], ["Forms and surveys"], ["Calendar", "student-calendar.html"], ["Who to contact"]].map(function (p, i) { return '<a href="' + (p[1] || "#") + '"' + (i ? "" : ' aria-current="page"') + ">" + p[0] + "</a>"; }).join("");
  $(".bell").innerHTML = ph("bell"); $(".panel .x").innerHTML = ph("x") + "Close"; $(".find").insertAdjacentHTML("afterbegin", ph("magnifying-glass")); $(".head .alt").innerHTML = ph("calendar-minus") + "Apply leave"; $(".head [data-work]").innerHTML = ph("upload-simple") + "Submit work";

  /* ---------- one side panel for leave, submitting, an assignment and a notice.
     It takes the page's right column, so the rest of the page stays in view and in use beside it.
     It opens from the height of the control that was pressed, and that control stays marked. */
  var box = $(".panel"), pb = $(".pb"), sure = $(".sure"), from = null, pressed = null, view = "", touched = {}, anim;
  function band() { if (!from || !document.contains(from)) return "inset(0)"; var o = from.getBoundingClientRect(), b = box.getBoundingClientRect(), t = Math.max(0, Math.min(b.height - 40, o.top - b.top)), h = Math.max(0, b.height - Math.max(o.bottom - b.top, t + 40)); return "inset(" + t + "px 0 " + h + "px 0)"; }
  function unroll(back) { if (calm.matches) return null; return box.animate([{ clipPath: band(), transform: "translateX(36px)", opacity: 0 }, { opacity: 1, offset: .4 }, { clipPath: "inset(0)", transform: "none", opacity: 1 }], { duration: back ? 170 : 280, easing: back ? "ease-in" : "cubic-bezier(.16,1,.3,1)", direction: back ? "reverse" : "normal" }); }
  function mark(sel) { $$("[aria-expanded=true]").forEach(function (e) { e.setAttribute("aria-expanded", "false"); }); if (sel && (sel = $(sel))) sel.setAttribute("aria-expanded", "true"); }
  function panel(id, head, body, foot) { var was = !box.hidden && !anim; if (!was || id !== view) from = pressed && document.contains(pressed) ? pressed : document.activeElement; view = id; pb.innerHTML = '<header><h2 id="pt">' + head[0] + "</h2>" + (head[1] ? "<p>" + head[1] + "</p>" : "") + '</header><div class="in">' + body + "</div>" + (foot ? "<footer>" + foot + "</footer>" : "");
    if (was) return; if (anim) { anim.onfinish = null; anim.cancel(); anim = null; } box.hidden = false; document.body.classList.add("beside"); unroll(); }
  function shut() { if (box.hidden || anim) return; var end = function () { anim = null; box.hidden = true; }; view = ""; mark(); document.body.classList.remove("beside"); var f = from && document.contains(from) ? from : $("main .btn"); f.focus({ preventScroll: true }); anim = unroll(true); if (anim) anim.onfinish = end; else end(); }
  /* the only dialog: a short question */
  function ask(t, l, yes, no, then, other) { sure.innerHTML = '<h2 id="st">' + t + "</h2><p>" + l + '</p><div class="end"><button class="btn" type="button" value="1">' + yes + '</button><button class="btn alt" type="button" value="2">' + no + "</button></div>"; sure.onclick = function (e) { var b = e.target.closest("button"); if (e.target === sure) return sure.close(); if (!b) return; sure.close(); if (b.value === "1") then(); else if (other) other(); }; sure.showModal(); }
  /* nothing typed or chosen is lost by accident */
  function leave(next) { next = next || shut; var id = view; if (id === "leave" && touched.leave && !SENT.leave) return ask("Keep this as a draft?", "You have not sent this leave form.", "Keep draft", "Discard", function () { next(); cards(); }, function () { delete touched.leave; V.leave = blank(); next(); cards(); });
    var a = id.indexOf("w") === 0 && work[+id.slice(1)]; if (a && a.pick && !a.phase) return ask("Leave without submitting?", a.subject + " has not been handed in.", "Go back", "Leave", function () {}, function () { a.pick = null; next(); }); next(); }
  var toastT = 0; function toastOff() { clearTimeout(toastT); $(".toast").hidden = true; } function toast(t, attr, word) { var o = $(".toast"); o.innerHTML = ph("check-circle") + "<span>" + t + '</span><button type="button" ' + attr + ">" + (word || "Undo") + "</button>"; o.hidden = false; clearTimeout(toastT); toastT = setTimeout(toastOff, 12000); }

  /* Semester 7 has only internal marks until its exams in January, so SGPA stops at semester 6 */
  D.trend = D.trend.slice(0, 6);

  /* ---------- days, from the shared sample data */
  var today = new Date(D.today.y, D.today.m - 1, D.today.d), T = key(today), classes = D.day.filter(function (c) { return c.short !== "Lunch"; });
  function full(s) { return classes.find(function (c) { return c.short === s; }).name; }
  function pm(at) { var h = parseInt(at, 10); return at + (h >= 9 && h < 12 ? " am" : " pm"); }
  function info(d) { var k = key(d), w = d.getDay(), s = D.special[k]; if (s) return { free: s };
    if (w === 0 || w === 6) return { free: { title: "No classes", note: k === "2026-12-20" ? "3 assignments due by 11:59 pm" : "Weekend", art: k === "2026-12-20" ? "act-submit-homework" : "state-no-classes" } };
    if (d > new Date(2027, 0, 4)) return { free: { title: "End-semester exams", note: "No classes", art: "ql-exam-timetable" } };
    var m = D.month[k] || {}, past = d < today, miss = (m.missed || []).slice(), off = (m.leave || []).slice();
    var list = D.day.map(function (c, i) { if (k === T || c.short === "Lunch") return Object.assign({}, c); var x = classes[((i > 4 ? i - 1 : i) + w * 3) % 8]; return { at: c.at, mood: c.mood, short: x.short, name: x.name, room: x.room, by: x.by }; });
    list.forEach(function (c, i) { if (k === T) c.st = i < D.now ? "here" : i === D.now ? "now" : ""; else if (!past) c.st = ""; else { var a = miss.indexOf(c.short), b = off.indexOf(c.short); if (a > -1) { c.st = "miss"; miss.splice(a, 1); } else if (b > -1) { c.st = "leave"; off.splice(b, 1); } else c.st = "here"; } });
    return { list: list, past: past, m: m }; }

  /* ---------- the timetable: the class that is on and what comes next; any whole day opens in the side panel. One small face marks the moment. */
  var ENDS = ["9:55", "10:50", "11:45", "12:40", "1:20", "2:15", "3:10", "4:05", "5:00"];
  function classRow(x, last) { var lunch = x.short === "Lunch"; return '<li class="cl ' + x.st + (lunch ? " lunch" : "") + '"><time>' + x.at + "</time><i></i><span>" + (lunch ? "Lunch" : x.name) + "</span><small>" + last + "</small></li>"; }
  function nowCard() { var l = info(today).list, c = l[D.now];
    $(".g-today").innerHTML = '<div class="ct"><h2>Classes today</h2></div><div class="day"><div class="on"><div class="who"><img class="face" src="' + MOOD + "xl/" + c.mood + '.webp" alt=""><div><h3>' + c.name + "</h3><p>" + c.room + ", " + c.by + '</p></div></div><div class="run"><b>45</b> min left<div class="bar" role="img" aria-label="10 of 55 minutes done"><i></i></div><p><span>' + pm(c.at) + "</span><span>" + pm(ENDS[D.now]) + '</span></p></div></div><ol class="cls" aria-label="Next">' + l.slice(D.now + 1, D.now + 4).map(function (x) { return classRow(x, x.by ? x.room : ""); }).join("") + '<li><button class="foot" type="button" data-d="' + T + '" aria-expanded="false">All 8 classes' + ph("caret-right") + "</button></li></ol></div>"; }
  function dayPanel(k) { var d = parse(k), f = info(d), is = k === T, m = f.m || {}, a = m.missed || [], l = m.leave || [];
    if (f.free) panel("d" + k, [long(d), f.free.title], (f.free.title === f.free.note ? "" : "<p>" + f.free.note + "</p>") + '<div class="free">' + art(f.free.art) + "</div>");
    else panel("d" + k, [long(d), is ? "2 attended, 1 on now, 5 to come" : f.past ? 8 - a.length - l.length + " of 8 attended" : "8 classes"], '<ol class="cls">' + f.list.map(function (x) { return classRow(x, { miss: 'Missed', leave: "On leave" }[x.st] || (x.by ? x.room : "")); }).join("") + "</ol>", f.past && l.length ? '<button class="btn alt" type="button" data-leave="' + k + '">Leave form</button>' : ""); marks(); }

  /* ---------- the next two weeks as a skyline: every day stands on the same line and stacks what is on it, so a busy day is a tall one.
     t what, k day, c kind (exam, due, event, campus, holiday), f facts for the panel, w an assignment */
  var ON = [["17", "event", "Sports day", [["Time", "From 8:30 am"], ["Place", "Main ground"], ["Classes", "None"]], '<button class="btn alt" type="button" data-n="1">Read the notice</button>'], ["17", "campus", "Badminton, 5:30 pm", [["Place", "Badminton court"], ["Booking", "Confirmed"]]], ["18", "campus", "Return library book", [["Book", "Operating System Concepts"], ["Place", "Main library"]]], ["19", "campus", "Seminar room 2, 4 pm", [["Booking", "Confirmed"]]], ["23", "exam", "Lab practical, 11 am", [["Subject", "Laboratory VII"], ["Time", "11 am"], ["Place", "Lab 4, moved from Lab 2"]], '<a class="btn alt" href="' + P.exam + '">Exam timetable</a>'], ["25", "holiday", "Christmas", [["Classes", "None"]]], ["28", "campus", "Return library book", [["Book", "Data Mining: Concepts and Techniques"], ["Place", "Main library"]]]].map(function (x) { return { k: "2026-12-" + x[0], c: x[1], t: x[2], f: x[3], go: x[4] || "" }; });
  function eventPanel(i) { var e = ON[i]; panel("e" + i, [e.t, long(parse(e.k))], facts(e.f), e.go); marks(); }
  function fortnight() { var h = "", i; for (i = 0; i < 14; i++) { var x = plus(today, i), k = key(x), f = info(x), n = f.list ? (i ? 8 : 6) : 0, due = k === "2026-12-20" ? work.filter(todo) : [];
      h += '<div class="dy' + (i ? "" : " now") + '"><div class="st2">' + due.map(function (a) { return '<button type="button" class="it due" data-w="' + a.id + '" aria-expanded="false">' + BRIEF[a.subject] + "</button>"; }).join("") + ON.map(function (e, j) { return e.k === k ? '<button type="button" class="it ' + e.c + '" data-ev="' + j + '" aria-expanded="false">' + e.t + "</button>" : ""; }).join("") + (n ? '<button type="button" class="it cls2" data-d="' + k + '" aria-expanded="false" aria-label="' + n + (i ? " classes on " : " classes left ") + long(x) + '">' + n + (i ? " classes" : " classes left") + "</button>" : "") + '</div><p class="dt2"><b>' + x.getDate() + "</b>" + (i ? DAY[x.getDay()].slice(0, 3) : "Today") + (due.length ? '<em>' + due.length + " due</em>" : "") + "</p></div>"; }
    $(".g-cal").innerHTML = '<div class="ct"><h2>Next two weeks</h2></div><div class="sky2">' + h + '</div><a class="foot" href="student-calendar.html">Full calendar' + ph("caret-right") + "</a>"; }

  /* ---------- charts. Each answers one question; hover or tap gives the exact figures. */
  var tip = $(".tip"); function tipAt(html, x, y) { tip.innerHTML = html; tip.hidden = false; var w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + "px"; tip.style.top = y - tip.offsetHeight - 12 + "px"; }
  /* where does each subject stand against 75%? */
  window.CT = Object.assign(window.CT || {}, { tip: tip, tipAt: tipAt, ph: ph });
  $(".g-att").innerHTML = title("Attendance", P.att) + '<div class="plot2"></div>';
  KIT.bars($(".g-att .plot2"), { cls: "short", ref: 75, refName: "75% minimum", rows: D.attendance.subjects.map(function (s) { return { name: s.short, v: Math.floor(s.present / s.total * 100), tip: "<b>" + full(s.short) + "</b>" + s.present + " of " + s.total + " classes" }; }).sort(function (a, b) { return a.v - b.v; }) });
  /* is SGPA rising or falling? */
  var TR = D.trend, N = TR.length, avg = TR.reduce(function (a, b) { return a + b; }, 0) / N, moved = Math.round((TR[N - 1] - TR[N - 2]) * 10) / 10;
  $(".g-res").innerHTML = title("SGPA by semester", P.res) + '<p class="fig"><b>' + TR[N - 1].toFixed(1) + '</b><span class="' + (moved < 0 ? "dn" : "up") + '">' + ph(moved < 0 ? "arrow-down" : "arrow-up") + Math.abs(moved).toFixed(1) + '</span></p><div class="plot2"></div>';
  KIT.line($(".g-res .plot2"), { keep: true, h: 176, v: TR, names: TR.map(function (v, i) { return "Sem " + (i + 1); }), short: TR.map(function (v, i) { return i + 1; }), lo: 7, hi: 8, ticks: [7, 7.5, 8], tick: function (t) { return t.toFixed(1); }, fmt: function (v) { return v.toFixed(1); }, ref: avg, refName: "Average " + avg.toFixed(1), say: "SGPA by semester: " + TR.join(", ") + ". Average " + avg.toFixed(1), tip: function (i) { var x = i ? Math.round((TR[i] - TR[i - 1]) * 10) / 10 : 0; return "<b>Semester " + (i + 1) + "</b>SGPA " + TR[i].toFixed(1) + (i ? "<br>" + (x < 0 ? "Down " : "Up ") + Math.abs(x).toFixed(1) : ""); } });
  addEventListener("scroll", function () { tip.hidden = true; }, { passive: true });

  /* ---------- to do, figures, notices, documents */
  var work = D.work.map(function (a, i) { return Object.assign({ id: i }, a); }), file = $("#file"), SENT = {};
  var SIGN = { "Not started": ["idle", "circle"], "Draft saved": ["you", "circle-half"], Submitted: ["sent", "arrow-circle-up"], Graded: ["done", "check-circle"], Missed: ["fail", "x-circle"], "Not sent": ["idle", "circle"], Failed: ["fail", "warning-circle"], Sending: ["sent", "circle-notch"], "Waiting for approval": ["sent", "clock"] };
  function todo(a) { return a.status === "Not started" || a.status === "Draft saved"; }
  function state(a) { return a.phase === "go" ? "Sending" : a.phase === "no" ? "Failed" : a.status; }
  function line(attr, name, s) { var g = SIGN[s]; return '<li><button type="button" class="row k-' + g[0] + (s === "Sending" ? " spin" : "") + '" aria-expanded="false" ' + attr + ">" + ph(g[1]) + "<b>" + name + '</b><span class="st">' + s + "</span>" + ph("caret-right", "", "go") + "</button></li>"; }
  var BRIEF = { "Foundations VII": "Scheduling algorithms", "Laboratory VII": "Lab record, 9 to 12", "Communication VII": "Project proposal" };
  /* The exams as the thing every student carries in: the hall ticket for the first paper, with the next papers on the stub. */
  $(".g-fig").innerHTML = '<div class="tm"><div class="ct"><h2><a class="tl" href="' + P.exam + '">Hall ticket' + ph("caret-right") + '</a></h2></div><h3>Foundations VII</h3><dl class="tf"><div><dt>Day</dt><dd>Mon 4 Jan</dd></div><div><dt>Time</dt><dd>10 am to 1 pm</dd></div><div><dt>Hall</dt><dd>Main hall</dd></div><div><dt>Seat</dt><dd>C 14</dd></div><div><dt>Starts in</dt><dd>19 days</dd></div></dl><p class="pend">' + ph("warning-circle", "fill") + 'Attendance short in Project<a href="' + P.att + '">See attendance' + ph("caret-right") + '</a></p></div><div class="stub"><h4>Next papers</h4><ul>' + [["6 Jan", "Communication VII"], ["8 Jan", "Data Mining"], ["11 Jan", "Cloud Computing"], ["13 Jan", "Project viva"]].map(function (n) { return "<li><b>" + n[0] + "</b><span>" + n[1] + "</span></li>"; }).join("") + '</ul></div><i class="nib a"></i><i class="nib b"></i>';
  var pickt = "due";
  function cards() { fortnight();
    /* the summary answers "how much, and what kind"; pressing a count shows only those below */
    var due = work.filter(function (a) { return todo(a) || a.phase; }), L = { due: due, draft: due.filter(function (a) { return a.status === "Draft saved"; }), send: SENT.leave ? [] : [1] };
    var row = function (a) { return a === 1 ? line('data-leave="2026-12-10"', "Leave form, 10 December", touched.leave ? "Draft saved" : "Not sent") : line('data-w="' + a.id + '"', BRIEF[a.subject], state(a)); };
    $(".g-todo").innerHTML = title("To do", P.work) + '<div class="sum" role="group" aria-label="Show">' + [["due", "Due<i> Sunday</i>", "calendar-dots"], ["draft", "Drafts", "circle-half"], ["send", "To send", "arrow-circle-up"]].map(function (x) { return '<button type="button" data-tf="' + x[0] + '" aria-pressed="' + (pickt === x[0]) + '"' + (x[0] === "due" && due.length ? ' aria-label="Due, ' + due.length + ', on Sunday"' : "") + ">" + ph(x[2], "fill") + "<b>" + L[x[0]].length + "</b><span>" + x[1] + "</span></button>"; }).join("") + '</div><ul class="list">' + (L[pickt].length ? L[pickt].map(row).join("") : '<li class="none">Nothing here</li>') + "</ul>"; if (view) marks(); if (window.CT && CT.changed) CT.changed(); }
  function marks() { mark(view === "leave" ? "[data-leave]" : view[0] === "w" ? '[data-w="' + view.slice(1) + '"]' : view[0] === "e" ? '[data-ev="' + view.slice(1) + '"]' : view[0] === "d" ? '[data-d="' + view.slice(1) + '"]' : view[0] === "n" ? '[data-n="' + view.slice(1) + '"]' : ""); }
  function letters(l) { return '<ul class="msgs">' + l.map(function (n) { return '<li><button type="button" aria-expanded="false" data-n="' + D.notices.indexOf(n) + '" title="' + n.from + '">' + (n.person ? '<img src="' + ART + 'dp-student-male.webp" alt="">' : '<span class="orb o-' + n.orb + '"></span>') + "<span" + (n.tag ? ' class="hot"' : "") + ">" + n.title + "</span>" + (n.tag ? ph("warning-circle", "fill", "go2") + '<span class="sr">Urgent</span>' : "") + "</button></li>"; }).join("") + "</ul>"; }
  $(".g-not").innerHTML = title("Notices", P.not) + letters(D.notices.slice(1, 4));
  /* only what is wrong or changed; calm notices wait further down */
  $(".g-need").innerHTML = '<div class="ct"><h2>Needs attention</h2></div><ul class="need2"><li><button type="button" data-n="0" aria-expanded="false">' + ph("warning-circle", "fill") + "<span>Practical moved to Lab 4</span>" + ph("caret-right", "", "go") + '</button></li><li><a href="' + P.att + '">' + ph("warning-circle", "fill") + "<span>Project attendance is short</span>" + ph("caret-right", "", "go") + "</a></li></ul>";
  /* with exams near, the two exam papers lead */
  $(".g-quick").innerHTML = "<h2>Quick links</h2>" + [["Hall ticket", "ql-hall-ticket", "#"], ["Exam timetable", "ql-exam-timetable", P.exam], ["Fee receipt", "ql-fee-receipt", P.fees], ["Marksheet", "ql-results", P.res]].map(function (d) { return d[2] === "#" ? '<button type="button" data-hall aria-expanded="false">' + art(d[1]) + d[0] + "</button>" : '<a href="' + d[2] + '">' + art(d[1]) + d[0] + "</a>"; }).join("");
  function hallPanel() { panel("hall", ["Hall ticket", "Harsh Pandey, Roll 8"], facts([["4 Jan", "Foundations VII, 10 am, Main hall, C 14"], ["6 Jan", "Communication VII, 10 am, Main hall, B 9"], ["8 Jan", "Data Mining, 10 am, Block A, 22"], ["11 Jan", "Cloud Computing, 10 am, Main hall, D 3"], ["13 Jan", "Project viva, 11 am, Lab 4"]]), '<a class="btn alt" href="' + P.exam + '">Exam timetable</a>'); mark("[data-hall]"); }

  /* ---------- leave */
  function blank() { return { date: "", classes: [], reason: "", file: [] }; }
  var V = { leave: blank() };
  function chips(f, o, on) { return '<div class="set" role="group">' + o.map(function (x) { return '<button type="button" class="chip" data-set="' + f + '" data-v="' + x + '" aria-pressed="' + (on.indexOf(x) > -1) + '">' + x + "</button>"; }).join("") + "</div>"; }
  function fld(l, c, id) { return '<div class="fld">' + (id ? '<label for="' + id + '">' + l + "</label>" : '<span class="lb">' + l + "</span>") + c + "</div>"; }
  function status(s) { var g = SIGN[s]; return '<span class="st k-' + g[0] + (s === "Sending" ? " spin" : "") + '">' + ph(g[1]) + s + "</span>"; }
  function form(day, keep) { if (!SENT.leave && !touched.leave && !keep) { V.leave = blank(); V.leave.date = day || ""; } var v = V.leave;
    if (SENT.leave) { panel("leave", ["Leave form", ""], facts([["Status", status("Waiting for approval")], ["Day", long(parse(v.date))], ["Classes", v.classes.map(full).join(", ")], ["Reason", esc(v.reason)], ["File", v.file[0] || "None"]]), '<button class="btn alt" type="button" data-undo>Take back</button>'); return marks(); }
    var d = v.date && info(parse(v.date)), l = d && d.list ? d.list.map(function (c) { return c.short; }).filter(function (c, i, a) { return c !== "Lunch" && a.indexOf(c) === i; }) : [];
    panel("leave", ["Leave form", ""], fld("Which day?", '<input class="field" id="f-date" type="date" min="2026-12-01" max="2027-01-31" value="' + v.date + '">', "f-date") + fld("Which classes?", l.length ? chips("classes", l, v.classes) : '<p class="k">' + (v.date ? "No classes on that day" : "Choose the day first") + "</p>") + fld("Why?", '<textarea class="field" id="f-reason" rows="3">' + esc(v.reason) + "</textarea>", "f-reason") + fld("Attach from your documents", chips("file", ["Medical certificate"], v.file)), '<button class="btn" type="button" data-send>Send form</button>'); check(); marks(); if (!keep) $(v.date ? ".in .chip" : ".in .field").focus({ preventScroll: true }); }
  function check() { var v = V.leave, b = $("[data-send]"); if (b) b.disabled = !(v.date && v.classes.length && v.reason.trim()); }
  function send() { var v = V.leave; ask("Send this leave form?", long(parse(v.date)) + ", " + v.classes.map(full).join(" and "), "Send", "Go back", function () { SENT.leave = 1; delete touched.leave; shut(); cards(); toast("Leave form sent", "data-undo"); }); }

  /* ---------- submitting, and one assignment */
  function submitView() { var l = work.filter(todo); panel("w", ["Submit work", l.length ? "Due Sunday 20 December, 11:59 pm" : "Everything due is handed in"], l.length ? '<div class="fld"><span class="lb">Which assignment?</span><div class="pick">' + l.map(function (a) { return '<button type="button" class="chip" data-w="' + a.id + '" data-stay>' + a.subject + "</button>"; }).join("") + "</div></div>" : "", l.length ? '<button class="btn" type="button" disabled>' + ph("upload-simple") + "Submit</button>" : '<a class="btn alt" href="' + P.work + '">All assignments</a>'); mark(".head [data-work]"); }
  function one(i) { var a = work[i], s = state(a), p = a.phase, can = todo(a) || p, busy = p === "go" || p === "ok", f = { go: ["is-go", "circle-notch", "Sending"], ok: ["is-ok", "check", "Submitted"], no: ["is-no", "arrow-clockwise", "Try again"] }[p] || ["", "upload-simple", "Submit"];
    panel("w" + i, [a.subject, a.title], facts([["Status", status(s)], ["Due", long(parse(a.due)) + ", 11:59 pm"]].concat(a.mark ? [["Marks", a.mark + " / 20"]] : [], a.file && (!can || busy) ? [["File", a.file]] : [])) + (a.ask ? '<p class="bd">' + a.ask + "</p>" : "") + (can && !busy ? fld("Your file", '<button class="field pickf" type="button" data-file="' + i + '"><span>' + (a.pick ? a.file : "No file chosen") + "</span><b>" + (a.pick ? "Change" : "Choose file") + "</b></button>") : "") + (a.why ? '<p class="warn">' + a.why + "</p>" : ""), can ? '<button class="btn ' + f[0] + '" type="button" data-up="' + i + '"' + (a.pick || p ? "" : " disabled") + ">" + ph(f[1]) + f[2] + "</button>" : '<a class="btn alt" href="' + P.work + '">All assignments</a>'); marks(); }
  function step(a, p) { a.phase = p; cards(); if (view === "w" + a.id) one(a.id); tell(a.subject + ": " + state(a)); }
  var at = 0; file.onchange = function () { var f = file.files[0], a = work[at]; if (!f) return; a.pick = f; a.phase = a.why = ""; a.file = esc(f.name); cards(); one(at); $("[data-up]").focus(); };
  function submit(a) { var f = a.pick; a.why = ""; step(a, "go"); setTimeout(function () { var bad = !navigator.onLine ? "You are offline. Connect and try again." : f.size > 25 * 1048576 ? "This file is over 25 MB. Choose a smaller one." : ""; if (bad) { a.why = bad; return step(a, "no"); } a.status = "Submitted"; a.pick = null; step(a, "ok"); setTimeout(function () { step(a, ""); }, 1800); }, 1100); }

  /* ---------- a notice */
  function notice(i) { var a = D.notices[i]; panel("n" + i, [a.title, ""], facts([["From", a.from], ["Sent", a.date]].concat(a.tag ? [["Mark", '<span class="warn">Urgent</span>']] : [])) + '<p class="bd">' + a.body + "</p>", '<a class="btn alt" href="' + P.not + '">All notices</a>'); marks(); }

  /* ---------- search by everyday words */
  var BANK = [["Attendance", "present absent bunk 75", "", P.att], ["Results", "marks sgpa grade marksheet score", "", P.res], ["Fees", "pay dues money receipt", "", P.fees], ["Assignments", "homework submit due work project", "", P.work], ["Notices", "announcement message circular news", "", P.not], ["Apply leave", "sick medical absent holiday form", 'data-leave'], ["Exam timetable", "exams dates schedule practical", "", "student-exam-timetable.html"], ["Timetable", "classes schedule lecture room", "", "student-schedule.html"], ["Hall ticket", "admit card exam", "", "#"], ["Calendar", "events holidays dates", "", "student-calendar.html"], ["Courses", "subjects syllabus", "", "student-courses.html"], ["Certificates", "bonafide character document", "", "#"], ["Who to contact", "help phone office teacher", "", "#"]].concat(D.notices.map(function (n, i) { return [n.title, "", 'data-n="' + i + '"', "", "Notice"]; }));
  var q = $("#q"), hits = $(".hits"); q.oninput = function () { var t = q.value.trim().toLowerCase(); hits.hidden = !t; if (!t) return; var l = BANK.map(function (b) { var n = b[0].toLowerCase(); return [n.indexOf(t) === 0 ? 0 : n.indexOf(t) > -1 ? 1 : b[1].split(" ").some(function (w) { return w.indexOf(t) === 0; }) ? 2 : 9, b]; }).filter(function (x) { return x[0] < 9; }).sort(function (a, b) { return a[0] - b[0]; }).slice(0, 6); hits.innerHTML = l.length ? l.map(function (x) { var b = x[1]; return b[3] ? '<a href="' + b[3] + '">' + b[0] + "</a>" : '<button type="button" ' + b[2] + ">" + b[0] + (b[4] ? "<span>" + b[4] + "</span>" : "") + "</button>"; }).join("") : "<p>Nothing found. Try another word.</p>"; };
  $(".find").onsubmit = function (e) { e.preventDefault(); var f = $("a,button", hits); if (!hits.hidden && f) f.click(); };

  document.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); q.focus(); } if (e.key === "Escape" && !sure.open) { e.preventDefault(); if (!hits.hidden) hits.hidden = true; else if (!box.hidden) leave(); } });
  document.addEventListener("click", function (e) { var g = function (s) { return e.target.closest(s); }, x; if (g(".sure")) return; if (!g(".panel")) pressed = g("button,a,tr[data-row]");
    if (g(".hits button,.hits a")) { hits.hidden = true; q.value = ""; } else if (!g(".find")) hits.hidden = true; if (g(".toast")) { toastOff(); pressed = null; }
    /* the timetable and calendar keep working while the panel is open; empty space closes it */
    if (g(".panel .x") || !box.hidden && !pressed && !g(".panel,.find,.toast")) return leave();
    var go = function (id, f) { if (view === id && !anim) return; if (box.hidden || anim) f(); else leave(f); };
    if (x = g("[data-tf]")) { pickt = x.dataset.tf; cards(); $('[data-tf="' + pickt + '"]').focus({ preventScroll: true }); return; }
    if (x = g("[data-leave]")) { var day = x.dataset.leave; go("leave", function () { form(day); }); } else if (g("[data-send]")) send(); else if (g("[data-undo]")) { delete SENT.leave; touched.leave = 1; cards(); form(); }
    else if (x = g("[data-set]")) { var f = x.dataset.set, v = V.leave, on = x.getAttribute("aria-pressed") !== "true"; v[f] = v[f].filter(function (y) { return y !== x.dataset.v; }); if (on) v[f].push(x.dataset.v); x.setAttribute("aria-pressed", on); touched.leave = 1; check(); }
    else if (x = g("[data-file]")) { at = +x.dataset.file; file.value = ""; file.click(); } else if (x = g("[data-up]")) submit(work[+x.dataset.up]); else if (g("[data-work]")) go("w", submitView); else if (x = g("[data-w]")) { var w = +x.dataset.w; go("w" + w, function () { one(w); }); } else if (x = g("[data-n]")) { var n = +x.dataset.n; go("n" + n, function () { notice(n); }); }
    else if (g("[data-hall]")) go("hall", hallPanel);
    else if (x = g("[data-ev]")) { var ei = +x.dataset.ev; go("e" + ei, function () { eventPanel(ei); }); }
    else if (x = g("[data-d]")) { var dk = x.dataset.d; go("d" + dk, function () { dayPanel(dk); }); } });
  box.addEventListener("input", function (e) { var v = V.leave; touched.leave = 1; if (e.target.id === "f-date") { v.date = e.target.value; v.classes = []; form("", true); $("#f-date").focus(); } else { v.reason = e.target.value; check(); } });
  addEventListener("beforeunload", function (e) { if (touched.leave || work.some(function (a) { return a.pick; })) e.preventDefault(); });
  Object.assign(window.CT, { ph: ph, esc: esc, long: long, full: full, bank: BANK, tip: tip, tipAt: tipAt, busy: function () { return !box.hidden && !anim; }, leave: leave, shut: shut, panel: panel, mark: mark, facts: facts, ask: ask, toast: toast, toastOff: toastOff,
    open: function (id, f) { if (view === id && !anim) return; if (box.hidden || anim) f(); else leave(f); }, openLeave: function (day) { this.open("leave", function () { form(day); }); }, due: function (n) { return work.some(function (a) { return a.subject === n && todo(a); }); }, leaveState: function () { return SENT.leave ? "Waiting for approval" : touched.leave ? "Draft saved" : "Not sent"; } });
  nowCard(); cards();
})();
