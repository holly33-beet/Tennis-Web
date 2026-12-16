// Weekly session plan for the member sign-up page (/join).
// Times and session types copied from the club's Google Form (Week 6, Nov 2026). Edit here if the plan changes.
// Which dates actually have courts comes from the Budget data (WTC.sessions dates), so breaks and
// skipped weeks close sign-ups by themselves.
import { WTC } from "@/lib/budget";

export type Slot = { day: "Sunday" | "Wednesday" | "Thursday"; start: string; end: string; ampm: "PM"; kind: string };

export const WEEKLY_PLAN: Slot[] = [
  { day: "Wednesday", start: "9:00", end: "10:00", ampm: "PM", kind: "Beginner Clinic" },
  { day: "Wednesday", start: "9:00", end: "10:00", ampm: "PM", kind: "Beginner Play" },
  { day: "Wednesday", start: "10:00", end: "11:00", ampm: "PM", kind: "Open Play" },
  { day: "Thursday", start: "9:00", end: "10:00", ampm: "PM", kind: "Intermediate Play" },
  { day: "Thursday", start: "10:00", end: "11:00", ampm: "PM", kind: "Open Play" },
  { day: "Sunday", start: "8:00", end: "9:00", ampm: "PM", kind: "Beginner Clinic" },
  { day: "Sunday", start: "8:00", end: "9:00", ampm: "PM", kind: "Open Play" },
  { day: "Sunday", start: "9:00", end: "10:00", ampm: "PM", kind: "Open Play" },
];

export const MAX_SESSIONS = 2; // the club rule: at most 2 hours a week, every session is 1 hour

export const RULE_TEXT =
  "I understand that if I sign up for more than 2 hours of play and/or do not attend my registered session without providing at least 24 hours’ advance notice, I will receive a strike, resulting in a one-week cooldown period during which I will not be able to register for any sessions.";

const DAY_INDEX = { Sunday: 0, Wednesday: 3, Thursday: 4 } as const;
const MON = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const ord = (n: number) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

/** Monday that starts the week containing d (weeks run Monday to Sunday, like the form). */
export function mondayOf(d: Date) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12); return addDays(x, -((x.getDay() + 6) % 7)); }

/** Dates with booked courts, per weekday, from the Budget data. */
function courtDates(): Set<string> {
  const all = new Set<string>();
  Object.values(WTC.sessions).forEach(s => s.dates.forEach(d => all.add(d)));
  return all;
}

export type WeekSession = { id: string; label: string; day: string; date: string; dateText: string; time: string; kind: string };

/** Sessions in the week starting on monday (ISO), using only dates that have courts booked. */
export function sessionsForWeek(monday: string): WeekSession[] {
  const booked = courtDates();
  const m = fromIso(monday);
  const out: WeekSession[] = [];
  WEEKLY_PLAN.forEach(s => {
    const d = addDays(m, (DAY_INDEX[s.day] + 6) % 7);
    const date = iso(d);
    if (!booked.has(date)) return;
    const dateText = `${MON[d.getMonth()]} ${ord(d.getDate())}`;
    const time = `${s.start}-${s.end} ${s.ampm}`;
    // Same wording as the Google Form options, so the exec Sign up page reads both the same way.
    const label = `${s.day}, ${dateText}, ${time} - ${s.kind}`;
    out.push({ id: `${date}|${s.start}|${s.kind}`.toLowerCase().replace(/\s+/g, "-"), label, day: s.day, date, dateText, time, kind: s.kind });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date)); // stable: keeps WEEKLY_PLAN order within a day
}

/** The week members sign up for: next Monday to Sunday. Also returns the next week that has sessions. */
export function nextWeek(today = new Date()) {
  const monday = iso(addDays(mondayOf(today), 7));
  const sessions = sessionsForWeek(monday);
  let upcoming: string | null = null;
  if (!sessions.length) {
    const later = [...courtDates()].filter(d => d > monday).sort()[0];
    upcoming = later ?? null;
  }
  return { monday, sunday: iso(addDays(fromIso(monday), 6)), sessions, upcoming };
}

export const prettyDate = (isoDate: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) =>
  fromIso(isoDate).toLocaleDateString("en-CA", opts);
