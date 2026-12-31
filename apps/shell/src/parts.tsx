import { type ReactNode, useEffect, useRef, useState } from "react";

export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}><h2>{title}</h2>{children}</dialog>;
}

export function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button className="quiet small" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { prompt("Copy this:", text); } }}>{done ? "Copied" : label}</button>;
}

export const nice = (s: string) => s.replaceAll("_", " ");
export const day = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The house across the lake. One lantern on the water for each person who has said yes. */
export function Scene({ lanterns }: { lanterns: number }) {
  const spots = Array.from({ length: Math.min(lanterns, 260) }, (_, i) => {
    const a = i * 2.399963, r = Math.sqrt((i + 0.5) / 260);
    const y = 700 + r * Math.sin(a) * 96 + 60, x = 800 + r * Math.cos(a) * 860;
    return { x, y, s: 1.4 + ((y - 640) / 220) * 3.4, d: (i % 40) * 45 };
  }).filter((p) => p.x > 0 && p.x < 1600);
  const windows = [[640, 470], [690, 470], [740, 470], [860, 470], [910, 470], [960, 470], [640, 530], [690, 530], [740, 530], [860, 530], [910, 530], [960, 530]];
  return (
    <svg className="scene" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--sky-1)" /><stop offset=".55" stopColor="var(--sky-2)" /><stop offset="1" stopColor="var(--sky-3)" /></linearGradient>
        <linearGradient id="lake" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--sky-3)" /><stop offset=".5" stopColor="var(--sky-2)" /><stop offset="1" stopColor="var(--sky-1)" /></linearGradient>
        <radialGradient id="glow"><stop offset="0" stopColor="var(--lamp)" stopOpacity=".55" /><stop offset="1" stopColor="var(--lamp)" stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="1600" height="620" fill="url(#sky)" />
      <path d="M0 520 Q180 440 380 500 T760 470 T1130 495 T1600 440 V640 H0Z" fill="var(--hill-1)" />
      <path d="M0 585 Q240 520 470 570 T980 560 T1600 545 V660 H0Z" fill="var(--hill-2)" />
      <g fill="var(--house)">
        <path d="M600 440h400v165H600z" /><path d="M585 440 660 396h280l75 44z" /><path d="M752 396 800 366l48 30v30h-96z" />
        <path d="M640 398v-34h20v28zM940 398v-34h20v40z" /><path d="M470 500h130v105H470zM1000 500h130v105h-130z" /><path d="M460 500h145l-14-22H474zM995 500h145l-14-22h-117z" />
      </g>
      <g className="windows">{windows.map(([x, y], i) => <rect key={i} x={x! - 11} y={y! - 17} width="22" height="36" style={{ animationDelay: `${300 + i * 90}ms` }} />)}<path d="M778 605v-62a22 22 0 0 1 44 0v62z" style={{ animationDelay: "1500ms" }} />{[495, 530, 565, 1025, 1060, 1095].map((x, i) => <rect key={x} x={x - 9} y="528" width="18" height="44" style={{ animationDelay: `${900 + i * 80}ms` }} />)}</g>
      <path d="M0 606 Q400 596 800 604 T1600 600 V650 H0Z" fill="var(--bank)" />
      <rect y="636" width="1600" height="264" fill="url(#lake)" />
      <path d="M600 640h400v72q-200 34-400 0z" fill="var(--house)" opacity=".22" />
      <g className="lanterns">{spots.map((p, i) => <g key={i} style={{ animationDelay: `${p.d}ms` }}><circle cx={p.x} cy={p.y} r={p.s * 5} fill="url(#glow)" /><circle cx={p.x} cy={p.y} r={p.s} fill="var(--lamp)" /></g>)}</g>
      <path d="M0 846 Q300 806 620 850 T1200 852 T1600 820 V900 H0Z" fill="var(--bank)" />
      <g className="couple" fill="var(--figure)" transform="translate(270 752)"><circle cx="16" cy="8" r="8" /><path d="M6 20q10-6 20 0l6 34-4 4-4-14v60h-6l-2-40-2 40H8V44l-4 14-4-4z" /><circle cx="54" cy="14" r="8" /><path d="M46 26q8-5 16 0l3 22 17 60q-28 12-56 0l16-60-8 10-4-4z" /></g>
    </svg>
  );
}

export function Countdown({ date, at }: { date: string; at: string }) {
  const days = Math.max(0, Math.ceil((Date.parse(`${date}T${at}:00Z`) - Date.now()) / 86_400_000));
  return <p className="countdown"><strong>{days}</strong> {days === 1 ? "day" : "days"} to go</p>;
}

/** Trips on one clock, against the latest arrival. */
export function TripTimeline({ trips, arriveBy, ceremony, mine }: { trips: any[]; arriveBy: string; ceremony: string; mine?: string | null }) {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const from = Math.floor(Math.min(...trips.map((t) => m(t.leaves))) / 60) * 60 - 30, to = m(ceremony) + 30;
  const x = (t: number) => `${((t - from) / (to - from)) * 100}%`;
  const hours = Array.from({ length: Math.floor(to / 60) - Math.ceil(from / 60) + 1 }, (_, i) => (Math.ceil(from / 60) + i) * 60);
  return (
    <div className="timeline" role="img" aria-label={`Trips: ${trips.map((t) => `${t.from} leaves ${t.leaves}, arrives ${t.arrives}`).join("; ")}. Everyone should arrive by ${arriveBy}.`}>
      <div className="hours">{hours.map((h) => <span key={h} style={{ left: x(h) }}>{String(h / 60).padStart(2, "0")}:00</span>)}</div>
      {trips.map((t) => <div key={t.id} className={`trip ${mine === t.id ? "mine" : ""}`}><div className="bar" style={{ left: x(m(t.leaves)), right: `calc(100% - ${x(m(t.arrives))})` }} /><p style={{ left: x(m(t.arrives)) }}>{t.from.replace("Birmingham ", "")}, {t.leaves}{t.passengers ? `, ${t.passengers} people` : ""}</p></div>)}
      <div className="limit" style={{ left: x(m(arriveBy)) }}><span>Arrive by {arriveBy}</span></div>
    </div>
  );
}
