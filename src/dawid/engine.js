// ─── DAWID · АВТОПРОСЧЁТ КУХНИ ──────────────────────────────────────────────
// Из параметров кухни (что понял Dawid из карточки, переписки и фото) строит просчёт
// в формате конструктора CRM: секции на стенах, доп. позиции, свои позиции, план.
// Правила — по бланкам менеджеров (ноябрь 2026), см. RULES ниже.
// Цены берутся из каталога CRM (категория 0 = ламинат) через ctx.calcPriceOf.
// v7 (14.12): сборка как у менеджеров (86 просчётов CRM + переписки): под мойкой шкаф с ящиком См-60AiS, под духовкой — ящик С-60DiS,
// шкафов с 3 ящиками ≈ 1 на 1,6 м низа (от 1 до 5), LED 1 полоса, по умолчанию встроенный холодильник и духовка в пенале.

export const DAWID_VERSION = 14;  // v14 (18.12): кусок низа между углом и пеналами без верха не остаётся; флаг «на стене нет верха»
// v13:  // v13 (18.12): расстановка как в бланках — 1 шкаф с ящиками на ~4 м, плита на широком KIS, один угловой верх, угол со стойкой — угловой шкаф, антресоль по потолку
// v12:  // v12 (18.12): работы как в 22 бланках: столешница 380/м (+0,8 м угол), монтаж 3000/4500 по пеналам и длине, боки 500/250, большие кухни
// v11:  // v11 (18.12): LED не в цене — вариантом, если клиент просит (менеджеры так считают)
// v10:  // v10 (15.12): как первый вариант менеджера — в итоге ламинат и обычная столешница; камень и МДФ/акрил — подсказкой «+N zł»; ручки 600
// v9: камень и K3 сразу в итоге — менеджеры так не делают (7 из 8 кухонь)
// v8:   // v7 (14.12): сборка как у менеджеров — ящик под мойкой и духовкой, шкафы с ящиками по длине низа, LED, духовка в пенале по умолчанию
// v6:   // v6 (13.12): стена колонн / полуостров / сторона угла, состав «слева направо» из чтения, сверка с клиентом, кухня без плиты не выходит
export const DAWID_VERSION_PREV = 5;   // v5: верх на всю длину стен, высота потолка из чтения, проверка цены по длине кухни

export const RULES = {
  cat: 0,                                   // ламинат — самый дешёвый материал
  sinkPrice: {},                          // владелец 30.11: мойка по каталогу CRM (дороже)
  antresola: "Antresola 538/716",          // как у менеджеров: 59 из 86 антресолей высокие
  cornerMinWall: 190,                       // угловой шкаф, если обе стены ≥ 190 см (иначе глухой угол)
  sinkCornerCm: 100,                        // мойка ближе 100 см к углу → угловой шкаф под мойку
  montazPerCabinet: 200, montazMin: 3000, montazMax: 4500,
  zmywarka: 200,
  islandPanels: 900,
  // v6.2: детали, которые клиент показывает, а каталога для них нет. null — цена не задана владельцем: Dawid ставит деталь в флаг, не в сумму
  pulloutTable: null,                       // выдвижная столешница/стол из-под столешницы, zł за штуку
  secondRowPerM: null,                      // второй ряд верха (над верхними), zł за метр
  shelfDepthM: 0.25,                        // открытая полка: глубина для м² (цена — «Полка, скрытый монтаж» из CRM, 1700 zł/м²)
  shelfPerM2: 1700,                        // остров / барная стойка: боки + задняя стенка
  bokTall: 600, bokLow: 200,              // владелец 30.11: бок пенала 600, конец ряда 200 (до v12)
  // v12 (18.12) — работы как в 22 бланках менеджеров: новые ключи, чтобы старые настройки офиса их не перебили
  bokSlup: 500, bokEnd: 250,                // бок пенала 500, открытый конец нижнего ряда 250
  blatLamPerM: 380, blatCornerM: 0.8,       // столешница ламинат ≈ 380 zł за метр низа, угол +0,8 м
  montazBase: 3000, montazBig: 4500,        // монтаж 3000; 4500 — если пеналов ≥ 2 или кухня ≥ 7,4 м (17 из 22)
  montazBigTalls: 2, montazBigRunM: 7.4,
  bigKitchenM: 10,                          // от 10 м: бленды 1100, цоколь 900, производство 1300
  prodBigCab: 24000,                        // производство 1300, если шкафы от 24 000
  fridgeSidePanels: 2000,                   // отдельностоящий холодильник в нише
  blatPerM: 450,                            // оценка, проверить
  stonePerM: 1800, stoneMin: 4500,          // 15.12: каменная столешница (кварц/конгломерат/спек), как у менеджеров (avant 1004, «столешка камінь»)
  premiumCat: 3,                            // 15.12: МДФ / акрил / лак — доплата считается по K3 (подсказка менеджеру, в итог не входит)
  handles: 600,                             // 15.12: ручки — у менеджеров в 5 кухнях из 7 (0 — не добавлять)
  led: 700,                                 // цена LED, 1 полоса
  ledInBase: false,                         // 18.12: LED менеджеры в цену, как правило, не включают — только вариантом, если клиент просит
  kisMax: 5,                                // шкафов с 3 ящиками не больше 5 на кухню
  kisPerCm: 160,                            // (до v13) 1 шкаф с 3 ящиками на 1,6 м низа
  kisEveryCm: 400,                          // v13 (18.12, 22 бланка): медиана — ОДИН шкаф с 3 ящиками на кухню, ≈ 1 на 4 м низа (минимум 1)
  hobWideKis: 1,                            // v13: плита на одном широком шкафу с ящиками С-90/80KIS (8 из 11 бланков), а не 60 + 45
  cornerUpperMax: 1,                        // v13: угловой верхний HNу — не больше одного на кухню (в бланках ни разу двух)
  tallTopCm: 215,                           // v13: верх пенала от пола — антресоль подбирается по зазору до потолка
  sinkDrawer: 1,                            // как у менеджеров (75 из 86): под мойкой шкаф с ящиком См-60AiS (0 — дверка С-60)
  ovenDrawer: 1,                            // духовка под плитой: шкаф с ящиком С-60DiS (0 — фальш-панель С-60Df)
  amortPct: 0,                              // v7: «Amortyzacja» была +10%, пока Dawid собирал беднее менеджеров; теперь собирает как они — 0 (иначе двойная надбавка)
  ceilingCm: 270,                           // владелец 13.12: высота потолка, если неизвестна — средняя 2,7 м
  upperFromCm: 145,                         // низ верхних шкафов от пола (низ 85 + фартук 60)
  upperToCeiling: false,                    // владелец 13.12: верх до потолка — это сам HN (в каталоге CRM высота 1150, один шкаф); антресоли — только над пеналами
  pricePerM: 4300,                          // владелец 13.12: средняя цена за метр погонный (со стандартной столешницей и монтажем)
  priceFixed: 13600, pricePerMRun: 2100,    // проверка: ожидаемый итог = 13 600 + 2 100 × метры (по просчётам менеджеров)
};

// Один Dawid: числа правил живут в офисе (ag_settings.dawid_rules) — их правит владелец в студии «Просчётная» и сам Dawid
// после ночной сверки с менеджерами. Здесь — значения по умолчанию; useRules кладёт поверх них офисные перед каждым просчётом.
const RULES_BASE = { ...RULES };
export function useRules(o) {
  for (const k of Object.keys(RULES_BASE)) RULES[k] = RULES_BASE[k];
  // цены, которых пока нет (null в правилах), владелец задаёт в офисе — их тоже принимаем
  for (const [k, v] of Object.entries(o || {})) if (k in RULES_BASE && (typeof RULES_BASE[k] === "number" || RULES_BASE[k] === null) && v !== "" && v != null && Number.isFinite(+v)) RULES[k] = +v;
}

const CORNER_SQ = { floor: 58, top: 33 };

// ── утилиты ──────────────────────────────────────────────────────────────────
const num = v => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isNaN(n) ? 0 : n; };
const r100 = v => Math.round(v / 100) * 100;
function freeIntervals(occ, s, e) {
  const o = occ.filter(x => x.b > s && x.a < e).sort((a, b) => a.a - b.a);
  const out = []; let cur = s;
  for (const x of o) { if (x.a > cur) out.push([cur, x.a]); cur = Math.max(cur, x.b); }
  if (cur < e) out.push([cur, e]);
  return out.filter(([a, b]) => b - a >= 1);
}

// ── главный вход ─────────────────────────────────────────────────────────────
// params — объект от /api/dawid (или из заметок, если API недоступен)
// ctx — функции и данные CRM: { CALC_BY_CODE, calcPriceOf, planWalls, planBad, calcTotals }
// Один просчёт: Dawid перебирает все разумные расстановки (где мойка, где плита, с какого края колонны),
// отбрасывает недопустимые и берёт САМУЮ ДЕШЁВУЮ из допустимых — и пишет, почему именно её.
// То, что известно из данных клиента (координата мойки/плиты, стена колонн с плана), не перебирается.
export function buildDawidCalc(params, ctx, meta = {}) {
  const P0 = normalizeParams(params);
  const tried = [];
  const run = (P, tag) => {
    for (const v of variantsOf(P, ctx)) {
      const label = [tag, v.label].filter(Boolean).join(", ");
      let c = null;
      try { c = buildOne(v.P, ctx, meta, params); } catch (e) { tried.push({ label, err: String(e && e.message || e) }); continue; }
      tried.push({ label, c, total: Number(c.total) || 0, bad: validate(c, v.P, ctx), alt: v.alt || 0 });
    }
    return tried.some(t => t.c && !t.bad.length);
  };
  // не влезло → сначала духовка под плиту, потом холодильник без пенала (кухня без мойки/плиты не выходит никогда)
  if (!run(P0, "") && (P0.oven !== "under_hob" || P0.fridge === "built_in")) {
    const P1 = P0.oven !== "under_hob" ? { ...P0, oven: "under_hob" } : P0;
    if (!(P1 !== P0 && run(P1, "духовка под плитой — колонна не влезла")) && P0.fridge === "built_in")
      run({ ...P1, fridge: "none" }, P1 !== P0 ? "духовка под плитой и без пенала холодильника — не влезли" : "без пенала холодильника — не влез");
  }
  const ok = tried.filter(t => t.c && !t.bad.length).sort((a, b) => (a.alt || 0) - (b.alt || 0) || a.total - b.total || fillOf(a.c) - fillOf(b.c));
  // запасной путь не помог → остаёмся с составом клиента (колонны не выкидываем), просчёт на «проверить»
  const any = tried.filter(t => t.c && !/не влез/.test(t.label)).sort((a, b) => a.bad.length - b.bad.length || a.total - b.total);
  const best = ok[0] || any[0];
  if (!best) throw new Error("Dawid не смог расставить кухню ни в одном варианте");
  const c = best.c, d = c.dawid, rub = n => Math.round(n).toLocaleString("ru-RU");
  const next = ok.find(t => t !== best && t.total > best.total);
  d.variants = tried.map(t => ({ label: t.label, total: t.total ?? null, ok: !!(t.c && !t.bad.length), why: t.err ? [t.err] : t.bad })).sort((a, b) => (b.ok - a.ok) || (a.total ?? 1e9) - (b.total ?? 1e9));
  d.choice = ok.length
    ? `Выбрал: ${best.label}. Это самая дешёвая из ${ok.length} допустимых расстановок${next ? ` — следующая («${next.label}») дороже на ${rub(next.total - best.total)} zł` : ""}.` +
      (tried.length > ok.length ? ` Отброшено ${tried.length - ok.length}: ${[...new Set(tried.filter(t => !t.c || t.bad.length).flatMap(t => t.err ? [t.err] : t.bad))].slice(0, 4).join("; ")}.` : "")
    : `Допустимой расстановки нет — взял вариант с наименьшим числом проблем: ${best.label} (${best.bad.join("; ")}). Проверьте план.`;
  d.log.unshift(d.choice);
  if (!ok.length) { d.flags.unshift("Ни одна расстановка не прошла проверку — " + best.bad.join("; ")); d.hold = true; }
  if (ok.length && /не влез/.test(best.label)) d.flags.unshift(`Клиентский состав не поместился: ${best.label.split(",")[0]} — проверить с клиентом`);
  return c;
}

const fillOf = c => (c.dawid && c.dawid.fillers) || 0;
const cornersOf = W => { const out = []; for (let k = 0; k < W.length - 1; k++) if (W[k].c1 && W[k + 1].c0) out.push(k); return out; };
function variantsOf(P, ctx) {
  const n = P.walls.length;
  const W = ctx.planWalls({ shape: P.shape, lens: P.walls.map(w => String(Math.round(w.len))), gap: "120" });
  const win = P.walls.map((w, i) => (w.windows || []).length ? i : null).filter(i => i != null);
  // мойка: координата из данных — как есть; иначе под окном (если окно известно), иначе любая стена и любой угол (угловая мойка)
  let sinks;
  if (P.sink && (P.sink.wall === "island" || P.sink.center != null)) {
    sinks = [{ s: P.sink, l: P.sink.wall === "island" ? "мойка в острове" : `мойка на стене ${P.sink.wall + 1} (по данным)` }];
    if (P.sink.wall !== "island") {
      const k = P.sink.wall, L = W[k] ? W[k].len : 0;
      const bc = P.sink.besideCorner ? { besideCorner: true } : {};
      sinks.push({ s: { wall: k, center: null, ...bc }, l: `мойка на стене ${k + 1} (сдвинута — на месте из чтения не встала)`, alt: 1 });
      // короткая стена: мойку к краю, чтобы рядом встали посудомойка и плита
      if (L) [W[k].c0 ? 88 : 30, W[k].c1 ? L - (P.sink.besideCorner ? 130 : 88) : L - 30].forEach(c => sinks.push({ s: { wall: k, center: c, ...bc }, l: `мойка на стене ${k + 1} (у края — иначе не помещается)`, alt: 2 }));
    }
  }
  else {
    const ws = (win.length ? win : [...Array(n).keys()]).filter(i => P.walls[i].kind !== "tall");
    sinks = ws.map(i => ({ s: { wall: i, center: null }, l: `мойка на стене ${i + 1}${win.length ? " под окном" : ""}` }));
    if (!win.length) cornersOf(W).forEach(k => sinks.push({ s: { wall: k, center: W[k].len - 50 }, l: `мойка в углу ${k + 1} (угловая)` }));
  }
  const hobs = P.hob && (P.hob.wall === "island" || P.hob.center != null)
    ? [{ h: P.hob, l: P.hob.wall === "island" ? "плита в острове" : `плита на стене ${P.hob.wall + 1} (по данным)` },
       ...(P.hob.wall !== "island" ? [{ h: { wall: P.hob.wall, center: null }, l: `плита на стене ${P.hob.wall + 1} (сдвинута — на месте из чтения не встала)`, alt: 1 }] : [])]
    : [...Array(n).keys()].filter(i => P.walls[i].kind !== "tall").map(i => ({ h: { wall: i, center: null }, l: `плита на стене ${i + 1}` }));
  const hasTall = P.fridge !== "none" || P.oven === "column" || P.oven === "column_microwave" || P.pantry === true;
  let talls = [{ t: [P.tallWall, P.tallEnd], l: "" }];
  const tw = P.walls.findIndex(w => w.kind === "tall");
  if (tw >= 0) talls = [{ t: [tw, P.tallEnd || "start"], l: `колонны на стене ${tw + 1} (вся стена — колонны)` }];
  else if (hasTall && P.tallWall == null) {
    talls = [];
    W.forEach((w, i) => { if (P.walls[i].kind === "peninsula") return; if (!w.c0) talls.push({ t: [i, "start"], l: `колонны в начале стены ${i + 1}` }); if (!w.c1) talls.push({ t: [i, "end"], l: `колонны в конце стены ${i + 1}` }); });
    if (!talls.length) talls = [{ t: [null, null], l: "" }];
  } else if (hasTall) talls = [{ t: [P.tallWall, P.tallEnd], l: `колонны на стене ${P.tallWall + 1} (по данным)` }];
  const out = [];
  for (const a of sinks) for (const b of hobs) for (const t of talls)
    out.push({ P: { ...P, sink: a.s, hob: b.h, tallWall: t.t[0], tallEnd: t.t[1] }, label: [a.l, b.l, t.l].filter(Boolean).join(", "), alt: (a.alt || 0) + (b.alt || 0) });
  return out.slice(0, 60);
}

// что считается недопустимым (менеджер так не поставит)
function validate(c, P, ctx) {
  const bad = [], its = c.items.filter(x => x.wall != null);
  const f = c.dawid.flags.join(" | ");
  if (/Мойку не удалось|Плиту не удалось/.test(f)) bad.push("мойка или плита не встала");
  if (/Нет места под посудомойку/.test(f) && P.dishwasher) bad.push("нет места под посудомойку у мойки");
  if (/Наложение секций/.test(f)) bad.push("секции налезают друг на друга");
  const hob = its.find(x => x.hob), sink = its.find(x => x.sink || x.g === "cm" || x.g === "cmu"), tall = its.filter(x => x.zone === "tall" && x.g !== "ant");
  const gap = (a, b) => a.wall !== b.wall ? 1e9 : Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  if (hob && sink && gap(hob, sink) < 30) bad.push("плита вплотную к мойке");
  if (hob && tall.some(t => gap(hob, t) < 30)) bad.push("плита вплотную к колонне");
  if (hob) { const w = P.walls[hob.wall]; if (w && (w.windows || []).some(o => hob.x + 30 > o.from && hob.x + 30 < o.to)) bad.push("плита под окном (некуда вытяжку)"); }
  if ((c.dawid.bigGaps || 0) > 0) bad.push("дыра в ряду шире 15 см");
  return bad;
}

// одна расстановка — по правилам менеджеров
function buildOne(P, ctx, meta, params) {
  const dimFlags = checkDims(P);
  const log = [];          // какие правила сработали — показываем во вкладке Dawid
  const flags = [];        // что проверить менеджеру
  const items = []; let uid = 1;
  const plan = { shape: P.shape, lens: P.walls.map(w => String(Math.round(w.len))), gap: "120", kinds: P.walls.map(w => w.kind || "wall") };   // kinds: какая сторона стойка (peninsula) — её видят план, 3D и КП
  const W = ctx.planWalls(plan);
  const n = W.length;
  const floor = W.map(() => []), top = W.map(() => []);
  const custom = []; let cuid = 1;

  const keyOf = code => {
    if (ctx.CALC_BY_CODE[code]) return code;
    const norm = s => s.replace(/[СсЕеМмНнуУхХ]/g, m => ({ С: "C", с: "c", Е: "E", е: "e", М: "M", м: "m", Н: "H", н: "h", у: "u", У: "U", х: "x", Х: "X" })[m]).toLowerCase();
    return Object.keys(ctx.CALC_BY_CODE).find(k => norm(k) === norm(code)) || null;
  };
  const add = (code, wall, x, why) => {
    const k = keyOf(code); if (!k) { flags.push(`Нет в каталоге: ${code}`); return null; }
    const b = ctx.CALC_BY_CODE[k];
    const it = { uid: uid++, code: k, g: b.g.g, zone: b.g.z, w: b.s[1], cat: RULES.cat, price: ctx.calcPriceOf(k, RULES.cat), qty: 1, wall, x };
    if (RULES.sinkPrice[k] != null) { it.price = RULES.sinkPrice[k]; it.pm = true; }
    items.push(it);
    if (wall != null) {
      const layer = b.g.z === "top" ? top : floor;
      if (b.g.g !== "ant") layer[wall].push({ a: x, b: x + b.s[1], k });
    }
    if (why) log.push(why);
    return it;
  };
  const slots = [];        // места под технику без шкафа (посудомойка, ниша холодильника) — для 3D-визуализации
  const reserve = (wall, a, b, k) => { floor[wall].push({ a, b, k }); slots.push({ wall, x: a, w: b - a, k }); };
  const addCustom = (name, sum) => custom.push({ uid: cuid++, name, sum: String(Math.round(sum)) });

  // ── 1. Углы ────────────────────────────────────────────────────────────────
  // угол k — между стеной k и k+1; владелец угла — стена k (как в конструкторе CRM)
  const corners = [];
  for (let k = 0; k < n - 1; k++) {
    if (!(W[k].c1 && W[k + 1].c0)) { corners.push(null); continue; }
    const odd = [k, k + 1].some(i => P.walls[i].kind === "tall");
    if (odd) { corners.push("dead"); continue; }
    // v13: угол со стойкой / полуостровом — как обычный угол (угловой шкаф, если обе стороны ≥ cornerMinWall); раньше всегда глухой
    const big = Math.min(W[k].len, W[k + 1].len) >= RULES.cornerMinWall || P.shape === "U";
    if (!big && [k, k + 1].some(i => P.walls[i].kind === "peninsula")) { corners.push("dead"); continue; }   // короткая стойка — глухой угол, как раньше
    const sinkHere = P.sink && P.sink.wall !== "island" && P.sink.center != null && !P.sink.besideCorner && (
      (P.sink.wall === k && W[k].len - P.sink.center <= RULES.sinkCornerCm) ||
      (P.sink.wall === k + 1 && P.sink.center <= RULES.sinkCornerCm));
    if (sinkHere) { corners.push("cmu"); continue; }
    corners.push(big ? "cu" : "dead");
  }
  // диапазоны пола: начало стены после угла — 58 см (квадрат угла принадлежит предыдущей стене)
  const fs = W.map((w, i) => (w.c0 && i > 0 ? CORNER_SQ.floor : 0));
  const fe = W.map((w, i) => (w.c1 && corners[i] === "dead" ? w.len - CORNER_SQ.floor : w.len));
  let sinkDone = false;
  corners.forEach((c, k) => {
    if (c === "cmu") { add("Cму-100/60", k, W[k].len - 100, "Мойка у угла → угловой шкаф под мойку Cму-100/60"); sinkDone = true; }
    else if (c === "cu") add("Cу-100/60", k, W[k].len - 100, `Угол ${k + 1}: стены ≥ ${RULES.cornerMinWall} см → угловой Cу-100/60`);
    else if (c === "dead") log.push(`Угол ${k + 1}: короткие стены → глухой угол (закрывается блендой)`);
  });
  if (P.sink && P.sink.wall === "island") sinkDone = false;

  // ── 2. Пеналы ──────────────────────────────────────────────────────────────
  const tall = [];
  if (P.fridge === "built_in") tall.push(["PKx-60/1", "холодильник"]);
  if (P.oven === "column") tall.push(["Pk-60D", "духовка"]);
  if (P.oven === "column_microwave") tall.push(["Pk-60ADiS", "духовка + СВЧ"]);
  if (P.pantry === true) tall.push(["Pk2-60/1", "продукты"]);   // владелец: кладовой пенал только если видно на плане / клиент говорит
  const fsW = P.fridge === "freestanding" ? (P.fridgeWidth || 60) : 0;
  const tWall = P.walls.findIndex(w => w.kind === "tall");
  if (tWall >= 0 && W[tWall]) {   // клиент: «эта часть — колонны до потолка» → вся стена колонны, остаток — кладовые
    const room = fe[tWall] - fs[tWall] - fsW;
    let k = Math.floor(room / 60) - tall.length;
    while (k-- > 0) tall.push(["Pk2-60/1", "кладовая"]);
    log.push(`Стена ${tWall + 1} — колонны до потолка на всю длину (${Math.round(W[tWall].len)} см)`);
  }
  const tallW = tall.length * 60 + fsW;
  let tallWall = null, tallX = 0;
  if (tallW) {
    const open = [];
    W.forEach((w, i) => { if (!w.c0) open.push([i, "start"]); if (!w.c1) open.push([i, "end"]); });
    let pick = null;
    if (P.tallWall != null && W[P.tallWall]) pick = open.find(([i]) => i === P.tallWall) || [P.tallWall, W[P.tallWall].c0 ? "end" : "start"];
    if (P.tallWall != null && P.tallEnd && W[P.tallWall]) pick = [P.tallWall, P.tallEnd];
    if (tWall >= 0) pick = [tWall, "start"];
    if (!pick) pick = open.sort((a, b) => W[b[0]].len - W[a[0]].len)[0] || [0, "start"];
    [tallWall] = pick;
    tallX = pick[1] === "start" ? fs[tallWall] : fe[tallWall] - tallW;
    let x = tallX;
    if (fsW) { reserve(tallWall, x, x + fsW, "fridge"); addCustom("Bok słupka (nisza lodówki)", RULES.bokSlup); log.push(`Холодильник отдельностоящий → ниша ${fsW} см + боковины ${RULES.fridgeSidePanels} zł`); x += fsW; }
    // v13: антресоль по зазору над пеналом до потолка (потолок неизвестен — как у менеджеров, высокая)
    const tGap = P.ceiling ? P.ceiling - RULES.tallTopCm : null;
    const tAnt = tGap == null ? RULES.antresola : tGap >= 53.8 ? "Antresola 538/716" : tGap >= 35.9 ? "Antresola 359/537" : tGap >= 24.5 ? "Antresola 245/358" : null;
    for (const [code, what] of tall) { add(code, tallWall, x, null); if (tAnt) add(tAnt, tallWall, x, null); x += 60; }
    if (tall.length) log.push(`Пеналы: ${tall.map(t => t[1]).join(", ")}${tAnt ? ` + антресоли ${tAnt.replace("Antresola ", "")}${tGap != null ? ` (потолок ${P.ceiling})` : ""}` : ` — над пеналами до потолка ${Math.round(tGap)} см, антресоль не помещается`}`);
    addCustom("Bok słupka", RULES.bokSlup);
    if (tWall >= 0) {   // остаток стены колонн низом не заполняем: до 15 см бленда, больше — нестандартная колонна менеджером
      const rest = fe[tWall] - x;
      if (rest > 0.5) { reserve(tWall, x, fe[tWall], "rest"); if (rest > 15) flags.push(`Стена колонн: остаток ${Math.round(rest)} см — колонна нестандартной ширины (уточнить)`); }
    }
  }

  // ── 3. Мойка + посудомойка ─────────────────────────────────────────────────
  const dw = P.dishwasher;
  const snap = (a, e, desired, w) => {
    if (e - a < w) return null;
    let x = a + Math.round((desired - a) / 30) * 30;
    return Math.max(a, Math.min(e - w, x));
  };
  // место под мойку/плиту: ближе к желаемому, но так, чтобы остатки слева и справа закрывались шкафами без дыр
  // (side — сколько ещё займёт соседняя техника: посудомойка у мойки)
  // fixed — место известно с фото/слов клиента: сдвиг стоит 1 за см (держимся за место, только чтобы не было дыр),
  // иначе 1 за метр (место свободное — важнее закрыть ряд без остатков)
  const placeNear = (wall, desired, w, side = 0, fixed = false) => {
    const fi = freeIntervals(floor[wall], fs[wall], fe[wall]).filter(([a, b]) => b - a >= w);
    let best = null;
    for (const [a, b] of fi) for (let x = a; x <= b - w; x++) {
      const L = x - a, R = b - x - w;
      const un = side ? Math.min(R >= side ? unfill(L) + unfill(R - side) : 1e6, L >= side ? unfill(L - side) + unfill(R) : 1e6) : unfill(L) + unfill(R);
      const d = Math.abs(x - desired) / (fixed ? 1 : 100) + un * 3;
      if (!best || d < best.d - 1e-9) best = { x, d };
    }
    return best ? best.x : null;
  };
  const sideFree = (wall, x0, x1) => { // свободно слева и справа от [x0,x1]
    const fi = freeIntervals(floor[wall], fs[wall], fe[wall]);
    const L = fi.find(([a, b]) => b === x0); const R = fi.find(([a, b]) => a === x1);
    return { left: L ? L[1] - L[0] : 0, right: R ? R[1] - R[0] : 0 };
  };
  let sinkWall = null, sinkX = null;
  if (!sinkDone && P.sink && P.sink.wall !== "island") {
    sinkWall = W[P.sink.wall] ? P.sink.wall : (W.length > 1 ? 1 : 0);
    let desired = W[P.sink.wall] && P.sink.center != null ? P.sink.center - 30 : null;
    if (desired == null) { const win = ((P.walls[sinkWall] || {}).windows || [])[0]; desired = win ? (win.from + win.to) / 2 - 30 : (fs[sinkWall] + fe[sinkWall]) / 2 - 30; }
    sinkX = placeNear(sinkWall, desired, 60, dw || 0, W[P.sink.wall] && P.sink.center != null);
    if (sinkX == null) { // на указанной стене нет места → ставим мойку на другую стену, а не оставляем кухню без мойки
      for (let k = 0; k < W.length; k++) {
        if (k === sinkWall) continue;
        const x = placeNear(k, (fs[k] + fe[k]) / 2 - 30, 60, dw || 0);
        if (x != null) { flags.push(`Мойка не поместилась на стене ${sinkWall + 1} — поставлена на стену ${k + 1}, проверьте`); sinkWall = k; sinkX = x; break; }
      }
    }
    if (sinkX != null) { const sinkIt = add(RULES.sinkDrawer ? "См-60AiS" : "С-60", sinkWall, sinkX, RULES.sinkDrawer ? "Под мойкой шкаф с ящиком См-60AiS — как у менеджеров" : "Под мойкой шкаф с дверкой С-60"); if (sinkIt) sinkIt.sink = true; sinkDone = true; }
    else flags.push("Мойку не удалось поставить — нет места, проверьте план");
  }
  if (sinkDone && dw && sinkWall != null) {
    const sf = sideFree(sinkWall, sinkX, sinkX + 60);
    const pick = (sf.right >= dw && (sf.right >= sf.left || sf.left < dw)) ? [sinkX + 60, "right"] : (sf.left >= dw ? [sinkX - dw, "left"] : null);
    if (pick) { reserve(sinkWall, pick[0], pick[0] + dw, "dw"); log.push(`Посудомойка ${dw} см рядом с мойкой`); }
    else if (sf.right >= 45 || sf.left >= 45) { const x = sf.right >= 45 ? sinkX + 60 : sinkX - 45; reserve(sinkWall, x, x + 45, "dw"); log.push("Посудомойка 45 см (на 60 не хватило места)"); }
    else flags.push("Нет места под посудомойку рядом с мойкой");
  } else if (sinkDone && dw && corners.includes("cmu")) {
    const k = corners.indexOf("cmu"); // рядом с угловой мойкой: сразу за углом (стена k+1), иначе перед ней на стене k
    const x1 = placeNear(k + 1, fs[k + 1], dw);
    if (x1 != null && x1 <= fs[k + 1] + 1) { reserve(k + 1, x1, x1 + dw, "dw"); log.push(`Посудомойка ${dw} см сразу за угловой мойкой`); }
    else { const sf = sideFree(k, W[k].len - 100, W[k].len);
      if (sf.left >= dw) { reserve(k, W[k].len - 100 - dw, W[k].len - 100, "dw"); log.push(`Посудомойка ${dw} см рядом с угловой мойкой`); }
      else flags.push("Нет места под посудомойку рядом с мойкой"); }
  }

  // ── 4. Плита ───────────────────────────────────────────────────────────────
  const hobCode = P.oven === "under_hob" ? (RULES.ovenDrawer ? "С-60DiS" : "С-60Df") : "С-60KIS";   // духовка под плитой: ящик С-60DiS (или фальш-панель)
  const kisCnt = () => items.filter(x => /KIS$/.test(x.code)).length;
  const kisFor = g => [90, 80, 60, 45].find(w => w <= g);
  const kisCode = w => `С-${w}KIS`;
  let hobWall = null;
  if (P.hob && P.hob.wall !== "island") {
    hobWall = P.hob.wall;
    if (!W[hobWall]) hobWall = 0;
    let desired = P.hob.center != null ? P.hob.center - 30 : null;
    if (desired == null) {
      const fi = freeIntervals(floor[hobWall], fs[hobWall], fe[hobWall]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
      desired = fi ? (fi[0] + fi[1]) / 2 - 30 : fs[hobWall];
    }
    // v13: духовка не под плитой — плита на ОДНОМ широком шкафу с ящиками (С-90/80KIS), как у менеджеров
    let hobW = 60, hx = null;
    if (RULES.hobWideKis && P.oven !== "under_hob") for (const wd of [90, 80]) { const xx = placeNear(hobWall, desired - (wd - 60) / 2, wd, 0, P.hob.center != null); if (xx != null) { hobW = wd; hx = xx; break; } }
    if (hx == null) { hobW = 60; hx = placeNear(hobWall, desired, 60, 0, P.hob.center != null); }
    const hobCodeW = hobW === 60 ? hobCode : kisCode(hobW);
    if (hx != null) {
      const hobIt = add(hobCodeW, hobWall, hx, P.oven === "under_hob" ? (RULES.ovenDrawer ? "Духовка под плитой → С-60DiS (с ящиком)" : "Духовка под плитой → С-60Df (без выдвижного ящика)") : "Духовка в пенале → плита над ящиками С-60KIS");
      if (hobIt) hobIt.hob = true; // над этим шкафом — варочная панель (для 3D)
      const sf = sideFree(hobWall, hx, hx + hobW); let nk = 0;
      const kisFit = g => fitWidths(Math.floor(g)).filter(v => [90, 80, 60, 45].includes(v)).sort((p, q) => q - p)[0] || null;
      if (kisCnt() >= RULES.kisMax || (RULES.hobWideKis && P.oven !== "under_hob")) { /* плита уже на шкафу с ящиками — второй рядом не ставим */ if (hobW > 60) log.push(`Плита на одном широком шкафу с ящиками ${kisCode(hobW)} (как у менеджеров)`); }
      else if (sf.right >= sf.left) { const rw = sf.right >= 45 ? kisFit(sf.right) : null; if (rw) { add(kisCode(rw), hobWall, hx + hobW, null); nk++; } }
      else { const lw = sf.left >= 45 ? kisFit(sf.left) : null; if (lw) { add(kisCode(lw), hobWall, hx - lw, null); nk++; } }
      if (nk) log.push(`Возле плиты шкаф с 3 ящиками (самой большой ширины)`);
    } else flags.push("Плиту не удалось поставить — проверьте план");
  }

  // ── 5. Остров ──────────────────────────────────────────────────────────────
  if (P.island && P.island.len >= 60) {
    let left = Math.floor(P.island.len);
    const isl = []; let islSink = -1;
    if (P.island.sink || (P.sink && P.sink.wall === "island")) { islSink = isl.length; isl.push(RULES.sinkDrawer ? "См-60AiS" : "С-60"); left -= 60; if (dw) { left -= dw; log.push(`Посудомойка ${dw} см в острове у мойки`); } }
    if (P.island.hob || (P.hob && P.hob.wall === "island")) { isl.push(hobCode); left -= 60; const w = left >= 45 && kisCnt() + isl.filter(c => /KIS$/.test(c)).length < RULES.kisMax ? kisFor(Math.min(left, 90)) : null; if (w) { isl.push(kisCode(w)); left -= w; } }
    while (left >= 60) { isl.push("С-60"); left -= 60; }
    if (left >= 45) { isl.push("С-45"); left -= 45; } else if (left >= 30) { isl.push("С-30"); left -= 30; }
    isl.forEach((c, j) => { const it = add(c, null, 0, null); if (it) { it.isl = true; if (c === hobCode) it.hob = true; if (j === islSink) it.sink = true; } });
    addCustom(P.island.bar ? "Barek: boki, plecy" : "Wyspa: boki, plecy", RULES.islandPanels);
    log.push(`Остров ${P.island.len} см: ${isl.join(", ")} + боковины и задняя стенка ${RULES.islandPanels} zł (на плане CRM острова нет — секции в спецификации)`);
  }

  P.walls.forEach((w, i) => { if (w.kind === "peninsula") { addCustom("Półwysep (barek): boki, plecy", RULES.islandPanels); log.push(`Стена ${i + 1} — полуостров/барная стойка ${Math.round(w.len)} см: шкафы + боковины и задняя стенка ${RULES.islandPanels} zł, без верха`); } });

  // ── 6. Заполнение низа ─────────────────────────────────────────────────────
  let fillers = 0;
  const kisNow = () => items.filter(x => /KIS$/.test(x.code)).length;
  // как у менеджеров: примерно 1 шкаф с 3 ящиками на 1,6 м низа (от 1 до kisMax); kisPerCm 0 — ровно kisMax
  const lowFree = W.reduce((a, w, i) => a + freeIntervals(floor[i], fs[i], fe[i]).reduce((s2, [p, q]) => s2 + (q - p), 0), 0);
  const lowAll = lowFree + items.filter(x => x.zone === "low").reduce((a, x) => a + x.w, 0);
  const kisPer = RULES.kisEveryCm || RULES.kisPerCm;   // v13: ≈ 1 на 4 м низа (медиана 22 бланков — один на кухню)
  const kisTarget = kisPer > 0 ? Math.max(1, Math.min(Math.round(RULES.kisMax), Math.round(lowAll / kisPer))) : Math.max(0, Math.round(RULES.kisMax));
  let bigGaps = 0;
  W.forEach((w, i) => {
    for (const [a, b] of freeIntervals(floor[i], fs[i], fe[i])) {
      let x = a; const g = b - a;
      // подбираем ширины так, чтобы ряд закрылся почти без остатка: меньше остаток → меньше шкафов → дешевле
      const ws = fitWidths(Math.floor(g));
      ws.sort((p, q) => q - p);
      for (const cw of ws) {
        let code;
        if (cw >= 45 && cw !== 30 && kisNow() < kisTarget && [45, 60, 80, 90].includes(cw)) code = kisCode(cw);
        else code = cw === 90 ? "С2-90" : cw === 80 ? "С2-80" : cw === 60 ? "С-60" : cw === 45 ? "С-45" : "С-30";
        add(code, i, x, null); x += cw;
      }
      let left = b - x;
      if (left > 15 && left < 30) {   // щель 16–29 см: узкий шкаф по месту, цена как С-30 (так делают менеджеры, а не дыра)
        const it = add("С-30", i, x, null);
        if (it) { it.w = Math.floor(left); it.nonStd = true; const fl = floor[i][floor[i].length - 1]; if (fl) fl.b = x + it.w; x += it.w; left = b - x; }
      }
      if (left >= 1) fillers++;
      if (left > 15) bigGaps++;   // до 15 см закрывает бленда (фальшпанель), шире — дыра
    }
  });
  log.push(`Шкафов с 3 ящиками: ${kisNow()}${kisPer > 0 ? ` (≈ 1 на ${kisPer / 100} м низа, как у менеджеров)` : ""}`);
  log.push("Остальное место закрыто подбором ширин (90/80/60/45/30) почти без остатка, шкафами с дверками; остаток до 15 см — бленда");

  // ── 7. Верх ────────────────────────────────────────────────────────────────
  const upWalls = W.map((w, i) => P.walls[i].uppers !== false);
  // v14: короткий кусок низа между углом и пеналами голым не остаётся. Стена «без верха» только из-за того, что на ней пеналы
  // (плиты с вытяжкой и окна на ней нет), а соседняя стена через угол с верхом — верх доходит до пеналов и угол закрывается.
  W.forEach((w, i) => {
    if (upWalls[i] || P.walls[i].kind !== "wall" || tallWall !== i || !tallW) return;
    if (hobWall === i || (P.walls[i].windows || []).length) return;
    const nb = (w.c0 && i > 0 && upWalls[i - 1]) || (w.c1 && i < n - 1 && upWalls[i + 1]);
    if (!nb) return;
    upWalls[i] = true; log.push(`Стена ${i + 1}: верх поставлен до пеналов — кусок низа между углом и пеналами без верха не оставляем`);
  });
  W.forEach((w, i) => { if (!upWalls[i] && P.walls[i].kind === "wall" && items.some(x => x.wall === i && x.zone === "low")) flags.push(`На стене ${i + 1} верхних шкафов нет (так прочитано у клиента) — проверьте по фото`); });
  const gapC = (P.ceiling || RULES.ceilingCm) - RULES.upperFromCm - 72;
  const upAntC = !RULES.upperToCeiling || gapC < 20 ? null : gapC <= 36 ? "Antresola 245/358" : gapC <= 54 ? "Antresola 359/537" : "Antresola 538/716";
  const ts = W.map((w, i) => (w.c0 && i > 0 && upWalls[i - 1] ? CORNER_SQ.top : 0));
  const te = W.map(w => w.len);
  for (let k = 0; k < n - 1; k++) {
    if (W[k].c1 && W[k + 1].c0 && upWalls[k] && upWalls[k + 1]) {
      const win = (P.walls[k].windows || []).some(o => o.to > W[k].len - 94);
      const tallHere = tallWall === k && tallX + tallW > W[k].len - 94;
      const cuN = items.filter(x => /^НNу|^HNу|^HNy/.test(x.code)).length;
      if (cuN >= (RULES.cornerUpperMax || 99)) { log.push(`Угол ${k + 1} вверху: без углового верхнего — он один на кухню (как у менеджеров)`); continue; }
      if (!win && !tallHere) { add("НNу-94/60", k, W[k].len - 94, "Верх доходит до угла → угловой верхний HNу-94/60"); if (upAntC) add(upAntC, k, W[k].len - 94, null); }
    }
  }
  // владелец 13.12: верх всегда до потолка (потолок неизвестен — 270): над каждым HN антресоль по высоте зазора
  const ceil = P.ceiling || RULES.ceilingCm, gapTop = ceil - RULES.upperFromCm - 72;
  const upAnt = !RULES.upperToCeiling || gapTop < 20 ? null : gapTop <= 36 ? "Antresola 245/358" : gapTop <= 54 ? "Antresola 359/537" : "Antresola 538/716";
  let ups = 0;
  W.forEach((w, i) => {
    if (!upWalls[i]) return;
    const blocked = [...top[i]];
    (P.walls[i].windows || []).forEach(o => blocked.push({ a: o.from, b: o.to }));
    if (tallWall === i && tallW) blocked.push({ a: tallX, b: tallX + tallW });
    for (const [a, b] of freeIntervals(blocked, ts[i], te[i])) {
      // v13: верх закрывается целиком, как низ: подбор ширин 90/80/60/45/40/30 почти без остатка (дешевле — при равном остатке),
      // щель 16–29 см — узкий верхний по месту (цена как HN-30), до 15 см — бленда
      let x = a; const g = Math.floor(b - a);
      for (const cw of fitUpper(g)) { add(cw >= 80 ? `HN2-${cw}` : `HN-${cw}`, i, x, null); if (upAnt) add(upAnt, i, x, null); x += cw; ups++; }
      const left = b - x;
      if (left > 15 && left < 30) { const it = add("HN-30", i, x, null); if (it) { it.w = Math.floor(left); it.nonStd = true; x += it.w; ups++; } }
      else if (left >= 1 && left <= 15) fillers++;
    }
  });
  if (ups) log.push(`Верх до потолка: ${ups} шкафов HN (высокий верхний 1150 — один шкаф, без антресоли; антресоли только над пеналами)${P.ceiling ? `, потолок ${P.ceiling} см` : ""}`);

  // ── 8. Доп. позиции ────────────────────────────────────────────────────────
  // первый просчёт — как вариант 1 у менеджера: ламинат и обычная столешница; дорогое — вариантом «+N zł»
  const CAT = RULES.cat, upgrades = [];
  if (P.fronts === "premium") {
    const plus = items.reduce((a, it) => a + (it.pm ? 0 : (ctx.calcPriceOf(it.code, RULES.premiumCat) - it.price) * (it.qty || 1)), 0);
    if (plus > 0) { upgrades.push({ name: `Фасады МДФ / акрил (K${RULES.premiumCat})`, plus: r100(plus) }); flags.push(`Клиент хочет фасады МДФ / акрил — вариант 2: +${r100(plus)} zł (K${RULES.premiumCat}); в итоге — ламинат, как первый вариант менеджера`); }
  }
  const N = items.length;                                     // шкафы (посудомойка и боковины не считаются)
  const tallN = items.filter(x => x.zone === "tall" && x.g !== "ant").length;
  const blatRun = items.filter(x => x.zone === "low").reduce((a, x) => a + x.w, 0) + (dw && sinkDone ? dw : 0);
  const nCorner = items.filter(x => x.zone === "low" && /^(Су|Сму|Cу|Cму|Сy|Смy)-/.test(x.code)).length;   // угловой шкаф: столешница идёт через угол
  const blatM = blatRun / 100 + nCorner * RULES.blatCornerM;
  const blat = Math.round(blatM * RULES.blatLamPerM / 50) * 50;
  if (P.countertop === "stone") {
    const stone = Math.max(RULES.stoneMin, r100(blatRun / 100 * RULES.stonePerM));
    upgrades.push({ name: "Столешница камень / кварц", plus: stone - blat });
    log.push(`Камень ≈ ${RULES.stonePerM} zł/м × ${(blatRun / 100).toFixed(1)} м (мин. ${RULES.stoneMin}) = ${stone} — вариантом, в итоге обычная ${blat}`);
    flags.push(`Клиент хочет камень / кварц — вариант 2: +${stone - blat} zł (≈ ${RULES.stonePerM} zł/м, цена по цвету); в итоге — обычная столешница, как первый вариант менеджера`);
  }
  else { log.push(`Столешница ≈ ${RULES.blatLamPerM} zł/м × ${blatM.toFixed(1)} м${nCorner ? ` (угол +${RULES.blatCornerM} м)` : ""} = ${blat}`); flags.push(`Столешница ${blat} zł — оценка (${RULES.blatLamPerM} zł/м), проверить`); }
  if (P.countertop === "wood") flags.push("Клиент хочет деревянную столешницу — цену поставить вручную");
  if (dw && sinkDone) addCustom(`Zmywarka ${dw} (zabudowa)`, RULES.zmywarka);
  if (RULES.handles > 0) { addCustom("Uchwyty", RULES.handles); log.push(`Ручки ${RULES.handles} (как у менеджеров)`); }
  // боковина на открытом конце нижнего ряда (если там не пенал)
  W.forEach((w, i) => {
    const lows = items.filter(x => x.wall === i && x.zone === "low"); if (!lows.length) return;
    if (!w.c0 && !(tallWall === i && tallX <= fs[i] + 1) && Math.min(...lows.map(x => x.x)) <= 1) addCustom("Bok (koniec rzędu)", RULES.bokEnd);
    if (!w.c1 && !(tallWall === i && tallX + tallW >= fe[i] - 1) && Math.max(...lows.map(x => x.x + x.w)) >= w.len - 1) addCustom("Bok (koniec rzędu)", RULES.bokEnd);
  });
  // v6.2: детали, которые клиент сказал/показал (выдвижной стол, барный вынос, подоконник, полки, второй ряд верха, ниши)
  const FT_RU = { pullout_table: "выдвижная столешница", bar_overhang: "барный вынос столешницы", sill_countertop: "столешница-подоконник", open_shelf: "открытая полка", second_upper_row: "второй ряд верха", appliance_niche: "ниша под технику", other: "другое" };
  (P.features || []).forEach(f => {
    const nm = FT_RU[f.type] + (f.note ? ` (${f.note})` : ""), L = f.len || 0;
    // столешница под окном над нижними шкафами уже в столешнице ряда — второй раз не считаем
    const sillDup = f.type === "sill_countertop" && W.some((w, i) => items.some(x => x.wall === i && x.zone === "low") &&
      ((P.walls[i].windows || []).length || (P.walls[i].uppers === false && P.walls[i].kind === "wall" && L && Math.abs(L - w.len) <= 30)));
    if (sillDup) log.push(`${nm}: над нижними шкафами у окна — уже в столешнице ряда`);
    else if ((f.type === "bar_overhang" || f.type === "sill_countertop") && L) {
      const sum = Math.round(L / 100 * RULES.blatLamPerM / 50) * 50;
      addCustom(f.type === "bar_overhang" ? `Blat: nadstawka barowa ${Math.round(L)} cm` : `Blat: parapet ${Math.round(L)} cm`, sum + (f.type === "bar_overhang" ? RULES.bokEnd : 0));
      log.push(`${nm}: ${Math.round(L)} см столешницы${f.type === "bar_overhang" ? " + боковина" : ""}`);
    } else if (f.type === "open_shelf" && L) {
      const m2 = Math.round(L / 100 * RULES.shelfDepthM * f.qty * 100) / 100;
      addCustom(`Półka (ukryty montaż) ${f.qty}× ${Math.round(L)} cm`, r100(m2 * RULES.shelfPerM2));
      log.push(`${nm}: ${f.qty} × ${Math.round(L)} см → ${m2} м² × ${RULES.shelfPerM2} zł`);
    } else if (f.type === "pullout_table" && RULES.pulloutTable) { addCustom("Stół wysuwany", RULES.pulloutTable * f.qty); log.push(`${nm}: ${RULES.pulloutTable} zł × ${f.qty}`); }
    else if (f.type === "second_upper_row" && RULES.secondRowPerM && L) { addCustom(`Drugi rząd górnych ${Math.round(L)} cm`, r100(L / 100 * RULES.secondRowPerM)); log.push(`${nm}: ${Math.round(L)} см × ${RULES.secondRowPerM} zł/м`); }
    else flags.push(`Клиент хочет: ${nm}${L ? ` ${Math.round(L)} см` : ""} — цены в правилах нет, добавить в просчёт`);
  });

  // производство до 25к 1000 / выше 1300; бленды 900 + цоколь 700 (как у менеджеров);
  // монтаж по дням: до 24к — 2 дня 3000, 24–30к — 2,5 дня 3750, от 30к — 3 дня 4500; LED не считаем
  // v12: работы как в 22 бланках менеджеров
  const cabSum = items.reduce((a, x) => a + (x.price || 0) * (x.qty || 1), 0);
  const secSum = cabSum + custom.reduce((a, c) => a + (+c.sum || 0), 0);
  const ledSum = RULES.ledInBase && RULES.led > 0 ? RULES.led : 0;
  const base = secSum + blat + ledSum;
  const tallRunCm = items.filter(x => x.zone === "tall" && x.g !== "ant").reduce((a, x) => a + x.w * (x.qty || 1), 0);
  const kitM = blatM + tallRunCm / 100, big = kitM >= RULES.bigKitchenM;   // длина кухни: низ (+угол) + пеналы
  const produkcja = cabSum >= RULES.prodBigCab || big ? 1300 : 1000;
  const blendy = big ? 1100 : 900, cokol = big ? 900 : 700;
  const kitchen = base + produkcja + blendy + cokol;
  const montaz = tallN >= RULES.montazBigTalls || kitM >= RULES.montazBigRunM ? RULES.montazBig : RULES.montazBase;
  log.push(`Производство ${produkcja} (шкафы ${Math.round(cabSum)}${big ? `, кухня от ${RULES.bigKitchenM} м` : ""}); бленды ${blendy} + цоколь ${cokol}`);
  log.push(`Монтаж ${montaz}: ${montaz === RULES.montazBig ? (tallN >= RULES.montazBigTalls ? `пеналов ${tallN}` : `кухня ${kitM.toFixed(1)} м`) : `пеналов ${tallN}, кухня ${kitM.toFixed(1)} м`} — как в бланках менеджеров`);
  if (ledSum) log.push(`LED ${ledSum} — 1 полоса`); else log.push("LED в цену не включаем — как менеджеры");
  if (P.led && !ledSum && RULES.led > 0) { upgrades.push({ name: "LED подсветка", plus: RULES.led }); flags.push(`Клиент хочет подсветку — вариант 2: +${RULES.led} zł (LED); в итоге без неё, как первый вариант менеджера`); }
  const extras = {
    produkcja: { price: String(produkcja) }, montaz: { price: String(montaz) },
    blat: { price: String(blat) }, blendy: { price: String(blendy) }, cokol: { price: String(cokol) }, led: { price: ledSum ? String(ledSum) : "" },
  };
  // «Amortyzacja» — +10% ко всему просчёту (временно, пока Dawid учится считать как менеджеры)
  const amort = r100((kitchen + montaz) * RULES.amortPct / 100);
  if (amort > 0) { addCustom(`Amortyzacja ${RULES.amortPct}%`, amort); log.push(`Amortyzacja ${RULES.amortPct}% = ${amort} zł (временная поправка до единой системы просчёта)`); }

  // владелец 13.12: средняя цена ≈ 4300 zł за метр погонный (со стандартной столешницей и монтажем) — сильное отклонение = проверить
  const runM = W.reduce((a, w) => a + w.len, 0) / 100 + (P.island ? P.island.len / 100 : 0);
  // у менеджеров (66 просчётов CRM, K0–K1) итог ≈ 13 600 + 2 100 × метры: на ~6,5 м это и есть 4 300 за метр,
  // маленькая прямая кухня дороже за метр (пенал, монтаж, производство — фикс), большая П — дешевле
  const perM = Math.round((kitchen + montaz + amort) / runM), expect = Math.round(RULES.priceFixed + RULES.pricePerMRun * runM);
  log.push(`Цена за метр погонный: ${perM} zł (${runM.toFixed(2)} м; средняя ${RULES.pricePerM}); ожидаемо для такой длины ≈ ${expect} zł`);
  if (Math.abs((kitchen + montaz + amort) / expect - 1) > 0.2) flags.push(`Итог ${Math.round(kitchen + montaz + amort)} zł ${kitchen + montaz + amort > expect ? "выше" : "ниже"} ожидаемого для ${runM.toFixed(1)} м (≈ ${expect}) больше чем на 20% — проверить размеры и состав`);
  const bad = ctx.planBad ? [...ctx.planBad(items, W)] : [];
  if (bad.length) flags.push(`Наложение секций на плане: ${bad.length} — поправьте вручную`);
  if (fillers) log.push(`Бленды закрывают ${fillers} узких промежутк${fillers === 1 ? "ок" : "а"}`);

  const calc = {
    id: Date.now(), name: `Dawid · ${meta.label || `${P.shape} ${P.walls.map(w => Math.round(w.len)).join("×")}${P.island ? " + wyspa" : ""}`}`, cat: CAT, items, extras, custom, nonstd: [], discount: "",
    notes: `🤖 Dawid: ${P.summary || ""}`.trim(), plan,
    dawid: {
      v: DAWID_VERSION, at: Date.now(), model: meta.model || null, source: meta.source || "api",
      summary: P.summary || "", params: P, raw: params,   // raw — как прочитала модель: по нему тот же лид пересчитывается без нового чтения
      assumptions: P.assumptions || [], questions: P.questions || [],
      confidence: P.confidence || null, log, flags: [...dimFlags.flags, ...flags], files: meta.files || [],
      upgrades, dimsOk: dimFlags.ok, filesRead: P.filesRead, conflicts: P.conflicts, slots, fillers, bigGaps,
    },
  };
  if (ctx.calcTotals) Object.assign(calc, ctx.calcTotals(calc));
  return calc;
}

// ширины шкафов, которые закрывают промежуток g с наименьшим остатком (при равном — меньше шкафов)
const WIDTHS = [90, 80, 60, 45, 30];
const unfill = g => { if (g < 0) return 1e6; if (g < 30) return g; const ws = fitWidths(Math.floor(g)); return g - ws.reduce((a, b) => a + b, 0); };
// верх: минимальный остаток, при равном — дешевле (HN-60 выгоднее всех за сантиметр)
const UP_W = [[90, 1310], [80, 1240], [60, 910], [45, 870], [40, 810], [30, 750]];
function fitUpper(g) {
  if (g < 30) return [];
  const best = new Array(g + 1).fill(null); best[0] = { c: 0, l: [] };
  for (let s = 0; s <= g; s++) { const b = best[s]; if (!b) continue; for (const [w, pr] of UP_W) { const t = s + w; if (t <= g && (!best[t] || best[t].c > b.c + pr)) best[t] = { c: b.c + pr, l: [...b.l, w] }; } }
  for (let s = g; s >= 0; s--) if (best[s]) return best[s].l.sort((p, q) => q - p);
  return [];
}
function fitWidths(g) {
  if (g < 30) return [];
  const best = new Array(g + 1).fill(null); best[0] = [];
  for (let s = 0; s <= g; s++) { if (!best[s]) continue; for (const w of WIDTHS) { const t = s + w; if (t <= g && (!best[t] || best[t].length > best[s].length + 1)) best[t] = [...best[s], w]; } }
  for (let s = g; s >= 0; s--) if (best[s]) return best[s];
  return [];
}

// ── проверка размеров (второй проход чертежа + откуда размер) ─────────────────
// Возвращает флаги для менеджера и ok=false, если цену клиенту называть рано.
const SRC = { client_text: "клиент написал", manager_notes: "заметки менеджера", designer_project: "проект дизайнера", client_sketch: "набросок клиента", developer_plan: "план застройщика", application: "строка заявки", guess: "угадано" };
export function checkDims(P) {
  const flags = []; let ok = P.dimsStatus !== "need_client";
  if (!ok) flags.push("Размеры не подтверждены — сначала уточнить у клиента длины стен, цену не называть");
  P.walls.forEach((w, i) => {
    if (w.source === "guess") { ok = false; flags.push(`Стена ${i + 1}: длина ${Math.round(w.len)} см угадана — уточнить у клиента`); }
    if (w.segments.length >= 2) {
      const sum = w.segments.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - w.len) > 5) flags.push(`Стена ${i + 1}: на чертеже по частям ${Math.round(sum)} см, а длина ${Math.round(w.len)} см — проверить размеры`);
    }
  });
  (P.conflicts || []).forEach(c => flags.push(`Противоречие: ${c}`));
  return { ok, flags, src: P.walls.map(w => SRC[w.source] || null) };
}

// ── нормализация параметров от модели ────────────────────────────────────────
// L с углом слева от стены 0 → меняем стены местами (в CRM угол L всегда в конце стены 0); координаты «от левого края» не меняются
function orientL(p) {
  if (!p || p.shape !== "L" || !Array.isArray(p.walls) || p.walls.length < 2) return p;
  // сторона угла по составу стены 0: «corner» первым — угол слева (важнее поля, модель путает поле чаще, чем порядок)
  const it0 = Array.isArray(p.walls[0] && p.walls[0].items) ? p.walls[0].items.filter(t => t && t.type) : [];
  if (it0.length > 1 && it0[0].type === "corner") p = { ...p, corner_side: "left" };
  else if (it0.length > 1 && it0[it0.length - 1].type === "corner") p = { ...p, corner_side: "right" };
  if (p.corner_side !== "left") return p;
  const sw = i => (i === 0 ? 1 : i === 1 ? 0 : i);
  const mv = o => (o && typeof o.wall === "number" ? { ...o, wall: sw(o.wall) } : o);
  return { ...p, corner_side: "right", walls: [p.walls[1], p.walls[0], ...p.walls.slice(2)], sink: mv(p.sink), hob: mv(p.hob),
    tall_wall: typeof p.tall_wall === "number" ? sw(p.tall_wall) : p.tall_wall };
}
const IT = ["sink", "dishwasher", "hob", "hob_oven", "oven_column", "oven_micro_column", "fridge_column", "fridge_freestanding", "pantry_column", "drawers", "cabinet", "corner", "gap"];
const ITW = { sink: 60, dishwasher: 60, hob: 60, hob_oven: 60, oven_column: 60, oven_micro_column: 60, fridge_column: 60, fridge_freestanding: 60, pantry_column: 60, drawers: 60, cabinet: 60, corner: 60, gap: 60 };
// состав стены «слева направо» → где мойка/плита (центр), что с духовкой/холодильником, где колонны
function fromItems(p, walls) {
  const out = {};
  walls.forEach((w, i) => {
    const its = w.items; if (!its.length) return;
    const sum = its.reduce((a, t) => a + (t.w || ITW[t.type]), 0), k = sum > 0 ? w.len / sum : 1;
    let x = 0; const at = [];
    its.forEach(t => { const ww = (t.w || ITW[t.type]) * k; at.push({ ...t, x, c: x + ww / 2 }); x += ww; });
    const f = ty => at.find(t => ty.includes(t.type));
    const sk = f(["sink"]);
    if (sk && !out.sink) {   // мойка и угол — разные позиции на фото: угловой шкаф стоит между мойкой и углом → мойка РЯДОМ с углом, не угловая мойка
      const j = at.indexOf(sk), nb = sk.c < w.len / 2 ? at[j - 1] : at[j + 1];
      out.sink = { wall: i, center_cm: Math.round(sk.c), ...(nb && nb.type === "corner" ? { beside_corner: true } : {}) };
    }
    const hb = f(["hob", "hob_oven"]); if (hb && !out.hob) out.hob = { wall: i, center_cm: Math.round(hb.c) };
    if (f(["hob_oven"])) out.oven = out.oven || "under_hob";
    if (f(["oven_micro_column"])) out.oven = "column_microwave"; else if (f(["oven_column"])) out.oven = out.oven === "column_microwave" ? out.oven : "column";
    if (f(["fridge_column"])) out.fridge = "built_in"; else if (f(["fridge_freestanding"]) && out.fridge !== "built_in") out.fridge = "freestanding";
    if (f(["pantry_column"])) out.pantry = true;
    if (f(["dishwasher"])) out.dw = true;
    const tl = at.filter(t => /column|fridge_freestanding/.test(t.type));
    if (tl.length && out.tallWall == null && w.kind !== "tall") { out.tallWall = i; out.tallEnd = tl[0].c < w.len / 2 ? "start" : "end"; }
  });
  return out;
}

export function normalizeParams(p) {
  p = orientL(p || {});
  const shape = ["I", "L", "U", "II"].includes(p.shape) ? p.shape : "I";
  const need = { I: 1, L: 2, U: 3, II: 2 }[shape];
  let walls = (Array.isArray(p.walls) ? p.walls : []).map(w => ({
    len: Math.max(60, Math.min(900, num(w && (w.len_cm ?? w.len)) || 0)),
    windows: (w && Array.isArray(w.windows) ? w.windows : []).map(o => ({ from: num(o.from_cm ?? o.from), to: num(o.to_cm ?? o.to) })).filter(o => o.to > o.from),
    uppers: w && w.uppers === false ? false : true,
    source: w && w.source ? String(w.source) : null,
    segments: w && Array.isArray(w.segments_cm) ? w.segments_cm.map(num).filter(v => v > 0) : [],
    kind: w && ["tall", "peninsula"].includes(w.kind) ? w.kind : "wall",
    items: (w && Array.isArray(w.items) ? w.items : []).filter(t => t && IT.includes(t.type)).map(t => ({ type: t.type, w: num(t.width_cm) > 0 ? num(t.width_cm) : null })),
  })).filter(w => w.len >= 60);
  walls.forEach(w => { if (w.kind !== "wall") w.uppers = false; });
  if (walls.filter(w => w.kind === "tall").length > 1) walls.forEach((w, i) => { if (w.kind === "tall" && i !== walls.findIndex(v => v.kind === "tall")) w.kind = "wall"; });
  while (walls.length < need) walls.push({ len: 240, windows: [], uppers: true });
  walls = walls.slice(0, need);
  // размера нет (длина угадана) — стена не короче секций, которые видны на фото: иначе секции сжимаются и выпадают
  const grew = [];
  walls.forEach((w, i) => {
    if (!w.items.length || (w.source && w.source !== "guess")) return;
    const sum = w.items.reduce((a, t, j) => a + (t.type === "corner" ? (j === 0 ? 58 : 100) : (t.w || ITW[t.type])), 0);
    if (sum > w.len + 5) { grew.push(`Стена ${i + 1}: размера нет, на фото ${w.items.filter(t => t.type !== "corner").length} секций — длина взята по ним, ${Math.round(sum)} см вместо ${Math.round(w.len)} (уточнить у клиента)`); w.len = Math.min(900, Math.round(sum)); }
  });
  const pos = o => {
    if (!o) return null;
    const wall = (o.wall === "island" || o.on_island) ? "island" : Math.max(0, Math.min(need - 1, Math.round(num(o.wall))));
    const c = o.center_cm ?? o.center; return { wall, center: c == null || c === "" ? null : num(c), ...(o.beside_corner || o.besideCorner ? { besideCorner: true } : {}) };
  };
  const island = p.island && num(p.island.len_cm ?? p.island.len) >= 60 ? { len: Math.min(400, num(p.island.len_cm ?? p.island.len)), hob: !!(p.island.hob || (p.hob && p.hob.on_island)), sink: !!(p.island.sink || (p.sink && p.sink.on_island)), bar: !!p.island.bar } : null;
  let isl = island;
  if (!isl && ((p.sink && p.sink.on_island) || (p.hob && p.hob.on_island))) isl = { len: 180, hob: !!(p.hob && p.hob.on_island), sink: !!(p.sink && p.sink.on_island), bar: false };
  const dwRaw = num(p.dishwasher_cm ?? p.dishwasher);
  const I = fromItems(p, walls);   // состав со слов/фото клиента важнее общих полей
  const FT = ["pullout_table", "bar_overhang", "sill_countertop", "open_shelf", "second_upper_row", "appliance_niche", "other"];
  const features = (Array.isArray(p.features) ? p.features : []).filter(f => f && FT.includes(f.type))
    .map(f => ({ type: f.type, len: num(f.len_cm) || null, qty: Math.max(1, Math.round(num(f.qty) || 1)), note: String(f.note || "").slice(0, 120) })).slice(0, 8);
  const tallSide = walls.findIndex(w => w.kind === "tall");
  const res = {
    shape, walls, island: isl,
    sink: pos(p.sink) || { wall: walls.length > 1 ? 1 : 0, center: null },
    hob: pos(p.hob) || { wall: 0, center: null },
    fridge: ["built_in", "freestanding", "none"].includes(p.fridge) ? p.fridge : "built_in",
    fridgeWidth: num(p.fridge_width_cm) || null,
    oven: ["under_hob", "column", "column_microwave"].includes(p.oven) ? p.oven : "under_hob",
    pantry: typeof p.pantry === "boolean" ? p.pantry : undefined,
    dishwasher: dwRaw >= 55 ? 60 : dwRaw >= 40 ? 45 : (p.dishwasher_cm === 0 || p.dishwasher === false ? 0 : 60),
    tallWall: p.tall_wall == null || p.tall_wall === "" ? null : Math.max(0, Math.min(need - 1, Math.round(num(p.tall_wall)))),
    tallEnd: p.tall_end === "start" || p.tall_end === "end" ? p.tall_end : null,
    ceiling: num(p.ceiling_cm) >= 220 && num(p.ceiling_cm) <= 400 ? num(p.ceiling_cm) : null,
    led: !!p.led, countertop: ["standard", "stone", "wood", "unknown"].includes(p.countertop) ? p.countertop : "unknown",
    fronts: ["laminate", "premium", "unknown"].includes(p.fronts) ? p.fronts : "unknown",
    summary: String(p.summary || ""), assumptions: Array.isArray(p.assumptions) ? p.assumptions.map(String) : [],
    questions: Array.isArray(p.questions) ? p.questions.map(String) : [], confidence: p.confidence || null,
    grew,
    dimsStatus: p.dims_status === "need_client" ? "need_client" : "ok",
    filesRead: Array.isArray(p.files_read) ? p.files_read.map(f => ({ file: num(f.file), kind: String(f.kind || "unclear"), used: !!f.used_for_dims, note: String(f.note || "") })) : [],
    conflicts: Array.isArray(p.conflicts) ? p.conflicts.map(String) : [],
    features,
  };
  if (I.sink && !(p.sink && p.sink.center_cm != null)) res.sink = pos(I.sink);
  if (I.hob && !(p.hob && p.hob.center_cm != null)) res.hob = pos(I.hob);
  if (I.oven) res.oven = I.oven;
  if (I.fridge) res.fridge = I.fridge;
  if (I.pantry && tallSide < 0) res.pantry = true;
  if (I.dw && !res.dishwasher) res.dishwasher = 60;
  if (I.tallWall != null && res.tallWall == null) { res.tallWall = I.tallWall; res.tallEnd = I.tallEnd; }
  if (tallSide >= 0) { res.tallWall = tallSide; res.tallEnd = "start"; }
  // v7: состав кухни виден на фото/плане — собираем КАК НА ФОТО: пенал холодильника/духовки/кладовой только если он там есть.
  // Набор менеджеров по умолчанию (встроенный холодильник, духовка в пенале) — только когда состава не видно (одни размеры).
  const shown = walls.flatMap(w => (w.items || []).map(t => t.type));
  if (p.layout_from_photo === true && shown.length && tallSide < 0) {
    res.layoutFromPhoto = true;
    if (!shown.includes("fridge_column") && res.fridge === "built_in") { res.fridge = shown.includes("fridge_freestanding") ? "freestanding" : "none"; res.assumptions.push("Пенала под холодильник на фото нет — не ставлю"); }
    if (!shown.some(t => t === "oven_column" || t === "oven_micro_column") && res.oven !== "under_hob") { res.oven = "under_hob"; res.assumptions.push("Колонны с духовкой на фото нет — духовка под плитой"); }
    if (!shown.includes("pantry_column")) res.pantry = false;
  }
  // вопросы клиенту — только когда размеры не подтверждены (владелец: клиента не засыпаем вопросами)
  if (grew.length) res.assumptions.push(...grew);
  if (res.dimsStatus === "ok") res.questions = [];
  return res;
}

// ── запасной вариант без ИИ: разбор строки заявки с калькулятора ─────────────
// «W kształcie litery U · 500 × 300 × 200 · Płyta wiórowa · … | W zabudowie»
const PREMIUM_RE = /(\bmdf\b|мдф|akryl|акрил|lakier|лак(?:ов|ир|\s|,|\.|$)|fenix|феникс|fornir|шпон|frezowan|фрезеров)/i;
export function paramsFromNotes(notes) {
  const t = String(notes || "").replace(/\*\*/g, "");
  const head = t.split(/\n/).slice(0, 3).join(" ");
  let shape = "I";
  if (/(litery\s*u|u-kszta|п-образ|u-подібн|\bU\b)/i.test(head)) shape = "U";
  else if (/(naro[żz]n|litery\s*l|кутов|углов|\bL\b)/i.test(head)) shape = "L";
  else if (/(dwurz[ęe]dow|dwie [śs]cian|r[óo]wnoleg|дві стін|две стен|паралел)/i.test(head)) shape = "II";
  const island = /(wysp|остров|ostr[uů]v)/i.test(head);
  if (island && shape === "I") shape = "L";
  // размеры: «300 x 250» (см), «3000 x 2500» (мм), «3 x 2,5» / «3.2 x 2» (м) — всё переводим в см
  const toCm = s => { const v = parseFloat(String(s).replace(",", ".")); if (!isFinite(v) || v <= 0) return null;
    if (/[.,]/.test(s) || v < 10) return Math.round(v * 100); if (v >= 1000) return Math.round(v / 10); return v >= 100 ? Math.round(v) : null; };
  const U = "\\s*(?:mm|мм|cm|см|m|м)?\\s*", N = "(\\d+(?:[.,]\\d+)?)";
  const m = head.match(new RegExp(`(?<![\\d.,])${N}${U}[x×хX*]${U}${N}(?:${U}[x×хX*]${U}${N})?`));
  const one = head.match(/(?<![\d.,])(\d{3,4})(?![\d.,])/);
  const nums = (m ? [m[1], m[2], m[3]].filter(Boolean).map(toCm) : one ? [toCm(one[1])] : []).filter(Boolean);
  if (nums.length === 1 && shape !== "II") shape = "I";   // владелец 30.11: одно число — не угловая, прямая этой длины
  const need = { I: 1, L: 2, U: 3, II: 2 }[shape];
  const walls = [];
  for (let i = 0; i < need; i++) walls.push(nums[i] && nums[i] >= 100 ? { len_cm: nums[i], source: "application" } : { len_cm: 240, source: "guess" });
  const builtIn = /(w zabudowie|в забудов|вбудов|встро)/i.test(head);
  const freeSt = /(wolnostoj|отдельносто|окремосто)/i.test(head);
  return {
    shape, walls, island: island ? { len_cm: (() => { const w = head.match(/(?:wysp\w*|остр\w*)\s*(\d{2,3})/i); return w && +w[1] >= 60 ? +w[1] : 120; })(), hob: false, sink: false } : null,
    sink: { wall: need > 1 ? 1 : 0 }, hob: { wall: 0 },
    fridge: freeSt ? "freestanding" : "built_in", oven: "column", dishwasher_cm: 60, led: false,   // как у менеджеров: встроенный холодильник и духовка в пенале
    countertop: /(kwarc|kamie|кварц|камін|камен|spiek|konglomerat|конгломерат)/i.test(head) ? "stone" : /(drewn|дерев)/i.test(head) ? "wood" : "unknown",
    fronts: PREMIUM_RE.test(head) ? "premium" : "unknown",
    summary: `Разбор строки заявки без анализа фото: ${head.slice(0, 160)}`,
    assumptions: ["Фото и планы не анализировались (ИИ недоступен) — расстановка по умолчанию", freeSt ? "Холодильник отдельностоящий" : "Холодильник встроенный, духовка в пенале — как обычно у менеджеров"],
    questions: ["Подтвердите длины стен и где вывод воды"], confidence: "low",
    dims_status: walls.some(w => w.source === "guess") ? "need_client" : "ok",
  };
}

// ── v6: готовая расстановка словами — для сверки с тем, что хотел клиент (api/dawid.js, check) ──
export function describeCalc(c, ctx) {
  const P = (c && c.dawid && c.dawid.params) || {}, its = (c && c.items) || [], slots = (c && c.dawid && c.dawid.slots) || [];
  const name = code => { const b = ctx && ctx.CALC_BY_CODE && ctx.CALC_BY_CODE[code]; return b && b.g && b.g.ru ? b.g.ru : code; };
  const SL = { dw: "место под посудомойку", fridge: "ниша под отдельностоящий холодильник", rest: "остаток (бленда)" };
  const kindRu = { wall: "обычная стена", tall: "стена колонн до потолка", peninsula: "полуостров / барная стойка" };
  const L = [`Форма: ${P.shape || "?"}${P.shape === "L" ? " (угол в конце стены 1 — справа, если стоять к ней лицом; стена 2 идёт от угла)" : ""}`];
  (P.walls || []).forEach((w, i) => {
    const row = zone => [...its.filter(x => x.wall === i && zone(x)).map(x => ({ x: x.x, t: `${x.code} — ${name(x.code)}${x.sink ? " (мойка)" : ""}${x.hob ? " (плита)" : ""}, ${x.w} см` })),
      ...(zone({ zone: "low" }) ? slots.filter(s => s.wall === i).map(s => ({ x: s.x, t: `${SL[s.k] || s.k}, ${Math.round(s.w)} см` })) : [])]
      .sort((a, b) => a.x - b.x).map(o => o.t);
    L.push(`Стена ${i + 1}: ${Math.round(w.len)} см, ${kindRu[w.kind || "wall"]}${(w.windows || []).length ? `, окно ${w.windows.map(o => `${o.from}–${o.to}`).join(", ")} см` : ""}`);
    L.push(`  пол и колонны слева направо: ${row(x => x.zone !== "top" && x.g !== "ant").join(" | ") || "—"}`);
    const up = row(x => x.zone === "top"); L.push(`  верх: ${up.length ? up.join(" | ") : "нет"}`);
  });
  const isl = its.filter(x => x.isl);
  if (isl.length) L.push(`Остров: ${isl.map(x => `${x.code} — ${name(x.code)}`).join(" | ")}`);
  L.push(`Духовка: ${P.oven === "under_hob" ? "под плитой" : P.oven === "column_microwave" ? "в колонне с СВЧ" : "в колонне"} · холодильник: ${P.fridge === "built_in" ? "встроенный (пенал)" : P.fridge === "freestanding" ? "отдельностоящий (ниша)" : "нет / клиент ставит сам"} · посудомойка: ${P.dishwasher ? P.dishwasher + " см" : "нет"}`);
  (P.features || []).forEach(f => L.push(`Деталь со слов/фото клиента: ${f.type}${f.len ? " " + Math.round(f.len) + " см" : ""}${f.note ? " (" + f.note + ")" : ""}`));
  (c.custom || []).forEach(x => L.push(`Доп.: ${x.name} — ${x.sum} zł`));
  L.push(`Итог: ${c.total} zł`);
  return L.join("\n");
}

// ── v6.2: как Dawid понял кухню — простыми словами, для подтверждения клиенту (без кодов шкафов и без цен) ──
export function clientSummary(c) {
  const P = (c && c.dawid && c.dawid.params) || {}, its = (c && c.items) || [], slots = (c && c.dawid && c.dawid.slots) || [];
  const walls = P.walls || []; if (!walls.length) return "";
  const what = x => x.sink ? "мойка" : x.hob ? (P.oven === "under_hob" ? "плита с духовкой под ней" : "плита") :
    x.g === "pkx" ? "встроенный холодильник в колонне" : x.g === "pkad" ? "колонна: духовка и микроволновка" : x.g === "pkd" ? "колонна с духовкой" :
    x.g === "pk2" ? "колонна-шкаф для продуктов" : null;
  const row = i => [...its.filter(x => x.wall === i && x.zone !== "top" && x.g !== "ant").map(x => ({ x: x.x, t: what(x) })),
    ...slots.filter(s => s.wall === i && s.k !== "rest").map(s => ({ x: s.x, t: s.k === "dw" ? "посудомойка" : s.k === "fridge" ? "место под ваш холодильник" : null }))]
    .filter(o => o.t).sort((a, b) => a.x - b.x).map(o => o.t);
  const up = i => its.some(x => x.wall === i && x.zone === "top");
  const main = walls.reduce((m, w, i) => (up(i) && !up(m)) || (up(i) === up(m) && w.len > walls[m].len) ? i : m, 0);
  const L = [];
  const shapeRu = { I: "прямая", L: "угловая", U: "П-образная", II: "в две параллельные линии" }[P.shape] || "";
  L.push(`Кухня ${shapeRu}.`);
  walls.forEach((w, i) => {
    const name = w.kind === "peninsula" ? `барная стойка (полуостров) ${Math.round(w.len)} см` : w.kind === "tall" ? `стена ${Math.round(w.len)} см — колонны до потолка` : `стена ${Math.round(w.len)} см`;
    let side = "";
    if (P.shape === "L" && i !== main) side = main === 1 ? " — слева от основной стены" : " — справа от основной стены";
    const r = row(i);
    L.push(`${i === main ? "Основная " : ""}${name}${side}${r.length ? `: слева направо — ${r.join(", ")}` : ""}${w.kind === "wall" ? (up(i) ? "; сверху шкафы" : "; без верхних шкафов") : ""}.`);
  });
  if (P.island) L.push(`Остров ${Math.round(P.island.len)} см.`);
  if (P.fridge === "none") L.push("Холодильник ставите свой отдельно.");
  (P.features || []).forEach(f => { const nm = ({ pullout_table: "выдвижная столешница", bar_overhang: "барный вынос", sill_countertop: "столешница на подоконнике", open_shelf: "открытые полки", second_upper_row: "второй ряд верхних шкафов", appliance_niche: "ниша под технику" })[f.type];
    L.push(`Ещё: ${nm ? nm + (f.note ? ` (${f.note})` : "") : f.note || "другое"}.`); });
  return L.join(" ").replace(/\s+/g, " ").trim().slice(0, 700);
}
