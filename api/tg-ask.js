// ─── DAWID · уточнения клиенту после просчёта: CRM → тот же Telegram-чат, где Dawid говорил с клиентом ───
// POST /api/tg-ask {leadId, questions:[…]} · Authorization: Bearer <токен входа в CRM>
// Автопросчёт (вкладка Дани) прочитал карточку, но остались вопросы или размеры не подтверждены → вместо того чтобы
// считать «как думает», Dawid сам спрашивает клиента: одно сообщение, не больше трёх вопросов, без цен.
// Ответ клиента приходит в api/tg.js: дописывается в карточку и запускает пересчёт.
// Предохранители (источник правды — состояние чата _dawid/tg/<chat>.json, поле ask):
//   • только лид Dawid с чатом Telegram, разговор уже завершён;  • клиент просил менеджера — не пишем;
//   • не больше 2 заходов на клиента, второй — не раньше чем через час после первого;  • пока на прошлые вопросы нет ответа — новых не шлём (дальше звонит менеджер);
//   • в тексте сообщения есть сумма, нет вопроса, он длиннее 900 знаков или пересказывает служебную заметку — не отправляем.
// Выключатель: переменная Vercel DAWID_ASK=0.

const { dawidTurn } = require("../lib/dawid-chat.js");
const tg = require("../lib/tg.js");
const sb = require("../lib/sb.js");

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_frwr6x08dbBL1tfFlkb9iw_-egAa2Cm";
const MAX_ROUNDS = 1, MAX_Q = 2, GAP_MS = 3600e3;
const PRICE = /\d[\d\s.,]*\s?(zł|zl|pln|грн|uah|eur|€|\$)/i;
const LEAK = /служебн|\bCRM\b/i;   // пересказ служебной заметки клиенту

// чат клиента: из карточки, иначе ищем по сохранённым разговорам бота
async function chatOf(lead) {
  if (lead.dwTg && lead.dwTg.chat) return String(lead.dwTg.chat);
  const names = await sb.listFiles("_dawid/tg/", 500);
  for (const n of names) {
    if (!/\.json$/.test(n)) continue;
    const st = await sb.loadJSON(`_dawid/tg/${n}`).catch(() => null);
    if (st && (st.leadId === lead.id || st.own === lead.id)) return String(st.chatId || n.replace(/\.json$/, ""));
  }
  return "";
}

// что можно спрашивать и как — отдельной функцией, чтобы проверять без сети
function plan(st, questions) {
  const qs = [...new Set((Array.isArray(questions) ? questions : []).map(q => String(q || "").replace(/\s+/g, " ").trim().slice(0, 900)).filter(Boolean))].slice(0, MAX_Q);
  if (!qs.length) return { skip: "NO_QUESTIONS" };
  if (!st) return { skip: "NO_CHAT_STATE" };
  const b = st.brain || {};
  if (b.handoff) return { skip: "HANDOFF" };          // клиент просил менеджера — Dawid больше не пишет
  if (!b.done) return { skip: "TALKING" };            // разговор ещё идёт — Dawid спросит сам по ходу
  const a = st.ask || {};
  if ((a.n || 0) >= MAX_ROUNDS) return { skip: "ROUNDS" };
  if (a.at && !a.answeredAt) return { skip: "NO_ANSWER" };   // прошлые вопросы без ответа — не дёргаем клиента второй раз
  if (a.at && Date.now() - a.at < GAP_MS) return { skip: "RECENT" };   // только что спрашивали — разговор ведёт сам Dawid в чате, второй заход не раньше чем через час
  return { qs, n: (a.n || 0) + 1 };
}

const note = qs => "(служебное сообщение от CRM, клиент этого не писал: просчёт сделан, но остались вопросы, без ответа на которые цена будет неточной. Задай их клиенту сейчас одним коротким сообщением.)\n" + qs.map((q, i) => `${i + 1}. ${q}`).join("\n");
// v6.2: подтверждение — Dawid пересказывает, как понял кухню, и спрашивает «всё так?» (одно сообщение, вместо списка вопросов)
const confirmQ = sum => `Подтвердить у клиента, правильно ли понята кухня: ${String(sum).slice(0, 700)}`;
const extraConfirm = (st) => `КАНАЛ: Telegram.
ПОДТВЕРЖДЕНИЕ ПОСЛЕ ПРОСЧЁТА: сейчас ты пишешь клиенту первым. Одно короткое сообщение на языке клиента: одна фраза, что готовишь прорахунок,
затем как ты понял кухню — 2–5 коротких пунктов своими словами (что на какой стене, слева направо; колонны; стойка и с какой стороны),
без кодов шкафов, без цен, без служебных слов. В конце один вопрос: всё так или что-то поправить? Опрос заново не начинай.
Цену, суммы, скидки и сроки не называй. Инструменты finish и handoff не вызывай.${st && st.phone ? "" : ""}`;
const extraFor = (st, qs) => `КАНАЛ: Telegram.
УТОЧНЕНИЕ ПОСЛЕ ПРОСЧЁТА: сейчас ты пишешь клиенту первым. Одно сообщение: одна фраза, что готовишь прорахунок и хочешь уточнить пару деталей,
затем вопросы списком — своими словами, на языке клиента, понятно без чертежа. Вопросов не больше ${qs.length}, от себя ничего не добавляй,
опрос заново не начинай. Цену, суммы, скидки и сроки не называй. Инструменты finish и handoff не вызывай.${st.phone ? `\nТелефон клиента уже есть: ${st.phone}.` : ""}`;

async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (process.env.DAWID_ASK === "0") return res.status(200).json({ ok: false, skipped: "OFF" });
  const tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok === SB_KEY) return res.status(401).json({ error: "AUTH", message: "Нужен вход в CRM" });
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${tok}` } });
    if (!u.ok) return res.status(401).json({ error: "AUTH", message: "Сессия CRM недействительна — войдите заново" });
  } catch (e) { return res.status(502).json({ error: "AUTH_NET", message: "Не удалось проверить вход" }); }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: "NO_KEY", message: "В Vercel не задан ANTHROPIC_API_KEY" });

  let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  try {
    let lead = await sb.getLead(body.leadId);
    if (!lead) return res.status(404).json({ error: "LEAD", message: "Лид не найден" });
    // копия лида в общем потоке (передан менеджеру): чат Telegram — у исходного лида Dawid
    if (!lead.dwl && !(lead.dwTg && lead.dwTg.chat) && lead.dwFrom) { const o = await sb.getLead(lead.dwFrom); if (o) lead = o; }
    if (!lead.dwl && !(lead.dwTg && lead.dwTg.chat)) return res.status(200).json({ ok: false, skipped: "NOT_DAWID" });
    const chat = await chatOf(lead);
    if (!chat) return res.status(200).json({ ok: false, skipped: "NO_CHAT" });
    const path = `_dawid/tg/${chat}.json`; const st = await sb.loadJSON(path).catch(() => null);
    const isConfirm = !!(body.confirm && String(body.confirm).trim());
    const p = plan(st, isConfirm ? [confirmQ(body.confirm)] : body.questions);
    if (p.skip) return res.status(200).json({ ok: false, skipped: p.skip });

    const r = await dawidTurn({ key, history: (st.history || []).slice(-40), message: { text: note(p.qs) }, state: st.brain, extra: isConfirm ? extraConfirm(st) : extraFor(st, p.qs), followup: true, timeoutMs: 45000 });
    const text = String(r.reply || "").replace(/\*(.+?)\*/g, "$1").trim();
    if (!text) return res.status(502).json({ error: "EMPTY", message: "Dawid не составил сообщение" });
    if (PRICE.test(text)) return res.status(502).json({ error: "PRICE", message: "В сообщении клиенту оказалась сумма — не отправлено" });
    if (text.length > 900 || !text.includes("?") || LEAK.test(text)) return res.status(502).json({ error: "FORMAT", message: "Сообщение клиенту не похоже на короткие вопросы — не отправлено" });

    await tg.api("sendMessage", { chat_id: chat, text, reply_markup: tg.noKb });
    const now = Date.now();
    st.brain = { ...r.state, done: true, handoff: false };   // уточнение не открывает разговор заново
    st.history = [...(st.history || []), { role: "dawid", text }];
    st.ask = { at: now, n: p.n, q: p.qs, answeredAt: null };
    await sb.saveJSON(path, st);
    // в карточку: что спросили (менеджер видит в заметках и истории) + отметка для CRM
    try {
      await sb.appendLead(lead.id, `— Telegram, Dawid уточняет после просчёта —\nDawid: ${text}`, [], `🤖 Dawid спросил клиента в Telegram (${p.n}-й раз): ${p.qs.join(" · ")}`.slice(0, 600));
      await sb.setLeadAsk(lead.id, { at: now, n: p.n, q: p.qs, answeredAt: null, escalatedAt: null });
    } catch (e) { return res.status(200).json({ ok: true, sent: true, n: p.n, text, warn: "Сообщение ушло, но в карточку не записалось: " + String(e.message || e).slice(0, 200) }); }
    return res.status(200).json({ ok: true, sent: true, n: p.n, text });
  } catch (e) {
    return res.status(502).json({ error: e.code || "SEND", message: String(e.message || e).slice(0, 300) });
  }
}

module.exports = handler;
module.exports._test = { plan, note, extraFor, extraConfirm, confirmQ, PRICE, LEAK };
