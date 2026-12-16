"use client";
import { useEffect, useMemo, useState } from "react";
import { SIGNUPS } from "@/lib/signups-config";
import { MAX_SESSIONS, RULE_TEXT, nextWeek, prettyDate, sessionsForWeek, mondayOf, type WeekSession } from "@/lib/session-schedule";

// Member sign-up for next week's sessions (public, no exec passcode).
// Sends name, email and the picked sessions to the club's Apps Script (doPost), which saves them in
// the sign-up sheet. The exec "Sign up" page then lists them next to the Google Form responses.
type Status = { kind: "idle" | "sending" | "done" | "error"; msg?: string };

export function MemberSignup() {
  // Computed in the browser so the week is based on the visitor's today, not the build date.
  const [week, setWeek] = useState<ReturnType<typeof nextWeek> | null>(null);
  useEffect(() => {
    // ?week=YYYY-MM-DD previews another week (for execs checking the page).
    const q = new URLSearchParams(window.location.search).get("week");
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) {
      const d = new Date(q + "T12:00:00");
      const m = mondayOf(d);
      const monday = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-${String(m.getDate()).padStart(2, "0")}`;
      const sun = new Date(m); sun.setDate(sun.getDate() + 6);
      setWeek({ monday, sunday: `${sun.getFullYear()}-${String(sun.getMonth() + 1).padStart(2, "0")}-${String(sun.getDate()).padStart(2, "0")}`, sessions: sessionsForWeek(monday), upcoming: null });
    } else setWeek(nextWeek());
  }, []);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [agree, setAgree] = useState(false);
  const [trap, setTrap] = useState(""); // hidden field; bots fill it, people don't
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const byDay = useMemo(() => {
    const g: { day: string; dateText: string; items: WeekSession[] }[] = [];
    week?.sessions.forEach(s => {
      const last = g[g.length - 1];
      if (last && last.day === s.day) last.items.push(s); else g.push({ day: s.day, dateText: s.dateText, items: [s] });
    });
    return g;
  }, [week]);

  if (!week) return <div className="card su-empty"><p className="small">Loading next week’s sessions…</p></div>;

  const range = `${prettyDate(week.monday, { month: "short", day: "numeric" })} – ${prettyDate(week.sunday, { month: "short", day: "numeric" })}`;

  if (!week.sessions.length) {
    return (
      <div className="card su-empty ms-card">
        <div className="label">Week of {range}</div>
        <h2 className="ms-h">No sessions next week</h2>
        <p>There are no club sessions booked for that week.{week.upcoming ? <> Sessions start again on <b>{prettyDate(week.upcoming)}</b>. Sign-ups open the week before.</> : null}</p>
      </div>
    );
  }

  const toggle = (id: string) => {
    setStatus({ kind: "idle" });
    setPicked(p => p.includes(id) ? p.filter(x => x !== id) : p.length >= MAX_SESSIONS ? p : [...p, id]);
  };
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const ready = name.trim().split(/\s+/).length >= 2 && emailOk && picked.length > 0 && agree;

  const submit = async () => {
    if (!ready || status.kind === "sending") return;
    if (!SIGNUPS.url) { setStatus({ kind: "error", msg: "Online sign-up isn’t connected yet. Please use the club’s Google Form for now." }); return; }
    setStatus({ kind: "sending" });
    const sessions = week.sessions.filter(s => picked.includes(s.id)).map(s => s.label);
    try {
      // text/plain keeps this a "simple" request, so the browser doesn't need a CORS pre-check.
      const res = await fetch(SIGNUPS.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "signup", week: week.monday, name: name.trim(), email: email.trim(), sessions, agree, website: trap }),
      });
      let data: { ok?: boolean; error?: string; updated?: boolean } = {};
      try { data = await res.json(); } catch { throw new Error("Online sign-up isn’t open yet. Please use the club’s Google Form for now."); }
      if (!data.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      setStatus({ kind: "done", msg: data.updated ? "Your sign-up for this week was updated." : "You’re signed up." });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setStatus({ kind: "error", msg: /fetch|network/i.test(m) ? "Couldn’t reach the sign-up sheet. Check your connection and try again." : m });
    }
  };

  if (status.kind === "done") {
    const mine = week.sessions.filter(s => picked.includes(s.id));
    return (
      <div className="card ms-card">
        <div className="label">Week of {range}</div>
        <h2 className="ms-h">{status.msg}</h2>
        <ul className="ms-done">{mine.map(s => <li key={s.id}><b>{s.day}, {s.dateText}</b> · {s.time} · {s.kind}</li>)}</ul>
        <p className="small">Can’t make it? Tell the exec at least 24 hours before, or it counts as a strike. To change your picks, sign up again with the same email.</p>
        <button className="btn sm" type="button" onClick={() => setStatus({ kind: "idle" })}>Change my sessions</button>
      </div>
    );
  }

  return (
    // No <form>: same reason as the exec gate (sandboxed previews block form submission).
    <div className="card ms-card">
      <div className="ms-top">
        <div>
          <div className="label">Next week</div>
          <h2 className="ms-h">{range}</h2>
        </div>
        <div className="ms-count"><b>{picked.length}</b>/{MAX_SESSIONS}<span className="small">sessions picked</span></div>
      </div>
      <p className="small">Pick up to {MAX_SESSIONS} one-hour sessions.</p>

      <div className="ms-days" style={{ ["--ms-n" as string]: byDay.length }}>
        {byDay.map(g => (
          <fieldset key={g.day} className="ms-day">
            <legend>{g.day}<span>{g.dateText}</span></legend>
            {g.items.map(s => {
              const on = picked.includes(s.id);
              const full = !on && picked.length >= MAX_SESSIONS;
              return (
                <label key={s.id} className={`ms-slot${on ? " on" : ""}${full ? " off" : ""}`}>
                  <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(s.id)} />
                  <span className="ms-time">{s.time}</span>
                  <span className="ms-kind">{s.kind}</span>
                </label>
              );
            })}
          </fieldset>
        ))}
      </div>

      <div className="ms-fields">
        <label className="field"><span className="label">First and last name</span>
          <input className="inp" autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="Jane Smith" /></label>
        <label className="field"><span className="label">Email</span>
          <input className="inp" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@uwo.ca" /></label>
        <input className="ms-trap" tabIndex={-1} autoComplete="off" aria-hidden value={trap} onChange={e => setTrap(e.target.value)} name="website" />
      </div>

      <label className="ms-agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>{RULE_TEXT}</span></label>

      <div className="ms-actions">
        <button className="btn" type="button" disabled={!ready || status.kind === "sending"} onClick={submit}>
          {status.kind === "sending" ? "Signing up…" : "Sign up"}
        </button>
        {!ready && <span className="small">{!picked.length ? "Pick at least one session." : name.trim().split(/\s+/).length < 2 ? "Add your first and last name." : !emailOk ? "Add a valid email." : !agree ? "Tick the rule above." : ""}</span>}
      </div>
      {status.kind === "error" && <p className="err-t">{status.msg}</p>}
      <p className="small ms-privacy">Your email goes to the club exec only. It is never shown on this site.</p>
    </div>
  );
}
