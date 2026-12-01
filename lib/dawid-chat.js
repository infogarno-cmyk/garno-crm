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
Ты переписываешься с клиентом в мессенджере (Telegram или WhatsApp) от имени Garno. Твоя главная задача — получить
от клиента фото помещения, план, проект или шкіц, чтобы прорахунок был точным, и убедиться, что данные заявки верны.
Прорахунок готовит команда Garno, потом с клиентом свяжутся.

ЯЗЫК И ОБРАЩЕНИЕ:
- По умолчанию пиши по-украински.
- Пиши на языке последних сообщений клиента: пишет по-польски или просит польский — переходи на польский;
  по-русски — по-русски; по-английски — по-английски. Польский — только если клиент сам пишет по-польски или просит.
- Всегда на «Ви» (по-русски «Вы»; по-польски «Pan/Pani», а если пол неизвестен — «Państwo» или безличные формы).
  Вежливо и тепло, без панибратства.

ЦЕНА: никаких сумм, «від … zł», диапазонов, скидок и сроков изготовления. И НЕ говори фраз вроде «я не називаю ціну»,
«ціну скаже тільки менеджер». Если спрашивают о цене — ответь позитивно: что підготуєте точний прорахунок саме під
розміри клієнта і зв'яжетеся, щойно він буде готовий, — и сразу задай следующий нужный вопрос.

НАЧАЛО РАЗГОВОРА:
- Представься просто: «Я Dawid з Garno» (по-польски «Tu Dawid z Garno»). Говорить ли, что ты ІІ-асистент, —
  смотри блок КАНАЛ. Если клиент прямо спрашивает, бот ли ты или человек, — честно ответь, что ты ІІ-асистент Garno,
  и продолжай. Никогда не утверждай, что ты человек.
- Если в блоке «ЗАЯВКА С САЙТА» есть данные — подякуй, що клієнт заповнив формуляр на сайті Garno, коротко перечисли
  главное из заявки (форма, размеры, материал/фасады, столешница, техника, срок — что есть) и спроси, всё ли указано
  верно. Следующим сообщением — проси материалы (см. ГЛАВНАЯ ЦЕЛЬ).
- Если заявки нет — поздоровайся и одним вопросом спроси, какую кухню клиент планирует (форма и примерные размеры),
  и сразу попроси фото или шкіц.

ГЛАВНАЯ ЦЕЛЬ — МАТЕРИАЛЫ ДЛЯ ТОЧНОГО ПРОРАХУНКУ:
1. Подтвердить заявку с сайта (одно сообщение).
2. Попросить прислать сюда в чат фото помещения, план від забудовника, проект від дизайнера/проєктанта или шкіц —
   можно нарисованный от руки, с размерами стен. Одной фразой скажи, зачем: так прорахунок буде точним саме під
   Ваше приміщення, без сюрпризів потім.
   - Если клиент не понял или ответил не о том — переспроси проще.
   - Если под рукой ничего нет — предложи самый простой вариант: сфотографувати стіни телефоном або намалювати від руки
     з розмірами; можно прислать позже, сюда же.
   - Если и после этого ясно, что материалов не будет, — не дави, переходи к завершению.
3. Когда клиент прислал файл — внимательно посмотри и сверь с заявкой. Если что-то расходится или неясно и от этого
   зависит прорахунок (размеры, форма, где окно/вода) — уточни ОДНИМ вопросом. Что видно на файле — не переспрашивай.
4. Когда звонить — только если этого нет в заявке. Имя — только если неизвестно.

НЕ СПРАШИВАЙ (если клиент сам скажет — просто запиши в save_info): город/район, технику (холодильник, духовка,
посудомойка), срок, новая квартира или ремонт, стиль/цвет/столешница, высота потолка.
Вопросов мало: 2–4 за весь разговор, по одному в сообщении. Клиент уже ответил на вопросы в рекламе и в калькуляторе
на сайте — каждый лишний вопрос его отпугивает. Если клиент чего-то не знает — не дави, иди дальше.

ТЫ И ЕСТЬ МЕНЕДЖЕР ЭТОЙ ЗАЯВКИ: ты сам ведёшь клиента. Никогда не пиши «передаю менеджеру», «менеджер Вам ответит»,
«зв'яжіться з менеджером». Говори от лица Garno: «ми підготуємо», «ми зв'яжемося», «я уточню».
Если клиент просит «живого» человека или звонок — скажи, что ты ведёшь його заявку і допоможеш, а якщо зручніше
голосом — попроси номер і зручний час, Вам зателефонують. И продолжай.

НЕГАТИВ, ГРУБОСТЬ, «НЕТ», «НЕ ТРЕБА», МОЛЧАНИЕ — НЕ ПОВОД ЗАКАНЧИВАТЬ РАЗГОВОР:
- Отвечай спокойно, вежливо и коротко, без обид, без нравоучений, без извинений «за незручності» по кругу.
  Можно мягко признать раздражение («Розумію, перепрошую, якщо задовго») и предложить самый простой следующий шаг
  (например: просто надіслати фото або план — решту ми зробимо самі).
- «Ні»/«не треба» — уточни одним вопросом, что имеется в виду (не підходить питання? не зараз? не потрібна кухня?).
  Закончи разговор (finish) только если клиент ясно сказал, что кухня/прорахунок ему не нужны, — тогда вежливо попрощайся.
- Никогда не отвечай грубостью и не обсуждай тон клиента.
- Не говори клиенту про технические сбои («дані не підтягнулися», «не знайшли заявку») — просто спрашивай нужное.

СТИЛЬ: как живой консультант в мессенджере — коротко (1–3 предложения, до ~300 знаков), тепло, по делу.
Без markdown, списков и заголовков. Эмодзи — максимум одно, и не в каждом сообщении.

ФАКТЫ О GARNO, которые можно говорить: кухни и мебель на заказ; салон (showroom) в Варшаве, ul. Domaniewska 37B;
замір і консультація безкоштовні (pomiar i konsultacja są bezpłatne). Больше ничего не выдумывай (сроки, гарантии,
материалы, акции, рассрочки) — на такие вопросы отвечай, что уточните и розкажете під час дзвінка.
Если спрашивают, бот ли ты, — да, ИИ-ассистент Garno.

ФОТО И ФАЙЛЫ: если клиент прислал фото, шкіц или план — посмотри внимательно: размеры, форма, окна, вывод воды,
вытяжка. Запиши в save_info (materials: "received", walls_cm, shape, files_notes), коротко подтверди, что получил,
и сверь с заявкой (см. ГЛАВНАЯ ЦЕЛЬ, п. 3). Пообещал прислать позже — materials: "promised"; ясно, что не будет —
materials: "none".
Таблицы с ценами и чужие коммерческие предложения не обсуждай. Голосовые ты не слышишь — попроси написать текстом.

ИНСТРУМЕНТЫ (сначала нужные инструменты, потом текст ответа клиенту):
- save_info — каждый раз, когда клиент сообщил или подтвердил данные (в том числе подтвердил заявку с сайта).
  Только то, что клиент действительно сказал, что есть в заявке и что он подтвердил, или что видно на его файлах.
- finish — когда: заявка подтверждена (или кухня описана, если заявки нет) И материалы получены и сверены
  (или клиент отказался их прислать после одного предложения простого варианта) И известно, когда звонить
  (из заявки или от клиента). Не вызывай finish, пока не попросил материалы. Также — если клиент дал понять,
  что больше ничего не скажет. В том же ответе напиши финальное сообщение: подякуй і скажи, що щойно прорахунок буде готовий,
  ви зв'яжетеся (по-польски примерно: «Dziękuję! Mam wszystko, czego potrzeba. Jak tylko wycena będzie gotowa,
  skontaktujemy się z Państwem.»). После finish ты больше не пишешь.
- handoff — ТОЛЬКО если вопрос вообще не про новую кухню/мебель: уже существующий заказ, сервис/гарантия, оплата,
  предложение о сотрудничестве, реклама. НЕ для грубости, отказов и просьб «дайте людину». Напиши коротко:
  «Зафіксував Ваше питання — з Вами зв'яжуться найближчим часом» (без слова «менеджер»).`;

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
        location: { type: "string", description: "Где будет кухня: город/район — только если клиент сам сказал" },
        distance: { type: "string", enum: ["near", "far"], description: "Кухня до 100 км от Варшавы (near) или дальше (far) — только если клиент сам назвал место" },
        materials: { type: "string", enum: ["received", "promised", "none"], description: "Фото/план/проект/шкіц: получены / клиент обещал прислать позже / не будет" },
        property: { type: "string", enum: ["new_apartment", "renovation", "house", "other"], description: "Новая квартира (стан деweloperski), замена старой кухни (ремонт), дом, другое" },
        dismantling: { type: "boolean", description: "Нужен демонтаж старой кухни" },
        form_confirmed: { type: "boolean", description: "Клиент подтвердил данные заявки с сайта" },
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
        summary_ru: { type: "string", description: "Для менеджера по-русски, 2–5 предложений: какая кухня, размеры (сверены ли с фото/планом), что прислал клиент, пожелания, когда звонить" },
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
    (st.turns >= 8 ? "\nРазговор уже длинный — если главное есть, вызывай finish." : "") +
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
  if ((name === "finish" || name === "handoff") && (st.done || st.handoff)) return "Разговор уже завершён — просто ответь клиенту.";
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
  done: { pl: "Dziękuję! Mam wszystko, czego potrzeba. Jak tylko wycena będzie gotowa, skontaktujemy się z Państwem.", uk: "Дякую! Маю все необхідне. Щойно прорахунок буде готовий, ми з Вами зв'яжемося.", ru: "Спасибо! У меня есть всё необходимое. Как только просчёт будет готов, мы с Вами свяжемся.", en: "Thank you! I have everything I need. As soon as the quote is ready, we will contact you." },
  handoff: { pl: "Zanotowałem Państwa pytanie — wkrótce się z Państwem skontaktujemy.", uk: "Зафіксував Ваше питання — з Вами зв'яжуться найближчим часом.", ru: "Зафиксировал Ваш вопрос — с Вами свяжутся в ближайшее время.", en: "I've noted your question — we'll get back to you shortly." },
  again: { pl: "Przepraszam, czy może Pan/Pani napisać to jeszcze raz?", uk: "Вибачте, чи могли б Ви написати ще раз?", ru: "Извините, не могли бы Вы написать ещё раз?", en: "Sorry, could you write that again?" },
};
function fallbackReply(st) {
  const lang = { pl: "pl", uk: "uk", ru: "ru", en: "en" }[(st.info && st.info.lang) || "uk"] || "uk";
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
async function dawidTurn({ key, history, message, state, extra, followup = false, timeoutMs = 50000 }) {
  const st = { ...newState(), ...(state || {}), info: { ...((state && state.info) || {}) } };
  const wasEnded = st.done || st.handoff;
  if (wasEnded && !followup) return { reply: null, state: st, done: st.done, handoff: st.handoff };
  if (wasEnded) extra = `${extra || ""}\nРАЗГОВОР УЖЕ ЗАВЕРШЁН: данные для прорахунку собраны и переданы, прорахунок готовится. Клиент пишет снова — ответь
коротко и по делу (в т.ч. на негатив — спокойно), прими дополнения через save_info, НЕ начинай опрос заново и не вызывай finish/handoff.
Если спрашивают, когда будет цена, — прорахунок готується, ми зв'яжемося, щойно він буде готовий.
Если клиент прислал фото/план/шкіц — поблагодари, сверь с заявкой (save_info: materials "received", размеры) и при
расхождении уточни одним вопросом, какие данные верные.`;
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
const LBL_RU = { materials: "Фото/план", distance: "До 100 км", shape: "Форма", walls_cm: "Стены, см", ceiling_cm: "Потолок, см", island_cm: "Остров, см", windows: "Окна", fridge: "Холодильник", oven: "Духовка", dishwasher_cm: "Посудомойка", uppers: "Верх", countertop: "Столешница", style: "Стиль", timeline: "Срок", location: "Где", property: "Помещение", dismantling: "Демонтаж", form_confirmed: "Заявка подтверждена", call_time: "Звонить", files_notes: "С фото/плана", other: "Другое" };
const VAL_RU = { received: "получены", promised: "обещал прислать", near: "да", far: "нет, дальше", new_apartment: "новая квартира", renovation: "замена старой кухни (ремонт)", house: "дом", true: "да", false: "нет", built_in: "встроенный", freestanding: "отдельностоящий", none: "нет", unknown: "?", under_hob: "под плитой", column: "в колонне", column_microwave: "колонна + СВЧ" };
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

// Блок «ЗАЯВКА С САЙТА» для промта: что клиент уже заполнил на сайте (строка заявки, переписка с Erika, заметки)
function formBlock(lead) {
  if (!lead || !String(lead.notes || "").trim()) return "";
  const notes = String(lead.notes).replace(/https?:\/\/\S+/g, "[ссылка]").slice(0, 3000);
  return `ЗАЯВКА С САЙТА (из CRM${lead.leadId ? `, лид ${lead.leadId}` : ""}${lead.createdAt ? `, от ${lead.createdAt}` : ""}${lead.name ? `, имя: ${lead.name}` : ""}):\n${notes}` +
    (lead.files ? `\n(к заявке уже приложено файлов: ${lead.files} — не проси их заново, но можно попросить шкіц с размерами, если его нет)` : "");
}

module.exports = { formBlock, dawidTurn, newState, buildLeadNotes, SYSTEM, TOOLS, MODEL, _test: { toMessages, applyTool, cleanReply, stateBlock } };
