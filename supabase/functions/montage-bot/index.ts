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
//   группа: /setup — подключить группу и закрепить меню; /menu — меню; /zakaz 291 — тема заказа
//   тема:   /karta — шаблон карточки; PDF — версии «ФИНАЛ vN»
import { createClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
type V = Record<string, any>;
const TOKEN = Deno.env.get("MB_BOT_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TZ = "Europe/Warsaw";
const DEMO_URL = "https://garno-crm.vercel.app/montage-bot-demo.mp4";
const MANAGERS = [["Oleh", "Олег", "owner"], ["Dmytro", "Dmytro", "manager"], ["Danya", "Даня", "manager"], ["Taras", "Taras", "manager"], ["Mateusz", "Mateusz", "manager"]];
const CHECK = [["korp", "Корпуса"], ["fas", "Фасады"], ["furn", "Фурнитура"], ["ruch", "Ручки"], ["cargo", "Карго"], ["blat", "Столешница"]];
const CARD_KEYS: [string, string, RegExp, string][] = [
  ["sostav", "Состав", /^(состав|что)/i, "🧩"], ["adres", "Адрес", /^адрес/i, "📍"], ["etazh", "Этаж / лифт", /^(этаж|лифт)/i, "🏢"],
  ["vremya", "Клиент ждёт", /^(время|клиент ждёт|ждёт)/i, "🕘"], ["zabrat", "Забрать у клиента", /^(забрать|деньги|сумма)/i, "💶"],
  ["gde", "Где лежит", /^где/i, "📦"], ["vzyat", "Взять с собой", /^взять/i, "🧰"], ["srok", "Сборка в цеху до", /^(срок|сдать|сборка)/i, "⏳"],
];
const LINE = "━━━━━━━━━━━━━━";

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
const nowHM = () => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date());

// ── заказ ──
async function getOrder(num: string): Promise<V | null> { const { data } = await db.from("mb_orders").select("*").eq("num", num).maybeSingle(); return data; }
async function saveOrder(num: string, patch: V) { await db.from("mb_orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("num", num); }
async function log(num: string | null, tg_id: number | null, kind: string, data: V = {}) { await db.from("mb_events").insert({ num, tg_id, kind, data }); }

function cardText(o: V): string {
  const c = o.card ?? {};
  const rows = CARD_KEYS.filter(([k]) => c[k]).map(([k, l, , ic]) => `${ic} <b>${l}:</b> ${esc(c[k])}`);
  return `📌 <b>Заказ №${esc(o.num)}${c.client ? " · " + esc(c.client) : ""}</b>\n${LINE}\n` +
    (c.phone ? `📞 ${esc(c.phone)}\n` : "") + (c.mgr ? `👤 Менеджер: ${esc(c.mgr)}\n` : "") +
    (rows.length ? "\n" + rows.join("\n") : "\n✏️ <i>Карточка пока пустая — нажми «Изменить карточку» и впиши адрес, этаж и сумму.</i>");
}
const ST: Record<string, string> = { "": "⬜", ok: "✅", no: "❌" };
function checkMsg(o: V): [string, V[][]] {
  const ch = o.checks ?? {}; const all = CHECK.every(([k]) => ch[k] === "ok" || ch[k] === "na");
  const ready = all && o.photo_ok;
  const missing = CHECK.filter(([k]) => ch[k] === "no").map(([, l]) => l);
  const text = `🛠 <b>Сборка в цеху · №${esc(o.num)}</b>\n${LINE}\nОтмечай по готовности — каждое нажатие меняет статус:\n⬜ не проверено → ✅ готово → ❌ нет` +
    (missing.length ? `\n\n❌ <b>Не хватает:</b> ${missing.join(", ")}` : "") +
    (o.state === "shop" ? (ready ? "\n\n🟢 Всё готово — менеджер может отправлять на выезд" : "") : "\n\n🚚 <b>Передан на выезд</b>");
  const rows: V[][] = [];
  for (let i = 0; i < CHECK.length; i += 2) rows.push(CHECK.slice(i, i + 2).map(([k, l]) => btn(`${ST[ch[k] ?? ""] ?? "⬜"} ${l}`, `ck:${o.num}:${k}`)));
  rows.push([btn(o.photo_ok ? "✅ Фото упаковки есть" : "📷 Фото упаковки", `pk:${o.num}`)]);
  if (o.state === "shop") rows.push([btn(ready ? "🚚 Готов к выезду" : "🔒 Готов к выезду (не всё отмечено)", `rd:${o.num}`)]);
  return [text, rows];
}
const cardKb = (o: V): V[][] => [[btn("✏️ Изменить карточку", `kt:${o.num}`)]];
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
const PM = { keyboard: [[{ text: "📋 Мои выезды" }, { text: "🗂 Активные заказы" }], [{ text: "📖 Обучение" }, { text: "👤 Кто я" }]], resize_keyboard: true, is_persistent: true };
const MENU_TEXT = "🎛 <b>Меню монтажей</b>\n\n➕ <b>Новый заказ</b> — создать тему заказа\n🗂 <b>Активные заказы</b> — что сейчас в работе\n📖 <b>Обучение</b> — как пользоваться ботом";
const groupMenu = (): V[][] => [[btn("➕ Новый заказ", "nz"), btn("🗂 Активные заказы", "lo")], [btn("📖 Обучение", "gh")]];
async function refreshCheck(o: V) { if (!o.msgs?.check) return; const [t, kb] = checkMsg(o); await edit(o.chat_id, o.msgs.check, t, kb); }
async function refreshCard(o: V) { if (!o.msgs?.card) return; await edit(o.chat_id, o.msgs.card, cardText(o), cardKb(o)); }

function tripText(o: V, crewP: V[], names: Record<string, string>): string {
  const t = o.trip ?? {}, c = o.card ?? {};
  const who = (t.crew ?? []).map((e: string) => { const p = crewP.find((x) => x.emp_id === e); return p ? mention(p) : esc(names[e] ?? e); }).join(", ");
  const st = t.log ?? {};
  const prog = [st.go ? `🚗 Выехали — ${st.go}` : "", st.at ? `📍 На месте — ${st.at}` : "", o.money_got != null ? `💶 Получено — ${o.money_got} zł` : "", st.done ? `✅ Монтаж готов — ${st.done}` : ""].filter(Boolean);
  return `🚚 <b>Выезд №${esc(o.num)}</b>\n📅 <b>${dLabel(t.date)} · ${esc(t.time)}</b>\n${LINE}\n` +
    (c.adres ? `📍 ${esc(c.adres)} · <a href="https://maps.google.com/?q=${encodeURIComponent(c.adres)}">открыть карту</a>\n` : "📍 <i>адрес не заполнен</i>\n") +
    (c.etazh ? `🏢 ${esc(c.etazh)}\n` : "") + (c.vremya ? `🕘 Клиент ждёт: ${esc(c.vremya)}\n` : "") +
    `👷 Бригада: ${who || "—"}\n` + (c.zabrat ? `💶 <b>Забрать: ${esc(c.zabrat)}</b>\n` : "") + (c.vzyat ? `🧰 Взять: ${esc(c.vzyat)}\n` : "") +
    (prog.length ? `\n<b>Ход работ</b>\n${prog.join("\n")}` : "\n👇 Отмечайте кнопками по ходу работы");
}
function tripKb(o: V): V[][] {
  const st = o.trip?.log ?? {}; if (st.done) return [];
  return [[btn(st.go ? `✅ Выехали ${st.go}` : "🚗 Выехали", `go:${o.num}`), btn(st.at ? `✅ На месте ${st.at}` : "📍 На месте", `at:${o.num}`)],
    [btn("⚠️ Не хватает…", `ms:${o.num}`), btn(o.money_got != null ? `✅ ${o.money_got} zł` : "💶 Деньги получил", `mn:${o.num}`)],
    [btn("🏁 Монтаж готов", `dn:${o.num}`)]];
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
    "👷 <b>Сборщик · 1 из 4</b>\n🗂 <b>Где всё лежит</b>\n\nВсе монтажи — в группе «GARNO · Монтажи».\nОдин заказ = одна тема 📁\n\n🔔 Когда тебя ставят на выезд, бот отмечает тебя — уведомление придёт, даже если группа на беззвучном.\n\n📌 Всё про выезд — в закрепе темы:\n• адрес и карта\n• этаж и лифт\n• во сколько ждёт клиент\n• сколько забрать\n• что взять с собой",
    "👷 <b>Сборщик · 2 из 4</b>\n🛠 <b>Сборка в цеху</b>\n\nВ теме заказа есть чек-лист. Нажимай по готовности:\n⬜ → ✅ готово → ❌ нет\n\n❌ — бот сразу зовёт менеджера\n✅ — ставь и для того, чего нет в заказе (например, карго)\n📷 — нажми «Фото упаковки» и пришли фото в тему",
    "👷 <b>Сборщик · 3 из 4</b>\n🚚 <b>На выезде</b>\n\nКнопки под карточкой выезда:\n\n🚗 <b>Выехали</b> — выезжаете из цеха\n📍 <b>На месте</b> — приехали к клиенту\n⚠️ <b>Не хватает…</b> — чего-то нет или надо доделать\n💶 <b>Деньги получил</b> — клиент заплатил\n🏁 <b>Монтаж готов</b> — всё собрано",
    "👷 <b>Сборщик · 4 из 4</b>\n💡 <b>Важно</b>\n\n⏰ Вечером накануне бот напомнит, куда и во сколько ехать.\n👆 Жми кнопки сразу — менеджер видит, где бригада, и не звонит лишний раз.\n🔕 Нет уведомлений? Проверь, что выбрал своё имя в /start.\n\n🎉 Готово! Вопросы — менеджеру в теме заказа.",
  ],
  mgr: [
    "👤 <b>Менеджер · 1 из 5</b>\n➕ <b>Новый заказ</b>\n\nВ меню группы нажми «➕ Новый заказ» и ответь номером:\n<code>291 Варшава</code>\n(или командой <code>/zakaz 291</code>)\n\nБот сам:\n📁 создаст тему «№291 Клиент»\n📌 закрепит карточку — клиент, телефон, срок из CRM\n🛠 пришлёт чек-лист цеха",
    "👤 <b>Менеджер · 2 из 5</b>\n✏️ <b>Карточка заказа</b>\n\nНажми «✏️ Изменить карточку» и ответь строками — только то, что меняешь:\n\n<code>адрес: Tytoniowa 20/16, Warszawa\nэтаж: 4, лифт есть\nвремя: с 9:00\nзабрать: 1420 zł\nгде лежит: ручки — салон\nвзять: силикон\nсдать до: 17.12</code>\n\n📌 Карточка в закрепе обновится сама.",
    "👤 <b>Менеджер · 3 из 5</b>\n📄 <b>PDF проекта</b>\n\nПросто кинь PDF в тему 📎\n\n✅ Бот подпишет его «ФИНАЛ v1» и закрепит.\n🔁 Новый PDF станет v2, а старый — «⛔ Устарел».\n\nБригада не перепутает версии 👍",
    "👤 <b>Менеджер · 4 из 5</b>\n🚚 <b>Назначение выезда</b>\n\n1️⃣ Цех отметил всё ✅ и прислал 📷 фото упаковки\n2️⃣ Жмёшь «🚚 Готов к выезду»\n3️⃣ Выбираешь дату, время и сборщиков\n4️⃣ Жмёшь «📣 Назначить выезд»\n\n🔔 Бот закрепит выезд и отметит каждого сборщика.",
    "👤 <b>Менеджер · 5 из 5</b>\n🔧 <b>Доделки и закрытие</b>\n\n⚠️ Бригада нажала «Не хватает…» → тебе придёт упоминание, а доделка попадёт в закреп «🔧 Доделки».\n✅ Сделали — нажми на доделку.\n\n🏁 Монтаж готов и доделок нет → бот сам закроет тему.\n⏳ ❌ в чек-листе дольше 3 часов → бот напомнит Олегу.",
  ],
};
function guideMsg(role: string, i: number): [string, V[][]] {
  const L = GUIDE[role] ?? GUIDE.crew; const n = Math.max(0, Math.min(i, L.length - 1));
  const nav: V[] = [];
  if (n > 0) nav.push(btn("◀️ Назад", `gd:${role}:${n - 1}`));
  if (n < L.length - 1) nav.push(btn("Дальше ▶️", `gd:${role}:${n + 1}`));
  const other = role === "mgr" ? btn("👷 Обучение для сборщика", "gd:crew:0") : btn("👤 Обучение для менеджера", "gd:mgr:0");
  return [L[n], [nav, [other]].filter((r) => r.length)];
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
  const cmd = text.match(/^\/(\w+)(?:@\w+)?\s*(.*)$/s);
  if (cmd) {
    const [, c, arg] = cmd;
    if (c === "setup") {
      if (!isMgr(me)) return send(chat.id, topic, "🔐 Сначала привяжись в личке бота: напиши /start и выбери своё имя (как менеджер).");
      if (!chat.is_forum) return send(chat.id, topic, "⚙️ Включи в настройках группы «Темы» (Topics), потом снова /setup.");
      await db.from("mb_settings").upsert({ key: "group", value: { chat_id: chat.id, title: chat.title } });
      await send(chat.id, topic, `✅ <b>Группа подключена!</b>\n«${esc(chat.title)}» — теперь здесь живут все монтажи.`);
      const mm = await send(chat.id, topic, MENU_TEXT, groupMenu());
      if (mm.ok) await tg("pinChatMessage", { chat_id: chat.id, message_id: mm.result.message_id, disable_notification: true }); return;
    }
    if (c === "zakaz") return onZakaz(m, me, arg.trim());
    if (c === "karta") { const o = topic ? await orderByTopic(chat.id, topic) : null; if (!o) return send(chat.id, topic, "📁 Эта команда работает внутри темы заказа.");
      return send(chat.id, topic, KARTA, undefined, { reply_markup: { force_reply: true } }); }
    if (c === "menu") return send(chat.id, topic, MENU_TEXT, groupMenu());
    if (c === "help" || c === "start" || c === "obuchenie") { const bu = await tg("getMe", {});
      return send(chat.id, topic, "🤖 <b>Бот монтажей</b>\n\n➕ Новый заказ — кнопкой в меню или <code>/zakaz 291</code>\n✏️ Карточка — кнопкой под карточкой заказа\n📄 PDF — просто кинь файл в тему\n\n📖 Видео и полное обучение — в личке бота 👇",
        [[{ text: "📖 Открыть обучение", url: `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=help` }]]); }
  }
  if (m.reply_to_message?.from?.is_bot && (m.reply_to_message.text ?? "").startsWith("➕ Новый заказ") && text) return onZakaz(m, me, text);
  if (!topic) return;
  const o = await orderByTopic(chat.id, topic); if (!o) return;
  // ожидаемый ответ
  const { data: pend } = await db.from("mb_pending").select("*").eq("tg_id", from.id).eq("num", o.num).maybeSingle();
  if (pend && Date.now() - Date.parse(pend.at) < 3 * 3600000) {
    if (pend.kind === "pack" && m.photo) { await db.from("mb_pending").delete().eq("tg_id", from.id); o.photo_ok = true; await saveOrder(o.num, { photo_ok: true }); await log(o.num, from.id, "pack_photo");
      await refreshCheck(o); return tg("setMessageReaction", { chat_id: chat.id, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👍" }] }); }
    if (pend.kind === "miss" && (text || m.photo)) { await db.from("mb_pending").delete().eq("tg_id", from.id);
      const photo = m.photo ? m.photo[m.photo.length - 1].file_id : null;
      await db.from("mb_fixes").insert({ num: o.num, text: (text || "см. фото").slice(0, 300), photo, by_tg: from.id }); await log(o.num, from.id, "missing", { text });
      const mg = await managersOf(o);
      await send(chat.id, topic, `🔧 <b>Новая доделка</b>\n${esc(text || "см. фото")}\n\n${mg.map(mention).join(", ")} — кто везёт и когда? 🙏`, undefined, { reply_to_message_id: m.message_id });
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
async function onZakaz(m: V, me: V | null, arg: string) {
  const chat = m.chat, topic = m.message_thread_id ?? null;
  if (!isMgr(me)) return send(chat.id, topic, "🔐 Заказы создают менеджеры. Привязаться — /start в личке бота.");
  const num = (arg.match(/\d{1,5}/) ?? [""])[0]; if (!num) return send(chat.id, topic, "🔢 Напиши номер заказа, например: <code>/zakaz 291</code>");
  const ex = await getOrder(num);
  if (ex) return send(chat.id, topic, `📁 Тема №${num} уже есть — <a href="${topicLink(ex)}">открыть</a>`);
  const { data: crm } = await db.rpc("mb_order", { p_num: num });
  const client = crm?.client?.trim() || "", city = (arg.replace(num, "").trim());
  const title = `№${num} ${client}${city ? " · " + city : ""}`.slice(0, 120);
  const t = await tg("createForumTopic", { chat_id: chat.id, name: title, icon_color: 0x6FB9F0 });
  if (!t.ok) return send(chat.id, topic, "⚠️ Не смог создать тему. Дай боту права администратора с «Управлением темами».");
  const tid = t.result.message_thread_id;
  const f = crm?.f ?? {};
  const card: V = { client, phone: (crm?.phone ?? "").trim(), mgr: crm?.mgr ?? me?.emp_id, srok: f.assemblyPlan ? f.assemblyPlan.split("-").reverse().join(".") : undefined };
  const o: V = { num, chat_id: chat.id, topic_id: tid, title, card, checks: {}, photo_ok: false, state: "shop", msgs: {}, pdf: [], created_by: m.from.id };
  await db.from("mb_orders").insert(o); await log(num, m.from.id, "created", { crm: !!crm });
  const c1 = await send(chat.id, tid, cardText(o), cardKb(o)); if (c1.ok) { o.msgs.card = c1.result.message_id; await tg("pinChatMessage", { chat_id: chat.id, message_id: c1.result.message_id, disable_notification: true }); }
  const [ct, ck] = checkMsg(o); const c2 = await send(chat.id, tid, ct, ck); if (c2.ok) o.msgs.check = c2.result.message_id;
  await saveOrder(num, { msgs: o.msgs });
  await send(chat.id, tid, (crm ? "" : `⚠️ Заказа №${num} нет в CRM — карточка пустая, заполни вручную.\n\n`) +
    "✅ <b>Тема создана!</b> Что дальше:\n\n1️⃣ ✏️ Заполни карточку — адрес, этаж, сумма\n2️⃣ 📄 Кинь сюда PDF проекта\n3️⃣ 🛠 Цех отмечает чек-лист");
  if (topic !== tid) await send(chat.id, topic, `✅ Тема создана: <a href="https://t.me/c/${String(chat.id).replace(/^-100/, "")}/${tid}">${esc(title)}</a>`);
}
async function onPrivate(m: V, me: V | null, text: string) {
  const chat = m.chat.id;
  if (me && (/^\/(help|obuchenie)/.test(text) || /^\/start\s+help/.test(text) || text === "📖 Обучение")) return startGuide(chat, roleKey(me));
  if (me && text === "📋 Мои выезды") return send(chat, null, await ordersList(me, true), undefined, { reply_markup: PM });
  if (me && text === "🗂 Активные заказы") return send(chat, null, await ordersList(me, false), undefined, { reply_markup: PM });
  if (me && text === "👤 Кто я") return send(chat, null, `👤 Ты: <b>${esc(me.name)}</b>${isMgr(me) ? " · менеджер" : " · сборщик"}\n\n🔄 Сменить — /start`, undefined, { reply_markup: PM });
  if (/^\/start/.test(text) || !me) {
    const names = await staffNames(); const { data: staff } = await db.rpc("mb_staff");
    const crew: V[] = (staff ?? []).filter((e: V) => e.role === "assembler");
    const rows: V[][] = [];
    for (let i = 0; i < crew.length; i += 2) rows.push(crew.slice(i, i + 2).map((e) => btn(`👷 ${e.name}`, `me:${e.id}`)));
    for (let i = 0; i < MANAGERS.length; i += 2) rows.push(MANAGERS.slice(i, i + 2).map(([id, n]) => btn(`👤 ${n}`, `me:${id}`)));
    return send(chat, null, (me ? `🔄 Сейчас ты: <b>${esc(names[me.emp_id] ?? me.name)}</b>. Можно выбрать другое имя.\n\n` : "👋 <b>Привет! Это бот монтажей GARNO.</b>\n\n") +
      "Чтобы бот мог отмечать тебя в заказах, выбери своё имя 👇\n\n👷 — сборщики · 👤 — менеджеры", rows);
  }
  return send(chat, null, `👤 Ты: <b>${esc(me.name)}</b>\n\n🔔 Задачи приходят упоминаниями в группе «GARNO · Монтажи».\n⌨️ Кнопки быстрого доступа — внизу экрана.`, undefined, { reply_markup: PM });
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
    await send(msg.chat.id, null, "⌨️ Внизу появились кнопки быстрого доступа:\n\n📋 <b>Мои выезды</b> — куда и когда ехать\n🗂 <b>Активные заказы</b> — что в работе\n📖 <b>Обучение</b> — видео и подсказки", undefined, { reply_markup: PM });
    return startGuide(msg.chat.id, role === "crew" ? "crew" : "mgr");
  }
  if (!me) return ans("Сначала напиши боту в личку /start и выбери своё имя", true);
  if (k === "nz") { if (!isMgr(me)) return ans("🔐 Заказы создают менеджеры", true); await ans();
    return send(msg.chat.id, msg.message_thread_id ?? null, NEWZ, undefined, { reply_markup: { force_reply: true, input_field_placeholder: "291 Варшава" } }); }
  if (k === "lo") { await ans(); return send(msg.chat.id, msg.message_thread_id ?? null, await ordersList(me, false)); }
  if (k === "gh") { const bu = await tg("getMe", {}); return tg("answerCallbackQuery", { callback_query_id: q.id, url: `https://t.me/${bu.result?.username ?? "montazgarno_bot"}?start=help` }); }
  if (k === "fx") {
    const { data: f } = await db.from("mb_fixes").select("*").eq("id", +a).maybeSingle(); if (!f) return ans();
    await db.from("mb_fixes").update({ done: true, done_at: new Date().toISOString() }).eq("id", f.id); await log(f.num, from.id, "fix_done", { id: f.id });
    const o = await getOrder(f.num); if (o) { await refreshFixes(o); await maybeClose(o); } return ans("Закрыто ✅");
  }
  const o = await getOrder(a); if (!o) return ans("Заказ не найден");
  if (o.state === "closed") return ans("Заказ уже закрыт 🏁");
  if (k === "ck") {
    if (!CHECK.some(([x]) => x === b)) return ans();
    const { data: ch } = await db.rpc("mb_cycle_check", { p_num: a, p_key: b }); o.checks = ch ?? {};
    await log(a, from.id, "check", { k: b, v: o.checks[b] }); await refreshCheck(o); await ans();
    if (o.checks[b] === "no") { const lbl = CHECK.find(([x]) => x === b)?.[1] ?? b; const mg = await managersOf(o);
      await send(o.chat_id, o.topic_id, `⚠️ <b>№${esc(a)} — не хватает: ${lbl}</b>` + (o.card?.gde ? `\n📦 Где лежит: ${esc(o.card.gde)}` : "") +
        `\n\n${mg.map(mention).join(", ")} — кто везёт и когда? 🙏`);
      await db.from("mb_events").insert({ num: a, tg_id: from.id, kind: "alert_no", data: { k: b, lbl } }); }
    return;
  }
  if (k === "kt") { if (!isMgr(me)) return ans("🔐 Карточку меняют менеджеры", true); await ans();
    return send(o.chat_id, o.topic_id, KARTA, undefined, { reply_markup: { force_reply: true } }); }
  if (k === "pk") { await db.from("mb_pending").upsert({ tg_id: from.id, num: a, kind: "pack", at: new Date().toISOString() }); await ans();
    return send(o.chat_id, o.topic_id, `📷 ${mention(me)}, пришли сюда фото упакованного заказа.`); }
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
    if (k === "ms") { await db.from("mb_pending").upsert({ tg_id: from.id, num: a, kind: "miss", at: new Date().toISOString() }); await ans();
      return send(o.chat_id, o.topic_id, `⚠️ ${mention(me)}, чего не хватает или что нужно доделать?\nНапиши текстом или пришли фото 📷`); }
    if (k === "mn") { const sum = (o.card?.zabrat ?? "").match(/[\d\s]+(?:[.,]\d+)?/); await ans();
      const kb = [[...(sum ? [btn(`✅ ${sum[0].trim()} zł`, `mf:${a}`)] : []), btn("✏️ Другая сумма", `mo:${a}`)]];
      return send(o.chat_id, o.topic_id, `💶 ${mention(me)}, сколько получил от клиента?`, kb); }
    if (k === "mf") { const n = parseFloat(((o.card?.zabrat ?? "").match(/[\d\s]+(?:[.,]\d+)?/) ?? ["0"])[0].replace(/\s/g, "").replace(",", "."));
      o.money_got = n; await saveOrder(a, { money_got: n }); await log(a, from.id, "money", { n }); await tg("deleteMessage", { chat_id: o.chat_id, message_id: msg.message_id });
      await send(o.chat_id, o.topic_id, `💶 Получено <b>${n} zł</b> · ${esc(me.name)}`); await refreshTrip(o); return ans(); }
    if (k === "mo") { await db.from("mb_pending").upsert({ tg_id: from.id, num: a, kind: "money", at: new Date().toISOString() }); await tg("deleteMessage", { chat_id: o.chat_id, message_id: msg.message_id }); await ans();
      return send(o.chat_id, o.topic_id, `🔢 ${mention(me)}, напиши сумму цифрами, например: <code>1420</code>`); }
    if (k === "dn") { const { data: tr } = await db.rpc("mb_trip_log", { p_num: a, p_key: "done", p_val: nowHM() }); if (tr) o.trip = tr; o.state = "done"; await saveOrder(a, { state: "done" }); await log(a, from.id, "done");
      await refreshTrip(o); await ans("🏁 Отмечено");
      const { count } = await db.from("mb_fixes").select("id", { count: "exact", head: true }).eq("num", a).eq("done", false);
      if (count) { await refreshFixes(o); const mg = await managersOf(o); await send(o.chat_id, o.topic_id, `🏁 <b>Монтаж готов</b>, но осталось доделок: ${count}\n\n${mg.map(mention).join(", ")} — назначь, кто и когда их закроет 👇`); }
      return maybeClose(o); }
  }
  return ans();
}

// ── расписание: напоминание накануне 18:00, повтор упоминаний по «❌ нет» ──
async function cron() {
  const hm = nowHM(), t1 = addD(today(), 1); let n = 0;
  const { data: L } = await db.from("mb_orders").select("*").eq("state", "trip");
  if (hm >= "18:00" && hm < "21:00") for (const o of L ?? []) {
    if (o.trip?.date !== t1 || o.trip?.reminded) continue;
    const crewP = await peopleByEmp(o.trip.crew ?? []);
    await send(o.chat_id, o.topic_id, `⏰ <b>Напоминание</b>\n\n${crewP.map(mention).join(", ")} — завтра в <b>${esc(o.trip.time)}</b> выезд №${esc(o.num)}` +
      (o.card?.adres ? `\n📍 ${esc(o.card.adres)}` : "") + "\n\n📌 Всё по заказу — в закрепе темы.");
    await saveOrder(o.num, { trip: { ...o.trip, reminded: new Date().toISOString() } }); n++;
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
