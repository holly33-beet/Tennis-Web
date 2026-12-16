/**
 * Western Tennis Club: sign-up data for the website.
 *
 * A standalone Google Apps Script (script.google.com → New project). It runs as you (Holly).
 *
 * 1. Exec "Sign up" page (GET with the sign-up key): names, sessions and timestamps from every
 *    Google Form response sheet in the sign-up folder, plus the website sign-ups, merged by week.
 *    Emails never leave the sheets.
 * 2. Member page /join (GET ?action=counts, no key): how many people are in each session hour.
 *    Numbers only, no names.
 * 3. Member page /join (POST, no key): saves a member's sign-up in YOUR sheet (Script Property
 *    SIGNUP_SHEET_ID), after checking, with a lock so two people can't take the last spot:
 *      - the hour opened (7 days before it starts, same clock time) and hasn't started
 *      - the hour isn't full (Google Form + website counted together)
 *      - the person has at most 2 hours that Monday–Sunday week (Form + website, matched by name)
 *
 * The sign-up key lives ONLY in Script Properties (SIGNUP_KEY). Not in this file or the GitHub repo.
 *
 * Deploy: Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone.
 * After changing this file: Deploy → Manage deployments → Edit (pencil) → Version: New version.
 * That keeps the same /exec URL, so the site needs no change.
 */

const FOLDER_ID = '1u3hMXCaDsMGOhTb8sWIRrTevgXjig7-4'; // the WTC sign-up folder in Drive (Google Form sheets)
const EXTRA_SHEET_IDS = [];      // Form response sheets kept outside the folder, if any
const CACHE_SECONDS = 60;        // exec page cache
const TZ = 'America/Toronto';
const SEASON_YEAR = 2026;        // Sep–Dec dates are this year, Jan–Aug the next (Form options have no year)
const SITE_TAB = 'Website sign-ups';
const SITE_HEADERS = ['Timestamp', 'Name', 'Session', 'Date', 'Start hour', 'Session type', 'Week (Monday)'];

// ---- Keep in sync with lib/session-schedule.ts ----
const MAX_HOURS = 2;
const OPEN_DAYS_BEFORE = 7;
const HOURS = [
  { day: 3, start: 21, cap: 16, kinds: ['Beginner Clinic', 'Beginner Play'] },
  { day: 3, start: 22, cap: 12, kinds: ['Open Play'] },
  { day: 4, start: 21, cap: 12, kinds: ['Intermediate Play'] },
  { day: 4, start: 22, cap: 12, kinds: ['Open Play'] },
  { day: 0, start: 20, cap: 28, kinds: ['Beginner Clinic', 'Open Play'] },
  { day: 0, start: 21, cap: 24, kinds: ['Open Play'] },
];
const DATES = [
  '2026-09-27', '2026-09-30', '2026-10-01', '2026-10-04', '2026-10-07', '2026-10-08',
  '2026-10-21', '2026-10-22', '2026-10-25', '2026-10-28', '2026-10-29',
  '2026-11-01', '2026-11-04', '2026-11-05', '2026-11-08', '2026-11-11', '2026-11-12',
  '2026-11-15', '2026-11-18', '2026-11-19', '2026-11-22', '2026-11-25', '2026-11-26',
  '2026-11-29', '2026-12-02', '2026-12-03',
  '2027-01-17', '2027-01-20', '2027-01-21', '2027-01-24', '2027-01-27', '2027-01-28',
  '2027-01-31', '2027-02-03', '2027-02-04', '2027-02-07', '2027-02-10', '2027-02-11',
  '2027-02-24', '2027-02-25', '2027-02-28', '2027-03-03', '2027-03-04',
  '2027-03-07', '2027-03-10', '2027-03-11', '2027-03-14', '2027-03-17', '2027-03-18',
  '2027-03-21', '2027-03-24', '2027-03-25', '2027-03-31', '2027-04-01',
];
// ----------------------------------------------------

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'counts') {
    // Short cache so many members opening the page don't re-read every sheet. Cleared on each sign-up.
    const c = CacheService.getScriptCache(), got = c.get('counts');
    if (got) return ContentService.createTextOutput(got).setMimeType(ContentService.MimeType.JSON);
    const out = JSON.stringify({ counts: tally_().counts, generated: new Date().toISOString() });
    c.put('counts', out, 15);
    return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
  }

  const key = PropertiesService.getScriptProperties().getProperty('SIGNUP_KEY');
  if (!key) return json_({ error: 'SIGNUP_KEY is not set in Script Properties.' });
  if (p.token !== key) return json_({ error: 'unauthorized' });

  const cache = CacheService.getScriptCache();
  const hit = cache.get('weeks');
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);

  const weeks = formSheets_().map(f => ({ title: f.title, created: f.created, monday: f.monday, rows: f.rows }));
  // Website sign-ups join the Form week with the same Monday, or become their own week.
  const site = siteRows_();
  const byWeek = {};
  site.forEach(r => (byWeek[r.week] = byWeek[r.week] || []).push({ name: r.name, sessions: r.label, time: r.time }));
  Object.keys(byWeek).forEach(w => {
    const wk = weeks.find(x => x.monday === w);
    if (wk) wk.rows = wk.rows.concat(byWeek[w]);
    else weeks.push({ title: 'Website sign-ups · week of ' + w, created: shiftDays_(w, -7) + 'T00:00:00.000Z', monday: w, rows: byWeek[w] });
  });
  weeks.sort((a, b) => (a.created < b.created ? -1 : 1));
  weeks.forEach(w => delete w.monday);

  const body = JSON.stringify({ weeks: weeks, generated: new Date().toISOString() });
  try { cache.put('weeks', body, CACHE_SECONDS); } catch (err) { /* over 100 KB: skip cache */ }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

// Member sign-up from the website (/join). Body: { action, name, agree, website, picks: [{date, start, kind, label}] }
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  if (!d || d.action !== 'signup') return json_({ ok: false, error: 'Bad request.' });
  if (d.website) return json_({ ok: true }); // honeypot filled: a bot, pretend it worked

  const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const picks = Array.isArray(d.picks) ? d.picks.slice(0, 6) : [];
  if (name.length < 2) return json_({ ok: false, error: 'Please add your first and last name.' });
  if (!picks.length) return json_({ ok: false, error: 'Pick at least one session.' });
  if (d.agree !== true) return json_({ ok: false, error: 'Please tick the rule.' });

  const id = PropertiesService.getScriptProperties().getProperty('SIGNUP_SHEET_ID');
  if (!id) return json_({ ok: false, error: 'Online sign-up isn’t open yet. Please use the club’s Google Form for now.' });

  // Check each pick against the schedule and the clock.
  const now = new Date();
  const wanted = [];
  for (let i = 0; i < picks.length; i++) {
    const pk = picks[i] || {};
    const date = String(pk.date || ''), start = Number(pk.start), kind = String(pk.kind || '');
    const slot = slotFor_(date, start);
    if (!slot || slot.kinds.indexOf(kind) < 0) return json_({ ok: false, error: 'That session doesn’t exist. Please reload the page.' });
    const starts = Utilities.parseDate(date + ' ' + start + ':00', TZ, 'yyyy-MM-dd H:mm');
    const opens = new Date(starts.getTime()); opens.setDate(opens.getDate() - OPEN_DAYS_BEFORE);
    if (now < opens) return json_({ ok: false, error: niceSlot_(date, start) + ' isn’t open yet. It opens one week before it starts.' });
    if (now >= starts) return json_({ ok: false, error: niceSlot_(date, start) + ' has already started.' });
    if (wanted.some(w => w.key === date + '|' + start)) return json_({ ok: false, error: 'You picked the same hour twice.' });
    wanted.push({ key: date + '|' + start, date: date, start: start, kind: kind, cap: slot.cap, week: mondayOf_(date),
      label: String(pk.label || '').slice(0, 120) || niceSlot_(date, start) + ' - ' + kind });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = tally_();
    const who = norm_(name);
    // Per hour: not already in it, and not full.
    for (let i = 0; i < wanted.length; i++) {
      const w = wanted[i], ppl = t.people[w.key] || {};
      if (ppl[who]) return json_({ ok: false, error: 'You’re already signed up for ' + niceSlot_(w.date, w.start) + '.', counts: t.counts });
      if ((t.counts[w.key] || 0) >= w.cap) return json_({ ok: false, error: niceSlot_(w.date, w.start) + ' is full.', counts: t.counts });
    }
    // Per week: at most MAX_HOURS, counting what they already have.
    const weeksAsked = {};
    wanted.forEach(w => (weeksAsked[w.week] = (weeksAsked[w.week] || 0) + 1));
    for (const wk in weeksAsked) {
      const have = Object.keys((t.hours[wk] || {})[who] || {}).length;
      if (have + weeksAsked[wk] > MAX_HOURS) {
        return json_({ ok: false, counts: t.counts, error: have
          ? 'You already have ' + have + ' hour' + (have > 1 ? 's' : '') + ' that week. The limit is ' + MAX_HOURS + ' hours from Monday to Sunday.'
          : 'The limit is ' + MAX_HOURS + ' hours from Monday to Sunday.' });
      }
    }
    const sh = siteSheet_(id);
    wanted.forEach(w => sh.appendRow([new Date(), name, w.label, w.date, w.start, w.kind, w.week]));
    SpreadsheetApp.flush();
    CacheService.getScriptCache().removeAll(['weeks', 'counts']);
    wanted.forEach(w => (t.counts[w.key] = (t.counts[w.key] || 0) + 1));
    return json_({ ok: true, counts: t.counts });
  } finally {
    lock.releaseLock();
  }
}

// ---------- data ----------

// Every person in every hour, from the Google Form sheets and the website sheet.
// counts[key] = people in that hour; people[key][name] = 1; hours[weekMonday][name][key] = 1.
function tally_() {
  const people = {}, hours = {};
  const add = (key, name) => {
    const n = norm_(name);
    if (!n) return;
    (people[key] = people[key] || {})[n] = 1;
    const wk = mondayOf_(key.split('|')[0]);
    ((hours[wk] = hours[wk] || {})[n] = hours[wk][n] || {})[key] = 1;
  };
  formSheets_().forEach(f => f.rows.forEach(r => splitSessions_(r.sessions).forEach(s => {
    const k = parseFormSession_(s);
    if (k) add(k, r.name);
  })));
  siteRows_().forEach(r => add(r.key, r.name));
  const counts = {};
  Object.keys(people).forEach(k => (counts[k] = Object.keys(people[k]).length));
  return { counts: counts, people: people, hours: hours };
}

function formSheets_() {
  const files = [];
  const it = DriveApp.getFolderById(FOLDER_ID).getFilesByType(MimeType.GOOGLE_SHEETS);
  while (it.hasNext()) files.push(it.next());
  EXTRA_SHEET_IDS.forEach(id => files.push(DriveApp.getFileById(id)));
  const siteId = PropertiesService.getScriptProperties().getProperty('SIGNUP_SHEET_ID');
  const out = [];
  files.forEach(f => {
    if (f.getId() === siteId) return;
    try {
      const book = SpreadsheetApp.openById(f.getId());
      const sheet = book.getSheets().find(s => /^form responses/i.test(s.getName())) || book.getSheets()[0];
      const values = sheet.getDataRange().getDisplayValues();
      if (!values.length) return;
      const head = values[0].map(h => String(h).toLowerCase());
      const iName = head.findIndex(h => h.includes('name') && !h.includes('email'));
      const iSess = head.findIndex(h => h.includes('session') && !h.includes('understand'));
      const iTime = head.findIndex(h => h.includes('timestamp'));
      if (iName < 0 || iSess < 0) return; // not a sign-up sheet
      const rows = values.slice(1)
        .filter(r => String(r[iName]).trim() && String(r[iSess]).trim())
        .map(r => ({ name: String(r[iName]).trim(), sessions: r[iSess], time: iTime >= 0 ? r[iTime] : '' }));
      // Which Monday–Sunday week this Form is for: from the first session date we can read.
      let monday = '';
      rows.some(r => splitSessions_(r.sessions).some(s => { const k = parseFormSession_(s); if (k) monday = mondayOf_(k.split('|')[0]); return !!k; }));
      out.push({ title: f.getName().trim(), created: f.getDateCreated().toISOString(), monday: monday, rows: rows });
    } catch (err) {
      // Skip a sheet we can't open rather than failing the whole page.
    }
  });
  return out;
}

function siteSheet_(id) {
  const book = SpreadsheetApp.openById(id);
  const sh = book.getSheetByName(SITE_TAB) || book.insertSheet(SITE_TAB);
  if (sh.getLastRow() === 0) sh.appendRow(SITE_HEADERS);
  return sh;
}

function siteRows_() {
  const id = PropertiesService.getScriptProperties().getProperty('SIGNUP_SHEET_ID');
  if (!id) return [];
  try {
    const sh = SpreadsheetApp.openById(id).getSheetByName(SITE_TAB);
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, SITE_HEADERS.length).getDisplayValues()
      .filter(r => String(r[1]).trim() && /^\d{4}-\d{2}-\d{2}$/.test(String(r[3]).trim()))
      .map(r => {
        const date = String(r[3]).trim(), start = Number(r[4]);
        return { time: r[0], name: String(r[1]).trim(), label: r[2], key: date + '|' + start, week: mondayOf_(date) };
      });
  } catch (err) { return []; }
}

// ---------- helpers ----------

function slotFor_(date, start) {
  if (DATES.indexOf(date) < 0) return null;
  const dow = new Date(date + 'T12:00:00Z').getUTCDay();
  return HOURS.find(h => h.day === dow && h.start === start) || null;
}

// "Wednesday, Nov. 4th, 9:00-10:00 PM - Beginner Clinic, Sunday, ..." -> one string per session.
function splitSessions_(s) {
  const re = new RegExp(',\\s*(?=(?:' + DAYS.join('|') + ')\\b)', 'i');
  return String(s).split(re).map(x => x.trim().replace(/,\s*$/, '')).filter(Boolean);
}

// One Form option -> "YYYY-MM-DD|startHour24", or '' if it can't be read.
function parseFormSession_(raw) {
  const m = String(raw).replace(/\s+/g, ' ').trim()
    .match(/^\w+,\s*([A-Za-z]+)\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{1,2})(?::\d{2})?\s*-\s*\d{1,2}(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return '';
  const mon = MONTHS[m[1].toLowerCase().slice(0, 4)] != null ? MONTHS[m[1].toLowerCase().slice(0, 4)] : MONTHS[m[1].toLowerCase().slice(0, 3)];
  if (mon == null) return '';
  const year = mon >= 7 ? SEASON_YEAR : SEASON_YEAR + 1;
  const h = (parseInt(m[3], 10) % 12) + ((m[4] || 'PM').toUpperCase() === 'PM' ? 12 : 0);
  return year + '-' + pad_(mon + 1) + '-' + pad_(parseInt(m[2], 10)) + '|' + h;
}

function mondayOf_(date) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function shiftDays_(date, n) { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function niceSlot_(date, start) {
  const d = new Date(date + 'T12:00:00Z');
  return DAYS[d.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate() +
    ', ' + (((start + 11) % 12) + 1) + ':00 PM';
}
function norm_(n) { return String(n || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
function pad_(n) { return (n < 10 ? '0' : '') + n; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
