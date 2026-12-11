// Планировщик монтажей — чистая логика (без React). Используется в App.jsx → MontagePlanner.
// Данные: заказы (db.orders), план бригады (K.data.plan.items / abs), сборщики (fin.emps), смены (crewAllShifts).
// Формат записи плана не меняется: одна запись = один день {date,type,order,crew[],time,note,src}.
// Поэтому приложение смен сборщика видит план как раньше.

// ── даты (локальные ISO yyyy-mm-dd) ──
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today0 = () => iso(new Date());
export const addD = (d, k) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + k); return iso(x); };
export const wday = (d) => new Date(d + "T12:00").getDay(); // 0 вс … 6 сб
export const monOf = (d) => addD(d, -((wday(d) + 6) % 7));
export const dot = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join(".") : "—");
export const dm = (d) => dot(d).slice(0, 5);
export const WD = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
export const isWork = (d, cfg) => wday(d) !== 0 && (cfg.sat || wday(d) !== 6);
export const nextWork = (d, cfg, inclusive = false) => { let x = inclusive ? d : addD(d, 1); for (let i = 0; i < 14 && !isWork(x, cfg); i++) x = addD(x, 1); return x; };
export const workSpan = (start, n, cfg) => { const out = [nextWork(start, cfg, true)]; while (out.length < n) out.push(nextWork(out[out.length - 1], cfg)); return out; };
export const workDiff = (a, b, cfg) => { // рабочих дней от a до b (со знаком)
  if (a === b) return 0; const s = a < b ? 1 : -1; let n = 0, x = a;
  for (let i = 0; i < 400 && x !== b; i++) { x = addD(x, s); if (isWork(x, cfg)) n += s; } return n;
};

// Нормы у всех заказов разные (владелец, 11.12): дни и людей ставим в заказе; тут только значения по умолчанию.
export const CFG0 = { sat: true, minShop: 0, crewN: 2, horizon: 30 };
export const cfgOf = (cd) => ({ ...CFG0, ...((cd && cd.cfg && cd.cfg.mplan) || {}) });
export const FIELD = ["install", "fix", "deliv"]; // выезды: человек не в цеху

// ── заказ ──
const chk = (o, st, re) => { const c = (o.checks || {})[st] || {}; return Object.keys(c).some((k) => re.test(k)); };
const chkAny = (o, re) => Object.keys(o.checks || {}).some((st) => chk(o, st, re));
export const amountOf = (o) => +((o.f || {}).amount) || +o.amount || 0;
export function estDays(o) { const f = o.f || {}; if (+f.montageDays) return +f.montageDays; const a = amountOf(o); return !a ? 2 : a <= 15000 ? 1 : a <= 35000 ? 2 : a <= 60000 ? 3 : 4; }
export const crewNOf = (o, cfg) => +((o.f || {}).montageCrew) || cfg.crewN;

// Готовность к монтажу. Физические пункты (сборка, столешница, комплектующие) блокируют выезд,
// доплата и подтверждение клиента — нет, но подсвечиваются.
export function readiness(o) {
  const f = o.f || {}, comps = Array.isArray(o.components) ? o.components : [];
  const compNeed = comps.filter((c) => c.ordered || c.qty || c.supplier);
  const R = [
    { k: "prod", label: "Сборка в цеху", hard: true,
      ok: !!f.assemblyFact || chkAny(o, /Сборка завершена|готов к доставке|Заказ собран|Заказ на складе/i),
      date: f.assemblyFact || f.assemblyPlan || f.factoryReady || null, dateLbl: f.assemblyFact ? "собран" : "сборка" },
    { k: "blat", label: "Столешница", hard: true,
      ok: !!f.blatNone || chk(o, "blat", /на складе/i), na: !!f.blatNone, date: f.blatReady || null, dateLbl: "готовность" },
    { k: "comp", label: "Комплектующие", hard: true,
      ok: !!f.compOk || (compNeed.length > 0 && compNeed.every((c) => c.received)) || (comps.length > 0 && comps.every((c) => c.received)),
      date: f.viyarDelivery || null, dateLbl: "доставка Вияр" },
    { k: "pay", label: "Доплата", hard: false, ok: !!f.payFact || chk(o, "prepay", /Доплата получена/i), date: f.payDue || null, dateLbl: "срок" },
    { k: "client", label: "Клиент подтвердил дату", hard: false, ok: chk(o, "montage", /Клиент подтверждён/i), date: null },
  ];
  const hardLeft = R.filter((r) => r.hard && !r.ok);
  const noDate = hardLeft.filter((r) => !r.date);
  const readyDate = hardLeft.length ? (noDate.length ? null : hardLeft.map((r) => r.date).sort().slice(-1)[0]) : (f.assemblyFact || null);
  const lvl = !hardLeft.length ? (R.every((r) => r.ok) ? "ok" : "soft") : noDate.length ? "bad" : "wait";
  return { items: R, hardLeft, noDate, readyDate, lvl, score: R.filter((r) => r.ok).length };
}

// Какие изменения в заказ делает переключатель готовности (пишем в те же поля, что и карточка заказа).
export function toggleReady(o, k, on, me, today) {
  const f = { ...(o.f || {}) }, checks = { ...(o.checks || {}) }, mark = { by: me || "—", at: Date.now() };
  const setChk = (st, names) => { const c = { ...(checks[st] || {}) }; names.forEach((n) => { if (on) c[n] = c[n] || mark; else delete c[n]; }); checks[st] = c; };
  let components = o.components;
  if (k === "prod") { setChk("assembly", ["Сборка завершена", "Заказ готов к доставке"]); if (on) f.assemblyFact = f.assemblyFact || today; else delete f.assemblyFact; }
  if (k === "blat") { setChk("blat", ["Столешница на складе"]); if (!on) delete f.blatNone; }
  if (k === "comp") { if (Array.isArray(components) && components.length) components = components.map((c) => ({ ...c, received: on })); if (on) f.compOk = true; else delete f.compOk; }
  if (k === "pay") { setChk("prepay", ["Доплата получена"]); if (on) f.payFact = f.payFact || today; else delete f.payFact; }
  if (k === "client") setChk("montage", ["Клиент подтверждён"]);
  return { ...o, f, checks, components };
}

// ── очередь ──
export function queueOf({ orders, items, today, cfg }) {
  const fut = {}, past = {};
  (items || []).forEach((i) => { if (!i.order || !FIELD.includes(i.type)) return; const n = String(i.order); (i.date >= today ? fut : past)[n] = [...((i.date >= today ? fut : past)[n] || []), i]; });
  const yearAgo = Date.now() - 400 * 86400000;
  const rows = [];
  for (const o of orders || []) {
    const f = o.f || {}; if (o.deleted || f.montageFact || ["done", "closed", "cancelled"].includes(o.status)) continue;
    const num = String(o.num);
    const started = !!(f.depositDate || f.deposit || chk(o, "deposit", /Задаток получен/i));
    const prodOn = !!(f.assemblyPlan || f.assemblyFact || f.montagePlan || chk(o, "technolog", /./));
    if (!started || !prodOn) continue;
    if ((o.createdMs || 0) && o.createdMs < yearAgo && !fut[num]) continue;
    const rd = readiness(o), mp = f.montagePlan || null, F = (fut[num] || []).sort((a, b) => a.date.localeCompare(b.date));
    const stale = !F.length && mp && mp < today;
    const g = F.length ? "plan" : stale ? "check" : "wait";
    rows.push({ o, num, client: o.client || "", amount: amountOf(o), mgr: (o.resp || {}).manager || "", mp, rd, days: estDays(o), estD: !+f.montageDays, crewN: crewNOf(o, cfg),
      plan: F, past: (past[num] || []), group: g, first: F[0] ? F[0].date : null });
  }
  const pr = (r) => (r.group === "check" ? 0 : 1);
  rows.sort((a, b) => pr(a) - pr(b) || String(a.first || a.mp || a.rd.readyDate || "9").localeCompare(String(b.first || b.mp || b.rd.readyDate || "9")) || b.amount - a.amount);
  return rows;
}

// ── профиль сборщиков ──
export function profiles({ emps, shifts, items, today }) {
  const lim = addD(today, -90), prof = {}, pair = {};
  emps.forEach((e) => {
    const L = ((shifts || {})[e.id] || []).filter((s) => s.day >= lim); let ins = 0, all = 0; const ord = new Set();
    L.forEach((s) => { all += s.work || 0; Object.entries(s.by || {}).forEach(([k, ms]) => { const [o, st] = k.split("|"); if (st === "install") ins += ms; if (o) ord.add(String(o)); }); });
    (items || []).forEach((i) => { if ((i.crew || []).includes(e.id) && i.order) ord.add(String(i.order)); });
    const planIns = (items || []).filter((i) => (i.crew || []).includes(e.id) && FIELD.includes(i.type)).length;
    prof[e.id] = { inst: all ? ins / Math.max(all, 1) : planIns ? 0.5 : 0.3, ord };
  });
  (items || []).filter((i) => i.date >= addD(today, -120) && (i.crew || []).length > 1).forEach((i) => { for (const a of i.crew) for (const b of i.crew) if (a !== b) pair[a + "|" + b] = (pair[a + "|" + b] || 0) + 1; });
  return { prof, pair };
}

// ── занятость ──
export function occupancy(items, abs) {
  const occ = {}, absM = {};
  (items || []).forEach((i) => (i.crew || []).forEach((e) => { ((occ[i.date] = occ[i.date] || {})[e] = (occ[i.date][e] || [])).push(i); }));
  (abs || []).forEach((a) => { (absM[a.date] = absM[a.date] || {})[a.emp] = a; });
  return { occ, absM };
}

// ── автоплан ──
// Раскладывает заказы без будущих записей (и дозаполняет бригаду в записях без людей).
// Цена варианта: отклонение от цели (желаемая дата клиента или готовность), суббота, неполная бригада;
// бригада подбирается по доле монтажей, знакомству с заказом, загрузке недели и сработанности пар.
export function autoplan({ orders, items, abs, emps, shifts, today, cfg, only }) {
  // «check» (дата прошла, отметки нет) сам не ставим: сначала ответ «был монтаж или перенос», иначе можно поставить уже сделанный заказ.
  const q = queueOf({ orders, items, today, cfg }).filter((r) => (only ? only.includes(r.num) && r.group !== "plan" : r.group === "wait"));
  const { prof, pair } = profiles({ emps, shifts, items, today });
  const { occ, absM } = occupancy(items, abs);
  const busy = (d, e) => !!((occ[d] || {})[e] || []).length || !!(absM[d] || {})[e];
  const field = (d) => { let n = 0; Object.values(occ[d] || {}).forEach((L) => { if (L.some((i) => FIELD.includes(i.type))) n++; }); return n; };
  const avail = (d) => emps.filter((e) => !(absM[d] || {})[e.id]).length;
  const weekLoad = (e, d) => { const w = monOf(d); let n = 0; for (let i = 0; i < 7; i++) if (((occ[addD(w, i)] || {})[e] || []).length) n++; return n; };
  const take = (days, crew, it) => days.forEach((d) => crew.forEach((e) => { ((occ[d] = occ[d] || {})[e] = (occ[d][e] || [])).push(it); }));
  const nm = (id) => ((emps.find((e) => e.id === id) || { name: "?" }).name || "?").split(" ")[0];
  const drafts = [], skipped = [];
  const first = nextWork(today, cfg);

  const pri = (r) => (r.group === "check" ? 0 : 1);
  const tgtOf = (r) => { const rd = r.rd.readyDate ? nextWork(r.rd.readyDate, cfg) : null; const earliest = [first, rd].filter(Boolean).sort().slice(-1)[0];
    return { earliest, target: r.mp && r.mp >= earliest ? nextWork(r.mp, cfg, true) : earliest }; };
  const list = q.map((r) => ({ r, ...tgtOf(r) })).sort((a, b) => pri(a.r) - pri(b.r) || a.target.localeCompare(b.target) || b.r.amount - a.r.amount);

  for (const { r, earliest, target } of list) {
    if (r.rd.noDate.length && !r.mp) { skipped.push({ num: r.num, client: r.client, why: `не знаю, когда будет готов: ${r.rd.noDate.map((x) => x.label.toLowerCase()).join(", ")} — нет даты` }); continue; }
    const need = Math.max(1, r.crewN);
    let best = null;
    for (const n of need > 1 ? [need, need - 1] : [need]) {
      for (let k = 0, d = earliest; k < cfg.horizon; k++, d = nextWork(d, cfg)) {
        const days = workSpan(d, r.days, cfg);
        if (days.some((x) => field(x) + n > avail(x) - cfg.minShop)) continue;
        const cand = emps.filter((e) => days.every((x) => !busy(x, e.id)));
        if (cand.length < n) continue;
        const sc = (e) => { const p = prof[e.id] || { inst: 0.3, ord: new Set() }; return p.inst * 4 + (p.ord.has(r.num) ? 4 : 0) - weekLoad(e.id, d) * 0.9; };
        const sorted = [...cand].sort((a, b) => sc(b) - sc(a)); const crew = [sorted[0]];
        while (crew.length < n) { const rest = sorted.filter((e) => !crew.includes(e)).sort((a, b) => (sc(b) + crew.reduce((s, c) => s + (pair[c.id + "|" + b.id] || 0) * 0.6, 0)) - (sc(a) + crew.reduce((s, c) => s + (pair[c.id + "|" + a.id] || 0) * 0.6, 0))); crew.push(rest[0]); }
        const dist = workDiff(target, days[0], cfg);
        const cost = (dist > 0 ? dist * 2.5 : -dist * 3) + days.filter((x) => wday(x) === 6).length * 3 + (n < need ? 12 : 0) - crew.reduce((s, e) => s + sc(e), 0) * 0.3;
        if (!best || cost < best.cost) best = { cost, days, crew: crew.map((e) => e.id), n };
        if (dist >= 0 && best.cost <= cost && dist > 6) break; // дальше только хуже
      }
      if (best) break;
    }
    if (!best) { skipped.push({ num: r.num, client: r.client, why: `нет свободных ${need} чел. на ${r.days} дн. в ближайшие ${cfg.horizon} раб. дней (с учётом минимума в цеху: ${cfg.minShop})` }); continue; }
    const why = [];
    if (r.group === "check") why.push(`монтаж стоял на ${dot(r.mp)} и не отмечен — ставлю заново`);
    else if (r.mp) why.push(best.days[0] === nextWork(r.mp, cfg, true) ? `в день, который в заказе: ${dot(r.mp)}` : `в заказе ${dot(r.mp)}, ближайший возможный — ${dot(best.days[0])}`);
    else why.push(`даты в заказе нет — первый день после готовности`);
    if (r.rd.noDate.length) why.push(`⚠ не отмечено и без даты: ${r.rd.noDate.map((x) => x.label.toLowerCase()).join(", ")} — проверь готовность`);
    if (r.rd.readyDate && r.rd.hardLeft.length) why.push(`готовность: ${r.rd.hardLeft.map((x) => x.label.toLowerCase() + " " + dot(x.date)).join(", ")}`);
    if (r.estD) why.push(`${r.days} дн. — оценка по сумме заказа, поправь если иначе`);
    best.crew.forEach((e) => { const p = prof[e] || {}; const b = []; if (p.ord && p.ord.has(r.num)) b.push("уже работал на заказе"); if (p.inst >= 0.5) b.push(Math.round(p.inst * 100) + "% времени на монтажах"); if (b.length) why.push(nm(e) + ": " + b.join(", ")); });
    if (best.crew.length > 1 && pair[best.crew[0] + "|" + best.crew[1]]) why.push("эта пара уже работала вместе");
    if (best.n < need) why.push(`⚠ свободен только ${best.n} из ${need}`);
    const it = { order: r.num, type: "install" };
    take(best.days, best.crew, it);
    drafts.push({ key: r.num + ":" + best.days[0], num: r.num, client: r.client, days: best.days, crew: best.crew, why, short: best.n < need });
  }
  // записи в плане без людей → подобрать
  (items || []).filter((i) => i.date >= today && i.date <= addD(today, 14) && FIELD.includes(i.type) && !(i.crew || []).length).sort((a, b) => a.date.localeCompare(b.date)).forEach((i) => {
    const need = 2, fr = emps.filter((e) => !busy(i.date, e.id)).sort((a, b) => (prof[b.id] || {}).inst - (prof[a.id] || {}).inst).slice(0, need).map((e) => e.id);
    if (fr.length) { take([i.date], fr, i); drafts.push({ key: "fill:" + i.id, fill: i.id, num: String(i.order || ""), days: [i.date], crew: fr, why: ["в плане есть запись без бригады"] }); }
  });
  return { drafts, skipped };
}

// ── проверки плана ──
export function checks({ orders, items, abs, emps, shifts, today, cfg }) {
  const out = [], { occ, absM } = occupancy(items, abs), byNum = {};
  (orders || []).forEach((o) => { byNum[String(o.num)] = o; });
  const nm = (id) => ((emps.find((e) => e.id === id) || { name: "?" }).name || "?").split(" ")[0];
  const H = addD(today, 21);
  const fut = (items || []).filter((i) => i.date >= today && i.date <= H);
  fut.forEach((i) => {
    (i.crew || []).forEach((e) => { if ((absM[i.date] || {})[e]) out.push({ lvl: "red", key: "abs:" + i.id + e, date: i.date, num: i.order, text: `${dm(i.date)} №${i.order || "—"}: ${nm(e)} отсутствует` }); });
    (i.crew || []).forEach((e) => { const L = (occ[i.date] || {})[e] || []; if (L.length > 1 && L[0].id === i.id) out.push({ lvl: "red", key: "dbl:" + i.id + e, date: i.date, num: i.order, text: `${dm(i.date)}: ${nm(e)} в двух местах — ${L.map((x) => "№" + (x.order || "?")).join(" и ")}` }); });
    if (FIELD.includes(i.type) && !(i.crew || []).length) out.push({ lvl: "warn", key: "empty:" + i.id, date: i.date, num: i.order, text: `${dm(i.date)} №${i.order || "—"}: бригада не назначена` });
    const o = byNum[String(i.order)];
    if (o && i.type === "install") { const rd = readiness(o); if (rd.readyDate && i.date <= rd.readyDate) out.push({ lvl: "red", key: "early:" + i.id, date: i.date, num: i.order, text: `${dm(i.date)} №${i.order}: раньше готовности (${rd.hardLeft.map((x) => x.label.toLowerCase() + " " + dm(x.date)).join(", ")})` });
      else if (rd.noDate.length) out.push({ lvl: "warn", key: "nodate:" + i.order, date: i.date, num: i.order, text: `№${i.order}: не отмечено «${rd.noDate.map((x) => x.label).join("», «")}» и даты нет` }); }
    if (!isWork(i.date, { ...cfg, sat: true }) ) out.push({ lvl: "info", key: "sun:" + i.id, date: i.date, num: i.order, text: `${dm(i.date)} №${i.order || "—"}: воскресенье` });
  });
  // минимум в цеху
  for (let k = 0, d = today; k < 14; k++, d = addD(d, 1)) { if (!isWork(d, cfg)) continue; const av = emps.filter((e) => !(absM[d] || {})[e.id]).length; let f = 0; Object.values(occ[d] || {}).forEach((L) => { if (L.some((i) => FIELD.includes(i.type))) f++; });
    if (av - f < cfg.minShop) out.push({ lvl: "warn", key: "shop:" + d, date: d, text: `${WD[wday(d)]} ${dm(d)}: в цеху остаётся ${Math.max(0, av - f)} (минимум ${cfg.minShop})` }); }
  // затянувшийся монтаж: по плану закончился, а сегодня/вчера смены по этому заказу и факта нет
  const lastBy = {}; (items || []).forEach((i) => { if (i.order && FIELD.includes(i.type)) { const n = String(i.order); if (!lastBy[n] || i.date > lastBy[n].date) lastBy[n] = i; } });
  Object.entries(lastBy).forEach(([n, i]) => { const o = byNum[n]; if (!o || (o.f || {}).montageFact || i.date >= today) return;
    const y = addD(today, -1), who = emps.filter((e) => ((shifts || {})[e.id] || []).some((s) => (s.day === today || s.day === y) && (s.segs || []).some((g) => String(g.order) === n)));
    if (who.length && i.date >= addD(today, -5)) out.push({ lvl: "red", key: "over:" + n, num: n, overrun: { num: n, crew: who.map((e) => e.id) }, text: `№${n}: монтаж по плану закончился ${dm(i.date)}, а ${who.map((e) => nm(e.id)).join(", ")} ещё на нём — сдвинуть их следующие работы?` }); });
  const ord = { red: 0, warn: 1, info: 2 }, seen = new Set(); out.sort((a, b) => ord[a.lvl] - ord[b.lvl] || String(a.date || "").localeCompare(String(b.date || "")));
  return out.filter((a) => (seen.has(a.key) ? false : seen.add(a.key)));
}

// Сдвиг будущих работ людей на n рабочих дней (с даты from), начиная с самых поздних, чтобы не налезали.
export function shiftPlan(items, crew, from, n, cfg) {
  const L = (items || []).filter((i) => i.date >= from && (i.crew || []).some((e) => crew.includes(e)));
  return L.map((i) => { let d = i.date; for (let k = 0; k < n; k++) d = nextWork(d, cfg); return { id: i.id, date: d }; });
}

// Текст клиенту (PL) о дате монтажа
export function clientMsg(o, days, time) {
  const d0 = days[0], d1 = days[days.length - 1], name = String(o.client || "").trim().split(/\s+/)[0];
  const fmt = (d) => new Date(d + "T12:00").toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" });
  return `Dzień dobry${name ? " " + name : ""}! Tu GARNO Custom Furniture. Montaż Państwa mebli (zamówienie nr ${o.num}) planujemy ${days.length > 1 ? `od ${fmt(d0)} do ${fmt(d1)}` : `na ${fmt(d0)}`}${time ? `, ekipa będzie ok. ${time}` : ""}. Prosimy o potwierdzenie terminu — wystarczy odpisać „OK”. Dziękujemy!`;
}
export const waLink = (phone, text) => { const p = String(phone || "").replace(/\D/g, ""); const n = p.length === 9 ? "48" + p : p; return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null; };
