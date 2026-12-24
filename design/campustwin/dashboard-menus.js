/* The three menus around one page. */
(function () {
  var D = window.OV, CT = window.CT, root = document.documentElement, $ = function (s) { return document.querySelector(s); }, ph = CT.ph;
  /* the real student pages, by section and group: name, address, everyday words, existing design page */
  var S = {
    Home: { icon: "house", groups: [["", [["Overview", "home", "start dashboard"], ["New request", "request", "ask apply"], ["Grievance", "grievance", "complaint problem"], ["Certificates", "certificates", "bonafide character document"]]], ["Messages", [["Notices", "notices", "announcement message circular news", "student-announcements.html"], ["Forms and surveys", "forms", "fill survey"], ["Calendar", "calendar", "events holidays dates", "student-calendar.html"], ["Who to contact", "contact", "help phone office teacher"]]]] },
    Academics: { icon: "chalkboard", groups: [["", [["Overview", "academics", "studies subjects progress"]]], ["Classroom", [["Courses", "courses", "subjects syllabus", "student-courses.html"], ["Projects", "projects", "final year"], ["Certification courses", "certification", "nptel online"], ["Course discussion", "discussion", "doubts questions chat"], ["Attendance and topics", "attendance", "present absent bunk 75"], ["Schedule", "schedule", "timetable classes lecture room", "student-schedule.html"], ["Assignments", "assignments", "homework submit due work", "student-homework.html"]]], ["Exams", [["Graduation", "graduation", "degree credits"], ["Results", "results", "marks sgpa grade marksheet score"], ["Exam timetable", "exams", "dates practical hall ticket admit", "student-exam-timetable.html"], ["Tests", "tests", "quiz online"]]], ["Insights", [["Course surveys", "surveys", "opinion"], ["Course feedback", "feedback", "rate teacher"]]]] },
    Profile: { icon: "graduation-cap", groups: [["", [["Profile", "profile", "photo address details roll", "student-details.html"]]]] },
    Fees: { icon: "receipt", groups: [["", [["Fees", "fees", "pay dues money receipt", "student-fees.html"], ["Scholarships", "scholarships", "aid money"]]]] },
    Campus: { icon: "buildings", groups: [["", [["Campus", "campus", "hostel bus library mess"]]]] },
    TALK: { icon: "chat-text", groups: [["", [["TALK", "talk", "forum students"]]]] } };
  var HEAD = { Home: "house", Academics: "chalkboard", Students: "graduation-cap", Fees: "receipt", Campus: "buildings", Staff: "user-check", Settings: "circle", TALK: "chat-text" }, head = /role=head/.test(location.search);
  /* what a student opens every day, in the order of the day, each with today's figure */
  var DAILY = [["schedule", "calendar-dots", "45 min"], ["attendance", "user-check", "88%"], ["assignments", "notebook", "3", 1], ["results", "chart-bar", "7.8"], ["exams", "exam", "4 Jan"], ["fees", "receipt", "₹0"]];
  var ALL = {}; Object.keys(S).forEach(function (s) { S[s].groups.forEach(function (g) { g[1].forEach(function (p) { ALL[p[1]] = { name: p[0], id: p[1], sec: s, words: p[2], page: p[3] }; }); }); });
  function first(s) { return S[s].groups[0][1][0][1]; }
  var FROM = {}; Object.keys(ALL).forEach(function (k) { if (ALL[k].page) FROM[ALL[k].page] = k; }); FROM["student-attendance.html"] = "attendance"; FROM["student-results.html"] = "results";
  var USUAL = ["academics", "schedule", "attendance", "assignments", "results", "exams", "courses"];
  var now = "home", menu = 1, folds = {};
  function a(id, inner, extra) { return '<a href="#' + id + '"' + (id === now ? ' aria-current="page"' : "") + (extra || "") + ">" + inner + "</a>"; }

  function menus() { var sec = ALL[now].sec, g = S[sec].groups, side = $(".side"), tabs = $(".tabs"), keep = side.scrollTop;
    $(".rail").innerHTML = '<span class="vu" aria-hidden="true">VU</span>' + Object.keys(head ? HEAD : S).map(function (s) { return '<a href="#' + (S[s] ? first(s) : now) + '"' + (s === sec ? ' aria-current="true"' : "") + ">" + ph(head ? HEAD[s] : S[s].icon, s === sec ? "fill" : "") + s + "</a>"; }).join("");
    var link = function (p) { return a(p[1], p[0]); }, flat = [].concat.apply([], g.map(function (x) { return x[1]; }));
    if (sec === "Academics") { var top = USUAL.map(function (id) { return flat.find(function (p) { return p[1] === id; }); }), rest = g.map(function (x) { return [x[0], x[1].filter(function (p) { return USUAL.indexOf(p[1]) < 0; })]; }).filter(function (x) { return x[1].length; });
      tabs.innerHTML = top.map(link).join("") + (USUAL.indexOf(now) < 0 ? a(now, ALL[now].name) : "") + '<div class="pop"><button type="button" aria-expanded="false" aria-controls="morepages">More pages' + ph("caret-down") + '</button><div class="pages" id="morepages" hidden>' + rest.map(function (x) { return "<div><p>" + x[0] + "</p>" + x[1].map(link).join("") + "</div>"; }).join("") + "</div></div>"; }
    else tabs.innerHTML = flat.map(link).join("");
    if (menu === 2) side.innerHTML = g.map(function (x) { var l = x[1].map(function (p) { return a(p[1], p[0]); }).join(""); return x[0] ? '<details data-g="' + x[0] + '"' + (folds[x[0]] ? "" : " open") + "><summary>" + x[0] + ph("caret-down") + "</summary>" + l + "</details>" : l; }).join("");
    if (menu === 3) { var day = DAILY.map(function (d) { return d[0]; }); side.innerHTML = DAILY.map(function (d) { return a(d[0], ph(d[1], d[0] === now ? "fill" : "") + "<span>" + ALL[d[0]].name + "</span>" + '<em class="' + (d[3] ? "need" : "") + '">' + d[2] + "</em>"); }).join("") + g.map(function (x) { var l = x[1].filter(function (p) { return day.indexOf(p[1]) < 0; }); return l.length ? "<h2>" + (x[0] || sec) + "</h2>" + l.map(function (p) { return a(p[1], "<span>" + p[0] + "</span>"); }).join("") : ""; }).join(""); }
    side.scrollTop = keep; }

  /* ---------- views */
  function blankPage(p) { return '<div class="pg-h"><h1>' + p.name + '</h1></div><section class="ph2"><p>' + (p.page ? "This page is not redrawn in the new design yet." : "This page has no design yet.") + "</p>" + (p.page ? '<a class="btn" data-out href="' + p.page + '">Open the earlier design</a>' : "") + "</section>"; }
  function show(hash, still) { var id = hash.split("/")[0]; if (!ALL[id]) id = "home"; if (hash.indexOf("/") > 0) history.replaceState(null, "", "#" + id); /* older links to #results/details and the like open the one page */ now = id; var home = id === "home", v = $("#view"); $("#home").hidden = !home; v.hidden = home; KIT.reset(); if (!home) { v.innerHTML = ""; if (window.PAGES[id]) window.PAGES[id](v); else v.innerHTML = blankPage(ALL[id]); } document.title = ALL[id].name + ", CampusTwin"; menus(); CT.tip.hidden = true; if (!still) scrollTo({ top: 0, behavior: "instant" }); }

  /* ---------- the switcher changes the menu only: page, open panel and place on the page stay */
  
  function setMenu(m, start) { var mark = null, top = 0; if (!start) { var l = [].slice.call(document.querySelectorAll("#home .card,#view .card,.head,.pg-h")).filter(function (e) { return e.offsetParent && e.getBoundingClientRect().bottom > 180; }); mark = scrollY > 0 && l[0]; top = mark ? mark.getBoundingClientRect().top : 0; }
    menu = m; root.dataset.menu = m; $(".side").innerHTML = ""; menus(); try { localStorage.setItem("ct-menu2", m); } catch (e) {} var u = new URL(location.href); u.searchParams.set("menu", m); history.replaceState(null, "", u); window.menuSwitch(m, setMenu, true); if (mark) scrollBy({ top: mark.getBoundingClientRect().top - top, behavior: "instant" }); }
  function more(open, back) { var b = $(".pop button"); if (!b) return; b.setAttribute("aria-expanded", open); $(".pages").hidden = !open; if (back) b.focus(); }
  document.addEventListener("click", function (e) { var b = e.target.closest(".pop button"); if (b) more($(".pages").hidden); else if (!e.target.closest(".pages")) more(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $(".pages") && !$(".pages").hidden) { e.stopPropagation(); more(false, true); } }, true);
  $(".side").addEventListener("toggle", function (e) { if (e.target.dataset.g) folds[e.target.dataset.g] = !e.target.open; }, true);
  document.addEventListener("click", function (e) { var l = e.target.closest("a[href]"); if (!l || l.closest(".mswitch") || l.hasAttribute("data-out") || e.ctrlKey || e.metaKey) return; var h = l.getAttribute("href"), id = h[0] === "#" ? h.slice(1) : FROM[h]; if (h === "#") return e.preventDefault(); if (h === "#main" || !id) return; e.preventDefault(); if (id.split("/")[0] === (location.hash.slice(1) || "home")) return; var go = function () { location.hash = id; }; if (CT.busy()) CT.leave(go); else go(); });
  addEventListener("hashchange", function () { show(location.hash.slice(1) || "home"); });
  /* search finds every page by its everyday words */
  CT.bank.splice(0, CT.bank.length - D.notices.length); CT.bank.unshift(["Apply leave", "sick medical absent holiday form", "data-leave"], ["Hall ticket", "admit card exam", 'data-go="hall"']); Object.keys(ALL).reverse().forEach(function (k) { CT.bank.unshift([ALL[k].name, ALL[k].words, "", "#" + k, ALL[k].sec]); });
  var want = +new URLSearchParams(location.search).get("menu"), old = 0; try { old = +localStorage.getItem("ct-menu2"); } catch (e) {}
  var first0 = location.hash.slice(1) || "home"; now = ALL[first0.split("/")[0]] ? first0.split("/")[0] : "home"; setMenu([1, 2, 3].indexOf(want) > -1 ? want : [1, 2, 3].indexOf(old) > -1 ? old : 1, true); show(first0, true);
})();
