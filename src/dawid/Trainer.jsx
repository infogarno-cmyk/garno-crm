// ─── 🎓 Тренажёр просчёта Dawid ─────────────────────────────────────────────
// Учебная кухня без лида: фото/план/описание → Dawid считает как в лиде → правка словами →
// Dawid предлагает общее правило (принять → «✍️ Правки Dawid», действует на все кухни) →
// «Экзамен» пересчитывает все кухни с правильной ценой и копит историю точности.
// Всё, что знает CRM (хранилище, база, расчёт, окна), приходит пропом deps из App.jsx (DwTrainTab).
import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { TRAIN_ROW, trainNorm, newCase, priceNum, calcTotal, stripCalc, diffPct, diffLevel, examStats, examCases,
  lastExamRes, addExam, crmTarget, slimCalc, slimParams, examReport, calcGroups, upsertCase, patchCase, removeCase, addProposal, setProposal, pseudoLead, examCost, tid, crmCandidates, caseFromLead,
  SHAPES, formOf, formNorm, formSame, formOk, calcParams } from "./trainer-core.js";

const LVL = { ok: "#4ade80", warn: "#f6c453", bad: "#f87171", none: "#94a3b8" };
const SRC = { manager: ["просчёт менеджера", "wycena handlowca"], sale: ["реальная продажа", "sprzedaż"], other: ["другое", "inne"] };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fileOk = f => /^image\//i.test(f.type || "") || /pdf/i.test(f.type || "") || /\.(jpe?g|png|webp|gif|pdf)$/i.test(f.name || "");
const isImgF = f => /^image\//i.test(f.type || "") || /\.(jpe?g|png|webp|gif)$/i.test(f.name || "");
const when = (ms, pl) => ms ? new Date(ms).toLocaleString(pl ? "pl-PL" : "ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const pct = d => d == null ? "—" : (d > 0 ? "+" : "") + d + "%";
const srcName = (k, L) => { const v = SRC[k] || SRC.other; return L(v[0], v[1]); };
// ⌘V / Ctrl+V: картинки и PDF из буфера (скриншот, «копировать изображение»). У вставленного скриншота имя «image.png» — даём своё.
function clipFiles(e) {
  const d = e.clipboardData; if (!d) return [];
  let fs = [...(d.files || [])];
  if (!fs.length) fs = [...(d.items || [])].filter(i => i.kind === "file").map(i => i.getAsFile()).filter(Boolean);
  return fs.filter(fileOk).map((f, i) => !f.name || /^image\.(png|jpe?g|gif|webp)$/i.test(f.name)
    ? new File([f], `vstavka_${Date.now()}_${i + 1}.${((f.type || "image/png").split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type || "image/png" }) : f);
}
// пока форма на экране — вставка файла из буфера в любом месте страницы; вставка текста в поля работает как обычно
function usePaste(onFiles) {
  const ref = useRef(onFiles); ref.current = onFiles;
  useEffect(() => {
    const h = e => { const fs = clipFiles(e); if (!fs.length) return; e.preventDefault(); ref.current && ref.current(fs); };
    window.addEventListener("paste", h); return () => window.removeEventListener("paste", h);
  }, []);
}

function ui(T) {
  return {
    box: { background: T.card, border: `1px solid ${T.border}`, borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 8 },
    lbl: { fontSize: 9.5, letterSpacing: ".16em", textTransform: "uppercase", color: T.muted },
    inp: { width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,.04)", border: `1px solid ${T.border}`, borderRadius: 10, padding: "8px 10px", color: T.text, fontSize: 13, fontFamily: "inherit" },
    chip: on => ({ background: "transparent", border: `1px solid ${on ? T.accent : T.border}`, color: on ? T.accent : T.text, borderRadius: 10, padding: "5px 10px", fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }),
    btn: (main, dis) => ({ background: main ? T.accent : "transparent", color: main ? "#00132f" : T.text, border: main ? "none" : `1px solid ${T.border}`,
      borderRadius: 10, padding: "8px 14px", fontWeight: 800, fontSize: 12.5, cursor: dis ? "default" : "pointer", opacity: dis ? .5 : 1, whiteSpace: "nowrap" }),
  };
}

function Badge({ d }) {
  const c = LVL[diffLevel(d)];
  return <span style={{ fontSize: 11.5, fontWeight: 800, color: c, background: c + "22", border: `1px solid ${c}66`, borderRadius: 8, padding: "2px 7px", whiteSpace: "nowrap" }}>{pct(d)}</span>;
}

export default function DawidTrainer({ deps }) {
  const { T, pl } = deps; const L = (ru, p) => (pl ? p : ru); const S = ui(T);
  const [data, setData] = useState(null); const [err, setErr] = useState("");
  const [sel, setSel] = useState(null); const [auto, setAuto] = useState(null); const [exam, setExam] = useState(false);
  const load = async () => {
    try { const r = await deps.rowRead(TRAIN_ROW); setData(trainNorm(r.data)); setErr(""); }
    catch (e) {
      setErr(e.code === "ROW_BUSY" ? L("Строка 12 в базе занята другими данными — тренажёр её не трогает. Нужен разработчик.", "Wiersz 12 w bazie zajęty innymi danymi — trener go nie rusza. Potrzebny programista.")
        : L("Тренажёр не загрузился: ", "Trener się nie wczytał: ") + (e.message || e));
    }
  };
  useEffect(() => { load(); }, []);
  // CAS: перечитать → применить fn → записать, если строку никто не поменял; иначе ещё раз
  const commit = async fn => {
    for (let i = 0; i < 6; i++) {
      const r = await deps.rowRead(TRAIN_ROW); const next = fn(trainNorm(r.data));
      if (await deps.rowWrite(TRAIN_ROW, next, r.ver)) { setData(next); return next; }
      await sleep(150 + Math.random() * 300);
    }
    throw new Error(L("База занята — попробуйте ещё раз", "Baza zajęta — spróbuj ponownie"));
  };
  if (err) return <div style={{ padding: 24, color: T.red || LVL.bad, fontSize: 13 }}>{err}</div>;
  if (!data) return <div style={{ padding: 24, color: T.muted, fontSize: 13 }}>⏳ {L("загружаю тренажёр…", "wczytuję trenera…")}</div>;
  const cur = data.cases.find(c => c.id === sel) || null; const last = data.exams[0];
  return (
    <div style={{ display: "flex", gap: 14, padding: "14px 18px", alignItems: "flex-start", boxSizing: "border-box" }}>
      <div style={{ width: 330, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10, position: "sticky", top: 0 }}>
        <div style={{ ...S.box, borderColor: "rgba(227,184,96,.45)" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: T.text }}>🎓 {L("Тренажёр просчёта", "Trener wyceny")}</div>
          <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.45 }}>{L("Скинь кухню — Dawid посчитает как в лиде. Поправь словами и впиши правильную цену — так он учится.", "Wrzuć kuchnię — Dawid policzy jak w leadzie. Popraw słowami i wpisz właściwą cenę — tak się uczy.")}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setSel("new")} style={{ ...S.btn(true), flex: 1 }}>＋ {L("Новая кухня", "Nowa kuchnia")}</button>
            <button onClick={() => setExam(true)} style={S.btn(false)}>▶ {L("Экзамен", "Egzamin")}</button>
          </div>
          {deps.leads ? <button onClick={() => setSel("crm")} style={{ ...S.btn(false), width: "100%" }}>📥 {L("Взять кухни из CRM", "Weź kuchnie z CRM")}</button> : null}
          {last ? <div style={{ fontSize: 11.5, color: T.muted }}>{L("Последний экзамен", "Ostatni egzamin")} {when(last.at, pl)}: <b style={{ color: T.text }}>{last.in10}/{last.done}</b> {L("в ±10%", "w ±10%")}{last.medAbs != null ? ` · ${L("медиана", "mediana")} ${last.medAbs}%` : ""}</div> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: "62vh", overflowY: "auto" }}>
          {!data.cases.length && <div style={{ fontSize: 12, color: T.muted, padding: 8 }}>{L("Пока нет учебных кухонь.", "Brak kuchni treningowych.")}</div>}
          {data.cases.map(c => {
            const tt = calcTotal(c.calc), tg = c.target && c.target.price, d = diffPct(tt, tg);
            return <div key={c.id} onClick={() => setSel(c.id)} style={{ ...S.box, padding: "9px 11px", gap: 3, cursor: "pointer", borderColor: sel === c.id ? T.accent : T.border }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.text, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</div>
                {d != null ? <Badge d={d} /> : null}
              </div>
              <div style={{ fontSize: 11, color: T.muted }}>Dawid {tt ? deps.fmtM(tt) : "—"} · {L("правильно", "właściwie")} {tg ? deps.fmtM(tg) : "—"}</div>
            </div>;
          })}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        {sel === "crm" ? <CrmImport deps={deps} S={S} L={L} data={data} commit={commit} onDone={ids => { setSel(null); setExam(ids && ids.length ? { only: ids } : true); }} onCancel={() => setSel(null)} />
          : sel === "new" ? <NewCase deps={deps} S={S} L={L} commit={commit} onCreated={id => { setAuto(id); setSel(id); }} onCancel={() => setSel(null)} />
          : cur ? <CaseView key={cur.id} c={cur} deps={deps} S={S} L={L} commit={commit} autoRun={auto === cur.id} onAutoDone={() => setAuto(null)} onDeleted={() => setSel(null)} />
          : <div style={{ ...S.box, color: T.muted, fontSize: 13, lineHeight: 1.6 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: T.text }}>{L("Как это работает", "Jak to działa")}</div>
              <div>1. {L("«＋ Новая кухня» — фото, план или PDF, и, если есть, что написал клиент и правильная цена.", "«＋ Nowa kuchnia» — zdjęcie, plan albo PDF, a jeśli jest — co napisał klient i właściwa cena.")}</div>
              <div>2. {L("Dawid считает так же, как в настоящем лиде.", "Dawid liczy tak samo jak w prawdziwym leadzie.")}</div>
              <div>3. {L("«✍️ Что не так» — правка словами. Dawid пересчитает и предложит общее правило: примешь — оно работает на всех кухнях.", "«✍️ Co jest źle» — poprawka słowami. Dawid przeliczy i zaproponuje ogólną zasadę: przyjmiesz — działa na wszystkich kuchniach.")}</div>
              <div>4. {L("«▶ Экзамен» пересчитывает все кухни с правильной ценой и показывает, стал ли Dawid точнее.", "«▶ Egzamin» przelicza wszystkie kuchnie z właściwą ceną i pokazuje, czy Dawid jest dokładniejszy.")}</div>
            </div>}
      </div>
      {exam && <ExamPanel data={data} deps={deps} S={S} L={L} commit={commit} only={exam.only || null} onClose={() => setExam(false)} />}
    </div>
  );
}

// ── «Взять кухни из CRM»: лиды с фото клиента и просчётом менеджера → учебные кухни, правильная цена = цена менеджера ──
function CrmImport({ deps, S, L, data, commit, onDone, onCancel }) {
  const { T } = deps;
  const all = useMemo(() => crmCandidates(deps.leads, data.cases), [deps.leads, data.cases]);
  const [pick, setPick] = useState(() => new Set(all.slice(0, 15).map(x => String(x.id))));
  const [who, setWho] = useState(null);   // фильтр по менеджеру, чей просчёт
  const mgrs = useMemo(() => Object.entries(all.reduce((a, x) => { const k = x.by || "—"; a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]), [all]);
  const shown = who ? all.filter(x => (x.by || "—") === who) : all;
  const pickWho = k => { setWho(k); setPick(new Set((k ? all.filter(x => (x.by || "—") === k).slice(0, 5) : all.slice(0, 15)).map(x => String(x.id)))); };
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const tog = id => setPick(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const go = async () => {
    const chosen = all.filter(x => pick.has(String(x.id))); if (!chosen.length) return;
    setBusy(true); setErr("");
    const made = chosen.map(x => caseFromLead(x, deps.me));
    try { await commit(s => made.reduce((st, c) => upsertCase(st, c), s)); onDone(made.map(c => c.id)); }
    catch (e) { setErr(String(e.message || e)); setBusy(false); }
  };
  const td = { padding: "6px 8px", borderBottom: `1px solid ${T.border}`, fontSize: 12, color: T.text, verticalAlign: "middle" };
  return <div style={{ ...S.box, gap: 10 }}>
    <div style={{ fontSize: 15, fontWeight: 800, color: T.text }}>📥 {L("Кухни из CRM", "Kuchnie z CRM")}</div>
    <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5 }}>{L(`Лиды, где есть фото или план клиента и просчёт менеджера: ${all.length}. Отмеченные станут учебными кухнями — правильная цена = цена менеджера (цены из заметок Dawid не увидит). Потом сразу откроется экзамен: Dawid посчитает их заново, и ты увидишь разницу с менеджером по каждой.`,
      `Leady ze zdjęciem lub planem klienta i wyceną menedżera: ${all.length}. Zaznaczone staną się kuchniami treningowymi — właściwa cena = cena menedżera. Potem otworzy się egzamin.`)}</div>
    {mgrs.length > 1 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <span style={{ fontSize: 12, color: T.muted }}>{L("Чей просчёт:", "Czyja wycena:")}</span>
      {[[null, L("все", "wszyscy"), all.length], ...mgrs.map(([k, n]) => [k, k, n])].map(([k, t, n]) =>
        <button key={k || "*"} onClick={() => pickWho(k)} style={{ ...S.chip(who === k), fontSize: 12 }}>{t} · {n}</button>)}
      {pick.size > 0 && <button onClick={() => setPick(new Set())} style={{ ...S.chip(false), fontSize: 12 }}>{L("снять все", "odznacz")}</button>}
    </div>}
    {!all.length ? <div style={{ fontSize: 12.5, color: T.muted }}>{L("Подходящих лидов нет (или все уже взяты).", "Brak pasujących leadów (albo wszystkie już wzięte).")}</div>
      : <div style={{ maxHeight: "55vh", overflowY: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
        {shown.map(x => { const id = String(x.id), on = pick.has(id);
          return <tr key={id} onClick={() => tog(id)} style={{ cursor: "pointer", background: on ? "rgba(227,184,96,.08)" : "transparent" }}>
            <td style={{ ...td, width: 26 }}><input type="checkbox" readOnly checked={on} /></td>
            <td style={td}><b>{x.name || "—"}</b> <span style={{ color: T.muted }}>#{x.leadId || x.id}</span></td>
            <td style={{ ...td, color: T.muted }}>📎 {x.files}</td>
            <td style={{ ...td, whiteSpace: "nowrap" }}>{deps.fmtM(x.price)}</td>
            <td style={{ ...td, color: T.muted }}>{x.by}{x.at ? " · " + when(x.at, deps.pl) : ""}</td>
          </tr>; })}
      </tbody></table></div>}
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <button disabled={busy || !pick.size} onClick={go} style={{ ...S.btn(true), opacity: busy || !pick.size ? .55 : 1 }}>{busy ? "…" : L(`Создать ${pick.size} учебных кухонь → экзамен`, `Utwórz ${pick.size} kuchni → egzamin`)}</button>
      <button onClick={onCancel} style={S.btn(false)}>{L("Отмена", "Anuluj")}</button>
      <span style={{ fontSize: 11.5, color: T.muted }}>{L("отмечено", "zaznaczono")}: {pick.size}</span>
      {err && <span style={{ fontSize: 12, color: LVL.bad }}>{err}</span>}
    </div>
  </div>;
}

function Thumb({ f, T, url, onRemove }) {
  const [u, setU] = useState(url || null);
  useEffect(() => {
    if (url) { setU(url); return undefined; }
    if (typeof Blob !== "undefined" && f instanceof Blob && isImgF(f)) { const x = URL.createObjectURL(f); setU(x); return () => URL.revokeObjectURL(x); }
    return undefined;
  }, [f, url]);
  return <div style={{ position: "relative", width: 86, height: 86, borderRadius: 10, border: `1px solid ${T.border}`, overflow: "hidden", background: "rgba(255,255,255,.04)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, color: T.muted, textAlign: "center" }}>
    {u ? <img src={u} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ padding: 4, wordBreak: "break-all" }}>📄 {String(f.name || "").slice(0, 30)}</span>}
    {onRemove && <button onClick={e => { e.stopPropagation(); onRemove(); }} title="✕" style={{ position: "absolute", top: 3, right: 3, background: "rgba(0,0,0,.65)", color: "#fff", border: "none", borderRadius: 6, width: 20, height: 20, cursor: "pointer", fontSize: 11, lineHeight: "20px", padding: 0 }}>✕</button>}
  </div>;
}

const formName = (f, L) => !f ? "—" : ({ I: L("прямая", "prosta"), L: L("угловая Г", "narożna L"), U: L("П-образная", "U"), II: L("две линии", "dwie linie") }[f.shape] || f.shape) + (f.island ? L(" + остров", " + wyspa") : "");
function FormRow({ S, L, T, form, setForm }) {
  const f = form || {};
  const chip = on => ({ ...S.btn(false), padding: "5px 10px", fontSize: 11.5, borderColor: on ? T.accent : T.border, color: on ? T.accent : T.text });
  return <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
    <div style={{ ...S.lbl, width: "100%" }}>{L("правильная форма кухни (необязательно) — Dawid проверит, так ли он её увидел", "właściwy kształt kuchni (opcjonalnie) — Dawid sprawdzi, czy tak ją zobaczył")}</div>
    {SHAPES.map(k => <button key={k} onClick={() => setForm(f.shape === k ? null : { shape: k, island: !!f.island })} style={chip(f.shape === k)}>{formName({ shape: k }, L)}</button>)}
    <button disabled={!f.shape} onClick={() => setForm({ ...f, island: !f.island })} style={{ ...chip(!!f.island), opacity: f.shape ? 1 : .45 }}>{f.island ? "✓ " : "＋ "}{L("остров", "wyspa")}</button>
  </div>;
}
function FormBadge({ c, L, T }) {
  const got = formOf(calcParams(c.calc)), want = formNorm(c.form);
  if (!got) return null;
  const ok = want ? formSame(got, want) : null;
  return <div><div style={{ fontSize: 10.5, color: T.muted, textTransform: "uppercase", letterSpacing: ".08em" }}>{L("форма", "kształt")}</div>
    <div style={{ marginTop: 6, fontSize: 13, color: ok === false ? LVL.bad : ok ? LVL.ok : T.text }}>
      {ok === false ? "✕ " : ok ? "✓ " : ""}{L("Dawid видит:", "Dawid widzi:")} <b>{formName(got, L)}</b>{ok === false ? <> · {L("правильно:", "właściwie:")} <b>{formName(want, L)}</b></> : null}</div></div>;
}

function PriceRow({ S, L, T, price, setPrice, src, setSrc }) {
  return <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
    <div style={{ ...S.lbl, width: "100%" }}>{L("правильная цена (необязательно)", "właściwa cena (opcjonalnie)")}</div>
    <input value={price} onChange={e => setPrice(e.target.value)} inputMode="numeric" placeholder="24 500" style={{ ...S.inp, width: 150 }} />
    <span style={{ fontSize: 12, color: T.muted }}>zł · {L("откуда:", "skąd:")}</span>
    {Object.keys(SRC).map(k => <button key={k} onClick={() => setSrc(k)} style={{ ...S.btn(false), padding: "5px 10px", fontSize: 11.5, borderColor: src === k ? T.accent : T.border, color: src === k ? T.accent : T.text }}>{srcName(k, L)}</button>)}
  </div>;
}

function NewCase({ deps, S, L, commit, onCreated, onCancel }) {
  const { T } = deps;
  const [name, setName] = useState(""); const [notes, setNotes] = useState(""); const [price, setPrice] = useState(""); const [src, setSrc] = useState("manager"); const [form, setForm] = useState(null);
  const [files, setFiles] = useState([]); const [st, setSt] = useState({ busy: false, step: "", err: "" }); const inp = useRef(null);
  const add = list => setFiles(f => [...f, ...[...(list || [])].filter(fileOk)].slice(0, 6));
  usePaste(fs => { if (!st.busy) add(fs); });
  const go = async () => {
    if (st.busy) return;
    if (!files.length && !notes.trim()) { setSt({ busy: false, step: "", err: L("Добавьте фото/план или опишите кухню словами", "Dodaj zdjęcie/plan albo opisz kuchnię słowami") }); return; }
    setSt({ busy: true, step: "", err: "" });
    try {
      const up = [];
      for (let i = 0; i < files.length; i++) {
        setSt(s => ({ ...s, step: `${L("загружаю файл", "wysyłam plik")} ${i + 1}/${files.length}` }));
        up.push({ ...(await deps.upload(files[i])), at: Date.now() });
      }
      const c = newCase({ by: deps.me, name, notes, files: up, target: { price, src }, form });
      await commit(s => upsertCase(s, c));
      onCreated(c.id);
    } catch (e) { setSt({ busy: false, step: "", err: L("Не получилось: ", "Nie udało się: ") + (e.message || e) }); }
  };
  return <div style={{ ...S.box, gap: 10 }}>
    <div style={{ fontSize: 15, fontWeight: 800, color: T.text }}>＋ {L("Новая учебная кухня", "Nowa kuchnia treningowa")}</div>
    <input value={name} onChange={e => setName(e.target.value)} placeholder={L("Название (необязательно), напр. «Угловая с островом, Мокотув»", "Nazwa (opcjonalnie), np. «Narożna z wyspą, Mokotów»")} style={S.inp} />
    <div onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add(e.dataTransfer.files); }} onClick={() => inp.current && inp.current.click()}
      style={{ border: `2px dashed ${T.border}`, borderRadius: 14, padding: 18, textAlign: "center", cursor: "pointer", color: T.muted, fontSize: 12.5 }}>
      📎 {L("Перетащите сюда фото, план или PDF, нажмите, чтобы выбрать, или вставьте из буфера — ⌘V / Ctrl+V (до 6 файлов)", "Przeciągnij tu zdjęcia, plan lub PDF, kliknij, aby wybrać, albo wklej ze schowka — ⌘V / Ctrl+V (do 6 plików)")}
      <input ref={inp} type="file" multiple accept="image/*,application/pdf" style={{ display: "none" }} onChange={e => { add(e.target.files); e.target.value = ""; }} />
    </div>
    {files.length > 0 && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{files.map((f, i) => <Thumb key={i + f.name} f={f} T={T} onRemove={st.busy ? null : () => setFiles(x => x.filter((_, j) => j !== i))} />)}</div>}
    <div style={S.lbl}>{L("что написал клиент (необязательно)", "co napisał klient (opcjonalnie)")}</div>
    <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4} placeholder={L("Как в заявке или переписке: «Narożna 300 x 250, lodówka w zabudowie, piekarnik pod płytą»", "Jak w zgłoszeniu lub rozmowie: «Narożna 300 x 250, lodówka w zabudowie, piekarnik pod płytą»")} style={{ ...S.inp, resize: "vertical", lineHeight: 1.45 }} />
    <PriceRow S={S} L={L} T={T} price={price} setPrice={setPrice} src={src} setSrc={setSrc} />
    <FormRow S={S} L={L} T={T} form={form} setForm={setForm} />
    <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
      {st.busy && <span style={{ fontSize: 12, color: T.accent }}>⏳ {st.step || "…"}</span>}
      {st.err && <span style={{ fontSize: 12, color: T.red || LVL.bad }}>{st.err}</span>}
      <button onClick={onCancel} disabled={st.busy} style={{ ...S.btn(false, st.busy), marginLeft: "auto" }}>{L("Отмена", "Anuluj")}</button>
      <button onClick={go} disabled={st.busy} style={S.btn(true, st.busy)}>🤖 {L("Посчитать", "Policz")}</button>
    </div>
  </div>;
}

function Proposal({ p, S, L, T, pl, onDecide }) {
  const [ed, setEd] = useState(false); const [txt, setTxt] = useState(p.rule || ""); const [busy, setBusy] = useState(false);
  const go = async ok => { setBusy(true); try { await onDecide(ok, ed ? txt.trim() : p.rule); } finally { setBusy(false); } };
  const wrap = kids => <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
    <div style={{ fontSize: 11, color: T.muted }}>{when(p.at, pl)} · {L("правка", "poprawka")}: «{String(p.fix || "").slice(0, 160)}»</div>{kids}</div>;
  if (p.status === "error") return wrap(<div style={{ fontSize: 12.5, color: T.red || LVL.bad }}>{L("Не удалось предложить правило: ", "Nie udało się zaproponować zasady: ")}{p.error}</div>);
  if (p.status === "info") return wrap(<div style={{ fontSize: 12.5, color: T.muted }}>ℹ {L("Частный случай этой кухни — общего правила нет", "Przypadek tylko tej kuchni — bez ogólnej zasady")}{p.why ? ": " + p.why : ""}</div>);
  if (p.status === "accepted") return wrap(<div style={{ fontSize: 12.5, color: LVL.ok }}>✓ {L("Принято, работает на всех кухнях:", "Przyjęte, działa na wszystkich kuchniach:")} {p.rule}</div>);
  if (p.status === "rejected") return wrap(<div style={{ fontSize: 12.5, color: T.muted, textDecoration: "line-through" }}>✕ {p.rule}</div>);
  return wrap(<>
    <div style={{ fontSize: 13, color: T.text, background: "rgba(227,184,96,.08)", borderRadius: 10, padding: "8px 10px" }}>💡 {L("Предлагаю правило:", "Proponuję zasadę:")} {ed ? null : <b>{p.rule}</b>}</div>
    {ed && <textarea value={txt} onChange={e => setTxt(e.target.value)} rows={2} style={{ ...S.inp, resize: "vertical" }} />}
    {p.why ? <div style={{ fontSize: 11.5, color: T.muted }}>{L("Почему:", "Dlaczego:")} {p.why}</div> : null}
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button disabled={busy || (ed && !txt.trim())} onClick={() => go(true)} style={S.btn(true, busy)}>✓ {L("Принять", "Przyjmij")}</button>
      <button disabled={busy} onClick={() => { if (ed) setTxt(p.rule || ""); setEd(x => !x); }} style={S.btn(false, busy)}>✎ {ed ? L("Вернуть текст Dawid", "Przywróć tekst Dawida") : L("Изменить текст", "Zmień tekst")}</button>
      <button disabled={busy} onClick={() => go(false)} style={S.btn(false, busy)}>✕ {L("Отклонить", "Odrzuć")}</button>
    </div>
  </>);
}

function CaseView({ c, deps, S, L, commit, autoRun, onAutoDone, onDeleted }) {
  const { T, pl, fmtM } = deps;
  const [name, setName] = useState(c.name); const [notes, setNotes] = useState(c.notes || "");
  const [price, setPrice] = useState(c.target ? String(c.target.price) : ""); const [src, setSrc] = useState(c.target ? c.target.src : "manager"); const [form, setForm] = useState(formNorm(c.form));
  const [st, setSt] = useState({ busy: false, step: "", err: "", note: "" }); const [open, setOpen] = useState(false); const [urls, setUrls] = useState({});
  const addInp = useRef(null);
  const tgtNow = priceNum(price);
  const dirty = name.trim() !== c.name || notes !== (c.notes || "") || (tgtNow || null) !== (c.target ? c.target.price : null) || (!!c.target && !!tgtNow && src !== c.target.src) || JSON.stringify(formNorm(form)) !== JSON.stringify(formNorm(c.form));
  const info = () => ({ name: name.trim() || c.name, notes, target: tgtNow ? { price: tgtNow, src } : null, form: formNorm(form) });
  const fail = e => setSt(x => ({ ...x, busy: false, step: "", err: e.message || String(e) }));
  const save = () => commit(s => patchCase(s, c.id, info())).catch(fail);
  useEffect(() => {
    let alive = true;
    (c.files || []).forEach(f => { if (!isImgF(f) || urls[f.path]) return; deps.fileUrl(f.path).then(u => { if (alive) setUrls(m => ({ ...m, [f.path]: u })); }).catch(() => {}); });
    return () => { alive = false; };
  }, [c.files]);
  const run = async () => {
    if (st.busy) return;
    setSt({ busy: true, step: L("Dawid читает кухню", "Dawid czyta kuchnię"), err: "", note: "" });
    try {
      if (dirty) await commit(s => patchCase(s, c.id, info()));
      const calc = await deps.calcRun(pseudoLead({ ...c, ...info() }), x => setSt(s => ({ ...s, step: x })));
      await commit(s => patchCase(s, c.id, { calc: stripCalc(calc), calcAt: Date.now() }));
      setSt({ busy: false, step: "", err: "", note: (calc.skipped || []).length ? L("Не смог прочитать файлы: ", "Nie odczytał plików: ") + calc.skipped.join(", ") : "" });
    } catch (e) { setSt({ busy: false, step: "", err: "Dawid: " + (e.message || e), note: "" }); }
  };
  useEffect(() => { if (autoRun) { onAutoDone(); run(); } }, [autoRun]);
  const addFiles = async list => {
    const fs = [...(list || [])].filter(fileOk).slice(0, Math.max(0, 6 - (c.files || []).length)); if (!fs.length) return;
    setSt(s => ({ ...s, busy: true, step: L("загружаю файлы", "wysyłam pliki"), err: "" }));
    try {
      const up = []; for (const f of fs) up.push({ ...(await deps.upload(f)), at: Date.now() });
      await commit(s => patchCase(s, c.id, x => ({ files: [...(x.files || []), ...up].slice(0, 6) })));
      setSt({ busy: false, step: "", err: "", note: L("Файлы добавлены — нажмите «Пересчитать заново».", "Pliki dodane — kliknij «Przelicz od nowa».") });
    } catch (e) { setSt({ busy: false, step: "", err: L("Не загрузилось: ", "Nie wysłano: ") + (e.message || e), note: "" }); }
  };
  usePaste(fs => { if (!st.busy && !open) addFiles(fs); });   // окно просчёта открыто — вставка его, не наша
  const delFile = f => commit(s => patchCase(s, c.id, x => ({ files: (x.files || []).filter(y => y.path !== f.path) }))).then(() => { if (!f.ref) deps.delFile(f.path); }).catch(fail);   // фото настоящего лида не удаляем
  const delCase = async () => {
    if (!window.confirm(L(`Удалить учебную кухню «${c.name}»? Файлы тоже удалятся.`, `Usunąć kuchnię «${c.name}»? Pliki też zostaną usunięte.`))) return;
    try { await commit(s => removeCase(s, c.id)); (c.files || []).filter(f => !f.ref).forEach(f => deps.delFile(f.path)); onDeleted(); } catch (e) { fail(e); }
  };
  const putCalc = nc => { const { sketchNew, ...k } = nc || {}; const t = deps.totals(k);
    return commit(s => patchCase(s, c.id, { calc: stripCalc({ ...k, total: t.total, totalDisc: t.totalDisc, disc: t.disc }), calcAt: Date.now() })).catch(fail); };
  const onProposal = p => commit(s => addProposal(s, c.id, p)).catch(fail);
  const decide = async (p, ok, text) => {
    try {
      if (ok) {
        const id = await deps.ruleAdd(text, { by: deps.me, from: "тренажёр", caseId: c.id });
        await commit(s => setProposal(s, c.id, p.id, { status: "accepted", rule: text, ruleId: id, decidedAt: Date.now(), decidedBy: deps.me }));
      } else await commit(s => setProposal(s, c.id, p.id, { status: "rejected", decidedAt: Date.now(), decidedBy: deps.me }));
    } catch (e) { fail(e); }
  };
  const tot = c.calc ? deps.totals(c.calc) : null;
  const total = calcTotal(c.calc), tgt = c.target && c.target.price, d = diffPct(total, tgt);
  const lead = pseudoLead(c);
  return <>
    <div style={{ ...S.box, gap: 10 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input value={name} onChange={e => setName(e.target.value)} style={{ ...S.inp, fontSize: 15, fontWeight: 800, flex: 1 }} />
        <span style={{ fontSize: 11, color: T.muted, whiteSpace: "nowrap" }}>{when(c.at, pl)} · {c.by}</span>
        <button onClick={delCase} disabled={st.busy} title={L("Удалить кухню", "Usuń kuchnię")} style={S.btn(false, st.busy)}>🗑</button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(c.files || []).map(f => <Thumb key={f.path} f={f} T={T} url={urls[f.path]} onRemove={st.busy ? null : () => delFile(f)} />)}
        {(c.files || []).length < 6 && <div onClick={() => addInp.current && addInp.current.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
          title={L("Выбрать файл, перетащить или вставить ⌘V / Ctrl+V", "Wybierz plik, przeciągnij albo wklej ⌘V / Ctrl+V")}
          style={{ width: 86, height: 86, borderRadius: 10, border: `2px dashed ${T.border}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, color: T.muted, fontSize: 11, cursor: "pointer", textAlign: "center" }}>＋ {L("файл", "plik")}<span style={{ fontSize: 9.5 }}>⌘V / Ctrl+V</span></div>}
        <input ref={addInp} type="file" multiple accept="image/*,application/pdf" style={{ display: "none" }} onChange={e => { addFiles(e.target.files); e.target.value = ""; }} />
      </div>
      <div style={S.lbl}>{L("что написал клиент", "co napisał klient")}</div>
      <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} style={{ ...S.inp, resize: "vertical", lineHeight: 1.45 }} />
      <PriceRow S={S} L={L} T={T} price={price} setPrice={setPrice} src={src} setSrc={setSrc} />
      <FormRow S={S} L={L} T={T} form={form} setForm={setForm} />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {st.busy && <span style={{ fontSize: 12, color: T.accent }}>⏳ {st.step || "…"}</span>}
        {st.err && <span style={{ fontSize: 12, color: T.red || LVL.bad }}>{st.err}</span>}
        {!st.busy && st.note && <span style={{ fontSize: 12, color: T.muted }}>{st.note}</span>}
        <span style={{ marginLeft: "auto" }} />
        {dirty && !st.busy && <button onClick={save} style={S.btn(false)}>💾 {L("Сохранить", "Zapisz")}</button>}
        <button onClick={run} disabled={st.busy} style={S.btn(true, st.busy)}>{c.calc ? "🔄 " + L("Пересчитать заново", "Przelicz od nowa") : "🤖 " + L("Посчитать", "Policz")}</button>
      </div>
    </div>
    {c.calc && <div style={{ ...S.box, borderColor: "rgba(227,184,96,.45)" }}>
      <div style={{ display: "flex", gap: 18, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div><div style={S.lbl}>Dawid</div><div style={{ fontSize: 22, fontWeight: 800, color: "#f6e0aa" }}>{total ? fmtM(total) : "—"}</div></div>
        <div><div style={S.lbl}>{L("правильная цена", "właściwa cena")}</div><div style={{ fontSize: 22, fontWeight: 800, color: T.text }}>{tgt ? fmtM(tgt) : "—"}</div>
          {c.target ? <div style={{ fontSize: 10.5, color: T.muted }}>{srcName(c.target.src, L)}</div> : null}</div>
        <FormBadge c={{ ...c, form: formNorm(form) }} L={L} T={T} />
        <div><div style={S.lbl}>{L("разница", "różnica")}</div><div style={{ marginTop: 6 }}>{d != null ? <Badge d={d} /> : <span style={{ fontSize: 12, color: T.muted }}>{L("впишите правильную цену", "wpisz właściwą cenę")}</span>}</div></div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 11, color: T.muted }}>{when(c.calcAt, pl)}</span>
          <button onClick={() => setOpen(true)} style={S.btn(false)}>📐 {L("Открыть просчёт", "Otwórz wycenę")}</button>
        </div>
      </div>
      {c.calc.dawid && c.calc.dawid.hold ? <div style={{ fontSize: 12, color: LVL.warn }}>⚠ {L("Сверка не сошлась: Dawid не уверен в кухне — в лиде такой просчёт клиенту не ушёл бы.", "Weryfikacja się nie zgadza: Dawid nie jest pewien kuchni — w leadzie taka wycena nie poszłaby do klienta.")}</div> : null}
    </div>}
    {c.calc && c.calc.dawid ? deps.renderFix({ c: c.calc, lead, tot, onDone: putCalc, onProposal }) : null}
    {(c.proposals || []).length > 0 && <div style={S.box}>
      <div style={S.lbl}>{L("правила, которые предложил dawid", "zasady zaproponowane przez dawida")}</div>
      {c.proposals.map(p => <Proposal key={p.id} p={p} S={S} L={L} T={T} pl={pl} onDecide={(ok, text) => decide(p, ok, text)} />)}
    </div>}
    {c.calc && c.calc.dawid ? <div style={{ minHeight: 420, display: "flex" }}>{deps.renderTab({ c: c.calc, tot })}</div> : null}
    {open && c.calc ? deps.renderCalc({ lead, calc: c.calc, onSave: nc => { putCalc(nc); setOpen(false); }, onClose: () => setOpen(false) }) : null}
  </>;
}

const ZONE_RU = { low: "низ", tall: "пенал", top: "верх" };
function Compare({ k, deps, L }) {
  const { T, fmtM } = deps;
  const X = { extras: deps.extrasList || [], exSum: deps.exSum || (() => 0), nsPrice: deps.nsPrice || (() => 0) };
  const side = sc => { const G = calcGroups(sc, X); if (G && deps.totals) { const t = deps.totals(sc); G.g.ex = t.ex; G.g.cus = t.cus; G.g.ns = t.ns; } return G; };
  const M = side(k.manager), D = side(k.dawid);
  const cell = { padding: "3px 8px", fontSize: 12.5, color: T.text, borderTop: `1px solid ${T.border}` };
  const money = v => v ? fmtM(v) : "—";
  const rows = [["Низ", "low"], ["Пеналы", "tall"], ["Верх", "top"], ["Доп. позиции", "ex"], ["Свои строки (столешница, техника…)", "cus"], ["Нестандарт", "ns"]];
  const vExtra = v => v && typeof v === "object" ? (v.qty != null && v.qty !== "" ? `${v.qty} ×` : "") : v === true ? "" : String(v ?? "");
  const list = (G, title) => <div style={{ flex: 1, minWidth: 260, display: "flex", flexDirection: "column", gap: 2 }}>
    <div style={{ fontSize: 12, fontWeight: 700, color: T.muted, marginBottom: 2 }}>{title}</div>
    {!G ? <div style={{ fontSize: 12, color: T.muted }}>—</div> : <>
      {G.items.map((x, i) => <div key={"i" + i} style={{ fontSize: 12, color: T.text }}>{x.code} <span style={{ color: T.muted }}>({ZONE_RU[x.zone] || x.zone})</span>{x.qty > 1 ? ` ×${x.qty}` : ""} — {fmtM(x.sum)}</div>)}
      {G.extras.map((x, i) => <div key={"e" + i} style={{ fontSize: 12, color: T.text }}>➕ {x.name} {vExtra(x.v)} — {fmtM(x.sum)}</div>)}
      {G.custom.map((x, i) => <div key={"c" + i} style={{ fontSize: 12, color: "#93c5fd" }}>✎ {x.name || "строка"} — {fmtM(x.sum)}</div>)}
      {G.nonstd.map((x, i) => <div key={"n" + i} style={{ fontSize: 12, color: T.text }}>◻ {x.name} — {fmtM(x.sum)}</div>)}
      {G.disc ? <div style={{ fontSize: 12, color: LVL.warn }}>скидка {G.disc}%</div> : null}
    </>}
  </div>;
  const big = (a, b) => Math.abs((a || 0) - (b || 0)) >= 1000;
  const R = k.read || {};
  return <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "8px 4px 12px" }}>
    {!k.manager && <div style={{ fontSize: 12.5, color: LVL.warn }}>Просчёт менеджера в CRM не найден.</div>}
    {!k.dawid && <div style={{ fontSize: 12.5, color: LVL.warn }}>Состав просчёта Dawid не сохранён — запустите экзамен заново.</div>}
    <table style={{ borderCollapse: "collapse", maxWidth: 620 }}>
      <thead><tr><th style={{ ...cell, color: T.muted, textAlign: "left" }}>Группа</th><th style={{ ...cell, color: T.muted, textAlign: "right" }}>Менеджер</th><th style={{ ...cell, color: T.muted, textAlign: "right" }}>Dawid</th><th style={{ ...cell, color: T.muted, textAlign: "right" }}>Разница</th></tr></thead>
      <tbody>{rows.map(([n, key]) => { const a = M && M.g[key], b = D && D.g[key]; return <tr key={key}>
        <td style={cell}>{n}</td><td style={{ ...cell, textAlign: "right" }}>{money(a)}</td><td style={{ ...cell, textAlign: "right" }}>{money(b)}</td>
        <td style={{ ...cell, textAlign: "right", fontWeight: big(a, b) ? 700 : 400, color: big(a, b) ? ((b || 0) < (a || 0) ? LVL.bad : LVL.warn) : T.muted }}>{M && D ? ((b || 0) - (a || 0) > 0 ? "+" : "") + fmtM((b || 0) - (a || 0)) : "—"}</td></tr>; })}
        <tr><td style={{ ...cell, fontWeight: 700 }}>Итог</td><td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{money(k.target)}</td><td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{money(k.dawidTotal)}</td><td style={{ ...cell, textAlign: "right" }}>{k.diff != null ? <Badge d={k.diff} /> : "—"}</td></tr>
      </tbody>
    </table>
    <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
      {list(M, `Менеджер${k.manager ? ` · ${k.manager.by || ""} · ${k.manager.name || ""}` : ""}`)}
      {list(D, "Dawid")}
    </div>
    {k.read && <div style={{ fontSize: 12, color: T.text, lineHeight: 1.5 }}>
      <b>Как прочитал Dawid:</b> {R.shape || "—"}{(R.walls || []).length ? " · стены " + R.walls.map(w => Math.round(w.len || 0) + (w.kind && w.kind !== "wall" ? ` (${w.kind})` : "")).join(" × ") : ""}{R.island ? " · остров" : ""}
      {(R.upgrades || []).length ? <div style={{ color: LVL.warn }}>Вариант 2 (в итог не входит): {R.upgrades.map(u => `${u.name} +${fmtM(u.plus)}`).join(" · ")}</div> : null}
      {(R.assumptions || []).length ? <div style={{ color: T.muted }}>Допущения: {R.assumptions.slice(0, 6).join(" · ")}</div> : null}
    </div>}
    {k.managerCalcs && k.managerCalcs.length > 1 && <div style={{ fontSize: 12, color: T.muted }}>Все просчёты менеджеров в лиде: {k.managerCalcs.map(x => `${x.name || "без названия"} (${x.by || "—"}) ${x.total ? fmtM(x.total) : "—"}`).join(" · ")}</div>}
    {k.notes && <div style={{ fontSize: 12, color: T.muted, whiteSpace: "pre-wrap" }}>Заметки: {k.notes.slice(0, 400)}</div>}
  </div>;
}
function saveReport(rep) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(rep, null, 1)], { type: "application/json" }));
  a.download = `dawid-razbor-${new Date(rep.at || Date.now()).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function ExamPanel({ data, deps, S, L, commit, onClose, only }) {
  const { T, pl, fmtM } = deps;
  const [cases] = useState(() => examCases(data).filter(c => !only || only.includes(c.id)));   // only — только что взятые из CRM
  const [prev] = useState(() => lastExamRes(data));
  const [st, setSt] = useState({ stage: "ask", i: 0, cur: "", step: "", res: [], ex: null, err: "" });
  const stop = useRef(false);
  const [openK, setOpenK] = useState(null);
  const rep = useMemo(() => st.stage === "done" && st.ex ? examReport(data, st.ex, deps.leads) : null, [st.stage, st.ex, data, deps.leads]);
  const repK = id => { if (!rep) return null; const i = st.res.findIndex(r => r.id === id); return i >= 0 ? rep.kitchens[i] : null; };
  const lastEx = data.exams[0];
  const prevOf = st.view ? Object.fromEntries(((data.exams[1] || {}).res || []).map(r => [r.id, r])) : prev;
  const go = async () => {
    stop.current = false; const res = [];
    setSt({ stage: "run", i: 0, cur: "", step: "", res: [], ex: null, err: "" });
    for (let i = 0; i < cases.length; i++) {
      if (stop.current) break;
      const c = cases[i];
      setSt(s => ({ ...s, i, cur: c.name, step: "" }));
      try {
        const calc = await deps.calcRun(pseudoLead(c), x => setSt(s => ({ ...s, step: x })));
        const total = calcTotal(calc), tg = crmTarget(c, deps.leads), f = formOf(calcParams(calc));
        res.push({ id: c.id, name: c.name, total, target: tg, diff: diffPct(total, tg), form: f, want: formNorm(c.form), formOk: formOk(calcParams(calc), c.form), calc: slimCalc(calc), read: slimParams(calc) });
      } catch (e) { res.push({ id: c.id, name: c.name, total: null, target: crmTarget(c, deps.leads), diff: null, want: formNorm(c.form), formOk: formNorm(c.form) ? false : null, err: String(e.message || e).slice(0, 140) }); }
      setSt(s => ({ ...s, res: [...res] }));
    }
    const ex = { id: tid(), at: Date.now(), by: deps.me, stopped: stop.current, ...examStats(res), res };
    let err = "";
    try { await commit(s => { let n = addExam(s, ex);
      for (const r of res) { const c = n.cases.find(x => x.id === r.id);   // правильная цена из CRM — в карточку кухни
        if (c && c.fromLead && c.target && c.target.src === "manager" && r.target && r.target !== c.target.price) n = patchCase(n, c.id, { target: { ...c.target, price: r.target } }); }
      return n; }); } catch (e) { err = L("Результат не сохранился: ", "Wynik się nie zapisał: ") + (e.message || e); }
    setSt(s => ({ ...s, stage: "done", ex, err }));
  };
  const running = st.stage === "run";
  const trend = r => {
    const p = prevOf[r.id]; if (!p || p.diff == null || r.diff == null) return null;
    const a = Math.abs(r.diff), b = Math.abs(p.diff);
    return a < b - 0.05 ? <span style={{ color: LVL.ok }}>▲ {L("ближе", "bliżej")}</span> : a > b + 0.05 ? <span style={{ color: LVL.bad }}>▼ {L("дальше", "dalej")}</span> : <span style={{ color: T.muted }}>= {L("так же", "tak samo")}</span>;
  };
  const th = { textAlign: "left", fontWeight: 600, color: T.muted, fontSize: 11, padding: "4px 6px" }, td = { padding: "5px 6px", borderTop: `1px solid ${T.border}`, fontSize: 12.5, color: T.text };
  const hist = data.exams.length ? <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
    <div style={S.lbl}>{L("история экзаменов", "historia egzaminów")}</div>
    {data.exams.slice(0, 12).map(e => <div key={e.id} style={{ fontSize: 12, color: T.text, display: "flex", gap: 10, flexWrap: "wrap" }}>
      <span style={{ color: T.muted, width: 92 }}>{when(e.at, pl)}</span>
      <span><b>{e.in10}/{e.done}</b> {L("в ±10%", "w ±10%")}</span><span>{e.in20}/{e.done} {L("в ±20%", "w ±20%")}</span>
      <span style={{ color: T.muted }}>{L("медиана", "mediana")} {e.medAbs != null ? e.medAbs + "%" : "—"}</span>
      {e.formN ? <span>{L("форма", "kształt")} <b>{e.formOk}/{e.formN}</b></span> : null}
      {e.stopped ? <span style={{ color: LVL.warn }}>{L("остановлен", "zatrzymany")}</span> : null}
    </div>)}
  </div> : null;
  return <div onClick={() => { if (!running) onClose(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
    <div onClick={e => e.stopPropagation()} style={{ ...S.box, background: T.surface, width: "min(880px, 96vw)", maxHeight: "88vh", overflowY: "auto", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ fontSize: 16, fontWeight: 800, color: T.text }}>▶ {L("Экзамен Dawid", "Egzamin Dawida")}</div>
        {!running && <button onClick={onClose} style={{ ...S.btn(false), marginLeft: "auto" }}>{L("Закрыть", "Zamknij")}</button>}
      </div>
      {st.stage === "ask" && (cases.length
        ? <><div style={{ fontSize: 13, color: T.text, lineHeight: 1.55 }}>{L(`Пересчитаю заново ${cases.length} кух. с правильной ценой или формой — свежее чтение по текущим правилам. Займёт примерно ${cases.length}–${cases.length * 2} мин и ≈ $${examCost(cases.length)}.`, `Przeliczę od nowa ${cases.length} kuch. z właściwą ceną lub kształtem — świeże czytanie wg obecnych zasad. Potrwa ok. ${cases.length}–${cases.length * 2} min i ≈ $${examCost(cases.length)}.`)}</div>
          <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5 }}>{L("Каждая кухня читается заново и без правок, которые давали именно к ней: так видно, научился ли Dawid сам — через принятые правила. Поэтому цифра экзамена может отличаться от цифры в кухне после правок.", "Każda kuchnia jest czytana od nowa i bez poprawek dawanych właśnie do niej: tak widać, czy Dawid nauczył się sam — przez przyjęte zasady. Dlatego wynik egzaminu może różnić się od wyniku kuchni po poprawkach.")}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button onClick={go} style={S.btn(true)}>▶ {L("Начать экзамен", "Rozpocznij egzamin")}</button>
            {lastEx && (lastEx.res || []).length > 0 && <button onClick={() => setSt({ stage: "done", i: 0, cur: "", step: "", res: lastEx.res, ex: lastEx, err: "", view: true })} style={S.btn(false)}>📊 {L("Последний экзамен: сравнить с менеджерами", "Ostatni egzamin: porównaj z handlowcami")}</button>}</div></>
        : <div style={{ fontSize: 13, color: T.muted }}>{L("Нет кухонь с правильной ценой или формой — отметьте их в учебных кухнях, и экзамен сможет их проверить.", "Brak kuchni z właściwą ceną — wpisz cenę w kuchniach treningowych.")}</div>)}
      {running && <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ fontSize: 13, color: T.text }}>{L("Кухня", "Kuchnia")} {st.i + 1} {L("из", "z")} {cases.length}: <b>{st.cur}</b> <span style={{ color: T.muted }}>· {st.step || "…"}</span></div>
        <div style={{ height: 6, borderRadius: 4, background: "rgba(255,255,255,.08)" }}><div style={{ height: 6, borderRadius: 4, background: T.accent, width: `${Math.round(st.res.length / cases.length * 100)}%` }} /></div>
        <div><button onClick={() => { stop.current = true; setSt(s => ({ ...s, step: L("остановлю после этой кухни", "zatrzymam po tej kuchni") })); }} style={S.btn(false)}>■ {L("Стоп", "Stop")}</button></div>
      </div>}
      {st.stage === "done" && st.ex && <div style={{ fontSize: 15, color: T.text }}>
        <b style={{ color: LVL.ok }}>{st.ex.in10} {L("из", "z")} {st.ex.done}</b> {L("в ±10%", "w ±10%")} · {st.ex.in20} {L("в ±20%", "w ±20%")} · {L("медиана разницы", "mediana różnicy")} {st.ex.medAbs != null ? st.ex.medAbs + "%" : "—"}
        {st.ex.formN ? <> · {L("форма верна", "kształt trafiony")} <b style={{ color: st.ex.formOk === st.ex.formN ? LVL.ok : LVL.warn }}>{st.ex.formOk} {L("из", "z")} {st.ex.formN}</b></> : null}
        {st.ex.medSigned != null ? <span style={{ color: T.muted, fontSize: 12 }}> ({st.ex.medSigned < 0 ? L("Dawid в среднем дешевле", "Dawid średnio taniej") : st.ex.medSigned > 0 ? L("Dawid в среднем дороже", "Dawid średnio drożej") : ""})</span> : null}
        <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>{L("Чтение заново, без правок к кухням — проверка того, что Dawid умеет сам.", "Czytanie od nowa, bez poprawek do kuchni — sprawdzian tego, co Dawid umie sam.")}</div>
        <div style={{ fontSize: 12, color: T.accent, marginTop: 4 }}>👇 {L("Нажмите на кухню — откроется сравнение с просчётом менеджера по строкам.", "Kliknij kuchnię — porównanie z wyceną handlowca.")}</div>
      </div>}
      {st.err && <div style={{ fontSize: 12, color: T.red || LVL.bad }}>{st.err}</div>}
      {!running && (st.ex || data.exams[0]) && <div>
        <button onClick={() => saveReport(examReport(data, st.ex || data.exams[0], deps.leads))} style={S.btn(false)}>⬇ {L("Скачать разбор (Dawid и менеджер по строкам)", "Pobierz analizę (Dawid i handlowiec)")}</button>
      </div>}
      {st.res.length > 0 && <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>{L("Кухня", "Kuchnia")}</th><th style={th}>{L("Правильно", "Właściwie")}</th><th style={th}>{L("Было", "Było")}</th><th style={th}>{L("Стало", "Jest")}</th><th style={th}>{L("Разница", "Różnica")}</th><th style={th}>{L("Форма", "Kształt")}</th><th style={th}></th></tr></thead>
        <tbody>{st.res.map(r => { const p = prevOf[r.id]; const k = openK === r.id ? repK(r.id) : null; return <Fragment key={r.id}><tr onClick={() => { if (!running) setOpenK(openK === r.id ? null : r.id); }} style={{ cursor: running ? "default" : "pointer", background: openK === r.id ? "rgba(120,170,255,.08)" : undefined }}>
          <td style={td}>{!running && <span style={{ color: T.muted }}>{openK === r.id ? "▾ " : "▸ "}</span>}{r.name}</td><td style={td}>{r.target ? fmtM(r.target) : "—"}</td>
          <td style={{ ...td, color: T.muted }}>{p && p.total ? `${fmtM(p.total)} (${pct(p.diff)})` : "—"}</td>
          <td style={td}>{r.total ? fmtM(r.total) : <span style={{ color: LVL.bad }}>⚠ {r.err || "—"}</span>}</td>
          <td style={td}>{r.diff != null ? <Badge d={r.diff} /> : "—"}</td>
          <td style={{ ...td, color: r.formOk === false ? LVL.bad : r.formOk ? LVL.ok : T.muted }}>{r.formOk == null ? (r.form ? formName(r.form, L) : "—") : r.formOk ? "✓ " + formName(r.form, L) : `✕ ${formName(r.form, L)} → ${formName(r.want, L)}`}</td><td style={td}>{trend(r)}</td>
        </tr>{k && <tr><td colSpan={7} style={{ borderTop: `1px solid ${T.border}` }}><Compare k={k} deps={deps} L={L} /></td></tr>}</Fragment>; })}</tbody>
      </table>}
      {!running && hist}
    </div>
  </div>;
}
