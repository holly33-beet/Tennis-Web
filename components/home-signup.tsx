"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SIGNUPS } from "@/lib/signups-config";
import { MAX_HOURS, RULE_TEXT, formLabel, prettyDate, prettyTime, visibleWeeks, type Slot } from "@/lib/session-schedule";

// Compact member sign-up for the home page's Sign up panel (Holly, 2026-12-16).
// Same rules and same Apps Script as /join (components/member-signup.tsx): each hour opens 7 days
// before it starts, one cap per hour, max 2 hours per Mon–Sun week, name only. The script checks
// all of this again when saving, so this list is only the members' view of it.
type Counts = Record<string, number>;
type Status = { kind: "idle" | "sending" | "done" | "error"; msg?: string };

export function HomeSignup() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0), t = setInterval(tick, 30000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, []);
  const view = useMemo(() => (now ? visibleWeeks(now) : null), [now]);

  const [counts, setCounts] = useState<Counts | null>(null);
  const loadCounts = useCallback(async () => {
    if (!SIGNUPS.url) return;
    try {
      const res = await fetch(`${SIGNUPS.url}?action=counts&t=${Date.now()}`);
      const data = await res.json();
      if (data && typeof data.counts === "object") setCounts(data.counts);
    } catch { /* counts are optional; the script still checks caps when saving */ }
  }, []);
  useEffect(() => {
    const first = setTimeout(loadCounts, 0), t = setInterval(loadCounts, 60000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [loadCounts]);

  const [name, setName] = useState("");
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [agree, setAgree] = useState(false);
  const [trap, setTrap] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  if (!view || !now) return <p className="hl-muted">Loading sessions…</p>;

  if (!view.weeks.length) {
    return (
      <div className="hl-empty">
        <p className="hl-lead">See you after the break.</p>
        <p className="hl-muted">{view.nextOpen
          ? <>Sign-ups for {prettyDate(view.nextOpen.date)} open {prettyTime(view.nextOpen.opens).replace(/\.$/, "")}.</>
          : "There are no more sessions booked this season."}</p>
      </div>
    );
  }

  const slots = view.weeks.flatMap(w => w.slots);
  const bySlot = Object.fromEntries(slots.map(s => [s.key, s]));
  const picked = Object.keys(picks).filter(k => bySlot[k]);
  const inWeek = (week: string) => picked.filter(k => bySlot[k].week === week).length;
  const left = (s: Slot) => (counts ? Math.max(0, s.cap - (counts[s.key] || 0)) : null);
  const stateOf = (s: Slot) => (s.opens > now ? "locked" : left(s) === 0 ? "full" : "open");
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
      <div className="hl-empty">
        <p className="hl-lead">See you on court, {name.trim().split(/\s+/)[0]}.</p>
        <ul className="hl-done">{picked.map(k => { const s = bySlot[k]; return <li key={k}>{s.day.slice(0, 3)} {s.dateText} · {s.time} · {picks[k]}</li>; })}</ul>
        <button className="hl-go" type="button" onClick={() => { setPicks({}); setStatus({ kind: "idle" }); loadCounts(); }}>Sign up for another hour</button>
      </div>
    );
  }

  return (
    <div className="hl-su">
      <label className="hl-field"><span>Your name</span>
        <input id="hl-name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="First and last name" /></label>
      <input className="ms-trap" tabIndex={-1} autoComplete="off" aria-hidden value={trap} onChange={e => setTrap(e.target.value)} name="website" />
      <ul className="hl-slots">
        {slots.map(s => {
          const st = stateOf(s), mine = picks[s.key];
          const off = st !== "open" || (!mine && inWeek(s.week) >= MAX_HOURS);
          const l = left(s);
          return (
            <li key={s.key} className={`${mine ? "on" : ""}${off ? " off" : ""}`}>
              <div className="hl-when"><b>{s.day.slice(0, 3)} {s.dateText}</b><span>{s.time}</span></div>
              <div className="hl-kinds">
                {s.kinds.map(k => (
                  <button key={k} type="button" className={mine === k ? "on" : ""} disabled={off && mine !== k} aria-pressed={mine === k} onClick={() => pick(s, k)}>
                    {mine === k ? "✓ " : ""}{k}
                  </button>
                ))}
              </div>
              <small>{st === "locked" ? `Opens ${prettyTime(s.opens)}` : st === "full" ? "Full" : l == null ? `${s.cap} spots` : `${l} left`}</small>
            </li>
          );
        })}
      </ul>
      <label className="hl-agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>{RULE_TEXT}</span></label>
      <button className="hl-go" type="button" disabled={!ready || status.kind === "sending"} onClick={submit}>
        {status.kind === "sending" ? "Signing up…" : "Sign up"}
      </button>
      {!ready && <p className="hl-muted">{!picked.length ? `Pick up to ${MAX_HOURS} hours a week.` : name.trim().length < 2 ? "Add your first and last name." : !agree ? "Tick the rule above." : ""}</p>}
      {status.kind === "error" && <p className="hl-err">{status.msg}</p>}
    </div>
  );
}
