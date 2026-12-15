// ─── Серверный доступ к Supabase CRM (только для функций Vercel) ─────────────
// Ключ SUPABASE_SERVICE_KEY (secret / service_role) лежит только в Vercel, в браузер не попадает.
// Переписки ботов храним JSON-файлами в закрытом хранилище lead-files/_dawid/… (без SQL-таблиц),
// лидов добавляем в ту же строку garnocrm id=1, что и CRM, — через CAS по updated_at, как сама CRM.

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const BUCKET = "lead-files";

function svcKey() {
  const k = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!k) { const e = new Error("В Vercel не задан SUPABASE_SERVICE_KEY"); e.code = "NO_SB_KEY"; throw e; }
  return k;
}
function hdr(extra) {
  const k = svcKey();
  return { apikey: k, ...(/^eyJ/.test(k) ? { Authorization: `Bearer ${k}` } : {}), ...(extra || {}) };
}
async function sbf(url, opts = {}, ms = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); } finally { clearTimeout(t); }
}

// ── файлы ──
async function putFile(path, body, type) {
  const r = await sbf(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, { method: "POST", headers: hdr({ "Content-Type": type || "application/octet-stream", "x-upsert": "true" }), body });
  if (!r.ok) throw new Error(`Storage ${r.status}: ${(await r.text().catch(() => "")).slice(0, 160)}`);
  return path;
}
async function getFile(path) {
  const r = await sbf(`${SB_URL}/storage/v1/object/authenticated/${BUCKET}/${path}`, { headers: hdr() });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error(`Storage ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
async function loadJSON(path) { const b = await getFile(path); if (!b) return null; try { return JSON.parse(b.toString("utf8")); } catch { return null; } }
async function saveJSON(path, obj) { return putFile(path, Buffer.from(JSON.stringify(obj)), "application/json"); }

// список файлов в папке хранилища (имена без префикса), новые первыми
async function listFiles(prefix, limit = 1000) {
  const r = await sbf(`${SB_URL}/storage/v1/object/list/${BUCKET}`, { method: "POST", headers: hdr({ "Content-Type": "application/json" }),
    body: JSON.stringify({ prefix, limit, offset: 0, sortBy: { column: "updated_at", order: "desc" } }) });
  if (!r.ok) throw new Error(`Storage list ${r.status}`);
  const a = await r.json().catch(() => []); return Array.isArray(a) ? a.map(x => x && x.name).filter(Boolean) : [];
}

// файл клиента для карточки лида — в том же формате, что uploadLeadFile в CRM
async function uploadLeadFile(prefix, name, buf, type) {
  const safe = String(name || "plik").normalize("NFKD").replace(/[^\w.\-]+/g, "_").slice(-80) || "plik";
  const path = `${String(prefix).replace(/[^\w.-]/g, "_")}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safe}`;
  await putFile(path, buf, type);
  return { path, bucket: BUCKET, name: name || safe, type: type || "", size: buf.length, id: Date.now() + Math.random(), by: "Dawid", at: Date.now() };
}

// ── CRM: строка garnocrm id=1 ──
// уточнения Dawid клиенту в Telegram после просчёта: lead.dawidAsk = { at, n, q, answeredAt, escalatedAt } (зеркало st.ask из чата — для CRM)
async function setLeadAsk(id, patch, histAction) {
  return casCRM(data => {
    const leads = (data && data.leads) || []; const ix = leads.findIndex(l => l.id === id); if (ix < 0) return null;
    const l = leads[ix]; const nl = leads.slice();
    nl[ix] = { ...l, dawidAsk: { ...(l.dawidAsk || {}), ...patch }, updatedAt: Date.now(),
      history: histAction ? [...(l.history || []), { date: nowStr(), action: histAction, by: "Dawid" }] : l.history };
    return { data: { ...data, leads: nl }, result: true };
  });
}
async function casCRM(transform) {
  for (let i = 0; i < 6; i++) {
    const r = await sbf(`${SB_URL}/rest/v1/garnocrm?id=eq.1&select=data,updated_at`, { headers: hdr({ "Cache-Control": "no-store" }) }, 30000);
    if (!r.ok) throw new Error(`CRM read ${r.status}`);
    const j = await r.json(); if (!j || !j.length) throw new Error("CRM: строка id=1 не найдена");
    const { data, updated_at: ver } = j[0];
    const out = transform(data);
    if (out == null) return null;
    const w = await sbf(`${SB_URL}/rest/v1/garnocrm?id=eq.1&updated_at=eq.${encodeURIComponent(ver)}`, {
      method: "PATCH", headers: hdr({ "Content-Type": "application/json", Prefer: "return=representation" }),
      body: JSON.stringify({ data: out.data, updated_at: new Date().toISOString() }),
    }, 30000);
    if (!w.ok) throw new Error(`CRM write ${w.status}`);
    const rows = await w.json().catch(() => []);
    if (Array.isArray(rows) && rows.length) return out.result;
    await new Promise(res => setTimeout(res, 150 + Math.random() * 300));
  }
  throw new Error("CRM: слишком много конфликтов записи");
}

const WAW = { timeZone: "Europe/Warsaw" };
const ruDate = (d = new Date()) => d.toLocaleDateString("ru-RU", WAW);
const nowStr = () => { const d = new Date(); return `${ruDate(d)} ${d.toLocaleTimeString("ru-RU", { ...WAW, hour: "2-digit", minute: "2-digit" })}`; };
const isoLocal = (d = new Date()) => d.toLocaleDateString("sv-SE", WAW); // YYYY-MM-DD
function makeLeadId(n, dateStr) { const [dd, mm, yyyy] = String(dateStr).split("."); return `${n}${dd.padStart(2, "0")}${mm.padStart(2, "0")}${String(yyyy).slice(-2)}`; }
const tail9 = p => String(p || "").replace(/\D/g, "").slice(-9);

// Добавить лида или дописать к существующему (тот же телефон, лид не закрыт). Возвращает {id, leadId, created}.
async function upsertLead({ name, phone, notes, files, lang, source, histAction, noMatch, action, extra }) {
  return casCRM(data => {
    data = data || {}; const leads = data.leads || []; const key = tail9(phone);
    const ix = !noMatch && key.length === 9 ? leads.findIndex(l => tail9(l.phone) === key && !l.isDone && l.action !== "cancelled") : -1;
    const now = Date.now();
    if (ix >= 0) {
      const l = leads[ix];
      const upd = { ...l, notes: `${l.notes ? l.notes + "\n\n" : ""}${notes}`, files: [...(l.files || []), ...(files || [])], updatedAt: now,
        history: [...(l.history || []), { date: nowStr(), action: histAction || "🤖 Dawid: клиент написал, данные собраны", by: "Dawid" }] };
      const nl = leads.slice(); nl[ix] = upd;
      return { data: { ...data, leads: nl }, result: { id: l.id, leadId: l.leadId, created: false } };
    }
    const used = new Set([...leads.map(x => x.id), ...(data.deletedLeadIds || [])]);
    let id; do { id = now * 1000 + Math.floor(Math.random() * 1000); } while (used.has(id));
    const nextNum = data.nextNum || leads.length + 1; const createdAt = ruDate();
    const lead = { ...(extra || {}), // доп. поля только для НОВОГО лида (напр. dwCand / dwl)
      name: name || "", phone: phone || "", action: action || "quote", pushDate: isoLocal(), pushTime: "12:00", clientLang: lang || "pl",
      source: source || "Dawid", manager: "", notes, budgetTimeline: "unconfirmed",
      id, leadId: makeLeadId(nextNum, createdAt), score: 0, qualification: "unqualified", createdAt, updatedAt: now,
      isDone: false, quoteAmt: null, createdBy: "Dawid", files: files || [],
      history: [{ date: nowStr(), action: histAction || "🤖 Лид добавлен Dawid", by: "Dawid" }],
    };
    return { data: { ...data, leads: [lead, ...leads], nextNum: nextNum + 1 }, result: { id, leadId: lead.leadId, created: true } };
  });
}

// дописать к лиду по id (клиент написал после того, как Dawid закончил)
async function appendLead(id, notes, files, histAction) {
  return casCRM(data => {
    const leads = (data && data.leads) || []; const ix = leads.findIndex(l => l.id === id); if (ix < 0) return null;
    const l = leads[ix]; const nl = leads.slice();
    const have = new Set((l.files || []).map(f => f && f.path)); // один и тот же файл дважды не добавляем
    const add = (files || []).filter(f => f && f.path && !have.has(f.path));
    nl[ix] = { ...l, notes: notes ? `${l.notes ? l.notes + "\n\n" : ""}${notes}` : (l.notes || ""), files: [...(l.files || []), ...add], updatedAt: Date.now(),
      history: [...(l.history || []), { date: nowStr(), action: histAction || "🤖 Клиент дописал", by: "Dawid" }] };
    return { data: { ...data, leads: nl }, result: true };
  });
}

// Оценка лида от Dawid: основная оценка/квалификация, «Просчёт» и менеджер — как клик менеджера по дереву.
// «Оценку Эрики» (Э) Dawid не ставит; ту, что он ставил раньше, убираем. Пишем, только если что-то изменилось.
async function setDawidScore(id, info, talked, needCalc = false) {
  const { dawidTree, mainPatch } = require("./score.js");
  return casCRM(data => {
    const leads = (data && data.leads) || []; const ix = leads.findIndex(l => l.id === id); if (ix < 0) return null;
    const l = leads[ix]; const now = Date.now();
    const mp = talked ? mainPatch(l, dawidTree(l, info, talked, now), now, info) : null;
    const oldE = l.erikaBy === "Dawid"; // старая «Э» от Dawid — убрать
    const { DAWID_MANAGER } = require("./score.js"); // лиды, которые Dawid раньше отдал Ilya, — теперь Дане
    const oldM = l.manager === "Ilya" && DAWID_MANAGER !== "Ilya" && (l.history || []).some(h => h && h.by === "Dawid" && /менеджер — Ilya/.test(h.action || ""));
    if (!mp && !oldE && !oldM && !needCalc) return null;
    let nlead = { ...l };
    // разговор закончен / пришли новые фото → CRM (вкладка Дани) сама посчитает кухню и положит просчёт + КП в карточку
    if (needCalc) { nlead.dawidNeedCalc = true; nlead.dawidNeedAt = now; nlead.dawidCalcLock = null; }
    if (oldM) nlead.manager = DAWID_MANAGER;
    if (oldE) { delete nlead.erikaTree; delete nlead.erikaScore; delete nlead.erikaScoreAt; delete nlead.erikaBy; }
    if (mp) nlead = { ...nlead, ...mp.patch };
    const nl = leads.slice(); nl[ix] = { ...nlead, updatedAt: now, history: [...(l.history || []), ...(mp ? [{ date: nowStr(), action: mp.hist, by: "Dawid" }] : [])] };
    return { data: { ...data, leads: nl }, result: nl[ix].score };
  });
}

// Найти лида из CRM: по номеру лида/id (start-параметр из ссылки) или по телефону. Только чтение.
async function findLead({ phone, ref }) {
  const r = await sbf(`${SB_URL}/rest/v1/garnocrm?id=eq.1&select=data`, { headers: hdr({ "Cache-Control": "no-store" }) }, 30000);
  if (!r.ok) throw new Error(`CRM read ${r.status}`);
  const j = await r.json(); const leads = (j && j[0] && j[0].data && j[0].data.leads) || [];
  let l = null;
  if (ref) { const x = String(ref).replace(/^L/i, ""); l = leads.find(v => String(v.leadId) === x || String(v.id) === x) || null; }
  if (!l && phone) {
    const key = tail9(phone);
    if (key.length === 9) l = leads.filter(v => tail9(v.phone) === key && v.action !== "cancelled")
      .sort((a, b) => (b.isDone ? 0 : 1) - (a.isDone ? 0 : 1) || (+b.updatedAt || 0) - (+a.updatedAt || 0))[0] || null;
  }
  if (!l) return null;
  return { id: l.id, leadId: l.leadId, name: l.name || "", phone: l.phone || "", clientLang: l.clientLang || "", createdAt: l.createdAt || "",
    source: l.source || "", action: l.action || "", isDone: !!l.isDone, notes: String(l.notes || "").slice(0, 4000), files: (l.files || []).length,
    budgetTimeline: l.budgetTimeline || "", dwCand: !!l.dwCand, dwl: !!l.dwl };
}

// Dawid Leads: заявка с лендинга (dwCand), клиент открыл бота → лид переходит во вкладку «Dawid Leads».
// true — лид во вкладке (или уже был); null — лида нет или он не из лендинга Dawid (такие не трогаем).
async function hideLead(id, via) {
  let res = null;
  const w = await casCRM(data => {
    const leads = (data && data.leads) || []; const ix = leads.findIndex(l => l.id === id);
    const l = ix < 0 ? null : leads[ix];
    if (!l || (!l.dwl && !l.dwCand)) { res = null; return null; } // нет лида или он не из лендинга Dawid
    if (l.dwl) { res = true; return null; } // уже во вкладке — писать нечего
    const now = Date.now(); const nl = leads.slice();
    nl[ix] = { ...l, dwl: { at: now, via: via || "start" }, updatedAt: now,
      history: [...(l.history || []), { date: nowStr(), action: via === "wa" ? "🤖 Dawid: клиент написал в WhatsApp — лид в «Dawid Leads»" : "🤖 Dawid: клиент открыл Telegram — лид в «Dawid Leads»", by: "Dawid" }] };
    return { data: { ...data, leads: nl }, result: true };
  });
  return w === true ? true : res;
}

// Заявку с сайта (он пишет лида сам) делаем «кандидатом» Dawid, когда сайт просит ссылку в Telegram с верным телефоном:
// после Start она уйдёт во вкладку «Dawid Leads». Только свежую (до 6 ч) и ещё не тронутую менеджерами — чужую работу не прячем.
const STAFF = ["Oleh", "Dmytro", "Mateusz", "Danya", "Taras", "Ilya", "Erika", "Robert", "Admin"];
function leadMs(l) {
  for (const k of ["createdMs", "receivedAt", "created_at", "createdTs", "timestamp", "ts"]) {
    const v = l && l[k]; if (v == null || v === "") continue;
    const n = typeof v === "number" ? v : (/^\d+$/.test(String(v)) ? +v : Date.parse(v)); if (n && !isNaN(n)) return n > 1e14 ? Math.floor(n / 1000) : n;
  }
  const id = l && l.id;
  if (typeof id === "number") { if (id > 1e14) return Math.floor(id / 1000); if (id > 1e12) return id; }
  else if (id != null) { const m = String(id).match(/\d{13,16}/); if (m) { const n = +m[0]; return n > 1e14 ? Math.floor(n / 1000) : n; } }
  return null;
}
async function markCand(ref, phoneKey) {
  let res = false;
  const w = await casCRM(data => {
    const leads = (data && data.leads) || []; const x = String(ref || "").replace(/^L/i, "");
    const ix = leads.findIndex(v => String(v.leadId) === x || String(v.id) === x); if (ix < 0) return null;
    const l = leads[ix]; const now = Date.now();
    if (tail9(l.phone) !== phoneKey) return null;
    if (l.dwCand || l.dwl) { res = true; return null; }
    const ms = leadMs(l);
    const touched = (l.history || []).some(h => h && STAFF.includes(h.by)) || l.isDone || ["cancelled", "visit", "sale", "push", "waitPrice"].includes(l.action);
    if (touched || (ms && now - ms > 6 * 3600e3)) return null;
    const nl = leads.slice(); nl[ix] = { ...l, dwCand: true, updatedAt: now };
    return { data: { ...data, leads: nl }, result: true };
  });
  return w === true || res;
}

// лид целиком (только чтение)
async function getLead(id) {
  let found = null;
  await casCRM(data => { found = ((data && data.leads) || []).find(l => String(l.id) === String(id) || String(l.leadId) === String(id)) || null; return null; });
  return found;
}
// чат Telegram, в котором Dawid говорил с клиентом, — в карточку (для «Пригласить в салон»)
async function setLeadTg(id, info) {
  return casCRM(data => {
    const leads = (data && data.leads) || []; const ix = leads.findIndex(l => l.id === id); if (ix < 0) return null;
    const l = leads[ix]; if (l.dwTg && String(l.dwTg.chat) === String(info.chat)) return null;
    const nl = leads.slice(); nl[ix] = { ...l, dwTg: { chat: String(info.chat), user: info.user || "" }, updatedAt: Date.now() };
    return { data: { ...data, leads: nl }, result: true };
  });
}

// чат WhatsApp, в котором Dawid говорил с клиентом, — в карточку (CRM показывает переписку)
async function setLeadWa(id, info) {
  return casCRM(data => {
    const leads = (data && data.leads) || []; const ix = leads.findIndex(l => l.id === id); if (ix < 0) return null;
    const l = leads[ix]; if (l.dwWa && String(l.dwWa.phone) === String(info.phone)) return null;
    const nl = leads.slice(); nl[ix] = { ...l, dwWa: { phone: String(info.phone) }, updatedAt: Date.now() };
    return { data: { ...data, leads: nl }, result: true };
  });
}

module.exports = { setLeadWa, listFiles, getLead, setLeadTg, setLeadAsk, markCand, leadMs, hideLead, findLead, appendLead, setDawidScore,  SB_URL, BUCKET, putFile, getFile, loadJSON, saveJSON, uploadLeadFile, casCRM, upsertLead, nowStr, ruDate, makeLeadId, tail9, svcKey };
