// Twin investor demo styles (one string, so every product renders it the same without its own CSS set-up). SAME FILE in
// CampusTwin and every Eternity app. Twin: peach cell with a golden and an orange nucleus; no eyes, no green, no glow.
export const TWIN_CSS = `
.twd-root{font-family:var(--font-body),"Reddit Sans",system-ui,sans-serif;color:#16181d}
.twd-cell{position:relative;display:inline-block;flex:none;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9d6 0,#ffd2ae 45%,#f6b483 100%)}
.twd-cell i{position:absolute;border-radius:50%}
.twd-cell .n1{width:34%;height:34%;left:20%;top:30%;background:radial-gradient(circle at 40% 35%,#ffd65a,#F5B82E 60%,#e39a1c)}
.twd-cell .n2{width:26%;height:26%;left:52%;top:42%;background:radial-gradient(circle at 40% 35%,#ffb072,#E8772E 65%,#c95c18)}
.twd-live .twd-cell{animation:twd-breathe 2.9s ease-in-out infinite}
.twd-live .twd-cell .n1{animation:twd-drift1 3.7s ease-in-out infinite}
.twd-live .twd-cell .n2{animation:twd-drift2 4.1s ease-in-out infinite}
@keyframes twd-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.04,.96)}}
@keyframes twd-drift1{0%,100%{transform:translate(0,0)}50%{transform:translate(3px,2px)}}
@keyframes twd-drift2{0%,100%{transform:translate(0,0)}50%{transform:translate(-3px,3px)}}
.twd-btns{display:flex;flex-direction:column;gap:2px}
.twd-btn{display:flex;width:100%;align-items:center;gap:9px;border:0;background:transparent;cursor:pointer;font:inherit;text-align:left;border-radius:6px}
.twd-btns.list{margin-top:14px;padding-top:10px;border-top:1px solid rgba(0,0,0,.08)}
.twd-btns.list .twd-btn{padding:7px 12px;font-size:13.5px;color:#16181d}
.twd-btns.list .twd-btn:hover{background:rgba(0,0,0,.05)}
.twd-btns.rail{padding:0 6px 8px}.twd-btns.bar{flex-direction:row;gap:2px;margin-right:4px}.twd-btns.bar .twd-btn{width:auto;gap:7px;padding:7px 10px;font-size:13px;font-weight:500;color:#16181d;white-space:nowrap;border-radius:9px}.twd-btns.bar .twd-btn:hover{background:rgba(0,0,0,.05)}
.twd-btns.rail .twd-btn{flex-direction:column;justify-content:center;gap:4px;padding:8px 2px;font-size:11.5px;font-weight:500;color:#c9c9d1;text-align:center}
.twd-btns.rail .twd-btn:hover{color:#fff;background:rgba(255,255,255,.07)}
.twd-btn .twd-badge{position:relative;display:inline-flex}
.twd-btn .twd-badge svg{position:absolute;right:-7px;bottom:-6px}
.twd-panel{position:fixed;right:16px;top:16px;bottom:72px;width:420px;max-width:calc(100vw - 32px);z-index:9997;background:#fff;border:1px solid #e4e6ea;border-radius:12px;box-shadow:0 18px 48px rgba(16,18,24,.16);display:flex;flex-direction:column;overflow:hidden}
.twd-hd{display:flex;align-items:center;gap:12px;padding:16px 16px 12px;border-bottom:1px solid #f0f1f3}
.twd-hd b{font-size:16px;font-weight:600;display:block;line-height:1.2}
.twd-hd span{font-size:12.5px;color:#6b7280}
.twd-x{margin-left:auto;width:32px;height:32px;border-radius:8px;border:0;background:transparent;cursor:pointer;color:#6b7280;font-size:18px}
.twd-x:hover{background:#f2f3f5;color:#16181d}
.twd-body{flex:1;overflow-y:auto;padding:14px 16px}
.twd-foot{padding:12px 16px;border-top:1px solid #f0f1f3;display:flex;gap:8px;align-items:center}
.twd-play{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 16px;border-radius:8px;border:0;background:#16181d;color:#fff;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.twd-play:hover{background:#000}
.twd-ghost{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 14px;border-radius:8px;border:1px solid #e4e6ea;background:#fff;color:#16181d;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.twd-stop{background:#D7262E}.twd-stop:hover{background:#b81f26}
.twd-intro{font-size:14px;line-height:1.5;color:#3b4049}
.twd-intro q{display:block;margin-top:10px;padding:10px 12px;border-radius:8px;background:#fff6ec;color:#16181d;quotes:none}
.twd-step{display:flex;gap:11px;align-items:flex-start;font-size:14px;line-height:1.4;padding:8px 10px;border-radius:7px;margin-bottom:4px}
.twd-step .tk{flex:none;width:18px;height:18px;border-radius:50%;border:2px solid #cfd3d9;margin-top:1px;display:grid;place-items:center}
.twd-step.done .tk{background:#1f9d55;border-color:#1f9d55}
.twd-step.done .tk:after{content:"";width:8px;height:4px;border:2px solid #fff;border-top:0;border-right:0;transform:rotate(-45deg) translate(1px,-1px)}
.twd-step.active{background:#fff6ec}
.twd-step.active .tk{border-color:#E8772E;border-top-color:transparent;animation:twd-spin .8s linear infinite}
.twd-step.skip{color:#8a6a1c;background:#fff6e5}
.twd-step.skip .tk{border-color:#C98A12}
@keyframes twd-spin{to{transform:rotate(360deg)}}
.twd-caret{color:#E8772E}
.twd-shield{position:fixed;inset:0;z-index:9994;cursor:progress;box-shadow:inset 0 0 0 3px #E8772E}
.twd-cursor{position:fixed;left:0;top:0;z-index:10000;pointer-events:none;will-change:transform}
.twd-cursor svg{display:block;filter:drop-shadow(0 3px 4px rgba(0,0,0,.3));transform-origin:0 0;transition:transform .12s}
.twd-cursor.twd-click svg{animation:twd-press .25s}
.twd-ring{position:absolute;left:-24px;top:-24px;width:48px;height:48px;border-radius:50%;border:3px solid #E8772E;opacity:0}
.twd-cursor.twd-click .twd-ring{animation:twd-ring .45s ease-out}
@keyframes twd-press{40%{transform:scale(.82)}}
@keyframes twd-ring{0%{opacity:.95;transform:scale(.3)}100%{opacity:0;transform:scale(1.6)}}
.twd-chip{position:absolute;left:26px;top:30px;white-space:nowrap;background:#fff;border:1px solid #e4e6ea;border-radius:8px;padding:6px 10px;font:600 12.5px/1.2 "Reddit Sans",system-ui,sans-serif;color:#16181d;box-shadow:0 8px 22px rgba(0,0,0,.16)}
.twd-mark{outline:3px solid #E8772E !important;outline-offset:3px;border-radius:4px;transition:outline-color .3s}
.twd-pill{position:fixed;left:50%;bottom:110px;transform:translateX(-50%);z-index:9999;background:#15161a;color:#fff;border-radius:40px;min-height:70px;display:flex;align-items:center;gap:16px;padding:10px 28px 10px 12px;box-shadow:0 14px 40px rgba(0,0,0,.28);max-width:min(980px,calc(100vw - 40px));animation:twd-up .5s cubic-bezier(.2,1.3,.4,1)}
@keyframes twd-up{from{transform:translate(-50%,120px);opacity:0}}
.twd-pill .who{display:flex;align-items:center;gap:10px;padding-right:16px;border-right:1px solid #333;line-height:1.15;white-space:nowrap}
.twd-pill .who b{font-size:15px;display:block}.twd-pill .who small{font-size:12.5px;color:#a3a7ae}
.twd-wave{display:flex;gap:4px;align-items:center;height:40px}
.twd-wave i{display:block;width:4px;height:8px;border-radius:2px;background:#F5B82E;animation:twd-bar .9s ease-in-out infinite}
@keyframes twd-bar{0%,100%{height:7px}50%{height:34px}}
.twd-pill .words{font-size:18px;line-height:1.35}
@media (prefers-reduced-motion: reduce){.twd-live .twd-cell,.twd-live .twd-cell i,.twd-wave i,.twd-step.active .tk,.twd-pill{animation:none !important}.twd-wave i{height:16px}}
/* phones: the two buttons are their pictures only, so the top bar fits (the words stay for screen readers) */
@media (max-width:640px){.twd-btns.top,.twd-btns.bar{gap:0;margin-right:0}.twd-btns.top .twd-btn,.twd-btns.bar .twd-btn{font-size:0;gap:0;width:36px;height:36px;padding:0;justify-content:center;flex:none}}
`;
