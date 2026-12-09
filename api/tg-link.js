// ─── Ссылка на Dawid в Telegram для заявки с основного сайта ─────────────────
// Сайт сам пишет лида в CRM (chat-leads) и получает его id. Потом просит здесь ссылку:
// POST /api/tg-link { id, phone } → { tg: "https://t.me/<бот>?start=L<id>_<подпись>" }
// Подписанную ссылку даём, только если лид с таким id есть в CRM и телефон совпадает (его знает только тот, кто заполнил форму).
// Иначе — простая ссылка ?start=site: Dawid попросит поделиться номером и сам найдёт заявку.
// Переменные Vercel: SUPABASE_SERVICE_KEY, TELEGRAM_BOT_TOKEN. LANDING_ORIGINS — с каких сайтов можно звать (по умолчанию все).

const sb = require("../lib/sb.js");
const tg = require("../lib/tg.js");

function cors(req, res) {
  const allow = (process.env.LANDING_ORIGINS || "*").split(",").map(s => s.trim()).filter(Boolean);
  const o = req.headers.origin || "";
  res.setHeader("Access-Control-Allow-Origin", allow.includes("*") ? "*" : (allow.includes(o) ? o : allow[0]));
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = async function handler(req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};

  const id = String(b.id == null ? "" : b.id).replace(/^L/i, "").trim();
  const key = sb.tail9(b.phone);
  let signed = false;
  try {
    if (/^[0-9A-Za-z-]{1,40}$/.test(id) && key.length === 9) {
      for (let i = 0; i < 3; i++) { // лид мог только что записаться — пара повторов
        const lead = await sb.findLead({ ref: id });
        if (lead) { signed = sb.tail9(lead.phone) === key; break; }
        await sleep(1500);
      }
    }
  } catch (e) { signed = false; }
  // заявка с сайта + верный телефон → клиент нажмёт Start в боте, и лид уйдёт во вкладку «Dawid Leads»
  if (signed) { try { await sb.markCand(id, key); } catch (e) { /* не мешаем выдать ссылку */ } }
  try {
    const link = await tg.deepLink(signed ? id : null);
    return res.status(200).json({ ok: !!link, tg: link, signed });
  } catch (e) {
    return res.status(200).json({ ok: false, tg: null, signed: false });
  }
};
