// ─── Dawid · прогон перед выкаткой (v6.2, 13.12.2026) ─────────────────────────
// node scripts/dawid-regress.mjs [lessons.json]
// 1) эталонные кухни (scripts/dawid-golden.json): живые случаи, где Dawid ошибался. По чтению собирается кухня
//    и проверяется то, что владелец назвал ошибкой (сторона стойки, колонны вместо низа, нет плиты…). Упало — не выкатывать.
// 2) уроки менеджеров (lead.dawidLessons, выгрузка — SQL в конце файла): та же кухня, просчёт Dawid против человека —
//    медиана и сколько в ±10%. Показывает, стала ли правка ближе к людям или дальше.
// Цены и каталог берутся прямо из src/App.jsx, расстановка — из src/dawid/engine.js: прогон всегда про текущий код.
import fs from "fs";
import path from "path";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const NEED = ["CALC_BY_CODE", "calcPriceOf", "planWalls", "planBad", "calcTotals", "CALC_EXTRAS", "calcExSum", "calcNonStd", "calcNum"];
function pick(app) {
  const re = /^(?:export\s+)?(?:async\s+)?(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/;
  const segs = []; let cur = null;
  for (const ln of app.split("\n")) { const m = re.exec(ln); if (m) { cur = { name: m[1], text: [ln] }; segs.push(cur); continue; } if (/^(import|export default)/.test(ln)) { cur = null; continue; } if (cur) cur.text.push(ln); }
  const by = new Map(segs.map(s => [s.name, s])), got = new Set(), order = [];
  const visit = n => { if (got.has(n) || !by.has(n)) return; got.add(n);
    const t = by.get(n).text.join("\n").replace(/\/\/[^\n]*/g, "").replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');
    for (const id of new Set(t.match(/[A-Za-z_$][\w$]*/g) ?? [])) if (id !== n) visit(id); order.push(n); };
  NEED.forEach(visit);
  for (const n of NEED) if (!got.has(n)) throw new Error("в App.jsx нет " + n);
  return order.map(n => by.get(n).text.join("\n")).join("\n");
}
const app = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8"), eng = fs.readFileSync(path.join(ROOT, "src/dawid/engine.js"), "utf8");
const E = new Function(`"use strict";\n${pick(app)}\n${eng.replace(/^export\s+/gm, "").replace(/^import[^\n]*\n/gm, "")}\nreturn { buildDawidCalc, describeCalc, clientSummary, DAWID_VERSION, ctx: { ${NEED.join(", ")} } };`)();
const build = p => { const c = E.buildDawidCalc(JSON.parse(JSON.stringify(p)), E.ctx, {}); c.total = E.ctx.calcTotals(c).total; return c; };

// ── 1. эталоны ──
const gold = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/dawid-golden.json"), "utf8"));
let fail = 0;
console.log(`Dawid v${E.DAWID_VERSION} · эталоны: ${gold.length}`);
for (const g of gold) {
  let c, bad = [];
  try { c = build(g.params); } catch (e) { bad.push("не собралась: " + e.message); }
  if (c) {
    const said = E.clientSummary(c), lay = E.describeCalc(c, E.ctx);
    (g.expect.summary_has || []).forEach(t => { if (!said.includes(t)) bad.push(`нет «${t}»`); });
    (g.expect.layout_has || []).forEach(t => { if (!lay.includes(t)) bad.push(`в расстановке нет «${t}»`); });
    (g.expect.layout_not || []).forEach(t => { if (lay.includes(t)) bad.push(`в расстановке лишнее «${t}»`); });
    if (g.expect.no_hold && c.dawid.hold) bad.push("просчёт на проверке: " + c.dawid.flags[0]);
  }
  if (bad.length) fail++;
  console.log(`${bad.length ? "✗" : "✓"} ${g.name}${c ? ` — ${c.total} zł` : ""}${bad.length ? "\n    " + bad.join("\n    ") : ""}`);
}

// ── 2. уроки менеджеров ──
const lf = process.argv[2];
if (lf && fs.existsSync(lf)) {
  const L = JSON.parse(fs.readFileSync(lf, "utf8")).filter(x => x && x.dawid && x.dawid.raw && +x.total > 0);
  const d = [];
  for (const x of L) { try { const c = build(x.dawid.raw); d.push({ lead: x.leadId, by: x.by, mgr: +x.total, now: c.total, was: +x.dawid.total, pct: (c.total - x.total) / x.total * 100 }); } catch (e) { d.push({ lead: x.leadId, err: e.message }); } }
  const ok = d.filter(r => r.pct != null), s = ok.map(r => r.pct).sort((a, b) => a - b), med = s.length ? s[s.length >> 1] : null;
  console.log(`\nУроки: ${L.length} · медиана ${med == null ? "—" : med.toFixed(1) + "%"} · в ±10%: ${ok.filter(r => Math.abs(r.pct) <= 10).length}/${ok.length}`);
  console.table(d.map(r => ({ лид: r.lead, менеджер: r.by, человек: r.mgr, "Dawid тогда": r.was, "Dawid сейчас": r.now, "%": r.pct == null ? r.err : +r.pct.toFixed(1) })));
}
if (fail) { console.log(`\n${fail} эталон(ов) не прошли — не выкатывать`); process.exit(1); }

/* Выгрузка уроков (Supabase GarnoCRM, SQL) → сохранить результат как JSON-массив и передать файлом:
select jsonb_agg(ls || jsonb_build_object('leadId', x->>'id'))
from garnocrm g, jsonb_array_elements(g.data->'leads') x, jsonb_array_elements(coalesce(x->'dawidLessons','[]')) ls
where g.id = 1;
*/
