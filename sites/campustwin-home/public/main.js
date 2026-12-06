/* CampusTwin marketing site. No dependencies. Animations run only while visible. */
(() => {
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DPR = Math.min(devicePixelRatio || 1, 2);
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const wait = (ms) => new Promise((r) => setTimeout(r, RM ? 0 : ms));
  const onView = (el, fn, threshold = 0.3) => new IntersectionObserver(([e], o) => { if (e.isIntersecting) { fn(); o.disconnect(); } }, { threshold }).observe(el);
  const show = (d) => requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add("in")));

  /* nav border once scrolled */
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("scrolled", scrollY > 8);
  onScroll(); addEventListener("scroll", onScroll, { passive: true });

  /* demo links preselect the institution type */
  $$("[data-type]").forEach((a) => a.addEventListener("click", () => {
    const sel = document.querySelector("#contactForm select[name=type]");
    if (sel) sel.value = a.dataset.type;
  }));

  /* every enquiry is emailed to the office through FormSubmit */
  const LEAD_TO = "https://formsubmit.co/ajax/office@neuralai.in";
  const sendLead = (fields) => fetch(LEAD_TO, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(Object.assign({ _template: "table", _captcha: "false", "Page": location.href }, fields))
  }).then((r) => r.ok).catch(() => false);

  /* hero callback: hand the number to the demo form */
  const cb = $("#callbackForm");
  if (cb) cb.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = cb.elements.phone.value.trim();
    const ok = v.replace(/\D/g, "").length >= 10;
    if (!ok) { cb.elements.phone.focus(); return; }
    const f = document.querySelector("#contactForm input[name=phone]"); if (f) f.value = v;
    sendLead({ _subject: "Callback request: " + v, "Request": "Callback from the website hero", "Mobile": v });
    const btn = cb.querySelector("button"); if (btn) { btn.textContent = "We will call you"; btn.disabled = true; }
    document.querySelector("#contact").scrollIntoView({ behavior: "smooth" });
  });

  /* mobile menu */
  const burger = $(".nav-burger");
  if (burger) {
    burger.addEventListener("click", () => document.body.classList.toggle("menu-open"));
    $$(".nav-links a").forEach((x) => x.addEventListener("click", () => document.body.classList.remove("menu-open")));
  }

  /* navigation dropdowns: hover on desktop, tap to toggle */
  $$(".dd").forEach((d) => {
    d.querySelector(".dd-btn").addEventListener("click", () => { const o = d.classList.contains("open"); $$(".dd").forEach((x) => x.classList.remove("open")); d.classList.toggle("open", !o); });
    d.querySelectorAll(".dd-panel a").forEach((a) => a.addEventListener("click", () => d.classList.remove("open")));
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".dd")) $$(".dd").forEach((x) => x.classList.remove("open")); });

  /* demo form: validate, then email the enquiry to the office */
  const form = $("#contactForm"), note = $("#formNote");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const checks = [
      ["name", (v) => v && v.trim().length > 1, "Please enter your name."],
      ["institution", (v) => v && v.trim().length > 1, "Please enter your institution name."],
      ["phone", (v) => v && v.replace(/\D/g, "").length >= 10, "Please enter a 10 digit mobile number."],
      ["email", (v) => v && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()), "Please enter a valid email address, like name@school.in."],
      ["consent", (v) => !!v, "Please tick the box to agree that we may contact you."]
    ];
    const miss = checks.find(([k, test]) => !test(d[k]));
    if (miss) { note.textContent = miss[2]; const el = form.elements[miss[0]]; if (el && el.focus) el.focus(); return; }
    const btn = form.querySelector("button[type=submit]"), label = btn.textContent;
    btn.disabled = true; btn.textContent = "Sending...";
    note.textContent = "";
    sendLead({
      _subject: "Demo request: " + d.institution.trim(),
      "Institution type": d.type, "Name": d.name.trim(), "Institution": d.institution.trim(),
      "Mobile": d.phone.trim(), "Email": d.email.trim(), "Number of students": d.size || "Not given",
      _replyto: d.email.trim(),
      _autoresponse: "Dear " + d.name.trim().split(" ")[0] + ",\n\nThank you for requesting a demo of CampusTwin for " + d.institution.trim() + ". We have received your details and our team will call you on " + d.phone.trim() + " within one working day to fix a time that suits you.\n\nIf you need anything before then, simply reply to this email.\n\nWarm regards,\nTeam CampusTwin"
    }).then((ok2) => {
      btn.disabled = false; btn.textContent = label;
      if (ok2) {
        const done = document.createElement("div");
        done.className = "form-done"; done.setAttribute("role", "status");
        done.innerHTML = '<span class="fd-tick" aria-hidden="true"></span><b>Request received</b><p>Thank you, ' + d.name.trim().split(" ")[0].replace(/[<>&"]/g, "") + '. Our team will call you within one working day.</p><p class="fd-mail">A confirmation has been sent to <strong></strong>.</p><button type="button" class="fd-again">Send another request</button>';
        done.querySelector("strong").textContent = d.email.trim();
        form.reset(); form.hidden = true; form.after(done);
        done.querySelector(".fd-again").addEventListener("click", () => { done.remove(); form.hidden = false; note.textContent = ""; });
      }
      else note.textContent = 'Could not send right now. Please try again in a moment.';
    });
  });

  /* shared animation loop (~30fps, only for elements on screen) */
  const live = new Set();
  const whenVisible = (el, fn) => new IntersectionObserver(([e]) => (e.isIntersecting ? live.add(fn) : live.delete(fn)), { rootMargin: "100px" }).observe(el);
  let last = 0;
  (function loop(t) { if (t - last > 33) { last = t; live.forEach((fn) => fn(t / 1000)); } requestAnimationFrame(loop); })(0);
  const fit = (cv) => {
    const r = cv.getBoundingClientRect();
    cv.width = Math.max(1, Math.round(r.width * DPR)); cv.height = Math.max(1, Math.round(r.height * DPR));
    const ctx = cv.getContext("2d"); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    return { ctx, w: r.width, h: r.height };
  };

  /* hero: rising red mosaic that lifts toward the cursor */
  const RISE = ["#fde4e7", "#fbc7ce", "#f8a0ab", "#f66b7c", "#f43a50", "#f40f29", "#d20c23", "#a8081b"];
  const COLS = [], EV = { c: -1 };
  (function rise(cv) {
    if (!cv) return;
    EV.cell = innerWidth < 760 ? 12 : 16; EV.cv = cv;
    let g = fit(cv); new ResizeObserver(() => (g = fit(cv))).observe(cv);
    const cell = innerWidth < 760 ? 12 : 16, gap = 2;
    const m = { x: -1e4, y: -1e4, k: 0 };
    cv.addEventListener("pointermove", (e) => { const r = cv.getBoundingClientRect(); m.x = e.clientX - r.left; m.y = e.clientY - r.top; });
    cv.addEventListener("pointerleave", () => (m.x = -1e4));
    const draw = (t) => {
      const { ctx, w, h } = g; ctx.clearRect(0, 0, w, h);
      m.k += ((m.x > -1e3 ? 1 : 0) - m.k) * 0.12;
      const cols = Math.ceil(w / cell) + 1, rows = Math.ceil(h / cell) + 1;
      for (let c = 0; c < cols; c++) {
        const x = c * cell;
        let hh = 0.42 + 0.16 * Math.sin(c * 0.085 + t * 0.35) + 0.1 * Math.sin(c * 0.21 - t * 0.55) + 0.06 * Math.sin(c * 0.47 + t * 0.9);
        if (m.k > 0.01) { const dx = (x - m.x) / (cell * 9); hh += 0.32 * m.k * Math.exp(-dx * dx); }
        const hc = Math.max(1, Math.min(rows, Math.round(hh * rows)));
        COLS[c] = hc;
        for (let r = 0; r < hc; r++) {
          const n = hash(c, r);
          if (r >= hc - 2 && n < 0.35 && !(EV.c === c && r === hc - 1)) continue;
          const y = h - (r + 1) * cell;
          let idx = Math.floor((1 - r / hc) * (RISE.length - 1) + (n - 0.5) * 1.6);
          if (m.k > 0.01) { const dx = x - m.x, dy = y - m.y; if (dx * dx + dy * dy < (cell * 5) ** 2) idx -= 2; }
          idx = Math.max(0, Math.min(RISE.length - 1, idx));
          ctx.fillStyle = hash(c + Math.floor(t * 2), r) > 0.985 ? "#ffffff" : RISE[idx];
          if (EV.c === c && r === hc - 1) ctx.fillStyle = "#0a0a0e";
          ctx.fillRect(x, y, cell - gap, cell - gap);
        }
      }
    };
    const frame = (t) => { draw(t); if (EV.onDraw) EV.onDraw(); };
    RM ? draw(3) : whenVisible(cv, frame);
  })($("#riseMosaic"));

  /* hero: the headline follows the visitor's real time of day; blocks in the mosaic are campus events */
  const heroTitle = $("#heroTitle");
  if (heroTitle) {
    const PH = [
      [0, "Backups are complete and tomorrow's fee reminders are scheduled", ["Fee reminder queued for 312 families", "Backup of today's records completed", "Timetable for tomorrow published", "Leave request approved for Ms Rao"]],
      [6, "Transport is live and every route is tracked", ["Bus 4 reached Green Park gate", "Aarav boarded Bus 7 at 6:58 am", "Driver attendance marked on Bus 12", "Route 3 running 4 minutes late, parents told"]],
      [7.5, "Attendance is captured across every campus", ["Class 8 B attendance marked", "Absence alert sent to Diya's parents", "Staff biometric check in: 118 present", "Late arrival logged at the main gate"]],
      [9.5, "Academics, staffing and substitutions are managed in one system", ["Substitute assigned for 6 A, period 3", "Visitor pass issued at reception", "Library book issued to Kabir, 9 C", "Lab booking confirmed for Physics, 11 A"]],
      [12, "Assessment results flow directly into report cards", ["Science unit test marks entered for 8 B", "42 answer sheets marked by AI, 4 flagged", "Report card draft ready for Class 6", "Homework posted for 10 A, Maths"]],
      [14, "Fee collections are reconciled as they arrive", ["Fee of \u20b918,500 received by UPI", "Receipt sent on WhatsApp to Mehta family", "Concession approved for one family", "Late fee waived by the accounts head"]],
      [15.5, "Dispersal is tracked and parents are informed in real time", ["Bus 4 left campus at 3:32 pm", "Aarav dropped at Green Park gate", "Gate pass issued for early pickup", "Parent informed: Bus 9 delayed by 6 minutes"]],
      [17.5, "The day's accounts close with a complete audit trail", ["Day book closed: \u20b96.4 lakh collected", "Bank reconciliation matched 214 entries", "Salary inputs locked for November", "Inventory issue logged for the Chemistry lab"]],
      [19.5, "Tomorrow's timetable, staffing and communication are ready", ["Homework posted for 7 B, English", "Circular for Annual Day sent to parents", "Tomorrow's substitutions planned", "Parent message answered by class teacher"]],
    ];
    const now = () => new Date();
    const phase = () => { const d = now(), hr = d.getHours() + d.getMinutes() / 60; let p = PH[0]; PH.forEach((x) => { if (hr >= x[0]) p = x; }); return p; };
    const fmt = (d) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?([ap])\.?m\.?/i, (m, x) => " " + x.toLowerCase() + "m");
    // estimated actions so far today on a 2,000 student campus: busy in school hours, quiet otherwise
    const rateAt = (hr) => (hr >= 7 && hr < 17 ? 210 : hr >= 6 && hr < 20 ? 60 : 8);
    const countTo = (d) => { const hr = d.getHours() + d.getMinutes() / 60; let n = 0; for (let x = 0; x < hr; x += 0.25) n += rateAt(x) * 15 * Math.min(0.25, hr - x) / 0.25; return Math.round(n); };
    const countEl = $("#heroCount"), tip = $("#mxTip");
    let count = countTo(now()), shown = -1;
    const paint = () => {
      if (!countEl) return;
      countEl.textContent = count.toLocaleString("en-IN");
    };
    paint(); setInterval(paint, 1000);
    if (!RM) setInterval(() => { count += 1 + Math.floor(Math.random() * (rateAt(now().getHours()) / 60)); }, 1000);
    // every few seconds one block turns ink and says what just happened
    let k = 0;
    const event = () => {
      const cv = EV.cv; if (!cv || !tip || !COLS.length) return;
      const w = cv.clientWidth, cell = EV.cell, cols = Math.floor(w / cell);
      const lo = Math.floor(cols * 0.15), hi = Math.floor(cols * 0.85);
      const c = lo + Math.floor(Math.random() * (hi - lo));
      EV.c = c;
      const p = phase(), text = p[2][k++ % p[2].length];
      tip.textContent = text;
      const x = c * cell + (cell - 2) / 2, y = cv.offsetTop + cv.clientHeight - (COLS[c] || 1) * cell;
      const tw = tip.offsetWidth, cx = Math.max(16 + tw / 2, Math.min(w - 16 - tw / 2, x));
      tip.style.left = cx + "px";
      tip.style.top = y - 12 + "px";
      EV.onDraw = () => { tip.style.top = cv.offsetTop + cv.clientHeight - (COLS[c] || 1) * cell - 12 + "px"; };
      tip.style.setProperty("--ax", (x - cx + tw / 2) + "px");
      tip.classList.remove("in"); void tip.offsetWidth; tip.classList.add("in");
    };
    if (!RM) { setTimeout(event, 900); setInterval(event, 3200); }

    // "I run a ..." rewrites the pitch and the demo button
    const SUBS = {
      "School": ["Built for schools that expect the reliability of enterprise software, with AI at its core and data that always stays yours.", "Book a school demo"],
      "College": ["Built for colleges that run on precise processes, with AI at its core and data that always stays yours.", "Book a college demo"],
      "University": ["Built for universities operating at scale across faculties and affiliated colleges, with AI at its core and enterprise security throughout.", "Book a university demo"],
      "Trust or group": ["Built for education groups that need one view across every campus, with AI at its core and control at every level.", "Book a group demo"],
      "Corporate": ["Built for corporate academies that need enterprise reliability, with AI at its core and data that always stays yours.", "Book a corporate demo"],
    };
    const sub = $("#heroSub"), demo = $("#heroDemo");
    $$(".hero-pick button").forEach((b) => b.addEventListener("click", () => {
      $$(".hero-pick button").forEach((x) => x.classList.toggle("on", x === b));
      const [s, cta] = SUBS[b.dataset.p];
      sub.textContent = s; demo.textContent = cta; demo.dataset.type = b.dataset.p;
      const r = document.querySelector(`#contactForm input[name=type][value="${b.dataset.p}"]`); if (r) r.checked = true;
    }));
  }


  /* ───── engineering: data streaming into a rotating neural core ───── */
  const dc = $("#dayCanvas");
  if (dc) {
    let g = fit(dc); new ResizeObserver(() => (g = fit(dc))).observe(dc);
    const PTS = [], LINKS = [];
    const NP = 240, golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < NP; i++) {
      const y = 1 - (i / (NP - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      const j = 0.8 + 0.2 * hash(i, 9);
      PTS.push([Math.cos(th) * r * j, y * j, Math.sin(th) * r * j]);
    }
    for (let i = 0; i < NP; i++) for (let k = i + 1; k < NP; k++) {
      const [a1, b1, c1] = PTS[i], [a2, b2, c2] = PTS[k];
      if ((a1 - a2) ** 2 + (b1 - b2) ** 2 + (c1 - c2) ** 2 < 0.055) LINKS.push([i, k]);
    }
    let parts = [], heat = 0;
    const draw = (time) => {
      const { ctx, w, h } = g;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, R = Math.min(w * 0.26, h * 0.4);

      // survey grid, fading toward the edges
      ctx.lineWidth = 1;
      for (let x = (w / 2) % 32; x < w; x += 32) { const a = 0.05 * (1 - Math.abs(x - cx) / (w / 2)); ctx.strokeStyle = `rgba(246,245,242,${a})`; ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke(); }
      for (let y = (h / 2) % 32; y < h; y += 32) { const a = 0.05 * (1 - Math.abs(y - cy) / (h / 2)); ctx.strokeStyle = `rgba(246,245,242,${a})`; ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke(); }

      // data arrives from every edge and curves into the core
      for (let n = 0; n < 3; n++) {
        const side = Math.floor(Math.random() * 4), u = Math.random();
        const sx = side === 0 ? u * w : side === 1 ? w : side === 2 ? u * w : 0;
        const sy = side === 0 ? 0 : side === 1 ? u * h : side === 2 ? h : u * h;
        parts.push({ sx, sy, t: 0, sp: 0.007 + Math.random() * 0.01, bend: (Math.random() - 0.5) * 0.9, red: Math.random() < 0.18 });
      }
      parts = parts.filter((p) => p.t < 1);
      for (const p of parts) {
        p.t += p.sp;
        const u = p.t * p.t * (3 - 2 * p.t), iu = 1 - u;
        const mx = (p.sx + cx) / 2 + (cy - p.sy) * p.bend, my = (p.sy + cy) / 2 + (p.sx - cx) * p.bend;
        const qx = iu * iu * p.sx + 2 * iu * u * mx + u * u * cx, qy = iu * iu * p.sy + 2 * iu * u * my + u * u * cy;
        const near = Math.hypot(qx - cx, qy - cy) < R * 0.9;
        if (near) { heat = Math.min(1, heat + 0.006); p.t = 1; continue; }
        ctx.fillStyle = p.red ? `rgba(244,15,41,${0.4 + 0.6 * u})` : `rgba(246,245,242,${0.15 + 0.6 * u})`;
        const s2 = 1.5 + u * 2; ctx.fillRect(qx - s2 / 2, qy - s2 / 2, s2, s2);
      }
      heat *= 0.97;

      // the core
      const ay = time * 0.3, ax = 0.3 + Math.sin(time * 0.18) * 0.18;
      const cyA = Math.cos(ay), syA = Math.sin(ay), cxA = Math.cos(ax), sxA = Math.sin(ax);
      const breathe = 1 + 0.03 * Math.sin(time * 1.4) + heat * 0.04;
      const proj = PTS.map(([x, y, z]) => {
        const X = x * cyA + z * syA, Z1 = -x * syA + z * cyA;
        const Y = y * cxA - Z1 * sxA, Z = y * sxA + Z1 * cxA;
        const k = (1 / (1.9 - Z * 0.6)) * 1.45 * breathe;
        return [cx + X * R * k, cy + Y * R * k, Z];
      });
      const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.5);
      gr.addColorStop(0, `rgba(244,15,41,${0.12 + heat * 0.18})`); gr.addColorStop(1, "rgba(244,15,41,0)");
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, R * 1.5, 0, Math.PI * 2); ctx.fill();
      for (const [i, k] of LINKS) {
        const a2 = proj[i], b2 = proj[k], depth = (a2[2] + b2[2] + 2) / 4;
        ctx.strokeStyle = `rgba(246,${245 - heat * 160},${242 - heat * 170},${0.04 + 0.2 * depth})`;
        ctx.beginPath(); ctx.moveTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]); ctx.stroke();
      }
      proj.forEach(([x, y, z], i) => {
        const depth = (z + 1) / 2, pulse = hash(i, Math.floor(time * 4)) > 0.95 - heat * 0.2;
        ctx.fillStyle = pulse ? `rgba(244,15,41,${0.6 + 0.4 * depth})` : `rgba(246,245,242,${0.2 + 0.65 * depth})`;
        const s3 = 1.4 + depth * 2.8; ctx.fillRect(x - s3 / 2, y - s3 / 2, s3, s3);
      });
      // orbit rings
      for (let r2 = 0; r2 < 2; r2++) {
        ctx.strokeStyle = `rgba(246,245,242,${0.07 - r2 * 0.03})`;
        ctx.beginPath(); ctx.ellipse(cx, cy, R * (1.65 + r2 * 0.35), R * (0.42 + r2 * 0.1), -0.3 + Math.sin(time * 0.1) * 0.05, 0, Math.PI * 2); ctx.stroke();
        const o = time * (0.6 - r2 * 0.25) + r2 * 2;
        const ex = Math.cos(o) * R * (1.65 + r2 * 0.35), ey = Math.sin(o) * R * (0.42 + r2 * 0.1), ca = Math.cos(-0.3), sa = Math.sin(-0.3);
        ctx.fillStyle = "#f40f29"; ctx.fillRect(cx + ex * ca - ey * sa - 3, cy + ex * sa + ey * ca - 3, 6, 6);
      }
    };
    RM ? draw(30) : whenVisible(dc, draw);
  }



  /* ───── devices: tablet screen + WhatsApp on the parent's phone ───── */
  const IRAIL = (document.querySelector(".irail") || {}).outerHTML || "";
  const SIDE = (on) => IRAIL + `<div class="app2-side"><b>Aravelle International School</b>${["Dashboard", "Fees", "Attendance", "Transport", "Report cards", "Students", "Staff"].map((x) => `<span class="${x === on ? "on" : ""}">${x}</span>`).join("")}</div>`;
  const WA = '<img src="assets/icons/whatsapp-white.svg" alt="" width="20" height="20" />';
  const DEV = [
    { ipad: `<div class="app2">${SIDE("Fees")}<div class="app2-main"><h5>Fee collection</h5><div class="sub">Term 2 · 2026/27</div>
        <div class="kpis"><div><small>Collected</small><b>₹42.6 L</b></div><div><small>Pending</small><b>₹6.3 L</b></div><div><small>Paid by UPI</small><b>78%</b></div></div>
        <table class="t2"><tr><th>Class</th><th>Students</th><th>Collected</th><th>Pending</th><th>Status</th></tr>
        <tr><td>Class 6</td><td>112</td><td>₹6.1 L</td><td>₹0.4 L</td><td><span class="pill g">On track</span></td></tr>
        <tr><td>Class 7</td><td>108</td><td>₹5.8 L</td><td>₹0.6 L</td><td><span class="pill g">On track</span></td></tr>
        <tr><td>Class 8</td><td>116</td><td>₹5.9 L</td><td>₹1.1 L</td><td><span class="pill a">Reminders sent</span></td></tr>
        <tr><td>Class 9</td><td>104</td><td>₹5.2 L</td><td>₹1.6 L</td><td><span class="pill a">Reminders sent</span></td></tr>
        <tr><td>Class 10</td><td>98</td><td>₹4.9 L</td><td>₹1.8 L</td><td><span class="pill r">Follow up</span></td></tr></table></div></div>`,
      notes: [["wa", "Aravelle International School", "Term 2 fee of ₹18,500 for Aarav is due on 15 November. Pay by UPI: pay.aravelle.edu.in/aarav"], ["wa", "Aravelle International School", "Payment of ₹18,500 received. Your receipt is attached."]] },
    { ipad: `<div class="app2">${SIDE("Attendance")}<div class="app2-main"><h5>Attendance · Class 8 B</h5><div class="sub">Tuesday, 11 November · 32 students</div>
        <div class="att">${["Aarav M", "Ishita R", "Kabir S", "Meera P", "Arjun N", "Diya K", "Vihaan G", "Anaya B", "Reyansh T", "Saanvi J", "Advait C", "Kiara D", "Rohan V", "Tara L", "Neel A", "Myra H", "Dev S", "Zoya F"].map((n, i) => `<div>${n}<i class="${i === 0 ? "ab" : ""}">${i === 0 ? "A" : "P"}</i></div>`).join("")}</div>
        <table class="t2" style="margin-top:14px"><tr><th>Present</th><th>Absent</th><th>Late</th><th>Marked by</th></tr><tr><td>31</td><td>1</td><td>0</td><td>Ms. Anita Rao, 8:06 am</td></tr></table></div></div>`,
      notes: [["wa", "Aravelle International School", "Aarav was marked absent in Class 8 B today. Reply to inform the class teacher."], ["p1", "CampusTwin", "Leave request from Aarav's parent received by Ms. Anita Rao."]] },
    { ipad: `<div class="app2">${SIDE("Transport")}<div class="app2-main"><h5>Live transport</h5><div class="sub">12 buses on route · all on time</div>
        <div class="map"><svg width="100%" height="100%" viewBox="0 0 600 430" preserveAspectRatio="xMidYMid slice">
          ${Array.from({ length: 9 }).map((_, i) => `<line x1="0" x2="600" y1="${i * 52 + 20}" y2="${i * 52 + 40}" stroke="#fff" stroke-width="${i % 3 ? 6 : 12}"/>`).join("")}
          ${Array.from({ length: 8 }).map((_, i) => `<line y1="0" y2="430" x1="${i * 84 + 10}" x2="${i * 84 - 30}" stroke="#fff" stroke-width="${i % 2 ? 6 : 12}"/>`).join("")}
          <path d="M40 380 C 120 330, 110 260, 200 240 S 340 220, 330 150 S 420 70, 560 60" fill="none" stroke="#1958a6" stroke-width="5" stroke-linecap="round"/>
          <circle cx="330" cy="150" r="13" fill="#1958a6"/><circle cx="330" cy="150" r="22" fill="#1958a6" fill-opacity=".18"/>
          <circle cx="560" cy="60" r="8" fill="#1c1c21"/><circle cx="40" cy="380" r="8" fill="#1c1c21"/></svg></div></div></div>`,
      notes: [["wa", "Aravelle International School", "Bus 4 is 6 minutes away from Green Park Gate. Driver: Ramesh, 98XXX XX310."], ["wa", "Aravelle International School", "Aarav has boarded Bus 4 at 7:12 am."]] },
    { ipad: `<div class="app2">${SIDE("Report cards")}<div class="app2-main"><h5>Report cards · Term 1</h5><div class="sub">Class 8 B · Term 1 · 2026 to 27</div>
        <div class="rc"><div class="sheet"><h6>Aarav Mehta · Roll 14</h6>
        <table class="t2"><tr><th>Subject</th><th>Marks</th><th>Grade</th></tr><tr><td>English</td><td>86</td><td>A2</td></tr><tr><td>Mathematics</td><td>72</td><td>B1</td></tr><tr><td>Science</td><td>88</td><td>A2</td></tr><tr><td>Social Science</td><td>81</td><td>A2</td></tr><tr><td>Hindi</td><td>79</td><td>B1</td></tr></table></div>
        <div class="sheet"><h6>Class summary</h6><table class="t2"><tr><td>Report cards generated</td><td>32 of 32</td></tr><tr><td>Shared with parents</td><td>32</td></tr><tr><td>Opened by parents</td><td>27</td></tr><tr><td>Class average</td><td>78.4%</td></tr></table></div></div></div></div>`,
      notes: [["wa", "Aravelle International School", "Aarav's Term 1 report card is ready. Tap to view the PDF."], ["p1", "CampusTwin", "27 of 32 parents have opened the Class 8 B report cards."]] },
  ];
  const ipad = $("#ipadScreen"), notes = $("#ipNotes"), dtabs = $$(".dtab");
  if (ipad) {
    let cur = 0, timer = null, token = 0;
    const note = (kind, title, body) => {
      const n = document.createElement("div"); n.className = "note";
      n.innerHTML = `<span class="ico ${kind}">${kind === "wa" ? WA : "<i></i>"}</span><div class="tx"><div class="hd"><span>${kind === "wa" ? "WhatsApp" : "CampusTwin"}</span><span>now</span></div><b>${title}</b><br />${body}</div>`;
      notes.prepend(n); show(n);
    };
    const render = async (k) => {
      const my = ++token; cur = k;
      dtabs.forEach((b, i) => b.classList.toggle("on", i === k));
      ipad.innerHTML = DEV[k].ipad; notes.innerHTML = "";
      for (const [kind, t, b] of DEV[k].notes) { await wait(900); if (my !== token) return; note(kind, t, b); }
    };
    const cycle = () => { clearTimeout(timer); timer = setTimeout(() => { render((cur + 1) % DEV.length); cycle(); }, 6500); };
    dtabs.forEach((b, i) => b.addEventListener("click", () => { clearTimeout(timer); render(i); }));
    ipad.innerHTML = DEV[0].ipad;
    onView($("#dstage"), () => { render(0); cycle(); });
  }

  /* stats band: flowing dark red mosaic under a blur, as in the original AI native section */
  const NIGHT = ["#0b0b0d", "#0f0b0d", "#170b0f", "#250b12", "#3d0b16", "#5e0a1a", "#8e0a1f"];
  (function blurField(cv) {
    if (!cv) return;
    let g = fit(cv); new ResizeObserver(() => (g = fit(cv))).observe(cv);
    const cell = 46;
    const draw = (t) => {
      const { ctx, w, h } = g;
      const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
        const v = 0.5 + 0.5 * Math.sin(c * 0.33 + t * 0.5 + Math.sin(r * 0.27 + t * 0.3) * 1.6) * Math.cos(r * 0.22 - t * 0.4);
        const idx = Math.max(0, Math.min(NIGHT.length - 1, Math.floor(v * NIGHT.length + (hash(c, r) - 0.5))));
        ctx.fillStyle = NIGHT[idx];
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    };
    RM ? draw(3) : whenVisible(cv, draw);
  })($("#aiField"));

  /* company: red pixels gather into a rising bar chart, hold, then scatter and gather again */
  (function coFx(cv) {
    if (!cv) return;
    let g = fit(cv); new ResizeObserver(() => (g = fit(cv))).observe(cv);
    const GLYPH = [
      "0000000011",
      "0000000011",
      "0000001111",
      "0000001111",
      "0000111111",
      "0011111111",
      "1111111111",
    ];
    const pts = [];
    GLYPH.forEach((row, y) => [...row].forEach((v, x) => { if (v === "1") pts.push({ x, y, one: true, n: hash(x, y) }); }));
    const RED = ["#fde4e7", "#f8a0ab", "#f43a50", "#f40f29", "#d20c23", "#a8081b"];
    const draw = (t) => {
      const { ctx, w, h } = g; ctx.clearRect(0, 0, w, h);
      const cell = Math.min(w / 14, h / 10), gx = (w - cell * 10) / 2, gy = (h - cell * 7) / 2;
      const cyc = (t % 10) / 10, form = cyc < 0.18 ? cyc / 0.18 : cyc < 0.86 ? 1 : 1 - (cyc - 0.86) / 0.14;
      const e = form * form * (3 - 2 * form);
      // drifting background grid
      for (let c = 0; c < w / cell + 1; c++) for (let r = 0; r < h / cell + 1; r++) {
        const v = 0.5 + 0.5 * Math.sin(c * 0.6 + t * 0.8 + r * 0.4);
        if (hash(c, r) > 0.82) { ctx.fillStyle = `rgba(244,15,41,${0.05 + 0.08 * v})`; ctx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4); }
      }
      for (const p of pts) {
        const sx = hash(p.x * 7 + 3, p.y * 13 + 1) * w, sy = hash(p.y * 5 + 2, p.x * 11 + 9) * h;
        const x = sx + (gx + p.x * cell - sx) * e, y = sy + (gy + p.y * cell - sy) * e;
        const k = Math.floor(2 + 3 * (0.5 + 0.5 * Math.sin(t * 2 + p.n * 12)));
        ctx.fillStyle = p.one ? RED[Math.min(5, k)] : "#0a0a0e";
        ctx.globalAlpha = 0.35 + 0.65 * e;
        ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      }
      ctx.globalAlpha = 1;
    };
    RM ? draw(4) : whenVisible(cv, draw);
  })($("#coFx"));

  /* ───── wide mockups keep their desktop layout and scale down on small screens ───── */
  const zfit = () => $$("[data-fit]").forEach((el) => {
    el.style.width = ""; el.style.zoom = "";
    const W = +el.dataset.fit, ps = getComputedStyle(el.parentElement), avail = el.parentElement.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
    const p = el.parentElement; p.classList.remove("swipe");
    if (avail < W) {
      const phone = innerWidth <= 760 && el.id !== "dstage", z = phone ? Math.max(avail / W, 0.55) : avail / W;
      el.style.width = W + "px"; el.style.zoom = z.toFixed(4);
      if (phone && z > avail / W) { p.classList.add("swipe"); if (!p.dataset.centred) { p.dataset.centred = 1; requestAnimationFrame(() => { p.scrollLeft = (p.scrollWidth - p.clientWidth) / 2; }); } }
    }
  });
  zfit(); addEventListener("resize", zfit);

  /* ───── hero: the assistant answers a group level question ───── */
  const askQ = $("#askQ"), askA = $("#askA");
  if (askQ) {
    const QA = [
      ["Which campus is behind on fee collection this month?", "Jaipur, at 71% against a group average of 84%. 214 families have dues pending, mostly in Classes 9 and 10."],
      ["How many admissions enquiries came in this week?", "386 enquiries across the group, up 22% on last week. Pune has 41 applications waiting for review."],
      ["Who is on leave tomorrow at the Noida campus?", "Nine staff members. Substitutes are suggested for all six affected periods and are waiting for approval."],
    ];
    const askRun = async () => {
      for (let k = 0; ; k = (k + 1) % QA.length) {
        const [q, ans] = QA[k];
        askA.classList.remove("in"); askA.textContent = "";
        for (let i = 1; i <= q.length; i += 2) { askQ.textContent = q.slice(0, i); await wait(24); }
        askQ.textContent = q; await wait(500);
        askA.textContent = ans; askA.classList.add("in");
        await wait(5200);
      }
    };
    onView(askQ, askRun);
  }

  /* ───── mobile apps: fee payment and attendance play out on the phones ───── */
  const payS = $("#payScreen"), attS = $("#attScreen");
  if (payS && attS) {
    const lis = [...attS.querySelectorAll(".att-list li")], pEl = $("#attP"), aEl = $("#attA");
    const loop = async () => {
      for (;;) {
        payS.classList.remove("pressed", "sheet", "pick", "done"); attS.classList.remove("sent");
        lis.forEach((l) => l.classList.remove("p", "a")); pEl.textContent = 0; aEl.textContent = 0;
        await wait(900);
        let p = 0, a = 0;
        for (const l of lis) { const s = l.dataset.s; l.classList.add(s); s === "p" ? p++ : a++; pEl.textContent = p + 27; aEl.textContent = a; await wait(380); }
        payS.classList.add("pressed"); await wait(300);
        payS.classList.add("sheet"); await wait(1300);
        payS.classList.add("pick"); await wait(900);
        payS.classList.add("done"); attS.classList.add("sent");
        await wait(4200);
      }
    };
    onView(payS, loop);
  }

  /* families: WhatsApp and email take turns on the third phone */
  const mp = $("#msgPhone");
  if (mp && !RM) onView(mp, () => setInterval(() => mp.classList.toggle("show-mail"), 4500));

  /* press coverage row: arrow buttons scroll one card at a time */
  const prow = $(".press-row");
  if (prow) {
    const step = () => (prow.querySelector("li") || { offsetWidth: 300 }).offsetWidth + 14;
    $(".pn-prev").addEventListener("click", () => prow.scrollBy({ left: -step(), behavior: "smooth" }));
    $(".pn-next").addEventListener("click", () => prow.scrollBy({ left: step(), behavior: "smooth" }));
  }

  /* trusted-by logos: on phones they glide in one row; duplicate them so the loop is seamless */
  const lg = $(".logos");
  if (lg) {
    const imgs = [...lg.querySelectorAll("img")];
    const track = document.createElement("div"); track.className = "logos-track";
    imgs.forEach((im) => track.appendChild(im));
    imgs.forEach((im) => { const c = im.cloneNode(); c.alt = ""; c.setAttribute("aria-hidden", "true"); c.className = "dup"; track.appendChild(c); });
    const vp = document.createElement("div"); vp.className = "logos-viewport"; vp.appendChild(track); lg.prepend(vp);
  }

  /* floating demo button: appears once the hero has scrolled away, hides over the contact form */
  const sc = $(".sticky-cta"), heroEl = $("#hero"), contactEl = $("#contact");
  if (sc && heroEl) {
    const upd = () => {
      const past = heroEl.getBoundingClientRect().bottom < 80;
      const atForm = contactEl && contactEl.getBoundingClientRect().top < innerHeight * 0.85;
      sc.classList.toggle("show", past && !atForm);
    };
    upd(); addEventListener("scroll", upd, { passive: true });
  }

  /* institution types: on phones, one row of tabs and only the chosen card */
  const ig = $(".igrid");
  if (ig) {
    const cards = [...ig.querySelectorAll(".icard")];
    const bar = document.createElement("div"); bar.className = "itabs"; bar.setAttribute("role", "tablist");
    cards.forEach((c, i) => {
      const name = c.querySelector("h3").textContent.replace(/ ERP$/, "").replace("Customised to your institution", "Custom");
      const b = document.createElement("button"); b.type = "button"; b.textContent = name; b.setAttribute("role", "tab");
      b.addEventListener("click", () => { cards.forEach((x, k) => x.classList.toggle("on", k === i)); [...bar.children].forEach((x, k) => x.classList.toggle("on", k === i)); b.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); });
      bar.appendChild(b);
    });
    cards[0].classList.add("on"); bar.children[0].classList.add("on");
    ig.before(bar);
  }

  /* feature explorer: pick a module, see what it does; moves on by itself until someone clicks */
  const fxTabs = $$(".fx-tab"), fxPanels = $$(".fx-panel");
  const play = (p) => {
    p.classList.remove("play"); void p.offsetWidth; p.classList.add("play");
    p.querySelectorAll("[data-count]").forEach((el) => {
      const to = +el.dataset.count, dec = +el.dataset.dec || 0, pre = el.dataset.pre || "", suf = el.dataset.suf || "";
      const delay = parseFloat((el.closest("[style*='--d']") || el).style.getPropertyValue("--d")) || 0;
      const t0 = performance.now() + delay * 1000, dur = 1100;
      const fmt = (v) => pre + (dec ? v.toFixed(dec) : Math.round(v).toLocaleString("en-IN")) + suf;
      if (RM) { el.textContent = fmt(to); return; }
      el.textContent = fmt(0);
      const step = (now) => { const k = Math.min(1, Math.max(0, (now - t0) / dur)); el.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  };
  if (fxTabs.length) {
    let cur = 0, held = false, t = null;
    const pick = (n, user) => {
      cur = n;
      fxTabs.forEach((b, k) => b.classList.toggle("on", k === n));
      fxPanels.forEach((p, k) => p.classList.toggle("on", k === n));
      play(fxPanels[n]);
      if (user && innerWidth < 900) fxTabs[n].scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    };
    const loop = () => { clearTimeout(t); if (!held && !RM) t = setTimeout(() => { pick((cur + 1) % fxTabs.length); loop(); }, 6000); };
    fxTabs.forEach((b, k) => b.addEventListener("click", () => { held = true; clearTimeout(t); pick(k, true); }));
    onView($(".fx"), () => { play(fxPanels[0]); loop(); });
  }

  /* mobile: scale each module preview to the exact card width */
  const fitFxc = () => document.querySelectorAll(".fxc-stage").forEach((s) => {
    const ui = s.querySelector(".fx-ui"); if (!ui) return;
    ui.style.zoom = "";
    if (s.closest('[data-i="2"]')) return;
    if (innerWidth > 760) return;
    const natural = ui.offsetWidth || 400, room = s.clientWidth;
    ui.style.zoom = Math.min(1, room / natural).toFixed(3);
  });
  fitFxc(); addEventListener("resize", fitFxc);

  /* module cards: each preview plays when it slides into view; plus opens the details */
  const fxRow = $(".fxc-row");
  if (fxRow) {
    const io2 = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting && !e.target.dataset.played) { e.target.dataset.played = 1; play(e.target); } }), { threshold: 0.2 });
    $$(".fxc").forEach((c) => {
      io2.observe(c);
      c.querySelector(".fxc-plus").addEventListener("click", () => c.classList.toggle("open"));
      c.addEventListener("mouseenter", () => { if (!c.classList.contains("open")) play(c); });
    });
    const step = () => ($(".fxc") || { offsetWidth: 400 }).offsetWidth + 14;
    $(".fxc-prev").addEventListener("click", () => fxRow.scrollBy({ left: -step(), behavior: "smooth" }));
    $(".fxc-next").addEventListener("click", () => fxRow.scrollBy({ left: step(), behavior: "smooth" }));
  }

  /* ───── AI assistant: a real chat thread ───── */
  const thread = $("#thread"), ph = $("#ph");
  if (thread) {
    const time = (k) => ["10:24 am", "10:26 am", "10:31 am"][k];
    const msg = (who, k, html, extra = "") => {
      const me = who === "me";
      const d = document.createElement("div"); d.className = "m fade " + extra;
      d.innerHTML = `<span class="dp ${me ? "dp-me" : "dp-ai"}">${me ? '<img src="assets/art/avatar-teacher.webp" alt="" />' : '<canvas class="twin-orb" data-size="68"></canvas>'}</span><div class="mb"><div class="mh"><b>${me ? "Neha Kapoor" : "Twin"}</b><span>${time(k)}</span></div><div class="mt">${html}</div></div>`;
      { const o = d.querySelector("canvas.twin-orb"); if (o && window.TwinOrb) TwinOrb.mount(o); }
      thread.appendChild(d); show(d); return d;
    };
    const CONVO = [
      { file: `<div class="attach"><img src="assets/icons/excel.svg" alt="" /><div><b>Unit test 3, Class 8 B.xlsx</b><em>Spreadsheet · 42 students</em></div></div>`, q: "Which students in my class need attention this week?", think: "Reading the sheet with attendance and past tests",
        a: `<p>Three students in 8 B need attention this week.</p>
            <table class="tbl"><tr><th>Student</th><th>Signal</th><th>Suggested step</th></tr>
            <tr><td>Aarav Mehta</td><td>Maths down 14% over three tests</td><td>Remedial class on Friday</td></tr>
            <tr><td>Diya Kapoor</td><td>Attendance 71% this term</td><td>Call with parents</td></tr>
            <tr><td>Kabir Singh</td><td>Missed two unit tests</td><td>Retest next week</td></tr></table>
            <div class="acts"><span class="k"><img src="assets/icons/whatsapp.svg" alt="" class="ai" />Message the three parents</span><span><img src="assets/icons/pdf.svg" alt="" class="ai" />Export PDF</span></div>` },
      { file: `<div class="attach"><img src="assets/icons/pdf.svg" alt="" /><div><b>Science answer sheets, 8 B.pdf</b><em>PDF · 42 scanned sheets</em></div></div>`, q: "Mark these against the answer key and enter the scores.", think: "Marking 42 answer sheets",
        a: `<p>All 42 sheets are marked. The class average is 31.4 out of 40, and four answers are flagged for your review.</p>
            <div class="filecard"><img src="assets/icons/excel.svg" alt="Excel" class="fi" /><div><b>Science unit test scores, 8 B</b><em>42 students · question wise marks</em></div></div>
            <div class="acts"><span class="k">Review 4 flagged answers</span><span>Publish to report cards</span><span class="wait">Waiting for your approval</span></div>` },
      { file: `<div class="attach"><img src="assets/icons/pdf.svg" alt="" /><div><b>Science exhibition schedule.pdf</b><em>PDF · 2 pages</em></div></div>`, q: "Draft a note to parents about this.", think: "Writing the draft",
        a: `<p>Your draft is ready for approval.</p>
            <div class="two"><div><small>ENGLISH</small>Dear Parents, the Class 8 science exhibition is on Saturday, 14 December from 10 am. Children should report by 9:30 am with their models.</div></div>
            <div class="acts"><span class="k"><img src="assets/icons/whatsapp.svg" alt="" class="ai" />Send to 8 B parents</span><span>Edit</span><span class="wait">Waiting for your approval</span></div>` },
    ];
    const hist = $$(".rail .h[data-h]");
    const run = async () => {
      for (;;) {
        for (let k = 0; k < CONVO.length; k++) {
          const c = CONVO[k];
          hist.forEach((h, i) => h.classList.toggle("cur", i === k));
          if (thread.children.length) { [...thread.children].forEach((x) => x.classList.remove("in")); await wait(400); thread.innerHTML = ""; }
          ph.classList.add("typing");
          for (let i = 1; i <= c.q.length; i += 2) { ph.textContent = c.q.slice(0, i); await wait(22); }
          await wait(250); ph.classList.remove("typing"); ph.textContent = "Ask anything";
          msg("me", k, c.file + c.q);
          await wait(450);
          const th = msg("ai", k, `<span class="think">${c.think}…</span>`);
          await wait(1400);
          th.querySelector(".mt").innerHTML = c.a;
          [...th.querySelectorAll(".mt > *")].forEach((x, i) => { x.classList.add("fade"); setTimeout(() => x.classList.add("in"), RM ? 0 : 100 + i * 150); });
          await wait(4200);
        }
      }
    };
    onView(thread, run);
  }

  /* ───── module tiles: soft spotlight that follows the cursor ───── */
  $$(".tile").forEach((tile) => tile.addEventListener("pointermove", (e) => {
    const r = tile.getBoundingClientRect();
    tile.style.setProperty("--mx", `${e.clientX - r.left}px`); tile.style.setProperty("--my", `${e.clientY - r.top}px`);
  }));

  /* ───── institution tabs: auto-rotate until the visitor picks one ───── */
  const stabs = $$(".stab"), spanels = $$(".spanel");
  if (stabs.length) {
    let cur = 0, timer = null, held = false;
    const pick = (n) => {
      cur = n;
      stabs.forEach((b, i) => { b.classList.toggle("on", i === n); b.classList.toggle("held", held && i === n); const bar = b.querySelector("i"); bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = ""; });
      spanels.forEach((p, i) => p.classList.toggle("on", i === n));
    };
    const loop2 = () => { clearTimeout(timer); if (!held) timer = setTimeout(() => { pick((cur + 1) % stabs.length); loop2(); }, 6000); };
    stabs.forEach((b, i) => b.addEventListener("click", () => { held = true; clearTimeout(timer); pick(i); }));
    onView($(".spanels"), () => { pick(0); loop2(); }, 0.2);
  }
})();

/* Twin lives in the dot of the "i" in the CampusTwin logo */
if (window.TwinOrb) document.querySelectorAll("canvas.logo-dot, canvas.promo-twin, canvas.ts-twin").forEach(c => TwinOrb.mount(c));

/* Offer banner: a principal speaks (voice wave), it becomes a chat bubble, Twin replies */
(function () {
  const box = document.querySelector(".vchat"); if (!box) return;
  const small0 = () => box.clientWidth < 300; const q = box.querySelector(".vq"), bars = [...box.querySelectorAll(".vbars i")], qt = box.querySelector(".vtxt"), a = box.querySelector(".va"), at = box.querySelector(".vatxt");
  const CH = [
    ["Who needs attention this week?", "4 students in 8 B. Attendance and marks both dipped. Parents can be told in one tap.", "4 students in 8 B. Parents can be told now."],
    ["How much fee is still due?", "\u20b918.4 lakh across 212 students. Reminders go out on WhatsApp tonight.", "\u20b918.4 lakh. Reminders go out tonight."],
    ["Build next term\u2019s timetable", "Done. 46 teachers, no clashes, labs spread evenly across the week.", "Done. 46 teachers, no clashes."],
    ["Is Bus 7 running late?", "11 minutes behind. Parents on the route have already been told.", "11 min late. Parents already told."],
    ["Draft the PTM circular", "Ready in English and Hindi for 1,240 parents. Approve to send.", "Ready in English and Hindi."],
    ["Who hasn\u2019t entered marks?", "3 teachers for Unit Test 2. I\u2019ve sent them a reminder.", "3 teachers. Reminder sent."]
  ];
  let Q = CH[0][0], A = CH[0][1], ci = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ease = x => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3), spring = x => { x = Math.min(1, Math.max(0, x)); return 1 - Math.exp(-6 * x) * Math.cos(9 * x); };
  const LOOP = 10.5; const t0 = performance.now(); let vis = true;
  new IntersectionObserver(e => vis = e[0].isIntersecting).observe(box);
  function frame(now) {
    if (vis) {
      const el = Math.max(0, now - t0) / 1000, c = reduce ? 0 : Math.floor(el / LOOP) % CH.length; const ai = box.clientWidth < 300 ? 2 : 1; if (c !== ci || A !== CH[c][ai]) { ci = c; Q = CH[c][0]; A = CH[c][ai]; }
      const t = reduce ? 8 : el % LOOP, full = Math.min(box.clientWidth, 400);
      const talk = t < 2.6, float = Math.sin(t * 2) * 4;
      bars.forEach((b, i) => { const amp = talk ? (0.35 + 0.65 * Math.abs(Math.sin(t * 9 + i * .7) * Math.sin(t * 3.1 + i * .33))) : 0.25 * (1 - ease((t - 2.6) / .4)); b.style.height = (6 + amp * (small0() ? 20 : 32)) + "px"; b.style.opacity = String(talk ? 1 : 1 - ease((t - 2.6) / .35)); });
      const mm = spring((t - 2.6) / .8);
      const small = box.clientWidth < 300, w0 = small ? Math.min(118, box.clientWidth) : 220; q.style.width = (w0 + (full - w0) * mm) + "px"; if (!small) q.style.height = (64 + 4 * mm) + "px";
      q.style.borderRadius = (32 - 10 * mm) + "px " + (32 - 10 * mm) + "px " + (32 - 26 * mm) + "px " + (32 - 10 * mm) + "px";
      q.style.background = mm > .5 ? "#fff" : "rgba(255,255,255,.14)"; q.style.transform = "translateY(" + float.toFixed(1) + "px)";
      const n = Math.max(0, Math.min(Q.length, Math.floor((t - 3.2) * 26))); qt.textContent = Q.slice(0, n); qt.style.opacity = t > 3.1 ? "1" : "0";
      const r = ease((t - 4.9) / .5), out = t > LOOP - .6 ? 1 - ease((t - (LOOP - .6)) / .5) : 1;
      a.style.opacity = String(r * out); a.style.transform = "translateY(" + ((1 - r) * 16).toFixed(1) + "px)";
      const k = Math.max(0, Math.min(A.length, Math.floor((t - 5.4) * 32))); at.textContent = A.slice(0, k);
      q.style.opacity = String(out);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

/* Trust stack: the foundations land one by one (IIT, India, enterprise), the matching fact lights up, then your institution lands on top */
(function () {
  const st = document.querySelector(".tstack"); if (!st) return;
  const sl = [".ts1", ".ts2", ".ts3", ".ts4"].map(s => st.querySelector(s)), facts = [...document.querySelectorAll(".trust-facts > div")];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { sl.forEach(e => e.classList.add("in")); return; }
  const list = facts[0] && facts[0].parentNode; list && list.classList.add("live");
  let timers = [], on = false;
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  const light = k => facts.forEach((f, i) => f.classList.toggle("on", k === 3 ? true : i === k));
  function run() {
    st.classList.remove("out"); sl.forEach(e => e.classList.remove("in")); light(-1);
    sl.forEach((e, k) => at(300 + k * 1300, () => { e.classList.add("in"); light(k); }));
    at(8600, () => { st.classList.add("out"); light(-1); });
    at(9400, run);
  }
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !on) { on = true; run(); }
    else if (!e.isIntersecting && on) { on = false; timers.forEach(clearTimeout); timers = []; }
  }, { threshold: .3 }).observe(st);
})();
