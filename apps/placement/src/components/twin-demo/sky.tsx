"use client";
// The sky Twin Agent comes out of and dives back through: real moving clouds drawn on the graphics card (one small shader, half the
// screen's size, only while it is on). The clouds can part from the middle and show the page below. SAME FILE in every product.
import { useEffect, useRef, type RefObject } from "react";

/** speed: how fast we fall through the clouds. open: 0 closed, 1 parted. The sky eases to these by itself. */
export type Drive = { speed: number; open: number };

const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const FRAG = `precision highp float;
uniform vec2 r;uniform float t,z,o,calm;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*r)/r.y;float y=gl_FragCoord.y/r.y;
  vec3 col=mix(vec3(.80,.92,1.),vec3(.27,.57,.95),smoothstep(-.1,1.15,y));
  float mid=smoothstep(.12,.72,length(p*vec2(.62,1.05)));
  float low=smoothstep(.02,-.5,p.y);
  for(int k=0;k<5;k++){
    float d=(float(k)+fract(z))/5.,id=float(k)-floor(z),size=mix(5.2,.45,d);
    float show=smoothstep(0.,.3,d)*smoothstep(1.,.72,d);
    vec2 q=p*size+vec2(id*7.31+t*.02,id*3.77);
    float c=fbm(q),lit=clamp(.5+(c-fbm(q+vec2(.10,.24)))*2.6,0.,1.);
    float cover=smoothstep(.50,.74,c+low*.16*calm-(1.-mid)*.20*calm);
    col=mix(col,mix(vec3(.63,.79,.96),vec3(1.),lit),cover*show*.96);
  }
  float O=o*2.1-.4,e=length(p*vec2(.8,1.))+(fbm(p*2.6+t*.15)-.5)*.55;
  float a=smoothstep(O-.12,O+.06,e);
  col=mix(col,vec3(1.),(1.-smoothstep(O,O+.4,e))*step(.001,o));
  gl_FragColor=vec4(col*a,a);
}`;

export function Sky({ drive }: { drive: RefObject<Drive> }) {
  const at = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = at.current;
    const gl = c?.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
    let live = true, frame = 0;
    if (!c) return;
    const p = gl?.createProgram();
    if (gl && p) {
      for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      }
      gl.linkProgram(p);
    }
    const ok = !!gl && !!p && !!gl.getProgramParameter(p, gl.LINK_STATUS);
    // without a graphics card: a plain sky that fades in and out
    if (!ok) c.style.background = "linear-gradient(#5a9df2,#cfe8ff)";
    if (ok) {
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(p, "a");
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    }
    const u = (n: string) => (ok ? gl.getUniformLocation(p, n) : null);
    const U = { r: u("r"), t: u("t"), z: u("z"), o: u("o"), calm: u("calm") };
    const size = () => { const k = Math.min(0.6, 1000 / innerWidth); c.width = Math.round(innerWidth * k); c.height = Math.round(innerHeight * k); };
    size();
    addEventListener("resize", size);
    let last = performance.now(), z = 10, speed = drive.current.speed, open = 1;
    const t0 = last;
    const draw = (now: number) => {
      if (!live) return;
      const dt = Math.min(0.05, (now - last) / 1000), want = drive.current;
      last = now;
      speed += (want.speed - speed) * Math.min(1, dt * 3.2);
      open += (want.open - open) * Math.min(1, dt * (want.open > open ? 3.4 : 6));
      if (want.open === 0 && open < 0.004) open = 0;
      z += speed * dt;
      if (ok) {
        gl.viewport(0, 0, c.width, c.height);
        gl.uniform2f(U.r, c.width, c.height); gl.uniform1f(U.t, (now - t0) / 1000); gl.uniform1f(U.z, z); gl.uniform1f(U.o, open);
        gl.uniform1f(U.calm, 1 - Math.min(1, Math.max(0, speed - 0.2) / 1.4));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else c.style.opacity = String(1 - open);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { live = false; cancelAnimationFrame(frame); removeEventListener("resize", size); };
  }, [drive]);
  return <canvas ref={at} className="tws-sky" aria-hidden />;
}
