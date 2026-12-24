/* Student dashboard, sample data. Everything opens and works on this one page; nothing is saved. */
(function () {
  var D = window.OV, $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var calm = matchMedia("(prefers-reduced-motion:reduce)"), ART = "../assets/art/", MOOD = "../assets/moods/";
  var MON = "January February March April May June July August September October November December".split(" "), DAY = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
  /* the one set of result signs: a filled circle with a white mark. Alone in lists, with its word for screen readers and on hover; beside its word in the side panel */
  var SIG = { Present: "ok", Paid: "ok", Accepted: "ok", Approved: "ok", Submitted: "ok", Checked: "ok", Revised: "ok", Supplied: "ok", Absent: "no", Declined: "no", Overdue: "no", Failed: "no", "On leave": "leave" };
  function sig(s, quiet) { var g = SIG[s]; return '<span class="sig ' + g + '"' + (quiet ? ' aria-hidden="true"' : ' role="img" aria-label="' + s + '" title="' + s + '"') + ">" + ph("sign-" + g) + "</span>"; }
  /* a sign when a picture is enough, otherwise the word alone; full: sign and word */
  function said(s, full) { return SIG[s] && !full && s !== "Failed" ? sig(s) : '<span class="st">' + (SIG[s] ? sig(s, 1) : "") + s + "</span>"; }
  function ph(n, w, c) { return '<svg class="ph ' + (c || "") + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#' + (w || "bold") + "-" + n + '"/></svg>'; }
  /* files: one icon by real type, from the family of the institution's sign-in. Google, Microsoft, or ours where there is neither (assets/icons/files/SOURCES.md) */
  var EXT = { pdf: ["pdf", "PDF"], xlsx: ["xlsx", "Excel"], xls: ["xlsx", "Excel"], csv: ["csv", "CSV"], docx: ["docx", "Word"], doc: ["docx", "Word"], pptx: ["pptx", "PowerPoint"], ppt: ["pptx", "PowerPoint"], mp4: ["video", "Video"], mov: ["video", "Video"], webm: ["video", "Video"], mp3: ["audio", "Sound"], m4a: ["audio", "Sound"], wav: ["audio", "Sound"], zip: ["zip", "ZIP"], jpg: ["photo", "Picture"], jpeg: ["photo", "Picture"], png: ["photo", "Picture"], webp: ["photo", "Picture"], txt: ["txt", "Text"] }, FAM = "google";
  function fsrc(k, big) { return "../assets/icons/files/" + (FAM === "microsoft" ? "microsoft/" + (big ? 32 : 24) : FAM) + "/" + k + (FAM === "google" ? ".png" : ".svg"); }
  function ftype(name, big) { var c = "ft" + (big ? " big" : ""), e = (/\.([a-z0-9]+)$/i.exec(name) || ["", ""])[1].toLowerCase(), t = EXT[e] || ["genericfile", "File"], own = /^(?:https:\/\/)?docs\.google\.com\/(document|spreadsheets|presentation|forms)/i.exec(name); if (own) { own = { d: ["docs", "Docs"], s: ["sheets", "Sheets"], p: ["slides", "Slides"], f: ["forms", "Forms"] }[own[1][0].toLowerCase()]; return '<img class="' + c + '" src="../assets/icons/files/google/' + own[0] + '.png" alt="Google ' + own[1] + '">'; } if (/^(https:\/\/)?(drive|docs)\.google\.com\//i.test(name)) return '<img class="' + c + '" src="../assets/icons/files/google-drive.png" alt="File in Google Drive">';
    return '<img class="' + c + '" data-ft="' + t[0] + '" src="' + fsrc(t[0], big) + '" alt="' + t[1] + '">'; }
  function family(f) { if (f) { FAM = f; $$("img[data-ft]").forEach(function (i) { i.src = fsrc(i.dataset.ft, i.classList.contains("big")); }); } return FAM; }
  function filed(name, link) { return '<span class="fn">' + ftype(name) + "<span>" + name + "</span></span>"; }
  /* the icons are put into the page once, so they stay when the connection drops */
  ["bold", "fill"].forEach(function (w) { fetch("../assets/icons/huge/" + w + ".svg").then(function (r) { return r.text(); }).then(function (t) { var d = document.createElement("div"); d.hidden = true; d.innerHTML = t.replace(/id="/g, 'id="' + w + "-"); document.body.append(d); }); });
  function art(n) { return '<img src="' + ART + n + '.png" alt="">'; }
  function esc(t) { var n = document.createElement("i"); n.textContent = t; return n.innerHTML; }
  function key(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function parse(k) { var p = k.split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
  function plus(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function long(d) { return DAY[d.getDay()] + " " + d.getDate() + " " + MON[d.getMonth()]; }
  function short(k) { var d = parse(k); return d.getDate() + " " + MON[d.getMonth()].slice(0, 3); }
  function facts(o) { return '<table class="dt facts"><tbody>' + o.map(function (x) { return '<tr><th scope="row">' + x[0] + "</th><td>" + x[1] + "</td></tr>"; }).join("") + "</tbody></table>"; }
  function tell(t) { $("#live").textContent = t; }
  function title(t, page) { return '<div class="ct"><h2>' + (page ? '<a class="tl" href="' + page + '">' + t + ph("caret-right") + "</a>" : t) + "</h2></div>"; }
  var P = { att: "#attendance", res: "#results", work: "#assignments", not: "#notices", fees: "#fees", exam: "#exams" };
  $(".bell").innerHTML = ph("bell"); $(".panel .x").innerHTML = ph("x") + "Close"; $(".find").insertAdjacentHTML("afterbegin", ph("magnifying-glass")); $(".head [data-leave]").innerHTML = ph("calendar-minus") + "Apply leave"; $(".head [data-work]").innerHTML = ph("upload-simple") + "Submit work";

  /* ---------- one side panel for leave, submitting, an assignment and a notice.
     It takes the page's right column, so the rest of the page stays in view and in use beside it.
     It opens from the height of the control that was pressed, and that control stays marked. */
  var box = $(".panel"), pb = $(".pb"), sure = $(".sure"), from = null, pressed = null, view = "", touched = {}, anim;
  function band() { if (!from || !document.contains(from)) return "inset(0)"; var o = from.getBoundingClientRect(), b = box.getBoundingClientRect(), t = Math.max(0, Math.min(b.height - 40, o.top - b.top)), h = Math.max(0, b.height - Math.max(o.bottom - b.top, t + 40)); return "inset(" + t + "px 0 " + h + "px 0)"; }
  function unroll(back) { if (calm.matches) return null; return box.animate([{ clipPath: band(), transform: "translateX(36px)", opacity: 0 }, { opacity: 1, offset: .4 }, { clipPath: "inset(0)", transform: "none", opacity: 1 }], { duration: back ? 170 : 280, easing: back ? "ease-in" : "cubic-bezier(.16,1,.3,1)", direction: back ? "reverse" : "normal" }); }
  function mark(sel) { $$("[aria-expanded=true]").forEach(function (e) { e.setAttribute("aria-expanded", "false"); }); if (sel) $$(sel).forEach(function (e) { e.setAttribute("aria-expanded", "true"); }); }
  function panel(id, head, body, foot) { var was = !box.hidden && !anim; if (!was || id !== view) from = pressed && document.contains(pressed) ? pressed : document.activeElement; view = id; pb.innerHTML = '<header><h2 id="pt">' + head[0] + "</h2>" + (head[1] ? "<p>" + head[1] + "</p>" : "") + '</header><div class="in">' + body + "</div>" + (foot ? "<footer>" + foot + "</footer>" : ""); var paper = !!pb.querySelector(".doc"); box.classList.toggle("papers", paper); document.body.classList.toggle("wide", paper);
    if (was) return; if (anim) { anim.onfinish = null; anim.cancel(); anim = null; } box.hidden = false; document.body.classList.add("beside"); unroll(); }
  function shut() { if (box.hidden || anim) return; var end = function () { anim = null; box.hidden = true; }; view = ""; mark(); document.body.classList.remove("beside"); var f = from && document.contains(from) ? from : $("main .btn"); f.focus({ preventScroll: true }); anim = unroll(true); if (anim) anim.onfinish = end; else end(); }
  /* the only dialog: a short question */
  function ask(t, l, yes, no, then, other) { sure.innerHTML = '<h2 id="st">' + t + "</h2><p>" + l + '</p><div class="end"><button class="btn" type="button" value="1">' + yes + '</button><button class="btn low" type="button" value="2">' + no + "</button></div>"; sure.onclick = function (e) { var b = e.target.closest("button"); if (e.target === sure) return sure.close(); if (!b) return; sure.close(); if (b.value === "1") then(); else if (other) other(); }; sure.showModal(); }
  /* nothing typed or chosen is lost by accident */
  function leave(next) { next = next || shut; var id = view; if (id === "leave" && touched.leave && !SENT.leave) return ask("Leave without sending?", "This leave request has not been sent.", "Go back", "Leave", function () {}, function () { delete touched.leave; V.leave = blank(); next(); });
    var a = id.indexOf("w") === 0 && work[+id.slice(1)]; if (a && a.pick && !a.phase) return ask("Leave without submitting?", a.subject + " has not been handed in.", "Go back", "Leave", function () {}, function () { a.pick = null; next(); }); next(); }
  var toastT = 0; function toastOff() { clearTimeout(toastT); $(".toast").hidden = true; } function toast(t, attr, word) { var o = $(".toast"); o.innerHTML = sig("Submitted", 1) + "<span>" + t + '</span><button type="button" ' + attr + ">" + (word || "Undo") + "</button>"; o.hidden = false; clearTimeout(toastT); toastT = setTimeout(toastOff, 12000); }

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
    $(".g-today").innerHTML = '<div class="ct"><h2>Classes today</h2></div><div class="day"><div class="on"><div class="who"><img class="face" src="' + MOOD + "xl/" + c.mood + '.webp" alt=""><div><h3>' + c.name + "</h3><p>" + c.room + ", " + c.by + '</p></div></div><div class="run"><b>45</b> min left<div class="bar" role="img" aria-label="10 of 55 minutes done"><i></i></div><p><span>' + pm(c.at) + "</span><span>" + pm(ENDS[D.now]) + '</span></p></div></div><ol class="cls" aria-label="Next">' + l.slice(D.now + 1, D.now + 5).map(function (x) { return classRow(x, x.by ? x.room : ""); }).join("") + '<li><button class="foot" type="button" data-d="' + T + '" aria-expanded="false">All 8 classes' + ph("caret-right") + "</button></li></ol></div>"; }
  function dayPanel(k) { var d = parse(k), f = info(d), is = k === T, m = f.m || {}, a = m.missed || [], l = m.leave || [];
    if (f.free) panel("d" + k, [long(d), f.free.title], (f.free.title === f.free.note ? "" : "<p>" + f.free.note + "</p>") + '<div class="free">' + art(f.free.art) + "</div>");
    else panel("d" + k, [long(d), is ? "2 present, 1 on now, 5 to come" : f.past ? 8 - a.length - l.length + " of 8 present" : "8 classes"], '<ol class="cls">' + f.list.map(function (x) { return classRow(x, { miss: 'Absent', leave: "On leave" }[x.st] || (x.by ? x.room : "")); }).join("") + "</ol>"); marks(); }

  /* ---------- the month: a dot under a day that has something on it, its name on hover, focus or a press.
     Sample dates agree with the Calendar page, the exam timetable and the assignments; exam hours are on the timetable */
  var ON = { "2026-12-15": "Guest lecture: careers in the digital economy", "2026-12-17": "Sports day", "2026-12-20": "3 assignments due", "2026-12-23": "Laboratory VII practical, 11 am", "2026-12-25": "Christmas", "2027-01-01": "New Year", "2027-01-04": "Foundations VII exam, 10 am", "2027-01-06": "Communication VII exam, 10 am", "2027-01-08": "Data Mining exam, 10 am", "2027-01-11": "Cloud Computing exam, 10 am", "2027-01-13": "Project viva, 11 am" }, MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], shows = new Date(today.getFullYear(), today.getMonth(), 1);
  function month() { var y = shows.getFullYear(), m = shows.getMonth(), pad = (shows.getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), h = "";
    for (var i = 1; i <= n; i++) { var d = new Date(y, m, i), k = key(d), e = ON[k], a = ' style="grid-column:' + ((pad + i - 1) % 7 + 1) + '"', c = k === T ? ' class="now" aria-current="date"' : "", s = i + " " + MON[m]; h += e ? "<button type=\"button\"" + a + c + ' data-on="' + e + '" aria-label="' + s + ", " + e + '"><b>' + i + "</b></button>" : "<span" + a + c + "><b>" + i + "</b></span>"; }
    $(".mon h3").textContent = MON[m] + " " + y; $(".days").innerHTML = h; }
  $(".g-cal").innerHTML = title("Calendar", "student-calendar.html") + '<div class="mon"><h3 aria-live="polite"></h3><button type="button" data-mon="-1" aria-label="Previous month">' + ph("caret-left") + '</button><button type="button" data-mon="1" aria-label="Next month">' + ph("caret-right") + '</button></div><div class="wk" aria-hidden="true">' + ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (d) { return "<span>" + d + "</span>"; }).join("") + '</div><div class="days"></div>';
  function onDay(e) { var b = e.target.closest("[data-on]"); if (!b) return tip.hidden = true; var r = b.getBoundingClientRect(); tipAt(b.dataset.on, r.left + r.width / 2, r.top + 8); }
  ["pointerover", "focusin", "click"].forEach(function (t) { $(".g-cal").addEventListener(t, function (e) { var b = e.target.closest("[data-mon]"); if (t === "click" && b) { shows.setMonth(shows.getMonth() + +b.dataset.mon); month(); } onDay(e); }); });
  ["pointerleave", "focusout"].forEach(function (t) { $(".g-cal").addEventListener(t, function () { tip.hidden = true; }); });
  month();

  /* ---------- charts. Each answers one question; hover or tap gives the exact figures. */
  var tip = $(".tip"); function tipAt(html, x, y) { tip.innerHTML = html; tip.hidden = false; var w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + "px"; tip.style.top = y - tip.offsetHeight - 12 + "px"; }
  /* the two charts are drawn by pages.js, which holds the class log */
  /* the focus ring is for the keyboard only */
  addEventListener("keydown", function (e) { if (e.key === "Tab" || /^Arrow/.test(e.key)) document.documentElement.dataset.kb = 1; }, true); addEventListener("pointerdown", function () { delete document.documentElement.dataset.kb; }, true);
  window.CT = Object.assign(window.CT || {}, { title: title, said: said, sig: sig, tip: tip, tipAt: tipAt, ph: ph, ftype: ftype, family: family });
  $(".g-att").innerHTML = title("Attendance", P.att) + KIT.fig({ fig: "88%", ok: "<em>" + D.attendance.present + " of " + D.attendance.total + " classes</em>" }) + '<div class="plot2"></div>';
  /* is SGPA rising or falling? */
  $(".g-res").innerHTML = title("SGPA by semester", P.res) + KIT.fig({ fig: "7.8", delta: .2, from: "from semester 5" }) + '<div class="plot2"></div>';
  addEventListener("scroll", function () { tip.hidden = true; }, { passive: true });

  /* ---------- to do, figures, notices, documents */
  var IS = { "Not started": "Not submitted", "Draft saved": "Not submitted", Graded: "Checked", Missed: "Overdue" };
  var work = D.work.map(function (a, i) { return Object.assign({ id: i }, a, { status: IS[a.status] || a.status }); }), file = $("#file"), SENT = {};
  function todo(a) { return a.status === "Not submitted" || a.status === "Overdue"; }
  function state(a) { return a.phase === "go" ? "Sending" : a.phase === "no" ? "Failed" : a.status; }
  /* the round button at the end of every row that opens details; here the whole row is the button, so it is only drawn */
  var ROUND = '<span class="rd" aria-hidden="true">' + ph("caret-right") + "</span>";
  function line(attr, name, s) { return '<li><button type="button" class="row" aria-expanded="false" ' + attr + "><b>" + name + "</b>" + status(s) + ROUND + "</button></li>"; }
  var BRIEF = { "Foundations VII": "Scheduling algorithms", "Laboratory VII": "Lab record, 9 to 12", "Communication VII": "Project proposal" };
  /* The exams as the thing every student carries in: the hall ticket for the first paper, with the next papers on the stub. */
  var pickt = "due";
  function cards() { 
    /* the summary answers "how much, and what kind"; pressing a count shows only those below */
    var L = { due: work.filter(function (a) { return a.due >= T && (todo(a) || a.phase); }), late: work.filter(function (a) { return a.due < T && (todo(a) || a.phase); }) };
    var row = function (a) { return line('data-w="' + a.id + '"', BRIEF[a.subject] && a.due >= T ? BRIEF[a.subject] : a.subject + ", " + a.title, state(a)); };
    $(".g-todo").innerHTML = title("To do", P.work) + '<div class="sum" role="group" aria-label="Show">' + [["due", "Due<i> Sunday</i>"], ["late", "Overdue"]].map(function (x) { var n = L[x[0]].length; return '<button type="button" data-tf="' + x[0] + '" aria-pressed="' + (pickt === x[0]) + '"' + (x[0] === "due" && n ? ' aria-label="Due, ' + n + ', on Sunday"' : "") + "><b" + (x[0] === "late" && n ? ' class="red"' : "") + ">" + n + "</b><span>" + x[1] + "</span></button>"; }).join("") + '</div><ul class="list">' + (L[pickt].length ? L[pickt].map(row).join("") : '<li class="none">Nothing here</li>') + "</ul>"; if (view) marks(); if (window.CT && CT.changed) CT.changed(); }
  function marks() { mark(view === "leave" ? "[data-leave]" : view[0] === "w" ? '[data-w="' + view.slice(1) + '"]' : view[0] === "d" ? '[data-d="' + view.slice(1) + '"]' : view[0] === "n" ? '[data-n="' + view.slice(1) + '"]' : ""); }
  function letters(l) { return '<ul class="msgs">' + l.map(function (n) { return '<li><button type="button" aria-expanded="false" data-n="' + D.notices.indexOf(n) + '" title="' + n.from + '">' + (n.person ? '<img src="' + ART + 'dp-student-male.webp" alt="">' : '<span class="orb o-' + n.orb + '"></span>') + "<span" + (n.tag ? ' class="hot"' : "") + ">" + n.title + "</span>" + (n.tag ? '<span class="sr">Urgent</span>' : "") + ROUND + "</button></li>"; }).join("") + "</ul>"; }
  /* one list, urgent first */
  $(".g-not").innerHTML = title("Notices", P.not) + '<ul class="msgs hotlist"><li><button type="button" data-n="0" aria-expanded="false" title="Exam office">' + ph("warning-circle", "fill", "go2") + '<span class="hot">Practical moved to Lab 4</span>' + ROUND + '</button></li><li><a href="' + P.att + '">' + ph("warning-circle", "fill", "go2") + '<span class="hot">Attendance short in Project</span>' + ROUND + '</a></li></ul>' + letters(D.notices.slice(1, 3));
  /* quick links: eight equal blocks, one press each; with exams near, the exam papers lead */
  $(".g-quick").innerHTML = "<ul>" + [["Hall ticket", "ql-hall-ticket", "", 'data-go="hall"'], ["Exam timetable", "ql-exam-timetable", P.exam], ["Assignments", "kpi-assignments", P.work], ["Attendance", "kpi-attendance", P.att], ["Results", "kpi-average", P.res], ["Pay fees", "act-pay-fees", P.fees], ["Fee receipt", "ql-fee-receipt", "", 'data-go="receipt"'], ["Grade card", "ql-results", "", 'data-go="gradecard"']].map(function (l) { return "<li>" + (l[3] ? '<button type="button" ' + l[3] + ' aria-expanded="false">' : '<a href="' + l[2] + '">') + art(l[1]) + "<span>" + l[0] + "</span>" + (l[3] ? "</button>" : "</a>") + "</li>"; }).join("") + "</ul>";

  /* ---------- leave */
  var KINDS = ["Leave", "Medical leave", "Event or sports"], LEAVES = [{ from: "2026-12-10", to: "2026-12-10", kind: "Medical leave", reason: "Fever", file: "Medical certificate", status: "Approved" }];
  function blank() { return { kind: "Leave", from: "", to: "", reason: "", file: "" }; }
  var V = { leave: blank() };
  function chips(f, o, on) { return '<div class="set one" role="group" aria-label="Kind">' + o.map(function (x) { return '<button type="button" class="chip" data-set="' + f + '" data-v="' + x + '" aria-pressed="' + (x === on) + '">' + x + "</button>"; }).join("") + "</div>"; }
  function fld(l, c, id, req) { if (req) l += '<span class="req" aria-hidden="true">*</span><span class="sr">, required</span>'; return '<div class="fld">' + (id ? '<label for="' + id + '">' + l + "</label>" : '<span class="lb">' + l + "</span>") + c + "</div>"; }
  function filef(k, name) { return '<button class="field pickf" type="button" data-file="' + k + '"><span>' + (name ? filed(name) : "No file chosen") + "</span><b>" + (name ? "Change" : "Choose file") + "</b></button>"; }
  function bad(t) { return '<p class="warn">' + ph("warning-circle", "fill") + t + "</p>"; }
  function status(s, full) { return s === "Sending" ? '<span class="st spin">' + ph("circle-notch") + s + "</span>" : said(s, full); }
  function span(v) { return v.from === v.to ? long(parse(v.from)) : short(v.from) + " to " + short(v.to); }
  function leaveFacts(v) { return facts([["Status", status(v.status, 1)], ["Dates", span(v)], ["Kind", v.kind], ["Reason", esc(v.reason)]].concat(v.file ? [["Proof", filed(v.file)]] : [])); }
  function form(keep) { if (!SENT.leave && !touched.leave && !keep) V.leave = blank(); var v = V.leave;
    if (SENT.leave) { panel("leave", ["Leave", ""], leaveFacts(SENT.leave), '<button class="btn low" type="button" data-undo>Take back</button>'); return marks(); }
    panel("leave", ["Apply leave", ""], fld("Kind", chips("kind", KINDS, v.kind), "", 1) + '<div class="two">' + fld("From", '<input class="field" id="f-from" type="date" value="' + v.from + '">', "f-from", 1) + fld("To", '<input class="field" id="f-to" type="date" value="' + v.to + '">', "f-to", 1) + "</div>" + fld(v.kind === KINDS[2] ? "The event and your part in it" : "Reason", '<textarea class="field" id="f-reason" rows="3">' + esc(v.reason) + "</textarea>", "f-reason", 1) + (v.kind === KINDS[0] ? "" : fld(v.kind === KINDS[1] ? "Medical certificate" : "Certificate or letter from the event", filef("leave", v.file), "", 1)), '<button class="btn" type="button" data-send>Send</button>'); check(); marks(); if (!keep) $(".in .chip[aria-pressed=true]").focus({ preventScroll: true }); }
  function check() { var v = V.leave, b = $("[data-send]"); if (b) b.disabled = !(v.from && v.to && v.to >= v.from && v.reason.trim() && (v.kind === KINDS[0] || v.file)); }
  function send() { var v = V.leave; ask("Send this leave request?", v.kind + ", " + span(v), "Send", "Go back", function () { SENT.leave = Object.assign({ status: "Waiting for approval" }, v); delete touched.leave; shut(); cards(); toast("Leave request sent", "data-undo"); }); }

  /* ---------- submitting, and one assignment */
  function submitView() { var l = work.filter(todo); panel("w", ["Submit work", l.length ? "" : "Everything due is handed in"], l.length ? '<div class="fld"><span class="lb">Which assignment?<span class="req" aria-hidden="true">*</span><span class="sr">, required</span></span><div class="pick">' + l.map(function (a) { return '<button type="button" class="chip" data-w="' + a.id + '" data-stay>' + a.subject + ", " + (a.due < T ? "overdue" : "due " + short(a.due)) + "</button>"; }).join("") + "</div></div>" : "", l.length ? '<button class="btn" type="button" disabled>' + ph("upload-simple") + "Submit</button>" : '<a class="btn" href="' + P.work + '">All assignments</a>'); mark(".head [data-work]"); }
  function one(i) { var a = work[i], s = state(a), p = a.phase, can = todo(a) || p, busy = p === "go" || p === "ok", old = $("[data-act1]"), was = old && old.dataset.act1 === String(i) ? old.dataset.s : p || "";
    panel("w" + i, [a.subject, a.title], facts([["Status", status(s, 1)], ["Due", long(parse(a.due)) + ", 11:59 pm"]].concat(a.mark ? [["Marks", "<b>" + a.mark + "</b> out of 20"]] : [], a.file && (!can || busy) ? [["File", filed(a.file)]] : [], a.link && (!can || busy) ? [["Link", filed(esc(a.link))]] : [], a.note && (!can || busy) ? [["Note", esc(a.note)]] : [])) + (a.ask ? '<p class="bd">' + a.ask + "</p>" : "") + (can && !busy ? fld("Your file or a link", filef(i, a.pick && a.file) + '<input class="field" style="margin-top:8px" id="f-link" type="url" inputmode="url" aria-label="Link to your work" placeholder="https://" value="' + esc(a.link || "") + '">', "", 1) + fld("Note for the teacher", '<textarea class="field" id="f-note" rows="2">' + esc(a.note || "") + "</textarea>", "f-note") : "") + (a.why ? bad(a.why) : ""), can ? act('data-act1="' + i + '" data-up="' + i + '"' + (a.pick || a.link || p ? "" : " disabled"), was) : '<a class="btn" href="' + P.work + '">All assignments</a>'); marks(); var b = $("[data-act1]"); if (b) { acts(b, was); if (was !== (p || "")) { b.offsetWidth; acts(b, p || ""); } } }
  /* one button, four states: ready, working, done, failed. acts() changes the state with a short fade */
  function act(attr, s, w) { w = w || ["Submit", "Sending", "Submitted", "Try again"]; return '<button class="btn" type="button" data-s="" ' + attr + '><span class="stk">' + [["", ph("upload-simple")], ["go", ph("circle-notch")], ["ok", sig("Submitted", 1)], ["no", ph("arrow-clockwise")]].map(function (x, i) { return '<span class="' + x[0] + '"><i>' + x[1] + "</i>" + w[i] + "</span>"; }).join("") + "</span></button>"; }
  function acts(b, s) { b.dataset.s = s; b.classList.remove("is-go", "is-ok", "is-no"); if (s) b.classList.add("is-" + s); if (s === "go" || s === "ok") b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled"); [].forEach.call(b.firstChild.children, function (x, i) { x.classList.toggle("on", ["", "go", "ok", "no"][i] === s); }); }
  function step(a, p) { a.phase = p; cards(); if (view === "w" + a.id) one(a.id); tell(a.subject + ": " + state(a)); }
  var at = 0; file.onchange = function () { var f = file.files[0], a = work[at]; if (!f) return; if (at === "leave") { V.leave.file = esc(f.name); touched.leave = 1; return form(true); } a.pick = f; a.phase = a.why = ""; a.file = esc(f.name); cards(); one(at); $("[data-up]").focus(); };
  function submit(a) { var f = a.pick; a.why = ""; step(a, "go"); setTimeout(function () { var bad = !navigator.onLine ? "You are offline. Connect and try again." : f && f.size > 25 * 1048576 ? "This file is over 25 MB. Choose a smaller one." : ""; if (bad) { a.why = bad; return step(a, "no"); } a.status = a.due < T ? "Late" : "Submitted"; a.pick = null; step(a, "ok"); setTimeout(function () { step(a, ""); }, 1800); }, 1100); }

  /* ---------- a notice */
  function notice(i) { var a = D.notices[i]; panel("n" + i, [a.title, ""], facts([["From", a.from], ["Sent", a.date]].concat(a.tag ? [["Mark", '<span class="warn">' + ph("warning-circle", "fill") + "Urgent</span>"]] : [])) + '<p class="bd">' + a.body + "</p>", '<a class="btn" href="' + P.not + '">All notices</a>'); marks(); }

  /* ---------- search by everyday words */
  var BANK = D.notices.map(function (n, i) { return [n.title, "", 'data-n="' + i + '"', "", "Notice"]; });
  var q = $("#q"), hits = $(".hits"); q.oninput = function () { var t = q.value.trim().toLowerCase(); hits.hidden = !t; if (!t) return; var l = BANK.map(function (b) { var n = b[0].toLowerCase(); return [n.indexOf(t) === 0 ? 0 : n.indexOf(t) > -1 ? 1 : b[1].split(" ").some(function (w) { return w.indexOf(t) === 0; }) ? 2 : 9, b]; }).filter(function (x) { return x[0] < 9; }).sort(function (a, b) { return a[0] - b[0]; }).slice(0, 6); hits.innerHTML = l.length ? l.map(function (x) { var b = x[1]; return b[3] ? '<a href="' + b[3] + (b[5] ? '" target="_blank" rel="noopener">' + b[0] + '<span class="sr">opens in a new page</span>' + ph("arrow-square-out") : '">' + b[0]) + "</a>" : '<button type="button" ' + b[2] + ">" + b[0] + (b[4] ? "<span>" + b[4] + "</span>" : "") + "</button>"; }).join("") : "<p>Nothing found. Try another word.</p>"; };
  $(".find").onsubmit = function (e) { e.preventDefault(); var f = $("a,button", hits); if (!hits.hidden && f) f.click(); };

  document.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); q.focus(); } if (e.key === "Escape" && !sure.open) { e.preventDefault(); if (!hits.hidden) hits.hidden = true; else if (!box.hidden) leave(); } });
  document.addEventListener("click", function (e) { var g = function (s) { return e.target.closest(s); }, x; if (g(".sure") || e.target === file) return; if (!g(".panel")) { pressed = g("button,a,tr[data-row]"); if (pressed && pressed.tagName === "TR") pressed = $("button", pressed); }
    if (g(".hits button,.hits a")) { hits.hidden = true; q.value = ""; } else if (!g(".find")) hits.hidden = true; if (g(".toast")) { toastOff(); pressed = null; }
    /* the timetable and calendar keep working while the panel is open; empty space closes it */
    if (g(".panel .x") || !box.hidden && !pressed && !g(".panel,.find,.toast")) return leave();
    var go = function (id, f) { if (view === id && !anim) return; if (box.hidden || anim) f(); else leave(f); };
    if (x = g("[data-tf]")) { pickt = x.dataset.tf; cards(); $('[data-tf="' + pickt + '"]').focus({ preventScroll: true }); return; }
    if (x = g("[data-leave]")) go("leave", function () { form(); }); else if (g("[data-send]")) send(); else if (g("[data-undo]")) { delete SENT.leave; touched.leave = 1; cards(); if (view === "leave") form(true); else go("leave", function () { form(true); }); }
    else if (x = g("[data-set]")) { V.leave.kind = x.dataset.v; V.leave.file = ""; touched.leave = 1; form(true); $(".chip[aria-pressed=true]").focus({ preventScroll: true }); }
    else if (x = g("[data-file]")) { at = x.dataset.file === "leave" ? "leave" : +x.dataset.file; file.accept = at === "leave" ? "application/pdf,image/jpeg,image/png" : ""; file.value = ""; file.click(); } else if (x = g("[data-up]")) { if (!x.hasAttribute("aria-disabled")) submit(work[+x.dataset.up]); } else if (g("[data-work]")) go("w", submitView); else if (x = g("[data-w]")) { var w = +x.dataset.w; go("w" + w, function () { one(w); }); } else if (x = g("[data-n]")) { var n = +x.dataset.n; go("n" + n, function () { notice(n); }); }
    else if (x = g("[data-d]")) { var dk = x.dataset.d; go("d" + dk, function () { dayPanel(dk); }); } });
  box.addEventListener("input", function (e) { var v = V.leave, k = e.target.id.slice(2), a = view[0] === "w" && work[+view.slice(1)]; if (view === "leave") { touched.leave = 1; v[k] = e.target.value; if (k === "from" && !v.to) $("#f-to").value = v.to = v.from; check(); } else if (a) { a[k] = e.target.value.trim(); $("[data-up]").disabled = !(a.pick || a.link); } });
  addEventListener("beforeunload", function (e) { if (touched.leave || work.some(function (a) { return a.pick; })) e.preventDefault(); });
  Object.assign(window.CT, { ROUND: ROUND, work: work, state: state, status: status, openWork: function (i) { this.open("w" + i, function () { one(i); }); }, ph: ph, esc: esc, long: long, full: full, bank: BANK, tip: tip, tipAt: tipAt, busy: function () { return !box.hidden && !anim; }, leave: leave, shut: shut, panel: panel, mark: mark, facts: facts, work: work, state: state, ask: ask, toast: toast, toastOff: toastOff,
    open: function (id, f) { if (view === id && !anim) return; if (box.hidden || anim) f(); else leave(f); }, act: act, acts: acts, fld: fld, short: short, span: span, leaveFacts: leaveFacts, leaves: function () { return (SENT.leave ? [SENT.leave] : []).concat(LEAVES); }, due: function (n) { return work.some(function (a) { return a.subject === n && todo(a); }); } });
  nowCard(); cards();
})();
