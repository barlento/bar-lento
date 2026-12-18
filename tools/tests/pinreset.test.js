// "Forgot your PIN?" (owner 2026-12-18): a 6-digit code by email clears the PIN; one code per resend window, 5 tries, no email → ask the manager.
// Also the one-time Andrea fix, in-process. Runs right after the rules suite (Sierrah has a PIN and a Toast email; Pietro has no email yet).
const { chromium } = require("playwright");
const B = "http://127.0.0.1:4173"; const errors = []; const JH = { "Content-Type": "application/json" };
const j = async (u, o) => { const r = await fetch(B + u, o); let x = null; try { x = await r.json(); } catch (e) {} return { s: r.status, j: x }; };
const post = (body) => j("/api/me", { method: "POST", headers: JH, body: JSON.stringify(body) });
const codeMails = async () => (await (await fetch(B + "/__mail")).json()).filter((m) => [].concat(m.to).includes("sierrah@example.com") && /PIN reset code/.test(m.subject || ""));
const codeOf = (m) => (m && m.text && (m.text.match(/\b(\d{6})\b/) || [])[1]) || null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let r = await post({ action: "begin", name: "Sierrah" }); console.log("1 Sierrah begin:", JSON.stringify(r.j));
  if (!r.j.hasPin) { r = await post({ action: "create", name: "Sierrah", pin: "7777" }); console.log("   (created 7777:", r.s + ")"); }
  const before = (await codeMails()).length;
  r = await post({ action: "pinReset", name: "Sierrah" }); console.log("2 pinReset:", r.s, JSON.stringify(r.j)); if (r.s !== 200 || !r.j.ok || r.j.hint !== "s•••@example.com") errors.push("pinReset request failed");
  const mails = await codeMails(); const code = codeOf(mails[mails.length - 1]); console.log("3 code email:", mails.length - before, "new | code found:", !!code, "| subject:", mails.length && mails[mails.length - 1].subject);
  if (mails.length !== before + 1 || !code) errors.push("no code email");
  r = await post({ action: "pinReset", name: "Sierrah" }); console.log("4 again at once:", r.s, r.j && r.j.error, "| retryIn", r.j && r.j.retryIn); if (r.s !== 429 || r.j.error !== "too_soon") errors.push("resend throttle missing");
  r = await post({ action: "pinResetConfirm", name: "Sierrah", code: code === "000000" ? "000001" : "000000" }); console.log("5 wrong code:", r.s, JSON.stringify(r.j)); if (r.s !== 401 || r.j.left !== 4) errors.push("wrong code handling");
  r = await post({ action: "pinResetConfirm", name: "Sierrah", code }); console.log("6 right code:", r.s, JSON.stringify(r.j)); if (r.s !== 200) errors.push("right code refused");
  r = await post({ action: "begin", name: "Sierrah" }); console.log("7 after reset: hasPin", r.j.hasPin); if (r.j.hasPin) errors.push("PIN not cleared");
  r = await post({ action: "pinResetConfirm", name: "Sierrah", code }); console.log("8 code reused:", r.s, r.j && r.j.error); if (r.s !== 410) errors.push("code reusable");
  r = await post({ action: "login", name: "Sierrah", pin: "7777" }); console.log("9 old PIN after reset:", r.s, r.j && r.j.error); if (r.s === 200) errors.push("old PIN still works");
  r = await post({ action: "pinReset", name: "Pietro" }); console.log("10 Pietro (no email on file):", r.s, r.j && r.j.error); if (r.s !== 404 || r.j.error !== "no_email") errors.push("no-email case wrong");
  r = await post({ action: "pinReset", name: "Nobody" }); console.log("11 unknown name:", r.s); if (r.s !== 404) errors.push("unknown name accepted");
  const lg = await j("/api/log?limit=3", { headers: { "x-admin-password": "segreta" } }); const line = ((lg.j && lg.j.entries) || []).flatMap((e) => e.changes).find((c) => /PIN reset by Sierrah/.test(c)); console.log("12 history:", line || "-"); if (!line) errors.push("no history line");

  // UI: Sierrah's phone — Forgot your PIN? → code → Create your PIN → 7777 (so the later suites find her PIN)
  await wait(1200); // past the devserver's short resend window
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await p.goto(B + "/?v=pr1"); await p.waitForSelector("#whoOverlay.show");
  // the name has no PIN right now: give it one first so the screen is the real "Enter your PIN" case
  r = await post({ action: "create", name: "Sierrah", pin: "1234" });
  await p.click('.who-name[data-name="Sierrah"]'); await p.waitForFunction(() => document.getElementById("pinTitle").textContent === "Enter your PIN");
  const link = await p.evaluate(() => { const b = document.getElementById("pinForgot"); return { shown: !!b && getComputedStyle(b).display !== "none" && getComputedStyle(document.getElementById("pinHint")).display !== "none", text: b && b.textContent }; });
  console.log("13 link on the PIN screen:", JSON.stringify(link)); if (!link.shown || link.text !== "Forgot your PIN?") errors.push("Forgot link missing");
  const before2 = (await codeMails()).length;
  await p.click("#pinForgot"); await p.waitForFunction(() => getComputedStyle(document.getElementById("pinCode")).display !== "none", null, { timeout: 8000 });
  const step = await p.evaluate(() => ({ title: document.getElementById("pinTitle").textContent, lead: document.getElementById("pinCodeLead").textContent, pad: getComputedStyle(document.getElementById("pinPad")).display }));
  console.log("14 code step:", JSON.stringify(step)); if (step.title !== "Check your email" || !/6-digit code to s•••@example\.com/.test(step.lead) || step.pad !== "none") errors.push("code step wrong");
  await p.screenshot({ path: require("path").join(__dirname, "..", "out", "pinreset-code.png") });
  let m2 = []; for (let i = 0; i < 20 && m2.length <= before2; i++) { await wait(250); m2 = await codeMails(); }
  const code2 = codeOf(m2[m2.length - 1]); console.log("15 new code mailed:", m2.length - before2, "| found:", !!code2);
  await p.fill("#pinCodeInput", "111111"); await p.click("#pinCodeGo"); await p.waitForFunction(() => /Wrong code/.test(document.getElementById("pinErr").textContent), null, { timeout: 8000 }); console.log("16 wrong code in the UI:", await p.textContent("#pinErr"));
  await p.fill("#pinCodeInput", code2 || "000000"); await p.click("#pinCodeGo"); await p.waitForFunction(() => document.getElementById("pinTitle").textContent === "Create your PIN", null, { timeout: 8000 });
  const padBack = await p.evaluate(() => getComputedStyle(document.getElementById("pinPad")).display !== "none" && getComputedStyle(document.getElementById("pinCode")).display === "none"); console.log("17 right code → Create your PIN, keypad back:", padBack); if (!padBack) errors.push("keypad not back");
  for (const k of "7777") await p.click(`#pinPad button[data-k="${k}"]`); await p.waitForFunction(() => document.getElementById("pinTitle").textContent === "Confirm your PIN"); for (const k of "7777") await p.click(`#pinPad button[data-k="${k}"]`);
  await p.waitForFunction(() => !document.body.classList.contains("locked"), null, { timeout: 10000 }); console.log("18 new PIN saved, signed in:", await p.evaluate(() => localStorage.getItem("bl_me_name")));
  await b.close();
  r = await post({ action: "login", name: "Sierrah", pin: "7777" }); console.log("19 login with the new PIN:", r.s); if (r.s !== 200) errors.push("new PIN does not work");

  // 20. in-process: the one-time Andrea fix (PIN cleared, the trial duplicate removed like a manager's Remove, past weeks kept)
  {
    delete process.env.MIGRATIONS_PEOPLE_OFF;
    const store = require("../../lib/store"), accounts = require("../../lib/accounts"), former = require("../../lib/former"), punch = require("../../lib/punch");
    const kv = new Map(); const saved = []; const calls = []; store.hasStorage = () => true; store.saveSchedule = async (d) => { saved.push(d); }; store.pruneConfirmations = async () => {}; store.appendLog = async (e) => { kv.set("log", (kv.get("log") || []).concat(e.changes)); };
    store._redis = async (...a) => { const c = a[0]; if (c === "GET") return kv.has(a[1]) ? kv.get(a[1]) : null; if (c === "SET") { if (a.includes("NX") && kv.has(a[1])) return null; kv.set(a[1], String(a[2])); return "OK"; } if (c === "DEL") return kv.delete(a[1]) ? 1 : 0; throw new Error("stub: " + c); };
    accounts.resetPin = async (n) => { calls.push("resetPin:" + n); }; accounts.removeAccounts = async (ns) => { calls.push("removeAccounts:" + ns.join(",")); }; former.note = async (n, i) => { calls.push("former:" + n + ":" + (i.guid || "")); }; punch.archive = async (ns) => { calls.push("archive:" + ns.join(",")); };
    const { migrationAndreaPin } = require("../../api/data");
    const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); const mon = (iso) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
    const cur = mon(ny), prev = mon(new Date(Date.parse(cur + "T12:00:00Z") - 7 * 86400000).toISOString().slice(0, 10)), next = mon(new Date(Date.parse(cur + "T12:00:00Z") + 7 * 86400000).toISOString().slice(0, 10));
    const wk = () => ({ mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [], notes: {} }); const weeks = { [prev]: wk(), [next]: wk() }; weeks[prev].tue.push({ id: "p1", name: "Andrea Trial Shift", station: "", start: "16:00", end: "22:00" }); weeks[next].wed.push({ id: "f1", name: "Andrea Trial Shift", station: "", start: "16:00", end: "22:00" }, { id: "f2", name: "Andrea", station: "", start: "16:00", end: "22:00" });
    const mk = (trialGuid) => ({ version: 9, data: store.normalizeData({ staff: ["Joe", "Andrea", "Andrea Trial Shift"], toastMap: { Andrea: "guid-andrea-0001", "Andrea Trial Shift": trialGuid }, dept: { Andrea: "floor", "Andrea Trial Shift": "floor" }, weeks: JSON.parse(JSON.stringify(weeks)) }) });
    // the real case: the duplicate shares its Toast employee with the real Andrea → that id is never ignored, her link stays
    const d1 = await migrationAndreaPin(mk("guid-andrea-0001")); const d2 = await migrationAndreaPin(d1);
    const res = { staff: d1.data.staff, ignore: d1.data.toastIgnore, andreaLink: d1.data.toastMap.Andrea, pastKept: d1.data.weeks[prev].tue.length, futureLeft: d1.data.weeks[next].wed.map((s) => s.name), version: d1.version, calls: calls.slice(), log: kv.get("log"), second: d2 === d1 };
    console.log("20 Andrea fix (shared Toast id):", JSON.stringify(res));
    if (d1.data.staff.includes("Andrea Trial Shift") || !d1.data.staff.includes("Andrea") || d1.data.toastIgnore.length || d1.data.toastMap.Andrea !== "guid-andrea-0001" || res.pastKept !== 1 || res.futureLeft.join() !== "Andrea" || d1.version !== 10 || !calls.includes("resetPin:Andrea") || !calls.includes("removeAccounts:Andrea Trial Shift") || !calls.includes("former:Andrea Trial Shift:") || d2 !== d1 || !(kv.get("log") || []).some((l) => /1 upcoming shift deleted/.test(l))) errors.push("Andrea migration wrong (shared id)");
    // a duplicate with its own Toast id is ignored like any manager's Remove
    kv.clear(); calls.length = 0; const d3 = await migrationAndreaPin(mk("guid-trial-0002"));
    console.log("20b own Toast id:", JSON.stringify({ ignore: d3.data.toastIgnore, former: calls.filter((c) => /^former/.test(c)) }));
    if (d3.data.toastIgnore.join() !== "guid-trial-0002" || !calls.includes("former:Andrea Trial Shift:guid-trial-0002")) errors.push("Andrea migration wrong (own id)");
  }

  // 21. the manager's own Remove: two names on ONE Toast employee → removing the duplicate never ignores the employee of the other
  {
    const M = { "Content-Type": "application/json", "x-admin-password": "segreta" };
    let g = await j("/api/data"); let data = JSON.parse(JSON.stringify(g.j.data)); const sg = data.toastMap.Sierrah;
    data.staff.push("Sierrah Dup"); data.toastMap["Sierrah Dup"] = sg; let pp = await j("/api/data", { method: "POST", headers: M, body: JSON.stringify({ version: g.j.version, data }) });
    g = await j("/api/data"); data = JSON.parse(JSON.stringify(g.j.data)); const had = data.staff.includes("Sierrah Dup") && data.toastMap["Sierrah Dup"] === sg;
    data.staff = data.staff.filter((n) => n !== "Sierrah Dup"); pp = await j("/api/data", { method: "POST", headers: M, body: JSON.stringify({ version: g.j.version, data }) });
    g = await j("/api/data"); const after = { removed: !g.j.data.staff.includes("Sierrah Dup"), sierrahLink: g.j.data.toastMap.Sierrah === sg, ignored: (g.j.data.toastIgnore || []).includes(sg) };
    console.log("21 duplicate on one Toast employee: added", had, "| after Remove:", pp.s, JSON.stringify(after)); if (!sg || !had || pp.s !== 200 || !after.removed || !after.sierrahLink || after.ignored) errors.push("removing a duplicate ignored the shared Toast employee");
  }
  console.log("ERRORS:", errors.length ? errors : "none");
})().catch((e) => { console.log("FAIL", e.message.split("\n")[0]); process.exit(1); });
