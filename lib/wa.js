// ─── WhatsApp через Telnyx (Cloud API, режим coexistence): то немногое, что нужно Dawid ────────────────────
// Переменные Vercel: TELNYX_API_KEY — ключ API Telnyx; WA_WEBHOOK_SECRET — секрет в ссылке вебхука (?k=…);
// WA_TEST_NUMBERS — номера через запятую: пока WA_LIVE не "1", Dawid отвечает ТОЛЬКО им, остальных не трогает.
const API = "https://api.telnyx.com/v2";

function key() {
  const k = process.env.TELNYX_API_KEY;
  if (!k) { const e = new Error("В Vercel не задан TELNYX_API_KEY"); e.code = "NO_TELNYX_KEY"; throw e; }
  return k;
}
const digits = s => String(s || "").replace(/\D/g, "");
const e164 = s => { const d = digits(s); return d.length === 9 ? "+48" + d : d ? "+" + d : ""; };

// пускать ли этот номер к Dawid: боевой режим — всех; тестовый — только номера из WA_TEST_NUMBERS
function allowed(phone) {
  if (process.env.WA_LIVE === "1") return true;
  const list = String(process.env.WA_TEST_NUMBERS || "").split(/[,;\s]+/).map(e164).filter(Boolean);
  return list.includes(e164(phone));
}

async function call(method, path, body, ms = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(API + path, { method, signal: ctl.signal,
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const er = (j.errors && j.errors[0]) || {}; const e = new Error(`Telnyx ${path}: ${er.detail || er.title || r.status}`); e.code = "TELNYX"; e.status = r.status; throw e; }
    return j.data || j;
  } finally { clearTimeout(t); }
}

// текст клиенту (свободный текст можно только в течение 24 ч после его последнего сообщения — Dawid только отвечает)
const sendText = (from, to, text) => call("POST", "/messages/whatsapp",
  { from: e164(from), to: e164(to), type: "WHATSAPP", whatsapp_message: { type: "text", text: { body: String(text).slice(0, 4000), preview_url: false } } });

// файл клиента: по ссылке Telnyx (если пришла) или через /whatsapp/media/{номер}/{id}
async function download(media, ourPhone, maxBytes = 8e6) {
  const urls = [];
  if (media && media.url) urls.push(media.url);
  if (media && media.id) urls.push(`${API}/whatsapp/media/${encodeURIComponent(e164(ourPhone))}/${encodeURIComponent(media.id)}`);
  let last = null;
  for (const u of urls) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(u, { signal: ctl.signal, headers: u.startsWith(API) ? { Authorization: `Bearer ${key()}` } : {} });
      if (!r.ok) { last = new Error(`media ${r.status}`); continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > maxBytes) { const e = new Error("файл слишком большой"); e.code = "BIG"; throw e; }
      return { buf, type: (r.headers.get("content-type") || media.mime_type || "").split(";")[0] };
    } catch (e) { if (e.code === "BIG") throw e; last = e; } finally { clearTimeout(t); }
  }
  throw last || new Error("media: нет ссылки");
}

// событие Telnyx → простой вид. Форматы у Telnyx встречаются разные, поэтому читаем с запасом.
function parse(evt) {
  const d = (evt && evt.data) || {}; const p = d.payload || {}; const b = p.body || p.message || {};
  const num = x => (x && typeof x === "object" ? x.phone_number || x.wa_id || "" : x || "");
  const to = Array.isArray(p.to) ? num(p.to[0]) : num(p.to);
  const type = b.type || p.message_type || (b.text ? "text" : "");
  const text = (b.text && (b.text.body || (typeof b.text === "string" ? b.text : ""))) || (typeof p.text === "string" ? p.text : "") ||
    (b.interactive && ((b.interactive.button_reply || {}).title || (b.interactive.list_reply || {}).title)) || (b.button && b.button.text) || "";
  const m = b.image || b.document || b.audio || b.voice || b.video || b.sticker || null;
  const media = m ? { id: m.id || "", url: m.url || m.link || "", mime_type: m.mime_type || "", name: m.filename || "", caption: m.caption || "" } : null;
  return { event: d.event_type || "", id: p.id || b.id || d.id || "", direction: p.direction || "",
    from: e164(num(p.from) || b.from), to: e164(to), type, text: String(text || (media && media.caption) || "").trim(), media,
    name: (p.from && p.from.name) || (b.profile && b.profile.name) || (p.contact && p.contact.name) || "" };
}

module.exports = { allowed, sendText, download, parse, e164, digits, call };
