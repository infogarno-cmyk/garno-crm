// ─── Оценка лида от Dawid — та же система, что «Оценка Эрики» в CRM (src/App.jsx: formTerm, treeEval, erikaEff) ───
// Контакт 1 → Срок (4 мес − / +) → Инфо по кухне → Расстояние (100 км) → Квартира
// 0 нет связи · 1 связь · 2 срок 4м+ · 2.5 4м+ с инфо · 3 4м− без инфо · 4 4м− с инфо (квал) · 4.5 + до 100 км + новая
// Пишем в те же поля, что Эрика: erikaTree, erikaScore, erikaScoreAt, erikaBy — в списке лидов это розовое «Э 4».

function formTerm(l) { // копия из App.jsx
  const b = l && l.budgetTimeline;
  if (b === "withinMonth" || b === "within3m") return "lt4";
  if (b === "within6m" || b === "year") return "gt4";
  const re = /(termin|kiedy|срок|когда|termín|kdy)\s*(realizacji|монтажа|kuchni)?\s*[:\-–—]\s*([^\n;|]{1,60})/gi; let m, res = null;
  while ((m = re.exec(String((l && l.notes) || "")))) {
    const v = m[3].toLowerCase();
    if (/(pół\s*roku|6\s*mies|[5-9]\s*mies|1[0-2]\s*mies|powyżej|ponad|za rok|\brok\b|później|полгода|пол\s*года|[5-9]\s*мес|год|позже|půl\s*roku|[5-9]\s*měs|\brok\b|později)/.test(v)) res = "gt4";
    else if (/(od razu|natychmiast|jak najszybciej|asap|teraz|miesiąc|[1-4]\s*mies|1\s*[-–]\s*3|do\s*[1-4]|w ciągu\s*(miesiąca|[1-4])|сразу|срочно|месяц|[1-4]\s*мес|до\s*[1-4]|ihned|hned|měsíc|[1-4]\s*měs)/.test(v)) res = "lt4";
  }
  return res;
}

function treeEval(l) { // копия из App.jsx
  const r = { score: null, done: false, next: null, action: null, hint: null };
  if (!l) return r;
  if (!l.c1) { r.next = "c1"; return r; }
  if (l.c1 === "no") {
    if (!l.c2) { r.next = "c2"; r.hint = "call58"; return r; }
    if (l.c2 === "no") { r.score = 0; r.done = true; r.action = "cancelled"; return r; }
  }
  r.score = 1;
  if (!l.term) { r.next = "term"; return r; }
  if (l.term === "gt4") {
    r.score = 2;
    if (!l.kitchenInfo || l.kitchenInfo === "wait") { r.next = "kitchenInfo"; r.wait = l.kitchenInfo === "wait"; return r; }
    if (l.kitchenInfo === "yes") { r.score = 2.5; r.action = "quote"; r.done = true; return r; }
    r.hint = "meters"; r.done = true; return r;
  }
  r.score = 3;
  if (!l.kitchenInfo || l.kitchenInfo === "wait") { r.next = "kitchenInfo"; r.wait = l.kitchenInfo === "wait"; return r; }
  if (l.kitchenInfo === "no") { r.done = true; return r; }
  r.score = 4; r.action = "quote";
  if (!l.distance) { r.next = "distance"; return r; }
  if (l.distance === "near") {
    if (!l.apartment) { r.next = "apartment"; return r; }
    if (l.apartment === "new") r.score = 4.5;
  }
  if (!l.noVisitReason) { r.next = "noVisitReason"; return r; }
  r.done = true; return r;
}

function erikaEff(l) { // копия из App.jsx
  const et = (l && l.erikaTree) || {}; const ft = formTerm(l);
  const touched = Object.keys(et).some(k => et[k] != null);
  const tree = { c1: et.c1, c2: et.c2, term: et.term || ft || null, kitchenInfo: et.kitchenInfo, distance: et.distance, apartment: et.apartment };
  if (!touched) return l && l.erikaScore != null ? { v: parseFloat(l.erikaScore), legacy: true, tree } : { v: null, tree };
  const r = treeEval({ ...tree, noVisitReason: "-" });
  return { v: r.score, tree };
}

const isMat = f => f && /^(image\/|application\/pdf)/i.test(f.type || "") || /\.(jpe?g|png|webp|gif|heic|pdf)$/i.test((f && f.name) || "");

// что Dawid знает из разговора → ветки дерева (только то, что известно; остальное не трогаем)
function dawidTree(lead, info, talked) {
  const t = {};
  if (talked) t.c1 = "yes"; // клиент ответил в мессенджере — контакт есть
  const tl = info && info.timeline ? formTerm({ notes: `Срок: ${info.timeline}` }) : null;
  if (tl) t.term = tl;
  const files = ((lead && lead.files) || []).some(isMat);
  const mat = info && info.materials;
  if (files || mat === "received") t.kitchenInfo = "yes";
  else if (mat === "promised") t.kitchenInfo = "wait";
  else if (mat === "none") t.kitchenInfo = "no";
  if (info && (info.distance === "near" || info.distance === "far")) t.distance = info.distance;
  if (info && info.property === "new_apartment") t.apartment = "new";
  else if (info && (info.property === "renovation" || info.property === "house")) t.apartment = "old";
  return t;
}

// новая оценка для лида: {erikaTree, erikaScore, …} или null, если ничего не поменялось
function scorePatch(lead, info, talked, now = Date.now()) {
  const add = dawidTree(lead, info, talked);
  if (!Object.keys(add).length) return null;
  const et = { ...((lead && lead.erikaTree) || {}), ...add };
  const v = erikaEff({ ...lead, erikaTree: et }).v;
  const same = JSON.stringify(et) === JSON.stringify((lead && lead.erikaTree) || {}) && v === (lead && lead.erikaScore);
  if (same || v == null) return null;
  return { erikaTree: et, erikaScore: v, erikaScoreAt: now, erikaBy: "Dawid", old: lead && lead.erikaScore != null ? lead.erikaScore : null };
}

module.exports = { formTerm, treeEval, erikaEff, dawidTree, scorePatch };
