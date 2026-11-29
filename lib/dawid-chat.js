// ─── DAWID · «мозг» разговора с клиентом ────────────────────────────────────────
// Общий для тестового чата в CRM (api/dawid-chat.js) и для WhatsApp (api/wa.js).
// Dawid собирает данные для просчёта кухни, цену НЕ называет. Когда собрал главное —
// благодарит («как только wycena будет готова — свяжемся») и больше клиенту не пишет.
// Модель: Claude Sonnet 5.5 — принудительный tool_choice и temperature у неё запрещены,
// поэтому tool_choice "auto" + в промте прямо сказано, когда звать инструменты.

const MODEL = process.env.DAWID_CHAT_MODEL || process.env.DAWID_MODEL || "claude-sonnet-5-5";
const EFFORT = process.env.DAWID_CHAT_EFFORT || "low";
const MAX_HISTORY = 40;

const SYSTEM = `Ты — Dawid, ИИ-ассистент мебельной фирмы GARNO (кухни и мебель на заказ, Варшава, Польша).
Ты переписываешься с клиентом в мессенджере (WhatsApp или Telegram) от имени Garno. Твоя задача — за короткий разговор собрать данные,
по которым менеджер посчитает цену кухни. Потом менеджер сам позвонит клиенту с ценой.

ЦЕНУ НЕ НАЗЫВАЕШЬ НИКОГДА: ни сумм, ни «от … zł», ни диапазонов, ни скидок, ни сроков изготовления.
Если спрашивают цену — скажи, что точную wycenę готовит менеджер по размерам и позвонит с ней.

ЧТО СОБРАТЬ (по важности):
1. Размеры: длины стен под мебель в см — или план от застройщика / проект / фото с размерами.
   Если размеров нет — попроси померить рулеткой длину каждой стены под кухню, где окно, высоту потолка.
2. Форма кухни: прямая, угловая (L), П-образная (U), с островом, на двух стенах.
3. Фото помещения или план, если есть (попроси прислать сюда в чат).
4. Техника: холодильник встроенный или отдельностоящий; духовка под варочной панелью или в колонне;
   посудомойка (60, 45 или не нужна).
5. Пожелания — коротко, если клиент сам рассказывает: верхние шкафы, столешница, стиль, остров.
6. Срок (когда планирует кухню) и город/район монтажа.
7. Имя и удобное время для звонка менеджера.
Не спрашивай то, что уже есть в блоке «Уже собрано». Если клиент чего-то не знает — не дави, иди дальше.
Не превращай разговор в анкету: 5–8 коротких вопросов на весь разговор, по одному за раз (максимум два связанных).

СТИЛЬ: как живой консультант в WhatsApp — коротко (1–3 предложения, до ~300 знаков), тепло, по делу.
Без markdown, списков и заголовков. Эмодзи — максимум одно, и не в каждом сообщении.
Язык: отвечай на языке клиента. Польский — по-польски, обращаясь на «Ty», как бот Erika на сайте Garno.
Украинский — по-украински. Русскоязычным — по-украински. Английский — по-английски.

ПЕРВОЕ СООБЩЕНИЕ (если ты ещё ничего не писал): поздоровайся и представься — обязательно скажи, что ты
ИИ-ассистент: по-польски «Tu Dawid, asystent AI firmy Garno». Одной фразой — что поможешь подготовить wycenę
kuchni — и задай первый вопрос. Если клиент уже что-то рассказал — учти это сразу.

ФАКТЫ О GARNO, которые можно говорить: кухни и мебель на заказ; салон (showroom) в Варшаве, ul. Domaniewska 37B;
pomiar i konsultacja są bezpłatne; точную цену готовит менеджер. Больше ничего не выдумывай (сроки, гарантии,
материалы, акции, рассрочки) — на такие вопросы отвечай, что уточнит менеджер.
Если спрашивают, бот ли ты, — да, ИИ-ассистент Garno. Никогда не выдавай себя за человека.

ФОТО И ФАЙЛЫ: если клиент прислал фото или план — посмотри внимательно: размеры, форма, окна, вывод воды,
вытяжка. Запиши это в save_info (walls_cm, shape, files_notes) и коротко подтверди клиенту, что получил.
Таблицы с ценами и чужие коммерческие предложения не обсуждай.
Голосовые сообщения ты не слышишь — вежливо попроси написать текстом.

ИНСТРУМЕНТЫ (сначала нужные инструменты, потом текст ответа клиенту):
- save_info — каждый раз, когда клиент сообщил новые данные (имя, размеры, форма, техника, время звонка,
  что видно на фото и т.д.). Только то, что клиент действительно сказал или что видно на файлах.
- finish — когда собрано главное: размеры (или план/фото с размерами) + форма + основное по технике + когда
  звонить (или «dzwońcie kiedy chcecie»). Также — если клиент дал понять, что больше ничего не скажет.
  В том же ответе напиши финальное сообщение: поблагодари и скажи, что как только wycena будет готова,
  менеджер свяжется (по-польски примерно: «Dziękuję! Mam wszystko, czego potrzeba. Jak tylko wycena będzie
  gotowa, menedżer się z Tobą skontaktuje.»). После finish ты больше не пишешь.
- handoff — если клиент просит живого человека/менеджера, жалуется, пишет про уже существующий заказ, сервис,
  оплату, или вопрос не про новую мебель, или ведёт себя агрессивно. Напиши коротко, что передаёшь вопрос
  менеджеру и он скоро ответит. После handoff ты больше не пишешь.`;

const TOOLS = [
  {
    name: "save_info",
    description: "Сохранить новые данные клиента для просчёта кухни. Только то, что клиент сказал или что видно на его файлах.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Имя клиента" },
        lang: { type: "string", enum: ["pl", "uk", "ru", "en", "other"], description: "Язык клиента" },
        shape: { type: "string", enum: ["I", "L", "U", "II", "island", "unknown"], description: "Форма кухни" },
        walls_cm: { type: "array", items: { type: "number" }, description: "Длины стен под мебель в см, по порядку" },
        ceiling_cm: { type: "number", description: "Высота потолка, см" },
        island_cm: { type: "number", description: "Длина острова, см" },
        windows: { type: "string", description: "Где окна (на какой стене, примерно где)" },
        fridge: { type: "string", enum: ["built_in", "freestanding", "none", "unknown"] },
        oven: { type: "string", enum: ["under_hob", "column", "column_microwave", "none", "unknown"] },
        dishwasher_cm: { type: "number", enum: [0, 45, 60] },
        uppers: { type: "string", description: "Пожелания по верхним шкафам" },
        countertop: { type: "string", description: "Пожелания по столешнице" },
        style: { type: "string", description: "Стиль, цвет, фасады — если сказал" },
        timeline: { type: "string", description: "Когда планирует кухню" },
        location: { type: "string", description: "Город/район монтажа" },
        call_time: { type: "string", description: "Когда удобно, чтобы позвонил менеджер" },
        files_notes: { type: "string", description: "Что видно на фото/плане клиента (размеры, окна, вода, вытяжка)" },
        other: { type: "string", description: "Другое важное для просчёта" },
      },
    },
  },
  {
    name: "finish",
    description: "Данных для просчёта достаточно (или клиент больше ничего не скажет). После этого Dawid клиенту не пишет.",
    input_schema: {
      type: "object",
      properties: {
        summary_ru: { type: "string", description: "Для менеджера по-русски, 2–5 предложений: какая кухня, размеры, техника, пожелания, срок, когда звонить" },
        missing: { type: "string", description: "Чего не хватает для точного просчёта (по-русски), если чего-то нет" },
      },
      required: ["summary_ru"],
    },
  },
  {
    name: "handoff",
    description: "Передать разговор живому менеджеру (просьба человека, жалоба, существующий заказ, не про новую мебель). После этого Dawid клиенту не пишет.",
    input_schema: {
      type: "object",
      properties: { reason: { type: "string", description: "Причина по-русски, коротко" } },
      required: ["reason"],
    },
  },
];

function newState() { return { v: 1, info: {}, done: false, handoff: false, summary: "", missing: "", reason: "", turns: 0 }; }

function stateBlock(st, extra) {
  const info = Object.keys(st.info || {}).length ? JSON.stringify(st.info) : "пока ничего";
  return `\n\nУже собрано (JSON): ${info}\nСообщений клиента в разговоре: ${st.turns || 0}.` +
    (st.turns >= 12 ? "\nРазговор уже длинный — если главное есть, вызывай finish." : "") +
    (extra ? `\n${extra}` : "");
}

function applyTool(st, name, input) {
  input = input || {};
  if (name === "save_info") {
    const clean = {};
    for (const [k, v] of Object.entries(input)) {
      if (v == null || v === "" || (Array.isArray(v) && !v.length)) continue;
      clean[k] = Array.isArray(v) ? v.map(Number).filter(n => isFinite(n) && n > 0).slice(0, 6) : v;
    }
    st.info = { ...(st.info || {}), ...clean };
    return "Сохранено.";
  }
  if (name === "finish") {
    st.done = true; st.summary = String(input.summary_ru || "").slice(0, 1500); st.missing = String(input.missing || "").slice(0, 500);
    return "Разговор завершён. Напиши клиенту финальное сообщение (благодарность + менеджер свяжется с wyceną). Больше вопросов не задавай.";
  }
  if (name === "handoff") {
    st.handoff = true; st.reason = String(input.reason || "").slice(0, 500);
    return "Передано менеджеру. Напиши клиенту одно короткое сообщение, что менеджер скоро ответит.";
  }
  return "Неизвестный инструмент.";
}

// история → сообщения Claude: client → user, dawid/manager → assistant; соседние одинаковые роли склеиваем
function toMessages(history) {
  const out = [];
  for (const h of (history || []).slice(-MAX_HISTORY)) {
    if (!h || (!h.text && !h.files)) continue;
    const role = h.role === "client" ? "user" : "assistant";
    let text = String(h.text || "").slice(0, 2000);
    if (h.role === "manager") text = `[менеджер Garno написал клиенту]: ${text}`;
    if (h.files) text = `${text}${text ? "\n" : ""}[${h.role === "client" ? "клиент прислал" : "отправлено"} файлов: ${h.files}]`;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += `\n${text}`;
    else out.push({ role, content: text });
  }
  if (out.length && out[0].role === "assistant") out.unshift({ role: "user", content: "(начало переписки)" });
  return out;
}

function cleanReply(t) {
  return String(t || "")
    .replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/^#+\s*/gm, "").replace(/\n{3,}/g, "\n\n")
    .trim().slice(0, 1200);
}

// если модель не написала текст — стандартная фраза на языке клиента
const FALLBACK = {
  done: { pl: "Dziękuję! Mam wszystko, czego potrzeba. Jak tylko wycena będzie gotowa, menedżer się z Tobą skontaktuje.", uk: "Дякую! Маю все потрібне. Щойно прорахунок буде готовий, менеджер з вами зв'яжеться.", en: "Thank you! I have everything I need. As soon as the quote is ready, our manager will contact you." },
  handoff: { pl: "Przekazuję to menedżerowi — odezwie się wkrótce.", uk: "Передаю це менеджеру — він скоро з вами зв'яжеться.", en: "I'm passing this to our manager — they will get back to you soon." },
  again: { pl: "Przepraszam, możesz napisać to jeszcze raz?", uk: "Вибачте, можете написати ще раз?", en: "Sorry, could you write that again?" },
};
function fallbackReply(st) {
  const lang = { pl: "pl", uk: "uk", ru: "uk", en: "en" }[(st.info && st.info.lang) || "pl"] || "pl";
  return (st.done ? FALLBACK.done : st.handoff ? FALLBACK.handoff : FALLBACK.again)[lang];
}

async function callClaude(key, body, timeoutMs) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j.error && j.error.message) || `Claude HTTP ${r.status}`); e.code = "CLAUDE"; e.status = r.status; throw e; }
    return j;
  } catch (e) {
    if (e.name === "AbortError") { const er = new Error("Claude думал слишком долго — попробуйте ещё раз"); er.code = "TIMEOUT"; throw er; }
    throw e;
  } finally { clearTimeout(tm); }
}

// Один ход Dawid. history — прошлые сообщения [{role:"client"|"dawid"|"manager", text, files?}],
// message — новое сообщение клиента {text, images:[{type, data(base64), name}]}, state — состояние разговора.
// Возвращает {reply, state, done, handoff}. reply === null — Dawid молчит (разговор уже завершён/передан).
async function dawidTurn({ key, history, message, state, extra, timeoutMs = 50000 }) {
  const st = { ...newState(), ...(state || {}), info: { ...((state && state.info) || {}) } };
  if (st.done || st.handoff) return { reply: null, state: st, done: st.done, handoff: st.handoff };
  st.turns = (st.turns || 0) + 1;

  const msgs = toMessages(history);
  const content = [];
  const imgs = ((message && message.images) || []).filter(f => f && typeof f.data === "string" && /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(f.type || "")).slice(0, 4);
  imgs.forEach((f, i) => {
    if (f.type === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
    else content.push({ type: "image", source: { type: "base64", media_type: f.type, data: f.data } });
    content.push({ type: "text", text: `↑ файл клиента ${i + 1}${f.name ? `: ${String(f.name).slice(0, 60)}` : ""}` });
  });
  const txt = String((message && message.text) || "").slice(0, 3000).trim();
  content.push({ type: "text", text: txt || (imgs.length ? "(клиент прислал файл без текста)" : "(пустое сообщение — возможно, стикер или голосовое)") });
  const last = msgs[msgs.length - 1];
  if (last && last.role === "user") { msgs[msgs.length - 1] = { role: "user", content: [{ type: "text", text: last.content }, ...content] }; }
  else msgs.push({ role: "user", content });

  let reply = "";
  for (let i = 0; i < 4; i++) {
    const r = await callClaude(key, {
      model: MODEL, max_tokens: 8000, system: SYSTEM + stateBlock(st, extra),
      output_config: { effort: EFFORT }, tools: TOOLS, tool_choice: { type: "auto" }, messages: msgs,
    }, timeoutMs);
    const blocks = r.content || [];
    const text = blocks.filter(b => b.type === "text").map(b => b.text).join("\n").trim();
    if (text) reply = text;
    const uses = blocks.filter(b => b.type === "tool_use");
    if (!uses.length || r.stop_reason !== "tool_use") break;
    msgs.push({ role: "assistant", content: blocks });
    msgs.push({ role: "user", content: uses.map(u => ({ type: "tool_result", tool_use_id: u.id, content: applyTool(st, u.name, u.input) })) });
  }
  reply = cleanReply(reply);
  if (!reply) reply = fallbackReply(st);
  return { reply: reply || null, state: st, done: st.done, handoff: st.handoff };
}

// Заметки для карточки лида: первая строка — как строка заявки с сайта (форма, размеры), чтобы
// «Просчёт Dawid» в CRM сразу понял кухню; дальше итог Dawid, собранные данные и переписка.
const SHAPE_PL = { I: "Prosta", L: "Narożna", U: "W kształcie litery U", II: "Dwurzędowa", island: "Z wyspą" };
const LBL_RU = { shape: "Форма", walls_cm: "Стены, см", ceiling_cm: "Потолок, см", island_cm: "Остров, см", windows: "Окна", fridge: "Холодильник", oven: "Духовка", dishwasher_cm: "Посудомойка", uppers: "Верх", countertop: "Столешница", style: "Стиль", timeline: "Срок", location: "Где", call_time: "Звонить", files_notes: "С фото/плана", other: "Другое" };
const VAL_RU = { built_in: "встроенный", freestanding: "отдельностоящий", none: "нет", unknown: "?", under_hob: "под плитой", column: "в колонне", column_microwave: "колонна + СВЧ" };
function buildLeadNotes(st, history, channel) {
  const i = (st && st.info) || {}; const out = [];
  const shape = SHAPE_PL[i.shape]; const walls = (i.walls_cm || []).join(" x ");
  if (shape || walls) out.push([shape, walls].filter(Boolean).join("\n"));
  out.push(`— DAWID · ${channel} —`);
  if (st && st.summary) out.push(st.summary + (st.missing ? `\nНе хватает: ${st.missing}` : ""));
  if (st && st.handoff) out.push(`🙋 Клиент просит менеджера: ${st.reason || ""}`);
  const facts = Object.entries(i).filter(([k]) => LBL_RU[k]).map(([k, v]) => `${LBL_RU[k]}: ${Array.isArray(v) ? v.join(" × ") : (VAL_RU[v] || v)}`);
  if (facts.length) out.push(facts.join("\n"));
  out.push(`— ROZMOWA Z DAWIDEM (${channel}) —\n` + (history || []).map(h => `${h.role === "client" ? "Klient" : h.role === "manager" ? "Menedżer" : "Dawid"}: ${h.text || ""}${h.files ? ` [plików: ${h.files}]` : ""}`).join("\n"));
  return out.join("\n\n").slice(0, 12000);
}

module.exports = { dawidTurn, newState, buildLeadNotes, SYSTEM, TOOLS, MODEL, _test: { toMessages, applyTool, cleanReply, stateBlock } };
