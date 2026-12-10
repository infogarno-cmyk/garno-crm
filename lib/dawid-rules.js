// ─── DAWID · правки промта от владельца и команды (пишутся в CRM → «✍️ Правки Dawid») ─────
// Хранятся в garnocrm id=6: { rules:[{id,text,scope:"chat"|"calc"|"both",on,by,at}] }.
// Добавляются в конец системного промта — и в разговор с клиентом (WhatsApp/Telegram/тест-чат),
// и в чтение проекта для просчёта. Кэш 60 с; база не ответила за 2,5 с — работаем без правок, ничего не ломается.

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const ANON = process.env.SUPABASE_ANON_KEY || "sb_publishable_frwr6x08dbBL1tfFlkb9iw_-egAa2Cm";
const ROW = 6;
let cache = { at: 0, rules: null };

function key() {
  const k = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ANON;
  return { apikey: k, ...(/^eyJ/.test(k) ? { Authorization: `Bearer ${k}` } : {}) };
}

async function loadRules() {
  if (cache.rules && Date.now() - cache.at < 60000) return cache.rules;
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 2500);
  try {
    const r = await fetch(`${SB_URL}/rest/v1/garnocrm?id=eq.${ROW}&select=data`, { headers: key(), signal: ac.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const rules = (j && j[0] && j[0].data && Array.isArray(j[0].data.rules)) ? j[0].data.rules : [];
    cache = { at: Date.now(), rules };
    return rules;
  } catch (e) { return cache.rules || []; } finally { clearTimeout(t); }
}

// scope: "chat" — разговор с клиентом, "calc" — чтение проекта/фото для просчёта
async function ownerBlock(scope) {
  const L = (await loadRules()).filter(x => x && x.on !== false && String(x.text || "").trim() && (x.scope === "both" || x.scope === scope || (!x.scope && scope === "chat")));
  if (!L.length) return "";
  return `\n\nПРАВКИ ОТ ВЛАДЕЛЬЦА И КОМАНДЫ GARNO (самые свежие и самые важные: если они противоречат чему-то выше — следуй им):\n`
    + L.map(x => `- ${String(x.text).trim().replace(/\s*\n\s*/g, " ").slice(0, 1500)}`).join("\n");
}

module.exports = { ownerBlock, loadRules, ROW };
