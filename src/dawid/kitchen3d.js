// ─── 3D-визуализация кухни из просчёта CRM ───────────────────────────────────
// Рисует кухню по просчёту (стены plan + секции items) в аксонометрии на <canvas>, без сторонних библиотек.
// Используется: вкладка «3D» в конструкторе просчёта, картинка в КП, автопросчёт Dawid.
// Вход: calc (как в lead.calcs), planWalls из App.jsx (геометрия стен), opts { w, h, stone, theme }.

const H = { plinth: 10, low: 82, top0: 86, top1: 90, up0: 142, up1: 212, tall: 212, ceil: 262 }; // высоты, см
const D = { low: 58, top: 62, up: 33, tall: 60 };                                                   // глубины, см
const COL = {
  front: [242, 238, 230], carcass: [232, 226, 214], plinth: [58, 56, 54], wood: [214, 186, 146], stone: [222, 219, 213],
  wall: [236, 231, 222], wall2: [228, 222, 211], floor: [205, 186, 156], steel: [176, 182, 190], black: [28, 30, 34],
  glass: [40, 44, 52], line: "rgba(60,48,32,.22)", handle: [150, 128, 92],
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rgb = (c, k = 1) => `rgb(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))})`;

// по коду секции — что на фасаде
function frontKind(it) {
  const c = String(it.code || "");
  if (it.sink && !/^(C|С)м/i.test(c)) return { t: "doors", n: 1, sink: true };   // под мойкой шкаф с дверкой, без ящика
  if (/^(C|С)му|^(C|С)у/i.test(c)) return { t: "doors", n: 1 };
  if (/^(C|С)му?-/i.test(c)) return { t: "drawers", n: 2, sink: true };
  if (/KIS$/i.test(c)) return { t: "drawers", n: 3 };
  if (/EwiS$|EIS$/i.test(c)) return { t: "drawers", n: 2 };
  if (/DiS$/i.test(c) && it.zone !== "tall") return { t: "oven", drawer: true };
  if (/Df$/i.test(c)) return { t: "oven" };
  if (/^PKx/i.test(c)) return { t: "fridge" };
  if (/^Pk-60(A?D|ЕD|ED)/i.test(c)) return { t: "tallOven" };
  if (/^Pk2|^Pk-/i.test(c)) return { t: "doors", n: 2, tall: true };
  if (/^Witr/i.test(c)) return { t: "glass" };
  if (/2-|^HN2|^НN|^HNu|^НNу/i.test(c)) return { t: "doors", n: 2 };
  return { t: "doors", n: it.w >= 80 ? 2 : 1 };
}

export function renderKitchen3D(calc, planWalls, opts = {}) {
  const W = opts.w || 1200, Hh = opts.h || 760, ratio = opts.ratio || 1;
  const cv = opts.canvas || document.createElement("canvas");
  cv.width = Math.round(W * ratio); cv.height = Math.round(Hh * ratio);
  const ctx = cv.getContext("2d"); ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  // на плане CRM ось Y смотрит вниз (как на экране) — переворачиваем, чтобы 3D не было зеркальным
  const walls = ((planWalls && calc && calc.plan) ? planWalls(calc.plan) : []).map(w => ({ ...w, P: [w.P[0], -w.P[1]], d: [w.d[0], -w.d[1]], n: [w.n[0], -w.n[1]] }));
  const items = (calc && calc.items) || [];
  const stone = opts.stone != null ? opts.stone : !!(calc && calc.stone && calc.stone.on);
  const slots = (calc && calc.dawid && calc.dawid.slots) || [];
  // полуостров / барная стойка (из чтения Dawid): у этой стороны нет стены комнаты — сзади панель (plecy),
  // а если клиент показал стулья (bar_overhang) — свес столешницы на их сторону
  const DP = (calc && calc.dawid && calc.dawid.params) || {};
  const pen = new Set(walls.map((w, i) => (w.kind === "peninsula" || (DP.walls && DP.walls[i] && DP.walls[i].kind === "peninsula") ? i : -1)).filter(i => i >= 0));
  const barOver = (DP.features || []).some(f => f && f.type === "bar_overhang");

  // фон
  const bg = ctx.createLinearGradient(0, 0, 0, Hh); bg.addColorStop(0, opts.bg0 || "#f7f3ec"); bg.addColorStop(1, opts.bg1 || "#ebe3d6");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, Hh);
  if (!walls.length) { ctx.fillStyle = "#8a7d6a"; ctx.font = "600 20px system-ui,sans-serif"; ctx.textAlign = "center"; ctx.fillText("Нет плана кухни", W / 2, Hh / 2); return cv; }

  // ── камера: смотрим из кухни на стены, чуть сверху ──
  let vx = 0, vy = 0; walls.forEach(w => { vx += w.n[0]; vy += w.n[1]; });
  // две линии со стойкой: смотрим из комнаты через стойку на ряд у стены (как на фото клиента)
  const penRow = pen.size && walls.length > 1 ? walls.find((w, i) => !pen.has(i)) : null;
  if (penRow) { vx = penRow.n[0]; vy = penRow.n[1]; }
  let ang = Math.atan2(vy, vx);
  const shape = (calc && calc.plan && calc.plan.shape) || "";
  // ракурс: угловая — в угол; прямая — чуть сбоку; П-образная и параллельная — почти спереди и выше, чтобы боковые ряды не закрывали середину
  const yaw = opts.yaw != null ? opts.yaw : penRow && shape === "II" ? 0.38 : shape === "L" ? 0 : shape === "I" ? 0.42 : 0.55;
  ang += yaw + (+opts.yawAdd || 0);
  const el = opts.elev != null ? opts.elev : shape === "U" || shape === "II" ? 0.6 : 0.52;
  const V = [Math.cos(ang) * Math.cos(el), Math.sin(ang) * Math.cos(el), Math.sin(el)]; // к камере
  const F = [-V[0], -V[1], -V[2]];
  const R = nrm(crs(F, [0, 0, 1])); const U = crs(R, F);
  const LGT = nrm([V[0] * 0.4 + R[0] * -0.5, V[1] * 0.4 + R[1] * -0.5, 0.9]);
  const pr = p => [dot(p, R), -dot(p, U)];
  const depth = p => dot(p, V);

  // ── геометрия: коробки (база-четырёхугольник + высоты) ──
  const boxes = []; // {q:[4 точки xy], z0, z1, col, kind, it, front (индекс грани фасада), top:{…}}
  const pt = (w, x, y) => [w.P[0] + w.d[0] * x + w.n[0] * y, w.P[1] + w.d[1] * x + w.n[1] * y];
  const addBox = (w, x0, x1, y0, y1, z0, z1, col, extra = {}) => boxes.push({ q: [pt(w, x0, y0), pt(w, x1, y0), pt(w, x1, y1), pt(w, x0, y1)], z0, z1, col, n: w.n, ...extra });

  const lows = [], ups = [];
  items.forEach(it => {
    if (it.isl) return;
    const w = walls[it.wall]; if (!w || it.x == null) return;
    const x0 = +it.x, x1 = +it.x + (+it.w || 60), fk = frontKind(it);
    if (it.zone === "top") { addBox(w, x0, x1, 0, D.up, H.up0, H.up1, COL.front, { it, fk, front: true }); ups.push(it); return; }
    if (it.zone === "tall") {
      if (it.g === "ant") { const hi = /716|538/.test(it.code) ? 50 : /537|359/.test(it.code) ? 40 : 30; addBox(w, x0, x1, 0, D.tall, H.tall, Math.min(H.ceil, H.tall + hi), COL.front, { it, fk: { t: "doors", n: 1, flap: true }, front: true }); return; }
      addBox(w, x0 + 0.5, x1 - 0.5, 3, D.tall - 2, 0, H.plinth, COL.plinth, { plinth: true });
      addBox(w, x0, x1, 0, D.tall, H.plinth, H.tall, COL.front, { it, fk, front: true }); return;
    }
    addBox(w, x0 + 0.5, x1 - 0.5, 4, D.low - 4, 0, H.plinth, COL.plinth, { plinth: true });
    addBox(w, x0, x1, 0, D.low, H.plinth, H.low, COL.front, { it, fk, front: true });
    lows.push({ w, x0, x1, it, fk });
  });
  // посудомойка / ниша холодильника (места без шкафа)
  slots.forEach(s => {
    const w = walls[s.wall]; if (!w) return;
    if (s.k === "dw") { addBox(w, s.x, s.x + s.w, 4, D.low - 4, 0, H.plinth, COL.plinth, { plinth: true }); addBox(w, s.x, s.x + s.w, 0, D.low, H.plinth, H.low, COL.front, { fk: { t: "dw" }, front: true }); lows.push({ w, x0: s.x, x1: s.x + s.w, fk: { t: "dw" } }); }
    if (s.k === "fridge") addBox(w, s.x + 1, s.x + s.w - 1, 2, 66, 0, 200, COL.steel, { fk: { t: "fridgeFree" }, front: true });
  });
  // глухой угол: квадрат угла не занят шкафом — на кухне он закрыт (бленда + столешница через угол), а не дыра
  walls.forEach((w, i) => {
    const v = walls[i + 1]; if (!w.c1 || !v || !v.c0) return;   // и у стойки: стык ряда и стойки — тоже глухой угол, не дыра
    const busyA = lows.some(L => L.w === w && L.x1 > w.len - D.low + 1), busyB = lows.some(L => L.w === v && L.x0 < D.low - 1);
    if (busyA || busyB) return;
    addBox(w, w.len - D.low + 0.5, w.len - 0.5, 4, D.low - 4, 0, H.plinth, COL.plinth, { plinth: true });
    addBox(w, w.len - D.low, w.len, 0, D.low, H.plinth, H.low, COL.front, { fk: { t: "panel" }, front: true });
    lows.push({ w, x0: w.len - D.low, x1: w.len, fk: { t: "panel" } });
  });
  // столешница — кусками над каждым нижним шкафом (так проще правильно наложить в аксонометрии)
  // щель до 15 см между шкафами закрыта блендой — столешница над ней тоже есть (одна плита, без ступеньки)
  lows.forEach(L => {
    const top = stone ? COL.stone : COL.wood;
    const extraFront = 4;
    const nx = lows.filter(M => M !== L && M.w === L.w && M.x0 >= L.x1 - 0.5 && M.x0 - L.x1 <= 15).sort((a, b) => a.x0 - b.x0)[0];
    if (nx && nx.x0 - L.x1 > 0.5) {   // сама бленда — панель фасада в щели
      addBox(L.w, L.x1, nx.x0, 4, D.low - 4, 0, H.plinth, COL.plinth, { plinth: true });
      addBox(L.w, L.x1, nx.x0, 0, D.low, H.plinth, H.low, COL.front, { fk: { t: "panel" }, front: true });
    }
    addBox(L.w, L.x0, nx ? nx.x0 : L.x1, 0, D.low + extraFront, H.low, H.top1, top, { counter: true, sink: L.fk && L.fk.sink, hob: L.it && L.it.hob, fr: (L.x1 - L.x0) / ((nx ? nx.x0 : L.x1) - L.x0) });
  });
  // полуостров: панель сзади на всю длину ряда, свес столешницы для стульев
  pen.forEach(i => {
    const w = walls[i]; if (!w) return;
    const ls = lows.filter(L => L.w === w); if (!ls.length) return;
    const a = Math.min(...ls.map(L => L.x0)), b = Math.max(...ls.map(L => L.x1));
    addBox(w, a, b, -2, 0, H.plinth * 0, H.low, COL.carcass, {});
    if (barOver) addBox(w, a - 2, b + 2, -30, 0, H.low, H.top1, stone ? COL.stone : COL.wood, { counter: true });
  });
  // остров: секции без стены — ряд перед главной стеной
  const isl = items.filter(it => it.isl);
  if (isl.length) {
    const main = walls.reduce((a, w) => (w.len > a.len ? w : a), walls[0]);
    const len = isl.reduce((a, it) => a + (+it.w || 60), 0);
    const iw = { P: pt(main, Math.max(0, (main.len - len) / 2), D.low + 110), d: main.d, n: main.n.map(v => -v) };
    iw.P = [iw.P[0] + main.d[0] * len, iw.P[1] + main.d[1] * len]; iw.d = main.d.map(v => -v);
    let x = 0; isl.forEach(it => { const w0 = +it.w || 60; addBox(iw, x + 0.5, x + w0 - 0.5, 4, D.low - 4, 0, H.plinth, COL.plinth, { plinth: true, islBox: true }); addBox(iw, x, x + w0, 0, D.low, H.plinth, H.low, COL.front, { it, fk: frontKind(it), front: true, islBox: true }); x += w0; });
    addBox(iw, -3, len + 3, -3, D.low + 3, H.low, H.top1, stone ? COL.stone : COL.wood, { counter: true, sink: isl.some(it => frontKind(it).sink), hob: isl.some(it => it.hob), islTop: true, islLen: len });
  }

  // ── проекция и масштаб ──
  const corners3 = b => { const o = []; b.q.forEach(p => { o.push([p[0], p[1], b.z0]); o.push([p[0], p[1], b.z1]); }); return o; };
  // комната: пол и стены (только те, что к нам лицом)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  walls.forEach(w => { [0, w.len].forEach(x => { const p = pt(w, x, 0); minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }); });
  const pad = 70; const floorQ = [[minX - pad, minY - pad], [maxX + pad, minY - pad], [maxX + pad, maxY + pad + 120], [minX - pad, maxY + pad + 120]];
  const all = []; boxes.forEach(b => corners3(b).forEach(p => all.push(pr(p))));
  walls.forEach(w => [0, w.len].forEach(x => { const p = pt(w, x, 0); all.push(pr([p[0], p[1], H.ceil])); all.push(pr([p[0], p[1], 0])); }));
  let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity; all.forEach(([x, y]) => { a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y); });
  const m = 46; const sc = Math.min((W - 2 * m) / (a1 - a0 || 1), (Hh - 2 * m - 30) / (b1 - b0 || 1));
  const ox = W / 2 - (a0 + a1) / 2 * sc, oy = (Hh - 20) / 2 - (b0 + b1) / 2 * sc;
  const S = p => { const q = pr(p); return [ox + q[0] * sc, oy + q[1] * sc]; };
  const poly = (pts, fill, stroke) => { ctx.beginPath(); pts.forEach((p, i) => { const s = S(p); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); } };
  const shade = (col, N, base = 0.7) => rgb(col, base + 0.38 * Math.max(0, dot(N, LGT)));

  // пол (с мягкой тенью у стен)
  poly(floorQ.map(p => [p[0], p[1], 0]), rgb(COL.floor, 1.02));
  ctx.save(); ctx.globalAlpha = 0.07; for (let i = 0; i < 14; i++) { const t = i / 14; poly([[floorQ[0][0], floorQ[0][1] + (floorQ[2][1] - floorQ[0][1]) * t, 0], [floorQ[1][0], floorQ[1][1] + (floorQ[2][1] - floorQ[1][1]) * t, 0], [floorQ[1][0], floorQ[1][1] + (floorQ[2][1] - floorQ[1][1]) * t + 1.2, 0], [floorQ[0][0], floorQ[0][1] + (floorQ[2][1] - floorQ[0][1]) * t + 1.2, 0]], "#5a4630"); } ctx.restore();
  // стены комнаты
  // две линии со стойкой: ряд и стойка начинаются от боковой стены (x = 0) — рисуем её, и у ряда слева нет «хвоста» стены
  const sideWall = penRow && shape === "II" ? (() => { const b = walls.find((w, i) => pen.has(i)); if (!b) return null;
    const far = Math.abs(dot([b.P[0] - penRow.P[0], b.P[1] - penRow.P[1], 0], [penRow.n[0], penRow.n[1], 0])) + (barOver ? 30 : 4);
    return { a: pt(penRow, 0, 0), b: pt(penRow, 0, far), N: [penRow.d[0], penRow.d[1], 0] }; })() : null;
  if (sideWall && dot(sideWall.N, V) > 0.02) poly([[sideWall.a[0], sideWall.a[1], 0], [sideWall.b[0], sideWall.b[1], 0], [sideWall.b[0], sideWall.b[1], H.ceil], [sideWall.a[0], sideWall.a[1], H.ceil]], shade(COL.wall2, sideWall.N, 0.82));
  walls.forEach((w, i) => {
    if (pen.has(i)) return;   // полуостров — стены комнаты за ним нет
    const N = [w.n[0], w.n[1], 0]; if (dot(N, V) <= 0.02) return;
    const ext = 40; const p0 = pt(w, -(w.c0 || (sideWall && w === penRow) ? 0 : ext), 0), p1 = pt(w, w.len + (w.c1 ? 0 : ext), 0);
    poly([[p0[0], p0[1], 0], [p1[0], p1[1], 0], [p1[0], p1[1], H.ceil], [p0[0], p0[1], H.ceil]], shade(i % 2 ? COL.wall2 : COL.wall, N, 0.82));
    // фартук между столешницей и верхом
    const hasLow = lows.some(L => L.w === w);
    if (hasLow) { const a = pt(w, 0, 0.2), b = pt(w, w.len, 0.2); poly([[a[0], a[1], H.top1], [b[0], b[1], H.top1], [b[0], b[1], H.up0], [a[0], a[1], H.up0]], shade([222, 214, 200], N, 0.86)); }
  });

  // ── коробки: дальние → ближние ──
  const center = b => { const c = b.q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); return [c[0], c[1], (b.z0 + b.z1) / 2]; };
  boxes.forEach(b => { b.dp = depth(center(b)) + (b.counter ? 0.6 : 0); });
  // столешница острова — одна длинная плита: по центру она «дальше» ближнего шкафа и пряталась под ним — рисуем после шкафов острова
  const islDp = Math.max(-Infinity, ...boxes.filter(b => b.islBox).map(b => b.dp));
  boxes.forEach(b => { if (b.islTop && islDp > b.dp) b.dp = islDp + 0.01; });
  boxes.sort((a, b) => a.dp - b.dp);

  const faceOf = (b, i) => { const a = b.q[i], c = b.q[(i + 1) % 4]; return [[a[0], a[1], b.z0], [c[0], c[1], b.z0], [c[0], c[1], b.z1], [a[0], a[1], b.z1]]; };
  const outN = (b, i) => { const a = b.q[i], c = b.q[(i + 1) % 4]; const ctr = center(b); const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2; let nx = c[1] - a[1], ny = -(c[0] - a[0]); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; if ((mx - ctr[0]) * nx + (my - ctr[1]) * ny < 0) { nx = -nx; ny = -ny; } return [nx, ny, 0]; };
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const line = (p, q, col, wd = 1) => { const s = S(p), t = S(q); ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(t[0], t[1]); ctx.strokeStyle = col; ctx.lineWidth = wd; ctx.stroke(); };

  boxes.forEach(b => {
    for (let i = 0; i < 4; i++) {
      const N = outN(b, i); if (dot(N, V) <= 0) continue;
      const f = faceOf(b, i);
      const isFront = b.front && Math.abs(N[0] - b.n[0]) < 0.01 && Math.abs(N[1] - b.n[1]) < 0.01;
      const fc = shade(b.col, N, b.plinth ? 0.85 : 0.74);
      poly(f, fc, b.counter ? fc : COL.line);   // столешница — одна плита: без линий на стыках кусков
      if (isFront && b.fk) drawFront(b, f, N);
    }
    const top = b.q.map(p => [p[0], p[1], b.z1]);
    if (V[2] > 0) { const tc = shade(b.col, [0, 0, 1], b.counter ? 0.78 : 0.8); poly(top, tc, b.counter ? tc : COL.line); }
    if (b.counter && b.sink) drawSink(b); if (b.counter && b.hob) drawHob(b);
  });

  // фасад: двери/ящики/духовка/холодильник
  function drawFront(b, f, N) {
    const [bl, br, tr, tl] = f; const at = (u, v) => lerp3(lerp3(bl, br, u), lerp3(tl, tr, u), v);
    const g = 0.012, k = b.fk, hc = rgb(COL.handle, 1);
    const panel = (u0, u1, v0, v1, fill) => { poly([at(u0 + g, v0 + g * 2), at(u1 - g, v0 + g * 2), at(u1 - g, v1 - g * 2), at(u0 + g, v1 - g * 2)], fill || null, "rgba(60,48,32,.30)"); };
    const handleH = (u0, u1, v) => line(at(u0 + (u1 - u0) * 0.3, v), at(u0 + (u1 - u0) * 0.7, v), hc, 2);
    const handleV = (u, v0, v1) => line(at(u, v0), at(u, v1), hc, 2);
    if (k.t === "drawers" || k.t === "dw") {
      const n = k.t === "dw" ? 1 : k.n; for (let i = 0; i < n; i++) { const v0 = i / n, v1 = (i + 1) / n; panel(0, 1, v0, v1); handleH(0, 1, v1 - 0.12 / n); }
    } else if (k.t === "oven") {
      const dv = k.drawer ? 0.28 : 0; if (dv) { panel(0, 1, 0, dv); handleH(0, 1, dv - 0.06); }
      poly([at(0.08, dv + 0.08), at(0.92, dv + 0.08), at(0.92, 0.78), at(0.08, 0.78)], rgb(COL.glass), "rgba(0,0,0,.4)");
      handleH(0, 1, 0.88);
    } else if (k.t === "tallOven") {
      panel(0, 1, 0, 0.36); handleH(0, 1, 0.33);
      poly([at(0.08, 0.40), at(0.92, 0.40), at(0.92, 0.62), at(0.08, 0.62)], rgb(COL.glass), "rgba(0,0,0,.4)"); handleH(0, 1, 0.66);
      panel(0, 1, 0.7, 1); handleV(0.12, 0.74, 0.86);
    } else if (k.t === "fridge") {
      panel(0, 1, 0, 0.42); panel(0, 1, 0.42, 1); handleV(0.12, 0.3, 0.4); handleV(0.12, 0.46, 0.6);
    } else if (k.t === "fridgeFree") {
      poly([at(0.04, 0.02), at(0.96, 0.02), at(0.96, 0.98), at(0.04, 0.98)], null, "rgba(0,0,0,.35)"); line(at(0.04, 0.34), at(0.96, 0.34), "rgba(0,0,0,.35)"); handleV(0.12, 0.4, 0.62); handleV(0.12, 0.2, 0.3);
    } else if (k.t === "glass") {
      panel(0, 1, 0, 1); poly([at(0.12, 0.08), at(0.88, 0.08), at(0.88, 0.92), at(0.12, 0.92)], "rgba(120,150,170,.35)");
    } else {
      const n = k.n || 1; for (let i = 0; i < n; i++) { const u0 = i / n, u1 = (i + 1) / n; panel(u0, u1, 0, 1); const up = b.it && b.it.zone === "top"; const hu = n === 1 ? 0.88 : (i === 0 ? 0.86 : 0.14); handleV(u0 + (u1 - u0) * hu, up ? 0.1 : 0.72, up ? 0.26 : 0.88); }
    }
  }
  function drawSink(b) {
    const [p0, p1, p2, p3] = b.q.map(p => [p[0], p[1], b.z1 + 0.2]);
    const at = (u, v) => lerp3(lerp3(p0, p1, u), lerp3(p3, p2, u), v);
    const fr = b.fr || 1, u0 = b.islTop ? 0.12 : 0.18 * fr, u1 = b.islTop ? 0.12 + 60 / Math.max(60, b.islLen || 60) * 0.7 : 0.82 * fr;   // fr — доля шкафа в куске плиты (над блендой мойки нет)
    poly([at(u0, 0.2), at(u1, 0.2), at(u1, 0.82), at(u0, 0.82)], rgb(COL.steel, 1.08), "rgba(0,0,0,.25)");
    poly([at(u0 + 0.06, 0.3), at(u1 - 0.06, 0.3), at(u1 - 0.06, 0.74), at(u0 + 0.06, 0.74)], rgb(COL.steel, 0.82), "rgba(0,0,0,.3)");
    const tap = at((u0 + u1) / 2, 0.1); line(tap, [tap[0], tap[1], tap[2] + 26], rgb(COL.steel, 0.7), 3); line([tap[0], tap[1], tap[2] + 26], lerp3([tap[0], tap[1], tap[2] + 26], at((u0 + u1) / 2, 0.4), 0.9), rgb(COL.steel, 0.7), 3);
  }
  function drawHob(b) {
    const [p0, p1, p2, p3] = b.q.map(p => [p[0], p[1], b.z1 + 0.2]);
    const at = (u, v) => lerp3(lerp3(p0, p1, u), lerp3(p3, p2, u), v);
    const fr = b.fr || 1, u0 = b.islTop ? 0.6 : 0.08 * fr, u1 = b.islTop ? 0.6 + 60 / Math.max(60, b.islLen || 60) * 0.7 : 0.92 * fr;
    poly([at(u0, 0.14), at(u1, 0.14), at(u1, 0.86), at(u0, 0.86)], rgb(COL.black), "rgba(0,0,0,.5)");
    [[0.3, 0.32], [0.7, 0.32], [0.3, 0.68], [0.7, 0.68]].forEach(([u, v]) => {
      const c = at(u0 + (u1 - u0) * u, v); ctx.beginPath(); for (let a = 0; a <= 24; a++) { const t = a / 24 * Math.PI * 2; const s = S([c[0] + Math.cos(t) * 9, c[1] + Math.sin(t) * 9, c[2]]); a ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }
      ctx.strokeStyle = "rgba(255,120,60,.55)"; ctx.lineWidth = 1.2; ctx.stroke();
    });
  }

  // подпись
  if (opts.caption !== false) {
    ctx.fillStyle = "rgba(60,48,32,.55)"; ctx.font = "600 13px system-ui,-apple-system,Segoe UI,sans-serif"; ctx.textAlign = "left";
    ctx.fillText(opts.caption || `Wizualizacja poglądowa · ${walls.map(w => Math.round(w.len)).join(" × ")} cm`, 18, Hh - 16);
  }
  return cv;
}

export function kitchen3DDataURL(calc, planWalls, opts = {}) {
  const cv = renderKitchen3D(calc, planWalls, { w: 1200, h: 760, ratio: 1, ...opts });
  try { return cv.toDataURL(opts.type || "image/jpeg", opts.q || 0.9); } catch (e) { return ""; }
}
