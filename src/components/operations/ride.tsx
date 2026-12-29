// The campus going by: hostel, mess, library and trees move past while the mess scooter and the bus drive on. Plain drawing, no files to load.
// Movement is in ct.css (.go-ops); people who ask for less movement see it standing still.
const INK = "#1b1d1c";

function Windows({ x, y, cols, rows, lit }: { x: number; y: number; cols: number; rows: number; lit: string }) {
  return <>{Array.from({ length: cols * rows }, (_, i) => <rect key={i} x={x + (i % cols) * 26} y={y + Math.floor(i / cols) * 30} width="14" height="18" rx="2" fill={i % 3 === 1 ? lit : "#fff"} />)}</>;
}
const Tree = ({ x, s = 1 }: { x: number; s?: number }) => (
  <g transform={`translate(${x} 240) scale(${s})`}><rect x="-3" y="-34" width="6" height="34" fill="#8a5a3b" /><circle cx="0" cy="-52" r="24" fill="#2fa866" /><circle cx="14" cy="-40" r="16" fill="#249157" /></g>
);
const Sign = ({ x, y, w, children }: { x: number; y: number; w: number; children: string }) => (
  <><rect x={x} y={y} width={w} height="20" rx="3" fill={INK} /><text x={x + w / 2} y={y + 14.2} textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff" letterSpacing=".4">{children}</text></>
);

// 900 wide; drawn twice side by side so the road never ends
function Street() {
  return (
    <>
      <Tree x={24} />
      <g><rect x="60" y="92" width="150" height="148" rx="4" fill="#4f7df0" /><rect x="52" y="84" width="166" height="12" rx="3" fill="#2a5ee0" /><Windows x={75} y={134} cols={5} rows={2} lit="#ffd768" /><rect x="122" y="200" width="26" height="40" rx="2" fill="#1f3f9e" /><Sign x={98} y={104} w={74}>HOSTEL</Sign></g>
      <Tree x={250} s={0.8} />
      <g>
        <rect x="300" y="142" width="180" height="98" rx="4" fill="#fff3e0" /><rect x="320" y="184" width="70" height="36" rx="3" fill="#fff" stroke="#f0c48a" strokeWidth="2" /><rect x="420" y="184" width="36" height="56" rx="2" fill="#b4541a" />
        {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${292 + i * 33} 142h33v18a16.5 14 0 0 1-33 0z`} fill={i % 2 ? "#fff" : "#f26b2a"} stroke="#f26b2a" strokeWidth="1.5" />)}
        <Sign x={360} y={116} w={60}>MESS</Sign>
        <path d="M334 210h42a21 12 0 0 1-42 0z" fill="#c8102e" />
        <g className="go-steam" fill="none" stroke="#b9bdbb" strokeWidth="2.5" strokeLinecap="round"><path d="M346 203c-4-5 4-7 0-12" /><path d="M356 203c-4-5 4-7 0-12" /><path d="M366 203c-4-5 4-7 0-12" /></g>
      </g>
      <Tree x={524} s={1.1} />
      <g>
        <path d="M570 128 670 84l100 44z" fill="#0d8f78" /><rect x="570" y="126" width="200" height="12" fill="#0b7765" /><rect x="580" y="138" width="180" height="102" fill="#d9f2ec" />
        {[0, 1, 2, 3].map((i) => <rect key={i} x={590 + i * 46} y="138" width="14" height="102" fill="#fff" stroke="#9fd8cb" strokeWidth="1.5" />)}
        <Sign x={632} y={102} w={76}>LIBRARY</Sign>
        {["#c8102e", "#ffb000", "#2a5ee0", "#7a3ff2"].map((c, i) => <rect key={c} x={655 + i * 8} y={200 - (i % 2) * 5} width="6" height={40 + (i % 2) * 5} fill={c} />)}
      </g>
      <Tree x={808} s={0.9} /><Tree x={858} s={0.7} />
    </>
  );
}

const Wheel = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g transform={`translate(${x} ${y})`}><circle r={r} fill={INK} /><circle r={r * 0.55} fill="#e8eae9" /><g className="go-wheel" stroke={INK} strokeWidth="2"><path d={`M0 ${-r * 0.5}V${r * 0.5}M${-r * 0.5} 0H${r * 0.5}`} /></g></g>
);

function Bus() {
  return (
    <g className="go-bus">
      <path d="M0 62a10 10 0 0 1 10-10h176c12 0 20 8 22 19l6 34v25H0z" fill="#ffb91d" /><rect x="0" y="106" width="214" height="7" fill={INK} />
      {[0, 1, 2, 3].map((i) => <rect key={i} x={12 + i * 38} y="64" width="30" height="26" rx="4" fill="#e6f3ff" />)}
      <path d="M168 64h18c6 0 9 4 10 9l4 21h-32z" fill="#e6f3ff" /><circle cx="208" cy="121" r="4" fill="#fff" />
      <circle cx="66" cy="82" r="7" fill="#8a5a3b" /><path d="M56 90a10 8 0 0 1 20 0z" fill="#2a5ee0" /><circle cx="142" cy="82" r="7" fill="#c98a5f" /><path d="M132 90a10 8 0 0 1 20 0z" fill="#0d8f78" />
      <Wheel x={48} y={130} r={17} /><Wheel x={168} y={130} r={17} />
    </g>
  );
}

// the mess scooter: a rider with the food box behind
function Scooter() {
  return (
    <g className="go-scooter">
      <rect x="-6" y="24" width="44" height="40" rx="4" fill="#f26b2a" /><path d="M-6 36h44" stroke="#fff" strokeWidth="2" /><path d="M7 50h18a9 6 0 0 1-18 0z" fill="#fff" />
      <path d="M4 72h66c4 0 6 3 7 6l3 10h26l-6-40h10l10 52c1 5-2 8-7 8H28C10 108 2 94 4 72z" fill="#c8102e" />
      <path d="M22 66h48a5 5 0 0 1 0 9H26z" fill={INK} /><path d="M100 48l-6-16h14" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" /><circle cx="109" cy="54" r="5" fill="#ffd768" />
      <path d="M52 68h26l8 28h14" fill="none" stroke="#1f3f9e" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M46 70c-2-18 0-34 10-38 9-3 16 4 17 14l1 24z" fill="#0d8f78" /><path d="M64 40l14 12 18-14" fill="none" stroke="#0b7765" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="68" cy="17" r="12" fill="#c98a5f" /><path d="M54 18a14 14 0 0 1 28-3l-14 3z" fill={INK} /><path d="M54 14a14 14 0 0 1 27 0v4H54z" fill={INK} /><path d="M70 14h12v8h-9z" fill="#bfe0ff" />
      <Wheel x={22} y={108} r={15} /><Wheel x={112} y={108} r={15} />
    </g>
  );
}

export function CampusRide({ still }: { still: boolean }) {
  return (
    <svg viewBox="0 0 720 300" className="go-scene" data-still={still ? "" : undefined} role="img" aria-label="A campus with a hostel, mess and library, a bus and the mess scooter">
      <g className="go-cloud" fill="#eaf2ff"><path d="M90 58a16 16 0 0 1 30-6 14 14 0 0 1 24 10h6a9 9 0 0 1 0 18H88a11 11 0 0 1 2-22z" /><path d="M520 40a14 14 0 0 1 26-5 12 12 0 0 1 21 9h5a8 8 0 0 1 0 15h-54a10 10 0 0 1 2-19z" /></g>
      <g className="go-street"><Street /><g transform="translate(900 0)"><Street /></g></g>
      <rect x="0" y="240" width="720" height="50" fill="#3a3d3c" /><rect x="0" y="238" width="720" height="5" fill="#d6d9d8" />
      <g className="go-lines" fill="#fff">{Array.from({ length: 14 }, (_, i) => <rect key={i} x={i * 60} y="264" width="30" height="4" rx="2" />)}</g>
      <g transform="translate(420 112)"><Bus /></g>
      <g transform="translate(170 158)"><Scooter /></g>
    </svg>
  );
}
