// ─── Оценка лида от Dawid — та же система, что «Оценка Эрики» в CRM (src/App.jsx: formTerm, treeEval, erikaEff) ───
// Контакт 1 → Срок (4 мес − / +) → Инфо по кухне → Расстояние (100 км) → Квартира
// 0 нет связи · 1 связь · 2 срок 4м+ · 2.5 4м+ с инфо · 3 4м− без инфо · 4 4м− с инфо (квал) · 4.5 + до 100 км + новая
// Пишем в те же поля, что Эрика: erikaTree, erikaScore, erikaScoreAt, erikaBy — в списке лидов это розовое «Э 4».

// Срок названием месяца или сезона («в марте», «у березні», «w marcu», «весной», «после нового года») → через сколько месяцев.
// Считаем от сегодняшней даты: «в марте» в декабре = 3 мес. Нет месяца в тексте → null.
const NL = "(?<!\\p{L})";
const MONTH_RE = [
  [0, "(январ|січ(ень|ня|ні)|stycz)"], [1, "(феврал|лют(ий|ого|ому|ім)|lut(y|ego|ym))"], [2, "(март|берез(ень|ня|ні)|mar(zec|ca|cu))"],
  [3, "(апрел|квіт(ень|ня|ні)|kwie(cie|tni))"], [4, "(ма[йяе](?!\\p{L})|травн|travn|maj[ua]?(?!\\p{L}))"], [5, "(июн|черв(ень|ня|ні)|czerw)"],
  [6, "(июл|лип(ень|ня|ні)|lip(iec|ca|cu))"], [7, "(август|серп(ень|ня|ні)|sierp)"], [8, "(сентябр|верес(ень|ня|ні)|wrze(sień|śnia|śniu))"],
  [9, "(октябр|жовт(ень|ня|ні)|październik|paźdz)"], [10, "(ноябр|листопад|listopad)"], [11, "(декабр|груд(ень|ня|ні)|grud(zień|nia|niu))"],
].map(([m, r]) => [m, new RegExp(NL + r, "iu")]);
const SEASON_RE = [
  [[2, 3, 4], new RegExp(NL + "(весн|навесн|wiosn)", "iu")], [[5, 6, 7], new RegExp(NL + "(летом|лето(?!\\p{L})|літом|влітку|літо(?!\\p{L})|latem|w lecie)", "iu")],
  [[8, 9, 10], new RegExp(NL + "(осен|осін|восени|jesie)", "iu")], [[11, 0, 1], new RegExp(NL + "(зим|взимку|zim)", "iu")],
];
const NEWYEAR_RE = new RegExp(NL + "(нов(ого|ым|ый|ому)\\s+год|нов(ого|ому|ий)\\s+р(ок|оку)|nowym\\s+rok|nowy\\s+rok)", "iu");
function termMonths(text, now = Date.now()) {
  const t = String(text || ""); if (!t) return null; const cur = new Date(now).getMonth();
  for (const [m, re] of MONTH_RE) if (re.test(t)) return (m - cur + 12) % 12;
  for (const [ms, re] of SEASON_RE) if (re.test(t)) return ms.includes(cur) ? 0 : (ms[0] - cur + 12) % 12;
  if (NEWYEAR_RE.test(t)) return (0 - cur + 12) % 12 || 0;
  return null;
}

function formTerm(l, now = Date.now()) { // копия из App.jsx + месяцы/сезоны
  const b = l && l.budgetTimeline;
  if (b === "withinMonth" || b === "within3m") return "lt4";
  if (b === "within6m" || b === "year") return "gt4";
  const re = /(termin|kiedy|срок|когда|термін|коли|termín|kdy)\s*(realizacji|монтажа|kuchni|реалізації)?\s*[:\-–—]\s*([^\n;|·]{1,60})/gi; let m, res = null;
  while ((m = re.exec(String((l && l.notes) || "")))) {
    const v = m[3].toLowerCase();
    const mo = termMonths(v, now); if (mo != null) { res = mo <= 4 ? "lt4" : "gt4"; continue; }
    if (/(pół\s*roku|6\s*mies|[5-9]\s*mies|1[0-2]\s*mies|powyżej|ponad|za rok|\brok\b|później|sprawdzić cenę|полгода|пол\s*года|[5-9]\s*мес|год|позже|пів\s*року|півроку|[5-9]\s*міс|1[0-2]\s*міс|рік|року|пізніше|перевірити ціну|лише ціну|půl\s*roku|[5-9]\s*měs|\brok\b|později|zjistit cenu)/.test(v)) res = "gt4";
    else if (/(od razu|natychmiast|jak najszybciej|asap|teraz|miesiąc|[1-4]\s*mies|1\s*[-–]\s*3|do\s*[1-4]|w ciągu\s*(miesiąca|[1-4])|сразу|срочно|месяц|[1-4]\s*мес|до\s*[1-4]|одразу|терміново|зараз|цьому місяці|цього місяця|місяць|протягом\s*[1-4]|[1-4]\s*міс|ihned|hned|měsíc|[1-4]\s*měs)/.test(v)) res = "lt4";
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
function dawidTree(lead, info, talked, now = Date.now()) {
  const t = {};
  if (talked) t.c1 = "yes"; // клиент ответил в мессенджере — контакт есть
  const tl = info && info.timeline ? formTerm({ notes: `Срок: ${info.timeline}` }, now) : null;
  const ft = formTerm(lead || {}, now);
  if (tl || ft) t.term = tl || ft; // клиент уточнил срок в разговоре → важнее формы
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

// ── Основная оценка лида (как клик менеджера по дереву в карточке — treeSet в App.jsx) ──
function scoreToQual(s) { const n = parseFloat(s) || 0; if (n <= 2) return "unqualified"; if (n <= 3) return "prequalified"; if (n === 4) return "qualified"; if (n === 4.5) return "mwp"; if (n === 5) return "salon"; if (n === 5.5) return "visited"; return "sale"; }
const TREE_KEYS = ["c1", "term", "kitchenInfo", "distance", "apartment"];
const LBL = { c1: "Контакт 1", term: "Срок", kitchenInfo: "Инфо по кухне", distance: "Расстояние", apartment: "Жильё" };
const VAL = { yes: "есть", no: "нет", wait: "ждём", lt4: "4 мес −", gt4: "4 мес +", near: "до 100 км", far: "100 км +", new: "новое", old: "старое" };
const ACT = { undefined: "Не определено", quote: "Просчёт" };
const DAWID_MANAGER = process.env.DAWID_MANAGER || "Danya"; // кому из менеджеров идут лиды после Dawid (если менеджера ещё нет)

// Заполняем ветки дерева, которые пусты (ответы менеджера не трогаем; свои прошлые ответы Dawid может обновить,
// например «ждём фото» → «есть»). Оценка/квалификация/«Просчёт» — по тем же правилам, что при клике менеджера.
const BUDGET = mo => mo <= 1 ? "withinMonth" : mo <= 3 ? "within3m" : mo <= 6 ? "within6m" : "year";
function mainPatch(l, add, now = Date.now(), info = null) {
  l = l || {}; const set = { ...(l.dawidTreeSet || {}) }; const u = {}; const changed = [];
  const want = { ...add };
  if (!want.term && !l.term) { const ft = formTerm(l, now); if (ft) want.term = ft; }
  for (const k of TREE_KEYS) {
    const v = want[k]; if (!v) continue;
    const mine = set[k] != null && set[k] === l[k];
    if ((l[k] == null || mine) && l[k] !== v) { u[k] = v; set[k] = v; changed.push(`${LBL[k]} — ${VAL[v] || v}`); }
  }
  if (!changed.length) return null;
  if (u.c1 && !l.c1At) { u.c1At = now; u.c1By = "Dawid"; }
  if (u.kitchenInfo === "wait") u.kiWaitAt = now; else if (u.kitchenInfo && l.kitchenInfo === "wait") u.kiAnsAt = now;
  if (l.preTreeScore == null) { u.preTreeScore = parseFloat(l.score) || 0; u.preTreeAction = l.action || "undefined"; }
  const m = { ...l, ...u }; const ev = treeEval(m); const pre = parseFloat(m.preTreeScore) || 0;
  const old = parseFloat(l.score) || 0; const notes = [];
  if (old < 5) {
    let sc = ev.score === null ? pre : (ev.done ? ev.score : Math.max(ev.score, pre));
    // Dawid не спрашивает про квартиру: срок до 4 мес + инфо по кухне + до 100 км от Варшавы → сразу 4.5
    if (sc === 4 && m.distance === "near" && m.apartment == null) sc = 4.5;
    u.score = sc; u.qualification = scoreToQual(sc); u.autoScored = true; u.scoreManual = false;
    if (sc !== old) { u.scoreTrail = [...(l.scoreTrail || [old]), sc]; notes.push(`оценка ${old} → ${sc}`); }
  }
  // «Просчёт» ставим только из начальных статусов: «Ждёт цену» (КП уже в карточке) и статусы менеджеров не трогаем
  if (ev.action === "quote" && (!l.action || ["undefined", "inWork", "waitingInfo"].includes(l.action)) && (parseFloat(u.score != null ? u.score : old) || 0) < 5) {
    u.action = "quote"; u.autoQuote = true; u.quoteSince = l.quoteSince || now; notes.push(`действие ${ACT[l.action || "undefined"] || l.action} → Просчёт`);
  }
  // срок из разговора → колонка «Срок» (если её ещё никто не заполнил)
  const mo = info && info.timeline ? termMonths(info.timeline, now) : null;
  if (mo != null && (!l.budgetTimeline || l.budgetTimeline === "unconfirmed")) u.budgetTimeline = BUDGET(mo);
  if (!l.manager && DAWID_MANAGER) { u.manager = DAWID_MANAGER; notes.push(`менеджер — ${DAWID_MANAGER}`); }
  u.dawidTreeSet = set;
  return { patch: u, hist: `🤖 Dawid квалифицировал: ${changed.join(" · ")}${notes.length ? " → " + notes.join(" · ") : ""}` };
}

module.exports = { termMonths, formTerm, treeEval, erikaEff, dawidTree, scorePatch, scoreToQual, mainPatch, DAWID_MANAGER };
