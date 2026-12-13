// mb-notify — отправка сообщения в личку Telegram от бота монтажей (для Студии монтажа и офиса GARNO).
// POST {text, to:"owners" | number[]} с заголовком x-setup = mb_settings.webhook_secret. Токен — секрет MB_BOT_TOKEN.
import { createClient } from "npm:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const { data: s } = await db.from("mb_settings").select("value").eq("key", "webhook_secret").maybeSingle();
  const secret = typeof s?.value === "string" ? s.value : s?.value?.secret ?? "";
  if (!secret || req.headers.get("x-setup") !== secret) return json({ error: "Нет доступа" }, 401);
  const token = Deno.env.get("MB_BOT_TOKEN") ?? ""; if (!token) return json({ ok: false, error: "Нет MB_BOT_TOKEN" }, 500);
  const body = await req.json().catch(() => ({})); const text = String(body.text ?? "").slice(0, 4000); if (!text) return json({ ok: false, error: "Пустой текст" }, 400);
  let ids: number[] = Array.isArray(body.to) ? body.to.map(Number).filter(Boolean) : [];
  if (!ids.length) { const { data } = await db.from("mb_people").select("tg_id,role").in("role", ["owner", "manager"]); const L = data ?? []; const ow = L.filter((p) => p.role === "owner"); ids = (ow.length ? ow : L).map((p) => Number(p.tg_id)); }
  if (!ids.length) return json({ ok: false, error: "В боте нет привязанных менеджеров — напиши боту /start" });
  let sent = 0; const errs: string[] = [];
  for (const id of ids) { const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: id, text, parse_mode: "HTML", disable_web_page_preview: true }) });
    const j = await r.json().catch(() => ({})); if (j.ok) sent++; else errs.push(String(j.description ?? r.status)); }
  return json({ ok: sent > 0, sent, error: errs[0] });
});
