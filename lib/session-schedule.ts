// Session plan for the member sign-up page (/join). Holly, 2026-12-16.
// - Dates: the club's court bookings sheet "Western Tennis Club Bookings 2026–2027" (read-only copy).
// - Hours, session names and member capacity: Holly's capacity table (one cap per hour, shared by the
//   session types in that hour). Session names match the Google Form wording.
// - Each hour opens for sign-up exactly 7 days before it starts and stays open until it is full.
// - Each member can take at most 2 hours per Monday–Sunday week.
// Keep DATES / HOURS in sync with the same lists in signups-apps-script.gs.

export type Day = "Sunday" | "Wednesday" | "Thursday";
export type Hour = { day: Day; start: number; end: number; cap: number; kinds: string[] }; // start/end in 24h

export const HOURS: Hour[] = [
  { day: "Wednesday", start: 21, end: 22, cap: 16, kinds: ["Beginner Clinic", "Beginner Play"] },
  { day: "Wednesday", start: 22, end: 23, cap: 12, kinds: ["Open Play"] },
  { day: "Thursday", start: 21, end: 22, cap: 12, kinds: ["Intermediate Play"] },
  { day: "Thursday", start: 22, end: 23, cap: 12, kinds: ["Open Play"] },
  { day: "Sunday", start: 20, end: 21, cap: 28, kinds: ["Beginner Clinic", "Open Play"] },
  { day: "Sunday", start: 21, end: 22, cap: 24, kinds: ["Open Play"] },
];

// Booked session dates, 2026–27 (no sessions in reading weeks, winter break, Oct 18, Feb 21, Mar 28).
export const DATES: string[] = [
  "2026-09-27", "2026-09-30", "2026-10-01", "2026-10-04", "2026-10-07", "2026-10-08",
  "2026-10-21", "2026-10-22", "2026-10-25", "2026-10-28", "2026-10-29",
  "2026-11-01", "2026-11-04", "2026-11-05", "2026-11-08", "2026-11-11", "2026-11-12",
  "2026-11-15", "2026-11-18", "2026-11-19", "2026-11-22", "2026-11-25", "2026-11-26",
  "2026-11-29", "2026-12-02", "2026-12-03",
  "2027-01-17", "2027-01-20", "2027-01-21", "2027-01-24", "2027-01-27", "2027-01-28",
  "2027-01-31", "2027-02-03", "2027-02-04", "2027-02-07", "2027-02-10", "2027-02-11",
  "2027-02-24", "2027-02-25", "2027-02-28", "2027-03-03", "2027-03-04",
  "2027-03-07", "2027-03-10", "2027-03-11", "2027-03-14", "2027-03-17", "2027-03-18",
  "2027-03-21", "2027-03-24", "2027-03-25", "2027-03-31", "2027-04-01",
];

export const MAX_HOURS = 2;
export const OPEN_DAYS_BEFORE = 7;

export const RULE_TEXT =
  "I understand that if I sign up for more than 2 hours of play and/or do not attend my registered session without providing at least 24 hours’ advance notice, I will receive a strike, resulting in a one-week cooldown period during which I will not be able to register for any sessions.";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (isoDate: string, hour = 12) => { const [y, m, d] = isoDate.split("-").map(Number); return new Date(y, m - 1, d, hour); };
const ord = (n: number) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
const h12 = (h: number) => `${((h + 11) % 12) + 1}:00`;

/** Monday (ISO) of the Monday–Sunday week that holds isoDate. */
export function mondayOf(isoDate: string) { const d = at(isoDate); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); }

export type Slot = {
  key: string;          // "2027-01-20|21": date + start hour; the unit that has a cap
  date: string; week: string; day: Day; dateText: string;
  time: string;         // "9:00-10:00 PM"
  cap: number; kinds: string[];
  opens: Date; starts: Date;
};

/** Session text in the Google Form's wording, so the exec page groups both sources together. */
export const formLabel = (s: Slot, kind: string) => `${s.day}, ${s.dateText}, ${s.time} - ${kind}`;

export function allSlots(): Slot[] {
  const out: Slot[] = [];
  DATES.forEach(date => {
    const day = DAY_NAMES[at(date).getDay()] as Day;
    HOURS.filter(h => h.day === day).forEach(h => {
      const starts = at(date, h.start);
      const opens = new Date(starts); opens.setDate(opens.getDate() - OPEN_DAYS_BEFORE); // same clock time a week earlier
      const d = at(date);
      out.push({
        key: `${date}|${h.start}`, date, week: mondayOf(date), day, dateText: `${MON[d.getMonth()]} ${ord(d.getDate())}`,
        time: `${h12(h.start)}-${h12(h.end)} PM`, cap: h.cap, kinds: h.kinds, opens, starts,
      });
    });
  });
  return out;
}

/** What the page shows: every Monday–Sunday week that has at least one slot open now. */
export function visibleWeeks(now = new Date()) {
  const slots = allSlots().filter(s => s.starts > now);
  const openWeeks = [...new Set(slots.filter(s => s.opens <= now).map(s => s.week))];
  const nextLocked = slots.find(s => s.opens > now);
  const weeks = openWeeks.sort().map(w => ({ monday: w, slots: slots.filter(s => s.week === w) }));
  return { weeks, nextOpen: weeks.length ? null : nextLocked ?? null };
}

export const prettyDate = (isoDate: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) =>
  at(isoDate).toLocaleDateString("en-CA", opts);
export const prettyTime = (d: Date) =>
  d.toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
