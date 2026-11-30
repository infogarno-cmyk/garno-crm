// ─── DAWID · тестовый чат «как в WhatsApp» (только для Danya / Ilya) ─────────
// Вы пишете как клиент — Dawid отвечает так же, как будет отвечать в WhatsApp (тот же «мозг», lib/dawid-chat.js).
// Ничего не сохраняется в CRM. В конце можно посчитать кухню по этой переписке (как кнопка «Просчёт Dawid»).
import React, { useState, useRef, useEffect } from "react";
import { shrinkImage, toB64, askDawid } from "./client.js";
import { buildDawidCalc, paramsFromNotes } from "./engine.js";

const SHAPE_PL = { I: "Prosta", L: "Narożna", U: "W kształcie litery U", II: "Dwurzędowa", island: "Z wyspą" };
const LBL = {
  name: ["Имя", "Imię"], lang: ["Язык", "Język"], shape: ["Форма", "Kształt"], walls_cm: ["Стены, см", "Ściany, cm"],
  ceiling_cm: ["Потолок, см", "Sufit, cm"], island_cm: ["Остров, см", "Wyspa, cm"], windows: ["Окна", "Okna"],
  fridge: ["Холодильник", "Lodówka"], oven: ["Духовка", "Piekarnik"], dishwasher_cm: ["Посудомойка", "Zmywarka"],
  uppers: ["Верх", "Górne szafki"], countertop: ["Столешница", "Blat"], style: ["Стиль", "Styl"],
  timeline: ["Срок", "Termin"], location: ["Где", "Gdzie"], property: ["Помещение", "Lokal"], dismantling: ["Демонтаж", "Demontaż"],
  form_confirmed: ["Заявка верна", "Zgłoszenie OK"], call_time: ["Звонить", "Dzwonić"],
  files_notes: ["С фото/плана", "Ze zdjęć/planu"], other: ["Другое", "Inne"],
};
const VAL = {
  new_apartment: "новая квартира", renovation: "замена старой кухни", house: "дом", true: "да", false: "нет",
  built_in: "встроенный", freestanding: "отдельностоящий", none: "нет", unknown: "?", under_hob: "под плитой",
  column: "в колонне", column_microwave: "колонна + СВЧ",
};

// заметки «лида» для просчёта: первая строка — как строка заявки с сайта (форма, размеры), дальше итог и переписка
function buildNotes(st, msgs) {
  const i = (st && st.info) || {};
  const head = [SHAPE_PL[i.shape] || "", (i.walls_cm || []).length ? i.walls_cm.join(" x ") : ""].filter(Boolean);
  const lines = [];
  if (head.length) lines.push(head[0] + (head[1] ? `\n${head[1]}` : ""));
  if (st && st.summary) lines.push(`\n— PODSUMOWANIE DAWIDA (WhatsApp) —\n${st.summary}${st.missing ? `\nНе хватает: ${st.missing}` : ""}`);
  const facts = Object.entries(i).filter(([k]) => k !== "lang" && k !== "name").map(([k, v]) => `${(LBL[k] || [k])[0]}: ${Array.isArray(v) ? v.join(" × ") : (VAL[v] || v)}`);
  if (facts.length) lines.push(`\n— ZEBRANE DANE —\n${facts.join("\n")}`);
  lines.push(`\n— ROZMOWA Z DAWIDEM —\n${msgs.map(m => `${m.role === "client" ? "Klient" : "Dawid"}: ${m.text || ""}${(m.imgs || []).length ? ` [plików: ${m.imgs.length}]` : ""}`).join("\n")}`);
  return lines.join("\n");
}

export default function DawidChatTest({ T, lang, auth, ctx, renderCalc, onClose, leads = [] }) {
  const pl = lang === "pl"; const L = (ru, p) => (pl ? p : ru);
  const [msgs, setMsgs] = useState([]);           // {role:"client"|"dawid", text, imgs:[{url,name,blob,type}]}
  const [st, setSt] = useState(null);
  const [txt, setTxt] = useState("");
  const [pend, setPend] = useState([]);
  const [busy, setBusy] = useState("");           // "" | "dawid" | "calc"
  const [err, setErr] = useState("");
  const [calc, setCalc] = useState(null);         // {lead, calc}
  const [note, setNote] = useState("");
  const [leadId, setLeadId] = useState("");       // заявка с сайта, с которой «пришёл» клиент (для теста)
  const [q, setQ] = useState("");
  const recent = React.useMemo(() => (leads || []).filter(l => l && String(l.notes || "").trim())
    .sort((a, b) => (+b.id || 0) - (+a.id || 0)).slice(0, 300), [leads]);
  const shown = recent.filter(l => !q || `${l.name || ""} ${l.phone || ""} ${l.leadId || ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  const lead = recent.find(l => String(l.id) === String(leadId)) || null;
  const leadCtx = lead ? { notes: lead.notes, name: lead.name, leadId: lead.leadId, createdAt: lead.createdAt, files: (lead.files || []).length } : null;
  const [tgs, setTgs] = useState(null);           // статус Telegram-бота
  const [tgBusy, setTgBusy] = useState(false);
  const tgCall = async action => {
    setTgBusy(true);
    try {
      const r = await fetch("/api/tg-setup", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth() || "" }, body: JSON.stringify({ action }) });
      const j = await r.json().catch(() => ({}));
      setTgs(r.ok ? j : { err: j.message || (r.status === 404 ? L("Код Telegram ещё не загружен (api/tg-setup.js)", "Kod Telegrama nie jest jeszcze wgrany") : `HTTP ${r.status}`) });
    } catch (e) { setTgs({ err: e.message || String(e) }); }
    setTgBusy(false);
  };
  const box = useRef(null); const fin = useRef(null); const ta = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = 1e9; }, [msgs, busy]);
  useEffect(() => { const k = e => { if (e.key === "Escape" && !calc) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [calc, onClose]);

  const ended = !!(st && (st.done || st.handoff));
  const attach = list => {
    const add = [...(list || [])].filter(f => /^image\//.test(f.type || "") || /pdf/.test(f.type || ""))
      .map(f => ({ url: URL.createObjectURL(f), name: f.name || "foto.jpg", blob: f, type: f.type || "image/jpeg" }));
    setPend(p => [...p, ...add].slice(0, 4));
  };

  const send = async (startText) => {
    if (busy || ended) return;
    const text = startText || txt.trim(); if (!text && !pend.length) return;
    const files = startText ? [] : pend; if (!startText) { setTxt(""); setPend([]); } setErr("");
    const hist = msgs.map(m => ({ role: m.role, text: m.text, files: (m.imgs || []).length || undefined }));
    setMsgs(m => [...m, { role: "client", text, imgs: files, sys: !!startText }]); setBusy("dawid");
    try {
      const images = [];
      for (const f of files) {
        if (/pdf/.test(f.type)) { if (f.blob.size < 2.5e6) images.push({ type: "application/pdf", data: await toB64(f.blob), name: f.name }); }
        else { const s = await shrinkImage(f.blob); if (s) images.push({ type: "image/jpeg", data: await toB64(s), name: f.name }); }
      }
      const r = await fetch("/api/dawid-chat", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: auth() || "" },
        body: JSON.stringify({ history: hist, message: { text, images }, state: st, lead: leadCtx }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || (r.status === 404 ? L("Сервер чата Dawid ещё не загружен (api/dawid-chat.js)", "Serwer czatu Dawida nie jest jeszcze wgrany") : `HTTP ${r.status}`));
      setSt(j.state || st);
      if (j.reply) setMsgs(m => [...m, { role: "dawid", text: j.reply }]);
    } catch (e) { setErr(e.message || String(e)); }
    setBusy(""); setTimeout(() => ta.current && ta.current.focus(), 50);
  };

  const runCalc = async () => {
    if (busy) return; setBusy("calc"); setErr(""); setNote("");
    const files = []; const urls = {}; let n = 0;
    msgs.forEach(m => (m.imgs || []).forEach(f => { const p = `chat/${++n}`; urls[p] = f.url; files.push({ path: p, name: f.name, type: f.type, at: n }); }));
    const lead2 = { name: (st && st.info && st.info.name) || (lead && lead.name) || L("Тест Dawid", "Test Dawid"), notes: (lead ? String(lead.notes || "") + "\n\n" : "") + buildNotes(st, msgs), source: "WhatsApp Dawid (тест)", clientLang: (st && st.info && st.info.lang) || "pl", files };
    let params, meta;
    try {
      const r = await askDawid({ lead: lead2, leadFileUrl: async p => urls[p], auth: auth(), term: (st && st.info && st.info.timeline) || "" });
      params = r.params; meta = { model: r.model, files: r.files, source: "api" };
    } catch (e) {
      params = paramsFromNotes(lead2.notes); meta = { source: "notes" };
      setNote(L("ИИ недоступен — посчитано только по тексту: ", "AI niedostępne — tylko z tekstu: ") + (e.message || ""));
    }
    try { setCalc({ lead: lead2, calc: buildDawidCalc(params, ctx, meta) }); }
    catch (e) { setErr(L("Ошибка расчёта: ", "Błąd wyceny: ") + (e.message || e)); }
    setBusy("");
  };

  const reset = () => { setLeadId(""); setMsgs([]); setSt(null); setTxt(""); setPend([]); setErr(""); setNote(""); setCalc(null); };

  const info = (st && st.info) || {};
  const green = "#25d366";
  const bubble = r => ({
    alignSelf: r === "client" ? "flex-end" : "flex-start", maxWidth: "78%", whiteSpace: "pre-wrap", wordBreak: "break-word",
    background: r === "client" ? "rgba(37,211,102,.16)" : T.card, border: `1px solid ${r === "client" ? "rgba(37,211,102,.4)" : T.border}`,
    color: T.text, borderRadius: r === "client" ? "14px 14px 4px 14px" : "14px 14px 14px 4px", padding: "8px 11px", fontSize: 13.5, lineHeight: 1.45,
  });
  const btn = (bg, fg) => ({ background: bg, color: fg, border: "none", borderRadius: 10, padding: "9px 14px", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });

  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget && !calc) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,8,24,.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "min(1060px,100%)", height: "min(760px,100%)", background: T.bg, border: `1px solid ${T.border}`, borderRadius: 18, display: "grid", gridTemplateColumns: "minmax(0,1.5fr) minmax(0,1fr)", overflow: "hidden", boxShadow: "0 20px 60px rgba(0,0,0,.5)" }}>
        {/* ── чат ── */}
        <div style={{ display: "flex", flexDirection: "column", minHeight: 0, borderRight: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderBottom: `1px solid ${T.border}` }}>
            <div style={{ width: 34, height: 34, borderRadius: "50%", background: green, display: "grid", placeItems: "center", fontSize: 18 }}>🤖</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, color: T.text }}>Dawid · Garno</div>
              <div style={{ fontSize: 11, color: T.muted }}>{busy === "dawid" ? L("печатает…", "pisze…") : L("тест WhatsApp — вы пишете как клиент", "test WhatsApp — piszesz jako klient")}</div>
            </div>
            <button onClick={reset} style={{ ...btn("transparent", T.muted), border: `1px solid ${T.border}`, marginLeft: "auto", fontWeight: 700 }}>↺ {L("Заново", "Od nowa")}</button>
            <button onClick={onClose} style={{ ...btn("transparent", T.muted), border: `1px solid ${T.border}`, fontWeight: 700 }}>✕</button>
          </div>
          <div ref={box} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 8 }}
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); attach(e.dataTransfer.files); }}>
            {!msgs.length && <div style={{ margin: "auto 0 12px", display: "flex", flexDirection: "column", gap: 8, background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: 12 }}>
              <div style={{ fontSize: 12.5, color: T.text, fontWeight: 700 }}>{L("Клиент пришёл после заявки на сайте?", "Klient przyszedł po zgłoszeniu ze strony?")}</div>
              <div style={{ fontSize: 11.5, color: T.muted }}>{L("Выберите лида — Dawid начнёт с его заявки, как в Telegram после «Старт».", "Wybierz leada — Dawid zacznie od jego zgłoszenia, jak w Telegramie po «Start».")}</div>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder={L("Поиск: имя, телефон, номер лида", "Szukaj: imię, telefon, nr leada")} style={{ background: T.bg, color: T.text, border: `1px solid ${T.border}`, borderRadius: 8, padding: "7px 9px", fontSize: 13 }} />
              <select value={leadId} onChange={e => setLeadId(e.target.value)} style={{ background: T.bg, color: T.text, border: `1px solid ${T.border}`, borderRadius: 8, padding: "7px 9px", fontSize: 13 }}>
                <option value="">{L("— без заявки (клиент пишет сам) —", "— bez zgłoszenia (klient pisze sam) —")}</option>
                {shown.map(l => <option key={l.id} value={l.id}>{`${l.name || "—"} · ${l.leadId || ""} · ${l.createdAt || ""} · ${String(l.notes || "").split("\n")[0].slice(0, 40)}`}</option>)}
              </select>
              {lead && <div style={{ fontSize: 11.5, color: T.muted, whiteSpace: "pre-wrap", maxHeight: 90, overflow: "auto" }}>{String(lead.notes || "").slice(0, 400)}</div>}
              <button onClick={() => send(L("(клиент открыл чат и нажал «Старт»)", "(klient otworzył czat i nacisnął «Start»)"))} disabled={!!busy} style={{ ...btn(green, "#04210f"), alignSelf: "flex-start" }}>▶ {L("Dawid начинает первым", "Dawid zaczyna pierwszy")}</button>
            </div>}
            {!msgs.length && <div style={{ margin: "0 auto auto", textAlign: "center", color: T.muted, fontSize: 13, maxWidth: 380, lineHeight: 1.6 }}>
              {L("…или просто напишите первое сообщение как клиент, например:", "…albo po prostu napisz pierwszą wiadomość jako klient, np.:")}<br />
              <i style={{ color: T.text }}>«Добрий день, хочу кутову кухню, маю план від забудовника»</i><br />
              {L("Фото и планы можно перетащить сюда или прикрепить скрепкой.", "Zdjęcia i plany możesz przeciągnąć tutaj lub dodać spinaczem.")}
            </div>}
            {msgs.map((m, i) => m.sys ? <div key={i} style={{ alignSelf: "center", fontSize: 11.5, color: T.muted, border: `1px dashed ${T.border}`, borderRadius: 10, padding: "4px 10px" }}>▶ {L("Клиент открыл чат", "Klient otworzył czat")}{lead ? ` · ${L("заявка", "zgłoszenie")} ${lead.leadId || ""}` : ""}</div> : <div key={i} style={bubble(m.role)}>
              {(m.imgs || []).length ? <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: m.text ? 6 : 0 }}>
                {m.imgs.map((f, k) => /pdf/.test(f.type) ? <span key={k} style={{ fontSize: 12, color: T.muted }}>📄 {f.name}</span>
                  : <img key={k} src={f.url} alt="" style={{ width: 120, height: 90, objectFit: "cover", borderRadius: 8 }} />)}
              </div> : null}
              {m.text}
            </div>)}
            {busy === "dawid" && <div style={{ ...bubble("dawid"), color: T.muted }}>…</div>}
            {ended && <div style={{ alignSelf: "center", fontSize: 12, color: st.handoff ? T.yellow : green, border: `1px dashed ${st.handoff ? T.yellow : green}`, borderRadius: 10, padding: "6px 12px", marginTop: 6 }}>
              {st.handoff ? `🙋 ${L("Передано менеджеру", "Przekazano menedżerowi")}: ${st.reason || ""}` : `✓ ${L("Dawid закончил разговор и дальше молчит — в WhatsApp здесь подключается менеджер", "Dawid zakończył rozmowę i już nie pisze — tu przejmuje menedżer")}`}
            </div>}
          </div>
          {err && <div style={{ padding: "6px 14px", fontSize: 12, color: T.red }}>⚠ {err}</div>}
          {pend.length > 0 && <div style={{ display: "flex", gap: 6, padding: "6px 14px 0", flexWrap: "wrap" }}>
            {pend.map((f, k) => <span key={k} style={{ position: "relative" }}>
              {/pdf/.test(f.type) ? <span style={{ fontSize: 12, color: T.muted }}>📄 {f.name}</span> : <img src={f.url} alt="" style={{ width: 56, height: 44, objectFit: "cover", borderRadius: 6 }} />}
              <button onClick={() => setPend(p => p.filter((_, j) => j !== k))} style={{ position: "absolute", top: -6, right: -6, width: 18, height: 18, borderRadius: "50%", border: "none", background: T.red, color: "#fff", fontSize: 10, cursor: "pointer" }}>✕</button>
            </span>)}
          </div>}
          <div style={{ display: "flex", gap: 8, padding: 12, alignItems: "flex-end" }}>
            <input ref={fin} type="file" accept="image/*,application/pdf" multiple style={{ display: "none" }} onChange={e => { attach(e.target.files); e.target.value = ""; }} />
            <button onClick={() => fin.current && fin.current.click()} disabled={ended} title={L("Фото / план", "Zdjęcie / plan")} style={{ ...btn(T.card, T.text), border: `1px solid ${T.border}`, fontSize: 16, padding: "8px 11px" }}>📎</button>
            <textarea ref={ta} value={txt} disabled={ended} onChange={e => setTxt(e.target.value)} rows={1}
              onPaste={e => { const fs = [...(e.clipboardData.files || [])]; if (fs.length) { e.preventDefault(); attach(fs); } }}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={ended ? L("Разговор завершён", "Rozmowa zakończona") : L("Сообщение как клиент…", "Wiadomość jako klient…")}
              style={{ flex: 1, resize: "none", minHeight: 40, maxHeight: 120, background: T.card, color: T.text, border: `1px solid ${T.border}`, borderRadius: 12, padding: "10px 12px", fontSize: 14, fontFamily: "inherit" }} />
            <button onClick={send} disabled={!!busy || ended} style={{ ...btn(green, "#04210f"), opacity: busy || ended ? .5 : 1 }}>➤</button>
          </div>
        </div>
        {/* ── что собрал Dawid ── */}
        <div style={{ display: "flex", flexDirection: "column", minHeight: 0, padding: 14, gap: 10, overflowY: "auto" }}>
          <div style={{ fontSize: 10, letterSpacing: ".16em", textTransform: "uppercase", color: T.muted }}>{L("Что собрал Dawid", "Co zebrał Dawid")}</div>
          {Object.keys(info).length ? <div style={{ display: "flex", flexDirection: "column" }}>
            {Object.entries(info).map(([k, v]) => <div key={k} style={{ display: "flex", gap: 8, fontSize: 12.5, padding: "4px 0", borderTop: `1px solid ${T.border}` }}>
              <span style={{ width: 110, flexShrink: 0, color: T.muted }}>{(LBL[k] || [k, k])[pl ? 1 : 0]}</span>
              <span style={{ color: T.text, minWidth: 0, wordBreak: "break-word" }}>{Array.isArray(v) ? v.join(" × ") : (VAL[v] || String(v))}</span>
            </div>)}
          </div> : <div style={{ fontSize: 12.5, color: T.muted }}>{L("Пока ничего — начните переписку.", "Na razie nic — zacznij rozmowę.")}</div>}
          {st && st.summary ? <div style={{ fontSize: 12.5, lineHeight: 1.5, color: T.text, background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: 10 }}>
            <div style={{ fontSize: 10, letterSpacing: ".14em", textTransform: "uppercase", color: T.muted, marginBottom: 4 }}>{L("Итог для менеджера", "Podsumowanie dla menedżera")}</div>
            {st.summary}{st.missing ? <div style={{ color: T.yellow, marginTop: 6 }}>{L("Не хватает", "Brakuje")}: {st.missing}</div> : null}
          </div> : null}
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <b style={{ color: "#2aabee" }}>✈ Telegram-бот</b>
                <button onClick={() => tgCall("status")} disabled={tgBusy} style={{ ...btn("transparent", T.muted), border: `1px solid ${T.border}`, padding: "4px 9px", fontSize: 11, marginLeft: "auto" }}>{tgBusy ? "…" : L("Проверить", "Sprawdź")}</button>
              </div>
              {tgs && (tgs.err ? <div style={{ color: T.red }}>⚠ {tgs.err}</div> : <>
                {[[L("Ключ Claude", "Klucz Claude"), tgs.claude, ""],
                  ["Supabase", tgs.supabase && tgs.supabase.ok, tgs.supabase && tgs.supabase.error],
                  [L("Бот", "Bot"), tgs.telegram && tgs.telegram.ok, tgs.telegram && (tgs.telegram.ok ? "@" + tgs.telegram.username : tgs.telegram.error)],
                  [L("Подключён к CRM", "Podłączony do CRM"), tgs.webhook && /\/api\/tg$/.test(tgs.webhook.url || ""), tgs.webhook && tgs.webhook.lastError ? L("ошибка: ", "błąd: ") + tgs.webhook.lastError : ""],
                ].map(([k, okk, d]) => <div key={k} style={{ display: "flex", gap: 6, color: okk ? T.text : T.yellow }}><span>{okk ? "✓" : "✕"}</span><span>{k}</span><span style={{ color: T.muted, marginLeft: "auto", textAlign: "right", minWidth: 0, wordBreak: "break-word" }}>{d || ""}</span></div>)}
                {tgs.telegram && tgs.telegram.ok && !(tgs.webhook && /\/api\/tg$/.test(tgs.webhook.url || "")) &&
                  <button onClick={() => tgCall("connect")} disabled={tgBusy || !(tgs.supabase && tgs.supabase.ok) || !tgs.claude} style={{ ...btn("#2aabee", "#fff"), opacity: tgBusy || !(tgs.supabase && tgs.supabase.ok) || !tgs.claude ? .5 : 1 }}>{L("Подключить бота к Dawid", "Podłącz bota do Dawida")}</button>}
                {tgs.telegram && tgs.telegram.ok && <a href={`https://t.me/${tgs.telegram.username}`} target="_blank" rel="noreferrer" style={{ color: "#2aabee" }}>t.me/{tgs.telegram.username}</a>}
                {tgs.test && <div style={{ color: T.muted }}>{L("Тест-режим: лиды из бота создаются с пометкой «🧪 ТЕСТ».", "Tryb testowy: leady z bota mają oznaczenie «🧪 TEST».")}</div>}
              </>)}
            </div>
            {note && <div style={{ fontSize: 11.5, color: T.yellow }}>{note}</div>}
            <button onClick={runCalc} disabled={!msgs.length || !!busy} style={{ ...btn(`linear-gradient(135deg,${T.accent},#d4b896)`, "#00132f"), opacity: !msgs.length || busy ? .5 : 1 }}>
              {busy === "calc" ? L("Dawid считает…", "Dawid liczy…") : `🧮 ${L("Посчитать кухню по этой переписке", "Wyceń kuchnię z tej rozmowy")}`}
            </button>
            <div style={{ fontSize: 11, color: T.muted, lineHeight: 1.5 }}>{L("Тест: в CRM ничего не сохраняется. Просчёт откроется в конструкторе — как по кнопке «Просчёт Dawid» в карточке лида.", "Test: nic nie zapisuje się w CRM. Wycena otworzy się w konstruktorze — jak przycisk «Wycena Dawid».")}</div>
          </div>
        </div>
      </div>
      {calc && renderCalc({ lead: calc.lead, calc: calc.calc, onClose: () => setCalc(null) })}
    </div>
  );
}
