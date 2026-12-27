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
/* Twin Agent's panel */
.twd-hello{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center}
.twd-hello h2{margin:18px 0 0;font-size:21px;font-weight:600;line-height:28px;letter-spacing:-.015em}
.twd-hello p{margin:6px 0 0;max-width:280px;font-size:14px;line-height:21px}
.twd-ask{flex:none;padding:8px 14px 12px}
.twd-ask small,.twc-care{display:block;margin-top:10px;font-size:12px;line-height:16px;text-align:center;color:#5d626b}
.twd-task{display:flex;width:100%;align-items:flex-end;gap:12px;padding:14px 12px 12px 16px;border:0;border-radius:16px;background:#eaf3ff;cursor:pointer;text-align:left;font-size:14.5px;line-height:21px;transition:background .15s}
.twd-task:hover{background:#dcebff}
.twd-task span{flex:1}
.twd-task i{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:50%;background:#17181b;color:#fff}
.twd-main,.twd-second{display:block;width:100%;height:42px;border:0;border-radius:10px;font-size:14px;font-weight:500;cursor:pointer}
.twd-main{background:#17181b;color:#fff}.twd-main:hover{background:#000}
.twd-second{margin-top:8px;background:#eef0f2}.twd-second:hover{background:#e4e7ea}
.twd-log{flex:1;min-height:0;overflow-y:auto;padding:18px 16px;font-size:14px;line-height:21px}
.twd-said{margin:0 0 18px 32px;padding:10px 14px;border-radius:16px;background:#eaf3ff}
.twd-log ul,.twd-past{list-style:none;margin:0;padding:0}
.twd-log li,.twd-past li{display:flex;gap:10px;padding:5px 0}
.twd-root .tk{flex:none;width:18px;height:18px;margin-top:2px;color:#1f9d55}
.twd-root .active span.tk{border:2px solid #2f7de1;border-top-color:transparent;border-radius:50%;animation:twd-spin .8s linear infinite}
.twd-root .skip span.tk{position:relative}.twd-root .skip span.tk::after{content:"";position:absolute;left:4px;top:8px;width:10px;height:2px;border-radius:2px;background:#8b9099}
.twd-log small{display:block;font-size:12.5px;line-height:18px;color:#5d626b}
.twd-end{margin:12px 0 0;font-weight:500}
@keyframes twd-spin{to{transform:rotate(360deg)}}
/* at work: the sky closes in from the edges, the page stays whole inside it */
.twd-shield{position:fixed;inset:0;z-index:9994;cursor:progress}
.twd-sky{position:fixed;inset:0;z-index:9996;pointer-events:none;overflow:hidden;--in:10px}
.twd-sky::before{content:"";position:absolute;inset:var(--in);border-radius:16px;box-shadow:0 0 0 60px #6db3f8;background:none}
.twd-sky::after{content:"";position:absolute;inset:0;padding:var(--in);border-radius:0;
  background:linear-gradient(115deg,#3d8df0 0%,#8cc8ff 18%,#e8f5ff 30%,#7dbdfb 44%,#3d8df0 60%,#a9d8ff 78%,#3d8df0 100%) 0 0/300% 300% no-repeat;
  -webkit-mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);animation:twd-sky 8s ease-in-out infinite alternate}
@keyframes twd-sky{to{background-position:100% 100%}}
.enter .twd-sky{animation:twd-close .7s var(--twd-ease) both}
@keyframes twd-close{from{inset:-34px}}
/* the strip hangs from the sky, in the middle of the top */
.twd-strip{position:fixed;z-index:9995;left:50%;top:0;width:min(560px,calc(100vw - 32px));transform:translateX(-50%);padding:18px 14px 12px 18px;border-radius:0 0 24px 24px;color:#0c1f3d;
  background:linear-gradient(180deg,#8cc8ff,#dff0ff 62%,#f2f9ff);box-shadow:0 14px 34px rgba(16,52,104,.2)}
.twd-strip::before,.twd-strip::after{content:"";position:absolute;top:10px;width:16px;height:16px;background:radial-gradient(circle at 0 100%,transparent 15.5px,#86c4ff 16px)}
.twd-strip::before{left:-16px}.twd-strip::after{right:-16px;transform:scaleX(-1)}
.enter .twd-strip{animation:twd-drop .62s .16s cubic-bezier(.2,1.15,.32,1) both}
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
.twd-past{margin:8px 0 2px;padding-left:4px;font-size:13.5px;line-height:21px}
.twd-past li{padding:3px 0}
.twd-heard{display:flex;flex:1;min-width:0;align-items:center;gap:12px}
.twd-heard p{margin:0;font-size:15px;font-weight:500;line-height:21px}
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
.twc-care{flex:none;margin:8px 16px 12px}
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
`;
