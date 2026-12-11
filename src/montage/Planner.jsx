// 🗓 Планировщик монтажей. Ручное планирование (клетка «сборщик × день», перетаскивание) + ⚡ Автоплан черновиком.
// Пишет в тот же план бригады (K.data.plan) и в поля заказа (montagePlan, montageDays, чек-листы) — как карточка заказа.
// Помощники из App.jsx приходят в kit, чтобы не тянуть их импортом (App.jsx — один большой файл).
import { useState, useMemo, useEffect, Fragment } from "react";
import * as P from "./plan.js";

const OCOL = ["#38bdf8", "#f59e0b", "#a78bfa", "#22c55e", "#f472b6", "#fb923c", "#2dd4bf", "#facc15", "#60a5fa", "#e879f9", "#4ade80", "#f87171"];
const ocol = (n) => { let h = 0; String(n || "").split("").forEach((c) => { h = (h * 31 + c.charCodeAt(0)) >>> 0; }); return OCOL[h % OCOL.length]; };
const TYPES = [["install", "Монтаж"], ["fix", "Доделка"], ["deliv", "Доставка"], ["measure", "Замер"], ["workshop", "Цех"], ["other", "Другое"]];
const tLbl = (t) => (TYPES.find((x) => x[0] === t) || [t, t])[1];
const MUT = "#8fa3c7"; // нейтральные кнопки: fBtn дописывает прозрачность к hex, rgba не подходит
const RD_ICON = { prod: "🛠", blat: "🪨", comp: "🔩", pay: "💳", client: "📞" };

export default function MontagePlanner({ db, updateDb, F, K, currentUser, onOpenOrder, kit }) {
  const { C, fBtn, fIn, CrewAva, crewAllShifts, KX, useIsMobile } = kit;
  const mob = useIsMobile();
  UI = { C, fBtn, mob };
  const can = kit.CREW_ADMIN.includes(currentUser);
  const cd = K.data, fin = F.fin;
  const today = P.today0();
  const [anchor, setAnchor] = useState(() => (mob ? today : P.monOf(today)));
  const [sel, setSel] = useState(null);          // открытый заказ (num)
  const [ed, setEd] = useState(null);            // форма записи
  const [draft, setDraft] = useState(null);      // {drafts, skipped}
  const [drag, setDrag] = useState(null);        // {kind:'q',num} | {kind:'it',id,emp}
  const [showAll, setShowAll] = useState(false);
  const [cfgOpen, setCfgOpen] = useState(false);
  const [toast, setToast] = useState("");
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3500); return () => clearTimeout(t); }, [toast]);

  const cfg = P.cfgOf(cd);
  const allEmps = useMemo(() => (fin ? fin.emps.filter((e) => e.active !== false && e.role !== "manager") : []), [fin]);
  const emps = useMemo(() => (cfg.field && cfg.field.length ? allEmps.filter((e) => cfg.field.includes(e.id)) : allEmps), [allEmps, cfg.field]);
  const shifts = useMemo(() => (cd ? crewAllShifts(cd.ev, Date.now()) : {}), [cd]);
  if (!cd || !fin) return <div style={{ padding: 20, color: C.muted }}>Загружаю план…</div>;

  const items = cd.plan.items || [], abs = cd.plan.abs || [], orders = db.orders || [];
  const byNum = {}; orders.forEach((o) => { byNum[String(o.num)] = o; });
  const name = (id) => ((allEmps.find((e) => e.id === id) || fin.emps.find((e) => e.id === id) || { name: "?" }).name);
  const first = (id) => { const n = name(id), f = n.split(" ")[0]; return allEmps.filter((e) => e.name.split(" ")[0] === f).length > 1 ? n : f; };
  const col = (id) => kit.crewColorOf(id, allEmps);
  const queue = P.queueOf({ orders, items, today, cfg });
  const qBy = {}; queue.forEach((r) => { qBy[r.num] = r; });
  const alerts = can ? P.checks({ orders, items, abs, emps, shifts, today, cfg }) : [];
  const days = Array.from({ length: mob ? 7 : 14 }, (_, i) => P.addD(anchor, i));
  const { occ, absM } = P.occupancy(items, abs);
  const dr = draft ? draft.drafts : [];
  const drOn = (d, e) => dr.filter((x) => x.days.includes(d) && x.crew.includes(e));

  // ── запись в заказ ──
  const orderPatch = (num, fn, hist) => updateDb((p) => ({ ...p, orders: (p.orders || []).map((o) => {
    if (String(o.num) !== String(num)) return o; const n = fn({ ...o });
    return hist ? { ...n, history: [...(n.history || []), { date: kit.nowStr(), by: currentUser, action: hist }] } : n; }) }));
  const setMontDates = (num, ds, crew, extra) => orderPatch(num, (o) => { const c = { ...(o.checks || {}) }, m = { ...(c.montage || {}) }, mk = { by: currentUser, at: Date.now() };
    if (ds.length) { m["Монтаж назначен"] = m["Монтаж назначен"] || mk; if (crew && crew.length) m["Бригада назначена"] = m["Бригада назначена"] || mk; }
    c.montage = m; return { ...o, checks: c, f: { ...(o.f || {}), montagePlan: ds[0] || (o.f || {}).montagePlan, ...(extra || {}) } }; },
    ds.length ? `📅 Монтаж: ${ds.length > 1 ? P.dm(ds[0]) + "–" + P.dm(ds[ds.length - 1]) : P.dot(ds[0])}${crew && crew.length ? " · " + crew.map(first).join(" + ") : ""} (планировщик)` : null);

  // ── действия с планом ──
  const addBlock = ({ num, type, dates, crew, time, note }) => {
    K.op(KX.planAdd(dates.map((d) => ({ date: d, type, order: num || null, crew, time: time || "", note: note || "", src: "plan" }))));
    if (num && P.FIELD.includes(type)) setMontDates(num, dates, crew);
  };
  const orderItems = (num) => items.filter((i) => String(i.order) === String(num) && i.date >= today && P.FIELD.includes(i.type)).sort((a, b) => a.date.localeCompare(b.date));
  const unplan = (num) => { orderItems(num).forEach((i) => K.op(KX.planDel(i.id))); orderPatch(num, (o) => o, "📅 Монтаж убран из плана (планировщик)"); };
  const markDone = (num) => { const its = items.filter((i) => String(i.order) === String(num) && P.FIELD.includes(i.type) && i.date <= today).map((i) => i.date).sort();
    const d = its.length ? its[its.length - 1] : today;
    orderPatch(num, (o) => { const c = { ...(o.checks || {}) }; c.montage = { ...(c.montage || {}), "Монтаж завершён": { by: currentUser, at: Date.now() } }; return { ...o, checks: c, f: { ...(o.f || {}), montageFact: d } }; }, `✅ Монтаж выполнен ${P.dot(d)} (планировщик)`);
    items.filter((i) => String(i.order) === String(num) && i.date > today && P.FIELD.includes(i.type)).forEach((i) => K.op(KX.planDel(i.id)));
    setToast(`№${num}: монтаж отмечен выполненным`); };
  const moveOrder = (num, fromEmp, toDate, toEmp, fromDate) => { // перетащили блок заказа
    const its = orderItems(num).filter((i) => !fromEmp || (i.crew || []).includes(fromEmp) || !(i.crew || []).length);
    if (!its.length) return; const delta = P.workDiff(fromDate || its[0].date, toDate, cfg);
    const newDates = its.map((i) => { let d = i.date; const s = delta > 0 ? 1 : -1; for (let k = 0; k < Math.abs(delta); k++) d = s > 0 ? P.nextWork(d, cfg) : prevWork(d); return d; });
    its.forEach((i, k) => { let crew = i.crew || []; if (toEmp && fromEmp && toEmp !== fromEmp) crew = crew.includes(toEmp) ? crew : crew.map((e) => (e === fromEmp ? toEmp : e)); else if (toEmp && !crew.length) crew = [toEmp];
      K.op(KX.planSet({ id: i.id, date: newDates[k], crew })); });
    const all = orderItems(num).map((i) => i.date); setMontDates(num, [...newDates].sort(), null);
    setToast(`№${num} → ${P.dm(newDates[0])}${toEmp && toEmp !== fromEmp ? " · " + first(toEmp) : ""}`); void all; };
  const prevWork = (d) => { let x = P.addD(d, -1); for (let i = 0; i < 7 && !P.isWork(x, cfg); i++) x = P.addD(x, -1); return x; };
  const runAuto = (only) => { const R = P.autoplan({ orders, items, abs, emps, shifts, today, cfg, only });
    if (only) { setDraft((d) => ({ drafts: [...((d && d.drafts) || []).filter((x) => !only.includes(x.num)), ...R.drafts], skipped: R.skipped })); }
    else setDraft(R);
    if (!R.drafts.length) setToast(R.skipped.length ? "Не смог поставить — причины в черновике" : "Ставить нечего: всё в плане");
    if (R.drafts.length) setAnchor(P.monOf(R.drafts.map((x) => x.days[0]).sort()[0] < anchor ? today : anchor)); };
  const acceptDraft = (x) => { if (x.fill) K.op(KX.planSet({ id: x.fill, crew: x.crew })); else addBlock({ num: x.num, type: "install", dates: x.days, crew: x.crew });
    setDraft((d) => d && ({ ...d, drafts: d.drafts.filter((y) => y.key !== x.key) })); };
  const acceptAll = () => { dr.forEach(acceptDraft); setToast(`Принято: ${dr.length}`); setDraft(null); };
  const saveCfg = (patch) => K.op(KX.cfg({ mplan: { ...((cd.cfg || {}).mplan || {}), ...patch } }));

  // ── стили ──
  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 12 };
  const pill = (c, solid) => ({ display: "inline-flex", alignItems: "center", gap: 4, padding: "1px 7px", borderRadius: 999, fontSize: 11, fontWeight: 800, background: solid ? c : `${c}22`, color: solid ? "#00132f" : c, border: `1px solid ${c}55`, whiteSpace: "nowrap" });
  const lvlC = { ok: C.green, soft: C.yellow, wait: C.blue, bad: C.red };
  const lvlT = { ok: "готов", soft: "готов, не всё оплачено/подтверждено", wait: "будет готов", bad: "готовность не отмечена" };
  const RDots = ({ rd }) => <span style={{ display: "inline-flex", gap: 2 }}>{rd.items.map((r) => <span key={r.k} title={`${r.label}: ${r.ok ? "да" : r.date ? P.dot(r.date) : "нет"}`} style={{ width: 9, height: 9, borderRadius: 3, background: r.ok ? C.green : r.date ? C.blue : r.hard ? C.red : C.dim }} />)}</span>;

  // ── очередь ──
  const QCard = ({ r }) => { const c = ocol(r.num);
    return <div key={r.num} draggable={can && !mob} onDragStart={(e) => { setDrag({ kind: "q", num: r.num }); try { e.dataTransfer.setData("text", "q"); } catch { /* */ } }} onClick={() => setSel(r.num)}
      style={{ ...card, padding: "8px 10px", borderLeft: `4px solid ${c}`, cursor: "pointer", marginBottom: 6, background: sel === r.num ? C.accentDim : C.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}><b style={{ color: C.accent }}>№{r.num}</b><span style={{ color: C.text, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{r.client}</span>{RDots({ rd: r.rd })}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 11.5, color: C.muted, marginTop: 3 }}>
        {r.first ? <span style={pill(C.green)}>📅 {P.dm(r.first)}</span> : r.mp ? <span style={pill(r.group === "check" ? C.red : C.yellow)}>{r.group === "check" ? "было " : "хотят "}{P.dm(r.mp)}</span> : <span style={pill(C.dim)}>без даты</span>}
        <span style={{ color: r.estD ? C.yellow : C.muted }} title={r.estD ? "оценка — задай в карточке" : ""}>{r.days}{r.estD ? "?" : ""} дн × {r.crewN} чел</span>{r.amount ? <span>{kit.fmtZ(r.amount)}</span> : null}{r.mgr && <span>{r.mgr}</span>}</div>
      {r.group === "check" && can && <div style={{ display: "flex", gap: 6, marginTop: 6 }} onClick={(e) => e.stopPropagation()}>
        <button onClick={() => markDone(r.num)} style={fBtn(C.green, true, { padding: "4px 10px", minHeight: 28, fontSize: 12 })}>✓ Смонтирован</button>
        <button onClick={() => runAuto([r.num])} style={fBtn(C.accent, false, { padding: "4px 10px", minHeight: 28, fontSize: 12 })}>⚡ Поставить заново</button></div>}
    </div>; };
  const groups = [["check", "Проверить: дата прошла, монтаж не отмечен", C.red], ["wait", "Ждут даты", C.yellow], ["plan", "Уже в плане", C.green]];

  // ── доска ──
  const dayStat = (d) => { const av = allEmps.filter((e) => !(absM[d] || {})[e.id]).length; let f = 0; Object.values(occ[d] || {}).forEach((L) => { if (L.some((i) => P.FIELD.includes(i.type))) f++; });
    dr.forEach((x) => { if (x.days.includes(d) && !x.fill) f += x.crew.length; }); return { av, f, shop: av - f }; };
  const cellDrop = (d, e) => { if (!drag || !can) return; const g = drag; setDrag(null);
    if (g.kind === "q") { const r = qBy[g.num]; if (!r) return; setEd({ num: g.num, type: "install", start: d, n: r.days, crew: suggestCrew(d, r.days, e, r.crewN), time: "", note: "" }); }
    else if (g.kind === "it") { const it = items.find((i) => i.id === g.id); if (!it) return; if (it.order && P.FIELD.includes(it.type)) moveOrder(it.order, g.emp, d, e, it.date);
      else K.op(KX.planSet({ id: it.id, date: d, crew: (it.crew || []).map((x) => (x === g.emp ? e : x)) })); } };
  const suggestCrew = (d, n, e0, need) => { const ds = P.workSpan(d, n, cfg); const free = (id) => ds.every((x) => !((occ[x] || {})[id] || []).length && !(absM[x] || {})[id]);
    const out = e0 ? [e0] : []; emps.filter((e) => !out.includes(e.id) && free(e.id)).forEach((e) => { if (out.length < (need || cfg.crewN)) out.push(e.id); }); return out; };
  const Chip = ({ it, e }) => { const c = it.order ? ocol(it.order) : C.muted, o = byNum[String(it.order)], prevSame = items.some((j) => j.order && j.order === it.order && (j.crew || []).includes(e) && j.date === prevWork(it.date));
    const bad = (absM[it.date] || {})[e] || ((occ[it.date] || {})[e] || []).length > 1;
    return <div key={it.id} draggable={can && !mob} onDragStart={(ev) => { ev.stopPropagation(); setDrag({ kind: "it", id: it.id, emp: e }); try { ev.dataTransfer.setData("text", "it"); } catch { /* */ } }}
      onClick={(ev) => { ev.stopPropagation(); if (it.order && byNum[String(it.order)]) setSel(String(it.order)); else setEd({ id: it.id, num: it.order || "", type: it.type, start: it.date, n: 1, crew: it.crew || [], time: it.time || "", note: it.note || "" }); }}
      title={`${it.order ? "№" + it.order + " " + ((o && o.client) || "") : tLbl(it.type)}${it.note ? " · " + it.note : ""}`}
      style={{ background: `${c}2e`, border: `1px solid ${bad ? C.red : c + "88"}`, borderLeft: prevSame ? `1px dashed ${c}` : `4px solid ${c}`, borderRadius: 7, padding: "3px 5px", fontSize: 11.5, lineHeight: 1.25, cursor: "pointer", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: C.text }}>
      {bad && <b style={{ color: C.red }}>! </b>}{it.order ? <b>№{it.order}</b> : <b>{tLbl(it.type)}</b>}{it.type !== "install" && it.order ? <span style={{ color: C.muted }}> {tLbl(it.type).toLowerCase()}</span> : null}{it.time ? <span style={{ color: C.muted }}> {it.time}</span> : null}</div>; };
  const DChip = ({ x }) => { const c = x.num ? ocol(x.num) : C.accent;
    return <div key={x.key} onClick={(ev) => { ev.stopPropagation(); if (x.num) setSel(x.num); }} title={x.why.join("\n")} style={{ border: `1.5px dashed ${c}`, background: `${c}14`, borderRadius: 7, padding: "3px 5px", fontSize: 11.5, color: c, fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden" }}>⚡ №{x.num}</div>; };
  const colW = mob ? 92 : "minmax(78px,1fr)";
  const grid = { display: "grid", gridTemplateColumns: `${mob ? 96 : 128}px repeat(${days.length},${typeof colW === "number" ? colW + "px" : colW})`, minWidth: mob ? 96 + days.length * 92 : 0 };

  const selRow = sel ? (qBy[sel] || (byNum[sel] ? { o: byNum[sel], num: sel, client: byNum[sel].client, rd: P.readiness(byNum[sel]), days: P.estDays(byNum[sel]), crewN: P.crewNOf(byNum[sel], cfg), mp: (byNum[sel].f || {}).montagePlan, amount: P.amountOf(byNum[sel]), group: "plan" } : null)) : null;
  const red = alerts.filter((a) => a.lvl === "red").length, warn = alerts.filter((a) => a.lvl === "warn").length;

  return <div style={{ position: "relative" }}>
    {/* шапка */}
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
      <div><div style={{ fontSize: 20, fontWeight: 800, color: C.text }}>🗓 Планировщик монтажей</div>
        <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>нажми на клетку — впиши работу · перетащи заказ из очереди или с доски · ⚡ — разложить остальное</div></div>
      <div style={{ flex: 1 }} />
      <button onClick={() => setAnchor((a) => P.addD(a, -7))} style={fBtn(MUT, false, { padding: "6px 12px" })}>◀</button>
      <button onClick={() => setAnchor(mob ? today : P.monOf(today))} style={fBtn(C.accent, false, { padding: "6px 12px" })}>Сегодня</button>
      <button onClick={() => setAnchor((a) => P.addD(a, 7))} style={fBtn(MUT, false, { padding: "6px 12px" })}>▶</button>
      {can && <button onClick={() => setEd({ absence: true, emp: (emps[0] || {}).id, from: today, to: today, type: "off" })} style={fBtn(C.red, false)}>⛔ Отсутствие</button>}
      {can && <button onClick={() => setCfgOpen(true)} style={fBtn(MUT, false)} title="Настройки">⚙</button>}
      {can && <button onClick={() => runAuto()} style={{ ...fBtn(C.accent, true, { padding: "10px 16px", fontSize: 14 }) }}>⚡ Автоплан</button>}
    </div>
    {/* сигналы */}
    {alerts.length > 0 && <div style={{ ...card, padding: "8px 12px", marginBottom: 10, borderColor: red ? C.red + "66" : C.border }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }} onClick={() => setShowAll((v) => !v)}>
        <b style={{ color: red ? C.red : C.yellow }}>{red ? `⚠ ${red} проблем` : "Обрати внимание"}</b>{warn ? <span style={{ color: C.muted, fontSize: 12.5 }}>+ {warn} предупреждений</span> : null}<div style={{ flex: 1 }} /><span style={{ color: C.muted, fontSize: 12 }}>{showAll ? "свернуть" : "показать все"}</span></div>
      {(showAll ? alerts : alerts.slice(0, 3)).map((a) => <div key={a.key} style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 0", borderTop: `1px solid ${C.border}`, fontSize: 13 }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: a.lvl === "red" ? C.red : a.lvl === "warn" ? C.yellow : C.dim, flex: "none" }} />
        <span style={{ flex: 1, color: C.text, cursor: a.num ? "pointer" : "default" }} onClick={() => { if (a.num && byNum[String(a.num)]) setSel(String(a.num)); if (a.date) setAnchor(P.monOf(a.date)); }}>{a.text}</span>
        {a.overrun && can && <button onClick={() => { P.shiftPlan(items, a.overrun.crew, today, 1, cfg).forEach((x) => K.op(KX.planSet(x))); setToast("Сдвинул следующие работы на 1 день"); }} style={fBtn(C.accent, false, { padding: "3px 10px", minHeight: 28, fontSize: 12 })}>Сдвинуть на 1 день</button>}
      </div>)}
    </div>}
    {/* черновик автоплана */}
    {draft && <div style={{ ...card, padding: "10px 12px", marginBottom: 10, borderColor: C.accentBorder, background: C.accentDim }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><b style={{ color: C.accent }}>⚡ Черновик: {dr.length} {dr.length === 1 ? "запись" : "записей"}</b><span style={{ color: C.muted, fontSize: 12.5 }}>пунктиром на доске · наведи — увидишь почему так</span><div style={{ flex: 1 }} />
        {dr.length > 0 && <button onClick={acceptAll} style={fBtn(C.green, true)}>✓ Принять всё</button>}<button onClick={() => setDraft(null)} style={fBtn(MUT, false)}>Отменить</button></div>
      {dr.map((x) => <div key={x.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 0", borderTop: `1px solid ${C.accentBorder}`, fontSize: 13 }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: ocol(x.num), marginTop: 4, flex: "none" }} />
        <div style={{ flex: 1, minWidth: 0 }}><b style={{ color: C.text }}>№{x.num} {(byNum[x.num] || {}).client || ""}</b> <span style={{ color: C.muted }}>· {x.days.length > 1 ? P.dm(x.days[0]) + "–" + P.dm(x.days[x.days.length - 1]) : P.WD[P.wday(x.days[0])] + " " + P.dm(x.days[0])} · {x.crew.map(first).join(" + ")}</span>
          <div style={{ color: C.muted, fontSize: 12 }}>{x.why.join(" · ")}</div></div>
        <button onClick={() => acceptDraft(x)} style={fBtn(C.green, false, { padding: "3px 10px", minHeight: 28, fontSize: 12 })}>✓</button>
        <button onClick={() => setDraft((d) => ({ ...d, drafts: d.drafts.filter((y) => y.key !== x.key) }))} style={fBtn(MUT, false, { padding: "3px 10px", minHeight: 28, fontSize: 12 })}>✕</button></div>)}
      {draft.skipped.map((s) => <div key={s.num} style={{ padding: "5px 0", borderTop: `1px solid ${C.accentBorder}`, fontSize: 12.5, color: C.muted, cursor: "pointer" }} onClick={() => setSel(s.num)}>⏸ <b style={{ color: C.text }}>№{s.num}</b> {s.client} — {s.why}</div>)}
    </div>}

    <div style={{ display: "grid", gridTemplateColumns: mob ? "1fr" : "290px minmax(0,1fr)", gap: 12, alignItems: "start" }}>
      {/* очередь */}
      <div style={{ maxHeight: mob ? 320 : "calc(100vh - 230px)", overflow: "auto", paddingRight: 2 }}>
        {groups.map(([g, t, c]) => { const L = queue.filter((r) => r.group === g); if (!L.length) return null;
          return <div key={g} style={{ marginBottom: 10 }}><div style={{ fontSize: 11.5, fontWeight: 900, color: c, textTransform: "uppercase", letterSpacing: 0.5, margin: "2px 0 6px" }}>{t} · {L.length}</div>{L.map((r) => QCard({ r }))}</div>; })}
        {!queue.length && <div style={{ color: C.muted, fontSize: 13, padding: 10 }}>Заказов, которые ждут монтажа, нет.</div>}
        <div style={{ fontSize: 11, color: C.dim, lineHeight: 1.5, marginTop: 4 }}>Квадратики — готовность: 🛠 сборка · 🪨 столешница · 🔩 комплектующие · 💳 доплата · 📞 клиент подтвердил. <span style={{ color: C.green }}>■</span> есть <span style={{ color: C.blue }}>■</span> есть дата <span style={{ color: C.red }}>■</span> нет даты</div>
      </div>
      {/* доска */}
      <div style={{ ...card, overflow: "auto", padding: 0 }}>
        <div style={grid}>
          <div style={{ position: "sticky", left: 0, zIndex: 2, background: C.surface, borderBottom: `1px solid ${C.borderMd}`, padding: 6, fontSize: 11, color: C.muted }}>{P.dot(days[0]).slice(0, 5)} – {P.dot(days[days.length - 1]).slice(0, 5)}</div>
          {days.map((d) => { const st = dayStat(d), w = P.wday(d), off = !P.isWork(d, cfg);
            return <div key={d} style={{ padding: "5px 4px", borderBottom: `1px solid ${C.borderMd}`, borderLeft: `1px solid ${C.border}`, background: d === today ? C.accentDim : off ? "rgba(0,0,0,.18)" : "transparent", textAlign: "center" }}>
              <div style={{ fontSize: 11, fontWeight: 900, color: w === 0 ? C.red : d === today ? C.accent : C.muted }}>{P.WD[w]} {P.dm(d)}</div>
              {!off && <div style={{ fontSize: 10.5, color: st.shop < cfg.minShop ? C.red : C.dim }} title="на выездах / остаётся в цеху">🚚 {st.f} · 🏭 {Math.max(0, st.shop)}</div>}</div>; })}
          {emps.map((e) => <Fragment key={e.id}>{Row({ e })}</Fragment>)}
          {(() => { const L = items.filter((i) => days.includes(i.date) && !(i.crew || []).length); if (!L.length) return null;
            return <><div style={{ position: "sticky", left: 0, background: C.surface, padding: "6px 8px", fontSize: 12, color: C.red, borderTop: `1px solid ${C.border}` }}>Без людей</div>
              {days.map((d) => <div key={d} style={{ borderTop: `1px solid ${C.border}`, borderLeft: `1px solid ${C.border}`, padding: 3, display: "flex", flexDirection: "column", gap: 3 }}>{L.filter((i) => i.date === d).map((i) => Chip({ it: i, e: null }))}</div>)}</>; })()}
        </div>
      </div>
    </div>

    {sel && selRow && OrderSheet({ r: selRow })}
    {ed && Editor()}
    {cfgOpen && CfgSheet()}
    {toast && <div style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", background: C.surface, border: `1px solid ${C.accentBorder}`, color: C.text, padding: "10px 16px", borderRadius: 10, zIndex: 60, fontSize: 13.5, boxShadow: "0 6px 24px rgba(0,0,0,.4)" }}>{toast}</div>}
  </div>;

  function Row({ e }) {
    return <>
      <div style={{ position: "sticky", left: 0, zIndex: 1, background: C.surface, display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", borderTop: `1px solid ${C.border}`, minHeight: 46 }}>
        <CrewAva name={name(e.id)} color={col(e.id)} size={22} /><span style={{ fontSize: 12.5, color: C.text, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</span></div>
      {days.map((d) => { const a = (absM[d] || {})[e.id], L = ((occ[d] || {})[e.id] || []), D = drOn(d, e.id), off = !P.isWork(d, cfg);
        return <div key={d} onDragOver={(ev) => { if (can) ev.preventDefault(); }} onDrop={() => cellDrop(d, e.id)}
          onClick={() => { if (!can) return; if (a) { if (window.confirm(`${e.name}: убрать отсутствие ${P.dm(d)}?`)) K.op(KX.absDel(a.id)); return; } setEd({ num: "", type: "install", start: d, n: 1, crew: [e.id], time: "", note: "" }); }}
          style={{ borderTop: `1px solid ${C.border}`, borderLeft: `1px solid ${C.border}`, padding: 3, minHeight: 46, display: "flex", flexDirection: "column", gap: 3, cursor: can ? "pointer" : "default",
            background: a ? `repeating-linear-gradient(45deg,${C.red}18 0 6px,transparent 6px 12px)` : d === today ? "rgba(227,184,96,.05)" : off ? "rgba(0,0,0,.18)" : "transparent" }}>
          {a && <div style={{ fontSize: 11, color: C.red, fontWeight: 800 }}>{({ off: "выходной", sick: "болеет", away: "нет" })[a.type] || "нет"}</div>}
          {L.map((it) => Chip({ it, e: e.id }))}
          {D.map((x) => DChip({ x }))}
        </div>; })}
    </>;
  }

  function OrderSheet({ r }) {
    const o = r.o, f = o.f || {}, its = orderItems(r.num), [days_, setDays] = [r.days, (v) => orderPatch(r.num, (x) => ({ ...x, f: { ...(x.f || {}), montageDays: v } }), `Монтаж: ${v} дн.`)];
    const setN = (v) => orderPatch(r.num, (x) => ({ ...x, f: { ...(x.f || {}), montageCrew: v } }), `Монтаж: ${v} чел.`);
    const dates = its.map((i) => i.date), crew = [...new Set(its.flatMap((i) => i.crew || []))];
    const msg = dates.length ? P.clientMsg(o, dates, (its[0] || {}).time) : "";
    const wa = msg ? P.waLink(o.phone, msg) : null;
    return <Sheet onClose={() => setSel(null)} title={`№${r.num} · ${r.client || ""}`} sub={[o.phone, r.amount ? kit.fmtZ(r.amount) : null, (o.resp || {}).manager].filter(Boolean).join(" · ")}>
      <Sec t="Монтаж">
        {dates.length ? <div style={{ fontSize: 14, color: C.text, marginBottom: 6 }}>📅 <b>{dates.length > 1 ? P.dm(dates[0]) + " – " + P.dm(dates[dates.length - 1]) : P.WD[P.wday(dates[0])] + " " + P.dot(dates[0])}</b> · {crew.length ? crew.map(first).join(" + ") : <span style={{ color: C.red }}>без людей</span>}</div>
          : <div style={{ fontSize: 13.5, color: C.muted, marginBottom: 6 }}>Не в плане{r.mp ? ` · в заказе стоит ${P.dot(r.mp)}` : ""}</div>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Num label="дней" v={days_} set={setDays} disabled={!can} /><Num label="человек" v={r.crewN} set={setN} disabled={!can} />
</div>
        {r.estD && <div style={{ fontSize: 12, color: C.yellow, marginTop: 6 }}>Дни и люди не заданы — стоит оценка по сумме. Поставь как на самом деле, автоплан будет считать по этому.</div>}
        {can && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
          <button onClick={() => { setEd({ num: r.num, type: "install", start: dates[0] || P.nextWork(today, cfg), n: r.days, crew: crew.length ? crew : suggestCrew(dates[0] || P.nextWork(today, cfg), r.days, null, r.crewN), time: (its[0] || {}).time || "", note: "", replace: dates.length > 0 }); }} style={fBtn(C.accent, true)}>{dates.length ? "✎ Изменить" : "＋ Вписать вручную"}</button>
          <button onClick={() => { if (dates.length) unplan(r.num); runAuto([r.num]); setSel(null); }} style={fBtn(C.accent, false)}>⚡ Подобрать дату</button>
          {dates.length > 0 && <button onClick={() => { if (window.confirm(`Убрать №${r.num} из плана?`)) unplan(r.num); }} style={fBtn(C.red, false)}>Убрать</button>}
          <button onClick={() => { if (window.confirm(`Отметить №${r.num} смонтированным?`)) { markDone(r.num); setSel(null); } }} style={fBtn(C.green, false)}>✓ Смонтирован</button></div>}
      </Sec>
      <Sec t={`Готовность · ${lvlT[r.rd.lvl]}`} c={lvlC[r.rd.lvl]}>
        {r.rd.items.map((it) => <label key={it.k} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderBottom: `1px solid ${C.border}`, cursor: can ? "pointer" : "default" }}>
          <input type="checkbox" checked={it.ok} disabled={!can} onChange={(ev) => orderPatch(r.num, (x) => P.toggleReady(x, it.k, ev.target.checked, currentUser, today), `${ev.target.checked ? "☑" : "☐"} ${it.label} (планировщик)`)} style={{ width: 18, height: 18, accentColor: C.green }} />
          <span style={{ fontSize: 15 }}>{RD_ICON[it.k]}</span><span style={{ flex: 1, color: C.text, fontSize: 13.5 }}>{it.label}{!it.hard && <span style={{ color: C.dim, fontSize: 11.5 }}> · не блокирует</span>}</span>
          {!it.ok && it.date && <span style={pill(C.blue)}>{it.dateLbl} {P.dm(it.date)}</span>}{!it.ok && !it.date && it.hard && <span style={pill(C.red)}>нет даты</span>}
          {it.k === "blat" && !it.ok && can && <button onClick={(ev) => { ev.preventDefault(); orderPatch(r.num, (x) => ({ ...x, f: { ...(x.f || {}), blatNone: true } }), "Столешница не нужна"); }} style={fBtn(MUT, false, { padding: "2px 8px", minHeight: 26, fontSize: 11.5 })}>не нужна</button>}
        </label>)}
        <div style={{ fontSize: 11.5, color: C.dim, marginTop: 6 }}>Даты берутся из заказа: сборка — «Сборка, план», столешница — «Дата готовности столешницы», комплектующие — «Доставка с Вияра».</div>
      </Sec>
      {dates.length > 0 && <Sec t="Клиенту">
        <div style={{ fontSize: 12.5, color: C.muted, background: "rgba(0,0,0,.18)", borderRadius: 8, padding: 10, lineHeight: 1.45 }}>{msg}</div>
        <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" style={{ ...fBtn(C.green, true), textDecoration: "none", display: "inline-flex", alignItems: "center" }}>💬 WhatsApp</a>}
          <button onClick={() => { try { navigator.clipboard.writeText(msg); setToast("Текст скопирован"); } catch { window.prompt("Текст", msg); } }} style={fBtn(MUT, false)}>Копировать</button>
          {can && !r.rd.items.find((x) => x.k === "client").ok && <button onClick={() => orderPatch(r.num, (x) => P.toggleReady(x, "client", true, currentUser, today), "☑ Клиент подтвердил дату монтажа")} style={fBtn(C.accent, false)}>📞 Клиент подтвердил</button>}</div>
      </Sec>}
      {onOpenOrder && <button onClick={() => onOpenOrder(r.num)} style={{ ...fBtn(MUT, false), marginTop: 4 }}>Открыть заказ →</button>}
    </Sheet>;
  }

  function Editor() {
    const v = ed, setV = setEd;
    if (v.absence) { const save = () => { const L = []; for (let d = v.from; d <= v.to; d = P.addD(d, 1)) L.push({ emp: v.emp, date: d, type: v.type }); K.op(KX.absAdd(L)); setEd(null); setToast(`${name(v.emp)}: отсутствие ${P.dm(v.from)}${v.to !== v.from ? "–" + P.dm(v.to) : ""}`); };
      return <Sheet onClose={() => setEd(null)} title="⛔ Отсутствие" narrow>
        <Fld l="Кто"><select value={v.emp} onChange={(ev) => setV({ ...v, emp: ev.target.value })} style={fIn()}>{allEmps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Fld>
        <div style={{ display: "flex", gap: 8 }}><Fld l="С"><input type="date" value={v.from} onChange={(ev) => setV({ ...v, from: ev.target.value, to: ev.target.value > v.to ? ev.target.value : v.to })} style={fIn()} /></Fld><Fld l="По"><input type="date" value={v.to} min={v.from} onChange={(ev) => setV({ ...v, to: ev.target.value })} style={fIn()} /></Fld></div>
        <Fld l="Причина"><div style={{ display: "flex", gap: 6 }}>{[["off", "Выходной"], ["sick", "Болеет"], ["away", "Отпуск / нет"]].map(([k, l]) => <button key={k} onClick={() => setV({ ...v, type: k })} style={fBtn(C.red, v.type === k, { flex: 1 })}>{l}</button>)}</div></Fld>
        <button onClick={save} style={{ ...fBtn(C.accent, true), width: "100%", marginTop: 8 }}>Сохранить</button></Sheet>; }
    const ds = P.workSpan(v.start, Math.max(1, +v.n || 1), cfg);
    const conflicts = []; ds.forEach((d) => v.crew.forEach((e) => { if ((absM[d] || {})[e]) conflicts.push(`${first(e)} ${P.dm(d)} отсутствует`); const L = ((occ[d] || {})[e] || []).filter((i) => i.id !== v.id && !(v.replace && String(i.order) === String(v.num))); if (L.length) conflicts.push(`${first(e)} ${P.dm(d)} уже на №${L[0].order || tLbl(L[0].type)}`); }));
    const r = v.num ? qBy[v.num] || null : null, rd = v.num && byNum[v.num] ? P.readiness(byNum[v.num]) : null;
    const early = rd && rd.readyDate && ds[0] <= rd.readyDate;
    const save = () => {
      if (v.id) { K.op(KX.planSet({ id: v.id, date: v.start, crew: v.crew, type: v.type, order: v.num || null, time: v.time, note: v.note })); if (v.num && P.FIELD.includes(v.type)) setMontDates(v.num, [v.start], v.crew); setEd(null); return; }
      if (v.replace && v.num) orderItems(v.num).forEach((i) => K.op(KX.planDel(i.id)));
      addBlock({ num: v.num || null, type: v.type, dates: ds, crew: v.crew, time: v.time, note: v.note }); setEd(null); setSel(null);
      setToast(`${v.num ? "№" + v.num : tLbl(v.type)}: ${ds.length > 1 ? P.dm(ds[0]) + "–" + P.dm(ds[ds.length - 1]) : P.dm(ds[0])}${v.crew.length ? " · " + v.crew.map(first).join(" + ") : ""}`); };
    const opts = queue.filter((q) => q.group !== "plan" || q.num === v.num);
    return <Sheet onClose={() => setEd(null)} title={v.id ? "Запись в плане" : v.replace ? `№${v.num}: изменить монтаж` : "Вписать в план"} narrow>
      <Fld l="Что"><div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{TYPES.map(([k, l]) => <button key={k} onClick={() => setV({ ...v, type: k })} style={fBtn(C.accent, v.type === k, { padding: "5px 10px", minHeight: 30, fontSize: 12.5 })}>{l}</button>)}</div></Fld>
      <Fld l="Заказ"><select value={v.num || ""} onChange={(ev) => { const q = qBy[ev.target.value]; setV({ ...v, num: ev.target.value, n: q ? q.days : v.n, crew: q && v.crew.length < q.crewN ? suggestCrew(v.start, q.days, v.crew[0], q.crewN) : v.crew }); }} style={fIn()}>
        <option value="">— без заказа —</option>{opts.map((q) => <option key={q.num} value={q.num}>№{q.num} · {q.client}{q.mp ? " · " + P.dm(q.mp) : ""}</option>)}
        {v.num && !opts.some((q) => q.num === v.num) && <option value={v.num}>№{v.num}</option>}</select></Fld>
      <div style={{ display: "flex", gap: 8 }}><Fld l="Начало"><input type="date" value={v.start} onChange={(ev) => setV({ ...v, start: ev.target.value })} style={fIn()} /></Fld>
        {!v.id && <Fld l="Дней"><input type="number" min="1" max="10" value={v.n} onChange={(ev) => setV({ ...v, n: ev.target.value })} style={fIn({ width: 80 })} /></Fld>}
        <Fld l="Время"><input type="time" value={v.time} onChange={(ev) => setV({ ...v, time: ev.target.value })} style={fIn({ width: 110 })} /></Fld></div>
      {!v.id && ds.length > 1 && <div style={{ fontSize: 12, color: C.muted, margin: "-4px 0 8px" }}>дни: {ds.map((d) => P.WD[P.wday(d)] + " " + P.dm(d)).join(", ")}</div>}
      <Fld l="Кто"><div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{emps.map((e) => { const on = v.crew.includes(e.id), busy = ds.some((d) => (absM[d] || {})[e.id] || ((occ[d] || {})[e.id] || []).some((i) => i.id !== v.id && !(v.replace && String(i.order) === String(v.num))));
        return <button key={e.id} onClick={() => setV({ ...v, crew: on ? v.crew.filter((x) => x !== e.id) : [...v.crew, e.id] })} style={{ ...fBtn(on ? col(e.id) : MUT, on, { padding: "5px 10px", minHeight: 30, fontSize: 12.5 }), opacity: busy && !on ? 0.45 : 1 }} title={busy ? "занят или отсутствует" : ""}>{first(e.id)}{busy ? " •" : ""}</button>; })}</div></Fld>
      <Fld l="Заметка"><input value={v.note} onChange={(ev) => setV({ ...v, note: ev.target.value })} placeholder="например: забрать столешницу" style={fIn()} /></Fld>
      {early && <div style={{ color: C.red, fontSize: 12.5, marginBottom: 6 }}>⚠ Раньше готовности: {rd.hardLeft.map((x) => x.label.toLowerCase() + " " + P.dm(x.date)).join(", ")}</div>}
      {rd && rd.noDate.length > 0 && <div style={{ color: C.yellow, fontSize: 12.5, marginBottom: 6 }}>Готовность не отмечена: {rd.noDate.map((x) => x.label.toLowerCase()).join(", ")}</div>}
      {conflicts.length > 0 && <div style={{ color: C.red, fontSize: 12.5, marginBottom: 6 }}>⚠ {conflicts.slice(0, 4).join(" · ")}</div>}
      {r && r.estD && <div style={{ color: C.dim, fontSize: 12 }}>{r.days} дн. — оценка по сумме, поправь в карточке заказа.</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        {v.id && <button onClick={() => { K.op(KX.planDel(v.id)); setEd(null); }} style={fBtn(C.red, false)}>Удалить</button>}
        <button onClick={save} disabled={!v.num && v.type === "install" && !v.note} style={{ ...fBtn(C.accent, true), flex: 1, opacity: !v.num && v.type === "install" && !v.note ? 0.5 : 1 }}>{conflicts.length ? "Сохранить всё равно" : "Сохранить"}</button></div>
    </Sheet>;
  }

  function CfgSheet() {
    const fieldIds = cfg.field && cfg.field.length ? cfg.field : allEmps.map((e) => e.id);
    return <Sheet onClose={() => setCfgOpen(false)} title="⚙ Настройки планировщика" narrow>
      <Fld l="Кто ездит на монтажи (строки доски и автоплан)"><div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{allEmps.map((e) => { const on = fieldIds.includes(e.id);
        return <button key={e.id} onClick={() => saveCfg({ field: on ? fieldIds.filter((x) => x !== e.id) : [...fieldIds, e.id] })} style={fBtn(on ? col(e.id) : MUT, on, { padding: "5px 10px", minHeight: 30, fontSize: 12.5 })}>{e.name}</button>; })}</div></Fld>
      <Fld l="Минимум людей в цеху"><Num v={cfg.minShop} set={(x) => saveCfg({ minShop: x })} min={0} /></Fld>
      <Fld l="Людей на монтаж по умолчанию"><Num v={cfg.crewN} set={(x) => saveCfg({ crewN: x })} min={1} /></Fld>
      <Fld l="Суббота"><div style={{ display: "flex", gap: 6 }}><button onClick={() => saveCfg({ sat: true })} style={fBtn(C.accent, cfg.sat, { flex: 1 })}>рабочая</button><button onClick={() => saveCfg({ sat: false })} style={fBtn(C.accent, !cfg.sat, { flex: 1 })}>выходной</button></div></Fld>
      <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.5 }}>Длительность монтажа без отметки в заказе: до 15 тыс. — 1 день, до 35 тыс. — 2, до 60 тыс. — 3, больше — 4. Поправить — в карточке заказа здесь.</div>
    </Sheet>;
  }
}

// Мелкие элементы — на уровне модуля (стабильные, поля ввода не теряют фокус). Тема берётся из UI на время отрисовки.
let UI = {};
function Sheet({ title, sub, onClose, children, narrow }) { const { C, fBtn, mob } = UI;
  return <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,8,24,.55)", zIndex: 50, display: "flex", justifyContent: mob ? "stretch" : "flex-end", alignItems: mob ? "flex-end" : "stretch" }}>
    <div onClick={(ev) => ev.stopPropagation()} style={{ width: mob ? "100%" : narrow ? 420 : 460, maxHeight: mob ? "88vh" : "100vh", overflow: "auto", background: C.surface, borderLeft: `1px solid ${C.borderMd}`, borderRadius: mob ? "14px 14px 0 0" : 0, padding: "16px 16px 28px", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 12 }}><div style={{ flex: 1 }}><div style={{ fontSize: 17, fontWeight: 900, color: C.text }}>{title}</div>{sub && <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>{sub}</div>}</div>
        <button onClick={onClose} style={fBtn(MUT, false, { padding: "4px 10px", minHeight: 32 })}>✕</button></div>
      {children}</div></div>;
}
function Sec({ t, c, children }) { const { C } = UI; return <div style={{ marginBottom: 14 }}><div style={{ fontSize: 11.5, fontWeight: 900, color: c || C.accent, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{t}</div>{children}</div>; }
function Fld({ l, children }) { const { C } = UI; return <div style={{ marginBottom: 10, flex: 1 }}><div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>{l}</div>{children}</div>; }
function Num({ label, v, set, disabled, min = 1 }) { const { C, fBtn } = UI;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><button disabled={disabled || v <= min} onClick={() => set(v - 1)} style={fBtn(MUT, false, { padding: "2px 10px", minHeight: 30 })}>−</button>
    <b style={{ minWidth: 20, textAlign: "center", color: C.text }}>{v}</b><button disabled={disabled} onClick={() => set(v + 1)} style={fBtn(MUT, false, { padding: "2px 10px", minHeight: 30 })}>＋</button>{label && <span style={{ fontSize: 12.5, color: C.muted }}>{label}</span>}</span>;

}
