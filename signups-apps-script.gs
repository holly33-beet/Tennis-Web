/**
 * Western Tennis Club: sign-up data for the website's Progress page.
 *
 * A standalone Google Apps Script (script.google.com → New project). It runs as you, so it can
 * read the response sheets you can view, even ones you don't own. It sends back ONLY each
 * person's name, the sessions they picked and the timestamp. Emails and notes never leave the sheet.
 *
 * Every response sheet in the sign-up folder is included automatically, so a new week's form
 * shows up on the site without anyone typing anything.
 *
 * The sign-up key lives ONLY in this project's Script Properties (Project Settings → Script
 * Properties → SIGNUP_KEY). It is not in this file, the site's code, or the GitHub repo.
 *
 * Member sign-ups from the site's /join page come in through doPost and go to the sheet in
 * Script Properties SIGNUP_SHEET_ID (a sheet you own). See SIGNUPS-SETUP.md, "Member sign-up page".
 *
 * Deploy: Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone.
 * After changing this file: Deploy → Manage deployments → Edit (pencil) → Version: New version.
 * That keeps the same /exec URL, so the site needs no change.
 * Copy the Web app URL (ends in /exec) into the site config. Execs type the key on the Progress page.
 */

const FOLDER_ID = '1u3hMXCaDsMGOhTb8sWIRrTevgXjig7-4'; // the WTC sign-up folder in Drive
const EXTRA_SHEET_IDS = [];      // response sheets kept outside the folder, if any
const CACHE_SECONDS = 60;        // how long Google caches the answer (fewer sheet reads)

// Member sign-ups from the website's /join page are saved in a Google Sheet YOU own (the folder's
// sheets belong to other execs and are view-only, so the script can't write there).
// Put that sheet's ID in Script Properties as SIGNUP_SHEET_ID. One tab per week: "Week of 2027-01-18".
const MAX_SESSIONS = 2;
const HEADERS = ['Timestamp', 'Email address', 'What is your first and last name?',
  'What hour session would you like to register for (choose a maximum of 2)?', 'I understand the 2-hour and 24-hour notice rule'];

function doGet(e) {
  const key = PropertiesService.getScriptProperties().getProperty('SIGNUP_KEY');
  if (!key) return json_({ error: 'SIGNUP_KEY is not set in Script Properties.' });
  if (!e || !e.parameter || e.parameter.token !== key) return json_({ error: 'unauthorized' });

  const cache = CacheService.getScriptCache();
  const hit = cache.get('weeks');
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);

  const files = [];
  const it = DriveApp.getFolderById(FOLDER_ID).getFilesByType(MimeType.GOOGLE_SHEETS);
  while (it.hasNext()) files.push(it.next());
  EXTRA_SHEET_IDS.forEach(id => files.push(DriveApp.getFileById(id)));

  const weeks = [];
  files.forEach(f => {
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
      weeks.push({ title: f.getName().trim(), created: f.getDateCreated().toISOString(), rows: rows });
    } catch (err) {
      // Skip a sheet we can't open rather than failing the whole page.
    }
  });
  // Website sign-ups: each "Week of YYYY-MM-DD" tab is its own week.
  const siteId = PropertiesService.getScriptProperties().getProperty('SIGNUP_SHEET_ID');
  if (siteId) {
    try {
      SpreadsheetApp.openById(siteId).getSheets().forEach(sh => {
        const m = sh.getName().match(/^Week of (\d{4}-\d{2}-\d{2})$/);
        if (!m) return;
        const v = sh.getDataRange().getDisplayValues().slice(1).filter(r => String(r[2]).trim() && String(r[3]).trim());
        weeks.push({ title: 'Website sign-ups · week of ' + m[1], created: m[1] + 'T00:00:00.000Z',
          rows: v.map(r => ({ name: String(r[2]).trim(), sessions: r[3], time: r[0] })) });
      });
    } catch (err) { /* sheet missing or not shared: skip */ }
  }
  weeks.sort((a, b) => (a.created < b.created ? -1 : 1));

  const body = JSON.stringify({ weeks: weeks, generated: new Date().toISOString() });
  try { cache.put('weeks', body, CACHE_SECONDS); } catch (err) { /* over 100 KB: skip cache */ }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

// Member sign-up from the website (/join). Open to anyone: no key needed, but it only appends/updates
// one row per email per week in the site sheet, and nothing is sent back except ok/error.
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  if (!d || d.action !== 'signup') return json_({ ok: false, error: 'Bad request.' });
  if (d.website) return json_({ ok: true }); // honeypot filled: a bot, pretend it worked

  const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const email = String(d.email || '').trim().toLowerCase().slice(0, 120);
  const week = String(d.week || '');
  const sessions = (Array.isArray(d.sessions) ? d.sessions : []).map(s => String(s).replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean);
  if (name.split(' ').length < 2) return json_({ ok: false, error: 'Please add your first and last name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json_({ ok: false, error: 'Please add a valid email.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return json_({ ok: false, error: 'Bad week.' });
  if (!sessions.length) return json_({ ok: false, error: 'Pick at least one session.' });
  if (sessions.length > MAX_SESSIONS) return json_({ ok: false, error: 'You can sign up for at most ' + MAX_SESSIONS + ' hours a week.' });
  if (d.agree !== true) return json_({ ok: false, error: 'Please tick the rule.' });
  // Only this week or next week can be signed up for.
  const start = new Date(week + 'T12:00:00'), now = new Date();
  if (start.getTime() < now.getTime() - 7 * 864e5 || start.getTime() > now.getTime() + 14 * 864e5) return json_({ ok: false, error: 'Sign-ups for that week are closed.' });

  const id = PropertiesService.getScriptProperties().getProperty('SIGNUP_SHEET_ID');
  if (!id) return json_({ ok: false, error: 'Online sign-up isn’t open yet. Please use the club’s Google Form for now.' });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book = SpreadsheetApp.openById(id);
    const tab = 'Week of ' + week;
    const sh = book.getSheetByName(tab) || book.insertSheet(tab);
    if (sh.getLastRow() === 0) sh.appendRow(HEADERS);
    const row = [new Date(), email, name, sessions.join(', '), 'Yes'];
    // One sign-up per email per week: a second one replaces the first.
    const emails = sh.getLastRow() > 1 ? sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0]).toLowerCase()) : [];
    const at = emails.indexOf(email);
    if (at > -1) sh.getRange(at + 2, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
    CacheService.getScriptCache().remove('weeks');
    return json_({ ok: true, updated: at > -1 });
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
