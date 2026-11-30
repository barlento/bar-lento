// Welcome email for a person who runs the app without Toast (owner 2026-11-30: "passa a Chiara sulla sua mail tutte le istruzioni
// per accedere alla app; Chiara non deve essere messa su Toast, fa solo gli orari tramite l'app"). Italian first, English below,
// the same white card as the other emails. render(name, role) → {subject, html, text}; send(name, role, email) mails it.
const APP = "https://bar-lento.vercel.app";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function content(name, role) {
  const first = String(name || "").split(/\s+/)[0];
  const owner = role === "owner", mgr = owner || role === "manager";
  const it = {
    hi: `Ciao ${first},`,
    intro: owner ? "da oggi gli orari del Bar Lento si fanno dall'app. Non serve Toast: Toast resta solo per le timbrature dei dipendenti. Tu sei Titolare nell'app, con tutti gli accessi."
      : mgr ? "da oggi gli orari del Bar Lento si fanno dall'app. Tu sei Direzione: fai gli orari e gestisci il team dall'app."
      : "ecco come entrare nell'app del Bar Lento.",
    steps: [
      ["Apri l'app", `${APP} sul telefono (funziona anche dal computer).`],
      ["Mettila nella Home come un'app", "iPhone: Safari → tasto Condividi → \"Aggiungi alla schermata Home\" → Aggiungi. Android: Chrome → tre puntini → \"Aggiungi a schermata Home\" / Installa."],
      ["Entra con il tuo nome", `tocca \"${first}\", crea un PIN di 4 cifre. Lo scegli tu, lo chiede una volta sola per telefono. Niente email, niente password.`],
      ["Attiva gli avvisi", "tocca \"Notify me\" e poi Consenti: ricevi le richieste del team, chi non ha timbrato, chi è ancora timbrato dopo la chiusura."],
    ],
    canTitle: mgr ? "Cosa puoi fare" : "Cosa trovi",
    can: mgr ? [
      ["Orari", "\"New week\" copia la settimana scorsa o parte vuota; \"Add shift\" su un giorno (nome, postazione, inizio, fine); tocca un turno per cambiarlo o cancellarlo. Si salva da solo. I ragazzi ricevono un avviso personale circa 10 minuti dopo l'ultima modifica. Sala e Cucina sono due calendari: selettore in alto. \"Copy as text\" per incollare il programma in WhatsApp."],
      ["Giorno (⋯ sul giorno)", "Aperto / Mezza giornata / Evento privato (tipo + nota per tutti) / Chiuso con motivo. Le festività americane le riconosce da sola."],
      ["Staff", "una riga per persona: PIN, documenti firmati, compleanno, reparto, Reset PIN, \"Email the team\" (tutte le mail del team in Ccn con un tocco)."],
      ["Requests", "ferie, coperture e scambi di turno: approvi o rifiuti tu."],
      ["Reports", "PDF di una persona o di tutti per il periodo che scegli (le ore vengono da Toast)."],
      ["Bar", "cosa manca e come si preparano le cose: lo vede tutto il team."],
      ["Time clock", "chi è timbrato adesso e nei giorni passati."],
    ].concat(owner ? [["Solo Titolare", "\"View as\" (vedi l'app come la vede una persona), promuovere a Direzione o Titolare, segnare chi è a paga fissa."]] : [])
      : [["My week", "i tuoi turni e le tue ore; tocca un turno per confermarlo."]],
    more: [
      ["Assistente", "il cerchio \"AI\" in basso a destra risponde alle domande sull'app, in italiano o inglese."],
      ["Guida", `${APP}/welcome.pdf (prima in inglese, poi in italiano).`],
    ],
    note: owner ? "Non devi firmare documenti e non devi essere su Toast: l'app è tutto quello che ti serve. Per qualsiasi cosa scrivi a Simone." : "Per qualsiasi cosa scrivi a Simone.",
  };
  const en = {
    hi: `Hi ${first},`,
    intro: owner ? "from today the Bar Lento schedule is made in the app. No Toast needed: Toast is only for the staff's clock-ins. You are an Owner in the app, with every tool."
      : mgr ? "from today the Bar Lento schedule is made in the app. You are Management: you plan the schedule and run the team from the app."
      : "here is how to get into the Bar Lento app.",
    steps: [
      ["Open the app", `${APP} on your phone (it works on a computer too).`],
      ["Add it to your Home Screen", "iPhone: Safari → Share → \"Add to Home Screen\" → Add. Android: Chrome → three dots → \"Add to Home screen\" / Install."],
      ["Sign in with your name", `tap \"${first}\", create a 4-digit PIN. You choose it; it is asked once per phone. No email, no password.`],
      ["Turn on notifications", "tap \"Notify me\", then Allow: you get the team's requests, who has not clocked in, who is still clocked in after closing."],
    ],
    canTitle: mgr ? "What you can do" : "What you find",
    can: mgr ? [
      ["Schedule", "\"New week\" copies last week or starts empty; \"Add shift\" on a day (name, station, start, end); tap a shift to change or delete it. It saves by itself. People get one personal push about 10 minutes after your last change. Floor and Kitchen are two calendars: switch at the top. \"Copy as text\" to paste the schedule in WhatsApp."],
      ["Day (⋯ on the day)", "Open / Half day / Private event (kind + a note everyone sees) / Closed with a reason. US holidays are detected by themselves."],
      ["Staff", "one row per person: PIN, signed documents, birthday, department, Reset PIN, \"Email the team\" (every team email in Bcc with one tap)."],
      ["Requests", "time off, covers and shift swaps: you approve or decline."],
      ["Reports", "a PDF for one person or everyone for the period you pick (hours come from Toast)."],
      ["Bar", "what is not available and how things are made: the whole team sees it."],
      ["Time clock", "who is clocked in now and on past days."],
    ].concat(owner ? [["Owner only", "\"View as\" (see the app as one person sees it), promote to Management or Owner, mark who is salaried."]] : [])
      : [["My week", "your shifts and your hours; tap a shift to confirm it."]],
    more: [
      ["Assistant", "the \"AI\" circle at the bottom right answers questions about the app, in Italian or English."],
      ["Guide", `${APP}/welcome.pdf (English first, then Italian).`],
    ],
    note: owner ? "You sign no documents and you do not need to be on Toast: the app is all you need. For anything, write to Simone." : "For anything, write to Simone.",
  };
  return { it, en, first };
}

function render(name, role) {
  const { it, en } = content(name, role);
  const block = (L) => `<p style="margin:0 0 14px;font-size:15px">${esc(L.hi)}</p>
<p style="margin:0 0 16px;font-size:15px">${esc(L.intro)}</p>
<ol style="margin:0 0 18px;padding-left:22px;font-size:15px">${L.steps.map(([a, b]) => `<li style="margin:0 0 10px"><b>${esc(a)}</b> — ${esc(b)}</li>`).join("")}</ol>
<p style="margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6E6E73">${esc(L.canTitle)}</p>
<ul style="margin:0 0 16px;padding-left:20px;font-size:15px">${L.can.concat(L.more).map(([a, b]) => `<li style="margin:0 0 10px"><b>${esc(a)}</b> — ${esc(b)}</li>`).join("")}</ul>
<p style="margin:0 0 6px;font-size:15px">${esc(L.note)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#F5F5F7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1D1D1F;line-height:1.5">
<div style="max-width:620px;margin:0 auto;padding:24px 16px">
<div style="background:#FFFFFF;border:1px solid #E5E5EA;border-radius:16px;padding:26px 24px">
<p style="margin:0 0 18px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6E6E73">Bar Lento · Il tuo accesso all'app</p>
${block(it)}
<p style="margin:22px 0 8px"><a href="${APP}" style="display:inline-block;background:#0071E3;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px">Apri l'app · Open the app</a></p>
<hr style="border:0;border-top:1px solid #E5E5EA;margin:26px 0 22px">
<p style="margin:0 0 14px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6E6E73">In English</p>
${block(en)}
</div>
<p style="margin:16px 0 0;text-align:center;font-size:11px;color:#6E6E73">© 2026 Simone Viola · Bar Lento staff app · All rights reserved</p>
</div></body></html>`;
  const lines = (L) => [L.hi, "", L.intro, ""].concat(L.steps.map(([a, b], i) => `${i + 1}. ${a}: ${b}`)).concat(["", L.canTitle.toUpperCase()]).concat(L.can.concat(L.more).map(([a, b]) => `- ${a}: ${b}`)).concat(["", L.note]);
  const text = lines(it).concat(["", `Apri l'app · Open the app: ${APP}`, "", "— In English —", ""]).concat(lines(en)).join("\n");
  return { subject: "Bar Lento — il tuo accesso all'app · your access to the app", html, text };
}

async function send(name, role, email) {
  const mail = require("./mail"); if (!mail.enabled()) return { sent: false, skipped: "mail off" };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ""))) return { sent: false, skipped: "no email" };
  const m = render(name, role); await mail.send({ to: email, subject: m.subject, html: m.html, text: m.text });
  return { sent: true, to: email };
}

module.exports = { render, send, APP };
