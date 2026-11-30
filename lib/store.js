// Shared storage for Bar Lento — Upstash Redis via REST (no npm dependencies).
// Env vars are injected automatically by the Vercel ↔ Upstash integration.
// Without them the site still works read-only from the seed file (data.json).

const seed = require("../data.json");

// Accept whatever prefix the Vercel ↔ Upstash integration was given (KV_, STORAGE_, REDIS_, …).
function findEnv(suffix) {
  const preferred = ["KV_" + suffix, "UPSTASH_REDIS_" + suffix, "STORAGE_" + suffix, "REDIS_" + suffix];
  for (const k of preferred) if (process.env[k]) return process.env[k];
  const any = Object.keys(process.env).find((k) => k.endsWith("_" + suffix) && process.env[k]);
  return any ? process.env[any] : "";
}
const REST_URL = findEnv("REST_API_URL") || findEnv("REST_URL") || "";
const REST_TOKEN = findEnv("REST_API_TOKEN") || findEnv("REST_TOKEN") || "";

const SCHEDULE_KEY = "barlento:schedule";
const CONFIRM_KEY = "barlento:confirm";
const LOG_KEY = "barlento:log";
const LOG_MAX = 3000;

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_STATUSES = ["", "closed", "holiday", "half", "event"];
const PUSH_KEY = "barlento:push";

function hasStorage() {
  return Boolean(REST_URL && REST_TOKEN);
}

async function redis(...command) {
  const res = await fetch(REST_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`Redis: ${json.error}`);
  return json.result;
}

function emptyWeek() {
  const w = { notes: {} };
  DAY_KEYS.forEach((k) => (w[k] = []));
  return w;
}

// Accepts old-style names like "Kayla (BAR)" and splits them into name/station.
function normalizeShift(s, idx) {
  const out = {
    id: String(s.id || `s${Date.now().toString(36)}${idx}`).slice(0, 64),
    name: String(s.name || "").trim().slice(0, 60),
    station: String(s.station || "").trim().slice(0, 12),
    start: /^\d{2}:\d{2}$/.test(s.start) ? s.start : "16:00",
    end: /^\d{2}:\d{2}$/.test(s.end) ? s.end : "22:00",
  };
  if (s.src === "toast" || s.src === "app") out.src = s.src; // a real clock-in (Toast POS or the app clock) written into a past week, not a shift planned by the manager
  const m = out.name.match(/^(.*?)\s*\((.+)\)\s*$/);
  if (m && !out.station) {
    out.name = m[1].trim();
    out.station = m[2].trim().slice(0, 12);
  }
  return out;
}

const events = require("./events");
function normalizeNote(n) {
  if (!n || typeof n !== "object") return null;
  const status = DAY_STATUSES.includes(n.status) ? n.status : "";
  const text = String(n.text || "").trim().slice(0, 140);
  if (!status && !text) return null;
  const out = { status, text };
  if (status === "event" && events.KEYS.includes(n.kind)) out.kind = n.kind; // the kind of private event (lib/events.js)
  if (status === "half") {
    out.open = /^\d{2}:\d{2}$/.test(n.open) ? n.open : "16:00";
    out.close = /^\d{2}:\d{2}$/.test(n.close) ? n.close : "19:00";
  }
  return out;
}

function normalizeData(raw) {
  const data = { staff: [], birthdays: {}, toastMap: {}, toastIgnore: [], appClock: [], extraHours: [], salaried: [], emails: {}, dept: {}, deptManual: [], weeks: {} };
  if (Array.isArray(raw.appClock)) data.appClock = raw.appClock.map((n) => String(n || "").trim().slice(0, 60)).filter(Boolean).slice(0, 80);
  if (Array.isArray(raw.extraHours)) data.extraHours = raw.extraHours.map((n) => String(n || "").trim().slice(0, 60)).filter(Boolean).slice(0, 80); // people whose hours outside the opening hours are counted as extra in the reports (owner 2026-10-26: Luis)
  if (Array.isArray(raw.salaried)) data.salaried = raw.salaried.map((n) => String(n || "").trim().slice(0, 60)).filter(Boolean).slice(0, 80); // fixed pay (owner 2026-11-01): no hours emails, no clock-ins in their app
  if (raw.dept && typeof raw.dept === "object") Object.keys(raw.dept).forEach((n) => { const v = raw.dept[n]; if (v === "kitchen" || v === "floor" || v === "management" || v === "owner" || v === "chef") data.dept[String(n).trim().slice(0, 60)] = v; }); // floor, kitchen or management; unset = floor
  if (raw.emails && typeof raw.emails === "object") Object.keys(raw.emails).slice(0, 200).forEach((n) => { const v = String(raw.emails[n] || "").trim().slice(0, 120); if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) data.emails[String(n).trim().slice(0, 60)] = v; }); // contact email for people who are not in Toast and sign nothing (Chiara, owner 2026-11-30): last fallback for the managers' emails
  data.deptManual = Array.isArray(raw.deptManual) ? raw.deptManual.map((n) => String(n || "").trim().slice(0, 60)).filter(Boolean).slice(0, 80) : []; // names whose department the manager chose by hand (Toast never overrides them)
  if (Array.isArray(raw.toastIgnore)) data.toastIgnore = raw.toastIgnore.map((v) => String(v || "").trim()).filter((v) => /^[A-Za-z0-9-]{8,64}$/.test(v)).slice(0, 200);
  if (raw.toastMap && typeof raw.toastMap === "object") {
    Object.keys(raw.toastMap).slice(0, 200).forEach((name) => {
      const v = String(raw.toastMap[name] || "").trim();
      if (/^[A-Za-z0-9-]{8,64}$/.test(v)) data.toastMap[String(name).trim().slice(0, 60)] = v;
    });
  }
  if (Array.isArray(raw.staff)) {
    data.staff = raw.staff.map((n) => String(n).trim().slice(0, 60)).filter(Boolean).slice(0, 80);
  }
  if (raw.birthdays && typeof raw.birthdays === "object") {
    Object.keys(raw.birthdays).slice(0, 200).forEach((name) => {
      const v = String(raw.birthdays[name] || "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) data.birthdays[String(name).trim().slice(0, 60)] = v;
    });
  }
  const weeks = raw.weeks && typeof raw.weeks === "object" ? raw.weeks : {};
  Object.keys(weeks)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort()
    .slice(0, 260)
    .forEach((k) => {
      const src = weeks[k] || {};
      const w = emptyWeek();
      DAY_KEYS.forEach((d) => {
        const list = Array.isArray(src[d]) ? src[d] : [];
        w[d] = list.slice(0, 40).map(normalizeShift);
        const note = normalizeNote(src.notes && src.notes[d]);
        if (note) w.notes[d] = note;
      });
      data.weeks[k] = w;
    });
  return data;
}

function seedDoc() {
  return {
    version: 1,
    data: normalizeData(seed),
    updatedAt: seed.publishedAt || new Date().toISOString(),
  };
}

async function getSchedule() {
  if (!hasStorage()) return { ...seedDoc(), source: "seed" };
  const raw = await redis("GET", SCHEDULE_KEY);
  if (!raw) {
    const doc = seedDoc();
    await redis("SET", SCHEDULE_KEY, JSON.stringify(doc));
    return { ...doc, source: "redis" };
  }
  const doc = JSON.parse(raw);
  return { ...doc, data: normalizeData(doc.data || {}), source: "redis" };
}

async function saveSchedule(doc) {
  await redis("SET", SCHEDULE_KEY, JSON.stringify(doc));
}

async function getConfirmations() {
  if (!hasStorage()) return {};
  const flat = await redis("HGETALL", CONFIRM_KEY);
  const out = {};
  if (Array.isArray(flat)) {
    for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = flat[i + 1];
  } else if (flat && typeof flat === "object") {
    Object.assign(out, flat);
  }
  return out;
}

async function setConfirmation(field, on) {
  if (on) await redis("HSET", CONFIRM_KEY, field, new Date().toISOString());
  else await redis("HDEL", CONFIRM_KEY, field);
}

async function removeConfirmations(fields) {
  if (fields.length) await redis("HDEL", CONFIRM_KEY, ...fields);
}

// Remove confirmations that point at shifts that no longer exist.
async function pruneConfirmations(data) {
  const valid = new Set();
  Object.keys(data.weeks).forEach((wk) => {
    DAY_KEYS.forEach((d) => data.weeks[wk][d].forEach((s) => valid.add(`${wk}:${d}:${s.id}`)));
  });
  const current = await getConfirmations();
  const stale = Object.keys(current).filter((f) => !valid.has(f));
  await removeConfirmations(stale);
}

// ---- change log (append-only) ----
async function appendLog(entry) {
  if (!hasStorage()) return;
  await redis("RPUSH", LOG_KEY, JSON.stringify(entry));
  await redis("LTRIM", LOG_KEY, -LOG_MAX, -1);
}

async function getLog(limit) {
  if (!hasStorage()) return [];
  const n = Math.max(1, Math.min(Number(limit) || 200, 1000));
  const raw = await redis("LRANGE", LOG_KEY, -n, -1);
  return (raw || []).map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean).reverse();
}

// ---- pending notification (changes accumulate, one push goes out) ----
const PENDING_KEY = "barlento:pending";
const PENDING_SINCE_KEY = "barlento:pending_since";
const PENDING_LAST_KEY = "barlento:pending_last";
// items: {kind:"newweek", week} | {kind:"update", text, names[]} — one JSON string each
async function appendPending(items) {
  if (!hasStorage() || !items.length) return;
  await redis("RPUSH", PENDING_KEY, ...items.map((x) => JSON.stringify(x)));
  await redis("LTRIM", PENDING_KEY, -300, -1);
  const now = new Date().toISOString();
  await redis("SET", PENDING_SINCE_KEY, now, "NX");
  await redis("SET", PENDING_LAST_KEY, now); // the manager is still editing: delivery waits for a quiet spell
}
async function getPending() {
  if (!hasStorage()) return { changes: [], since: null, last: null };
  const [raw, since, last] = await Promise.all([redis("LRANGE", PENDING_KEY, 0, -1), redis("GET", PENDING_SINCE_KEY), redis("GET", PENDING_LAST_KEY)]);
  const changes = (raw || []).map((x) => { try { const o = JSON.parse(x); return o && o.kind ? o : null; } catch (e) { return /^NEWWEEK:/.test(x) ? { kind: "newweek", week: x.slice(8) } : null; } }).filter(Boolean);
  return { changes, since: since || null, last: last || since || null };
}
async function clearPending() {
  if (!hasStorage()) return;
  await redis("DEL", PENDING_KEY, PENDING_SINCE_KEY, PENDING_LAST_KEY);
}

// ---- site-wide announcement (e.g. "new week posted"), shown once per device ----
const ANNOUNCE_KEY = "barlento:announce";
async function setAnnouncement(a) { if (hasStorage()) await redis("SET", ANNOUNCE_KEY, JSON.stringify(a)); }
async function getAnnouncement() {
  if (!hasStorage()) return null;
  const raw = await redis("GET", ANNOUNCE_KEY);
  try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}

// ---- push subscriptions (one per phone/browser) ----
async function getPushSubscriptions() {
  if (!hasStorage()) return [];
  const flat = await redis("HGETALL", PUSH_KEY);
  const out = [];
  const push = (v) => { try { out.push(JSON.parse(v)); } catch (e) {} };
  if (Array.isArray(flat)) { for (let i = 0; i + 1 < flat.length; i += 2) push(flat[i + 1]); }
  else if (flat && typeof flat === "object") Object.values(flat).forEach(push);
  return out;
}
function pushId(endpoint) {
  return require("crypto").createHash("sha256").update(String(endpoint)).digest("hex").slice(0, 32);
}
async function savePushSubscription(sub) {
  await redis("HSET", PUSH_KEY, pushId(sub.endpoint), JSON.stringify(sub));
}
async function removePushSubscription(endpoint) {
  await redis("HDEL", PUSH_KEY, pushId(endpoint));
}

module.exports = {
  _redis: redis,
  DAY_KEYS,
  appendPending,
  getPending,
  clearPending,
  setAnnouncement,
  getAnnouncement,
  getPushSubscriptions,
  savePushSubscription,
  removePushSubscription,
  DAY_STATUSES,
  hasStorage,
  normalizeData,
  getSchedule,
  saveSchedule,
  getConfirmations,
  setConfirmation,
  removeConfirmations,
  pruneConfirmations,
  appendLog,
  getLog,
};
