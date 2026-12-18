const store = require("../lib/store");
const auth = require("../lib/auth");
const { diffData } = require("../lib/diff");
const push = require("../lib/push");
const toast = require("../lib/toast");
const accounts = require("../lib/accounts");
const staffsync = require("../lib/staffsync");
const punch = require("../lib/punch");
const former = require("../lib/former");
const backfill = require("../lib/backfill");
const presence = require("../lib/presence");
const remind = require("../lib/remind");

function send(res, status, body) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(status).send(JSON.stringify(body));
}

// One-time data fixes decided by the owner, applied on the next visit and never again (flag key per migration).
async function migrations(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-09-19-marta-app";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const data = doc.data; const list = Array.isArray(data.appClock) ? data.appClock.slice() : [];
  if (!(data.staff || []).includes("Marta") || list.includes("Marta")) return doc;
  list.push("Marta"); // Marta is salaried and clocks in from the app, never on the Toast terminal (owner's decision 2026-09-19)
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, data, { appClock: list })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: ["Marta now clocks in from the app (salaried, owner's decision)"] }).catch(() => {});
  return next;
}

// Marta before the opening (owner's correction 2026-09-19): her hours were variable (4–8 h, roughly 11 AM–6 PM) and
// nobody has exact times, so NO entries are written for that period (never invent times). The 25 entries written earlier
// with the wrong hours (3:30–10/11 PM, marked manual/by owner) are removed once; real app clock-ins are never touched.
async function migrationMartaDays(doc) {
  if (!store.hasStorage()) return;
  const FLAG = "barlento:migr:2026-09-19-marta-days-undo";
  if (await store._redis("GET", FLAG).catch(() => null)) return;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const wrong = (await punch.all("Marta").catch(() => [])).filter((e) => e && e.manual && e.by === "owner");
  if (wrong.length) await store._redis("HDEL", "barlento:punch:Marta", ...wrong.map((e) => e.id)).catch(() => {});
  await store._redis("DEL", "barlento:backfill_at:v3").catch(() => {}); // the pre-launch history drops them on the next visit
  await store.appendLog({ at: new Date().toISOString(), changes: [`Marta: ${wrong.length} owner-entered days removed (hours before the opening were variable; nothing is recorded for that period)`] }).catch(() => {});
}

// Empty past weeks (owner's request 2026-09-20): weeks the history import created before the opening and that hold no
// shift and no day note are removed once (the week of 2026-09-07 has the renovation closures and stays).
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
function isEmptyWeek(w) { return !DAYS.some((d) => (w[d] || []).length) && !Object.values(w.notes || {}).some((n) => n && (n.status || (n.text || "").trim())); }
async function migrationEmptyWeeks(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-09-20-empty-weeks";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const weeks = Object.assign({}, doc.data.weeks || {});
  const gone = Object.keys(weeks).filter((wk) => wk < "2026-09-07" && isEmptyWeek(weeks[wk])).sort();
  if (!gone.length) return doc;
  gone.forEach((wk) => delete weeks[wk]);
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, doc.data, { weeks })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: [`Empty past weeks removed: ${gone.join(", ")}`] }).catch(() => {});
  return next;
}

// Test accounts are plain staff (owner 2026-09-21): whatever department they carry, they get no manager tools (auth.roleFrom),
// and this one-time fix puts them back on the floor so the roster says so too.
async function migrationTestFloor(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-09-21-test-floor";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const tests = (doc.data.staff || []).filter(auth.isTestName).filter((n) => ((doc.data.dept || {})[n] || "floor") !== "floor");
  if (!tests.length) return doc;
  const dept = Object.assign({}, doc.data.dept); tests.forEach((n) => { dept[n] = "floor"; });
  const deptManual = [...new Set((doc.data.deptManual || []).concat(tests))];
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, doc.data, { dept, deptManual })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: [`Test accounts back to Floor: ${tests.join(", ")}`] }).catch(() => {});
  return next;
}

// Owner 2026-09-21: Giordano (Executive Chef) and Luis (Sous Chef) are salaried and clock in from the phone like Marta.
// Toast already marks them salaried (automatic app clock); the explicit list makes the button survive a Toast outage.
// Owner 2026-10-26: Luis is salaried for 40 h a week and his extra hours (outside the standard opening hours) are paid by the hour,
// so the reports count them in red for him. One-time: puts him in data.extraHours (the person sheet can add or remove anyone).
async function migrationExtraLuis(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-10-26-extra-luis";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const list = Array.isArray(doc.data.extraHours) ? doc.data.extraHours.slice() : [];
  if (!(doc.data.staff || []).includes("Luis") || list.includes("Luis")) return doc;
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, doc.data, { extraHours: list.concat(["Luis"]) })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: ["Luis: extra hours outside the opening hours are counted in the reports (owner's decision)"] }).catch(() => {});
  return next;
}
// Owner 2026-10-27: Marta keeps the app clock (salaried, works extra hours, the only way to see her time); Giordano and Luis
// clock on the Toast terminal. One-time: the explicit list becomes ["Marta"]; the person sheet switch changes it from here on.
async function migrationMartaAppOnly(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-10-27-marta-app-only";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const staff = doc.data.staff || []; const list = Array.isArray(doc.data.appClock) ? doc.data.appClock : [];
  const next_list = staff.includes("Marta") ? ["Marta"] : [];
  if (JSON.stringify(list) === JSON.stringify(next_list)) return doc;
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, doc.data, { appClock: next_list })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: [`App clock: ${next_list.length ? next_list.join(", ") + " clock" + (next_list.length === 1 ? "s" : "") + " in from the app" : "nobody from the list"}; everyone else on Toast clocks in on the terminal (owner's decision)`] }).catch(() => {});
  return next;
}
// Owner 2026-11-01 ("Giordano, Luis e Marta sono a paga fissa: via mail non deve arrivare più nulla, e togli le timbrature dall'app"):
// one-time: data.salaried = those three (Marta leaves the app clock). From here on the owner switches anyone in the person sheet.
async function migrationSalaried(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-11-01-salaried";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const staff = doc.data.staff || []; const names = ["Giordano", "Luis", "Marta"].filter((n) => staff.includes(n));
  for (const n of names) { if (await punch.openEntry(n).catch(() => null)) await punch.punch(n, false, "migration salaried").catch(() => {}); } // an app clock-in still open is closed now: there is no Clock out button any more
  const salaried = (Array.isArray(doc.data.salaried) ? doc.data.salaried : []).concat(names.filter((n) => !(doc.data.salaried || []).includes(n)));
  const appClock = (Array.isArray(doc.data.appClock) ? doc.data.appClock : []).filter((n) => !names.includes(n));
  if (JSON.stringify(salaried) === JSON.stringify(doc.data.salaried || []) && JSON.stringify(appClock) === JSON.stringify(doc.data.appClock || [])) return doc;
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, doc.data, { salaried, appClock })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: [`Salaried (owner's decision): ${names.join(", ") || "nobody"} — no hours emails, no clock-ins in their app`] }).catch(() => {});
  return next;
}
async function migrationSalariedAppClock(doc) {
  if (!store.hasStorage()) return doc;
  const FLAG = "barlento:migr:2026-09-21-salaried-app";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const list = Array.isArray(doc.data.appClock) ? doc.data.appClock.slice() : [];
  const add = ["Giordano", "Luis"].filter((n) => (doc.data.staff || []).includes(n) && !list.includes(n));
  if (!add.length) return doc;
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(Object.assign({}, doc.data, { appClock: list.concat(add) })), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: add.map((n) => `${n} clocks in from the app (salaried, owner's decision)`) }).catch(() => {});
  return next;
}

// Owner 2026-11-30 ("gli orari ora li farà mia moglie insieme alla floor manager: Chiara Tinazzi deve avere tutti gli accessi, Rachel
// Reyes anche ma con meno accessi; Marta lasciala per ora"): one-time, Chiara joins the staff by hand as Owner (she is not in Toast;
// owner = every tool, View as, promotions, reports, no documents to sign) and Rachel, already on staff from Toast as a Server, becomes
// Management (full manager tools, no owner-only extras). Both go in deptManual so a Toast job title never changes them back.
// The fake devserver skips it (MIGRATIONS_PEOPLE_OFF): the suites keep their own staff; the function is exported for its in-process check.
async function migrationChiaraRachel(doc) {
  if (!store.hasStorage() || process.env.MIGRATIONS_PEOPLE_OFF) return doc;
  const FLAG = "barlento:migr:2026-11-30-chiara-rachel";
  if (await store._redis("GET", FLAG).catch(() => null)) return doc;
  await store._redis("SET", FLAG, new Date().toISOString()).catch(() => {});
  const data = JSON.parse(JSON.stringify(doc.data)); data.dept = data.dept || {}; data.deptManual = Array.isArray(data.deptManual) ? data.deptManual : []; const lines = [];
  if (!(data.staff || []).includes("Chiara")) { data.staff = (data.staff || []).concat(["Chiara"]); lines.push("Chiara added to the staff as Owner (plans the schedule with the floor manager; owner's decision)"); }
  if (data.dept.Chiara !== "owner") { data.dept.Chiara = "owner"; if (!lines.length) lines.push("Chiara is now Owner (owner's decision)"); }
  if (!data.deptManual.includes("Chiara")) data.deptManual.push("Chiara");
  if ((data.staff || []).includes("Rachel") && data.dept.Rachel !== "management") { data.dept.Rachel = "management"; if (!data.deptManual.includes("Rachel")) data.deptManual.push("Rachel"); lines.push("Rachel is now Management (floor manager; owner's decision)"); }
  if (!lines.length) return doc;
  const next = { version: (doc.version || 0) + 1, data: store.normalizeData(data), updatedAt: doc.updatedAt };
  await store.saveSchedule(next);
  await store.appendLog({ at: new Date().toISOString(), version: next.version, changes: lines }).catch(() => {});
  return next;
}

// Owner 2026-11-30 ("passa a Chiara sulla sua mail tutte le istruzioni per accedere alla app; non deve essere messa su Toast"): one-time,
// her contact email is recorded (data.emails, the last fallback for the managers' emails) and the welcome email (lib/welcome.js) goes out.
// SET NX so two polls never send it twice; a failed send clears the flag and the next poll tries again.
async function migrationChiaraWelcome(doc) {
  if (!store.hasStorage() || process.env.MIGRATIONS_PEOPLE_OFF) return doc;
  const FLAG = "barlento:migr:2026-11-30-chiara-welcome", EMAIL = "chiaratinazzi@barlentony.com";
  if (!(doc.data.staff || []).includes("Chiara")) return doc;
  let out = doc;
  if (((doc.data.emails || {}).Chiara || "") !== EMAIL) {
    const data = store.normalizeData(Object.assign({}, doc.data, { emails: Object.assign({}, doc.data.emails || {}, { Chiara: EMAIL }) }));
    out = { version: (doc.version || 0) + 1, data, updatedAt: doc.updatedAt }; await store.saveSchedule(out);
  }
  const got = await store._redis("SET", FLAG, new Date().toISOString(), "NX").catch(() => null); if (!got) return out;
  const r = await require("../lib/welcome").send("Chiara", "owner", EMAIL).catch((e) => ({ sent: false, skipped: String((e && e.message) || e).slice(0, 80) }));
  if (!r.sent) { await store._redis("DEL", FLAG).catch(() => {}); return out; }
  await store.appendLog({ at: new Date().toISOString(), version: out.version, changes: [`Welcome email with the access instructions sent to Chiara (${EMAIL})`] }).catch(() => {});
  return out;
}

// Owner 2026-12-18 ("il PIN della Andrea non va sull'app; risolvimi tu il problema"): one-time, Andrea's PIN is cleared (she creates
// a new one at the next tap) and the duplicate "Andrea Trial Shift" (a Toast trial profile no longer active, no upcoming shifts)
// leaves the staff exactly like a manager's Remove: upcoming shifts deleted, past weeks kept, access closed, guid ignored, former register.
async function migrationAndreaPin(doc) {
  if (!store.hasStorage() || process.env.MIGRATIONS_PEOPLE_OFF) return doc;
  const FLAG = "barlento:migr:2026-12-18-andrea-pin";
  if (!(await store._redis("SET", FLAG, new Date().toISOString(), "NX").catch(() => null))) return doc;
  const lines = []; let out = doc;
  if ((doc.data.staff || []).includes("Andrea")) { await accounts.resetPin("Andrea").catch(() => {}); lines.push("Staff: PIN reset for Andrea (owner's request: she creates a new one at the next tap)"); }
  const gone = "Andrea Trial Shift";
  if ((doc.data.staff || []).includes(gone)) {
    const data = JSON.parse(JSON.stringify(doc.data)); const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
    const addD = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }; let shifts = 0;
    Object.keys(data.weeks || {}).forEach((wk) => DAYS.forEach((d, i) => { if (addD(wk, i) < today) return; const before = (data.weeks[wk][d] || []).length; data.weeks[wk][d] = (data.weeks[wk][d] || []).filter((s) => s.name !== gone); shifts += before - data.weeks[wk][d].length; }));
    const own = (data.toastMap || {})[gone] || null;
    data.staff = data.staff.filter((n) => n !== gone); if (data.toastMap) delete data.toastMap[gone];
    const guid = own && !data.staff.some((n) => (data.toastMap || {})[n] === own) ? own : null; // found 2026-12-18: this duplicate shares its Toast employee with the real "Andrea" — that id must stay hers (not ignored, not in the former register)
    if (guid) data.toastIgnore = Array.from(new Set((data.toastIgnore || []).concat([guid])));
    ["dept", "birthdays", "emails"].forEach((k) => { if (data[k]) delete data[k][gone]; });
    ["deptManual", "appClock", "salaried", "extraHours"].forEach((k) => { if (Array.isArray(data[k])) data[k] = data[k].filter((n) => n !== gone); });
    out = { version: (doc.version || 0) + 1, data: store.normalizeData(data), updatedAt: doc.updatedAt };
    await store.saveSchedule(out); await store.pruneConfirmations(out.data).catch(() => {});
    await former.note(gone, { guid, by: "owner" }).catch(() => {}); await accounts.removeAccounts([gone]).catch(() => {}); await punch.archive([gone]).catch(() => {});
    lines.push(`Staff: removed ${gone} (duplicate trial profile, owner's request)${shifts ? ` — ${shifts} upcoming shift${shifts === 1 ? "" : "s"} deleted` : ""}`);
  }
  if (lines.length) await store.appendLog({ at: new Date().toISOString(), version: out.version, changes: lines }).catch(() => {});
  return out;
}

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      // Automatic delivery: any visit checks whether pending changes have waited long enough and sends them.
      if (store.hasStorage()) await push.flushPending(false).catch(() => null);
      const [doc0, confirmations, announcement] = await Promise.all([store.getSchedule(), store.getConfirmations(), store.getAnnouncement().catch(() => null)]);
      // New Toast employees appear in Staff by themselves (never throws, never while the manager is editing).
      const docS = await staffsync.syncFromToast(doc0).then((r) => r.doc).catch(() => doc0);
      const docM = await migrations(docS).catch(() => docS);
      await migrationMartaDays(docM).catch(() => {});
      const docE = await migrationEmptyWeeks(docM).catch(() => docM);
      const docT = await migrationTestFloor(docE).catch(() => docE);
      const docL = await migrationSalariedAppClock(docT).catch(() => docT);
      const docX = await migrationExtraLuis(docL).catch(() => docL);
      const docMA = await migrationMartaAppOnly(docX).catch(() => docX);
      const docSa = await migrationSalaried(docMA).catch(() => docMA);
      const docCR = await migrationChiaraRachel(docSa).catch(() => docSa);
      const docCW = await migrationChiaraWelcome(docCR).catch(() => docCR);
      const doc = await migrationAndreaPin(docCW).catch(() => docCW);
      // Past weeks follow Toast by themselves (real clock-ins replace the plan; last 8 weeks, every 6 h).
      const doc1 = await backfill.auto(doc, doc0.updatedAt).catch(() => doc);
      // A signed-in device polling = that person has the app open: note it for the manager's live Staff list.
      { const tok = String(req.headers["x-staff-token"] || ""); if (tok) accounts.whoIs(tok, doc1.data.staff).then((n) => presence.touch(n)).catch(() => {}); }
      // Morning reminders and "not clocked in" alerts ride on the polls (lib/remind, once per day / per person, cheap otherwise).
      await remind.tick(doc1).catch(() => {});
      return send(res, 200, {
        version: doc1.version,
        updatedAt: doc1.updatedAt,
        data: doc1.data,
        confirmations,
        announcement,
        features: { storage: store.hasStorage(), admin: auth.adminEnabled(), push: push.pushEnabled(), toast: toast.enabled(), mail: require("../lib/mail").enabled(), ai: require("../lib/ai").enabled() },
      });
    }

    if (req.method === "POST") {
      if (!auth.adminEnabled()) return send(res, 503, { error: "admin_disabled" });
      const role = await auth.roleFrom(req);
      if (!role) return send(res, 401, { error: "unauthorized" });
      if (!store.hasStorage()) return send(res, 503, { error: "storage_missing" });

      const body = req.body || {};
      if (role === "chef" && body.action) return send(res, 403, { error: "chef_forbidden" });
      if (body.action === "backfillToast") { // manager: past weeks from the clock-ins already in Toast (idempotent)
        const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || "") ? body.from : (() => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - 12); return d.toISOString().slice(0, 10); })();
        const r = await backfill.backfillFromToast(await store.getSchedule(), from);
        if (r.error) return send(res, 503, { error: r.error });
        const confirmations = await store.getConfirmations();
        return send(res, 200, { ok: true, clockIns: r.clockIns, added: r.added, replaced: r.replaced, changed: r.changed || [], weeks: r.weeks, seen: r.seen, skippedOpen: r.skippedOpen, unknown: r.unknown, from: r.from, to: r.to, firstIn: r.firstIn, lastIn: r.lastIn, version: r.doc.version, updatedAt: r.doc.updatedAt, data: r.doc.data, confirmations });
      }
      const data = store.normalizeData(body.data || {});
      const current = await store.getSchedule();
      if (typeof body.version === "number" && body.version !== current.version) {
        return send(res, 409, { error: "version_conflict", version: current.version, data: current.data, updatedAt: current.updatedAt });
      }

      // The chef may change kitchen shifts only: with those stripped from both sides, old and new must be identical
      // (no new weeks, no day settings, no staff/birthday/department changes, no shift of a floor person, no free-typed name).
      if (role === "chef") {
        const kitchen = new Set(auth.kitchenNames(current.data));
        const strip = (d) => { const c = JSON.parse(JSON.stringify(d)); Object.keys(c.weeks || {}).forEach((wk) => { ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].forEach((k) => { c.weeks[wk][k] = (c.weeks[wk][k] || []).filter((sh) => !kitchen.has(sh.name)); }); }); return c; };
        // A new week is allowed when, kitchen shifts aside, it is an empty week (the chef plans the kitchen before Marta plans the floor).
        const oldS = strip(current.data), newS = strip(data);
        const blank = (w) => DAYS.every((k) => !(w[k] || []).length) && !Object.values(w.notes || {}).some((n) => n && (n.status || (n.text || "").trim()));
        Object.keys(newS.weeks || {}).forEach((wk) => { if (!(oldS.weeks || {})[wk] && blank(newS.weeks[wk])) delete newS.weeks[wk]; });
        if (JSON.stringify(oldS) !== JSON.stringify(newS)) return send(res, 403, { error: "chef_forbidden", detail: "Kitchen shifts only" });
      }
      // Only the owner (Titolare) promotes to Direzione / Titolare or demotes them (owner's decision 2026-09-20)
      if (role === "manager") {
        const top = (d) => new Set((d.staff || []).filter((n) => ["management", "owner"].includes((d.dept || {})[n])));
        const before = top(current.data), after = top(data);
        if ([...before].some((n) => !after.has(n)) || [...after].some((n) => !before.has(n))) return send(res, 403, { error: "owner_only", detail: "Only the owner can change who is Management or Owner" });
        const both = (n) => (current.data.staff || []).includes(n) && (data.staff || []).includes(n); // removing a salaried person from staff is still the manager's (the set is compared on the names present in both)
        const sb = new Set(auth.salariedNames(current.data).filter(both)), sa = new Set(auth.salariedNames(data).filter(both)); // who is salaried is the owner's call too (2026-11-01)
        if ([...sb].some((n) => !sa.has(n)) || [...sa].some((n) => !sb.has(n))) return send(res, 403, { error: "owner_only", detail: "Only the owner can change who is salaried" });
      }
      const { changes, resetKeys, notable, newWeeks } = diffData(current.data, data);
      // Someone removed from staff loses their personal access (PIN + devices). Past shifts stay in the archive,
      // and their Toast employee must not come back at the next sync.
      const gone = (current.data.staff || []).filter((n) => !data.staff.includes(n));
      const ignore = new Set(data.toastIgnore || []);
      gone.forEach((n) => { delete data.toastMap[n]; });
      const stillLinked = new Set(data.staff.map((n) => (data.toastMap || {})[n]).filter(Boolean)); // two names on one Toast employee (a duplicate): removing one must not ignore the employee of the other
      gone.forEach((n) => { const g = (current.data.toastMap || {})[n]; if (g && !stillLinked.has(g)) ignore.add(g); });
      data.toastIgnore = Array.from(ignore);
      data.appClock = (data.appClock || []).filter((n) => data.staff.includes(n)); // app clock only for people still here
      data.extraHours = (data.extraHours || []).filter((n) => data.staff.includes(n));
      data.salaried = (data.salaried || []).filter((n) => data.staff.includes(n)); // salaried only for people still here
      const doc = { version: (current.version || 0) + 1, data, updatedAt: new Date().toISOString() };
      await store.saveSchedule(doc);
      for (const n of auth.salariedNames(data).filter((x) => !auth.salariedNames(current.data).includes(x))) { if (await punch.openEntry(n).catch(() => null)) await punch.punch(n, false, "set salaried").catch(() => {}); } // a clock-in left open could never be closed again (no button any more)
      await store.removeConfirmations(resetKeys).catch(() => {});
      await store.pruneConfirmations(data).catch(() => {});
      if (gone.length) {
        for (const n of gone) { const g = (current.data.toastMap || {})[n] || null; await former.note(n, { guid: g && !stillLinked.has(g) ? g : null, by: "manager" }).catch(() => {}); }
        await accounts.removeAccounts(gone).catch(() => {}); await punch.archive(gone).catch(() => {});
      }
      if (changes.length) {
        await store.appendLog({ at: doc.updatedAt, version: doc.version, changes: changes.slice(0, 200) }).catch(() => {});
        // Only what matters to each employee accumulates; delivered by itself, one push per person about their own
        // changes, once the manager has been quiet for 10 minutes (lib/push.flushPending, never at night).
        const items = newWeeks.map((wk) => ({ kind: "newweek", week: wk })).concat(notable.map((c) => ({ kind: "update", text: c.text, names: c.names || [] })));
        if (items.length) await store.appendPending(items).catch(() => {});
      }
      const confirmations = await store.getConfirmations();
      return send(res, 200, { version: doc.version, updatedAt: doc.updatedAt, data: doc.data, confirmations, changes: changes.length });
    }

    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { error: "method_not_allowed" });
  } catch (err) {
    return send(res, 500, { error: "server_error", detail: String(err && err.message || err) });
  }
};
module.exports.migrationChiaraRachel = migrationChiaraRachel; // for the in-process check in tools/tests/salaried.test.js
module.exports.migrationChiaraWelcome = migrationChiaraWelcome;
module.exports.migrationAndreaPin = migrationAndreaPin;
