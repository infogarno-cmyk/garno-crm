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

async function download(fileId, maxBytes = 8e6) {
  const f = await api("getFile", { file_id: fileId });
  if (!f || !f.file_path) throw new Error("Telegram: файл недоступен");
  if (f.file_size && f.file_size > maxBytes) { const e = new Error("файл слишком большой"); e.code = "BIG"; throw e; }
  const r = await fetch(`https://api.telegram.org/file/bot${token()}/${f.file_path}`);
  if (!r.ok) throw new Error(`Telegram file ${r.status}`);
  return { buf: Buffer.from(await r.arrayBuffer()), path: f.file_path };
}

const CONTACT_BTN = { pl: "📱 Udostępnij numer telefonu", uk: "📱 Поділитися номером телефону", ru: "📱 Поділитися номером телефону", en: "📱 Share phone number" };
const askContactKb = lang => ({ keyboard: [[{ text: CONTACT_BTN[lang] || CONTACT_BTN.pl, request_contact: true }]], resize_keyboard: true, is_persistent: true });
const noKb = { remove_keyboard: true };

module.exports = { api, download, secret, token, askContactKb, noKb };
