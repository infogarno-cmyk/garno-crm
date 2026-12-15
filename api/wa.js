// ─── DAWID · WhatsApp (вебхук Telnyx, номер в режиме coexistence) ────────────────────────────────────────────
// Telnyx присылает сюда сообщения клиентов (message.received) и то, что менеджер сам написал из приложения
// WhatsApp Business на телефоне (message.echo). Dawid отвечает тем же «мозгом», что в Telegram.
// Ссылка вебхука (Telnyx → Messaging Profile → Webhook URL): https://<crm>/api/wa?k=<WA_WEBHOOK_SECRET>
// Переменные Vercel: TELNYX_API_KEY, WA_WEBHOOK_SECRET, WA_TEST_NUMBERS (пока WA_LIVE не "1" — отвечает только им),
// ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY. Выключить сразу — убрать ссылку вебхука в Telnyx.
// Менеджер написал в чат с телефона → Dawid молчит в этом чате 12 ч (не перебивает живого человека).

const { dawidTurn, buildLeadNotes, formBlock, detectLang, langScore } = require("../lib/dawid-chat.js");
const wa = require("../lib/wa.js");
const sb = require("../lib/sb.js");

const TEST = process.env.DAWID_TEST !== "0";
const QUIET_MS = 12 * 3600e3;
const WA_EXTRA = `КАНАЛ: WhatsApp (номер GARNO). Номер телефона клиента известен — это его WhatsApp, номер НЕ проси.
Сам не говори, что ты ІІ/бот (если спросят прямо — честно ответь). Пиши коротко, как живой менеджер в WhatsApp.`;
const SORRY = {
  uk: "Вибачте, маю тимчасову технічну проблему. Напишіть, будь ласка, ще раз за хвилину.",
  pl: "Przepraszam, mam chwilowy problem techniczny. Proszę napisać jeszcze raz za minutę.",
  ru: "Извините, у меня временная техническая проблема. Напишите, пожалуйста, ещё раз через минуту.",
  en: "Sorry, I have a temporary technical problem. Please write again in a minute.",
};
const LOOK = {
  uk: ["Дивлюсь, хвилинку…", "Переглядаю, секунду…"], ru: ["Смотрю, минутку…", "Просматриваю, секунду…"],
  pl: ["Już patrzę, chwileczkę…", "Sprawdzam, sekundę…"], en: ["Looking at it, one moment…", "Checking, one second…"],
};
// первое сообщение клиента → сразу короткое приветствие (ИИ отвечает ~10 с — без этого кажется, что никто не читает)
const HELLO = {
  uk: "Вітаю! Я Давид з GARNO 👋 Секунду, дивлюсь…", ru: "Здравствуйте! Я Давид из GARNO 👋 Секунду, смотрю…",
  pl: "Dzień dobry! Tu Dawid z GARNO 👋 Sekundę, już patrzę…", en: "Hello! I'm Dawid from GARNO 👋 One second…",
};
const CRM_LANG = { pl: "pl", uk: "ua", ru: "ua", en: "en" };
const L3 = x => ({ pl: "pl", uk: "uk", ru: "ru", en: "en" }[x] || "uk");
const firstLang = t => { const s = String(t || ""); if (/[ąćęłńóśźż]/i.test(s) || /\b(dzień|dobry|kuchni|kuchnia|proszę|cześć)\b/i.test(s)) return "pl";
  if (/[іїєґ]/i.test(s)) return "uk"; if (/[ыэъё]/i.test(s)) return "ru"; if (/[а-я]/i.test(s)) return "uk"; if (/^[a-z\s.,!?']+$/i.test(s) && s.length > 3) return "en"; return "pl"; };

async function syncFiles(st) {
  const target = st.leadId || st.own; if (!target) return;
  const done = new Set(st.synced || []);
  const fresh = (st.files || []).filter(f => f && f.path && !done.has(f.path)); if (!fresh.length) return;
  try {
    await sb.appendLead(target, "", fresh, `📎 Клиент прислал в WhatsApp: ${fresh.length > 1 ? fresh.length + " файла(ов)" : /pdf/i.test(fresh[0].type || "") ? "PDF" : "фото"}`);
    st.synced = [...done, ...fresh.map(f => f.path)];
  } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).send("Dawid · WhatsApp webhook");
  const ok = () => res.status(200).json({ ok: true });
  const secret = process.env.WA_WEBHOOK_SECRET;
  if (!secret || String((req.query && req.query.k) || "") !== secret) return res.status(401).json({ error: "secret" });

  let evt = req.body; if (typeof evt === "string") { try { evt = JSON.parse(evt); } catch { evt = {}; } }
  const m = wa.parse(evt);
  const echo = m.event === "message.echo";
  if (m.event !== "message.received" && !echo) return ok();        // статусы доставки и прочее — не нужно
  const client = echo ? m.to : m.from, ours = echo ? m.from : m.to;
  if (!client || !wa.allowed(client)) return ok();                    // тестовый режим: чужие номера не трогаем вообще
  const path = `_dawid/wa/${wa.digits(client)}.json`;

  try {
    let st = (await sb.loadJSON(path)) || { v: 1, chat: wa.digits(client), created: Date.now(), history: [], brain: null, files: [], seen: 0, phone: client, ids: [] };
    if (m.id && (st.ids || []).includes(m.id)) return ok();          // повтор от Telnyx
    st.ids = [...(st.ids || []), m.id].filter(Boolean).slice(-60);
    st.ours = ours || st.ours; st.phone = client; st.waName = m.name || st.waName || "";

    // ── менеджер сам написал с телефона: записываем в переписку и уступаем ему чат ──
    if (echo) {
      st.history.push({ role: "manager", text: m.text || (m.media ? "(файл)" : "") }); st.humanAt = Date.now();
      await sb.saveJSON(path, st); return ok();
    }
    await sb.saveJSON(path, st);                                      // id сохранён сразу — повтор Telnyx не даст второй ответ
    const lang0 = L3((st.brain && st.brain.info && st.brain.info.lang) || firstLang(m.text));

    let text = m.text; const add = t => { text = text ? `${text}\n${t}` : t; };
    const t = m.type;
    if (/audio|voice/.test(t)) add("(клиент прислал голосовое — ты его не слышишь)");
    if (t === "sticker") add("(клиент прислал стикер)");
    if (t === "video") add("(клиент прислал видео — видео ты не смотришь, попроси фото)");
    if (/location|contacts/.test(t)) add(`(клиент прислал ${t === "location" ? "геолокацию" : "контакт"})`);

    // ── заявка в CRM по номеру (номер WhatsApp подтверждён — данные заявки можно использовать) ──
    if (!st.crmChecked) {
      try { st.crm = await sb.findLead({ phone: client }); } catch (e) { st.crmError = String(e.message || e).slice(0, 200); }
      st.crmChecked = true;
      st.own = st.crm && (st.crm.dwl || st.crm.dwCand) ? st.crm.id : null; st.ownHidden = !!(st.own && st.crm.dwl);
    }
    if (st.own && !st.ownHidden) {
      try { st.ownHidden = (await sb.hideLead(st.own, "wa")) === true; if (!st.ownHidden) st.own = null; } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    if (st.own && st.ownHidden && st.waLinked !== st.own) {
      try { await sb.setLeadWa(st.own, { phone: wa.digits(client) }); st.waLinked = st.own; } catch (e) { /* повторим */ }
    }

    // ── файл → хранилище CRM ──
    const fresh = new Map();
    if (m.media && /^(image|document)$/.test(t)) {
      const mt = m.media.mime_type || "";
      if (t === "image" || /^image\/(jpeg|png|webp|gif)$/.test(mt) || mt === "application/pdf") {
        try {
          const { buf, type } = await wa.download(m.media, st.ours, mt === "application/pdf" ? 2.5e6 : 8e6);
          const ty = type || mt || "image/jpeg"; const ext = /pdf/.test(ty) ? "pdf" : /png/.test(ty) ? "png" : "jpg";
          const meta = await sb.uploadLeadFile(`wa_${wa.digits(client)}`, m.media.name || `foto_${Date.now()}.${ext}`, buf, ty);
          st.files.push(meta); fresh.set(meta.path, buf);
        } catch (e) { add(e.code === "BIG" ? "(клиент прислал слишком большой файл — попроси фото или PDF до 2,5 МБ)" : "(клиент прислал файл, но он не загрузился)"); }
      } else add(`(клиент прислал файл «${m.media.name || ""}» — формат ${mt || "?"} не открывается, попроси фото или PDF)`);
    }
    await syncFiles(st);
    if (!text && !fresh.size) { await sb.saveJSON(path, st); return ok(); }

    // ── менеджер недавно писал сам — Dawid молчит, только записывает ──
    if (st.humanAt && Date.now() - st.humanAt < QUIET_MS) {
      st.history.push({ role: "client", text, files: fresh.size || undefined });
      await sb.saveJSON(path, st); return ok();
    }

    // ── быстрые фразы: приветствие на первое сообщение, «смотрю» на фото ──
    let hello = "", look = "";
    if (!st.history.length) { hello = HELLO[lang0] || HELLO.uk; await wa.sendText(st.ours, client, hello).catch(() => { hello = ""; }); }
    else if (fresh.size) { const set = LOOK[lang0] || LOOK.uk; look = set[(st.files.length - 1) % set.length]; await wa.sendText(st.ours, client, look).catch(() => { look = ""; }); }

    // ── ход Dawid ──
    const unseen = st.files.slice(st.seen || 0).slice(-4); const images = [];
    for (const f of unseen) { const buf = fresh.get(f.path) || await sb.getFile(f.path).catch(() => null); if (buf) images.push({ type: f.type, data: buf.toString("base64"), name: f.name }); }
    st.seen = st.files.length;
    let reshown = false;
    if (!images.length && st.brain && st.brain.info && st.brain.info.sizes_status === "unclear" && st.files.length) {
      for (const f of st.files.slice(-2)) { const buf = await sb.getFile(f.path).catch(() => null); if (buf) images.push({ type: f.type, data: buf.toString("base64"), name: f.name }); }
      reshown = images.length > 0;
    }
    const said = m.text; const prevLang = st.brain && st.brain.info && st.brain.info.lang;
    const LANG_NAME = { ru: "по-русски (на «Вы»)", uk: "по-украински" }; let langSet = null;
    if (said) { const sc = langScore(said), det = detectLang(said, prevLang);
      if (det === "ru" && sc.ru > sc.uk) langSet = "ru"; else if (det === "uk" && sc.uk > sc.ru && prevLang !== "uk") langSet = "uk"; }
    const langHint = langSet ? `\nЯЗЫК ОТВЕТА: клиент пишет ${LANG_NAME[langSet]} — отвечай ${LANG_NAME[langSet]}, в save_info поставь lang "${langSet}".`
      : !prevLang && lang0 === "pl" ? `\nЯЗЫК ОТВЕТА: клиент пишет по-польски — отвечай по-польски, в save_info поставь lang "pl".` : "";
    const dimsKey = i => JSON.stringify([i && i.shape, i && i.walls_cm, i && i.island_cm, i && i.dishwasher_cm, i && i.fridge, i && i.oven, i && i.ceiling_cm]);
    const prevDims = dimsKey(st.brain && st.brain.info);
    const extra = WA_EXTRA + langHint + (look ? `\nТы уже написал клиенту «${look}» — не повторяй это, сразу по делу о файле.` : "") +
      (hello ? `\nТы уже поздоровался и представился: «${hello}» — НЕ здоровайся и не представляйся снова, сразу продолжай по делу.` : "") +
      (st.crm ? `\n\n${formBlock(st.crm)}` : "\n\nЗаявку с сайта по этому номеру не нашли — расспроси о кухне с нуля (не говори клиенту, что «не нашли», просто спроси).");
    const wasEnded = !!(st.brain && (st.brain.done || st.brain.handoff));
    let r;
    try {
      r = await dawidTurn({ key: process.env.ANTHROPIC_API_KEY, history: st.history.slice(-40), message: { text, images, reshown }, state: st.brain, extra, followup: true, timeoutMs: 45000 });
    } catch (e) {
      st.history.push({ role: "client", text, files: unseen.length || undefined }); if (hello) st.history.push({ role: "dawid", text: hello });
      st.lastError = String(e.message || e).slice(0, 300); st.seen = st.files.length - unseen.length;
      await sb.saveJSON(path, st);
      await wa.sendText(st.ours, client, SORRY[lang0] || SORRY.pl).catch(() => {});
      return ok();
    }
    st.brain = r.state; st.lastError = "";
    if (langSet) st.brain.info = { ...st.brain.info, lang: langSet };
    else if (!prevLang && lang0 === "pl" && st.brain.info) st.brain.info = { ...st.brain.info, lang: st.brain.info.lang || "pl" };
    st.history.push({ role: "client", text, files: unseen.length || undefined });
    if (hello) st.history.push({ role: "dawid", text: hello });
    if (look) st.history.push({ role: "dawid", text: look });
    const lang = L3((st.brain.info && st.brain.info.lang) || lang0);
    if (r.reply) {
      try { await wa.sendText(st.ours, client, r.reply.replace(/\*(.+?)\*/g, "$1")); st.history.push({ role: "dawid", text: r.reply }); }
      catch (e) { st.sendError = String(e.message || e).slice(0, 300); }
    }
    const src = `WhatsApp ${client}`;
    if (wasEnded && st.leadId) {
      const sy = new Set(st.synced || []); const newMeta = unseen.filter(f => !sy.has(f.path));
      await sb.appendLead(st.leadId, `— WhatsApp, клиент дописал —\nKlient: ${text}${newMeta.length ? ` [plików: ${newMeta.length}]` : ""}${r.reply ? `\nDawid: ${r.reply}` : ""}`, newMeta, "🤖 Клиент дописал в WhatsApp")
        .catch(e => { st.leadError = String(e.message || e).slice(0, 300); });
    }
    if ((r.done || r.handoff) && !st.leadId && st.own) {
      try {
        await sb.appendLead(st.own, buildLeadNotes(st.brain, st.history, src), st.files, r.handoff ? "🤖 Dawid (WhatsApp): клиент просит менеджера" : "🤖 Dawid (WhatsApp): данные для просчёта уточнены");
        st.leadId = st.own; st.leadError = ""; st.synced = st.files.map(f => f.path);
      } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    if ((r.done || r.handoff) && !st.leadId) {
      try {
        const name = (st.brain.info && st.brain.info.name) || st.waName || "WhatsApp";
        const dup = st.crm && st.crm.id !== st.own ? `⚠ Клиент уже есть в CRM: лид #${st.crm.leadId}${st.crm.name ? ` (${st.crm.name})` : ""}\n\n` : "";
        const res2 = await sb.upsertLead({
          name: (TEST ? "🧪 ТЕСТ · " : "") + name, phone: client, lang: CRM_LANG[lang] || "pl", source: "WhatsApp · Dawid",
          notes: dup + buildLeadNotes(st.brain, st.history, src), files: st.files, noMatch: true,
          extra: { dwl: { at: Date.now(), via: "wa" }, dwWa: { phone: wa.digits(client) } },
          histAction: r.handoff ? "🤖 Dawid (WhatsApp): клиент просит менеджера" : "🤖 Dawid (WhatsApp): данные для просчёта собраны",
        });
        st.leadId = res2.id; st.leadNo = res2.leadId; st.leadError = ""; st.synced = st.files.map(f => f.path);
      } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    const scoreTarget = st.leadId || st.own;
    const talked = st.history.some(h => h.role === "client" && (h.files || h.text));
    const needCalc = (!!(r.done || r.handoff) && !wasEnded) || (wasEnded && (unseen.length > 0 || dimsKey(st.brain && st.brain.info) !== prevDims));
    if (scoreTarget && talked) {
      try { const v = await sb.setDawidScore(scoreTarget, st.brain && st.brain.info, true, needCalc); if (v != null) st.score = v; }
      catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    await sb.saveJSON(path, st);
    return ok();
  } catch (e) {
    console.error("wa webhook", e);
    return res.status(200).json({ ok: false, error: String(e.message || e).slice(0, 200) });
  }
};
