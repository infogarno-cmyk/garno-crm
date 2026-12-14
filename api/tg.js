// ─── DAWID · Telegram-бот (вебхук) ───────────────────────────────────────────
// Telegram присылает сюда каждое сообщение клиента. Dawid отвечает (тот же «мозг», что в тестовом чате и WhatsApp),
// просит номер телефона кнопкой, собирает данные для просчёта. Когда закончил — создаёт лида в CRM
// (переписка + фото, действие «Просчёт») и дальше разговор не ведёт: менеджер звонит клиенту.
// Переменные Vercel: TELEGRAM_BOT_TOKEN, ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY. DAWID_TEST=0 — выключить пометку «🧪 ТЕСТ».
// Вебхук включается кнопкой в CRM («Тест WhatsApp» → Telegram → Подключить), max_connections=1 — сообщения идут по очереди.
// Dawid Leads: Dawid пишет только в «свой» лид (st.own) — заявку с лендинга Dawid (после Start она уходит во вкладку
// «Dawid Leads») или в лида, которого создал сам. В обычные лиды менеджеров ничего не пишет: если клиент уже есть в CRM,
// в конце создаётся новый лид для «Dawid Leads» с пометкой, где искать старого.

const { dawidTurn, buildLeadNotes, formBlock, detectLang, langScore } = require("../lib/dawid-chat.js");
const tg = require("../lib/tg.js");
const sb = require("../lib/sb.js");

const TEST = process.env.DAWID_TEST !== "0";
const TG_EXTRA = `КАНАЛ: Telegram. Telegram сам показывает клиенту, что это бот, — поэтому сам не говори, что ты ІІ/бот
(если спросят прямо — честно ответь). Номер телефона клиента в Telegram НЕ виден. Пока его нет — попроси поделиться
номером: под полем ввода у клиента есть кнопка «📱 Поділитися номером» (можно и просто написать номер). Объясни зачем:
щоб знайти заявку з сайту і щоб з Вами могли зв'язатися. Без номера не вызывай finish, кроме случая, когда клиент
отказывается его дать.`;
const ACK = { // запасная фраза (сейчас не используется — после завершения Dawid продолжает общение)
  uk: "Дякую! Я все передав — щойно прорахунок буде готовий, ми з Вами зв'яжемося.",
  pl: "Dziękuję! Wszystko przekazałem — jak tylko wycena będzie gotowa, skontaktujemy się z Państwem.",
  ru: "Спасибо! Я всё передал — как только просчёт будет готов, мы с Вами свяжемся.",
  en: "Thank you! I've passed everything on — we will contact you as soon as the quote is ready.",
};
const SORRY = {
  uk: "Вибачте, маю тимчасову технічну проблему. Напишіть, будь ласка, ще раз за хвилину.",
  pl: "Przepraszam, mam chwilowy problem techniczny. Proszę napisać jeszcze raz za minutę.",
  ru: "Извините, у меня временная техническая проблема. Напишите, пожалуйста, ещё раз через минуту.",
  en: "Sorry, I have a temporary technical problem. Please write again in a minute.",
};
// клиент прислал фото/план → сразу короткое «смотрю», чтобы не было ~10 секунд тишины, пока Dawid разглядывает файл
const LOOK = {
  uk: ["Дивлюсь, хвилинку…", "Переглядаю, секунду…"], ru: ["Смотрю, минутку…", "Просматриваю, секунду…"],
  pl: ["Już patrzę, chwileczkę…", "Sprawdzam, sekundę…"], en: ["Looking at it, one moment…", "Checking, one second…"],
};
// клиент нажал Start → приветствие сразу, без ожидания CRM и ИИ (иначе ~10–15 секунд тишины и кажется, что бот не работает)
const HELLO = {
  uk: ["Вітаю! Я Давид з GARNO 👋 Секунду, дивлюсь Вашу заявку…", "Вітаю! Я Давид з GARNO 👋 Зараз допоможу з кухнею…"],
  ru: ["Здравствуйте! Я Давид из GARNO 👋 Секунду, смотрю Вашу заявку…", "Здравствуйте! Я Давид из GARNO 👋 Сейчас помогу с кухней…"],
  pl: ["Dzień dobry! Tu Dawid z GARNO 👋 Sekundę, patrzę na Państwa zapytanie…", "Dzień dobry! Tu Dawid z GARNO 👋 Zaraz pomogę z kuchnią…"],
  en: ["Hello! I'm Dawid from GARNO 👋 One second, looking at your request…", "Hello! I'm Dawid from GARNO 👋 I'll help you with your kitchen…"],
};
const tgLang = c => { c = String(c || "").toLowerCase().slice(0, 2); return c === "be" ? "ru" : ["uk", "ru", "pl", "en"].includes(c) ? c : "uk"; };
const CRM_LANG = { pl: "pl", uk: "ua", ru: "ua", en: "en" };
const L3 = x => ({ pl: "pl", uk: "uk", ru: "ru", en: "en" }[x] || "uk");

// фото и PDF клиента — сразу в карточку лида (если лид уже известен), не дожидаясь конца разговора
async function syncFiles(st) {
  const target = st.leadId || st.own;
  if (!target) return;
  const done = new Set(st.synced || []);
  const fresh = (st.files || []).filter(f => f && f.path && !done.has(f.path));
  if (!fresh.length) return;
  try {
    await sb.appendLead(target, "", fresh, `📎 Клиент прислал в Telegram: ${fresh.length > 1 ? fresh.length + " файла(ов)" : /pdf/i.test(fresh[0].type || "") ? "PDF" : "фото"}`);
    st.synced = [...done, ...fresh.map(f => f.path)];
  } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).send("Dawid · Telegram webhook");
  const ok = () => res.status(200).json({ ok: true });
  try { if (req.headers["x-telegram-bot-api-secret-token"] !== tg.secret()) return res.status(401).json({ error: "secret" }); }
  catch (e) { return res.status(200).json({ ok: false, error: e.code || "CONFIG" }); }

  let upd = req.body; if (typeof upd === "string") { try { upd = JSON.parse(upd); } catch { upd = {}; } }
  const msg = upd && upd.message;
  if (!msg || !msg.chat || msg.chat.type !== "private") return ok();
  const chatId = String(msg.chat.id); const path = `_dawid/tg/${chatId}.json`;
  // «печатает…» — сразу и каждые 4 с, пока Dawid не ответит (Telegram гасит значок через ~5 с)
  const typing = () => tg.api("sendChatAction", { chat_id: msg.chat.id, action: "typing" }).catch(() => {});
  typing(); const typer = setInterval(typing, 4000);

  try {
    let st = (await sb.loadJSON(path)) || { v: 1, chatId, created: Date.now(), history: [], brain: null, files: [], seen: 0, phone: "", lastUpd: 0 };
    if (upd.update_id && upd.update_id <= (st.lastUpd || 0)) return ok(); // повтор от Telegram
    st.lastUpd = upd.update_id || st.lastUpd;
    const from = msg.from || {};
    st.tgName = [from.first_name, from.last_name].filter(Boolean).join(" ") || st.tgName || "";
    st.tgUser = from.username || st.tgUser || "";
    const lang0 = L3(st.brain && st.brain.info && st.brain.info.lang); // по умолчанию украинский

    // ── текст и служебные пометки ──
    let text = String(msg.text || msg.caption || "").trim(); let hello = "";
    const add = t => { text = text ? `${text}\n${t}` : t; };
    if (/^\/start\b/.test(text)) {
      const p = (text.split(/\s+/)[1] || "").slice(0, 64);
      // новая заявка по ссылке (другой номер лида) или повторный Start после завершённого разговора — начинаем разговор заново
      if ((p && p !== st.startParam) || (st.brain && (st.brain.done || st.brain.handoff))) {
        const keep = { lastUpd: st.lastUpd, tgName: st.tgName, tgUser: st.tgUser, prev: [...(st.prev || []), st.leadNo].filter(Boolean).slice(-10) };
        st = { v: 1, chatId, created: Date.now(), history: [], brain: null, files: [], seen: 0, phone: "", ...keep };
      }
      if (p) { st.startParam = p; st.startRef = tg.parseStart(p); } // номер лида — только из подписанной ссылки
      text = "(клиент открыл бота и нажал Start" + (p ? " после заявки на сайте)" : ")");
      const hl = st.brain && st.brain.info && st.brain.info.lang ? L3(st.brain.info.lang) : tgLang((msg.from || {}).language_code);
      hello = (HELLO[hl] || HELLO.uk)[p ? 0 : 1];
      await tg.api("sendMessage", { chat_id: msg.chat.id, text: hello }).catch(() => { hello = ""; });
    }
    if (msg.contact) {
      if (msg.contact.user_id && msg.contact.user_id === from.id) { // свой номер кнопкой — Telegram его подтверждает
        st.phone = "+" + String(msg.contact.phone_number || "").replace(/\D/g, ""); st.phoneTrusted = true; text = `(клиент поделился своим номером телефона: ${st.phone})`;
        if (!st.crmTrust) { st.crm = null; st.crmChecked = false; } // перепроверим заявку уже по подтверждённому номеру
      }
      else add(`(клиент прислал чужой контакт: ${msg.contact.phone_number || ""})`);
    }
    // номер, написанный текстом (+48 505 105 777, 505105777 …)
    if (!st.phone && text) {
      const m = text.replace(/[()\-.]/g, " ").match(/(\+?\d[\d ]{7,16}\d)/);
      const d = m ? m[1].replace(/\D/g, "") : "";
      if (d.length === 9) st.phone = "+48" + d; else if (d.length >= 11 && d.length <= 15) st.phone = "+" + d;
    }
    // заявка с сайта: по подписанной ссылке t.me/…?start=L<лид>_<подпись> или по телефону клиента.
    // Данные заявки Dawid видит, только если ссылка подписана или номер подтверждён кнопкой «Поділитися номером»;
    // по номеру, написанному вручную, заявку только находим (чтобы дописать в неё разговор), но не раскрываем.
    if (!st.crm && (st.startRef || st.phone) && !st.crmChecked) {
      try { st.crm = await sb.findLead({ ref: st.startRef, phone: st.phone }); } catch (e) { st.crmError = String(e.message || e).slice(0, 200); }
      const byRef = !!(st.crm && st.startRef && (String(st.crm.id) === st.startRef || String(st.crm.leadId) === st.startRef));
      st.crmTrust = !!st.crm && (byRef || !!st.phoneTrusted);
      if (st.crm && byRef && !st.phone && st.crm.phone) { st.phone = "+" + String(st.crm.phone).replace(/\D/g, ""); st.phoneTrusted = true; }
      st.crmChecked = !!st.phone || !!st.crm;
      // «свой» лид Dawid: заявка с лендинга по подписанной ссылке или лид, который уже во вкладке «Dawid Leads»
      st.own = st.crm && st.crmTrust && (st.crm.dwl || (byRef && st.crm.dwCand)) ? st.crm.id : null;
      st.ownHidden = !!(st.own && st.crm.dwl);
    }
    // клиент открыл бота → заявка сразу уходит во вкладку «Dawid Leads» (если не вышло — повторим со следующим сообщением)
    if (st.own && !st.ownHidden) {
      try { st.ownHidden = (await sb.hideLead(st.own, "start")) === true; if (!st.ownHidden) st.own = null; }
      catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    // чат клиента — в карточку: из CRM потом можно отправить «Пригласить в салон» в этот же чат
    if (st.own && st.ownHidden && st.tgLinked !== st.own) {
      try { await sb.setLeadTg(st.own, { chat: chatId, user: st.tgUser || "" }); st.tgLinked = st.own; } catch (e) { /* повторим со следующим сообщением */ }
    }
    if (msg.voice || msg.audio || msg.video_note) add("(клиент прислал голосовое — ты его не слышишь)");
    if (msg.sticker) add("(клиент прислал стикер)");
    if (msg.video) add("(клиент прислал видео — видео ты не смотришь, попроси фото)");

    // ── файлы → хранилище CRM (для карточки лида) ──
    const fresh = new Map(); let ref = null;
    if (msg.photo && msg.photo.length) {
      const ps = msg.photo.slice().sort((a, b) => a.width * a.height - b.width * b.height);
      const best = ps.filter(p => Math.max(p.width, p.height) <= 1600).pop() || ps[0];
      ref = { id: best.file_id, name: `foto_${Date.now()}.jpg`, type: "image/jpeg" };
    } else if (msg.document) {
      const t = msg.document.mime_type || "";
      if (/^image\/(jpeg|png|webp|gif)$/.test(t) || t === "application/pdf") ref = { id: msg.document.file_id, name: msg.document.file_name || "plik", type: t };
      else add(`(клиент прислал файл «${msg.document.file_name || ""}» — формат ${t || "?"} не открывается, попроси фото или PDF)`);
    }
    if (ref) {
      try {
        const { buf } = await tg.download(ref.id, ref.type === "application/pdf" ? 2.5e6 : 8e6);
        const meta = await sb.uploadLeadFile(`tg_${chatId}`, ref.name, buf, ref.type);
        st.files.push(meta); fresh.set(meta.path, buf);
      } catch (e) { add(e.code === "BIG" ? "(клиент прислал слишком большой файл — попроси фото или PDF до 2,5 МБ)" : "(клиент прислал файл, но он не загрузился)"); }
    }

    // ── альбом: 2-е и следующие фото сохраняем молча — Dawid увидит их со следующим сообщением ──
    if (msg.media_group_id && st.lastGroup === msg.media_group_id && !String(msg.caption || "").trim()) {
      st.history.push({ role: "client", text: "", files: fresh.size || undefined });
      await syncFiles(st);
      await sb.saveJSON(path, st); return ok();
    }
    st.lastGroup = msg.media_group_id || null;

    await syncFiles(st);

    // ── фото/план пришёл → «Дивлюсь…» сразу, потом обычный ответ ──
    let look = "";
    if (fresh.size) {
      const set = LOOK[lang0] || LOOK.uk; look = set[(st.files.length - 1) % set.length];
      await tg.api("sendMessage", { chat_id: msg.chat.id, text: look }).catch(() => { look = ""; });
    }

    // ── ход Dawid ──
    tg.api("sendChatAction", { chat_id: msg.chat.id, action: "typing" }).catch(() => {});
    const unseen = st.files.slice(st.seen || 0).slice(-4); const images = [];
    for (const m of unseen) {
      const buf = fresh.get(m.path) || await sb.getFile(m.path).catch(() => null);
      if (buf) images.push({ type: m.type, data: buf.toString("base64"), name: m.name });
    }
    st.seen = st.files.length;
    // размеры на плане были не ясны — модель видит картинку только в сообщении, где она пришла, поэтому, пока не
    // уточнили, показываем последние файлы клиента снова (иначе «як на малюнку» принималось вслепую)
    let reshown = false;
    if (!images.length && st.brain && st.brain.info && st.brain.info.sizes_status === "unclear" && st.files.length) {
      for (const m of st.files.slice(-2)) {
        const buf = await sb.getFile(m.path).catch(() => null);
        if (buf) images.push({ type: m.type, data: buf.toString("base64"), name: m.name });
      }
      reshown = images.length > 0;
    }
    // язык ответа: русский/украинский определяем по настоящим словам клиента (не по служебным пометкам) — модель ошибалась
    // и продолжала по-украински, когда клиент писал по-русски
    const said = /^\/start\b/.test(String(msg.text || "")) ? "" : String(msg.text || msg.caption || "");
    const prevLang = st.brain && st.brain.info && st.brain.info.lang;
    const LANG_NAME = { ru: "по-русски (на «Вы»)", uk: "по-украински" };
    let langSet = null;
    if (said) {
      const sc = langScore(said), det = detectLang(said, prevLang);
      if (det === "ru" && sc.ru > sc.uk) langSet = "ru";
      else if (det === "uk" && sc.uk > sc.ru && prevLang !== "uk") langSet = "uk";
    }
    const langHint = langSet ? `\nЯЗЫК ОТВЕТА: клиент пишет ${LANG_NAME[langSet]} — отвечай ${LANG_NAME[langSet]}, в save_info поставь lang "${langSet}".` : "";
    const dimsKey = i => JSON.stringify([i && i.shape, i && i.walls_cm, i && i.island_cm, i && i.dishwasher_cm, i && i.fridge, i && i.oven, i && i.ceiling_cm]);
    // Dawid после просчёта сам задал клиенту уточняющие вопросы (api/tg-ask.js) и ответа ещё не было
    const askOpen = !!(st.ask && st.ask.at && !st.ask.answeredAt);
    const askHint = askOpen ? `\nУТОЧНЕНИЯ ПОСЛЕ ПРОСЧЁТА: ты сам задал клиенту вопросы:\n${(st.ask.q || []).map((q, i) => `${i + 1}. ${q}`).join("\n")}\nКлиент, скорее всего, отвечает на них. Запиши ответы через save_info (то, для чего есть поля) и коротко подтверди, что понял. Ответил не на всё — переспроси ОДИН раз одним коротким сообщением; ответил на всё — поблагодари одной фразой и скажи, что прорахунок скоро будет. Цену и суммы не называй.` : "";
    const prevDims = dimsKey(st.brain && st.brain.info);
    const extra = TG_EXTRA + langHint + askHint + (look ? `\nТы уже написал клиенту «${look}» — не повторяй это, сразу по делу о файле.` : "") + (hello ? `\nТы уже поздоровался и представился: «${hello}» — НЕ здоровайся и не представляйся снова, сразу продолжай по делу.` : "") + (st.phone ? `\nТелефон клиента уже есть: ${st.phone}.` : "\nТелефона клиента пока НЕТ.") + (st.tgName ? `\nИмя в профиле Telegram: ${st.tgName}.` : "") +
      (st.crm && st.crmTrust ? `\n\n${formBlock(st.crm)}`
        : st.crm ? "\n\nПо этому номеру есть заявка с сайта, но номер написан вручную — её данные клиенту НЕ называй. Чтобы подтянуть заявку, предложи нажать кнопку «📱 Поділитися номером» под полем ввода; если не хочет — расспроси о кухне с нуля."
        : st.phone ? "\n\nЗаявку с сайта по этому номеру не нашли — расспроси о кухне с нуля (не говори клиенту, что «не нашли», просто спроси)." : "");
    const wasEnded = !!(st.brain && (st.brain.done || st.brain.handoff));
    let r;
    try {
      r = await dawidTurn({ key: process.env.ANTHROPIC_API_KEY, history: st.history.slice(-40), message: { text, images, reshown }, state: st.brain, extra, followup: true, timeoutMs: 45000 });
    } catch (e) {
      st.history.push({ role: "client", text, files: unseen.length || undefined }); if (hello) st.history.push({ role: "dawid", text: hello }); st.lastError = String(e.message || e).slice(0, 300); st.seen = st.files.length - unseen.length;
      clearInterval(typer); await sb.saveJSON(path, st);
      await tg.api("sendMessage", { chat_id: msg.chat.id, text: SORRY[lang0] || SORRY.pl }).catch(() => {});
      return ok();
    }
    st.brain = r.state; st.lastError = "";
    if (langSet) st.brain.info = { ...st.brain.info, lang: langSet }; // язык по словам клиента важнее, чем «на глаз» модели
    st.history.push({ role: "client", text, files: unseen.length || undefined });
    if (hello) st.history.push({ role: "dawid", text: hello });
    if (look) st.history.push({ role: "dawid", text: look });
    const lang = L3((st.brain.info && st.brain.info.lang) || lang0);
    clearInterval(typer);   // ответ уходит — «печатает…» больше не нужен (дальше только запись в CRM)
    if (r.reply) {
      const ended = r.done || r.handoff;
      const askNum = !st.phone || (st.crm && !st.crmTrust);
      await tg.api("sendMessage", { chat_id: msg.chat.id, text: r.reply.replace(/\*(.+?)\*/g, "$1"), reply_markup: !ended && askNum ? tg.askContactKb(lang) : tg.noKb });
      st.history.push({ role: "dawid", text: r.reply });
    }
    // после завершения: каждое новое сообщение клиента (и ответ Dawid) дописываем в лида
    if (wasEnded && st.leadId) {
      const sy = new Set(st.synced || []); const newMeta = unseen.filter(m => !sy.has(m.path));
      await sb.appendLead(st.leadId, `— Telegram, клиент дописал —\nKlient: ${text}${newMeta.length ? ` [plików: ${newMeta.length}]` : ""}${r.reply ? `\nDawid: ${r.reply}` : ""}`, newMeta, "🤖 Клиент дописал в Telegram")
        .catch(e => { st.leadError = String(e.message || e).slice(0, 300); });
    }
    if ((r.done || r.handoff) && !st.leadId && st.own) {
      try { // клиент из заявки с сайта — дописываем в его лида (он уже во вкладке «Dawid Leads»)
        await sb.appendLead(st.own, buildLeadNotes(st.brain, st.history, `Telegram${st.tgUser ? " @" + st.tgUser : ""}`), st.files,
          r.handoff ? "🤖 Dawid (Telegram): клиент просит менеджера" : "🤖 Dawid (Telegram): данные для просчёта уточнены");
        st.leadId = st.own; st.leadNo = st.crm && st.crm.id === st.own ? st.crm.leadId : st.leadNo; st.leadError = ""; st.synced = st.files.map(f => f.path);
      } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    if ((r.done || r.handoff) && !st.leadId) {
      try {
        const name = (st.brain.info && st.brain.info.name) || st.tgName || "Telegram";
        const dup = st.crm && st.crm.id !== st.own ? `⚠ Клиент уже есть в CRM: лид #${st.crm.leadId}${st.crm.name ? ` (${st.crm.name})` : ""}\n\n` : "";
        const res2 = await sb.upsertLead({
          name: (TEST ? "🧪 ТЕСТ · " : "") + name, phone: st.phone || "", lang: CRM_LANG[lang] || "pl", source: "Telegram · Dawid",
          notes: dup + buildLeadNotes(st.brain, st.history, `Telegram${st.tgUser ? " @" + st.tgUser : ""}`), files: st.files, noMatch: true,
          extra: { dwl: { at: Date.now(), via: "bot" }, dwTg: { chat: String(chatId), user: st.tgUser || "" } }, // разговаривал с Dawid → сразу во вкладку «Dawid Leads»
          histAction: r.handoff ? "🤖 Dawid (Telegram): клиент просит менеджера" : "🤖 Dawid (Telegram): данные для просчёта собраны",
        });
        st.leadId = res2.id; st.leadNo = res2.leadId; st.leadError = ""; st.synced = st.files.map(f => f.path);
      } catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    // оценка лида — как «Оценка Эрики» в CRM: контакт есть → срок из заявки → есть ли фото/план/шкіц
    const scoreTarget = st.leadId || st.own;
    const talked = st.history.some(h => h.role === "client" && (h.files || (h.text && !/^\(клиент открыл бота/.test(h.text))));
    // автопросчёт: разговор только что закончился (или клиент попросил менеджера) либо клиент прислал фото/план/рисунок —
    // Dawid сам считает в CRM, менеджеру нажимать ничего не нужно
    // Считаем ТОЛЬКО когда разговор закончился (клиент ответил на уточнения) либо после конца пришли новые файлы/размеры.
    // Раньше расчёт стартовал уже от самого первого фото посреди разговора → считали «на шару», потом ещё раз в конце (два КП).
    // клиент ответил на уточнения Dawid (текстом или файлом) → отмечаем и пересчитываем: ответ уже дописан в карточку выше
    const answered = askOpen && wasEnded && (!!said || unseen.length > 0);
    if (answered) {
      st.ask = { ...st.ask, answeredAt: Date.now() };
      const t = st.leadId || st.own;
      if (t) await sb.setLeadAsk(t, { answeredAt: st.ask.answeredAt }, "🤖 Клиент ответил в Telegram на уточнения Dawid → пересчёт").catch(e => { st.leadError = String(e.message || e).slice(0, 300); });
    }
    const needCalc = (!!(r.done || r.handoff) && !wasEnded) || (wasEnded && (unseen.length > 0 || dimsKey(st.brain && st.brain.info) !== prevDims)) || answered;
    if (scoreTarget && talked) {
      try { const v = await sb.setDawidScore(scoreTarget, st.brain && st.brain.info, true, needCalc); if (v != null) st.score = v; }
      catch (e) { st.leadError = String(e.message || e).slice(0, 300); }
    }
    await sb.saveJSON(path, st);
    return ok();
  } catch (e) {
    console.error("tg webhook", e);
    return res.status(200).json({ ok: false, error: String(e.message || e).slice(0, 200) });
  } finally { clearInterval(typer); }
};
