// ─── Заявка с лендинга → лид в CRM → ссылка в Telegram на Dawid ─────────────
// POST /api/lead  { name, phone, shape, walls:[cm…], island_cm?, material, countertop, appliances, timeline, contact, lang, source?, hp, t }
// Создаёт лида в CRM (как заявка с сайта: первая строка — форма кухни, вторая — размеры и выбор) и возвращает
// подписанную ссылку t.me/<бот>?start=L<номер лида>_<подпись> — по ней Dawid сразу знает заявку и телефон.
// Защита от спама: скрытое поле hp должно быть пустым, форма заполнялась дольше 3 секунд.
// Переменные Vercel: SUPABASE_SERVICE_KEY, TELEGRAM_BOT_TOKEN (или TELEGRAM_BOT_USERNAME). DAWID_TEST=0 — без пометки «🧪 ТЕСТ».

const sb = require("../lib/sb.js");
const tg = require("../lib/tg.js");

const TEST = process.env.DAWID_TEST !== "0";
const SHAPE_PL = { I: "Prosta", L: "Narożna", U: "W kształcie U", II: "Dwurzędowa", island: "Z wyspą" };
const CRM_LANG = { pl: "pl", uk: "ua", ua: "ua", ru: "ua", en: "en" };

const clean = (v, n = 80) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

function cors(req, res) {
  const allow = (process.env.LANDING_ORIGINS || "*").split(",").map(s => s.trim()).filter(Boolean);
  const o = req.headers.origin || "";
  res.setHeader("Access-Control-Allow-Origin", allow.includes("*") ? "*" : (allow.includes(o) ? o : allow[0]));
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

module.exports = async function handler(req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};

  // анти-спам
  if (b.hp) return res.status(200).json({ ok: true, tg: null }); // бот заполнил скрытое поле — молча «успех»
  if (!b.t || Date.now() - Number(b.t) < 3000) return res.status(400).json({ error: "TOO_FAST", message: "Zbyt szybko — spróbuj ponownie." });

  const name = clean(b.name, 60);
  const digits = String(b.phone || "").replace(/\D/g, "");
  const phone = digits.length === 9 ? "+48" + digits : digits.length >= 10 && digits.length <= 15 ? "+" + digits : "";
  if (!name || !phone) return res.status(400).json({ error: "FIELDS", message: "Podaj imię i poprawny numer telefonu." });

  const shape = SHAPE_PL[b.shape] ? b.shape : "L";
  const walls = (Array.isArray(b.walls) ? b.walls : []).map(Number).filter(n => n >= 50 && n <= 2000).slice(0, 4);
  const island = Number(b.island_cm) >= 60 && Number(b.island_cm) <= 600 ? Math.round(Number(b.island_cm)) : 0;
  const lang = ["pl", "uk", "ru", "en"].includes(b.lang) ? b.lang : "pl";
  const source = clean(b.source || "landing", 60);

  // как строка заявки с сайта: «Narożna» / «300 x 250 cm · Akryl · Kwarc · …» — так её понимают CRM и Dawid
  const parts = [walls.length ? `${walls.join(" x ")} cm` : "", island ? `wyspa ${island} cm` : "", clean(b.material, 40), clean(b.countertop, 40),
    clean(b.appliances, 40), b.timeline ? `termin: ${clean(b.timeline, 40)}` : "", b.contact ? `kontakt: ${clean(b.contact, 40)}` : ""].filter(Boolean);
  const notes = `${SHAPE_PL[shape]}\n${parts.join(" · ")}\n\n— ZGŁOSZENIE Z LANDINGU${TEST ? " (TEST)" : ""} · ${source} —` +
    (b.comment ? `\nKomentarz klienta: ${clean(b.comment, 500)}` : "");

  try {
    const r = await sb.upsertLead({
      name: (TEST ? "🧪 ТЕСТ · " : "") + name, phone, notes, lang: CRM_LANG[lang] || "pl", source, action: "undefined",
      noMatch: TEST, histAction: `🌐 Заявка с лендинга (${source})`,
      extra: { dwCand: true }, // клиент нажмёт Start в боте → лид перейдёт во вкладку «Dawid Leads»
    });
    const link = await tg.deepLink(r.leadId);
    return res.status(200).json({ ok: true, leadId: r.leadId, tg: link });
  } catch (e) {
    return res.status(502).json({ error: e.code || "CRM", message: "Nie udało się wysłać — spróbuj za chwilę." });
  }
};
