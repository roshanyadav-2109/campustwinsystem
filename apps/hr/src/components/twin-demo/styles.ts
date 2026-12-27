// Twin investor demo styles (one string, so every product renders it the same without its own CSS set-up). SAME FILE in
// CampusTwin and every Eternity app. Twin AI: peach cell, no eyes. Twin Agent: blue jelly, and the sky while it works.
// Each product's frame makes room by itself: html[data-twin="side"|"full"|"work"] (CampusTwin: src/ui/shell.css).
export const TWIN_CSS = `
:root{--twd-w:380px;--twd-left:84px;--twd-top:60px;--twd-frame:#141518;--twd-on:#fff;--twd-tag:rgba(255,255,255,.16);--twd-ease:cubic-bezier(.22,.8,.24,1)}
.twd-root{font-family:var(--ct-ui,var(--font-body,Inter)),"Inter",system-ui,sans-serif;color:#17181b;-webkit-font-smoothing:antialiased}
:where(.twd-root) :is(button,textarea){font:inherit;letter-spacing:inherit}
.twd-root :is(h2,h3,p,b,small,span,td,th,li,div){font-family:inherit}
.twd-root :is(button,a):focus-visible{outline:2px solid #17181b;outline-offset:2px}
.twd-sh :focus-visible,.twd-btns:not(.bar) :focus-visible{outline-color:var(--twd-on)!important}
/* the cell */
.twd-cell{position:relative;display:inline-block;flex:none;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9d6 0,#ffd2ae 45%,#f6b483 100%)}
.twd-cell i{position:absolute;border-radius:50%}
.twd-cell .n1{width:34%;height:34%;left:20%;top:30%;background:radial-gradient(circle at 40% 35%,#ffd65a,#F5B82E 60%,#e39a1c)}
.twd-cell .n2{width:26%;height:26%;left:52%;top:42%;background:radial-gradient(circle at 40% 35%,#ffb072,#E8772E 65%,#c95c18)}
.twd-live .twd-cell{animation:twd-breathe 2.9s ease-in-out infinite}
.twd-live .twd-cell .n1{animation:twd-drift1 3.7s ease-in-out infinite}
.twd-live .twd-cell .n2{animation:twd-drift2 4.1s ease-in-out infinite}
@keyframes twd-breathe{50%{transform:scale(1.04,.96)}}
@keyframes twd-drift1{50%{transform:translate(9%,6%)}}
@keyframes twd-drift2{50%{transform:translate(-11%,11%)}}
/* the two buttons, and their Beta tag */
.twd-beta{display:inline-block;flex:none;padding:0 6px;border-radius:5px;background:#e9ebee;color:#17181b;font-size:11px;font-weight:500;line-height:18px;letter-spacing:0}
.twd-btns{display:flex;flex-direction:column;gap:2px}
.twd-btn{display:flex;width:100%;align-items:center;gap:8px;border:0;background:transparent;cursor:pointer;text-align:left;border-radius:8px}
.twd-btns.list{margin-top:14px}
.twd-btns.list .twd-btn{padding:7px 12px;font-size:13.5px}
.twd-btns.list .twd-btn:hover{background:rgba(0,0,0,.05)}
.twd-btns.rail{padding:0 6px 8px}
.twd-btns.rail .twd-btn{flex-direction:column;justify-content:center;gap:4px;padding:8px 2px;font-size:11.5px;color:#c9c9d1;text-align:center}
.twd-btns.rail .twd-btn:hover{color:#fff;background:rgba(255,255,255,.07)}
.twd-btns.top{flex-direction:row;gap:2px;margin-right:4px}
.twd-btns.top .twd-btn{width:auto;height:40px;padding:0 10px;font-size:13.5px;color:#fff;white-space:nowrap}
.twd-btns.top .twd-btn:is(:hover,[aria-pressed=true]){background:rgba(255,255,255,.1)}
.twd-btns.top .twd-beta,.twd-sh .twd-beta{background:var(--twd-tag);color:var(--twd-on)}
.twd-btns.bar{flex-direction:row;gap:2px;margin-right:4px}
.twd-btns.bar .twd-btn{width:auto;height:40px;padding:0 10px;font-size:13.5px;color:#17181b;white-space:nowrap}
.twd-btns.bar .twd-btn:is(:hover,[aria-pressed=true]){background:#f1f2f4}
/* beside the page: part of the dark frame, the sheet inside it, as a browser keeps its side panel */
.twd-side{position:fixed;z-index:34;top:var(--twd-top);right:0;bottom:0;width:var(--twd-w);display:flex;flex-direction:column;padding:0 8px 8px;background:var(--twd-frame);animation:twd-slide .34s var(--twd-ease)}
@keyframes twd-slide{from{transform:translateX(100%)}}
.twd-sh{display:flex;flex:none;align-items:center;gap:8px;height:44px;padding:0 0 4px 8px;color:var(--twd-on);font-size:14px}
.twd-sh b{font-weight:600}
.twd-ib{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:36px;height:36px;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer}
.twd-sh .twd-ib:hover{background:var(--twd-tag)}
.twd-beta+.twd-ib{margin-left:auto}
.twd-sheet{display:flex;flex:1;min-height:0;flex-direction:column;border-radius:12px;background:#fff;overflow:hidden}
html[data-twin] .ctdemo{display:none} /* the demo's own pill would lie on the panel */
/* the steps it took */
.twd-past{list-style:none;margin:0;padding:0}
.twd-past li{display:flex;gap:10px;padding:5px 0}
.twd-root .tk{flex:none;width:18px;height:18px;margin-top:2px;color:#1f9d55}
.twd-root .active span.tk{border:2px solid #2f7de1;border-top-color:transparent;border-radius:50%;animation:twd-spin .8s linear infinite}
.twd-root .skip span.tk{position:relative}.twd-root .skip span.tk::after{content:"";position:absolute;left:4px;top:8px;width:10px;height:2px;border-radius:2px;background:#8b9099}
@keyframes twd-spin{to{transform:rotate(360deg)}}
/* at work: the sky closes in from the edges, the page stays whole inside it */
.twd-shield{position:fixed;inset:0;z-index:9994;cursor:progress}
.twd-sky{position:fixed;inset:0;z-index:9996;pointer-events:none;overflow:hidden;--in:10px}
.twd-sky::before{content:"";position:absolute;inset:var(--in);border-radius:16px;box-shadow:0 0 0 60px #6db3f8;background:none}
.twd-sky::after{content:"";position:absolute;inset:0;padding:var(--in);border-radius:0;
  background:linear-gradient(115deg,#3d8df0 0%,#8cc8ff 18%,#e8f5ff 30%,#7dbdfb 44%,#3d8df0 60%,#a9d8ff 78%,#3d8df0 100%) 0 0/300% 300% no-repeat;
  -webkit-mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);animation:twd-sky 8s ease-in-out infinite alternate}
@keyframes twd-sky{to{background-position:100% 100%}}
.twd-work.run .twd-sky{animation:twd-close .7s var(--twd-ease) both}
@keyframes twd-close{from{inset:-34px}}
/* the strip hangs from the sky, in the middle of the top */
.twd-strip{position:fixed;z-index:9995;left:50%;top:0;width:min(620px,calc(100vw - 32px));transform:translateX(-50%);padding:18px 14px 12px 18px;border-radius:0 0 24px 24px;color:#0c1f3d;
  background:linear-gradient(180deg,#8cc8ff,#dff0ff 62%,#f2f9ff);box-shadow:0 14px 34px rgba(16,52,104,.2)}
.twd-strip::before,.twd-strip::after{content:"";position:absolute;top:10px;width:16px;height:16px;background:radial-gradient(circle at 0 100%,transparent 15.5px,#86c4ff 16px)}
.twd-strip::before{left:-16px}.twd-strip::after{right:-16px;transform:scaleX(-1)}
.twd-work .twd-strip{animation:twd-drop .62s .16s cubic-bezier(.2,1.15,.32,1) both}
@keyframes twd-drop{from{transform:translate(-50%,-120%)}}
.twd-strip-row{display:flex;align-items:center;gap:14px;min-height:44px}
.twd-now{flex:1;min-width:0}
.twd-now b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:600;line-height:21px;letter-spacing:-.008em;animation:twd-line .3s var(--twd-ease)}
@keyframes twd-line{from{opacity:0;transform:translateY(-7px)}}
.twd-bar{display:block;height:4px;margin-top:7px;border-radius:4px;background:rgba(22,84,166,.18);overflow:hidden}
.twd-bar i{display:block;height:100%;border-radius:4px;background:#1c66cf;transform-origin:0 0;transition:transform .5s var(--twd-ease)}
.twd-more{display:grid;place-items:center;flex:none;width:36px;height:36px;margin-right:-8px;border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer}
.twd-more:hover{background:rgba(22,84,166,.12)}
.twd-halt{flex:none;height:36px;padding:0 18px;border:0;border-radius:18px;background:#0c1f3d;color:#fff;font-size:14px;font-weight:500;cursor:pointer}
.twd-halt:hover{background:#000}
.twd-soft{flex:none;height:36px;padding:0 14px;border:0;border-radius:18px;background:rgba(22,84,166,.14);color:#0c1f3d;font-size:14px;font-weight:500;cursor:pointer}
.twd-soft:hover{background:rgba(22,84,166,.24)}
.twd-acts{display:flex;flex:none;gap:6px}
.twd-work:not(.run) .twd-now b{white-space:normal;overflow:visible}
.twd-past{margin:8px 0 2px;padding-left:4px;font-size:13.5px;line-height:21px}
.twd-past li{padding:3px 0}
.twd-wave{display:flex;flex:none;align-items:center;gap:3px;height:26px}
.twd-wave i{display:block;width:3px;height:6px;border-radius:2px;background:#1c66cf;animation:twd-wv .9s ease-in-out infinite}
@keyframes twd-wv{50%{height:24px}}
/* its cursor on the page */
.twd-cursor{position:fixed;left:0;top:0;z-index:10000;pointer-events:none;will-change:transform}
.twd-cursor svg{display:block;filter:drop-shadow(0 3px 5px rgba(12,31,61,.35));transform-origin:0 0}
.twd-cursor.twd-click svg{animation:twd-press .25s}
.twd-ring{position:absolute;left:-24px;top:-24px;width:48px;height:48px;border-radius:50%;border:3px solid #2f7de1;opacity:0}
.twd-cursor.twd-click .twd-ring{animation:twd-ring .45s ease-out}
@keyframes twd-press{40%{transform:scale(.82)}}
@keyframes twd-ring{0%{opacity:.95;transform:scale(.3)}100%{opacity:0;transform:scale(1.6)}}
.twd-chip{position:absolute;left:26px;top:30px;white-space:nowrap;background:#0c1f3d;border-radius:8px;padding:7px 11px;font:500 13px/1.2 "Inter",system-ui,sans-serif;color:#fff}
.twd-mark{outline:3px solid #6db3f8!important;outline-offset:3px;border-radius:6px;transition:outline-color .3s}
@media (max-width:1023px){:root{--twd-left:0px;--twd-top:56px}.twd-side{left:0;width:auto;padding:0;animation-name:twd-up}.twd-sheet{border-radius:12px 12px 0 0}@keyframes twd-up{from{transform:translateY(100%)}}
  .twd-sky{--in:6px}.twd-strip{padding:12px 12px 10px 14px}.twd-strip::before,.twd-strip::after{top:6px}}
@media (prefers-reduced-motion:reduce){.twd-root *,.twd-root *::before,.twd-root *::after,.twd-side{animation:none!important;transition:none!important}}
/* phones: the two buttons are their pictures only, so the top bar fits (the words stay for screen readers) */
@media (max-width:640px){.twd-btns:is(.top,.bar){gap:0;margin-right:0}.twd-btns:is(.top,.bar) .twd-btn{gap:0;width:36px;height:36px;padding:0;justify-content:center;flex:none}.twd-btns:is(.top,.bar) :is(.twd-t,.twd-beta){display:none}}

/* ---------- Twin AI: the chat */
.twc-full{position:fixed;z-index:34;left:var(--twd-left);top:var(--twd-top);right:0;bottom:0;display:flex;background:#fff;border-top-left-radius:12px;animation:twd-open .24s ease-out}
@keyframes twd-open{from{opacity:0}}
.twc-full aside{display:flex;flex:none;flex-direction:column;width:248px;padding:16px 10px 16px 14px}
.twc-fresh{display:flex;flex:none;align-items:center;gap:10px;height:40px;padding:0 12px;border:0;border-radius:8px;background:#f1f2f4;cursor:pointer;font-size:14px;font-weight:500}
.twc-fresh:hover{background:#e7e9ec}
.twc-full aside h3{margin:24px 0 4px;padding:0 12px;font-size:12.5px;font-weight:600;line-height:18px}
.twc-full aside nav{flex:1;min-height:0;overflow-y:auto;scrollbar-width:none}
.twc-full aside nav button{display:block;width:100%;height:38px;padding:0 12px;border:0;border-radius:8px;background:transparent;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;font-size:13.5px;cursor:pointer}
.twc-full aside nav button:hover{background:#f4f5f6}
.twc-full aside nav button[aria-current]{background:#ffeee0;font-weight:500}
.twc-page{display:flex;flex:1;min-width:0;flex-direction:column}
.twc-page>header{display:flex;flex:none;align-items:center;gap:8px;height:60px;padding:0 20px 0 16px;font-size:15px}
.twc-page>header b{font-weight:600}
.twc-page>header .twd-ib{padding:0 10px;font-size:13.5px}
.twc-page>header .twd-ib:hover{background:#f1f2f4}
.twc-talk{display:flex;flex:1;min-height:0;flex-direction:column}
.twc-care{display:block;flex:none;margin:8px 16px 12px;font-size:12px;line-height:16px;text-align:center;color:#5d626b}
.twc-new{display:flex;flex:1;min-height:0;flex-direction:column;align-items:center;justify-content:center;overflow-y:auto;padding:16px}
.twc-new h2{margin:16px 0 0;font-size:21px;font-weight:600;line-height:28px;letter-spacing:-.015em;text-align:center}
.twc-full .twc-new{padding-bottom:9vh}
.twc-full .twc-new h2{margin:20px 0 28px;font-size:30px;line-height:38px;letter-spacing:-.022em}
.twc-comp{width:100%;max-width:720px;margin:0 auto;border-radius:22px;background:#fff;box-shadow:0 0 0 1px #d8dbe0,0 6px 22px rgba(20,22,28,.07);transition:box-shadow .15s}
.twc-comp:focus-within{box-shadow:0 0 0 1px #7b8089,0 6px 22px rgba(20,22,28,.09)}
.twc-att{padding:12px 12px 0}
.twc-comp textarea{display:block;width:100%;resize:none;border:0;outline:0!important;box-shadow:none;background:transparent;padding:16px 18px 6px;font-size:15.5px;line-height:23px;min-height:46px;max-height:180px;color:#17181b}
.twc-comp textarea::placeholder{color:#6b7079}
.twc-row{display:flex;align-items:center;justify-content:space-between;padding:4px 10px 10px}
.twc-ic{display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:50%;background:transparent;cursor:pointer}
.twc-ic:hover{background:#f1f2f4}
.twc-send{display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:50%;background:#17181b;color:#fff;cursor:pointer}
.twc-send:hover{background:#000}
.twc-send:disabled{background:#e4e6ea;color:#7b8089;cursor:default}
.twc-send i{width:12px;height:12px;border-radius:3px;background:#fff}
.twc-try{display:flex;flex-direction:column;width:100%;max-width:720px;margin:20px auto 0}
.twc-try button{padding:11px 18px;border:0;border-radius:10px;background:transparent;cursor:pointer;text-align:left;font-size:14.5px;line-height:21px}
.twc-try button:hover{background:#f4f5f6}
.twc-flow{flex:1;min-height:0;overflow-y:auto;padding:8px 20px 20px}
.twc-in{max-width:720px;margin:0 auto}
.twc-foot{flex:none;padding:0 20px}
.twc-me{display:flex;flex-direction:column;align-items:flex-end;gap:8px;margin:14px 0 22px}
.twc-bub{max-width:80%;padding:10px 16px;border-radius:20px;background:#f1f2f4;font-size:15px;line-height:23px;white-space:pre-wrap;overflow-wrap:anywhere}
.twc-twin{display:flex;gap:14px;margin:0 0 26px}
.twc-tb{flex:1;min-width:0;font-size:15px;line-height:24px}
.twc-tb p{margin:1px 0 0}
.twc-dots{display:inline-flex;gap:4px;padding:10px 0}
.twc-dots i{width:6px;height:6px;border-radius:50%;background:#E8772E;animation:twc-dot 1s infinite}
.twc-dots i:nth-child(2){animation-delay:.15s}.twc-dots i:nth-child(3){animation-delay:.3s}
@keyframes twc-dot{0%,100%{opacity:.25}50%{opacity:1;transform:translateY(-3px)}}
.twc-note{font-size:14px;line-height:24px;color:transparent;background:linear-gradient(90deg,#6b7079 35%,#E8772E 50%,#6b7079 65%) 0 0/250% 100%;-webkit-background-clip:text;background-clip:text;animation:twc-shim 1.4s linear infinite}
.twc-note.done{background:none;color:#5d626b;animation:none}
@keyframes twc-shim{from{background-position:100% 0}to{background-position:-150% 0}}
.twc-card{margin:16px 0 0;padding:16px 18px;border-radius:14px;background:#f6f7f8;animation:twc-in .35s ease-out}
@keyframes twc-in{from{opacity:0;transform:translateY(6px)}}
.twc-card h3{margin:0 0 10px;font-size:14px;font-weight:600;line-height:20px}
.twc-card>p{margin:12px 0 0;font-size:13.5px;line-height:20px}
.twc-scroll{overflow-x:auto}
.twc-card table{width:100%;border-collapse:collapse;font-size:14px;line-height:20px}
.twc-card th{padding:0 12px 6px 0;text-align:left;font-weight:400;font-size:13px;color:#5d626b}
.twc-card td{padding:6px 12px 6px 0;vertical-align:middle;font-weight:500}
.twc-card td.warn{color:#c22a1f}
.twc-stats{display:flex;flex-wrap:wrap;gap:10px 36px}
.twc-stats span{display:block;font-size:13px;line-height:18px;color:#5d626b}
.twc-stats b{display:block;font-size:22px;font-weight:600;line-height:30px;letter-spacing:-.015em}
.twc-card ol{margin:0;padding-left:20px;font-size:14px;line-height:23px}
.twc-card ol.draft{padding-left:0;list-style:none}.twc-card ol.draft li+li{margin-top:8px}
.twc-links{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:14px}
.twc-links a{font-size:14px;font-weight:500;color:#17181b;text-decoration:underline;text-underline-offset:3px}
.twc-file{display:inline-flex;align-items:center;gap:10px;max-width:100%;padding:6px 14px 6px 6px;border-radius:12px;background:#f1f2f4;font-size:13px;line-height:17px;text-align:left}
.twc-file b{display:block;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}.twc-file small{color:#5d626b}
.twc-file button{display:grid;place-items:center;width:24px;height:24px;margin-right:-6px;border:0;border-radius:50%;background:transparent;cursor:pointer}
.twc-ext{display:grid;place-items:center;width:34px;height:36px;border-radius:8px;color:#fff;font-size:10px;font-weight:600}
/* narrow: beside the page */
.twd-side .twc-flow{padding:14px 16px}.twd-side .twc-foot{padding:0 12px}
.twd-side :is(.twc-tb,.twc-bub){font-size:14.5px;line-height:22px}
.twd-side .twc-twin{gap:10px}.twd-side .twc-bub{max-width:88%}
.twd-side .twc-try button{padding:9px 12px;font-size:14px}
.twd-side .twc-new .twc-try{margin-top:16px;text-align:center}.twd-side .twc-new .twc-try button{text-align:center}
.twd-side .twc-card{padding:14px}
@media (max-width:1023px){.twc-full aside{display:none}.twc-full{border-radius:0}.twc-page>header .twd-ib span{display:none}}
/* captions, as on a video */
.twd-root .twcap{margin:0;text-align:center;text-wrap:balance}
.twcap>span{padding:5px 12px;background:rgba(10,11,14,.84);color:#fff;font-size:clamp(17px,1.7vw,22px);font-weight:500;line-height:1.72;letter-spacing:-.005em;-webkit-box-decoration-break:clone;box-decoration-break:clone;border-radius:5px}
.twcap i{font-style:normal;animation:twcap-in .16s ease-out both}
@keyframes twcap-in{from{opacity:0}}
.twd-foot{position:fixed;z-index:9997;left:50%;bottom:max(6vh,44px);width:min(760px,calc(100vw - 40px));transform:translateX(-50%);pointer-events:none}
/* the entrance: clouds, the jelly, and what it asks */
.tws{position:fixed;inset:0;z-index:10010;overflow:hidden;color:#0c1f3d}
.tws-sky{position:absolute;inset:0;width:100%;height:100%;display:block}
.tws-in{position:absolute;z-index:1;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:56px 20px 24px;text-align:center;overflow-y:auto}
.tws::before,.tws::after{content:"";position:absolute;z-index:2;left:0;right:0;height:11vh;background:#0b0d12;pointer-events:none;transition:transform .8s var(--twd-ease)}
.tws::before{top:0;transform:translateY(-100%)}.tws::after{bottom:0;transform:translateY(100%)}
.tws:is(.fall,.land,.hi)::before,.tws:is(.fall,.land,.hi)::after{transform:none;animation:tws-bar .6s var(--twd-ease)}
@keyframes tws-bar{from{height:0}}
.tws-j{position:relative;flex:none;width:min(250px,30vh,58vw);aspect-ratio:80/64;margin-bottom:34px;transition:width .7s var(--twd-ease)}
.tws:is(.ask,.dive) .tws-j{width:min(190px,23vh,46vw)}
.tws-cloud{position:absolute;z-index:-1;left:-16%;width:132%;bottom:-17%;animation:tws-float 5s ease-in-out infinite}
.tws.fall .tws-cloud{opacity:0}
.tws.land .tws-cloud{animation:tws-dip .8s var(--twd-ease)}
.tws.dive .tws-cloud{opacity:0;transform:scale(1.6);transition:opacity .5s 1s,transform .7s 1s ease-in}
@keyframes tws-float{50%{transform:translateY(5px)}}
@keyframes tws-dip{0%{opacity:0;transform:translateY(-6px) scale(.8)}18%{opacity:1;transform:translateY(20px) scale(1.14,.78)}48%{transform:translateY(-7px) scale(.97,1.05)}74%{transform:translateY(3px)}100%{transform:none}}
.tws-title{margin:0;font-size:clamp(40px,7.5vw,92px);font-weight:700;line-height:1;letter-spacing:-.045em;opacity:0}
.tws.land .tws-title{animation:tws-title .95s cubic-bezier(.16,1,.3,1) both}
@keyframes tws-title{0%{opacity:0;transform:translateY(34px) scale(1.12)}45%,82%{opacity:1;transform:none}100%{opacity:0;transform:translateY(-10px)}}
.twd-root .tws-hi{margin:0;font-size:clamp(34px,5.4vw,64px);font-weight:700;line-height:1.05;letter-spacing:-.04em;animation:tws-pop .55s cubic-bezier(.2,1.5,.35,1) both}
@keyframes tws-pop{from{opacity:0;transform:translateY(18px) scale(.86)}}
.tws-ask{width:min(600px,100%);animation:tws-up .55s var(--twd-ease) both}
@keyframes tws-up{from{opacity:0;transform:translateY(20px)}}
.tws-ask h2{margin:0 0 20px;font-size:clamp(24px,3vw,34px);font-weight:600;line-height:1.2;letter-spacing:-.028em}
.tws-ask form{display:flex;align-items:center;gap:6px;height:60px;padding:0 8px;border-radius:30px;background:#fff;box-shadow:0 14px 34px rgba(16,52,104,.18);transition:box-shadow .25s}
.tws-cap{display:flex;align-items:center;justify-content:center;min-height:76px}
.tws-type{display:inline-flex;align-items:center;gap:10px;height:42px;margin:8px 0 20px;padding:0 18px;border:0;border-radius:21px;background:#fff;color:#0c1f3d;font-size:14px;font-weight:500;cursor:pointer}
.twd-root .tws-ask input{flex:1;min-width:0;height:100%;padding:0 6px;border:0;outline:0;background:none;color:#0c1f3d;font:500 16.5px/1.3 var(--ct-ui,"Inter"),"Inter",system-ui,sans-serif}
.tws-ask input::placeholder{color:#5a6880;font-weight:400}
.tws-ask form button{display:grid;place-items:center;flex:none;width:44px;height:44px;border:0;border-radius:50%;cursor:pointer}
.tws-mic{background:#e6f1ff;color:#1654a6}.tws-mic:hover{background:#d5e8ff}
.tws-send{background:#0c1f3d;color:#fff}.tws-send:disabled{background:#e4e9f0;color:#6d7a8d;cursor:default}
.tws-note{min-height:20px;margin:12px 0 10px;font-size:14px;line-height:20px;font-weight:500}
.tws-ask ul{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:0;padding:0;list-style:none}
.tws-ask li{max-width:100%}
.tws-ask li button{padding:10px 16px;border:0;border-radius:14px;background:rgba(255,255,255,.82);color:#0c1f3d;font-size:14px;line-height:20px;text-align:left;cursor:pointer;transition:background .15s,transform .15s}
.tws-ask li button:hover{background:#fff;transform:translateY(-1px)}
.tws.dive .tws-ask{animation:tws-out .45s 1s ease-in both}@keyframes tws-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(30px)}}.tws.dive .tws-ask ul{display:none}
.tws-top{position:absolute;z-index:3;right:16px;top:14px;display:flex;gap:6px}
.tws-top button{display:grid;place-items:center;width:42px;height:42px;border:0;border-radius:50%;background:rgba(255,255,255,.86);color:#0c1f3d;cursor:pointer}
.tws-top button:hover{background:#fff}
.tws.dive .tws-top{opacity:0;pointer-events:none}
.tws :focus-visible{outline:2px solid #0c1f3d;outline-offset:2px}.tws input:focus-visible{outline:0}
/* the jelly itself */
.twh{position:relative;width:100%;height:100%}
.twh svg{display:block;width:100%;height:100%;overflow:visible;transform-origin:50% 90%}
.twh-all{transform-origin:32px 57px}
.twh .arm{transition:transform .35s var(--twd-ease)}
.twh .arm.l{transform-origin:12px 37px}.twh .arm.r{transform-origin:52px 37px}
.twh .eyes{transform-origin:32px 34px;animation:twd-blink 4.2s infinite}
.twh .mouth{opacity:0;transform-origin:32px 41px}
.twh:is(.fall,.dive,.wave) .mouth{opacity:1}.twh:is(.fall,.dive,.wave) .smile{opacity:0}
.twh.fall svg{animation:twh-fall 1.15s cubic-bezier(.5,.02,.9,.6) both}
@keyframes twh-fall{0%{transform:translateY(-115vh) scale(.5,.62) rotate(-16deg)}45%{transform:translateY(-52vh) scale(.72,.98) rotate(12deg)}80%{transform:translateY(-16vh) scale(.84,1.3)}100%{transform:scale(.86,1.32)}}
.twh:is(.fall,.dive) .arm.l{animation:twh-flapl .16s ease-in-out infinite alternate}.twh:is(.fall,.dive) .arm.r{animation:twh-flapr .16s ease-in-out infinite alternate}
@keyframes twh-flapl{from{transform:rotate(58deg)}to{transform:rotate(96deg)}}
@keyframes twh-flapr{from{transform:rotate(-96deg)}to{transform:rotate(-58deg)}}
.twh.land svg{animation:twh-land .95s cubic-bezier(.3,.6,.3,1) both}
@keyframes twh-land{0%{transform:translateY(8px) scale(1.52,.46)}14%{transform:translateY(8px) scale(1.4,.54)}38%{transform:translateY(-22%) scale(.86,1.2)}58%{transform:translateY(0) scale(1.17,.82)}76%{transform:translateY(-4%) scale(.96,1.05)}100%{transform:none}}
.twh.land .eyes{animation:twh-squeeze .95s both}
@keyframes twh-squeeze{0%,26%{transform:scaleY(.12)}42%,100%{transform:none}}
.twh.wave svg{animation:twh-hop 1.7s cubic-bezier(.3,.7,.3,1) both}
@keyframes twh-hop{0%{transform:scale(1.1,.88)}16%{transform:translateY(-17%) scale(1.2,1.3) rotate(-4deg)}32%{transform:translateY(0) scale(1.42,1.16)}44%{transform:translateY(-3%) scale(1.26,1.32) rotate(3deg)}62%,84%{transform:scale(1.3) rotate(3deg)}100%{transform:none}}
.twh.wave .arm.r{animation:twh-wave .34s .22s ease-in-out infinite alternate}
@keyframes twh-wave{from{transform:rotate(-62deg)}to{transform:rotate(-118deg)}}
.twh:is(.idle,.listen,.think) .twh-all{animation:twh-breathe 2.6s ease-in-out infinite}
@keyframes twh-breathe{50%{transform:scale(1.035,.965)}}
.twh.listen svg{transform:rotate(-7deg);transition:transform .4s var(--twd-ease)}
.twh.listen .arm.r{transform:rotate(-112deg) translate(3px,-3px)}
.twh.talk .mouth{opacity:1;animation:twh-talk .2s ease-in-out infinite alternate}.twh.talk .smile{opacity:0}
@keyframes twh-talk{from{transform:scaleY(.35)}to{transform:scaleY(1)}}
.twh.no svg{animation:twh-no .6s ease-in-out}
@keyframes twh-no{20%,60%{transform:translateX(-9px) rotate(-5deg)}40%,80%{transform:translateX(9px) rotate(5deg)}}
.twh.no .smile{transform:translateY(84px) scaleY(-1)}
.twh.dive svg{animation:twh-dive 2.4s .65s both}
@keyframes twh-dive{0%{transform:none;animation-timing-function:ease-out}10%{transform:scale(1.28,.68);animation-timing-function:cubic-bezier(.2,.8,.4,1)}28%{transform:translateY(-34%) scale(1.5,1.62) rotate(-8deg);animation-timing-function:ease-in-out}42%{transform:translateY(8%) scale(1.75) rotate(10deg);animation-timing-function:ease-in-out}56%{transform:translateY(20%) scale(1.45) rotate(-14deg);animation-timing-function:cubic-bezier(.5,0,.8,.5)}80%{transform:translateY(38%) scale(.3) rotate(200deg);opacity:1}90%,100%{transform:translateY(42%) scale(.05) rotate(360deg);opacity:0}}
.twh-drops i{position:absolute;left:50%;bottom:4%;width:9%;aspect-ratio:1;border-radius:50%;background:#8cc2f9;opacity:0}
.twh.land .twh-drops i{animation:twh-drop .75s cubic-bezier(.15,.7,.4,1) both}
@keyframes twh-drop{0%{opacity:1;transform:translate(-50%,0)}45%{opacity:1}100%{opacity:0;transform:translate(var(--x),var(--y)) scale(.3)}}
.twh-drops i:nth-child(1){--x:-980%;--y:-260%}.twh-drops i:nth-child(2){--x:-700%;--y:-620%;width:6%}.twh-drops i:nth-child(3){--x:-420%;--y:-300%;width:5%}.twh-drops i:nth-child(4){--x:380%;--y:-420%;width:5%}.twh-drops i:nth-child(5){--x:640%;--y:-560%;width:7%}.twh-drops i:nth-child(6){--x:900%;--y:-200%}
@media (max-width:1023px){.twd-foot{bottom:96px}}
@media (max-width:640px){.twd-strip-row{flex-wrap:wrap}.twd-acts{width:100%}.twd-acts button{flex:1;height:42px;border-radius:21px}.tws-ask li{width:100%}.tws-ask li button{width:100%;padding-block:12px}.tws-ask form button{width:46px;height:46px}}
@media (prefers-reduced-motion:reduce){.tws::before,.tws::after{display:none}.twh svg,.twh *,.tws-cloud,.tws-ask{animation:none!important;transition:none!important}}
`;
