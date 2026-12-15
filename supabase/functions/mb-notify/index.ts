// mb-notify v2 — отправка сообщения в личку Telegram от бота монтажей (для Студии монтажа и офиса GARNO).
// POST {text, to:"owners" | number[]} с заголовком x-setup = mb_settings.webhook_secret. Токен — секрет MB_BOT_TOKEN.
// POST {task:{title, to_emp:[id сборщика], by?:"Oleh"|"Danya"}} — задание сборщику от админа из офиса GARNO: строка в mb_tasks
//   (тот же формат и те же кнопки «Выполнил / Не выполнил», что у задания из бота) + личное сообщение каждому, кто привязан к боту.
//   Ответ: {ok, id, sent:[emp], lost:[emp]} — lost: сборщик не написал боту /start, сообщение не дошло (задание увидит в «Мои задания» после привязки).
import { createClient } from "npm:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const { data: s } = await db.from("mb_settings").select("value").eq("key", "webhook_secret").maybeSingle();
  const secret = typeof s?.value === "string" ? s.value : s?.value?.secret ?? "";
  if (!secret || req.headers.get("x-setup") !== secret) return json({ error: "Нет доступа" }, 401);
  const token = Deno.env.get("MB_BOT_TOKEN") ?? ""; if (!token) return json({ ok: false, error: "Нет MB_BOT_TOKEN" }, 500);
  const body = await req.json().catch(() => ({}));
  if (body.task) { const t = body.task, title = String(t.title ?? "").trim().slice(0, 1500), to: string[] = (Array.isArray(t.to_emp) ? t.to_emp : []).map(String).filter(Boolean);
    if (!title || !to.length) return json({ ok: false, error: "Нужен текст и сборщик" }, 400);
    const { data: ppl } = await db.from("mb_people").select("tg_id,emp_id,name,role"); const P = ppl ?? [];
    const by = t.by ? P.find((p) => (p.role === "owner" || p.role === "manager") && (p.emp_id === t.by || p.name === t.by)) : null;
    const { data: row, error } = await db.from("mb_tasks").insert({ title, status: "open", to_emp: to, by_tg: by ? Number(by.tg_id) : null }).select().single();
    if (error || !row) return json({ ok: false, error: error?.message ?? "mb_tasks" }, 500);
    const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const card = `🔔 <b>Новое задание!</b>\n\n📝 <b>Задание №${row.id}</b>\n━━━━━━━━━━━━\n${esc(title)}`;
    const kb = { inline_keyboard: [[{ text: "✅ Выполнил", callback_data: `tk:${row.id}:ok` }, { text: "❌ Не выполнил", callback_data: `tk:${row.id}:no` }]] };
    const sent: string[] = [], lost: string[] = [];
    for (const e of to) { const p = P.find((x) => x.emp_id === e); if (!p) { lost.push(e); continue; }
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: Number(p.tg_id), text: card, parse_mode: "HTML", reply_markup: kb }) });
      const j = await r.json().catch(() => ({})); (j.ok ? sent : lost).push(e); }
    return json({ ok: true, id: row.id, sent, lost }); }
  const text = String(body.text ?? "").slice(0, 4000); if (!text) return json({ ok: false, error: "Пустой текст" }, 400);
  let ids: number[] = Array.isArray(body.to) ? body.to.map(Number).filter(Boolean) : [];
  if (!ids.length) { const { data } = await db.from("mb_people").select("tg_id,role").in("role", ["owner", "manager"]); const L = data ?? []; const ow = L.filter((p) => p.role === "owner"); ids = (ow.length ? ow : L).map((p) => Number(p.tg_id)); }
  if (!ids.length) return json({ ok: false, error: "В боте нет привязанных менеджеров — напиши боту /start" });
  let sent = 0; const errs: string[] = [];
  for (const id of ids) { const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: id, text, parse_mode: "HTML", disable_web_page_preview: true }) });
    const j = await r.json().catch(() => ({})); if (j.ok) sent++; else errs.push(String(j.description ?? r.status)); }
  return json({ ok: sent > 0, sent, error: errs[0] });
});
