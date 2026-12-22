// Sends the daily Home Team push. Runs from GitHub Actions; secrets come in as env vars.
const fs = require("fs"), vm = require("vm"), path = require("path"), webpush = require("web-push");
const ZONE = process.env.TZ_NAME || "Australia/Melbourne";
const HOUR = +(process.env.REMINDER_HOUR || 8), EVENING = +(process.env.EVENING_HOUR || 20);
let mode = process.env.MODE || "mission";
const URL = process.env.APP_URL || "https://siyo-caicedo.github.io/Happywife-/";

function local(date) {
  const p = {}; for (const { type, value } of new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(date)) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour };
}
// Only the cron entry that lands on HOUR local time sends (one entry covers summer time, the other winter time).
const sched = process.env.SCHEDULE || "";
if (sched) {
  const utcHour = +sched.split(" ")[1], now = new Date(), at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), utcHour, 17));
  const h = local(at).h;
  if (h === HOUR) mode = "mission"; else if (h === EVENING) mode = "words";
  else { console.log("Not this entry:", sched, "is", h + ":17 in", ZONE); process.exit(0); }
}

// Same deal as the app with default settings (all mission types, baby 0-3 months).
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../missions.js"), "utf8"), ctx);
const CATS = ctx.window.CATEGORIES, ALL = ctx.window.MISSIONS.map((m, i) => ({ ...m, id: i }));
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = str => { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const L = local(new Date()), today = new Date(Date.UTC(L.y, L.m - 1, L.d));
const n = Math.round((today - Date.UTC(2026, 0, 1)) / 864e5), wkend = [0, 6].includes(today.getUTCDay());
// About 80% of days deal from acts of service (her love language).
const SERVICE = ["rest", "night", "baby", "load", "home"], all = ALL.filter(m => !m.a || m.a.includes("n"));
const svc = rng(hash("day" + n))() < 0.8, pool = all.filter(m => SERVICE.includes(m.c) === svc);
const deck = pool.slice(), r = rng(hash((svc ? "s" : "o") + "mn" + Object.keys(CATS).join("") + Math.floor(n / pool.length)));
for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
let m = deck[n % deck.length];
for (let s = 0; s < deck.length; s++) { const x = deck[(n + s) % deck.length]; if (x.e < 3 || wkend) { m = x; break; } }

// Evening: tonight's words, the same pair the app shows.
const shuffle = (list, seed) => { const a = list.slice(), q = rng(seed); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(q() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const lineFor = (list, salt) => shuffle(list, hash(salt + Math.floor(n / list.length)))[n % list.length];
const payload = JSON.stringify(mode === "words"
  ? { title: "Tonight, tell her", body: lineFor(ctx.window.MUM_LINES, "mum") + " " + lineFor(ctx.window.THANKS_LINES, "thanks"), url: URL }
  : { title: "Today's mission: " + m.s, body: m.t, url: URL });
console.log("Sending:", payload);
// Phones come from two places: subscriptions.json in this repo, and the PUSH_SUBSCRIPTIONS secret.
// Both accept the code exactly as the app copies it ("HOMETEAM-PUSH {...}"), one or several, in any mix.
function parseCodes(text, where) {
  const out = []; if (!text) return out;
  const t = text.trim();
  try { const j = JSON.parse(t); (Array.isArray(j) ? j : [j]).forEach(x => out.push(x)); return out; } catch (e) {}
  for (const part of t.split(/HOMETEAM-PUSH\s*/).map(x => x.trim()).filter(Boolean)) {
    try { out.push(JSON.parse(part)); } catch (e) { console.log("Could not read a phone code in " + where + ". Copy it again from the app's Setup tab."); }
  }
  return out;
}
let subs = [];
try { subs = subs.concat(parseCodes(fs.readFileSync(path.join(__dirname, "subscriptions.json"), "utf8"), "subscriptions.json")); } catch (e) {}
subs = subs.concat(parseCodes(process.env.PUSH_SUBSCRIPTIONS, "the PUSH_SUBSCRIPTIONS secret"));
subs = subs.filter(x => x && x.endpoint && x.keys);
if (!subs.length) { console.log("No phone has been added yet. Add the PUSH_SUBSCRIPTIONS secret."); process.exit(1); }
if (!process.env.VAPID_PRIVATE) { console.log("Add the VAPID_PRIVATE secret first."); process.exit(1); }
webpush.setVapidDetails("mailto:home-team@users.noreply.github.com", process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
Promise.all(subs.map(s => webpush.sendNotification(s, payload, { TTL: 6 * 3600, urgency: "normal" })
  .then(res => console.log("sent", res.statusCode), err => { console.log("failed", err.statusCode, err.body); process.exitCode = 1; })));
