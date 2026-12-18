import { useRules, describeCalc } from "./engine.js";
// ─── DAWID · браузерная часть: собрать файлы лида и спросить /api/dawid ───────
// Файлы лида лежат в закрытом хранилище Supabase; CRM уже умеет их скачивать (leadFileUrl).
// Фото уменьшаем до 1568 px (так их видит Claude), PDF — до 2,5 МБ. Весь запрос — не больше ~3,8 МБ
// (у Vercel лимит 4,5 МБ на тело запроса).

const MAX_IMG = 1568, JPEG_Q = 0.82, MAX_PDF = 2.5e6, MAX_TOTAL = 3.8e6, MAX_FILES = 6;

const isImg = f => /^image\/(jpeg|png|webp|gif)$/i.test(f.type || "") || /\.(jpe?g|png|webp|gif)$/i.test(f.name || "");
const isPdf = f => /pdf/i.test(f.type || "") || /\.pdf$/i.test(f.name || "");

// какие файлы отдаём: фото и PDF клиента. Не отдаём наброски просчёта и то, что загрузили уже в момент «Просчёт готов»
// (обычно это бланк менеджера с ценами — Dawid должен считать сам, а не списывать).
// фото из других полей карточки (photos, zdjecia, images… — ссылками): 81 из 580 лидов имели план только там
const PHOTO_FIELDS = ["photos", "photo", "images", "image", "zdjecia", "zdjęcia", "foto", "fotos", "attachments", "pictures", "photoUrls", "imageUrls"];
function linkFiles(lead) {
  const out = [], seen = new Set();
  const add = (u, name, at) => { u = String(u || "").trim(); if (!/^(https?:\/\/|data:image\/)/i.test(u) || seen.has(u)) return; seen.add(u);
    const nm = name || decodeURIComponent((u.split("?")[0].split("/").pop() || "foto").slice(0, 60));
    if (/^data:image\//i.test(u) || /\.(jpe?g|png|webp|gif|pdf)(\?|#|$)/i.test(u) || /\/storage\/v1\/object\//.test(u)) out.push({ url: u, name: nm, at: at || 0, type: /\.pdf(\?|#|$)/i.test(u) ? "application/pdf" : "image/jpeg" }); };
  const walk = v => { if (!v) return; if (typeof v === "string") return v.split(/[\s,;]+/).forEach(x => add(x));
    if (Array.isArray(v)) return v.forEach(walk);
    if (typeof v === "object") { const u = v.url || v.href || v.src || v.link || v.publicUrl; if (u) add(u, v.name || v.filename, v.at); } };
  PHOTO_FIELDS.forEach(f => walk(lead && lead[f]));
  // фото с сайта (калькулятор 3D) приходят ссылками в заметках: «Zdjęcia od klienta: 1. https://…/lead-photos/…»
  (String((lead && lead.notes) || "").match(/https?:\/\/[^\s"'<>)]+\/storage\/v1\/object\/public\/lead-photos\/[^\s"'<>)]+/g) || []).forEach(u => add(u));
  return out;
}
export function pickLeadFiles(lead) {
  const ready = lead && lead.quoteReadyAt ? +lead.quoteReadyAt - 10 * 60000 : Infinity;
  return [...(lead.files || []), ...linkFiles(lead)]
    .filter(f => f && (f.path || f.url) && (isImg(f) || isPdf(f) || f.url))
    .filter(f => !/^szkic_/i.test(f.name || ""))
    .filter(f => !f.kp && !/^KP_/i.test(f.name || ""))
    // загруженное к «Просчёт готов» — обычно бланк менеджера; фото клиента из Telegram (tg_…) и ссылки из карточки — никогда
    .filter(f => !(f.at && +f.at >= ready) || /^tg_/.test(f.path || "") || !!f.url)
    .sort((a, b) => (+a.at || 0) - (+b.at || 0))
    .slice(-MAX_FILES); // если файлов много — берём самые свежие (обычно это уточнённые фото/шкіц из Telegram)
}

export const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(blob); });

export async function shrinkImage(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, MAX_IMG / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise(r => c.toBlob(r, "image/jpeg", JPEG_Q));
    return out || blob;
  } catch { return null; } // HEIC и прочее, что браузер не открывает, — пропускаем
}

// v6.2: чертёж → целиком + 4 увеличенных куска (2×2, с нахлёстом 12%), каждый до 1568 px — мелкие цифры становятся крупными
const TILE_NAMES = ["верх-лево", "верх-право", "низ-лево", "низ-право"];
export async function tileImage(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const W = bmp.width, H = bmp.height; if (Math.max(W, H) < 700) return [];
    const ov = 0.12, cw = Math.round(W * (0.5 + ov / 2)), ch = Math.round(H * (0.5 + ov / 2));
    const out = [];
    for (const [i, [x, y]] of [[0, 0], [W - cw, 0], [0, H - ch], [W - cw, H - ch]].entries()) {
      const k = Math.min(2.5, MAX_IMG / Math.max(cw, ch));
      const c = document.createElement("canvas"); c.width = Math.round(cw * k); c.height = Math.round(ch * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
      g.drawImage(bmp, x, y, cw, ch, 0, 0, c.width, c.height);
      const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
      if (b) out.push({ part: TILE_NAMES[i], blob: b });
    }
    return out;
  } catch { return []; }
}

export async function collectFiles(lead, leadFileUrl, onStep) {
  const picked = pickLeadFiles(lead); const out = []; let total = 0; const skipped = [];
  for (const f of picked) {
    try {
      onStep && onStep(`файл ${out.length + 1}/${picked.length}`);
      const url = f.path ? await leadFileUrl(f.path) : f.url; const blob = await (await fetch(url)).blob();
      let type, data;
      if (isPdf(f)) { if (blob.size > MAX_PDF) { skipped.push(f.name); continue; } type = "application/pdf"; data = await toB64(blob); }
      else { const small = await shrinkImage(blob); if (!small) { skipped.push(f.name); continue; } type = "image/jpeg"; data = await toB64(small); }
      if (total + data.length > MAX_TOTAL) { skipped.push(f.name); continue; }
      total += data.length; out.push({ name: f.name || "plik", type, data, _blob: type === "image/jpeg" ? blob : null });
    } catch { skipped.push(f.name); }
  }
  return { files: out, skipped };
}

// auth — строка «Bearer <token>» из CRM (SB_HDR.Authorization)
// Один лид — один просчёт: пока заявка, заметки и файлы те же, Dawid не перечитывает карточку заново
// (модель каждый раз читает чуть по-разному, и цена прыгала). Берёт прошлое чтение и пересчитывает по свежим правилам.
const READ_V = 14;  // v14 (18.12): uppers false — только когда видно, что верха нет
// v13:  // v13 (18.12): П-образная без фото верха — верх на двух стенах
// v12: длины по проекту дизайнера (план светильников — по масштабу), а не по строке заявки
// v11: «два числа + остров на фото» → ряд + остров, не угловая
// v10: поле fronts (МДФ/акрил/лак → K3)
// v9:   // v9 (14.12): порядок «сначала форма» для любой кухни, мойка рядом с углом ≠ угловая мойка
//    // v8 (14.12): по умолчанию как у менеджеров — встроенный холодильник и духовка в пенале   // v7 (6.2): + features, второе чтение чертежа   // v6: в чтении есть тип стороны, состав слева направо, сторона угла — старые чтения не переиспользуем
const READS = new Map();
const FILES = new Map();   // собранные файлы карточки — для сверки, чтобы не качать второй раз
export function readKey(lead) {
  const files = pickLeadFiles(lead).map(f => `${f.path || String(f.url).slice(0, 200)}|${f.at || ""}`).join(",");
  const str = `${lead.notes || ""}#${lead.source || ""}#${files}`;
  let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "r" + (h >>> 0).toString(36) + "." + str.length;
}
// fix — правка менеджера к конкретному просчёту: { prev: прошлое чтение (c.dawid.raw), texts: [все правки этого просчёта] }
export async function askDawid({ lead, leadFileUrl, auth, onStep, term, fresh = false, fix = null }) {
  const key = readKey(lead);
  if (fix) fresh = true;
  const prev = !fresh && (READS.get(key) || ((lead.calcs || []).map(c => c && c.dawid && c.dawid.raw).find(r => r && r._key === key && r._rv === READ_V)));
  if (prev) {
    onStep && onStep("Dawid уже читал эту карточку — пересчитываю по свежим правилам");
    const br = await fetch("/api/dawid", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth || "" }, body: JSON.stringify({ brainOnly: true }) }).then(r => r.json()).catch(() => null);
    useRules(br && br.brain && br.brain.rules);
    return { params: prev, model: "повтор чтения", files: [], skipped: [], rulesV: br && br.brain ? br.brain.v : null, cached: true };
  }
  onStep && onStep("собираю фото и планы");
  const { files, skipped } = await collectFiles(lead, leadFileUrl, onStep);
  FILES.set(key, files.map(({ _blob, ...f }) => f));
  onStep && onStep(fix ? "Dawid переделывает просчёт с вашей правкой" : files.length ? `Dawid смотрит ${files.length} файл(ов) и заявку` : "Dawid читает заявку");
  let r;
  try {
    r = await fetch("/api/dawid", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: auth || "" },
      body: JSON.stringify({ lead: { notes: lead.notes || "", source: lead.source || "", clientLang: lead.clientLang || "", term: term || "" }, files: files.map(({ _blob, ...f }) => f), ...(fix ? { fix: { prev: fix.prev || null, texts: (fix.texts || []).map(t => String(t).slice(0, 1500)).slice(-10) } } : {}) }),
    });
  } catch (e) { const er = new Error("Нет связи с сервером Dawid"); er.code = "NET"; throw er; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const er = new Error(j.message || `Сервер Dawid: HTTP ${r.status}`); er.code = j.error || (r.status === 404 ? "NO_API" : "HTTP"); throw er; }
  if (j.params && !fix) {
    try { const p2 = await planReread({ lead, auth, term, files, first: j.params, onStep }); if (p2) j.params = p2; }
    catch (e) { j.params._reads = { second: false, why: String(e.message || e).slice(0, 120) }; }
  }
  if (j.params) { j.params._key = key; j.params._rv = READ_V; READS.set(key, j.params); }
  useRules(j.brain && j.brain.rules);   // один Dawid: числа правил из офиса (нет ответа — значения по умолчанию)
  return { params: j.params, model: j.model, files: j.files || files.map(f => f.name), skipped, rulesV: j.brain ? j.brain.v : null };
}

// ❓ Уточнения клиенту в Telegram после просчёта: остались вопросы → Dawid сам спрашивает в том же чате (api/tg-ask.js).
// Можно ли писать, решает сервер (есть чат, не больше 2 заходов, клиент не просил менеджера, прошлые вопросы не висят без ответа).
// confirm — как Dawid понял кухню (clientSummary): вместо вопросов одно сообщение «правильно понял: …? всё так?»
export async function askClientTg({ leadId, questions, confirm, auth }) {
  try {
    const r = await fetch("/api/tg-ask", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth || "" }, body: JSON.stringify({ leadId, questions, confirm }) });
    return await r.json().catch(() => ({ ok: false, error: "HTTP " + r.status }));
  } catch (e) { return { ok: false, error: "NET" }; }
}


// 🎓 Тренажёр: из правки человека Dawid предлагает общее правило (или отвечает «частный случай этой кухни»)
export async function askLesson({ auth, fixes, notes, prev, now }) {
  let r;
  try {
    r = await fetch("/api/dawid", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth || "" },
      body: JSON.stringify({ lesson: { fixes, notes: notes || "", prev: prev || null, now: now || null } }) });
  } catch (e) { throw new Error("Нет связи с сервером Dawid"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.lesson) throw new Error(j.message || `Сервер Dawid: HTTP ${r.status}`);
  return j.lesson;
}

// ✔ v6: сверка расстановки с клиентом. build(params) → calc (buildDawidCalc с ctx CRM), ctx нужен для описания словами.
// Сходится → как есть. Не сходится → Dawid даёт исправленное чтение, кухня собирается заново и сверяется ещё раз.
// Не сошлось и после этого (или исправить нечем) — флаг «сверка» и hold: сам такой просчёт никуда не уходит.
async function checkOnce({ lead, auth, params, calc, ctx, files }) {
  const r = await fetch("/api/dawid", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth || "" },
    body: JSON.stringify({ lead: { notes: lead.notes || "", source: lead.source || "", clientLang: lead.clientLang || "" }, files,
      check: { prev: Object.fromEntries(Object.entries(params || {}).filter(([k]) => !k.startsWith("_"))), layout: describeCalc(calc, ctx) } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.check) throw new Error(j.message || `сверка: HTTP ${r.status}`);
  return j.check;
}
export async function dawidBuild({ lead, leadFileUrl, auth, params, build, ctx, onStep }) {
  let c = build(params);
  if (!params || params._check) {   // уже сверяли это чтение — повторяем пометки
    const ck = params && params._check;
    if (ck && !ck.ok && ck.problems && ck.problems.length) { c.dawid.flags.unshift("Сверка с клиентом: " + ck.problems.join("; ")); c.dawid.hold = true; }
    return c;
  }
  const key = params._key || readKey(lead);
  const rd = params._reads;
  if (rd && rd.second && !rd.agree) { c.dawid.flags.unshift("Два чтения чертежа разошлись: " + rd.diff.join("; ") + " — взято второе (крупное); подтвердить у клиента"); c.dawid.unsure = true; }
  else if (rd && rd.second) c.dawid.log.unshift("Чертёж прочитан дважды (второй раз — крупно, на максимуме): чтения совпали");
  else if (rd && rd.why) c.dawid.log.unshift("Второе чтение чертежа не получилось: " + rd.why);
  try {
    let files = FILES.get(key);
    if (!files) { onStep && onStep("Dawid сверяет кухню с клиентом — собираю файлы"); files = (await collectFiles(lead, leadFileUrl)).files; FILES.set(key, files); }
    onStep && onStep("Dawid сверяет расстановку с тем, что хотел клиент");
    const r1 = await checkOnce({ lead, auth, params, calc: c, ctx, files });
    if (r1.ok) { params._check = { ok: true }; c.dawid.log.unshift("Сверка с клиентом: расстановка совпадает с тем, что клиент сказал и показал"); return c; }
    if (!r1.fix) {
      params._check = { ok: false, problems: r1.problems };
      c.dawid.flags.unshift("Сверка с клиентом: " + r1.problems.join("; ")); c.dawid.hold = true; return c;
    }
    onStep && onStep("Dawid переставляет кухню по сверке");
    const fixed = { ...r1.fix, _key: key, _rv: READ_V };
    const c2 = build(fixed);
    if (rd && rd.second && !rd.agree) { c2.dawid.flags.unshift("Два чтения чертежа разошлись: " + rd.diff.join("; ")); c2.dawid.unsure = true; }
    const r2 = await checkOnce({ lead, auth, params: fixed, calc: c2, ctx, files });
    c2.dawid.log.unshift(`Сверка с клиентом: первая расстановка не совпала (${r1.problems.join("; ")}) — переставлено`);
    if (r2.ok) fixed._check = { ok: true, fixed: r1.problems };
    else { fixed._check = { ok: false, problems: r2.problems, fixed: r1.problems }; c2.dawid.flags.unshift("Сверка с клиентом (после исправления): " + r2.problems.join("; ")); c2.dawid.hold = true; }
    READS.set(key, fixed);
    return c2;
  } catch (e) {
    c.dawid.flags.push("Сверка с клиентом не выполнена (" + String(e.message || e).slice(0, 80) + ") — проверить вручную");
    return c;
  }
}


// ── v6.2: второе, независимое чтение чертежа ─────────────────────────────────
// Первое чтение нашло проект/набросок/план с размерами → читаем их ещё раз: целиком + увеличенные куски, на максимальном усилии.
// Сравниваем с первым: форма, сторона угла, тип сторон, длины (±10 см). Берём второе (оно внимательнее);
// разошлись — помечаем _reads.agree=false: Dawid отметит «проверить» и попросит клиента подтвердить кухню одним сообщением.
const PLAN_KINDS = ["designer_project", "client_sketch", "developer_plan"];
function readsDiff(a, b) {
  const d = [];
  if (a.shape !== b.shape) d.push(`форма ${a.shape} / ${b.shape}`);
  if (a.shape === "L" && b.shape === "L" && (a.corner_side || "right") !== (b.corner_side || "right")) d.push(`угол ${a.corner_side || "right"} / ${b.corner_side || "right"}`);
  const wa = a.walls || [], wb = b.walls || [];
  if (wa.length !== wb.length) d.push(`стен ${wa.length} / ${wb.length}`);
  else wa.forEach((w, i) => {
    const x = Number(w.len_cm) || 0, y = Number(wb[i].len_cm) || 0;
    if (Math.abs(x - y) > 10) d.push(`стена ${i + 1}: ${Math.round(x)} / ${Math.round(y)} см`);
    if ((w.kind || "wall") !== (wb[i].kind || "wall")) d.push(`стена ${i + 1}: ${w.kind || "wall"} / ${wb[i].kind || "wall"}`);
  });
  if (a.oven !== b.oven) d.push(`духовка ${a.oven} / ${b.oven}`);
  if (a.fridge !== b.fridge) d.push(`холодильник ${a.fridge} / ${b.fridge}`);
  return d;
}
async function planReread({ lead, auth, term, files, first, onStep }) {
  const idx = (first.files_read || []).filter(f => f && PLAN_KINDS.includes(f.kind) && f.used_for_dims !== false).map(f => Number(f.file) - 1);
  const plans = [...new Set(idx)].map(i => files[i]).filter(Boolean).slice(0, 2);
  if (!plans.length) return null;
  onStep && onStep("Dawid перечитывает чертёж крупно");
  const send = []; let total = 0;
  for (const f of plans) {
    if (f.type === "application/pdf") { if (total + f.data.length <= MAX_TOTAL) { send.push({ name: f.name, type: f.type, data: f.data }); total += f.data.length; } continue; }
    send.push({ name: `${f.name} — целиком`, type: f.type, data: f.data }); total += f.data.length;
    for (const t of (f._blob ? await tileImage(f._blob) : [])) {
      const data = await toB64(t.blob); if (total + data.length > MAX_TOTAL) break;
      send.push({ name: `${f.name} — увеличенный кусок: ${t.part}`, type: "image/jpeg", data }); total += data.length;
    }
  }
  // остальные файлы (фото комнаты, «хочу так») — тоже, пока влезают: состав кухни берётся и с них
  for (const f of files) {
    if (plans.includes(f) || total + f.data.length > MAX_TOTAL) continue;
    send.push({ name: f.name, type: f.type, data: f.data }); total += f.data.length;
  }
  const r = await fetch("/api/dawid", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth || "" },
    body: JSON.stringify({ lead: { notes: lead.notes || "", source: lead.source || "", clientLang: lead.clientLang || "", term: term || "" }, files: send, pass: "plan" }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.params) throw new Error(j.message || `второе чтение: HTTP ${r.status}`);
  const p2 = j.params, diff = readsDiff(first, p2);
  // файлы второго чтения — куски; список файлов и их типы оставляем из первого чтения
  p2.files_read = first.files_read;
  p2._reads = { second: true, agree: !diff.length, diff, model: j.model || null };
  return p2;
}
