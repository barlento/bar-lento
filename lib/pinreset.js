// Self-service PIN reset (owner 2026-12-18, "metti un'impostazione che possono resettarsi da soli i PIN, così si arrangiano"):
// on the PIN screen "Forgot your PIN?" emails the person a 6-digit code (Toast email, else the signed one, else the contact
// email), valid 15 minutes, 5 tries; the right code clears the PIN and signs out every device, then the app asks for a new PIN.
// Anyone can tap any name, so: one code per 2 minutes and 5 per day per name, and the email says "ignore it if you did not ask".
// No email on file → the manager resets it from the person sheet, as before.
const crypto = require("crypto");
const store = require("./store");
const accounts = require("./accounts");
const KEY = (n) => `barlento:pinreset:${n}`;
const COUNT = (n, day) => `barlento:pinreset:count:${n}:${day}`;
const TTL_S = 15 * 60, MAX_TRIES = 5, MAX_PER_DAY = 5;
const RESEND_MS = Number(process.env.PINRESET_RESEND_MS) || 2 * 60000; // the devserver shortens it so the suite does not wait
const TZ = "America/New_York";
const todayNY = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mask = (e) => { const [u, d] = String(e || "").split("@"); return (u ? u[0] : "") + "•••@" + (d || ""); };
const hash = (salt, code) => crypto.createHash("sha256").update(salt + ":" + code).digest("hex");
const getRec = async (name) => { try { const v = await store._redis("GET", KEY(name)); return v ? JSON.parse(v) : null; } catch (e) { return null; } };

async function emailFor(doc, name) { const rec = (await require("./whatsnew").recipients(doc).catch(() => [])).find((r) => r.name === name); return (rec && rec.email) || ""; }

async function request(doc, name) {
  const mail = require("./mail"); if (!mail.enabled()) return { error: "mail_off" };
  const email = await emailFor(doc, name); if (!email) return { error: "no_email" };
  const prev = await getRec(name);
  if (prev && Date.now() - prev.sentAt < RESEND_MS) return { error: "too_soon", retryIn: Math.ceil((RESEND_MS - (Date.now() - prev.sentAt)) / 1000), hint: mask(email) };
  const day = todayNY(); const count = Number(await store._redis("GET", COUNT(name, day)).catch(() => 0)) || 0;
  if (count >= MAX_PER_DAY) return { error: "too_many" };
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0"); const salt = crypto.randomBytes(8).toString("hex"); const first = name.split(/\s+/)[0];
  const text = `Hi ${first},\n\nYour Bar Lento PIN reset code is: ${code}\n\nIt works for 15 minutes. Enter it in the app, then choose your new 4-digit PIN. Your old PIN stops working and every phone is signed out.\n\nIf you did not ask for this, ignore this email: nothing changes.`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;color:#1D1D1F;max-width:560px;line-height:1.5"><p>Hi ${esc(first)},</p><p>Your Bar Lento PIN reset code is:</p><p style="font-family:'IBM Plex Mono',Menlo,monospace;font-size:28px;letter-spacing:.25em;margin:8px 0 16px">${code}</p><p>It works for 15 minutes. Enter it in the app, then choose your new 4-digit PIN. Your old PIN stops working and every phone is signed out.</p><p style="color:#6E6E73;font-size:13px">If you did not ask for this, ignore this email: nothing changes.</p></div>`;
  await mail.send({ to: email, subject: "Your Bar Lento PIN reset code", text, html });
  await store._redis("SET", KEY(name), JSON.stringify({ salt, hash: hash(salt, code), sentAt: Date.now(), tries: 0 }), "EX", TTL_S);
  await store._redis("SET", COUNT(name, day), String(count + 1), "EX", 86400).catch(() => {});
  return { ok: true, hint: mask(email), expiresIn: TTL_S };
}

async function confirm(name, code) {
  const rec = await getRec(name); if (!rec || Date.now() - rec.sentAt > TTL_S * 1000) { if (rec) await store._redis("DEL", KEY(name)).catch(() => {}); return { error: "expired" }; }
  if (!/^\d{6}$/.test(String(code || "")) || hash(rec.salt, String(code)) !== rec.hash) {
    rec.tries = (rec.tries || 0) + 1;
    if (rec.tries >= MAX_TRIES) { await store._redis("DEL", KEY(name)).catch(() => {}); return { error: "expired" }; }
    await store._redis("SET", KEY(name), JSON.stringify(rec), "EX", Math.max(60, Math.ceil(TTL_S - (Date.now() - rec.sentAt) / 1000))).catch(() => {});
    return { error: "wrong", left: MAX_TRIES - rec.tries };
  }
  await store._redis("DEL", KEY(name)).catch(() => {});
  await accounts.resetPin(name);
  await store.appendLog({ at: new Date().toISOString(), version: null, changes: [`PIN reset by ${name} (code sent to their email)`] }).catch(() => {});
  return { ok: true };
}

module.exports = { request, confirm, mask, RESEND_MS, TTL_S, MAX_TRIES, MAX_PER_DAY };
