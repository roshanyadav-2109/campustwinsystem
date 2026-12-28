// The drawing at the bottom of the sign-in screens for an institution that has not uploaded its own: a school building with
// trees and a bus, in the institution's colour (--auth). The building is in the middle, so a phone shows it whole.
const tint = (n: number) => `color-mix(in srgb, var(--auth) ${n}%, white)`;
const line = { stroke: tint(62), strokeWidth: 1.4, vectorEffect: "non-scaling-stroke" as const, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
const G = 296;

function Tree({ x, h = 92, r = 30 }: { x: number; h?: number; r?: number }) {
  const y = G - h;
  return (
    <g {...line}>
      <path d={`M${x} ${G}V${y + r * 0.9}`} fill="none" />
      <path d={`M${x} ${G - h * 0.3}l${r * 0.42}-${r * 0.5}M${x} ${G - h * 0.42}l-${r * 0.4}-${r * 0.46}`} fill="none" />
      <path d={`M${x - r * 0.62} ${y + r * 1.5}a${r * 0.62} ${r * 0.62} 0 0 1-${r * 0.2}-${r * 1.12}a${r * 0.84} ${r * 0.84} 0 0 1 ${r * 1.64} 0a${r * 0.62} ${r * 0.62} 0 0 1-${r * 0.2} ${r * 1.12}z`} fill={tint(15)} />
    </g>
  );
}
function Pine({ x, h = 104 }: { x: number; h?: number }) {
  const w = h * 0.2;
  return <g {...line}><path d={`M${x} ${G}v-${h * 0.2}`} /><path d={`M${x} ${G - h}C${x + w * 0.5} ${G - h * 0.72} ${x + w * 1.1} ${G - h * 0.4} ${x + w * 0.7} ${G - h * 0.16}H${x - w * 0.7}C${x - w * 1.1} ${G - h * 0.4} ${x - w * 0.5} ${G - h * 0.72} ${x} ${G - h}z`} fill={tint(22)} /></g>;
}
const Bush = ({ x, w = 46 }: { x: number; w?: number }) => <path {...line} d={`M${x} ${G}a${w * 0.22} ${w * 0.22} 0 0 1 ${w * 0.12}-${w * 0.36}a${w * 0.3} ${w * 0.3} 0 0 1 ${w * 0.56}-${w * 0.06}a${w * 0.22} ${w * 0.22} 0 0 1 ${w * 0.32} ${w * 0.42}z`} fill={tint(18)} />;
/** a classroom window with a rounded top */
const Win = ({ x, y, w = 20, h = 32 }: { x: number; y: number; w?: number; h?: number }) => (
  <g {...line}><path d={`M${x} ${y + h}V${y + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V${y + h}z`} fill={tint(24)} /><path d={`M${x + w / 2} ${y}V${y + h}M${x} ${y + h * 0.52}h${w}`} fill="none" /></g>
);
function Wing({ x }: { x: number }) {
  return (
    <g {...line}>
      <rect x={x} y={168} width={196} height={G - 168} fill={tint(7)} />
      <rect x={x - 6} y={158} width={208} height={10} rx={2} fill={tint(30)} />
      <path d={`M${x} 232h196`} />
      {[0, 1, 2, 3, 4].map((i) => <g key={i}><Win x={x + 15 + i * 36.5} y={182} /><Win x={x + 15 + i * 36.5} y={246} /></g>)}
    </g>
  );
}
function Side({ x, w, h, cols }: { x: number; w: number; h: number; cols: number }) {
  const gap = w / cols, rows = Math.floor((h - 18) / 34);
  return (
    <g {...line}>
      <rect x={x} y={G - h} width={w} height={h} fill={tint(5)} /><rect x={x - 5} y={G - h - 8} width={w + 10} height={8} rx={2} fill={tint(18)} />
      {Array.from({ length: rows * cols }, (_, i) => <rect key={i} x={x + (i % cols) * gap + gap / 2 - 8} y={G - h + 14 + Math.floor(i / cols) * 34} width={16} height={18} rx={2} fill={tint(16)} />)}
    </g>
  );
}

export function CampusArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 2400 300" className={className} fill="none">
      <path d={`M0 ${G}V222c120-46 210-30 330-8s190-52 330-46 190 40 300 24 210-48 340-30 180 44 320 30 200-56 340-34 250 50 440 8V${G}z`} fill={tint(6)} />
      <Side x={60} w={190} h={96} cols={5} /><Side x={330} w={150} h={132} cols={4} /><Side x={1920} w={150} h={132} cols={4} /><Side x={2150} w={190} h={96} cols={5} />
      {[24, 292, 520, 1886, 2112, 2372].map((x, i) => <Tree key={x} x={x} h={86 + (i % 3) * 12} r={28 + (i % 2) * 5} />)}
      {[560, 592, 1822, 1852].map((x, i) => <Pine key={x} x={x} h={i % 2 ? 84 : 108} />)}
      {/* library with a dome */}
      <g {...line}>
        <path d="M1600 210a66 58 0 0 1 132 0z" fill={tint(16)} /><path d="M1666 152v-18M1633 160c-12 14-16 30-16 50M1699 160c12 14 16 30 16 50M1666 152v58" /><circle cx={1666} cy={130} r={4} fill={tint(40)} />
        <rect x={1586} y={210} width={160} height={10} rx={2} fill={tint(30)} /><rect x={1594} y={220} width={144} height={G - 220} fill={tint(7)} />
        {[1606, 1640, 1674, 1708].map((x) => <Win key={x} x={x} y={236} w={18} h={44} />)}
      </g>
      {/* the school */}
      <Wing x={904} /><Wing x={1300} />
      <g {...line}>
        <rect x={1100} y={138} width={200} height={G - 138} fill={tint(11)} />
        <path d="M1086 138 1200 78l114 60z" fill={tint(26)} /><rect x={1086} y={138} width={228} height={11} rx={2} fill={tint(34)} />
        <circle cx={1200} cy={117} r={13} fill="white" /><path d="M1200 109v8l6 4" />
        <path d="M1200 78V20" /><path d="M1200 22c14-8 24 7 42-1v26c-18 8-28-7-42 1z" fill={tint(48)} />
        {[1114, 1152, 1236, 1274].map((x) => <g key={x}><rect x={x} y={160} width={12} height={G - 172} fill="white" /><rect x={x - 3} y={153} width={18} height={7} rx={1.5} fill={tint(30)} /><rect x={x - 3} y={G - 14} width={18} height={6} rx={1.5} fill={tint(30)} /></g>)}
        <path d={`M1176 ${G - 8}v-70a24 24 0 0 1 48 0v70z`} fill={tint(44)} /><path d={`M1200 ${G - 102}v94M1192 ${G - 48}v8M1208 ${G - 48}v8`} />
        <rect x={1084} y={G - 8} width={232} height={8} rx={2} fill={tint(20)} />
      </g>
      <Tree x={868} h={112} r={36} /><Tree x={1534} h={112} r={36} /><Pine x={828} h={92} /><Pine x={1572} h={92} />
      <Bush x={902} /><Bush x={1040} w={40} /><Bush x={1318} w={40} /><Bush x={1452} />
      {/* school bus */}
      <g {...line}>
        <path d={`M640 ${G - 14}v-46a12 12 0 0 1 12-12h108a12 12 0 0 1 11 8l9 24h6a8 8 0 0 1 8 8v18z`} fill={tint(30)} />
        {[652, 677, 702, 727].map((x) => <rect key={x} x={x} y={G - 62} width={19} height={17} rx={3} fill="white" />)}
        <path d={`M753 ${G - 62}h10l8 20h-18z`} fill="white" /><path d={`M640 ${G - 34}h154`} />
        {[672, 762].map((x) => <g key={x}><circle cx={x} cy={G - 12} r={12} fill={tint(50)} /><circle cx={x} cy={G - 12} r={4.5} fill="white" /></g>)}
      </g>
    </svg>
  );
}
