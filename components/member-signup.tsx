"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SIGNUPS } from "@/lib/signups-config";
import { MAX_HOURS, RULE_TEXT, formLabel, prettyDate, prettyTime, visibleWeeks, type Slot } from "@/lib/session-schedule";

// Member sign-up (public, no exec passcode). Holly, 2026-12-16:
// - each hour opens 7 days before it starts (same clock time) and stays open until full
// - one cap per hour (shared by its session types), counting the Google Form and this page together
// - max 2 hours per member per Monday–Sunday week; members type their name only
// The Apps Script (signups-apps-script.gs) checks all of this again when saving.
type Counts = Record<string, number>;
type Status = { kind: "idle" | "sending" | "done" | "error"; msg?: string };

function nowFromUrl() {
  // ?now=2027-01-14T21:00 previews the page at another time (for execs checking it). The server still uses the real time.
  const q = new URLSearchParams(window.location.search).get("now");
  const d = q ? new Date(q) : null;
  return d && !isNaN(d.getTime()) ? d : new Date();
}

export function MemberSignup() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(nowFromUrl()); const t = setInterval(() => setNow(nowFromUrl()), 30000); return () => clearInterval(t); }, []);
  const view = useMemo(() => (now ? visibleWeeks(now) : null), [now]);

  const [counts, setCounts] = useState<Counts | null>(null);
  const [countErr, setCountErr] = useState(false);
  const loadCounts = useCallback(async () => {
    if (!SIGNUPS.url) return;
    try {
      const res = await fetch(`${SIGNUPS.url}?action=counts&t=${Date.now()}`);
      const data = await res.json();
      if (!data || typeof data.counts !== "object") throw new Error("no counts");
      setCounts(data.counts); setCountErr(false);
    } catch { setCountErr(true); }
  }, []);
  useEffect(() => { loadCounts(); const t = setInterval(loadCounts, 60000); return () => clearInterval(t); }, [loadCounts]);

  const [name, setName] = useState("");
  const [picks, setPicks] = useState<Record<string, string>>({}); // slot key -> session type
  const [agree, setAgree] = useState(false);
  const [trap, setTrap] = useState(""); // hidden field; bots fill it, people don't
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  if (!view || !now) return <div className="card su-empty"><p className="small">Loading sessions…</p></div>;

  const slots = view.weeks.flatMap(w => w.slots);
  const bySlot = Object.fromEntries(slots.map(s => [s.key, s]));
  const picked = Object.keys(picks).filter(k => bySlot[k]);
  const inWeek = (week: string) => picked.filter(k => bySlot[k].week === week).length;

  if (!view.weeks.length) {
    return (
      <div className="card su-empty ms-card">
        <div className="label">No sessions this week</div>
        <h2 className="ms-h">See you after the break</h2>
        <p>{view.nextOpen
          ? <>Sign-ups for <b>{prettyDate(view.nextOpen.date)}</b> open on <b>{prettyTime(view.nextOpen.opens)}</b>, one week before the session.</>
          : "There are no more sessions booked this season."}</p>
      </div>
    );
  }

  const left = (s: Slot) => (counts ? Math.max(0, s.cap - (counts[s.key] || 0)) : null);
  const stateOf = (s: Slot) => {
    if (s.opens > now) return "locked";
    if (left(s) === 0) return "full";
    return "open";
  };
  const pick = (s: Slot, kind: string) => {
    setStatus({ kind: "idle" });
    setPicks(p => {
      const n = { ...p };
      if (n[s.key] === kind) { delete n[s.key]; return n; }
      if (!n[s.key] && inWeek(s.week) >= MAX_HOURS) return p;
      n[s.key] = kind; return n;
    });
  };

  const ready = name.trim().length >= 2 && picked.length > 0 && agree;
  const submit = async () => {
    if (!ready || status.kind === "sending") return;
    if (!SIGNUPS.url) { setStatus({ kind: "error", msg: "Online sign-up isn’t connected yet. Please use the club’s Google Form for now." }); return; }
    setStatus({ kind: "sending" });
    const body = { action: "signup", name: name.trim(), agree, website: trap,
      picks: picked.map(k => ({ date: bySlot[k].date, start: Number(k.split("|")[1]), kind: picks[k], label: formLabel(bySlot[k], picks[k]) })) };
    try {
      // text/plain keeps this a "simple" request, so the browser doesn't need a CORS pre-check.
      const res = await fetch(SIGNUPS.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
      let data: { ok?: boolean; error?: string; counts?: Counts } = {};
      try { data = await res.json(); } catch { throw new Error("Online sign-up isn’t open yet. Please use the club’s Google Form for now."); }
      if (data.counts) setCounts(data.counts);
      if (!data.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      setStatus({ kind: "done" });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setStatus({ kind: "error", msg: /failed to fetch|network/i.test(m) ? "Couldn’t reach the sign-up sheet. Check your connection and try again." : m });
    }
  };

  if (status.kind === "done") {
    return (
      <div className="card ms-card">
        <div className="label">Signed up</div>
        <h2 className="ms-h">See you on court, {name.trim().split(/\s+/)[0]}.</h2>
        <ul className="ms-done">{picked.map(k => { const s = bySlot[k]; return <li key={k}><b>{s.day}, {s.dateText}</b> · {s.time} · {picks[k]}</li>; })}</ul>
        <p className="small">Can’t make it? Tell the exec at least 24 hours before, or it counts as a strike.</p>
        <button className="btn sm" type="button" onClick={() => { setPicks({}); setStatus({ kind: "idle" }); loadCounts(); }}>Sign up for another session</button>
      </div>
    );
  }

  return (
    // No <form>: same reason as the exec gate (sandboxed previews block form submission).
    <div className="ms-wrap">
      {view.weeks.map(w => {
        const days: { day: string; dateText: string; date: string; slots: Slot[] }[] = [];
        w.slots.forEach(s => { const l = days[days.length - 1]; if (l && l.date === s.date) l.slots.push(s); else days.push({ day: s.day, dateText: s.dateText, date: s.date, slots: [s] }); });
        const used = inWeek(w.monday);
        const sun = new Date(w.monday + "T12:00:00"); sun.setDate(sun.getDate() + 6);
        return (
          <section key={w.monday} className="card ms-card ms-week">
            <div className="ms-top">
              <div>
                <div className="label">Week of</div>
                <h2 className="ms-h">{prettyDate(w.monday, { month: "short", day: "numeric" })} – {sun.toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</h2>
              </div>
              <div className="ms-count"><b>{used}</b>/{MAX_HOURS}<span className="small">hours picked</span></div>
            </div>
            <div className="ms-days" style={{ ["--ms-n" as string]: days.length }}>
              {days.map(d => (
                <div key={d.date} className="ms-day">
                  <div className="ms-dayhead"><b>{d.day}</b><span>{d.dateText}</span></div>
                  {d.slots.map(s => {
                    const st = stateOf(s), mine = picks[s.key];
                    const capped = !mine && used >= MAX_HOURS;
                    const off = st !== "open" || capped;
                    const l = left(s);
                    return (
                      <div key={s.key} className={`ms-hour${mine ? " on" : ""}${off ? " off" : ""}`}>
                        <div className="ms-hourhead">
                          <span className="ms-time">{s.time}</span>
                          <span className="ms-left">{st === "locked" ? `Opens ${prettyTime(s.opens)}` : st === "full" ? "Full" : l == null ? `${s.cap} spots` : `${l} of ${s.cap} left`}</span>
                        </div>
                        <div className="ms-title">{s.kinds.join(" + ")}</div>
                        {l != null && <div className="ms-bar"><i style={{ width: `${Math.min(100, ((s.cap - l) / s.cap) * 100)}%` }} /></div>}
                        <div className="ms-kinds">
                          {s.kinds.map(k => (
                            <button key={k} type="button" className={`ms-kind${mine === k ? " on" : ""}`} disabled={off && mine !== k} aria-pressed={mine === k} onClick={() => pick(s, k)}>
                              {mine === k ? "✓ " : ""}{s.kinds.length > 1 ? k : "Sign up"}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      <div className="card ms-card">
        <div className="ms-fields">
          <label className="field"><span className="label">Your first and last name</span>
            <input className="inp" autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="Jane Smith" /></label>
          <input className="ms-trap" tabIndex={-1} autoComplete="off" aria-hidden value={trap} onChange={e => setTrap(e.target.value)} name="website" />
        </div>
        <label className="ms-agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>{RULE_TEXT}</span></label>
        <div className="ms-actions">
          <button className="btn" type="button" disabled={!ready || status.kind === "sending"} onClick={submit}>
            {status.kind === "sending" ? "Signing up…" : picked.length > 1 ? `Sign up for ${picked.length} sessions` : "Sign up"}
          </button>
          {!ready && <span className="small">{!picked.length ? "Pick a session above." : name.trim().length < 2 ? "Add your first and last name." : !agree ? "Tick the rule above." : ""}</span>}
        </div>
        {status.kind === "error" && <p className="err-t">{status.msg}</p>}
        {countErr && <p className="small">Live spot counts aren’t available right now. Spots are still checked when you sign up.</p>}
      </div>
    </div>
  );
}
