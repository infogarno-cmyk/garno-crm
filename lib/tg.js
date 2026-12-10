// ─── Telegram Bot API: то немногое, что нужно Dawid ────────────────────────────
const crypto = require("crypto");

function token() {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) { const e = new Error("В Vercel не задан TELEGRAM_BOT_TOKEN"); e.code = "NO_TG_TOKEN"; throw e; }
  return t;
}
// секрет вебхука выводим из токена — отдельная переменная не нужна (Telegram пришлёт его в заголовке)
const secret = () => crypto.createHash("sha256").update("garno-dawid-tg:" + token()).digest("hex").slice(0, 48);

async function api(method, body, ms = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
      method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const e = new Error(`Telegram ${method}: ${j.description || r.status}`); e.code = "TG"; throw e; }
    return j.result;
  } finally { clearTimeout(t); }
}

// отправка файла (видео, PDF) — multipart, как требует Telegram для загрузки с сервера
async function upload(method, fields, field, file, ms = 60000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields || {})) if (v != null) fd.append(k, String(v));
    fd.append(field, new Blob([file.buf], { type: file.type || "application/octet-stream" }), file.name || "file");
    const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, { method: "POST", signal: ctl.signal, body: fd });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const e = new Error(`Telegram ${method}: ${j.description || r.status}`); e.code = "TG"; throw e; }
    return j.result;
  } finally { clearTimeout(t); }
}

async function download(fileId, maxBytes = 8e6) {
  const f = await api("getFile", { file_id: fileId });
  if (!f || !f.file_path) throw new Error("Telegram: файл недоступен");
  if (f.file_size && f.file_size > maxBytes) { const e = new Error("файл слишком большой"); e.code = "BIG"; throw e; }
  const r = await fetch(`https://api.telegram.org/file/bot${token()}/${f.file_path}`);
  if (!r.ok) throw new Error(`Telegram file ${r.status}`);
  return { buf: Buffer.from(await r.arrayBuffer()), path: f.file_path };
}

// ── ссылка на бота с заявкой: t.me/<бот>?start=L<лид>_<подпись> ──
// Подпись (из токена бота) — чтобы по чужому номеру лида нельзя было открыть чужую заявку: Dawid доверяет только подписанной ссылке.
const linkSig = ref => crypto.createHmac("sha256", "garno-dawid-link:" + token()).update(String(ref)).digest("base64url").slice(0, 12);
const startParam = ref => `L${ref}_${linkSig(ref)}`;
function parseStart(p) { // → номер лида, если подпись верна; иначе ""
  const m = /^L([0-9A-Za-z-]{1,40})_([A-Za-z0-9_-]{12})$/.exec(String(p || ""));
  if (!m) return "";
  try { const a = Buffer.from(linkSig(m[1])), b = Buffer.from(m[2]); return a.length === b.length && crypto.timingSafeEqual(a, b) ? m[1] : ""; }
  catch (e) { return ""; }
}
let BOT = process.env.TELEGRAM_BOT_USERNAME || "";
async function botName() { if (!BOT) { try { BOT = (await api("getMe", {})).username || ""; } catch (e) { BOT = ""; } } return BOT; }
async function deepLink(ref) { // без номера лида — просто «с сайта»: Dawid попросит номер телефона
  const b = await botName(); if (!b) return null;
  return `https://t.me/${b}?start=` + (ref ? startParam(ref) : "site");
}

const CONTACT_BTN = { uk: "📱 Поділитися номером", pl: "📱 Udostępnij numer telefonu", ru: "📱 Поделиться номером", en: "📱 Share phone number" };
const askContactKb = lang => ({ keyboard: [[{ text: CONTACT_BTN[lang] || CONTACT_BTN.uk, request_contact: true }]], resize_keyboard: true, is_persistent: true });
const noKb = { remove_keyboard: true };

module.exports = { upload, api, download, secret, token, askContactKb, noKb, linkSig, startParam, parseStart, botName, deepLink };
