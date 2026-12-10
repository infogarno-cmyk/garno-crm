// ─── DAWID · «Пригласить в салон»: CRM → тот же Telegram-чат, где Dawid говорил с клиентом ───
// POST /api/tg-invite {leadId, text, video?, kpPath?, kpName?} · Authorization: Bearer <токен входа в CRM>
// Шлёт: текст (менеджер проверил и поправил его в CRM) → видео салона → КП (PDF из файлов карточки).
// Видео: /garno-salon.mp4 из этой же CRM; после первой отправки берём file_id Telegram (быстро, без перезаливки).

const tg = require("../lib/tg.js");
const sb = require("../lib/sb.js");

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_frwr6x08dbBL1tfFlkb9iw_-egAa2Cm";
const VIDEO_FILE = "garno-salon.mp4";
const VIDEO_CACHE = "_dawid/salon_video.json";

// чат клиента: из карточки, иначе ищем по сохранённым разговорам бота (лиды, начатые до этой функции)
async function chatOf(lead) {
  if (lead.dwTg && lead.dwTg.chat) return String(lead.dwTg.chat);
  const names = await sb.listFiles("_dawid/tg/", 500);
  for (const n of names) {
    if (!/\.json$/.test(n)) continue;
    const st = await sb.loadJSON(`_dawid/tg/${n}`).catch(() => null);
    if (st && (st.leadId === lead.id || st.own === lead.id)) {
      const chat = String(st.chatId || n.replace(/\.json$/, ""));
      try { await sb.setLeadTg(lead.id, { chat, user: st.tgUser || "" }); } catch (e) { /* не мешаем отправке */ }
      return chat;
    }
  }
  return "";
}

async function sendVideo(chat, host) {
  const cache = await sb.loadJSON(VIDEO_CACHE).catch(() => null);
  if (cache && cache.file_id) {
    try { await tg.api("sendVideo", { chat_id: chat, video: cache.file_id, supports_streaming: true }, 30000); return; }
    catch (e) { /* file_id устарел — шлём заново */ }
  }
  const url = `https://${host}/${VIDEO_FILE}`;
  let res;
  try { res = await tg.api("sendVideo", { chat_id: chat, video: url, supports_streaming: true }, 45000); }
  catch (e) { // Telegram не скачал по ссылке — заливаем файлом
    const r = await fetch(url); if (!r.ok) throw new Error(`видео ${r.status}`);
    res = await tg.upload("sendVideo", { chat_id: chat, supports_streaming: true }, "video", { buf: Buffer.from(await r.arrayBuffer()), name: VIDEO_FILE, type: "video/mp4" });
  }
  const fid = res && res.video && res.video.file_id;
  if (fid) await sb.saveJSON(VIDEO_CACHE, { file_id: fid, at: Date.now() }).catch(() => {});
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok === SB_KEY) return res.status(401).json({ error: "AUTH", message: "Нужен вход в CRM" });
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${tok}` } });
    if (!u.ok) return res.status(401).json({ error: "AUTH", message: "Сессия CRM недействительна — войдите заново" });
  } catch (e) { return res.status(502).json({ error: "AUTH_NET", message: "Не удалось проверить вход" }); }

  let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const text = String(body.text || "").trim();
  if (!text) return res.status(400).json({ error: "TEXT", message: "Пустой текст сообщения" });
  if (text.length > 4000) return res.status(400).json({ error: "TEXT", message: "Текст длиннее 4000 символов" });

  try {
    let lead = await sb.getLead(body.leadId);
    if (!lead) return res.status(404).json({ error: "LEAD", message: "Лид не найден" });
    // копия лида в общем потоке (передан менеджеру): чат Telegram — у исходного лида Dawid
    if (!lead.dwl && !(lead.dwTg && lead.dwTg.chat) && lead.dwFrom) { const o = await sb.getLead(lead.dwFrom); if (o) lead = o; }
    if (!lead.dwl && !(lead.dwTg && lead.dwTg.chat)) return res.status(400).json({ error: "NOT_DAWID", message: "Этот клиент не писал Dawid в Telegram" });
    const chat = await chatOf(lead);
    if (!chat) return res.status(404).json({ error: "CHAT", message: "Не нашёл чат Telegram этого клиента" });

    const done = { text: false, video: false, kp: false };
    await tg.api("sendMessage", { chat_id: chat, text }); done.text = true;
    const notes = [];
    if (body.video) { await sendVideo(chat, req.headers.host || "garno-crm.vercel.app"); done.video = true; notes.push("[видео салона Garno]"); }
    if (body.kpPath) {
      const buf = await sb.getFile(String(body.kpPath));
      if (!buf) throw Object.assign(new Error("Файл КП не найден в хранилище"), { code: "KP" });
      const name = String(body.kpName || "Oferta_Garno.pdf").replace(/[\\/]/g, "_");
      await tg.upload("sendDocument", { chat_id: chat }, "document", { buf, name, type: "application/pdf" }); done.kp = true;
      notes.push(`[КП PDF: ${name}]`);
    }

    // Dawid помнит, что отправили, — если клиент ответит, разговор продолжится с этим контекстом
    try {
      const path = `_dawid/tg/${chat}.json`; const st = await sb.loadJSON(path);
      if (st) { st.history = [...(st.history || []), { role: "dawid", text }, ...notes.map(n => ({ role: "dawid", text: n }))]; st.invitedAt = Date.now(); await sb.saveJSON(path, st); }
    } catch (e) { /* не критично */ }

    return res.status(200).json({ ok: true, sent: done, chat });
  } catch (e) {
    return res.status(502).json({ error: e.code || "SEND", message: String(e.message || e).slice(0, 300) });
  }
};
