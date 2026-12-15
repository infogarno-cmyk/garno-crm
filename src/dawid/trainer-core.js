// ─── 🎓 Тренажёр просчёта Dawid · чистая логика (без React и сети) ────────────
// Учебные кухни и экзамены живут в garnocrm id=12: { kind:"dwTrain", v:1, cases:[…], exams:[…] }.
// case: { id, name, at, by, notes, lang, files:[{path,name,type,size,at}], target:{price,src}|null, calc|null, calcAt, proposals:[…] }
// exam: { id, at, by, stopped, n, done, in10, in20, medAbs, medSigned, res:[{id,name,total,target,diff,err?}] }
export const TRAIN_ROW = 12;
export const TRAIN_KIND = "dwTrain";
export const EXAM_KEEP = 30;
export const COST_PER_CASE = 0.05;   // $ на кухню: чтение + второе чтение чертежа + сверка (оценка по журналу Dawid)

export const tid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function trainNorm(data) {
  if (data == null || (typeof data === "object" && !Object.keys(data).length)) return { kind: TRAIN_KIND, v: 1, cases: [], exams: [] };
  if (data.kind !== TRAIN_KIND) { const e = new Error("ROW_BUSY"); e.code = "ROW_BUSY"; throw e; }
  return { kind: TRAIN_KIND, v: 1,
    cases: Array.isArray(data.cases) ? data.cases.filter(Boolean) : [],
    exams: Array.isArray(data.exams) ? data.exams.filter(Boolean) : [] };
}

export function priceNum(v) {
  const n = Math.round(Number(String(v == null ? "" : v).replace(/[\s ]/g, "").replace(",", ".")));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// форма кухни: I прямая, L угловая (Г), U П-образная, II две линии; island — есть отдельный остров
export const SHAPES = ["I", "L", "U", "II"];
export function formOf(params) {
  if (!params || !SHAPES.includes(params.shape)) return null;
  return { shape: params.shape, island: !!(params.island && (params.island.len_cm || params.island.len)) };
}
export const formNorm = f => (f && SHAPES.includes(f.shape) ? { shape: f.shape, island: !!f.island } : null);
export const formSame = (a, b) => !!(a && b && a.shape === b.shape && !!a.island === !!b.island);
export const formOk = (params, want) => (formNorm(want) && formOf(params) ? formSame(formOf(params), formNorm(want)) : null);
export const calcParams = calc => (calc && calc.dawid && (calc.dawid.params || calc.dawid.raw)) || null;

export function newCase({ by, name, notes, lang, files, target, form, at } = {}) {
  const t = at || Date.now();
  const p = target ? priceNum(target.price) : null;
  return {
    id: tid(), at: t, by: by || "—",
    name: String(name || "").trim() || "Кухня " + new Date(t).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
    notes: String(notes || ""), lang: lang || "pl",
    files: (files || []).map(f => ({ path: f.path, name: f.name || "plik", type: f.type || "", size: f.size || 0, at: f.at || t, ...(f.ref ? { ref: true } : {}) })),   // ref: файл настоящего лида — не удалять
    target: p ? { price: p, src: target.src || "manager" } : null,
    form: formNorm(form),
    calc: null, proposals: [],
  };
}

// ── кухни из CRM: лиды с фото/PDF клиента и просчётом менеджера → учебные кухни (правильная цена = цена менеджера) ──
const isKitchenFile = f => f && f.path && (/^image\/|application\/pdf/.test(f.type || "") || /\.(jpe?g|png|webp|gif|pdf)$/i.test(f.name || f.path || ""));
const isDawidCalc = c => !c || c.by === "Dawid" || c.auto || /Dawid|🤖/.test(String(c.name || ""));
// цена менеджера не должна попасть Dawid: строки заметок с суммами в злотых убираем
export const stripPrices = s => String(s || "").split("\n").filter(l => !/\d[\d\s.,]{2,}\s*(zł|zl|pln|злот|зл\b)/i.test(l) && !/(wycen|cena|ціна|цена|kwota|оферт|КП)\s*[:\-–]?\s*\d/i.test(l)).join("\n").trim();
export function crmCandidates(leads, cases) {
  const done = new Set((cases || []).map(c => c.fromLead && String(c.fromLead.id)).filter(Boolean));
  const out = [];
  for (const l of leads || []) {
    if (!l || done.has(String(l.id))) continue;
    const files = (l.files || []).filter(isKitchenFile);
    if (!files.length) continue;
    const mc = (l.calcs || []).filter(c => !isDawidCalc(c) && calcTotal(c)).sort((a, b) => (+(b.updatedAt || b.at) || 0) - (+(a.updatedAt || a.at) || 0))[0];
    if (!mc) continue;
    out.push({ id: l.id, leadId: l.leadId, name: l.name || "", files: files.length, price: calcTotal(mc), by: mc.by || "", calcName: mc.name || "", at: +(mc.updatedAt || mc.at) || 0, lead: l, calc: mc });
  }
  return out.sort((a, b) => b.at - a.at);
}
export function caseFromLead(cand, by) {
  const l = cand.lead;
  const c = newCase({ by, name: `${l.name || "Клиент"} · CRM #${l.leadId || l.id}`, notes: stripPrices(l.notes), lang: l.clientLang === "pl" ? "pl" : l.clientLang || "pl",
    files: (l.files || []).filter(isKitchenFile).map(f => ({ ...f, ref: true })), target: { price: cand.price, src: "manager" } });
  return { ...c, fromLead: { id: l.id, leadId: l.leadId || "", by: cand.by, calcName: cand.calcName } };
}

export function calcTotal(calc) {
  if (!calc) return null;
  const n = Math.round(Number(calc.disc ? calc.totalDisc : calc.total));
  return Number.isFinite(n) && n > 0 ? n : null;
}
export function stripCalc(calc) {
  if (!calc) return null;
  const { sketchData, sketchFile, sketchNew, ...c } = calc;
  return JSON.parse(JSON.stringify(c));
}
export function diffPct(total, target) {
  if (!total || !target) return null;
  return Math.round((total - target) / target * 1000) / 10;
}
export function diffLevel(d) {
  if (d == null) return "none";
  const a = Math.abs(d);
  return a <= 10 ? "ok" : a <= 20 ? "warn" : "bad";
}
const med = a => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2 * 10) / 10;
};
export function examStats(res) {
  const ds = (res || []).map(r => r && r.diff).filter(d => d != null);
  return { n: (res || []).length, done: ds.length, in10: ds.filter(d => Math.abs(d) <= 10).length, in20: ds.filter(d => Math.abs(d) <= 20).length,
    medAbs: med(ds.map(Math.abs)), medSigned: med(ds),
    formN: (res || []).filter(r => r && r.formOk != null).length, formOk: (res || []).filter(r => r && r.formOk === true).length };
}
export const examCases = state => state.cases.filter(c => (c.target && c.target.price > 0) || formNorm(c.form));
export function lastExamRes(state) {
  const e = state.exams[0];
  return e ? Object.fromEntries((e.res || []).map(r => [r.id, r])) : {};
}
export const addExam = (state, exam) => ({ ...state, exams: [exam, ...state.exams].slice(0, EXAM_KEEP) });
export const upsertCase = (state, c) => state.cases.some(x => x.id === c.id)
  ? { ...state, cases: state.cases.map(x => x.id === c.id ? c : x) }
  : { ...state, cases: [c, ...state.cases] };
export const patchCase = (state, id, patch) => ({ ...state,
  cases: state.cases.map(x => x.id === id ? { ...x, ...(typeof patch === "function" ? patch(x) : patch) } : x) });
export const removeCase = (state, id) => ({ ...state, cases: state.cases.filter(x => x.id !== id) });
export const addProposal = (state, caseId, p) => patchCase(state, caseId, x => ({
  proposals: [{ id: tid(), at: Date.now(), status: p.error ? "error" : p.general ? "new" : "info", ...p }, ...(x.proposals || [])].slice(0, 30) }));
export const setProposal = (state, caseId, pid, patch) => patchCase(state, caseId, x => ({
  proposals: (x.proposals || []).map(p => p.id === pid ? { ...p, ...patch } : p) }));
export const pseudoLead = c => ({ id: "trn_" + c.id, name: c.name, phone: "", notes: c.notes || "", source: "trainer",
  clientLang: c.lang || "pl", files: (c.files || []).map(f => ({ ...f })), calcs: [] });
export const examCost = n => Math.round(n * COST_PER_CASE * 100) / 100;
