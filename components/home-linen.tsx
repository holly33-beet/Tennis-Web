"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CODE } from "@/components/exec-gate";
import { HomeSignup } from "@/components/home-signup";
import { DATA_KEY, type Custom, currentYear, useStored, yearReport } from "@/components/budget-view";
import { fmt } from "@/lib/budget";
import { BASE } from "@/lib/base-path";

// Home page, "Linen" design (Holly, 2026-12-16): watercolour tennis ball in a pale blue halo with
// rotating lettering and a travelling light, on cream paper with tennis-court lines (service line +
// centre service line). Each tap spins the ball, turns the ring of section names and slides the next
// panel into the right-hand column: Sign up (public), then Budget and Balance sheet (exec code first).
// Animations are ports of React Bits ideas (CircularText, StarBorder, ClickSpark, SplitFlapText, OrbitImages).

const SECTIONS = ["Sign up", "Budget", "Balance sheet"] as const;
const TITLE = ["Western", "Tennis", "Club"];
const RING = "WESTERN TENNIS CLUB · EST. LONDON ONTARIO · ";
const NUMERALS = ["I", "II", "III"];

function useExec() {
  const [exec, setExec] = useState(false);
  useEffect(() => {
    const check = () => { try { setExec(sessionStorage.getItem("wtc-exec") === "1"); } catch { setExec(false); } };
    check(); window.addEventListener("wtc-exec", check);
    return () => window.removeEventListener("wtc-exec", check);
  }, []);
  return exec;
}

function ExecLock() {
  const [val, setVal] = useState("");
  const [err, setErr] = useState(false);
  const tryCode = () => {
    if (val.trim() === CODE) { try { sessionStorage.setItem("wtc-exec", "1"); } catch {} window.dispatchEvent(new Event("wtc-exec")); }
    else setErr(true);
  };
  return (
    <div className="hl-lock">
      <p>Executives only. Enter the executive code to see the club’s numbers.</p>
      <label className="hl-field"><span>Executive code</span>
        <input type="password" autoComplete="off" placeholder="Code" value={val}
          onChange={e => { setVal(e.target.value); setErr(false); }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); tryCode(); } }} /></label>
      <button className="hl-go" type="button" onClick={tryCode}>Unlock</button>
      {err && <p className="hl-err">That code is not right.</p>}
    </div>
  );
}

function useReport() {
  const [custom] = useStored<Record<string, Custom>>(DATA_KEY, {});
  const year = currentYear();
  return useMemo(() => { try { return yearReport(year, custom); } catch { return null; } }, [year, custom]);
}

function BudgetSummary() {
  const r = useReport();
  if (!r) return <p className="hl-muted">No budget for this year yet. Add it on the Budget page.</p>;
  const sum = (f: (l: string) => boolean) => r.lines.filter(l => f(l.label)).reduce((a, l) => a + l.amount, 0);
  const groups = [
    ["Court fees", sum(l => l.startsWith("Court fees"))],
    ["UTC memberships", sum(l => l === "UTC memberships")],
    ["Administrative fee", sum(l => l === "Administrative fee")],
    ["Balls", sum(l => l === "Balls")],
    ["Event budget", sum(l => l === "Event budget")],
  ].filter(g => (g[1] as number) > 0) as [string, number][];
  const max = Math.max(...groups.map(g => g[1]), 1);
  return (
    <>
      <div className="hl-kpis">
        <div><small>Revenue</small><strong>{fmt(r.revenue)}</strong></div>
        <div><small>Cost</small><strong>{fmt(r.cost)}</strong></div>
        <div><small>{r.surplus < 0 ? "Deficit" : "Surplus"}</small><strong className={r.surplus < 0 ? "neg" : ""}>{fmt(r.surplus)}</strong></div>
      </div>
      <div className="hl-bars">
        {groups.map(([k, v]) => <div key={k}><span>{k}</span><span className="tr"><i style={{ width: `${(v / max) * 100}%` }} /></span><em>{fmt(v)}</em></div>)}
      </div>
      <Link className="hl-more" href="/budget/">Open full budget <span>→</span></Link>
    </>
  );
}

function BalanceSummary() {
  const r = useReport();
  if (!r) return <p className="hl-muted">No balance sheet for this year yet.</p>;
  // Same treatment as the Balance sheet page: balls and unspent event budget are assets; cash balances it.
  const balls = r.lines.find(l => l.label === "Balls")?.amount ?? 0;
  const otherAssets = balls + r.eventLeft;
  const equity = Math.round((r.opening + r.surplus + balls + r.eventLeft) * 100) / 100;
  const cash = Math.round((equity - otherAssets) * 100) / 100;
  const rows: [string, number, string?][] = [
    ["Cash", cash], ["Balls on hand", balls], ["Event budget left", r.eventLeft], ["Total assets", cash + otherAssets, "t"],
    ["Liabilities", 0], ["Equity", equity], ["Total", equity, "t"],
  ];
  return (
    <>
      <table className="hl-table"><tbody>
        <tr className="sec"><td colSpan={2}>Assets</td></tr>
        {rows.slice(0, 4).map(([k, v, t]) => <tr key={k} className={t || ""}><td>{k}</td><td>{fmt(v)}</td></tr>)}
        <tr className="sec"><td colSpan={2}>Liabilities and equity</td></tr>
        {rows.slice(4).map(([k, v, t]) => <tr key={k} className={t || ""}><td>{k}</td><td>{fmt(v)}</td></tr>)}
      </tbody></table>
      <Link className="hl-more" href="/balance/">Open balance sheet <span>→</span></Link>
    </>
  );
}

export function HomeLinen() {
  const exec = useExec();
  const [cur, setCur] = useState(-1);
  const [leaving, setLeaving] = useState(-1);
  const [orot, setOrot] = useState(0);
  const ballRef = useRef<HTMLButtonElement>(null);
  const sparkRef = useRef<HTMLCanvasElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const orbitRef = useRef<HTMLDivElement>(null);
  const spin = useRef(0);
  const curRef = useRef(-1);
  const [orbitR, setOrbitR] = useState(0);

  useEffect(() => {
    document.body.classList.add("home-linen");
    return () => document.body.classList.remove("home-linen");
  }, []);

  // Orbit radius follows the ring's size.
  useEffect(() => {
    const el = orbitRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setOrbitR(el.clientWidth / 2)); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Split-flap flicker on the title as the page opens (SplitFlapText idea, in the title's serif).
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spans = [...(titleRef.current?.querySelectorAll("span") ?? [])] as HTMLSpanElement[];
    const A = "abcdefghijklmnopqrstuvwxyzWTC";
    const timers = spans.map((e, i) => {
      let k = 0; e.style.opacity = ".2";
      const t = setInterval(() => {
        e.textContent = A[(Math.random() * A.length) | 0];
        e.classList.remove("f"); void e.offsetWidth; e.classList.add("f");
        e.style.opacity = String(0.35 + k * 0.06);
        if (++k > 6 + Math.min(i, 10) * 1.6) { clearInterval(t); e.textContent = e.dataset.c ?? ""; e.style.opacity = "1"; }
      }, 70);
      return t;
    });
    return () => { timers.forEach(clearInterval); spans.forEach(e => { e.textContent = e.dataset.c ?? ""; e.style.opacity = "1"; }); };
  }, []);

  const sparks = useCallback(() => {
    const cv = sparkRef.current; if (!cv) return;
    const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    cv.width = r.width * dpr; cv.height = r.height * dpr;
    const x = cv.getContext("2d"); if (!x) return;
    x.scale(dpr, dpr);
    const cx = r.width / 2, cy = r.height / 2, R = r.width * 0.26, t0 = performance.now();
    const f = (t: number) => {
      const k = Math.min(1, (t - t0) / 600), e = 1 - (1 - k) ** 3;
      x.clearRect(0, 0, r.width, r.height);
      x.strokeStyle = `rgba(94,159,182,${1 - k})`; x.lineWidth = 1.5; x.lineCap = "round";
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, d = R + e * R * 0.3, l = (1 - e) * R * 0.14;
        x.beginPath(); x.moveTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); x.lineTo(cx + Math.cos(a) * (d + l), cy + Math.sin(a) * (d + l)); x.stroke();
      }
      if (k < 1) requestAnimationFrame(f); else x.clearRect(0, 0, r.width, r.height);
    };
    requestAnimationFrame(f);
  }, []);

  const open = useCallback((next: number) => {
    spin.current += 720;
    ballRef.current?.animate(
      [{ transform: `rotate(${spin.current - 720}deg)` }, { transform: `rotate(${spin.current - 200}deg) scale(.94)`, offset: 0.45 }, { transform: `rotate(${spin.current}deg)` }],
      { duration: 1100, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" });
    sparks();
    const prev = curRef.current;
    if (prev === next) return;
    curRef.current = next;
    if (prev >= 0) { setLeaving(prev); setTimeout(() => setLeaving(l => (l === prev ? -1 : l)), 750); }
    // Label i sits at i*120deg from the top; always turn forward so the chosen label lands on top.
    setOrot(o => (prev < 0 ? -next * 120 : o - 120 * ((next - prev + 3) % 3)));
    setCur(next);
  }, [sparks]);

  // Phones: the Sign up panel opens on its own so the bottom of the screen is never empty (Holly).
  useEffect(() => {
    if (!matchMedia("(max-width: 760px)").matches) return;
    const t = setTimeout(() => { if (curRef.current < 0) open(0); }, 900);
    return () => clearTimeout(t);
  }, [open]);

  const tap = () => open(cur < 0 ? 0 : (cur + 1) % 3);

  return (
    <div className="hl">
      <div className="hl-grain" aria-hidden />
      <div className="hl-lines" aria-hidden />
      <div className="hl-side" aria-hidden />
      <div className="hl-title">
        <h1 ref={titleRef} aria-label="Western Tennis Club">
          {TITLE.map(w => <em key={w}>{[...w].map((c, i) => <span key={i} data-c={c}>{c}</span>)}</em>)}
        </h1>
      </div>

      <nav className="hl-index" aria-label="Sections">
        {SECTIONS.map((s, i) => (
          <button key={s} type="button" className={cur === i ? "a" : ""} onClick={() => open(i)}>
            <span>{s}</span><small>{NUMERALS[i]}</small>
          </button>
        ))}
      </nav>

      <div className="hl-halo" aria-hidden />
      <div className="hl-star" aria-hidden />
      <div className="hl-ring" aria-hidden>
        {[...RING].map((c, i) => <span key={i} style={{ rotate: `${(i * 360) / RING.length}deg` }}>{c === " " ? " " : c}</span>)}
      </div>
      <div className="hl-orbit" ref={orbitRef} style={{ rotate: `${orot}deg` }} aria-hidden>
        {SECTIONS.map((s, i) => {
          const a = ((i * 120 - 90) * Math.PI) / 180;
          return <span key={s} style={{ left: `calc(50% + ${Math.cos(a) * orbitR}px)`, top: `calc(50% + ${Math.sin(a) * orbitR}px)` }}>
            <b className={cur === i ? "a" : ""} style={{ rotate: `${-orot}deg` }}>{s}</b></span>;
        })}
      </div>
      <div className="hl-ballwrap">
        <div className="hl-paper" />
        <canvas className="hl-spark" ref={sparkRef} />
        <button className="hl-ball" ref={ballRef} type="button" onClick={tap} aria-label="Spin the ball to open the next section"
          style={{ backgroundImage: `url("${BASE}/ball-watercolor.webp")` }} />
      </div>
      <p className="hl-hint">{cur < 0 ? "Touch the ball" : "Touch again for the next section"}</p>

      {SECTIONS.map((s, i) => (
        <section key={s} className={`hl-panel${cur === i ? " in" : ""}${leaving === i ? " out" : ""}`} aria-label={s} aria-hidden={cur !== i}>
          <h2>{s}</h2>
          {i === 0 && <>
            <p className="hl-sub">Next 7 days · up to 2 hours a week</p>
            <HomeSignup />
            <Link className="hl-more" href="/progress/">Details · executives <span>→</span></Link>
          </>}
          {i === 1 && <><p className="hl-sub">{currentYear()} season</p>{exec ? <BudgetSummary /> : <ExecLock />}</>}
          {i === 2 && <><p className="hl-sub">{currentYear()} · projected year end</p>{exec ? <BalanceSummary /> : <ExecLock />}</>}
        </section>
      ))}
    </div>
  );
}
