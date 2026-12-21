// Sends the daily Home Team push. Runs from GitHub Actions; secrets come in as env vars.
const fs = require("fs"), vm = require("vm"), path = require("path"), webpush = require("web-push");
const ZONE = process.env.TZ_NAME || "Australia/Melbourne";
const HOUR = +(process.env.REMINDER_HOUR || 8);
const URL = process.env.APP_URL || "https://siyo-caicedo.github.io/Happywife-/";

function local(date) {
  const p = {}; for (const { type, value } of new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(date)) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour };
}
// Only the cron entry that lands on HOUR local time sends (one entry covers summer time, the other winter time).
const sched = process.env.SCHEDULE || "";
if (sched) {
  const utcHour = +sched.split(" ")[1], now = new Date(), at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), utcHour, 17));
  if (local(at).h !== HOUR) { console.log("Not this entry:", sched, "is", local(at).h + ":17 in", ZONE); process.exit(0); }
}

// Same deal as the app with default settings (all mission types, baby 0-3 months).
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../missions.js"), "utf8"), ctx);
const CATS = ctx.window.CATEGORIES, ALL = ctx.window.MISSIONS.map((m, i) => ({ ...m, id: i }));
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = str => { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const L = local(new Date()), today = new Date(Date.UTC(L.y, L.m - 1, L.d));
const n = Math.round((today - Date.UTC(2026, 0, 1)) / 864e5), wkend = [0, 6].includes(today.getUTCDay());
const pool = ALL.filter(m => !m.a || m.a.includes("n")), deck = pool.slice(), r = rng(hash("mn" + Object.keys(CATS).join("") + Math.floor(n / pool.length)));
for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
let m = deck[n % deck.length];
for (let s = 0; s < deck.length; s++) { const x = deck[(n + s) % deck.length]; if (x.e < 3 || wkend) { m = x; break; } }

const payload = JSON.stringify({ title: "Today's mission: " + m.s, body: m.t, url: URL });
console.log("Sending:", payload);
// Phones that turned on notifications. A subscription is useless without VAPID_PRIVATE, which stays a secret.
let subs = []; try { subs = JSON.parse(fs.readFileSync(path.join(__dirname, "subscriptions.json"), "utf8")); } catch (e) { console.log("subscriptions.json missing or invalid"); }
if (!Array.isArray(subs)) subs = [subs];
if (!subs.length) { console.log("No phone has been added yet."); process.exit(0); }
if (!process.env.VAPID_PRIVATE) { console.log("Add the VAPID_PRIVATE secret first."); process.exit(1); }
webpush.setVapidDetails("mailto:home-team@users.noreply.github.com", process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
Promise.all(subs.map(s => webpush.sendNotification(s, payload, { TTL: 6 * 3600, urgency: "normal" })
  .then(res => console.log("sent", res.statusCode), err => { console.log("failed", err.statusCode, err.body); process.exitCode = 1; })));
