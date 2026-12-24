/* The frame: the black bar, the second menu and the pages. The final design has one second menu (menu 3). ?compare=1 also offers the earlier menus for comparison. */
(function () {
  var D = window.OV, CT = window.CT, root = document.documentElement, $ = function (s) { return document.querySelector(s); }, ph = CT.ph, REVIEW = !!root.dataset.compare;
  /* the product's own pages for a college student, by section and group: name, address, everyday words, earlier design page.
     Hostel shows where the institution uses it, Transport for students who ride a bus */
  var S = {
    Home: { icon: "house", groups: [["", [["Overview", "home", "start dashboard"], ["New request", "request", "ask apply correction"], ["My requests", "requests", "status answer"], ["Grievance", "grievance", "complaint problem"], ["Certificates", "certificates", "bonafide character document"]]], ["Messages", [["Notices", "notices", "announcement message circular news", "student-announcements.html"], ["Forms and surveys", "forms", "fill survey"], ["Calendar", "calendar", "events holidays dates", "student-calendar.html"], ["Who to contact", "contact", "help phone office teacher"]]]] },
    Academics: { icon: "chalkboard", groups: [["Classroom", [["Attendance and topics", "attendance", "present absent bunk 75"], ["Course discussion", "discussion", "doubts questions chat"], ["Courses", "courses", "subjects syllabus academics"], ["Projects", "projects", "final year"], ["Certification courses", "certification", "nptel online"], ["Schedule", "schedule", "timetable classes lecture room", "student-schedule.html"], ["Assignments", "assignments", "homework submit due work"]]], ["Exams", [["Exam timetable", "exams", "dates practical hall ticket admit"], ["Tests", "tests", "quiz online"], ["Results", "results", "marks sgpa grade marksheet score backlog revaluation"], ["Graduation", "graduation", "degree credits"]]], ["Insights", [["Course surveys", "surveys", "opinion"], ["Course feedback", "feedback", "rate teacher"]]]] },
    Profile: { icon: "user", groups: [["Records", [["Personal details", "details", "profile photo address phone"], ["My portfolio", "portfolio", "resume achievements"], ["ID card", "idcard", "identity"]]], ["Care", [["Leave", "leave", "sick medical absent holiday event sports"]]]] },
    Fees: { icon: "receipt", groups: [["", [["Fees", "fees", "pay dues money receipt"], ["Scholarships", "scholarships", "aid money"]]]] },
    Campus: { icon: "buildings", groups: [["", [["Library", "library", "books loan fine"], ["Hostel", "hostel", "room mess"], ["Transport", "transport", "bus route"]]]] } };
  /* what a student opens every day, in the order of the day: the first group in every section */
  var DAILY = ["schedule", "attendance", "assignments", "results", "exams", "fees"];
  /* the System page has its own second menu: its parts, then the example pages */
  var SECS = Object.keys(S); if (window.SYSTEM) S.System = { groups: window.SYSTEM };
  var ALL = {}; Object.keys(S).forEach(function (s) { S[s].groups.forEach(function (g) { g[1].forEach(function (p) { ALL[p[1]] = { name: p[0], id: p[1], sec: s, words: p[2], page: p[3] }; }); }); });
  
  var TALK = "talk.html", OUTSIDE = '<span class="sr">, opens in a new page</span>', ALIAS = { academics: "courses", profile: "details", campus: "library" };
  function first(s) { return S[s].groups[0][1][0][1]; }
  var FROM = {}; Object.keys(ALL).forEach(function (k) { if (ALL[k].page && ALL[k].page !== "solo") FROM[ALL[k].page] = k; }); FROM["student-details.html"] = "details"; FROM["student-attendance.html"] = "attendance"; FROM["student-results.html"] = "results";
  var USUAL = ["schedule", "attendance", "assignments", "results", "exams", "courses"];
  var START = window.SYSTEM ? "s-base" : "home", now = START, menu = 3, folds = {};
  function a(id, inner, extra) { return '<a href="#' + id + '"' + (id === now ? ' aria-current="page"' : "") + (extra || "") + ">" + inner + "</a>"; }

  function menus() { if (window.SYSFRAME && window.SYSFRAME(now)) return; var sec = ALL[now].sec, g = S[sec].groups, side = $(".side"), tabs = $(".tabs"), keep = side.scrollTop;
    if (!$(".rail a")) $(".rail").innerHTML = '<span class="vu" aria-hidden="true">VU</span>' + SECS.map(function (s) { return '<a href="#' + first(s) + '" data-s="' + s + '">' + ph(S[s].icon, "", "off") + ph(S[s].icon, "fill", "on") + s + "</a>"; }).join("") + '<a class="out1" href="' + TALK + '" target="_blank" rel="noopener">' + ph("chat-text") + "<span>TALK" + ph("arrow-square-out") + "</span>" + OUTSIDE + "</a>";
    document.querySelectorAll(".rail [data-s]").forEach(function (x) { if (x.dataset.s === sec) x.setAttribute("aria-current", "true"); else x.removeAttribute("aria-current"); });
    var link = function (p) { return a(p[1], p[0]); }, flat = [].concat.apply([], g.map(function (x) { return x[1]; }));
    if (sec === "Academics") { var top = USUAL.map(function (id) { return flat.find(function (p) { return p[1] === id; }); }), rest = g.map(function (x) { return [x[0], x[1].filter(function (p) { return USUAL.indexOf(p[1]) < 0; })]; }).filter(function (x) { return x[1].length; });
      tabs.innerHTML = top.map(link).join("") + (USUAL.indexOf(now) < 0 ? a(now, ALL[now].name) : "") + '<div class="pop"><button type="button" aria-expanded="false" aria-controls="morepages">More pages' + ph("caret-down") + '</button><div class="pages" id="morepages" hidden>' + rest.map(function (x) { return "<div><p>" + x[0] + "</p>" + x[1].map(link).join("") + "</div>"; }).join("") + "</div></div>"; }
    else tabs.innerHTML = flat.map(link).join("");
    if (menu === 2) side.innerHTML = g.map(function (x) { var l = x[1].map(function (p) { return a(p[1], p[0]); }).join(""); return x[0] ? '<details data-g="' + x[0] + '"' + (folds[x[0]] ? "" : " open") + "><summary>" + x[0] + ph("caret-down") + "</summary>" + l + "</details>" : l; }).join("");
    if (menu === 3) side.innerHTML = (sec === "System" ? "" : "<div>" + DAILY.map(function (d) { return a(d, ALL[d].name); }).join("") + "</div>") + g.map(function (x) { var l = x[1].filter(function (p) { return DAILY.indexOf(p[1]) < 0; }); return l.length ? "<div><h2>" + (x[0] || sec) + "</h2>" + l.map(link).join("") + "</div>" : ""; }).join("");
    side.scrollTop = keep; }

  /* ---------- views */
  function blankPage(p) { return '<div class="pg-h"><h1>' + p.name + '</h1></div><section class="ph2"><p>' + (p.page ? "This page is not redrawn in the new design yet." : "This page has no design yet.") + "</p>" + (p.page ? '<a class="btn" data-out href="' + p.page + '">Open the earlier design</a>' : "") + "</section>"; }
  function show(hash, still) { var id = hash.split("/")[0]; id = ALIAS[id] || id; if (!ALL[id]) { id = START; hash = "/" + id; } if (hash.indexOf("/") > -1) history.replaceState(null, "", "#" + id); /* older links to #results/details and the like open the one page */ now = id; var home = id === "home", v = $("#view"); $("#home").hidden = !home; v.hidden = home; KIT.reset(); if (!home) { v.innerHTML = ""; if (Object.prototype.hasOwnProperty.call(window.PAGES, id) && ["log", "weeks", "sgpa", "cls"].indexOf(id) < 0) window.PAGES[id](v); else v.innerHTML = blankPage(ALL[id]); } if (ALL[id].page === "solo") root.dataset.solo = 1; else delete root.dataset.solo; document.title = ALL[id].name + ", CampusTwin"; menus(); CT.tip.hidden = true; if (!still) scrollTo({ top: CT.back && Y[id] || 0, behavior: "instant" }); CT.back = false; }

  /* ---------- the switcher changes the menu only: page, open panel and place on the page stay */
  
  function setMenu(m, start) { var mark = null, top = 0; if (!start) { var l = [].slice.call(document.querySelectorAll("#home .card,#view .card,.head,.pg-h")).filter(function (e) { return e.offsetParent && e.getBoundingClientRect().bottom > 180; }); mark = scrollY > 0 && l[0]; top = mark ? mark.getBoundingClientRect().top : 0; }
    menu = m; root.dataset.menu = m; $(".side").innerHTML = ""; menus(); if (!REVIEW) return; try { localStorage.setItem("ct-menu2", m); } catch (e) {} var u = new URL(location.href); u.searchParams.set("menu", m); history.replaceState(null, "", u); window.menuSwitch(m, setMenu, true); if (mark) scrollBy({ top: mark.getBoundingClientRect().top - top, behavior: "instant" }); }
  function more(open, back) { var b = $(".pop button"); if (!b) return; b.setAttribute("aria-expanded", open); $(".pages").hidden = !open; if (back) b.focus(); }
  document.addEventListener("click", function (e) { var b = e.target.closest(".pop button"); if (b) more($(".pages").hidden); else if (!e.target.closest(".pages")) more(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $(".pages") && !$(".pages").hidden) { e.stopPropagation(); more(false, true); } }, true);
  $(".side").addEventListener("toggle", function (e) { if (e.target.dataset.g) folds[e.target.dataset.g] = !e.target.open; }, true);
  document.addEventListener("click", function (e) { var l = e.target.closest("a[href]"); if (!l || l.closest(".mswitch") || l.hasAttribute("data-out") || e.ctrlKey || e.metaKey) return; var h = l.getAttribute("href"), id = h[0] === "#" ? h.slice(1) : FROM[h]; if (h === "#") return e.preventDefault(); if (h === "#main" || !id) return; e.preventDefault(); if (window.SYSTEM && (ALL[id.split("/")[0]] || {}).sec !== "System") return location.href = "dashboard.html#" + id; if (id.split("/")[0] === now) return; var bk = l.hasAttribute("data-back"), go = function () { CT.go(id, bk); }, n = dirty(); if (n) return stay(n, go); if (CT.busy()) CT.leave(go); else go(); });
  /* leaving a page keeps its place, so the arrow back returns to it; marks not saved are asked about first */
  var Y = {}; CT.go = function (id, bk) { var s = $("#view [data-dirty]"); if (s) s.dataset.dirty = ""; Y[now] = scrollY; CT.back = !!bk; location.hash = id; };
  function dirty() { var s = $("#view [data-dirty]"); return s ? +s.dataset.dirty : 0; }
  function stay(n, go) { CT.ask("Leave without saving?", n === 1 ? "1 mark is not saved." : n + " marks are not saved.", "Keep entering", "Leave", function () {}, go); }
  addEventListener("beforeunload", function (e) { if (dirty()) e.preventDefault(); });
  addEventListener("hashchange", function () { var n = dirty(), id = location.hash.slice(1); if (n && id !== now) { history.pushState(null, "", "#" + now); return stay(n, function () { CT.go(id); }); } show(location.hash.slice(1) || START); });
  /* search finds every page by its everyday words */
  CT.bank.unshift(["Apply leave", "sick medical absent holiday form", "data-leave"], ["Hall ticket", "admit card exam", 'data-go="hall"'], ["Grade card", "marksheet marks result", 'data-go="gradecard"'], ["TALK", "talk forum students", "", TALK, "", 1]); Object.keys(ALL).reverse().forEach(function (k) { CT.bank.unshift([ALL[k].name, ALL[k].words, "", "#" + k, ALL[k].sec]); });
  var want = 3; if (REVIEW) { want = +new URLSearchParams(location.search).get("menu"); try { want = want || +localStorage.getItem("ct-menu2"); } catch (e) {} if ([1, 2, 3].indexOf(want) < 0) want = 3; }
  var first0 = location.hash.slice(1) || START; now = first0.split("/")[0]; now = ALIAS[now] || now; if (!ALL[now]) now = START; setMenu(want, true); show(first0, true);
})();
