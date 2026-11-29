// ─── DAWID · Telegram: проверка настроек и подключение вебхука (кнопка в CRM, только после входа) ───
// POST /api/tg-setup {action:"status"|"connect"}  · Authorization: Bearer <токен входа в CRM>

const tg = require("../lib/tg.js");
const sb = require("../lib/sb.js");

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_frwr6x08dbBL1tfFlkb9iw_-egAa2Cm";

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok === SB_KEY) return res.status(401).json({ error: "AUTH", message: "Нужен вход в CRM" });
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${tok}` } });
    if (!u.ok) return res.status(401).json({ error: "AUTH", message: "Сессия CRM недействительна — войдите заново" });
  } catch (e) { return res.status(502).json({ error: "AUTH_NET", message: "Не удалось проверить вход" }); }

  let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const action = (body && body.action) || "status";
  const out = { claude: !!process.env.ANTHROPIC_API_KEY, telegram: null, supabase: null, webhook: null, test: process.env.DAWID_TEST !== "0" };

  // Supabase: пробуем прочитать несуществующий файл — так видно, подходит ли служебный ключ
  try { await sb.loadJSON("_dawid/ping.json"); out.supabase = { ok: true }; }
  catch (e) { out.supabase = { ok: false, error: e.code === "NO_SB_KEY" ? "В Vercel не задан SUPABASE_SERVICE_KEY" : String(e.message || e).slice(0, 200) }; }

  try {
    const me = await tg.api("getMe", {});
    out.telegram = { ok: true, username: me.username, name: me.first_name };
    if (action === "connect") {
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const url = `${process.env.PUBLIC_URL || `https://${host}`}/api/tg`;
      await tg.api("setWebhook", { url, secret_token: tg.secret(), max_connections: 1, allowed_updates: ["message"], drop_pending_updates: true });
    }
    const wi = await tg.api("getWebhookInfo", {});
    out.webhook = { url: wi.url || "", pending: wi.pending_update_count || 0, lastError: wi.last_error_message || "", lastErrorAt: wi.last_error_date ? wi.last_error_date * 1000 : null };
  } catch (e) {
    out.telegram = { ok: false, error: e.code === "NO_TG_TOKEN" ? "В Vercel не задан TELEGRAM_BOT_TOKEN" : String(e.message || e).slice(0, 200) };
  }
  return res.status(200).json(out);
};
