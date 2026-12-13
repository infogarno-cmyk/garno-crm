// 🤖 Бот монтажей GARNO — этап 1.
// Одна группа Telegram с темами («GARNO · Монтажи»), одна тема на заказ.
// Данные бота — в таблицах mb_* (проект GarnoCRM). Блоки garnocrm только читаются (mb_order, mb_staff).
//
// Секреты: MB_BOT_TOKEN (токен из @BotFather, вводит владелец). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY — штатные.
// Вход:
//   POST от Telegram (вебхук) — заголовок X-Telegram-Bot-Api-Secret-Token = mb_settings.webhook_secret
//   POST ?setup=1  с x-setup = тот же секрет — ставит вебхук на эту функцию
//   POST ?cron=1   с x-setup — напоминания накануне выезда, повтор упоминаний по «❌ нет»
//
// Команды:
//   личка:  /start — привязать себя к сотруднику CRM (кнопки), /help — видео + обучение
//   группа: /setup — подключить группу, закрепить меню, создать тему «🔧 Доделки»; /menu — меню; /zakaz 291 — тема вручную
// Авто (каждые 5 мин, ?cron=1): доплата зафиксирована в CRM → тема заказа с карточкой из раздела «Монтаж»;
//   карточка обновляется из CRM; сборщики из календаря монтажа CRM → упоминание и закреп выезда.
//   тема:   /karta — шаблон карточки; PDF — версии «ФИНАЛ vN»
import { createClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
type V = Record<string, any>;
const TOKEN = Deno.env.get("MB_BOT_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TZ = "Europe/Warsaw";
const DEMO_URL = "https://garno-crm.vercel.app/montage-bot-demo.mp4";
const MANAGERS = [["Oleh", "Олег", "owner"], ["Dmytro", "Dmytro", "manager"], ["Danya", "Даня", "manager"], ["Taras", "Taras", "manager"], ["Mateusz", "Mateusz", "manager"], ["Team", "Менеджеры GARNO", "owner"]];
const CHECK = [["korp", "Корпуса"], ["fas", "Фасады"], ["furn", "Фурнитура"], ["ruch", "Ручки"], ["cargo", "Карго"], ["blat", "Столешница"]];
const CARD_KEYS: [string, string, RegExp, string][] = [
  ["sostav", "Состав", /^(состав|что)/i, "🧩"], ["adres", "Адрес", /^адрес/i, "📍"], ["etazh", "Этаж / лифт", /^(этаж|лифт)/i, "🏢"],
  ["vremya", "Клиент ждёт", /^(время|клиент ждёт|ждёт)/i, "🕘"], ["zabrat", "Забрать у клиента", /^(забрать|деньги|сумма)/i, "💶"],
  ["gde", "Где лежит", /^где/i, "📦"], ["vzyat", "Взять с собой", /^взять/i, "🧰"], ["srok", "Сборка в цеху до", /^(срок|сдать|сборка)/i, "⏳"],
];
const LINE = "━━━━━━━━━━━━━━";
// Раздел «Монтаж» заказа в CRM → поля карточки. Обязательные — те же, что CRM подсвечивает красным.
const CRM_MAP: [string, string][] = [["adres", "mAddr"], ["etazh", "mFloor"], ["vremya", "mWait"], ["zabrat", "mCash"], ["sostav", "mWhat"], ["gde", "mWhere"], ["vzyat", "mTake"]];
const REQ: [string, string][] = [["adres", "Адрес объекта"], ["etazh", "Этаж / лифт / парковка"], ["vremya", "Клиент ждёт (время)"], ["phone", "Телефон на объекте"], ["zabrat", "Забрать у клиента"], ["sostav", "Состав заказа"], ["gde", "Где лежит"]];
const dot = (iso?: string) => iso ? iso.split("-").reverse().join(".") : undefined;

// ── Telegram ──
// Без токена — «сухой» режим для проверки: ответы Telegram имитируются, вызовы пишутся в mb_events (kind tg_dry).
let dryId = 1000;
async function tg(method: string, body: V): Promise<V> {
  if (!TOKEN) { await db.from("mb_events").insert({ kind: "tg_dry", data: { method, body } });
    return { ok: true, result: { message_id: ++dryId, message_thread_id: ++dryId, username: "dry" } }; }
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) console.error(method, j.description ?? r.status);
  return j;
}
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const send = (chat: number, topic: number | null, text: string, kb?: V[][], extra: V = {}) =>
  tg("sendMessage", { chat_id: chat, ...(topic ? { message_thread_id: topic } : {}), text, parse_mode: "HTML", disable_web_page_preview: true, ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}), ...extra });
const edit = (chat: number, mid: number, text: string, kb?: V[][]) =>
  tg("editMessageText", { chat_id: chat, message_id: mid, text, parse_mode: "HTML", disable_web_page_preview: true, ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}) });
const btn = (text: string, data: string) => ({ text, callback_data: data.slice(0, 64) });

// ── люди ──
async function person(id: number): Promise<V | null> { const { data } = await db.from("mb_people").select("*").eq("tg_id", id).maybeSingle(); return data; }
const mention = (p: V) => `<a href="tg://user?id=${p.tg_id}">${esc(p.name.split(" ")[0])}</a>`;
async function peopleByEmp(ids: string[]): Promise<V[]> { if (!ids.length) return []; const { data } = await db.from("mb_people").select("*").in("emp_id", ids); return data ?? []; }
async function managersOf(order: V): Promise<V[]> {
  const mgr = order.card?.mgr; const { data } = await db.from("mb_people").select("*").in("role", ["manager", "owner"]);
  const L = data ?? []; const m = L.filter((p) => p.emp_id === mgr); return m.length ? m : L.filter((p) => p.role === "owner");
}
const mgTag = (L: V[]) => (L.length ? L.map(mention).join(", ") : "Менеджер");
const isMgr = (p: V | null) => !!p && (p.role === "manager" || p.role === "owner");
async function staffNames(): Promise<Record<string, string>> {
  const { data } = await db.rpc("mb_staff"); const m: Record<string, string> = {}; (data ?? []).forEach((e: V) => m[e.id] = e.name);
  MANAGERS.forEach(([id, n]) => m[id] = n); return m;
}

// ── даты ──
const dfmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const today = () => dfmt.format(new Date());
const addD = (iso: string, k: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const dLabel = (iso: string) => { const d = new Date(iso + "T12:00:00Z"); return `${WD[d.getUTCDay()]} ${iso.slice(8, 10)}.${iso.slice(5, 7)}`; };
// Время монтажа: старт = первая дата + время из плана (по Варшаве)
function wawToUtc(date: string, hm: string): number {
  const guess = Date.parse(`${date}T${hm || "08:00"}:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const wall = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  return guess - (wall - guess);
}
const fmtDur = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)); const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60; return d ? `${d} д ${h} ч` : h ? `${h} ч ${mm} мин` : `${mm} мин`; };
function workLine(o: V): string {
  const t = o.trip ?? {}; const d0 = (t.dates?.length ? t.dates : [t.date])[0]; if (!d0) return "";
  const start = wawToUtc(d0, t.time || "08:00"); const startL = `${dLabel(d0)} ${t.time || "08:00"}`;
  if (t.doneAt) return `⏱ Монтаж занял: <b>${fmtDur(Date.parse(t.doneAt) - start)}</b> (старт ${startL})`;
  if (Date.now() < start) return `⏳ Старт: ${startL} · через ${fmtDur(start - Date.now())}`;
  return `⏱ В работе: <b>${fmtDur(Date.now() - start)}</b> (старт ${startL})`;
}
const nowHM = () => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date());

// ── заказ ──
async function getOrder(num: string): Promise<V | null> { const { data } = await db.from("mb_orders").select("*").eq("num", num).maybeSingle(); return data; }
async function saveOrder(num: string, patch: V) { await db.from("mb_orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("num", num); }
async function log(num: string | null, tg_id: number | null, kind: string, data: V = {}) { await db.from("mb_events").insert({ num, tg_id, kind, data }); }
function mergeCard(prev: V, crm: V | null): V {
  const c: V = { ...(prev ?? {}) }; if (!crm) return c; const f = crm.f ?? {};
  const put = (k: string, v: unknown) => { const s = String(v ?? "").trim(); if (s) c[k] = s; };
  put("client", crm.client); put("phone", f.mPhone || crm.phone); put("mgr", crm.mgr);
  CRM_MAP.forEach(([k, fk]) => put(k, f[fk]));
  put("srok", dot(f.assemblyPlan)); put("montage", dot(f.montagePlan));
  return c;
}
const missingOf = (card: V) => REQ.filter(([k]) => !String(card?.[k] ?? "").trim()).map(([, l]) => l);
async function getGroup(): Promise<V | null> { const { data } = await db.from("mb_settings").select("value").eq("key", "group").maybeSingle(); return data?.value ?? null; }

function cardText(o: V): string {
  const c = o.card ?? {};
  const rows = CARD_KEYS.filter(([k]) => c[k]).map(([k, l, , ic]) => `${ic} <b>${l}:</b> ${esc(c[k])}`);
  return `📌 <b>Заказ №${esc(o.num)}${c.client ? " · " + esc(c.client) : ""}</b>\n${LINE}\n` +
    (c.phone ? `📞 ${esc(c.phone)}\n` : "") + (c.mgr ? `👤 Менеджер: ${esc(c.mgr)}\n` : "") + (c.montage ? `🗓 Монтаж по плану: ${esc(c.montage)}\n` : "") +
    (rows.length ? "\n" + rows.join("\n") : "\n✏️ <i>Карточка пока пустая — менеджер заполняет раздел «Монтаж» в CRM, и она обновится сама.</i>");
}
const ST: Record<string, string> = { "": "⬜", ok: "✅", no: "❌" };
function checkMsg(o: V): [string, V[][]] {
  const ch = o.checks ?? {}; const all = CHECK.every(([k]) => ch[k] === "ok" || ch[k] === "na");
  const ready = all && o.photo_ok;
  const missing = CHECK.filter(([k]) => ch[k] === "no").map(([, l]) => l);
  const text = `🛠 <b>Сборка в цеху · №${esc(o.num)}</b>\n${LINE}\nОтмечай по готовности — каждое нажатие меняет статус:\n⬜ не проверено → ✅ готово → ❌ нет` +
    (missing.length ? `\n\n❌ <b>Не хватает:</b> ${missing.join(", ")}` : "") +
    (o.state === "shop" ? (ready ? "\n\n🟢 Всё готово — менеджер может отправлять на выезд" : all ? "\n\n📷 Всё отмечено — осталось фото упаковки" : "") : "\n\n🚚 <b>Передан на выезд</b>");
  const rows: V[][] = [];
  for (let i = 0; i < CHECK.length; i += 2) rows.push(CHECK.slice(i, i + 2).map(([k, l]) => btn(`${ST[ch[k] ?? ""] ?? "⬜"} ${l}`, `ck:${o.num}:${k}`)));
  rows.push([btn(o.photo_ok ? "✅ Фото упаковки есть" : "📷 Фото упаковки", `pk:${o.num}`)]);
  const left = CHECK.filter(([k]) => ch[k] !== "ok" && ch[k] !== "na").map(([, l]) => l);
  if (o.state === "shop") rows.push([btn(ready ? "🚚 Готов к выезду" : left.length ? `🔒 Не отмечено: ${left.slice(0, 3).join(", ")}${left.length > 3 ? "…" : ""}` : "🔒 Осталось: 📷 фото упаковки", `rd:${o.num}`)]);
  rows.push([btn("🆘 Поделиться проблемой", `pb:${o.num}`)]);
  return [text, rows];
}
const cardKb = (o: V): V[][] => [[btn("✏️ Дополнить карточку", `kt:${o.num}`)]];
const KARTA = "✏️ <b>Изменение карточки</b>\n\nОтветь на это сообщение — впиши только то, что меняешь, каждое поле с новой строки:\n\n<code>состав: кухня + шкаф\nадрес: Tytoniowa 20/16, Warszawa\nэтаж: 4, лифт есть\nвремя: с 9:00\nзабрать: 1420 zł (доставка 700 + техника 720)\nгде лежит: ручки — салон, карго — склад\nвзять: силикон, заглушки\nсдать до: 17.12</code>";
const NEWZ = "➕ Новый заказ\n\nОтветь на это сообщение номером заказа (город — по желанию):\n<code>291 Варшава</code>";
const topicLink = (o: V) => `https://t.me/c/${String(o.chat_id).replace(/^-100/, "")}/${o.topic_id}`;
const STATE: Record<string, string> = { shop: "🛠 в цеху", ready: "🚚 ждёт выезда", trip: "📅 выезд назначен", done: "🔧 доделки" };
async function ordersList(me: V, mine: boolean): Promise<string> {
  const { data } = await db.from("mb_orders").select("*").neq("state", "closed").order("updated_at", { ascending: false }).limit(40);
  let L = data ?? []; if (mine) L = L.filter((o) => (o.trip?.crew ?? []).includes(me.emp_id) && o.state !== "shop");
  L.sort((x, y) => String(x.trip?.date ?? "9").localeCompare(String(y.trip?.date ?? "9")));
  if (!L.length) return mine ? "📋 <b>Мои выезды</b>\n\nПока выездов нет 🙌\nКогда тебя назначат — бот отметит тебя в теме заказа." : "🗂 <b>Активные заказы</b>\n\nСейчас активных заказов нет.";
  return (mine ? "📋 <b>Мои выезды</b>\n" : `🗂 <b>Активные заказы</b> · ${L.length}\n`) + L.map((o) =>
    `\n🔹 <a href="${topicLink(o)}">№${esc(o.num)} ${esc(o.card?.client ?? "")}</a>\n      ${STATE[o.state] ?? o.state}` +
    (o.trip?.date ? ` · ${dLabel(o.trip.date)}, ${esc(o.trip.time ?? "")}` : "") + (o.card?.adres ? `\n      📍 ${esc(o.card.adres)}` : "")).join("\n");
}
const PM = { keyboard: [[{ text: "📋 Мои выезды" }, { text: "📝 Мои задания" }], [{ text: "🗂 Активные заказы" }, { text: "🛠 Правки" }], [{ text: "📖 Обучение" }, { text: "👤 Кто я" }]], resize_keyboard: true, is_persistent: true };
// Менеджеру в личке — ещё работа с заказами: всё приватно, в общем чате никто не видит
const PMM = { keyboard: [[{ text: "📥 Заказы из CRM" }, { text: "⚠️ Проблемы" }], [{ text: "📝 Задание сборщику" }, { text: "🗂 Активные заказы" }], [{ text: "🛠 Правки" }, { text: "📖 Обучение" }, { text: "👤 Кто я" }]], resize_keyboard: true, is_persistent: true, input_field_placeholder: "Номер заказа → тема, например 291" };
// Постоянные кнопки внизу в каждой теме заказа (у Telegram клавиатура — своя для каждой темы). Нажатие удаляется, бот делает действие.
const TK_PROB = "🆘 Поделиться проблемой", TK_FIX = "🔧 Доделка";
const TK = { keyboard: [[{ text: TK_PROB }, { text: TK_FIX }]], resize_keyboard: true, is_persistent: true, input_field_placeholder: "Сообщение по заказу" };
async function sendTK(o: V) {
  const r = await send(o.chat_id, o.topic_id, "⌨️ Кнопки заказа — внизу экрана: 🆘 проблема · 🔧 доделка", undefined, { reply_markup: TK, disable_notification: true });
  if (r.ok) { o.msgs = { ...o.msgs, tk: r.result.message_id }; await saveOrder(o.num, { msgs: o.msgs }); }
}
async function startProblem(o: V, me: V, uid: number) {
  const { data: pr } = await db.from("mb_problems").insert({ num: o.num, by_tg: uid, status: "draft" }).select().single(); if (!pr) return;
  const r = await send(o.chat_id, o.topic_id, `🆘 ${mention(me)}, опиши коротко, что случилось.\nНапример: <i>отбит плинтус</i>`, undefined, { reply_markup: { force_reply: true, input_field_placeholder: "Что случилось?" } });
  await db.from("mb_problems").update({ msg_ids: r.ok ? [r.result.message_id] : [] }).eq("id", pr.id);
  await db.from("mb_pending").upsert({ tg_id: uid, num: o.num, kind: "prob_t", data: { pid: pr.id, mids: r.ok ? [r.result.message_id] : [] }, at: new Date().toISOString() });
}
async function startMiss(o: V, me: V, uid: number) {
  const r = await send(o.chat_id, o.topic_id, `🔧 ${mention(me)}, что нужно доделать или чего не хватает?\nНапиши текстом или пришли фото 📷`);
  await db.from("mb_pending").upsert({ tg_id: uid, num: o.num, kind: "miss", data: { mids: r.ok ? [r.result.message_id] : [] }, at: new Date().toISOString() });
}
const pmOf = (p: V | null) => (isMgr(p) ? PMM : PM);
const dm = (uid: number, text: string, kb?: V[][], extra: V = {}) => send(uid, null, text, kb, extra);
const MENU_TEXT = "🎛 <b>Меню монтажей</b>\n\n🤖 Темы заказов создаются сами, когда в CRM зафиксирована доплата.\n💬 Этот чат — для общения команды.\n\n🔒 Кнопки ниже отвечают <b>в личке бота</b> — в общем чате никто не видит:\n📥 <b>Заказы из CRM</b> — создать тему для заказа\n🗂 <b>Активные заказы</b> — что сейчас в работе\n📖 <b>Обучение</b> — как пользоваться ботом\n\n✍️ В личке бота можно просто вписать номер заказа — тема создастся здесь.";
// Нижняя клавиатура в группе. Нажатие сразу удаляется из общего чата, ответ приходит нажавшему в личку бота —
// остальные участники ничего не видят (в группах Telegram нет сообщений «только для одного», поэтому так).
const GM_TEXTS = ["📥 Заказы из CRM", "➕ Новый заказ", "🗂 Активные заказы", "📖 Обучение"];
const GM = { keyboard: [[{ text: "📥 Заказы из CRM" }, { text: "➕ Новый заказ" }], [{ text: "🗂 Активные заказы" }, { text: "📖 Обучение" }]], resize_keyboard: true, is_persistent: true };
// Группа — только темы заказов. Нижних кнопок нет; в закрепе — ссылка на личку бота, вся работа с ботом там.
const GROUP_INFO = "📁 <b>Группа — для тем заказов и общения команды.</b>\nОдин заказ = одна тема: карточка, чек-лист, монтаж, доделки.\n\n🤖 <b>Работа с ботом — в личке бота</b>: создать тему по номеру, заказы из CRM, мои выезды, обучение. Там тебя никто не видит 👇";
async function sendGM(chat: number, _topic: number | null = null) {
  const bu = await tg("getMe", {}); const link = `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=menu`;
  await tg("unpinAllGeneralForumTopicMessages", { chat_id: chat });
  await send(chat, null, "⌨️ Кнопки бота убраны из группы — теперь они в личке бота.", undefined, { reply_markup: { remove_keyboard: true } });
  const r = await send(chat, null, GROUP_INFO, [[{ text: "🤖 Открыть бота", url: link }]]);
  if (r.ok) await tg("pinChatMessage", { chat_id: chat, message_id: r.result.message_id, disable_notification: true });
  return r;
}
void GM;
const groupMenu = (): V[][] => [[btn("📥 Заказы из CRM", "cl:0"), btn("🗂 Активные заказы", "lo")], [btn("📖 Обучение", "gh")]];
// Заказы CRM без темы: бот предлагает создать тему по кнопке
const PAGE = 8;
async function crmListMsg(page: number): Promise<[string, V[][]]> {
  const { data } = await db.rpc("mb_crm_open"); const L = (data ?? []) as V[];
  if (!L.length) return ["📥 <b>Заказы из CRM</b>\n\n🎉 У всех активных заказов уже есть темы.\n\n✍️ Нужна тема для другого заказа — впиши его номер сюда, например <code>291</code>", []];
  const pages = Math.ceil(L.length / PAGE); const p = Math.max(0, Math.min(page, pages - 1));
  const rows: V[][] = L.slice(p * PAGE, p * PAGE + PAGE).map((o) =>
    [btn(`${o.paid ? "💳" : o.montage ? "🗓" : "📄"} №${o.num} ${String(o.client ?? "").trim().slice(0, 22)}${o.montage ? " · " + dot(o.montage)!.slice(0, 5) : ""}`, `mk:${o.num}:${p}`)]);
  const nav: V[] = [];
  if (p > 0) nav.push(btn("◀️", `cl:${p - 1}:e`));
  nav.push(btn(`${p + 1} / ${pages}`, `cl:${p}:e`));
  if (p < pages - 1) nav.push(btn("▶️", `cl:${p + 1}:e`));
  rows.push(nav);
  return [`📥 <b>Заказы из CRM без темы</b> · ${L.length}\n\nНажми на заказ — бот создаст тему с карточкой из CRM 👇\n\n💳 доплата получена · 🗓 есть дата монтажа · 📄 без даты\n<i>Сверху — ближайшие монтажи</i>\n\n✍️ <b>Или просто впиши номер заказа сюда</b> — например <code>291</code>`, rows];
}
async function refreshCheck(o: V) { if (!o.msgs?.check) return; const [t, kb] = checkMsg(o); await edit(o.chat_id, o.msgs.check, t, kb); }
async function refreshCard(o: V) { if (!o.msgs?.card) return; await edit(o.chat_id, o.msgs.card, cardText(o), cardKb(o)); }

function tripText(o: V, crewP: V[], names: Record<string, string>): string {
  const t = o.trip ?? {}, c = o.card ?? {};
  const who = (t.crew ?? []).map((e: string) => { const p = crewP.find((x) => x.emp_id === e); return p ? mention(p) : esc(names[e] ?? e); }).join(", ");
  const st = t.log ?? {};
  const prog = [st.go ? `🚗 Выехали — ${st.go}` : "", st.at ? `📍 На месте — ${st.at}` : "", o.money_got != null ? `💶 Получено — ${o.money_got} zł` : "", st.done ? `✅ Монтаж готов — ${st.done}` : ""].filter(Boolean);
  const days = (t.dates?.length ? t.dates : [t.date]).filter(Boolean).map(dLabel).join(", ");
  return `🚚 <b>Монтаж №${esc(o.num)}</b>\n📅 <b>${days}${t.time ? " · " + esc(t.time) : ""}</b>\n${LINE}\n` +
    (c.adres ? `📍 ${esc(c.adres)} · <a href="https://maps.google.com/?q=${encodeURIComponent(c.adres)}">открыть карту</a>\n` : "📍 <i>адрес не заполнен</i>\n") +
    (c.etazh ? `🏢 ${esc(c.etazh)}\n` : "") + (c.vremya ? `🕘 Клиент ждёт: ${esc(c.vremya)}\n` : "") +
    `👷 Бригада: ${who || "—"}\n` + (workLine(o) ? workLine(o) + "\n" : "") + (c.zabrat ? `💶 <b>Забрать: ${esc(c.zabrat)}</b>\n` : "") + (c.vzyat ? `🧰 Взять: ${esc(c.vzyat)}\n` : "") +
    (prog.length ? `\n<b>Ход работ</b>\n${prog.join("\n")}` : "\n👇 Отмечайте кнопками по ходу работы");
}
function tripKb(o: V): V[][] {
  const st = o.trip?.log ?? {}; if (st.done) return [[btn("🔧 Доделка", `ms:${o.num}`), btn("🆘 Проблема", `pb:${o.num}`)]];
  return [[btn(st.go ? `✅ Выехали ${st.go}` : "🚗 Выехали", `go:${o.num}`), btn(st.at ? `✅ На месте ${st.at}` : "📍 На месте", `at:${o.num}`)],
    [btn("🔧 Доделка", `ms:${o.num}`), btn(o.money_got != null ? `✅ ${o.money_got} zł` : "💶 Деньги получил", `mn:${o.num}`)],
    [btn("🏁 Монтаж готов", `dn:${o.num}`), btn("🆘 Проблема", `pb:${o.num}`)]];
}
async function refreshTrip(o: V) {
  if (!o.msgs?.trip) return; const crewP = await peopleByEmp(o.trip?.crew ?? []); const names = await staffNames();
  await edit(o.chat_id, o.msgs.trip, tripText(o, crewP, names), tripKb(o));
}
function draftKb(o: V, names: Record<string, string>, crewIds: string[]): [string, V[][]] {
  const d = o.draft ?? {}; const t0 = today(); const rows: V[][] = [];
  const days = Array.from({ length: 8 }, (_, i) => addD(t0, i + 1)).filter((x) => new Date(x + "T12:00:00Z").getUTCDay() !== 0).slice(0, 6);
  rows.push(days.slice(0, 3).map((x) => btn((d.date === x ? "🔘 " : "") + dLabel(x), `td:${o.num}:${x.replace(/-/g, "")}`)));
  rows.push(days.slice(3).map((x) => btn((d.date === x ? "🔘 " : "") + dLabel(x), `td:${o.num}:${x.replace(/-/g, "")}`)));
  rows.push(["08:00", "09:00", "10:00", "12:00"].map((x) => btn((d.time === x ? "🔘 " : "") + x, `tt:${o.num}:${x.replace(":", "")}`)));
  for (let i = 0; i < crewIds.length; i += 3) rows.push(crewIds.slice(i, i + 3).map((e) => btn(((d.crew ?? []).includes(e) ? "✅ " : "👷 ") + (names[e] ?? e), `tc:${o.num}:${e}`)));
  const full = d.date && d.time && (d.crew ?? []).length;
  rows.push([btn(full ? "📣 Назначить выезд" : "⏳ Выбери дату, время и бригаду", `ts:${o.num}`)]);
  const text = `🗓 <b>Назначаем выезд №${esc(o.num)}</b>\n${LINE}\n` +
    `1️⃣ Дата: ${d.date ? `<b>${dLabel(d.date)}</b>` : "—"}\n2️⃣ Время: ${d.time ? `<b>${d.time}</b>` : "—"}\n` +
    `3️⃣ Бригада: ${(d.crew ?? []).map((e: string) => `<b>${esc(names[e] ?? e)}</b>`).join(", ") || "—"}\n\n` +
    (full ? "Всё выбрано 👍 Жми «📣 Назначить выезд»" : "Выбери кнопками ниже 👇");
  return [text, rows];
}
async function fixesMsg(o: V): Promise<[string, V[][]]> {
  const { data } = await db.from("mb_fixes").select("*").eq("num", o.num).order("id"); const L = data ?? [];
  const open = L.filter((f) => !f.done).length;
  const text = `🔧 <b>Доделки №${esc(o.num)}</b>\n${LINE}\n` + (L.length ? L.map((f) => `${f.done ? "✅" : "⬜"} ${esc(f.text)}`).join("\n") : "Доделок нет") +
    (open ? "\n\n👇 Сделали — нажми на доделку" : "\n\n🎉 Все доделки закрыты");
  return [text, L.filter((f) => !f.done).map((f) => [btn(`✅ ${f.text.slice(0, 40)}`, `fx:${f.id}`)])];
}
async function refreshFixes(o: V) {
  const [t, kb] = await fixesMsg(o);
  if (o.msgs?.fix) await edit(o.chat_id, o.msgs.fix, t, kb);
  else { const r = await send(o.chat_id, o.topic_id, t, kb); if (r.ok) { o.msgs = { ...o.msgs, fix: r.result.message_id }; await saveOrder(o.num, { msgs: o.msgs }); await tg("pinChatMessage", { chat_id: o.chat_id, message_id: r.result.message_id, disable_notification: true }); } }
}
// ── Проблемы: сборщик описывает и кидает фото/видео/кружки; после «Закончить» всё уходит в «Проблемы», а сообщения из темы удаляются
const PST: Record<string, string> = { open: "🔴", done: "✅", rejected: "❌", postponed: "⏸" };
const PSTN: Record<string, string> = { open: "открыта", done: "решена", rejected: "отклонена", postponed: "отложена" };
function itemOf(m: V): V | null {
  const cap = m.caption ?? null;
  if (m.photo) return { t: "photo", v: m.photo[m.photo.length - 1].file_id, cap };
  if (m.video) return { t: "video", v: m.video.file_id, cap };
  if (m.video_note) return { t: "video_note", v: m.video_note.file_id };
  if (m.voice) return { t: "voice", v: m.voice.file_id, cap };
  if (m.audio) return { t: "audio", v: m.audio.file_id, cap };
  if (m.document) return { t: "document", v: m.document.file_id, cap };
  if (m.text) return { t: "text", v: m.text };
  return null;
}
async function sendItem(chat: number, it: V) {
  if (it.t === "text") return send(chat, null, `💬 ${esc(it.v)}`);
  const key = it.t === "video_note" ? "video_note" : it.t; const method = "send" + it.t.split("_").map((x: string) => x[0].toUpperCase() + x.slice(1)).join("");
  return tg(method, { chat_id: chat, [key]: it.v, ...(it.cap ? { caption: it.cap } : {}) });
}
async function probsMsg(o: V): Promise<string> {
  const { data } = await db.from("mb_problems").select("*").eq("num", o.num).neq("status", "draft").order("id"); const L = data ?? [];
  return `⚠️ <b>Проблемы №${esc(o.num)}</b>\n${LINE}\n` + (L.length ? L.map((p) => `${PST[p.status] ?? "🔴"} ${esc(p.title)} <i>· ${(p.items ?? []).length} влож.</i>`).join("\n") : "Проблем нет") +
    "\n\n<i>Решают менеджеры в личке бота → «⚠️ Проблемы»</i>";
}
async function refreshProbs(o: V) {
  const t = await probsMsg(o);
  if (o.msgs?.prob) { const r = await edit(o.chat_id, o.msgs.prob, t); if (r.ok || /not modified/.test(r.description ?? "")) return; }
  const r = await send(o.chat_id, o.topic_id, t, undefined, { disable_notification: true });
  if (r.ok) { o.msgs = { ...o.msgs, prob: r.result.message_id }; await saveOrder(o.num, { msgs: o.msgs }); await tg("pinChatMessage", { chat_id: o.chat_id, message_id: r.result.message_id, disable_notification: true }); }
}
const probKb = (p: V): V[][] => [[btn("✅ Решено", `ps:${p.id}:done`), btn("❌ Отклонить", `ps:${p.id}:rejected`)], [btn("⏸ Отложить", `ps:${p.id}:postponed`), btn("⏰ Напомнить", `pr:${p.id}`)], [btn("👁 Показать фото/видео", `pv:${p.id}`)]];
const probCard = (p: V, by = "") => `⚠️ <b>№${esc(p.num)} · ${esc(p.title)}</b>\n${PST[p.status] ?? "🔴"} ${PSTN[p.status] ?? p.status}${by ? " · " + esc(by) : ""} · ${(p.items ?? []).length} влож.` + (p.remind_at ? `\n⏰ Напомню: ${new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(p.remind_at))}` : "");
async function probOrdersMsg(): Promise<[string, V[][]]> {
  const { data } = await db.from("mb_problems").select("num, status").in("status", ["open", "postponed"]); const cnt: Record<string, number> = {};
  (data ?? []).forEach((p: V) => cnt[p.num] = (cnt[p.num] ?? 0) + 1);
  const nums = Object.keys(cnt); if (!nums.length) return ["⚠️ <b>Проблемы на заказах</b>\n\n🎉 Открытых проблем нет.", []];
  const { data: os } = await db.from("mb_orders").select("num, card").in("num", nums);
  return ["⚠️ <b>Проблемы на заказах</b>\n\nВыбери заказ 👇", nums.map((n) => [btn(`№${n} ${String((os ?? []).find((x: V) => x.num === n)?.card?.client ?? "").slice(0, 20)} · ${cnt[n]}`, `po:${n}`)])];
}
// Тема «🔧 Доделки» в группе: все доделки по заказам для менеджеров. ✅ — сообщение удаляется.
async function fixHub(): Promise<V | null> {
  const g = await getGroup(); if (!g) return null;
  const { data: s } = await db.from("mb_settings").select("value").eq("key", "fixes_topic").maybeSingle();
  if (s?.value?.chat_id === g.chat_id) return s?.value ?? null;
  const t = await tg("createForumTopic", { chat_id: g.chat_id, name: "🔧 Доделки", icon_color: 0xFF93B2 }); if (!t.ok) return null;
  const hub = { chat_id: g.chat_id, topic_id: t.result.message_thread_id };
  await db.from("mb_settings").upsert({ key: "fixes_topic", value: hub });
  const m = await send(hub.chat_id, hub.topic_id, "🔧 <b>Доделки</b>\n\nСюда бот присылает все доделки по заказам — с номером заказа и датой монтажа.\n\n✅ Доделку закрыли — нажми «Сделано», и она исчезнет из списка.");
  if (m.ok) await tg("pinChatMessage", { chat_id: hub.chat_id, message_id: m.result.message_id, disable_notification: true });
  return hub;
}
async function postFix(o: V, f: V, by: V | null) {
  const hub = await fixHub(); if (!hub) return;
  const mg = await managersOf(o); const t = o.trip ?? {};
  const days = (t.dates?.length ? t.dates : [t.date]).filter(Boolean).map(dLabel).join(", ") || o.card?.montage || "—";
  const cap = `🔧 <b>№${esc(o.num)}${o.card?.client ? " · " + esc(o.card.client) : ""}</b>\n📅 Монтаж: ${days}\n${LINE}\n📝 ${esc(f.text)}\n👷 ${esc(by?.name ?? "бригада")}\n\n` +
    `${mgTag(mg)} — кто везёт и когда? · <a href="${topicLink(o)}">тема заказа</a>`;
  const kb = { inline_keyboard: [[btn("✅ Сделано", `fx:${f.id}`)]] };
  const r = f.photo ? await tg("sendPhoto", { chat_id: hub.chat_id, message_thread_id: hub.topic_id, photo: f.photo, caption: cap, parse_mode: "HTML", reply_markup: kb })
    : await send(hub.chat_id, hub.topic_id, cap, kb.inline_keyboard);
  if (r.ok) await db.from("mb_fixes").update({ hub_mid: r.result.message_id }).eq("id", f.id);
}
async function maybeClose(o: V) {
  if (!o.trip?.log?.done) return; const { count } = await db.from("mb_fixes").select("id", { count: "exact", head: true }).eq("num", o.num).eq("done", false);
  if (count) return;
  const { count: nf } = await db.from("mb_fixes").select("id", { count: "exact", head: true }).eq("num", o.num);
  const days = o.trip?.readyAt ? Math.max(0, Math.round((Date.now() - Date.parse(o.trip.readyAt)) / 86400000)) : null;
  await send(o.chat_id, o.topic_id, `🏁 <b>Заказ №${esc(o.num)} закрыт!</b>\n${LINE}\n` +
    (nf ? `🔧 Доделок было: ${nf}` : "🏆 Без доделок — отличная работа!") +
    (days != null ? `\n⏱ От «готов к выезду» до закрытия: ${days} дн.` : ""));
  await saveOrder(o.num, { state: "closed", closed_at: new Date().toISOString() }); await log(o.num, null, "closed", { fixes: nf });
  await tg("editForumTopic", { chat_id: o.chat_id, message_thread_id: o.topic_id, name: `✅ ${o.title}`.slice(0, 128) });
  await tg("closeForumTopic", { chat_id: o.chat_id, message_thread_id: o.topic_id });
}

// ── обучение: видео + страницы, листаются кнопками ──
const GUIDE: Record<string, string[]> = {
  crew: [
    "🆕 <b>Что нового</b>\n\n📁 Темы заказов бот создаёт сам — после доплаты клиента.\n📌 Все данные для монтажа бот берёт из CRM: адрес, этаж, время, сумма, что где лежит.\n👷 Олег ставит тебя на монтаж в календаре → бот отмечает тебя в теме и закрепляет монтаж.\n🔄 Поменяли дату или бригаду — бот сразу напишет.\n🔧 Новая кнопка «Доделка» — всё нужное сразу уходит менеджерам.",
    "🗂 <b>Где всё лежит</b>\n\nВсе монтажи — в группе «GARNO · Монтажи».\nОдин заказ = одна тема 📁\n\n🔔 Когда тебя ставят на монтаж, бот отмечает тебя — уведомление придёт, даже если группа на беззвучном.\n\n📌 Всё про монтаж — в закрепе темы:\n• даты и время\n• адрес и карта\n• этаж и лифт\n• во сколько ждёт клиент\n• сколько забрать\n• что взять с собой\n\n📋 В личке бота кнопка «Мои выезды» — все твои монтажи списком.",
    "🛠 <b>Сборка в цеху</b>\n\nВ теме заказа есть чек-лист. Нажимай по готовности:\n⬜ → ✅ готово → ❌ нет\n\n❌ — бот сразу зовёт менеджера\n✅ — ставь и для того, чего нет в заказе (например, карго)\n📷 — нажми «Фото упаковки» и пришли фото в тему",
    "🚚 <b>На монтаже</b>\n\nКнопки под карточкой монтажа:\n\n🚗 <b>Выехали</b> — выезжаете из цеха\n📍 <b>На месте</b> — приехали к клиенту\n🔧 <b>Доделка</b> — чего-то нет или надо доделать\n💶 <b>Деньги получил</b> — клиент заплатил\n🆘 <b>Проблема</b> — что-то случилось на объекте\n🏁 <b>Монтаж готов</b> — всё собрано\n\n⏱ В карточке видно, сколько заказ в работе.\n⌨️ 🆘 и 🔧 есть и внизу экрана в каждой теме заказа.",
    "🔧 <b>Доделка</b>\n\n1️⃣ Нажми «🔧 Доделка» — под карточкой монтажа или внизу темы\n2️⃣ Напиши, что нужно, или пришли фото 📷\n\n📨 Бот передаст доделку менеджерам в тему «🔧 Доделки» — с номером заказа и датой монтажа.\n✅ Когда её закроют — отметка в закреплённом списке «🔧 Доделки», лишние сообщения из темы удалятся.\n\n💡 Кнопка «Доделка» остаётся и после «Монтаж готов».",
    "🆘 <b>Проблема · 📝 Задания</b>\n\n🆘 Что-то случилось на заказе — кнопка «Поделиться проблемой» внизу темы: опиши, скинь фото/видео/кружки, нажми «Закончить» — уйдёт менеджеру.\n📝 Задания от менеджера приходят в личку бота — отметь ✅ выполнил или ❌ нет. Все невыполненные — кнопка «📝 Мои задания».\n☀️ Каждое утро в теме идущего монтажа — короткий бриф: сколько в работе, что отмечено, сколько доделок и проблем.",
    "💡 <b>Важно</b>\n\n⏰ Вечером накануне бот напомнит, куда и во сколько ехать.\n👆 Жми кнопки сразу — менеджер видит, где бригада, и не звонит лишний раз.\n🔕 Нет уведомлений? Проверь, что выбрал своё имя в /start.\n🛠 Что-то не работает или нужна правка — кнопка «Правки» в личке бота.\n\n🎉 Готово! Вопросы — менеджеру в теме заказа.",
  ],
  mgr: [
    "🆕 <b>Что нового</b>\n\n🤖 Тема заказа создаётся сама после доплаты в CRM.\n📋 Карточка для сборщиков — из раздела «Монтаж» заказа в CRM.\n🔴 Не заполнил — в CRM горит красное окно и падает задача на сегодня.\n👷 Бригада — из календаря монтажа, бот сам зовёт сборщиков.\n🔧 Все доделки — в отдельной теме «🔧 Доделки».",
    "🤖 <b>Тема создаётся сама</b>\n\nКак только в CRM зафиксирована доплата (дата доплаты или галочка «Доплата получена»), бот сам:\n📁 создаёт тему «№291 Клиент»\n📌 закрепляет карточку из CRM\n🛠 присылает чек-лист цеха\n\n✍️ Для уже существующих заказов — впиши номер заказа в личке бота (например 291), тема создастся в группе.\n📥 Или кнопка «Заказы из CRM» внизу лички — выбор из списка.\n🔒 Всё это видишь только ты — общий чат группы для общения команды.\n🆕 О новой теме после доплаты бот пишет менеджеру заказа в личку.",
    "📋 <b>Данные — из CRM</b>\n\nВ заказе CRM заполни раздел «Монтаж»:\n📍 адрес · 🏢 этаж / лифт\n🕘 когда ждёт клиент · 📞 телефон\n💶 сколько забрать\n🧩 состав · 📦 где лежит · 🧰 что взять\n\n🔴 Если чего-то нет — в CRM горит красное окно и падает задача на сегодня.\n📌 Карточка в теме обновляется сама в течение 5 минут.",
    "📄 <b>PDF проекта</b>\n\nПросто кинь PDF в тему 📎\n\n✅ Бот подпишет его «ФИНАЛ v1» и закрепит.\n🔁 Новый PDF станет v2, а старый — «⛔ Устарел».\n\nБригада не перепутает версии 👍",
    "👷 <b>Бригада</b>\n\nОлег ставит сборщиков на заказ в календаре монтажа CRM → бот сам:\n📣 зовёт их в тему заказа\n📌 закрепляет монтаж: даты, адрес, сумма\n🔄 сообщает об изменениях\n⏰ напоминает накануне вечером\n\nЗапасной вариант — «🚚 Готов к выезду» в чек-листе и выбор кнопками.",
    "📝 <b>Задания сборщикам · ⚠️ Проблемы</b>\n\n📝 «Задание сборщику» в личке: отметь сборщиков, напиши суть, приложи фото → каждому в личку. Они жмут ✅/❌ — ответ придёт тебе; при ❌ — с причиной.\n⚠️ «Проблемы» — всё, что бригада прислала с заказов: ✅ решено, ❌, ⏸ отложить, ⏰ напомнить, 👁 фото/видео.\n☀️ Каждое утро в теме идущего монтажа — бриф; в карточке монтажа — время в работе.\n🛠 «Правки» — ошибка или идея для бота: заявки разбираются каждое утро в 7:00.",
    "🔧 <b>Доделки и закрытие</b>\n\n🔧 Бригада нажала «Доделка» → она падает в тему «🔧 Доделки» с номером заказа и датой монтажа, тебя отмечают.\n✅ Сделали — «Сделано»: доделка исчезает, лишние сообщения из темы заказа удаляются.\n\n🏁 Монтаж готов и доделок нет → бот сам закроет тему.\n⏳ ❌ в чек-листе дольше 3 часов → бот напомнит Олегу.",
  ],
};
function guideMsg(role: string, i: number): [string, V[][]] {
  const L = GUIDE[role] ?? GUIDE.crew; const n = Math.max(0, Math.min(i, L.length - 1));
  const head = `${role === "mgr" ? "👤 <b>Менеджер" : "👷 <b>Сборщик"} · ${n + 1} из ${L.length}</b>\n`;
  const nav: V[] = [];
  if (n > 0) nav.push(btn("◀️ Назад", `gd:${role}:${n - 1}`));
  if (n < L.length - 1) nav.push(btn("Дальше ▶️", `gd:${role}:${n + 1}`));
  const other = role === "mgr" ? btn("👷 Обучение для сборщика", "gd:crew:0") : btn("👤 Обучение для менеджера", "gd:mgr:0");
  return [head + L[n], [nav, [other]].filter((r) => r.length)];
}
const roleKey = (p: V | null) => (isMgr(p) ? "mgr" : "crew");
// Видео-презентация перед обучением. Первый раз Telegram берёт файл по ссылке, дальше — по сохранённому file_id.
async function sendDemo(chat: number) {
  const { data: s } = await db.from("mb_settings").select("value").eq("key", "demo_file_id").maybeSingle();
  const r = await tg("sendVideo", { chat_id: chat, video: s?.value ?? DEMO_URL, supports_streaming: true, parse_mode: "HTML",
    caption: "🎬 <b>Как работает бот — 1 минута</b>\n\nПосмотри видео, а потом пролистай короткое обучение ниже 👇" });
  const fid = r.result?.video?.file_id;
  if (r.ok && fid && fid !== s?.value) await db.from("mb_settings").upsert({ key: "demo_file_id", value: fid });
}
async function startGuide(chat: number, role: string, intro = "") {
  await sendDemo(chat);
  const [t, kb] = guideMsg(role, 0); return send(chat, null, intro + t, kb);
}

// ── обработка ──
async function onMessage(m: V) {
  const chat = m.chat, from = m.from; if (!from || from.is_bot) return;
  const text: string = m.text ?? m.caption ?? "";
  const me = await person(from.id);
  if (chat.type === "private") return onPrivate(m, me, text);
  const topic = m.message_thread_id ?? null;
  // нажатия старой нижней клавиатуры: убираем из общего чата, отвечаем в личку
  if (GM_TEXTS.includes(text)) { await tg("deleteMessage", { chat_id: chat.id, message_id: m.message_id });
    const r: V = !me ? { ok: false } : text === "📖 Обучение" ? await startGuide(from.id, roleKey(me)) : (await onPrivate({ ...m, chat: { id: from.id, type: "private" } }, me, text)) ?? { ok: true };
    if (!r?.ok) { const bu = await tg("getMe", {}); await send(chat.id, topic, `🔒 ${esc(from.first_name ?? "")}, ответы бота приходят тебе в личку — сначала открой бота и нажми «Старт» 👇`, [[{ text: "🤖 Открыть бота", url: `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=menu` }]]); }
    return; }
  const cmd = text.match(/^\/(\w+)(?:@\w+)?\s*(.*)$/s);
  if (cmd) {
    const [, c, arg] = cmd;
    if (c === "setup") {
      if (!isMgr(me)) return send(chat.id, topic, "🔐 Сначала привяжись в личке бота: напиши /start и выбери своё имя (как менеджер).");
      if (!chat.is_forum) return send(chat.id, topic, "⚙️ Включи в настройках группы «Темы» (Topics), потом снова /setup.");
      await db.from("mb_settings").upsert({ key: "group", value: { chat_id: chat.id, title: chat.title } });
      await send(chat.id, topic, `✅ <b>Группа подключена!</b>\n«${esc(chat.title)}» — теперь здесь живут все монтажи.`);
      await sendGM(chat.id, topic); await db.from("mb_settings").upsert({ key: "group_kb", value: `dm3:${chat.id}` });
      await fixHub();
      const { data: open } = await db.rpc("mb_crm_open");
      if ((open ?? []).length) await dm(from.id, `📥 В CRM <b>${(open ?? []).length}</b> активных заказов без темы.\n\n✍️ Впиши сюда номер заказа, например <code>291</code> — тема создастся в группе.\nИли выбери из списка 👇`, [[btn("📥 Выбрать заказы из CRM", "cl:0")]]);
      return;
    }
    if (c === "zakaz") { await tg("deleteMessage", { chat_id: chat.id, message_id: m.message_id }); return zakazFor(from.id, me, arg.trim()); }
    if (c === "karta") { const o = topic ? await orderByTopic(chat.id, topic) : null; if (!o) return send(chat.id, topic, "📁 Эта команда работает внутри темы заказа.");
      return send(chat.id, topic, KARTA, undefined, { reply_markup: { force_reply: true } }); }
    if (c === "menu") { await tg("deleteMessage", { chat_id: chat.id, message_id: m.message_id }); return me ? dm(from.id, "🎛 <b>Меню монтажей</b> — кнопки внизу 👇\n\n✍️ Впиши номер заказа — тема создастся в группе.", undefined, { reply_markup: pmOf(me) }) : undefined; }
    if (c === "help" || c === "start" || c === "obuchenie") { await tg("deleteMessage", { chat_id: chat.id, message_id: m.message_id });
      const r: V = me ? await dm(from.id, "🤖 <b>Бот монтажей</b> — кнопки внизу 👇\n\n📖 Обучение — кнопка «Обучение».", undefined, { reply_markup: pmOf(me) }) : { ok: false };
      if (!r.ok) { const bu = await tg("getMe", {}); return send(chat.id, topic, `🔒 ${esc(from.first_name ?? "")}, открой бота и нажми «Старт» 👇`, [[{ text: "🤖 Открыть бота", url: `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=menu` }]]); }
      return; }
  }
  // общий чат (General) — для людей: бот там не отвечает
  const o = topic ? await orderByTopic(chat.id, topic) : null;
  if (!o) return;
  // постоянные кнопки темы
  if (text === TK_PROB || text === TK_FIX) { await tg("deleteMessage", { chat_id: chat.id, message_id: m.message_id });
    if (!me) { const bu = await tg("getMe", {}); return send(chat.id, topic, `🔒 ${esc(from.first_name ?? "")}, сначала открой бота и выбери своё имя 👇`, [[{ text: "🤖 Открыть бота", url: `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=menu` }]]); }
    if (o.state === "closed") return;
    await db.from("mb_pending").delete().eq("tg_id", from.id);
    return text === TK_PROB ? startProblem(o, me, from.id) : startMiss(o, me, from.id); }
  // ожидаемый ответ
  const { data: pend } = await db.from("mb_pending").select("*").eq("tg_id", from.id).eq("num", o.num).maybeSingle();
  if (pend && Date.now() - Date.parse(pend.at) < 3 * 3600000) {
    if (pend.kind === "prob_t" && text) { const pid = pend.data?.pid; const mids = [...(pend.data?.mids ?? []), m.message_id];
      const r = await send(chat.id, topic, `📎 <b>${esc(text)}</b>\n\nТеперь кидай сюда всё по этой проблеме: фото, видео, кружки, голосовые, текст.\nКогда закончишь — жми кнопку 👇`, [[btn("✅ Закончить делиться проблемой", `pf:${pid}`)]]);
      if (r.ok) mids.push(r.result.message_id);
      await db.from("mb_problems").update({ title: text.slice(0, 120), msg_ids: mids }).eq("id", pid);
      await db.from("mb_pending").upsert({ tg_id: from.id, num: o.num, kind: "prob_c", data: { pid }, at: new Date().toISOString() }); return; }
    if (pend.kind === "prob_c") { const it = itemOf(m); const pid = pend.data?.pid; if (!it || !pid) return;
      const { data: pr } = await db.from("mb_problems").select("items, msg_ids").eq("id", pid).maybeSingle(); if (!pr) return;
      await db.from("mb_problems").update({ items: [...(pr.items ?? []), it], msg_ids: [...(pr.msg_ids ?? []), m.message_id] }).eq("id", pid);
      await db.from("mb_pending").update({ at: new Date().toISOString() }).eq("tg_id", from.id);
      return tg("setMessageReaction", { chat_id: chat.id, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👌" }] }); }
    if (pend.kind === "pack" && m.photo) { await db.from("mb_pending").delete().eq("tg_id", from.id); for (const id of pend.data?.mids ?? []) await tg("deleteMessage", { chat_id: chat.id, message_id: id }); o.photo_ok = true; await saveOrder(o.num, { photo_ok: true }); await log(o.num, from.id, "pack_photo");
      await refreshCheck(o); return tg("setMessageReaction", { chat_id: chat.id, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👍" }] }); }
    if (pend.kind === "miss" && (text || m.photo)) { await db.from("mb_pending").delete().eq("tg_id", from.id);
      const photo = m.photo ? m.photo[m.photo.length - 1].file_id : null;
      const ok = await send(chat.id, topic, `🔧 <b>Доделка записана</b>\n${esc(text || "см. фото")}\n\n📨 Передал менеджерам в тему «🔧 Доделки».`, undefined, { reply_to_message_id: m.message_id });
      const mids = [...(pend.data?.mids ?? []), m.message_id, ...(ok.ok ? [ok.result.message_id] : [])];
      const { data: fx } = await db.from("mb_fixes").insert({ num: o.num, text: (text || "см. фото").slice(0, 300), photo, by_tg: from.id, msg_ids: mids }).select().single(); await log(o.num, from.id, "missing", { text });
      if (fx) await postFix(o, fx, me);
      return refreshFixes(o); }
    if (pend.kind === "money") { const n = parseFloat(text.replace(/\s/g, "").replace(",", ".")); if (!isFinite(n)) return send(chat.id, topic, "🔢 Напиши сумму цифрами, например: <code>1420</code>");
      await db.from("mb_pending").delete().eq("tg_id", from.id); o.money_got = n; await saveOrder(o.num, { money_got: n }); await log(o.num, from.id, "money", { n });
      await send(chat.id, topic, `💶 Получено <b>${n} zł</b> · ${esc(me?.name ?? from.first_name)}`); return refreshTrip(o); }
  }
  // ответ на шаблон карточки
  if (m.reply_to_message?.from?.is_bot && /Изменение карточки|Ответь на это сообщение строками/.test(m.reply_to_message.text ?? "") && text) {
    if (!isMgr(me)) return send(chat.id, topic, "🔐 Карточку меняют менеджеры.");
    const card = { ...o.card }; let n = 0;
    for (const line of text.split("\n")) { const mm = line.match(/^\s*([^:]+):\s*(.+)$/); if (!mm) continue; const k = CARD_KEYS.find(([, , re]) => re.test(mm[1].trim())); if (k) { card[k[0]] = mm[2].trim(); n++; } }
    if (!n) return send(chat.id, topic, "🤔 Не нашёл полей. Пиши так: <code>адрес: Tytoniowa 20, Warszawa</code> — каждое поле с новой строки.");
    o.card = card; await saveOrder(o.num, { card }); await log(o.num, from.id, "card", { n }); await refreshCard(o); if (o.msgs?.trip) await refreshTrip(o);
    return tg("setMessageReaction", { chat_id: chat.id, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👍" }] });
  }
  // PDF-версии
  if (m.document && /pdf$/i.test(m.document.file_name ?? m.document.mime_type ?? "")) {
    const pdf = [...(o.pdf ?? [])]; const v = pdf.length + 1;
    const prev = pdf[pdf.length - 1];
    pdf.push({ v, mid: m.message_id, name: m.document.file_name, by: from.id, at: new Date().toISOString() });
    await saveOrder(o.num, { pdf }); await log(o.num, from.id, "pdf", { v });
    await send(chat.id, topic, `📄 <b>ФИНАЛ v${v}</b> — работаем по этому файлу ✅`, undefined, { reply_to_message_id: m.message_id });
    if (prev) await send(chat.id, topic, `⛔ <b>Устарел</b> — актуальная версия v${v}`, undefined, { reply_to_message_id: prev.mid });
    return tg("pinChatMessage", { chat_id: chat.id, message_id: m.message_id, disable_notification: true });
  }
}
async function orderByTopic(chat: number, topic: number): Promise<V | null> {
  const { data } = await db.from("mb_orders").select("*").eq("chat_id", chat).eq("topic_id", topic).maybeSingle(); return data;
}
async function createTopic(chatId: number, num: string, city: string, byTg: number | null, byEmp: string | null, crm: V | null, auto: boolean): Promise<V | null> {
  const client = crm?.client?.trim() || "";
  const title = `№${num} ${client}${city ? " · " + city : ""}`.slice(0, 120);
  const t = await tg("createForumTopic", { chat_id: chatId, name: title, icon_color: 0x6FB9F0 }); if (!t.ok) return null;
  const tid = t.result.message_thread_id;
  const card = mergeCard({ mgr: byEmp ?? undefined }, crm);
  const o: V = { num, chat_id: chatId, topic_id: tid, title, card, checks: {}, photo_ok: false, state: "shop", msgs: {}, pdf: [], created_by: byTg };
  await db.from("mb_orders").insert(o); await log(num, byTg, "created", { crm: !!crm, auto });
  const c1 = await send(chatId, tid, cardText(o), cardKb(o)); if (c1.ok) { o.msgs.card = c1.result.message_id; await tg("pinChatMessage", { chat_id: chatId, message_id: c1.result.message_id, disable_notification: true }); }
  const [ct, ck] = checkMsg(o); const c2 = await send(chatId, tid, ct, ck); if (c2.ok) o.msgs.check = c2.result.message_id;
  await saveOrder(num, { msgs: o.msgs });
  const miss = missingOf(card); const mg = await managersOf(o);
  await send(chatId, tid, (auto ? "🆕 <b>Заказ передан в монтаж</b> — доплата получена ✅\n\n" : (crm ? "✅ <b>Тема создана!</b>\n\n" : `⚠️ Заказа №${num} нет в CRM — карточку дополни вручную.\n\n`)) +
    "📋 Данные для сборщиков бот берёт из CRM — раздел «Монтаж» заказа." +
    (miss.length ? `\n\n⚠️ <b>В CRM не заполнено:</b>\n${miss.map((x) => "• " + x).join("\n")}\n\n${mgTag(mg)} — заполни в CRM, карточка обновится сама 🙏` : "\n\n✅ Все данные на месте.") +
    "\n\n🛠 Цех отмечает чек-лист ниже.\n👷 Бригаду Олег ставит в календаре монтажа — бот сам позовёт сборщиков.");
  await sendTK(o);
  return { ...o, title };
}
const NUM_RE = /^\s*(№|#|зак(аз)?\.?\s*)?\d{1,5}(\s+[^\d\s].{0,40})?\s*$/i;
// Создать тему заказа в группе; ответ — в личку тому, кто просил
async function zakazFor(uid: number, me: V | null, arg: string) {
  if (!isMgr(me)) return dm(uid, "🔐 Темы создают менеджеры. Привязаться — /start.");
  const num = (arg.match(/\d{1,5}/) ?? [""])[0]; if (!num) return dm(uid, "🔢 Впиши номер заказа, например: <code>291</code>");
  const g = await getGroup(); if (!g) return dm(uid, "⚙️ Группа монтажей ещё не подключена — в группе нужно написать /setup.");
  const ex = await getOrder(num);
  if (ex) return dm(uid, `📁 Тема №${num} уже есть — <a href="${topicLink(ex)}">открыть</a>`);
  const { data: claimed } = await db.rpc("mb_claim", { p_num: num }); if (!claimed) return dm(uid, `⏳ Тема №${num} уже создаётся — загляни через минуту.`);
  const { data: crm } = await db.rpc("mb_order", { p_num: num });
  const o = await createTopic(g.chat_id, num, arg.replace(num, "").replace(/^\s*(№|#|зак(аз)?\.?\s*)/i, "").trim(), uid, me?.emp_id ?? null, crm, false);
  if (!o) { await db.from("mb_claims").delete().eq("num", num); return dm(uid, "⚠️ Не смог создать тему. Дай боту права администратора с «Управлением темами»."); }
  return dm(uid, `✅ Тема создана: <a href="${topicLink(o)}">${esc(o.title)}</a>` + (crm ? "" : `\n⚠️ Заказа №${num} нет в CRM — карточку дополни вручную.`));
}
// ── 🛠 Правки бота: человек описывает, что сломалось или что поменять; бот расспрашивает и кладёт в mb_feedback.
// Разбирает отдельная плановая задача Claude: исправляет, деплоит, ставит status/answer, notified=false — cron отвечает человеку.
const MENU_BTNS = ["📋 Мои выезды", "📝 Мои задания", "📝 Задание сборщику", "🗂 Активные заказы", "📖 Обучение", "👤 Кто я", "📥 Заказы из CRM", "⚠️ Проблемы", "🛠 Правки", "➕ Новый заказ"];
// ИИ-уточнение (ключ ANTHROPIC_API_KEY в секретах; без ключа — шаблонные вопросы ниже)
const FB_SYS = () => `Ты — поддержка Telegram-бота монтажей мебельной компании GARNO («Bot Remont»). Пишут сборщики и менеджеры.
Отвечай на языке собеседника (русский, украинский или польский), коротко и по-человечески.
Как устроен бот (для ответов на вопросы):
${[...GUIDE.crew, ...GUIDE.mgr].join("\n\n").replace(/<[^>]+>/g, "")}
Ещё: в темах заказа нижние кнопки «🆘 Поделиться проблемой» и «🔧 Доделка»; у менеджеров в личке «⚠️ Проблемы»; каждое утро бриф в теме; в карточке монтажа время в работе.
Задача — понять заявку так, чтобы разработчик сделал её без переспрашивания:
- поломка: что делал, где (номер заказа / кнопка / личка или группа, телефон или компьютер), что ожидал, что получилось;
- правка: что именно поменять, кому нужно, как должно выглядеть.
Один короткий вопрос за раз, всего не больше 3. Не обещай сроков и не говори, что уже исправлено.
Ответ строго начинается с одного из:
ASK: <один уточняющий вопрос>
ANSWER: <ответ, если это вопрос «как пользоваться» и правка не нужна>
DONE: <итог для разработчика на русском, 2–6 строк: тип (поломка/правка), суть, где, как должно быть>`;
async function ai(system: string, messages: V[]): Promise<string | null> {
  const key = Deno.env.get("ANTHROPIC_API_KEY"); if (!key) return null;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 700, system, messages }) });
    const j = await r.json(); if (!r.ok) { console.error("ai", j?.error?.message ?? r.status); return null; }
    return String(j.content?.[0]?.text ?? "").trim() || null;
  } catch (e) { console.error("ai", e); return null; }
}
// Ход диалога с ИИ. false — ИИ недоступен (тогда шаблонный путь).
async function fbAi(chat: number, fid: number, text: string): Promise<boolean> {
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return false;
  const { data: f } = await db.from("mb_feedback").select("msgs").eq("id", fid).maybeSingle();
  const msgs: V[] = [...(f?.msgs ?? []), { role: "user", content: text }];
  const asked = msgs.filter((x) => x.role === "assistant").length;
  await tg("sendChatAction", { chat_id: chat, action: "typing" });
  const out = await ai(FB_SYS() + (asked >= 3 ? "\nВопросов достаточно — отвечай только DONE или ANSWER." : ""), msgs); if (!out) return false;
  const mm = out.match(/^(ASK|ANSWER|DONE):\s*([\s\S]*)$/); const kind = mm?.[1] ?? "ASK"; const body = (mm?.[2] ?? out).trim();
  msgs.push({ role: "assistant", content: out });
  const send2 = (t: string, kb?: V[][]) => send(chat, null, t, kb);
  if (kind === "DONE") {
    await db.from("mb_feedback").update({ msgs, summary: body, updated_at: new Date().toISOString() }).eq("id", fid);
    await db.from("mb_pending").upsert({ tg_id: chat, num: "fb", kind: "fb3", data: { fid }, at: new Date().toISOString() });
    await send2(`📝 <b>Понял так:</b>\n${esc(body)}\n\nЕсть скрин или видео — пришли сюда. Хочешь дополнить — напиши.\nЕсли всё верно — жми 👇`, [[btn("✅ Отправить правку", `fbd:${fid}`)]]);
    return true; }
  await db.from("mb_feedback").update({ msgs, updated_at: new Date().toISOString() }).eq("id", fid);
  await db.from("mb_pending").upsert({ tg_id: chat, num: "fb", kind: "fbai", data: { fid }, at: new Date().toISOString() });
  if (kind === "ANSWER") await send2(`💡 ${esc(body)}`, [[btn("👍 Помогло", `fba:${fid}`), btn("🛠 Всё равно нужна правка", `fbm:${fid}`)]]);
  else await send2(`❓ ${esc(body)}`, asked >= 1 ? [[btn("✅ Отправить как есть", `fbd:${fid}`)]] : undefined);
  return true;
}
async function feedbackStep(m: V, me: V, text: string): Promise<boolean> {
  const chat = m.chat.id;
  if (text === "🛠 Правки") {
    await db.from("mb_feedback").delete().eq("tg_id", chat).eq("status", "draft");
    const { data: f } = await db.from("mb_feedback").insert({ tg_id: chat, name: me.name, role: me.role }).select().single();
    await db.from("mb_pending").upsert({ tg_id: chat, num: "fb", kind: "fb1", data: { fid: f?.id }, at: new Date().toISOString() });
    await send(chat, null, "🛠 <b>Правки бота</b>\n\n1️⃣ Что сломалось или что хочешь поменять?\nОпиши своими словами — как будто объясняешь человеку.", undefined, { reply_markup: pmOf(me) });
    return true;
  }
  const { data: pend } = await db.from("mb_pending").select("*").eq("tg_id", chat).eq("num", "fb").maybeSingle();
  if (!pend) return false;
  if (MENU_BTNS.includes(text) || text.startsWith("/")) { await db.from("mb_pending").delete().eq("tg_id", chat); return false; }
  const fid = pend.data?.fid; if (!fid) return false;
  if (pend.kind === "fb1") { if (!text) { await send(chat, null, "✍️ Напиши словами, что не так 🙏"); return true; }
    await db.from("mb_feedback").update({ what: text.slice(0, 2000), updated_at: new Date().toISOString() }).eq("id", fid);
    if (await fbAi(chat, fid, text)) return true;
    await db.from("mb_pending").upsert({ tg_id: chat, num: "fb", kind: "fb2", data: { fid }, at: new Date().toISOString() });
    await send(chat, null, "2️⃣ Где это происходит?\nКакая кнопка, какое сообщение, номер заказа, телефон или компьютер.\nНе знаешь — напиши «-».");
    return true; }
  if (pend.kind === "fb2") { if (!text) { await send(chat, null, "✍️ Напиши словами, где это — или «-»"); return true; }
    await db.from("mb_feedback").update({ place: text.slice(0, 1000), updated_at: new Date().toISOString() }).eq("id", fid);
    await db.from("mb_pending").upsert({ tg_id: chat, num: "fb", kind: "fb3", data: { fid }, at: new Date().toISOString() });
    await send(chat, null, "3️⃣ Пришли скрин, видео или голосовое, если есть — можно несколько.\nКогда всё — жми кнопку 👇", [[btn("✅ Готово — отправить правку", `fbd:${fid}`)]]);
    return true; }
  if (pend.kind === "fbai") { const it = itemOf(m);
    if (it && it.t !== "text") { const { data: f } = await db.from("mb_feedback").select("items").eq("id", fid).maybeSingle();
      await db.from("mb_feedback").update({ items: [...(f?.items ?? []), it], updated_at: new Date().toISOString() }).eq("id", fid);
      if (!text) { await tg("setMessageReaction", { chat_id: chat, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👌" }] }); return true; } }
    if (!text) return true;
    if (await fbAi(chat, fid, text)) return true;
    await db.from("mb_feedback").update({ place: text.slice(0, 1000) }).eq("id", fid);
    await db.from("mb_pending").upsert({ tg_id: chat, num: "fb", kind: "fb3", data: { fid }, at: new Date().toISOString() });
    await send(chat, null, "Пришли скрин или видео, если есть. Когда всё — жми 👇", [[btn("✅ Готово — отправить правку", `fbd:${fid}`)]]); return true; }
  if (pend.kind === "fb3" && text && !m.photo && !m.video && !m.document && Deno.env.get("ANTHROPIC_API_KEY")) { if (await fbAi(chat, fid, text)) return true; }
  if (pend.kind === "fb3") { const it = itemOf(m); if (!it) return true;
    const { data: f } = await db.from("mb_feedback").select("items").eq("id", fid).maybeSingle();
    await db.from("mb_feedback").update({ items: [...(f?.items ?? []), it], updated_at: new Date().toISOString() }).eq("id", fid);
    await tg("setMessageReaction", { chat_id: chat, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👌" }] });
    return true; }
  return false;
}
// ── 📝 Задания сборщикам: менеджер в личке выбирает сборщиков, пишет суть, прикладывает материалы → каждому в личку с ✅/❌
async function taskPickMsg(t: V): Promise<[string, V[][]]> {
  const { data } = await db.rpc("mb_staff"); const crew = ((data ?? []) as V[]).filter((e) => e.role === "assembler");
  const sel: string[] = t.to_emp ?? []; const rows: V[][] = [];
  for (let i = 0; i < crew.length; i += 2) rows.push(crew.slice(i, i + 2).map((e) => btn(`${sel.includes(e.id) ? "✅" : "👷"} ${e.name}`, `tw:${t.id}:${e.id}`)));
  rows.push([btn(sel.length ? `Далее ▶️ (${sel.length})` : "⏳ Отметь сборщиков", `tn:${t.id}`)]);
  rows.push([btn("📋 Отправленные задания", "tl")]);
  return ["📝 <b>Задание сборщику</b>\n\n1️⃣ Отметь, кому отправить (можно нескольких)\n2️⃣ Напиши суть\n3️⃣ Приложи фото/видео, если нужно\n\nКаждый получит задание в личку и отметит ✅ выполнил или ❌ нет.", rows];
}
const TST: Record<string, string> = { ok: "✅", no: "❌" };
async function taskCard(t: V, names: Record<string, string>): Promise<string> {
  const by = t.by_tg ? await person(t.by_tg) : null;
  return `📝 <b>Задание №${t.id}</b>${by ? " · от " + esc(by.name) : ""}\n${LINE}\n${esc(t.title)}` + ((t.items ?? []).length ? `\n\n📎 Материалы: ${(t.items ?? []).length}` : "") +
    `\n\n👷 ${(t.to_emp ?? []).map((e: string) => `${TST[t.done?.[e]?.st] ?? "⏳"} ${esc(names[e] ?? e)}${t.done?.[e]?.why ? " — " + esc(t.done[e].why) : ""}`).join("\n👷 ")}`;
}
const taskKb = (t: V): V[][] => [[btn("✅ Выполнил", `tk:${t.id}:ok`), btn("❌ Не выполнил", `tk:${t.id}:no`)]];
async function taskStep(m: V, me: V | null, text: string): Promise<boolean> {
  const uid = m.chat.id;
  if (me && text === "📝 Мои задания") { await db.from("mb_pending").delete().eq("tg_id", uid).eq("num", "task");
    const { data: T } = await db.from("mb_tasks").select("*").eq("status", "open").contains("to_emp", [me.emp_id]).order("id", { ascending: false }).limit(20);
    const L = ((T ?? []) as V[]).filter((t) => !t.done?.[me.emp_id]);
    if (!L.length) { await send(uid, null, "📝 <b>Мои задания</b>\n\n🎉 Невыполненных заданий нет.", undefined, { reply_markup: pmOf(me) }); return true; }
    const names = await staffNames(); for (const t of L) { await send(uid, null, await taskCard(t, names), taskKb(t)); for (const it of t.items ?? []) await sendItem(uid, it); } return true; }
  if (isMgr(me) && text === "📝 Задание сборщику") { await db.from("mb_pending").delete().eq("tg_id", uid);
    await db.from("mb_tasks").delete().eq("by_tg", uid).eq("status", "draft");
    const { data: t } = await db.from("mb_tasks").insert({ by_tg: uid }).select().single(); if (!t) return true;
    const [tx, kb] = await taskPickMsg(t); await send(uid, null, tx, kb); return true; }
  const { data: pend } = await db.from("mb_pending").select("*").eq("tg_id", uid).eq("num", "task").maybeSingle();
  if (!pend || Date.now() - Date.parse(pend.at) > 6 * 3600000) return false;
  if (MENU_BTNS.includes(text) || text.startsWith("/")) { await db.from("mb_pending").delete().eq("tg_id", uid); return false; }
  const tid = pend.data?.tid;
  if (pend.kind === "task_t") { if (!text) { await dm(uid, "✍️ Напиши суть задания текстом."); return true; }
    await db.from("mb_tasks").update({ title: text.slice(0, 1500) }).eq("id", tid);
    await db.from("mb_pending").upsert({ tg_id: uid, num: "task", kind: "task_c", data: { tid }, at: new Date().toISOString() });
    await dm(uid, "📎 Если нужно — пришли фото, видео, кружки или голосовые к заданию.\nКогда всё готово — жми 👇", [[btn("📨 Отправить сборщикам", `tf:${tid}`)]]); return true; }
  if (pend.kind === "task_c") { const it = itemOf(m); if (!it) return true;
    const { data: t } = await db.from("mb_tasks").select("items").eq("id", tid).maybeSingle(); if (!t) return true;
    await db.from("mb_tasks").update({ items: [...(t.items ?? []), it] }).eq("id", tid);
    await db.from("mb_pending").update({ at: new Date().toISOString() }).eq("tg_id", uid);
    await tg("setMessageReaction", { chat_id: uid, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👌" }] }); return true; }
  if (pend.kind === "task_no") { await db.from("mb_pending").delete().eq("tg_id", uid);
    const { data: t } = await db.from("mb_tasks").select("*").eq("id", tid).maybeSingle(); if (!t) return true;
    const done = { ...(t.done ?? {}) }; if (me?.emp_id && done[me.emp_id]) done[me.emp_id] = { ...done[me.emp_id], why: (text || "см. вложение").slice(0, 300) };
    await db.from("mb_tasks").update({ done }).eq("id", t.id);
    if (t.by_tg) { await dm(t.by_tg, `💬 <b>${esc(me?.name ?? "")}</b> — почему не выполнено задание №${t.id}:\n${esc(text || "см. вложение")}`); const it = itemOf(m); if (it && it.t !== "text") await sendItem(t.by_tg, it); }
    await dm(uid, "📨 Передал менеджеру."); return true; }
  return false;
}
async function onPrivate(m: V, me: V | null, text: string) {
  const chat = m.chat.id;
  if (me && await feedbackStep(m, me, text)) return;
  if (await taskStep(m, me, text)) return;
  if (me && (/^\/(help|obuchenie)/.test(text) || /^\/start\s+help/.test(text) || text === "📖 Обучение")) return startGuide(chat, roleKey(me));
  if (isMgr(me) && text === "📥 Заказы из CRM") { const [t, kb] = await crmListMsg(0); return send(chat, null, t, kb); }
  if (isMgr(me) && text === "⚠️ Проблемы") { const [t, kb] = await probOrdersMsg(); return send(chat, null, t, kb); }
  if (isMgr(me) && text === "➕ Новый заказ") return send(chat, null, "✍️ Впиши сюда номер заказа, например <code>291</code> — тема создастся в группе.", undefined, { reply_markup: pmOf(me) });
  if (!isMgr(me) && (text === "📥 Заказы из CRM" || text === "➕ Новый заказ")) return send(chat, null, "🔐 Темы заказов создают менеджеры.", undefined, { reply_markup: pmOf(me) });
  if (isMgr(me) && (NUM_RE.test(text) || /^\/zakaz/.test(text) || (m.reply_to_message?.from?.is_bot && (m.reply_to_message.text ?? "").startsWith("➕ Новый заказ")))) return zakazFor(chat, me, text.replace(/^\/zakaz(@\w+)?/, ""));
  if (me && text === "📋 Мои выезды") return send(chat, null, await ordersList(me, true), undefined, { reply_markup: pmOf(me) });
  if (me && text === "🗂 Активные заказы") return send(chat, null, await ordersList(me, false), undefined, { reply_markup: pmOf(me) });
  if (me && text === "👤 Кто я") return send(chat, null, `👤 Ты: <b>${esc(me.name)}</b>${isMgr(me) ? " · менеджер" : " · сборщик"}\n\n🔄 Сменить — /start`, undefined, { reply_markup: pmOf(me) });
  if (me && /^\/start\s+menu/.test(text)) return send(chat, null, `🎛 <b>Меню</b> · ${esc(me.name)}\n\n${isMgr(me) ? "✍️ Впиши номер заказа — тема создастся в группе.\n📥 Или выбери из «Заказы из CRM».\n" : ""}📋 Мои выезды · 🗂 Активные заказы · 📖 Обучение — кнопки внизу 👇`, undefined, { reply_markup: pmOf(me) });
  if (/^\/start/.test(text) || !me) {
    const names = await staffNames(); const { data: staff } = await db.rpc("mb_staff");
    const crew: V[] = (staff ?? []).filter((e: V) => e.role === "assembler");
    const rows: V[][] = [];
    for (let i = 0; i < crew.length; i += 2) rows.push(crew.slice(i, i + 2).map((e) => btn(`👷 ${e.name}`, `me:${e.id}`)));
    for (let i = 0; i < MANAGERS.length; i += 2) rows.push(MANAGERS.slice(i, i + 2).map(([id, n]) => btn(`👤 ${n}`, `me:${id}`)));
    return send(chat, null, (me ? `🔄 Сейчас ты: <b>${esc(names[me.emp_id] ?? me.name)}</b>. Можно выбрать другое имя.\n\n` : "👋 <b>Привет! Это бот монтажей GARNO.</b>\n\n") +
      "Чтобы бот мог отмечать тебя в заказах, выбери своё имя 👇\n\n👷 — сборщики · 👤 — менеджеры", rows);
  }
  return send(chat, null, `👤 Ты: <b>${esc(me.name)}</b>\n\n🔔 Задачи приходят упоминаниями в группе «GARNO · Монтажи».\n⌨️ Кнопки быстрого доступа — внизу экрана.`, undefined, { reply_markup: pmOf(me) });
}

async function onCallback(q: V) {
  const from = q.from, data: string = q.data ?? "", msg = q.message; const me = await person(from.id);
  const ans = (text = "", alert = false) => tg("answerCallbackQuery", { callback_query_id: q.id, text, show_alert: alert });
  const [k, a, b] = data.split(":");
  if (k === "gd") { const [t, kb] = guideMsg(a, +b || 0); await edit(msg.chat.id, msg.message_id, t, kb); return ans(); }
  if (k === "me") {
    const names = await staffNames(); if (!names[a]) return ans("Нет такого сотрудника");
    const role = MANAGERS.find(([id]) => id === a)?.[2] ?? "crew";
    await db.from("mb_people").upsert({ tg_id: from.id, emp_id: a, name: names[a], role, username: from.username ?? null, linked_at: new Date().toISOString() });
    await log(null, from.id, "link", { emp: a }); await ans("Готово ✅");
    await edit(msg.chat.id, msg.message_id, `✅ <b>Готово! Ты — ${esc(names[a])}</b>${role !== "crew" ? " · менеджер" : ""}\n\n🔔 Теперь бот будет отмечать тебя в темах заказов.`);
    await send(msg.chat.id, null, "⌨️ Внизу появились кнопки быстрого доступа:\n\n" + (role !== "crew" ? "📥 <b>Заказы из CRM</b> — создать тему заказа\n✍️ Или просто впиши номер заказа сюда\n" : "") + "📋 <b>Мои выезды</b> — куда и когда ехать\n🗂 <b>Активные заказы</b> — что в работе\n📖 <b>Обучение</b> — видео и подсказки", undefined, { reply_markup: role !== "crew" ? PMM : PM });
    return startGuide(msg.chat.id, role === "crew" ? "crew" : "mgr");
  }
  if (!me) return ans("Сначала напиши боту в личку /start и выбери своё имя", true);
  const inGroup = msg.chat.type !== "private";
  const toDm = async (r: V) => ans(r.ok ? (inGroup ? "📩 Ответ — в личке бота" : "") : "Сначала напиши боту в личку /start", !r.ok);
  if (k === "fba" || k === "fbm" || k === "fbr") { const { data: f } = await db.from("mb_feedback").select("*").eq("id", +a).maybeSingle(); if (!f) return ans();
    if (k === "fbr") { if (me.role !== "owner") return ans("🔐 Только для владельца", true);
      await db.from("mb_feedback").update({ rollback: "requested", updated_at: new Date().toISOString() }).eq("id", f.id); await ans("↩️ Откат запрошен");
      return send(msg.chat.id, null, `↩️ <b>Откат правки #${f.id} запрошен</b> — сделаю при утреннем разборе.`); }
    if (f.tg_id !== from.id) return ans();
    if (k === "fba") { await db.from("mb_feedback").update({ status: "answered", updated_at: new Date().toISOString() }).eq("id", f.id); await db.from("mb_pending").delete().eq("tg_id", from.id);
      await ans("👍"); return edit(msg.chat.id, msg.message_id, (msg.text ? esc(msg.text) : "") + "\n\n✅ Рад помочь!"); }
    await ans(); await db.from("mb_pending").upsert({ tg_id: from.id, num: "fb", kind: "fbai", data: { fid: f.id }, at: new Date().toISOString() });
    return send(msg.chat.id, null, "✍️ Опиши, что именно нужно поменять — уточню детали."); }
  if (k === "fbd") { const { data: f } = await db.from("mb_feedback").select("*").eq("id", +a).maybeSingle();
    if (!f || f.tg_id !== from.id) return ans();
    if (f.status !== "draft") return ans("Уже отправлено ✅");
    if (!f.what) return ans("Сначала опиши, что не так", true);
    await db.from("mb_feedback").update({ status: "new", updated_at: new Date().toISOString() }).eq("id", f.id);
    await db.from("mb_pending").delete().eq("tg_id", from.id); await log(null, from.id, "feedback", { id: f.id }); await ans("Отправлено ✅");
    const { data: own } = await db.from("mb_people").select("*").eq("role", "owner");
    for (const p of own ?? []) if (p.tg_id !== from.id) await dm(p.tg_id, `🛠 <b>Новая правка #${f.id}</b> · ${esc(f.name ?? "")}\n${esc(f.summary || f.what)}\n\n<i>Разберу утром автоматически.</i>`, undefined, { disable_notification: true });
    return edit(msg.chat.id, msg.message_id, `✅ <b>Правка #${f.id} принята</b>\n«${esc(f.summary || f.what)}»\n\nРазбираю каждое утро — напишу сюда, когда будет готово 🛠`); }
  if (k === "tw" || k === "tn") { if (!isMgr(me)) return ans("🔐 Только для менеджеров", true);
    const { data: t } = await db.from("mb_tasks").select("*").eq("id", +a).maybeSingle(); if (!t || t.status !== "draft") return ans("Задание уже отправлено");
    if (k === "tw") { const sel: string[] = t.to_emp ?? []; t.to_emp = sel.includes(b) ? sel.filter((x) => x !== b) : [...sel, b];
      await db.from("mb_tasks").update({ to_emp: t.to_emp }).eq("id", t.id); const [tx, kb] = await taskPickMsg(t); await ans(); return edit(msg.chat.id, msg.message_id, tx, kb); }
    if (!(t.to_emp ?? []).length) return ans("Отметь хотя бы одного сборщика", true);
    const names = await staffNames(); await ans();
    await edit(msg.chat.id, msg.message_id, `📝 <b>Задание</b> → ${(t.to_emp ?? []).map((e: string) => esc(names[e] ?? e)).join(", ")}`);
    await db.from("mb_pending").upsert({ tg_id: from.id, num: "task", kind: "task_t", data: { tid: t.id }, at: new Date().toISOString() });
    return dm(from.id, "✍️ Напиши суть задания одним сообщением.\nНапример: <i>заберите столешницу со склада до 12:00</i>"); }
  if (k === "tf") { const { data: t } = await db.from("mb_tasks").select("*").eq("id", +a).maybeSingle(); if (!t || t.status !== "draft") return ans("Уже отправлено ✅");
    if (!t.title) return ans("Сначала напиши суть задания", true);
    await db.from("mb_tasks").update({ status: "open" }).eq("id", t.id); await db.from("mb_pending").delete().eq("tg_id", from.id); await ans("Отправляю…");
    const names = await staffNames(); const ppl = await peopleByEmp(t.to_emp ?? []); const card = await taskCard(t, names); const sent: string[] = [], lost: string[] = [];
    for (const e of t.to_emp ?? []) { const p = ppl.find((x) => x.emp_id === e); const r: V = p ? await dm(p.tg_id, "🔔 <b>Новое задание!</b>\n\n" + card, taskKb(t)) : { ok: false };
      if (r.ok && p) { sent.push(names[e] ?? e); for (const it of t.items ?? []) await sendItem(p.tg_id, it); } else lost.push(names[e] ?? e); }
    await log(null, from.id, "task", { id: t.id });
    await edit(msg.chat.id, msg.message_id, "📨 Отправлено");
    return dm(from.id, `📨 <b>Задание №${t.id} отправлено</b>` + (sent.length ? `\n✅ ${sent.map(esc).join(", ")}` : "") + (lost.length ? `\n⚠️ Не дошло — не подключены к боту: ${lost.map(esc).join(", ")}\n(им нужно написать боту /start)` : "") + "\n\nКогда отметят — придёт сюда."); }
  if (k === "tk") { const { data: t } = await db.from("mb_tasks").select("*").eq("id", +a).maybeSingle(); if (!t) return ans("Не найдено");
    if (!(t.to_emp ?? []).includes(me.emp_id)) return ans("Это задание не для тебя", true);
    const done = { ...(t.done ?? {}), [me.emp_id]: { st: b, at: new Date().toISOString() } }; await db.from("mb_tasks").update({ done }).eq("id", t.id);
    const names = await staffNames(); await ans(b === "ok" ? "✅ Отмечено" : "❌ Отмечено");
    await edit(msg.chat.id, msg.message_id, await taskCard({ ...t, done }, names) + `\n\n${b === "ok" ? "✅ Ты отметил: выполнено" : "❌ Ты отметил: не выполнено"} · ${nowHM()}`);
    if (t.by_tg) await dm(t.by_tg, `${b === "ok" ? "✅" : "❌"} <b>${esc(me.name)}</b> ${b === "ok" ? "выполнил" : "не выполнил"} задание №${t.id}\n<i>${esc(String(t.title ?? "").slice(0, 200))}</i>`);
    if (b === "no") { await db.from("mb_pending").upsert({ tg_id: from.id, num: "task", kind: "task_no", data: { tid: t.id }, at: new Date().toISOString() });
      await dm(from.id, "💬 Напиши коротко, почему не получилось — передам менеджеру."); }
    return; }
  if (k === "tl") { if (!isMgr(me)) return ans(); await ans();
    const { data: T } = await db.from("mb_tasks").select("*").eq("by_tg", from.id).neq("status", "draft").order("id", { ascending: false }).limit(10);
    if (!(T ?? []).length) return dm(from.id, "📋 Отправленных заданий пока нет.");
    const names = await staffNames(); return dm(from.id, "📋 <b>Отправленные задания</b>\n\n" + (await Promise.all((T ?? []).map((t: V) => taskCard(t, names)))).join("\n\n")); }
  if (k === "nz") { if (!isMgr(me)) return ans("🔐 Заказы создают менеджеры", true);
    return toDm(await dm(from.id, "✍️ Впиши номер заказа, например <code>291</code> — тема создастся в группе.", undefined, { reply_markup: pmOf(me) })); }
  if (k === "lo") return toDm(await dm(from.id, await ordersList(me, false), undefined, { reply_markup: pmOf(me) }));
  if (k === "cl") { if (!isMgr(me)) return ans("🔐 Только для менеджеров", true);
    const [t, kb] = await crmListMsg(+a || 0);
    if (b === "e" && !inGroup) { await ans(); return edit(msg.chat.id, msg.message_id, t, kb); }
    return toDm(await dm(from.id, t, kb)); }
  if (k === "mk") { if (!isMgr(me)) return ans("🔐 Темы создают менеджеры", true);
    const ex = await getOrder(a); if (ex) return ans(`Тема №${a} уже есть`, true);
    const { data: claimed } = await db.rpc("mb_claim", { p_num: a }); if (!claimed) return ans("⏳ Уже создаётся…", true);
    await ans(`⏳ Создаю тему №${a}…`);
    const g = await getGroup(); if (!g) { await db.from("mb_claims").delete().eq("num", a); return; }
    const { data: crm } = await db.rpc("mb_order", { p_num: a });
    const o = await createTopic(g.chat_id, a, "", from.id, me.emp_id ?? null, crm, false);
    if (!o) { await db.from("mb_claims").delete().eq("num", a); return dm(from.id, "⚠️ Не смог создать тему. Дай боту права администратора с «Управлением темами»."); }
    const [t, kb] = await crmListMsg(+b || 0); if (msg.chat.type === "private") await edit(msg.chat.id, msg.message_id, t, kb);
    return dm(from.id, `✅ Тема создана: <a href="${topicLink(o)}">${esc(o.title)}</a>`); }
  if (k === "gh") { const bu = await tg("getMe", {}); return tg("answerCallbackQuery", { callback_query_id: q.id, url: `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=help` }); }
  if (k === "fx") {
    const { data: f } = await db.from("mb_fixes").select("*").eq("id", +a).maybeSingle(); if (!f) return ans();
    if (f.done) { await tg("deleteMessage", { chat_id: msg.chat.id, message_id: msg.message_id }); return ans("Уже закрыто ✅"); }
    await db.from("mb_fixes").update({ done: true, done_at: new Date().toISOString() }).eq("id", f.id); await log(f.num, from.id, "fix_done", { id: f.id });
    const { data: hs } = await db.from("mb_settings").select("value").eq("key", "fixes_topic").maybeSingle();
    if (f.hub_mid && hs?.value) await tg("deleteMessage", { chat_id: hs.value.chat_id, message_id: f.hub_mid });
    const o = await getOrder(f.num);
    if (o) { for (const id of f.msg_ids ?? []) await tg("deleteMessage", { chat_id: o.chat_id, message_id: id }); await refreshFixes(o); await maybeClose(o); }
    return ans("Закрыто ✅");
  }
  if (k === "pf") { const { data: p } = await db.from("mb_problems").select("*").eq("id", +a).maybeSingle(); if (!p) return ans();
    if (p.by_tg !== from.id && !isMgr(me)) return ans("🔐 Закончить может тот, кто начал", true);
    if (p.status !== "draft") return ans("Уже отправлено ✅");
    const po = await getOrder(p.num); await db.from("mb_pending").delete().eq("tg_id", p.by_tg);
    if (!p.title) { await db.from("mb_problems").delete().eq("id", p.id); if (po) for (const id of p.msg_ids ?? []) await tg("deleteMessage", { chat_id: po.chat_id, message_id: id }); return ans("Отменено — не было описания", true); }
    await db.from("mb_problems").update({ status: "open" }).eq("id", p.id); await ans("Отправлено менеджерам ✅"); await log(p.num, from.id, "problem", { id: p.id });
    if (!po) return;
    for (const id of p.msg_ids ?? []) await tg("deleteMessage", { chat_id: po.chat_id, message_id: id });
    await refreshProbs(po);
    const who = (await person(p.by_tg))?.name ?? from.first_name;
    for (const mg of await managersOf(po)) { await dm(mg.tg_id, probCard({ ...p, status: "open" }, who) + `\n\n<a href="${topicLink(po)}">тема заказа</a>`, probKb(p)); for (const it of p.items ?? []) await sendItem(mg.tg_id, it); }
    return; }
  if (k === "po") { if (!isMgr(me)) return ans("🔐 Только для менеджеров", true); await ans();
    const { data: L } = await db.from("mb_problems").select("*").eq("num", a).in("status", ["open", "postponed"]).order("id");
    if (!(L ?? []).length) return dm(from.id, `По №${esc(a)} открытых проблем нет 🎉`);
    for (const p of L ?? []) await dm(from.id, probCard(p, (await person(p.by_tg))?.name ?? ""), probKb(p)); return; }
  if (k === "ps" || k === "pt" || k === "pr" || k === "pv") { if (!isMgr(me)) return ans("🔐 Только для менеджеров", true);
    const { data: p } = await db.from("mb_problems").select("*").eq("id", +a).maybeSingle(); if (!p) return ans("Не найдено");
    if (k === "pv") { await ans(); for (const it of p.items ?? []) await sendItem(from.id, it); if (!(p.items ?? []).length) await dm(from.id, "Вложений нет"); return; }
    if (k === "pr") { await ans(); return edit(msg.chat.id, msg.message_id, probCard(p) + "\n\n⏰ Когда напомнить?", [[btn("через 1 ч", `pt:${p.id}:1`), btn("через 3 ч", `pt:${p.id}:3`)], [btn("завтра 9:00", `pt:${p.id}:m`), btn("через 3 дня", `pt:${p.id}:72`)], [btn("◀️ Назад", `pt:${p.id}:x`)]]); }
    if (k === "pt") { let at: string | null = p.remind_at;
      if (b === "m") { const t1 = addD(today(), 1); at = new Date(wawToUtc(t1, "09:00")).toISOString(); } else if (b !== "x") at = new Date(Date.now() + (+b) * 3600000).toISOString();
      await db.from("mb_problems").update({ remind_at: at }).eq("id", p.id); await ans(b === "x" ? "" : "⏰ Напомню");
      return edit(msg.chat.id, msg.message_id, probCard({ ...p, remind_at: at }), probKb(p)); }
    const st = b; await db.from("mb_problems").update({ status: st, closed_at: st === "done" || st === "rejected" ? new Date().toISOString() : null, remind_at: st === "postponed" ? p.remind_at : null }).eq("id", p.id);
    await log(p.num, from.id, "problem_" + st, { id: p.id }); await ans(PST[st] + " " + PSTN[st]);
    await edit(msg.chat.id, msg.message_id, probCard({ ...p, status: st }) + ` · ${esc(me.name)}`, st === "postponed" ? probKb(p) : undefined);
    const po = await getOrder(p.num); if (po) await refreshProbs(po); return; }
  const o = await getOrder(a); if (!o) return ans("Заказ не найден");
  if (o.state === "closed") return ans("Заказ уже закрыт 🏁");
  if (k === "ck") {
    if (!CHECK.some(([x]) => x === b)) return ans();
    const { data: ch } = await db.rpc("mb_cycle_check", { p_num: a, p_key: b }); o.checks = ch ?? {};
    await log(a, from.id, "check", { k: b, v: o.checks[b] }); await refreshCheck(o); await ans();
    if (o.checks[b] === "no") { const lbl = CHECK.find(([x]) => x === b)?.[1] ?? b; const mg = await managersOf(o);
      await send(o.chat_id, o.topic_id, `⚠️ <b>№${esc(a)} — не хватает: ${lbl}</b>` + (o.card?.gde ? `\n📦 Где лежит: ${esc(o.card.gde)}` : "") +
        `\n\n${mgTag(mg)} — кто везёт и когда? 🙏`);
      await db.from("mb_events").insert({ num: a, tg_id: from.id, kind: "alert_no", data: { k: b, lbl } }); }
    return;
  }
  if (k === "kt") { if (!isMgr(me)) return ans("🔐 Карточку меняют менеджеры", true); await ans();
    return send(o.chat_id, o.topic_id, KARTA, undefined, { reply_markup: { force_reply: true } }); }
  if (k === "pk") { await ans(); const r = await send(o.chat_id, o.topic_id, `📷 ${mention(me)}, пришли сюда фото упакованного заказа.`);
    await db.from("mb_pending").upsert({ tg_id: from.id, num: a, kind: "pack", data: { mids: r.ok ? [r.result.message_id] : [] }, at: new Date().toISOString() }); return; }
  if (k === "pb") { await ans(); return startProblem(o, me, from.id); }
  if (k === "rd") {
    if (!isMgr(me)) return ans("🔐 Отправку на выезд подтверждает менеджер", true);
    const ch = o.checks ?? {}; const left = CHECK.filter(([x]) => ch[x] !== "ok" && ch[x] !== "na").map(([, l]) => l);
    if (left.length || !o.photo_ok) return ans(`⏳ Ещё не готово: ${[...left, ...(o.photo_ok ? [] : ["фото упаковки"])].join(", ")}`, true);
    o.state = "ready"; o.draft = { readyAt: new Date().toISOString() }; await saveOrder(a, { state: "ready", draft: o.draft }); await log(a, from.id, "ready"); await refreshCheck(o); await ans();
    const names = await staffNames(); const { data: staff } = await db.rpc("mb_staff");
    const [t, kb] = draftKb(o, names, (staff ?? []).filter((e: V) => e.role === "assembler").map((e: V) => e.id));
    const r = await send(o.chat_id, o.topic_id, t, kb); if (r.ok) await saveOrder(a, { msgs: { ...o.msgs, draft: r.result.message_id } }); return;
  }
  if (["td", "tt", "tc", "ts"].includes(k)) {
    if (!isMgr(me)) return ans("🔐 Выезд назначает менеджер", true);
    let d: V = { ...(o.draft ?? {}) };
    if (k !== "ts") { // атомарно: несколько быстрых нажатий не затирают друг друга
      const val = k === "td" ? `${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6, 8)}` : k === "tt" ? `${b.slice(0, 2)}:${b.slice(2, 4)}` : b;
      const { data: nd } = await db.rpc("mb_draft_set", { p_num: a, p_key: k === "td" ? "date" : k === "tt" ? "time" : "crew", p_val: val }); d = nd ?? d;
    }
    o.draft = d;
    if (k === "ts") {
      if (!d.date || !d.time || !(d.crew ?? []).length) return ans("⏳ Выбери дату, время и бригаду", true);
      o.trip = { date: d.date, time: d.time, crew: d.crew, readyAt: d.readyAt, by: from.id, log: {} }; o.state = "trip";
      await saveOrder(a, { trip: o.trip, state: "trip" }); await log(a, from.id, "trip", o.trip); await ans("Назначено 📣");
      await tg("deleteMessage", { chat_id: o.chat_id, message_id: msg.message_id });
      const crewP = await peopleByEmp(d.crew); const names = await staffNames();
      const r = await send(o.chat_id, o.topic_id, tripText(o, crewP, names), tripKb(o));
      if (r.ok) { o.msgs = { ...o.msgs, trip: r.result.message_id }; await saveOrder(a, { msgs: o.msgs }); await tg("pinChatMessage", { chat_id: o.chat_id, message_id: r.result.message_id, disable_notification: true }); }
      const lost = d.crew.filter((e: string) => !crewP.some((p) => p.emp_id === e));
      return send(o.chat_id, o.topic_id, `📣 ${crewP.map(mention).join(", ")}${crewP.length ? " — вы" : "Бригада"} на выезде №${esc(a)}\n📅 <b>${dLabel(d.date)} в ${esc(d.time)}</b>\n\n📌 Адрес и всё остальное — в закрепе темы.` +
        (lost.length ? `\n\n⚠️ Не подключены к боту: ${lost.map((e: string) => esc(names[e] ?? e)).join(", ")} — им нужно написать боту /start` : ""));
    }
    const names = await staffNames(); const { data: staff } = await db.rpc("mb_staff");
    const [t, kb] = draftKb(o, names, (staff ?? []).filter((e: V) => e.role === "assembler").map((e: V) => e.id));
    await edit(o.chat_id, msg.message_id, t, kb); return ans();
  }
  if (["go", "at", "dn", "ms", "mn", "mf", "mo"].includes(k)) {
    const crewOk = isMgr(me) || (o.trip?.crew ?? []).includes(me.emp_id); if (!crewOk) return ans("🔐 Эти кнопки — для бригады этого выезда", true);
    if (k === "go" || k === "at") { const { data: tr } = await db.rpc("mb_trip_log", { p_num: a, p_key: k, p_val: nowHM() }); if (tr) o.trip = tr; await log(a, from.id, k); await refreshTrip(o); return ans(k === "go" ? "🚗 Отмечено: выехали" : "📍 Отмечено: на месте"); }
    if (k === "ms") { await ans(); return startMiss(o, me, from.id); }
    if (k === "mn") { const sum = (o.card?.zabrat ?? "").match(/[\d\s]+(?:[.,]\d+)?/); await ans();
      const kb = [[...(sum ? [btn(`✅ ${sum[0].trim()} zł`, `mf:${a}`)] : []), btn("✏️ Другая сумма", `mo:${a}`)]];
      return send(o.chat_id, o.topic_id, `💶 ${mention(me)}, сколько получил от клиента?`, kb); }
    if (k === "mf") { const n = parseFloat(((o.card?.zabrat ?? "").match(/[\d\s]+(?:[.,]\d+)?/) ?? ["0"])[0].replace(/\s/g, "").replace(",", "."));
      o.money_got = n; await saveOrder(a, { money_got: n }); await log(a, from.id, "money", { n }); await tg("deleteMessage", { chat_id: o.chat_id, message_id: msg.message_id });
      await send(o.chat_id, o.topic_id, `💶 Получено <b>${n} zł</b> · ${esc(me.name)}`); await refreshTrip(o); return ans(); }
    if (k === "mo") { await db.from("mb_pending").upsert({ tg_id: from.id, num: a, kind: "money", at: new Date().toISOString() }); await tg("deleteMessage", { chat_id: o.chat_id, message_id: msg.message_id }); await ans();
      return send(o.chat_id, o.topic_id, `🔢 ${mention(me)}, напиши сумму цифрами, например: <code>1420</code>`); }
    if (k === "dn") { const { data: tr } = await db.rpc("mb_trip_log", { p_num: a, p_key: "done", p_val: nowHM() }); if (tr) o.trip = tr; o.state = "done"; o.trip = { ...o.trip, doneAt: o.trip?.doneAt ?? new Date().toISOString() }; await saveOrder(a, { state: "done", trip: o.trip }); await log(a, from.id, "done");
      await refreshTrip(o); await ans("🏁 Отмечено");
      const { count } = await db.from("mb_fixes").select("id", { count: "exact", head: true }).eq("num", a).eq("done", false);
      if (count) { await refreshFixes(o); const mg = await managersOf(o); await send(o.chat_id, o.topic_id, `🏁 <b>Монтаж готов</b>, но осталось доделок: ${count}\n\n${mgTag(mg)} — назначь, кто и когда их закроет 👇`); }
      return maybeClose(o); }
  }
  return ans();
}

// ── CRM → бот: новые темы после доплаты, обновление карточек, бригада из календаря монтажа ──
async function assignTrip(o: V, dates: string[], time: string, crew: string[], sig: string) {
  const first = !o.trip;
  o.trip = { ...(o.trip ?? {}), date: dates[0], dates, time, crew, sig, src: "crm", readyAt: o.trip?.readyAt ?? o.draft?.readyAt ?? new Date().toISOString(), log: o.trip?.log ?? {} };
  if (o.state !== "done") o.state = "trip";
  await saveOrder(o.num, { trip: o.trip, state: o.state }); await log(o.num, null, "trip_crm", { dates, time, crew });
  const crewP = await peopleByEmp(crew); const names = await staffNames();
  if (o.msgs?.trip) await refreshTrip(o);
  else { const r = await send(o.chat_id, o.topic_id, tripText(o, crewP, names), tripKb(o));
    if (r.ok) { o.msgs = { ...o.msgs, trip: r.result.message_id }; await saveOrder(o.num, { msgs: o.msgs }); await tg("pinChatMessage", { chat_id: o.chat_id, message_id: r.result.message_id, disable_notification: true }); } }
  await refreshCheck(o);
  const lost = crew.filter((e) => !crewP.some((p) => p.emp_id === e));
  const when = `📅 <b>${dates.map(dLabel).join(", ")}${time ? " · " + esc(time) : ""}</b>`;
  await send(o.chat_id, o.topic_id, (first ? `📣 ${crewP.map(mention).join(", ")}${crewP.length ? " — вы" : "Бригада"} на монтаже №${esc(o.num)}\n${when}\n\n📌 Адрес, сумма и всё остальное — в закрепе темы.`
    : `🔄 <b>Изменения по монтажу №${esc(o.num)}</b>\n${when}\n👷 ${crewP.map(mention).join(", ") || crew.map((e) => esc(names[e] ?? e)).join(", ")}\n\n📌 Подробности — в закрепе.`) +
    (lost.length ? `\n\n⚠️ Не подключены к боту: ${lost.map((e) => esc(names[e] ?? e)).join(", ")} — им нужно написать боту /start` : ""));
}
async function syncCrm() {
  const g = await getGroup(); if (!g) return 0; let n = 0;
  const { data: paid } = await db.rpc("mb_crm_paid");
  for (const c of (paid ?? []) as V[]) {
    if (await getOrder(c.num)) continue;
    const { data: claimed } = await db.rpc("mb_claim", { p_num: c.num }); if (!claimed) continue;
    const o = await createTopic(g.chat_id, c.num, "", null, c.mgr ?? null, c, true);
    if (!o) { await db.from("mb_claims").delete().eq("num", c.num); continue; }
    for (const p of await managersOf(o)) await dm(p.tg_id, `🆕 <b>№${esc(c.num)} ${esc(c.client ?? "")}</b> — доплата получена, <a href="${topicLink(o)}">тема создана</a>`); n++;
  }
  const { data: L } = await db.from("mb_orders").select("*").neq("state", "closed");
  if (!L?.length) return n;
  const nums = L.map((o) => o.num);
  const { data: crmL } = await db.rpc("mb_crm_orders", { p_nums: nums });
  const { data: plan } = await db.rpc("mb_plan_items", { p_nums: nums });
  const t0 = today();
  for (const o of L as V[]) {
    const c = ((crmL ?? []) as V[]).find((x) => x.num === o.num);
    if (c && !c.deleted) { const card = mergeCard(o.card, c);
      if (JSON.stringify(card) !== JSON.stringify(o.card ?? {})) { o.card = card; await saveOrder(o.num, { card }); await refreshCard(o); if (o.msgs?.trip) await refreshTrip(o); n++; } }
    if (o.state === "done") continue;
    const items = ((plan ?? []) as V[]).filter((i) => i.order === o.num && (i.crew ?? []).length && String(i.date) >= t0).sort((x, y) => String(x.date).localeCompare(String(y.date)));
    if (!items.length) continue;
    const dates = [...new Set(items.map((i) => String(i.date)))]; const crew = [...new Set(items.flatMap((i) => i.crew as string[]))];
    const time = String(items[0].time || c?.f?.montageTime || "");
    const sig = JSON.stringify([dates, crew, time]); if (o.trip?.sig === sig) continue;
    await assignTrip(o, dates, time, crew, sig); n++;
  }
  return n;
}

// ── расписание: напоминание накануне 18:00, повтор упоминаний по «❌ нет» ──
async function cron() {
  const hm = nowHM(), t1 = addD(today(), 1); let n = await syncCrm();
  // один раз убрать нижнюю клавиатуру из группы: группа — для тем, работа с ботом — в личке
  const g = await getGroup();
  if (g) { const { data: kf } = await db.from("mb_settings").select("value").eq("key", "group_kb").maybeSingle();
    if (kf?.value !== `dm3:${g.chat_id}`) { const r = await sendGM(g.chat_id, null);
      if (r.ok) await db.from("mb_settings").upsert({ key: "group_kb", value: `dm3:${g.chat_id}` }); } }
  // открытым темам: обновить карточки (новые кнопки) и дать постоянные кнопки внизу — один раз
  const { data: U } = await db.from("mb_orders").select("*").neq("state", "closed");
  for (const o of (U ?? []) as V[]) { if (o.msgs?.tk) continue; await refreshCheck(o); await refreshTrip(o); await sendTK(o); n++; }
  const { data: L } = await db.from("mb_orders").select("*").eq("state", "trip");
  if (hm >= "18:00" && hm < "21:00") for (const o of L ?? []) {
    const ds: string[] = o.trip?.dates?.length ? o.trip.dates : [o.trip?.date];
    if (!ds.includes(t1) || o.trip?.reminded === t1) continue;
    const crewP = await peopleByEmp(o.trip.crew ?? []);
    await send(o.chat_id, o.topic_id, `⏰ <b>Напоминание</b>\n\n${crewP.map(mention).join(", ")} — завтра${o.trip.time ? ` в <b>${esc(o.trip.time)}</b>` : ""} монтаж №${esc(o.num)}` +
      (o.card?.adres ? `\n📍 ${esc(o.card.adres)}` : "") + "\n\n📌 Всё по заказу — в закрепе темы.");
    await saveOrder(o.num, { trip: { ...o.trip, reminded: t1 } }); n++;
  }
  // ⏰ напоминания по проблемам — менеджерам в личку
  const { data: PR } = await db.from("mb_problems").select("*").lte("remind_at", new Date().toISOString()).in("status", ["open", "postponed"]);
  for (const p of PR ?? []) { const po = await getOrder(p.num); await db.from("mb_problems").update({ remind_at: null }).eq("id", p.id);
    for (const mg of po ? await managersOf(po) : []) await dm(mg.tg_id, "⏰ <b>Напоминание</b>\n" + probCard({ ...p, remind_at: null }), probKb(p)); n++; }
  // ☀️ утренний бриф в тему заказа (раз в день, 07:30–09:00)
  if (hm >= "07:30" && hm < "09:00") { const t0 = today();
    const { data: B } = await db.from("mb_orders").select("*").in("state", ["trip", "done"]);
    for (const o of (B ?? []) as V[]) { const t = o.trip ?? {}; const ds: string[] = (t.dates?.length ? t.dates : [t.date]).filter(Boolean);
      if (!ds.length || ds[0] > t0 || t.brief === t0) continue;
      const { count: fx } = await db.from("mb_fixes").select("id", { count: "exact", head: true }).eq("num", o.num).eq("done", false);
      const { count: pc } = await db.from("mb_problems").select("id", { count: "exact", head: true }).eq("num", o.num).in("status", ["open", "postponed"]);
      if (o.state === "done" && !fx && !pc) continue;
      const lg = t.log ?? {}; const names = await staffNames(); const day = ds.filter((d) => d <= t0).length;
      await send(o.chat_id, o.topic_id, `☀️ <b>Бриф · №${esc(o.num)}</b>${ds.includes(t0) ? ` · день ${day} из ${ds.length}` : ""}\n${LINE}\n` +
        `📅 ${ds.map(dLabel).join(", ")}${t.time ? " · " + esc(t.time) : ""}\n${workLine(o)}\n👷 ${(t.crew ?? []).map((e: string) => esc(names[e] ?? e)).join(", ") || "—"}\n\n` +
        `${lg.go ? "✅" : "⬜"} Выехали · ${lg.at ? "✅" : "⬜"} На месте · ${o.money_got != null ? "✅" : "⬜"} Деньги · ${lg.done ? "✅" : "⬜"} Готово\n` +
        `🔧 Доделок открыто: ${fx ?? 0} · ⚠️ Проблем: ${pc ?? 0}`, undefined, { disable_notification: true });
      await saveOrder(o.num, { trip: { ...t, brief: t0 } }); n++; } }
  // 🛠 ответы по правкам бота (статус ставит плановая задача Claude)
  const FBH: Record<string, string> = { in_work: "🔧 <b>Правка в работе</b>", done: "✅ <b>Правка готова</b>", rejected: "🙅 <b>Правку делать не будем</b>", need_owner: "⏳ <b>Правку передал руководителю на решение</b>" };
  const { data: FB } = await db.from("mb_feedback").select("*").in("status", Object.keys(FBH)).eq("notified", false);
  for (const f of FB ?? []) {
    await dm(f.tg_id, `${FBH[f.status]} · #${f.id}\n«${esc(f.what)}»${f.answer ? "\n\n" + esc(f.answer) : ""}`);
    if (f.status === "done" || f.status === "rejected") { const { data: own } = await db.from("mb_people").select("*").eq("role", "owner");
      for (const p of own ?? []) if (p.tg_id !== f.tg_id || f.status === "done") await dm(p.tg_id, `🛠 <b>Правка #${f.id}</b> ${f.status === "done" ? "✅ сделана" : "🙅 отклонена"}${f.version ? " · " + esc(f.version) : ""}\nОт: ${esc(f.name ?? "")}\n📝 ${esc(f.summary || f.what)}${f.answer ? "\n\n🔧 " + esc(f.answer) : ""}`,
        f.status === "done" ? [[btn("↩️ Откатить", `fbr:${f.id}`)]] : undefined, { disable_notification: true }); }
    if (f.status === "need_owner") { const { data: own } = await db.from("mb_people").select("*").eq("role", "owner");
      for (const p of own ?? []) if (p.tg_id !== f.tg_id) await dm(p.tg_id, `🛠 <b>Правка #${f.id} — нужно твоё решение</b>\nОт: ${esc(f.name ?? "")}\n«${esc(f.what)}»${f.answer ? "\n\n" + esc(f.answer) : ""}`); }
    await db.from("mb_feedback").update({ notified: true }).eq("id", f.id); n++;
  }
  // «❌ нет» висит 3 часа без «✅» — один повтор владельцу
  const { data: al } = await db.from("mb_events").select("*").eq("kind", "alert_no").lt("at", new Date(Date.now() - 3 * 3600000).toISOString()).gt("at", new Date(Date.now() - 24 * 3600000).toISOString());
  for (const e of al ?? []) {
    if (e.data?.reminded) continue; const o = await getOrder(e.num); if (!o || (o.checks ?? {})[e.data.k] !== "no") continue;
    const { data: owners } = await db.from("mb_people").select("*").eq("role", "owner");
    await send(o.chat_id, o.topic_id, `⏳ <b>№${esc(o.num)} — «${esc(e.data.lbl)}» всё ещё нет</b> (больше 3 часов)\n\n${(owners ?? []).map(mention).join(", ")}, нужно решение 🙏`);
    await db.from("mb_events").update({ data: { ...e.data, reminded: true } }).eq("id", e.id); n++;
  }
  return n;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const url = new URL(req.url);
  const { data: s } = await db.from("mb_settings").select("value").eq("key", "webhook_secret").single();
  const secret = String(s?.value ?? "");
  if (url.searchParams.has("setup") || url.searchParams.has("cron")) {
    if (!secret || req.headers.get("x-setup") !== secret) return new Response("forbidden", { status: 403 });
    if (!TOKEN && url.searchParams.has("setup")) return Response.json({ ok: false, error: "MB_BOT_TOKEN не задан" });
    if (url.searchParams.has("cron")) return Response.json({ ok: true, sent: await cron() });
    const hook = `${Deno.env.get("SUPABASE_URL")}/functions/v1/montage-bot`;
    const me = await tg("getMe", {});
    const r = await tg("setWebhook", { url: hook, secret_token: secret, allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
    await tg("setMyCommands", { commands: [{ command: "menu", description: "🎛 Меню с кнопками" }, { command: "zakaz", description: "➕ Новый заказ: /zakaz 291" }, { command: "karta", description: "✏️ Изменить карточку заказа" }, { command: "help", description: "📖 Видео и обучение" }, { command: "start", description: "👤 Кто я" }] });
    return Response.json({ ok: r.ok, bot: me.result?.username, webhook: r.description });
  }
  if (req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("forbidden", { status: 403 });
  const u = await req.json().catch(() => null);
  try { if (u?.message) await onMessage(u.message); else if (u?.callback_query) await onCallback(u.callback_query); }
  catch (e) { console.error("update", e instanceof Error ? e.stack : e); }
  return new Response("ok");
});
