// ─── DAWID · тестовый чат в CRM: разговор с Dawid так, как он будет вести его в WhatsApp ───
// POST /api/dawid-chat  { history:[{role:"client"|"dawid", text, files?}], message:{text, images:[{type,data,name}]}, state, lead?:{notes,name,leadId,createdAt,files} }
// Заголовок Authorization: Bearer <токен входа в CRM>. Ключ Claude — ANTHROPIC_API_KEY в Vercel.
// Ничего не сохраняет: историю и состояние держит окно чата в браузере.

const { dawidTurn, formBlock } = require("../lib/dawid-chat.js");

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_frwr6x08dbBL1tfFlkb9iw_-egAa2Cm";

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: "NO_KEY", message: "В Vercel не задан ANTHROPIC_API_KEY" });

  const tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok === SB_KEY) return res.status(401).json({ error: "AUTH", message: "Нужен вход в CRM" });
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${tok}` } });
    if (!u.ok) return res.status(401).json({ error: "AUTH", message: "Сессия CRM недействительна — войдите заново" });
  } catch (e) { return res.status(502).json({ error: "AUTH_NET", message: "Не удалось проверить вход" }); }

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const history = Array.isArray(body.history) ? body.history.slice(-40) : [];
  const message = body.message || {};
  try {
    const extra = "КАНАЛ: WhatsApp (тест в CRM). В WhatsApp не видно, что это бот, — в первом сообщении коротко скажи, что ты ІІ-асистент Garno." + (body.lead ? `\n\n${formBlock(body.lead)}` : "");
    const r = await dawidTurn({ key, history, message, state: body.state || null, extra, timeoutMs: 50000 });
    return res.status(200).json(r);
  } catch (e) {
    const code = e.code || "ERR";
    return res.status(code === "TIMEOUT" ? 504 : 502).json({ error: code, message: String(e.message || e).slice(0, 300) });
  }
};
