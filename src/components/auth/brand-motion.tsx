"use client";
import { useEffect, useRef } from "react";

// The colour side of an institution's sign-in page on a computer (owner, 28 Dec 2026): silk in the institution's own colour,
// always flowing, with thin light along its folds; it bends around the mouse. Drawn by the graphics chip at a reduced size and
// 30 frames a second. Not on phones (that side is hidden there); stops when the tab is hidden; still for people who ask for
// less motion; without WebGL the plain colour stays.
const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const FRAG = `precision highp float;
uniform vec2 r;uniform float t;uniform vec3 c;uniform vec2 m;uniform float k;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 u=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);
  vec2 d=u-m;float f=exp(-dot(d,d)*7.)*k;
  u+=d*f*.55+vec2(-d.y,d.x)*f*.5;
  vec2 p=mat2(.82,.57,-.57,.82)*u*1.5;
  for(int i=1;i<6;i++){float n=float(i);
    p.x+=.62/n*sin(n*1.45*p.y+t*.55+n*1.7);
    p.y+=.50/n*cos(n*1.25*p.x-t*.42+n*.9);}
  float a=sin(p.x*1.9+p.y*1.1),b=sin(p.y*2.3-p.x*.7+t*.25);
  float s=.5+.5*a;
  vec3 deep=c*.16,lit=mix(c,vec3(1.),.42),side=mix(c,c.zxy,.38);
  vec3 o=mix(deep,c,smoothstep(.02,.62,s));
  o=mix(o,side,.55*smoothstep(.1,1.,.5+.5*b)*(1.-s*.5));
  o=mix(o,lit,smoothstep(.72,1.,s)*.75);
  o+=pow(1.-abs(a),26.)*.55*mix(c,vec3(1.),.75)*smoothstep(-.4,.9,b);
  o+=pow(max(0.,1.-abs(b-.55)),46.)*.35;
  o*=1.-.28*dot(u,u);
  o+=(h(gl_FragCoord.xy+t)-.5)*.035;
  gl_FragColor=vec4(clamp(o,0.,1.),1.);
}`;

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.09, 0.09, 0.11];
  const v = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export function BrandMotion({ color }: { color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current, wide = window.matchMedia("(min-width: 1024px)"), calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!el) return;
    const gl = el.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return;
    const part = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, part(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, part(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n), uR = u("r"), uT = u("t"), uM = u("m"), uK = u("k");
    gl.uniform3fv(u("c"), rgb(color));
    let raf = 0, last = 0, clock = 12, shown = false;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, k: 0, tk: 0 };
    const draw = () => {
      gl.uniform2f(uR, el.width, el.height); gl.uniform1f(uT, clock); gl.uniform2f(uM, mouse.x, mouse.y); gl.uniform1f(uK, mouse.k);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!shown) { shown = true; el.style.opacity = "1"; }
    };
    const size = () => {
      const b = el.getBoundingClientRect(), s = Math.min(1, 900 / Math.max(b.width, b.height, 1));
      const w = Math.max(1, Math.round(b.width * s)), h = Math.max(1, Math.round(b.height * s));
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; gl.viewport(0, 0, w, h); if (calm.matches) draw(); }
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 32) return;
      clock += Math.min(0.1, (now - last) / 1000); last = now;
      mouse.x += (mouse.tx - mouse.x) * 0.09; mouse.y += (mouse.ty - mouse.y) * 0.09; mouse.k += (mouse.tk - mouse.k) * 0.06;
      draw();
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (!wide.matches || document.hidden) return;
      size();
      if (calm.matches) draw(); else { last = performance.now(); raf = requestAnimationFrame(tick); }
    };
    const move = (e: PointerEvent) => {
      const b = el.getBoundingClientRect(), n = Math.min(b.width, b.height);
      const inside = e.clientX < b.right && e.clientX > b.left && e.clientY > b.top && e.clientY < b.bottom;
      mouse.tk = inside ? 1 : 0;
      if (inside) { mouse.tx = (e.clientX - b.left - b.width / 2) / n; mouse.ty = -(e.clientY - b.top - b.height / 2) / n; }
    };
    const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); el.style.opacity = "0"; };
    const ro = new ResizeObserver(size); ro.observe(el);
    window.addEventListener("pointermove", move, { passive: true }); document.addEventListener("visibilitychange", run);
    wide.addEventListener("change", run); calm.addEventListener("change", run); el.addEventListener("webglcontextlost", lost);
    run();
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("pointermove", move); document.removeEventListener("visibilitychange", run);
      wide.removeEventListener("change", run); calm.removeEventListener("change", run); el.removeEventListener("webglcontextlost", lost);
    };
  }, [color]);
  return <canvas ref={ref} aria-hidden className="absolute inset-0 h-full w-full opacity-0 transition-opacity duration-700" />;
}
