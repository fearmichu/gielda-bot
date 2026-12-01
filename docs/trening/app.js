/* Dziennik treningów – kalendarz, plan z progresją, notatki, zdjęcia i rolki z Instagrama.
   Dane są zapisywane w telefonie (IndexedDB). Kopia zapasowa: zakładka „Więcej”. */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

// ------------------------------------------------------------------ daty
const DNI = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const DNI_KR = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];
const MIES = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"];
const MIES_D = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const longDate = (s) => { const d = parse(s); return `${DNI[d.getDay()]}, ${d.getDate()} ${MIES_D[d.getMonth()]} ${d.getFullYear()}`; };
const shortDate = (s) => { const d = parse(s); return `${d.getDate()} ${MIES_D[d.getMonth()].slice(0, 3)}`; };
const kgFmt = (x) => (x == null ? "" : (Math.round(x * 100) / 100).toLocaleString("pl-PL", { maximumFractionDigits: 2 }));
const round05 = (x) => Math.round(x * 2) / 2;

// ------------------------------------------------------------------ pamięć (IndexedDB)
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("dziennik-treningow", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("photos"); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req?.result);
      t.onerror = () => rej(t.error);
    });
  },
  get(store, key) { return this.tx(store, "readonly", (s) => s.get(key)); },
  put(store, key, val) { return this.tx(store, "readwrite", (s) => s.put(val, key)); },
  del(store, key) { return this.tx(store, "readwrite", (s) => s.delete(key)); },
  keys(store) { return this.tx(store, "readonly", (s) => s.getAllKeys()); },
  clear(store) { return this.tx(store, "readwrite", (s) => s.clear()); },
};

let S = null;           // cały stan: { exercises, days, templates }
let storageOk = true;
async function save() {
  if (!storageOk) return;
  try { await DB.put("kv", "state", S); } catch { storageOk = false; render(); }
}
let saveTimer = null;
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };

function fromSeed(seed) {
  const st = { version: 1, exercises: {}, days: {}, templates: seed.templates || [] };
  for (const e of seed.exercises || []) st.exercises[e.id] = { reels: [], notes: "", ...e };
  for (const d of seed.days || []) st.days[d.date] = { extras: [], cardio: [], notes: "", photos: [], reels: [], place: "", ...d };
  return st;
}

// ------------------------------------------------------------------ progresja: +5% co 6 treningów danej partii
const PARTS = ["Pośladki", "Uda", "Łydki", "Plecy", "Klatka", "Barki", "Ręce", "Brzuch", "Inne"];
const partOf = (exId) => S.exercises[exId]?.part || "Inne";
const daysSorted = () => Object.values(S.days).sort((a, b) => a.date.localeCompare(b.date));

/** Numer kolejny treningu danej partii (1, 2, 3…) w dniu `date`, licząc wykonane i zaplanowane. */
function partOrdinals() {
  const count = {}, ord = {};
  for (const d of daysSorted()) {
    const parts = new Set(d.items.map((i) => partOf(i.ex)));
    ord[d.date] = {};
    for (const p of parts) { count[p] = (count[p] || 0) + 1; ord[d.date][p] = count[p]; }
  }
  return ord;
}
const cycle = (n) => Math.floor((n - 1) / 6);

/** Ostatnie wykonane wystąpienie ćwiczenia przed datą. */
function lastDone(exId, before) {
  const list = daysSorted().filter((d) => d.status === "done" && d.date < before);
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i].items.find((x) => x.ex === exId);
    if (it) return { day: list[i], item: it };
  }
  return null;
}

/** Tworzy zaplanowane treningi z szablonów na `weeks` tygodni do przodu.
 *  Ciężary: ostatnio wykonane × 1,05 za każde kolejne 6 treningów danej partii. */
function planFuture(weeks = 12) {
  const start = addDays(today(), 1);
  for (const d of Object.values(S.days)) {
    if (d.status === "planned" && !d.custom && d.date >= start) delete S.days[d.date];
  }
  const end = addDays(start, weeks * 7);
  for (let date = start; date < end; date = addDays(date, 1)) {
    const wd = parse(date).getDay();
    const tpl = S.templates.find((t) => t.weekday === wd);
    if (!tpl || S.days[date]) continue;
    S.days[date] = {
      date, title: tpl.name, place: "", status: "planned", template: tpl.id,
      items: tpl.items.map((t) => ({ ex: t.ex, sets: Array.from({ length: t.sets }, () => ({ reps: t.reps, kg: null })), note: "" })),
      cardio: [...(tpl.cardio || [])], extras: [], notes: "", photos: [], reels: [],
    };
  }
  // ciężary liczymy po dodaniu wszystkich dni, bo numer treningu partii zależy od całego kalendarza
  const ord = partOrdinals();
  for (const d of daysSorted()) {
    if (d.status !== "planned" || d.custom || d.date < start) continue;
    for (const it of d.items) {
      const base = lastDone(it.ex, d.date);
      const p = partOf(it.ex);
      it.prog = null; it.progHint = null;
      if (!base) continue;
      if (base.item.load) it.load = base.item.load;
      if (base.item.perHand) it.perHand = true;
      const steps = cycle(ord[d.date][p]) - cycle(ord[base.day.date]?.[p] || 1);
      const mult = Math.pow(1.05, Math.max(0, steps));
      it.sets = it.sets.map((s, i) => {
        const b = base.item.sets[Math.min(i, base.item.sets.length - 1)];
        return { reps: s.reps, kg: b.kg == null ? null : round05(b.kg * mult), ...(b.warm && i === 0 ? { warm: true } : {}) };
      });
      if (steps > 0) {
        const changed = it.sets.some((st, i) => st.kg != null && st.kg !== base.item.sets[Math.min(i, base.item.sets.length - 1)].kg);
        if (changed) it.prog = Math.round((mult - 1) * 1000) / 10;
        else if (it.sets.some((st) => st.kg != null)) it.progHint = "Czas na progres, ale 5% to mniej niż 0,5 kg – spróbuj o stopień cięższych hantli, jeśli technika pozwala.";
      }
    }
  }
}

// ------------------------------------------------------------------ Instagram
function igCode(url) {
  const m = String(url).match(/instagram\.com\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]+)/i);
  return m ? { kind: m[1].toLowerCase() === "p" ? "p" : "reel", code: m[2] } : null;
}
const firstUrl = (text) => (String(text).match(/https?:\/\/\S+/) || [""])[0];
function reelEmbed(url, i, owner) {
  const c = igCode(url);
  const del = owner ? `<button class="btn tiny ghost" data-del-reel="${i}" data-owner="${esc(owner)}">Usuń</button>` : "";
  if (!c) return `<div class="reel"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>${del}</div>`;
  return `<div class="reel">
    <iframe src="https://www.instagram.com/${c.kind}/${esc(c.code)}/embed/" loading="lazy" allowfullscreen title="Rolka z Instagrama"></iframe>
    <div class="reel-bar"><a href="${esc(url)}" target="_blank" rel="noopener">Otwórz w Instagramie ↗</a>${del}</div></div>`;
}

// ------------------------------------------------------------------ zdjęcia
const photoUrls = new Map();
async function photoUrl(id) {
  if (photoUrls.has(id)) return photoUrls.get(id);
  const rec = await DB.get("photos", id).catch(() => null);
  if (!rec) return null;
  const u = URL.createObjectURL(rec.blob);
  photoUrls.set(id, u);
  return u;
}
async function shrink(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob((b) => r(b || file), "image/jpeg", 0.85));
  } catch { return file; }
}
async function hydratePhotos() {
  for (const img of document.querySelectorAll("img[data-photo]")) {
    const u = await photoUrl(img.dataset.photo);
    if (u) img.src = u; else img.closest(".ph")?.classList.add("missing");
  }
}

// ------------------------------------------------------------------ widok
const ui = { tab: "kalendarz", month: today().slice(0, 7), sel: today(), edit: false, ex: null, armed: null, share: null, lightbox: null };

function setsSummary(it) {
  if (!it.sets?.length) return it.load ? esc(it.load) : "";
  const groups = [];
  for (const s of it.sets) {
    const key = `${s.reps}|${s.kg}|${s.warm ? 1 : 0}`;
    const g = groups.at(-1);
    if (g && g.key === key) g.n++; else groups.push({ key, n: 1, s });
  }
  const unit = it.perHand ? " kg/rękę" : " kg";
  const parts = groups.map(({ n, s }) => {
    const w = s.kg == null ? "" : ` · <b>${kgFmt(s.kg)}${unit}</b>`;
    return `<span class="set${s.warm ? " warm" : ""}">${n}×${s.reps ?? "?"}${w}${s.warm ? " (rozgrzewka)" : ""}</span>`;
  });
  return parts.join("") + (it.load ? `<span class="set load">${esc(it.load)}</span>` : "");
}

function calendar() {
  const [y, m] = ui.month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysIn = new Date(y, m, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(`<span class="cell empty"></span>`);
  for (let d = 1; d <= daysIn; d++) {
    const date = `${y}-${pad(m)}-${pad(d)}`;
    const t = S.days[date];
    const cls = ["cell", t ? t.status : "", date === today() ? "today" : "", date === ui.sel ? "sel" : ""].join(" ");
    const lbl = t ? `${longDate(date)}: ${t.title || "trening"} (${t.status === "done" ? "wykonany" : "zaplanowany"})` : longDate(date);
    cells.push(`<button class="${cls}" data-day="${date}" aria-label="${esc(lbl)}" aria-pressed="${date === ui.sel}">
      <span class="n">${d}</span>${t ? `<span class="tag">${esc((t.title || "Trening").split(/[ ,]/)[0])}</span>` : ""}</button>`);
  }
  return `<section class="card cal">
    <div class="cal-head">
      <button class="btn icon" data-month="-1" aria-label="Poprzedni miesiąc">‹</button>
      <h2>${MIES[m - 1]} ${y}</h2>
      <button class="btn icon" data-month="1" aria-label="Następny miesiąc">›</button>
    </div>
    <div class="grid wd">${DNI_KR.map((d) => `<span>${d}</span>`).join("")}</div>
    <div class="grid">${cells.join("")}</div>
    <div class="legend"><span><i class="lg done"></i>wykonany</span><span><i class="lg planned"></i>zaplanowany</span>
      <button class="btn tiny ghost" data-goto-today>Dziś</button></div>
  </section>`;
}

function nextTrainingCard() {
  const t = today();
  const next = daysSorted().find((d) => d.date >= t && d.status === "planned");
  if (!next || next.date === ui.sel) return "";
  return `<button class="card next" data-day="${next.date}">
    <span class="eyebrow">Najbliższy trening</span>
    <span class="next-title">${esc(next.title)} · ${esc(longDate(next.date))}</span>
    <span class="muted small">${next.items.length} ćwiczeń · dotknij, aby zobaczyć plan</span></button>`;
}

function dayView(date) {
  const d = S.days[date];
  const head = `<div class="day-head"><div><span class="eyebrow">${esc(longDate(date))}</span>
    <h2>${d ? esc(d.title || "Trening") : "Dzień bez treningu"}</h2>
    ${d?.place ? `<p class="muted small">${esc(d.place)}</p>` : ""}</div>
    ${d ? `<span class="status ${d.status}">${d.status === "done" ? "Wykonany" : "Zaplanowany"}</span>` : ""}</div>`;
  if (!d) {
    return `<section class="card day" id="day">${head}
      <p class="muted">Dodaj trening na ten dzień – pusty albo z szablonu.</p>
      <div class="row-btns">${S.templates.map((t) => `<button class="btn" data-new-day="${esc(t.id)}">+ ${esc(t.name)}</button>`).join("")}
      <button class="btn" data-new-day="">+ Pusty trening</button></div></section>`;
  }
  const ord = partOrdinals()[date] || {};
  const parts = Object.entries(ord).map(([p, n]) => `<span class="chip" title="${n}. trening tej partii">${esc(p)} #${n}</span>`).join("");
  const items = d.items.map((it, idx) => {
    const ex = S.exercises[it.ex] || { name: it.ex, part: "Inne", reels: [] };
    if (ui.edit) return editItem(it, idx, ex);
    return `<li class="ex">
      <div class="ex-top"><button class="ex-name" data-open-ex="${esc(it.ex)}">${esc(ex.name)}</button>
        ${it.prog ? `<span class="prog">▲ +${kgFmt(it.prog)}%</span>` : ""}</div>
      <div class="sets">${setsSummary(it)}</div>
      ${it.note ? `<p class="note">${esc(it.note)}</p>` : ""}
      ${it.progHint ? `<p class="note hint">▲ ${esc(it.progHint)}</p>` : ""}
      ${ex.reels?.length ? `<button class="reel-link" data-open-ex="${esc(it.ex)}">▶ ${ex.reels.length === 1 ? "rolka z techniką" : `${ex.reels.length} rolki z techniką`}</button>` : ""}
    </li>`;
  }).join("");
  const lines = (key, label) => {
    const arr = d[key] || [];
    if (ui.edit) {
      return `<h3>${label}</h3>${arr.map((c, i) => `<div class="line-edit"><input class="inp" data-line="${key}" data-i="${i}" value="${esc(c)}" aria-label="${label} ${i + 1}">
        <button class="btn tiny ghost" data-del-line="${key}" data-i="${i}" aria-label="Usuń">✕</button></div>`).join("")}
        <button class="btn tiny" data-add-line="${key}">+ Dodaj</button>`;
    }
    return arr.length ? `<h3>${label}</h3><ul class="lines">${arr.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : "";
  };
  const arm = (k) => ui.armed === k;
  return `<section class="card day" id="day">${head}
    ${parts ? `<div class="chips">${parts}</div>` : ""}
    ${ui.edit ? `<div class="edit-meta">
        <label>Nazwa treningu<input class="inp" data-field="title" value="${esc(d.title)}"></label>
        <label>Miejsce<input class="inp" data-field="place" value="${esc(d.place || "")}" placeholder="np. Green Point siłownia"></label></div>` : ""}
    <h3>Ćwiczenia</h3>
    <ol class="exs">${items || `<li class="muted">Brak ćwiczeń.</li>`}</ol>
    ${ui.edit ? addExerciseForm() : ""}
    ${lines("cardio", "Cardio")}
    ${lines("extras", "Dodatkowo")}
    ${d.info ? `<p class="info">ℹ️ ${esc(d.info)}</p>` : ""}
    <div class="row-btns">
      ${d.status === "planned"
        ? `<button class="btn primary" data-status="done">✓ Oznacz jako wykonany</button>`
        : `<button class="btn" data-status="planned">Cofnij na zaplanowany</button>`}
      <button class="btn" data-edit>${ui.edit ? "Gotowe" : "Edytuj"}</button>
      ${ui.edit ? `<button class="btn" data-save-tpl>Zapisz jako szablon</button>
        <button class="btn danger" data-del-day>${arm("del-day") ? "Na pewno usunąć?" : "Usuń trening"}</button>` : ""}
    </div>
  </section>
  <section class="card">
    <h3 class="first">Notatki i odczucia</h3>
    <textarea class="inp area" data-field="notes" placeholder="Jak poszło? Co czuć dzień później?">${esc(d.notes)}</textarea>
    <p class="muted tiny-txt">Zapisuje się automatycznie.</p>
  </section>
  <section class="card">
    <div class="sec-head"><h3 class="first">Zdjęcia</h3>
      <label class="btn">+ Dodaj zdjęcie<input type="file" accept="image/*" multiple hidden data-add-photo></label></div>
    ${d.photos.length ? `<div class="photos">${d.photos.map((p) => `<button class="ph" data-photo-open="${esc(p)}"><img data-photo="${esc(p)}" alt="Zdjęcie z treningu"></button>`).join("")}</div>`
      : `<p class="muted small">Brak zdjęć. Dodaj np. zdjęcie sylwetki albo ustawień maszyny.</p>`}
  </section>
  <section class="card">
    <h3 class="first">Rolki z Instagrama</h3>
    ${d.reels.map((r, i) => reelEmbed(r, i, "day:" + date)).join("")}
    ${reelForm("day:" + date)}
  </section>`;
}

function editItem(it, idx, ex) {
  return `<li class="ex edit">
    <div class="ex-top"><b>${esc(ex.name)}</b>
      <span class="mini-btns">
        <button class="btn tiny ghost" data-move="${idx}" data-dir="-1" aria-label="W górę">↑</button>
        <button class="btn tiny ghost" data-move="${idx}" data-dir="1" aria-label="W dół">↓</button>
        <button class="btn tiny ghost" data-del-item="${idx}" aria-label="Usuń ćwiczenie">✕</button></span></div>
    <div class="set-edit-head"><span>Seria</span><span>Powt.</span><span>kg${it.perHand ? "/rękę" : ""}</span><span></span></div>
    ${it.sets.map((s, si) => `<div class="set-edit">
      <span class="muted">${si + 1}${s.warm ? " R" : ""}</span>
      <input class="inp num" inputmode="numeric" data-set="${idx}" data-si="${si}" data-k="reps" value="${s.reps ?? ""}" aria-label="Powtórzenia, seria ${si + 1}">
      <input class="inp num" inputmode="decimal" data-set="${idx}" data-si="${si}" data-k="kg" value="${s.kg == null ? "" : kgFmt(s.kg)}" aria-label="Ciężar, seria ${si + 1}">
      <button class="btn tiny ghost" data-del-set="${idx}" data-si="${si}" aria-label="Usuń serię">✕</button></div>`).join("")}
    <button class="btn tiny" data-add-set="${idx}">+ Seria</button>
    <label class="small">Opis ciężaru (gdy nie w kg)<input class="inp" data-item="${idx}" data-k="load" value="${esc(it.load || "")}" placeholder="np. czerwona guma"></label>
    <label class="small">Notatka<input class="inp" data-item="${idx}" data-k="note" value="${esc(it.note || "")}"></label>
  </li>`;
}

function addExerciseForm() {
  const opts = Object.values(S.exercises).sort((a, b) => a.name.localeCompare(b.name, "pl"))
    .map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join("");
  return `<div class="add-ex">
    <label class="small" for="add-ex-sel">Dodaj ćwiczenie</label>
    <div class="line-edit"><select id="add-ex-sel" class="inp"><option value="">— wybierz z listy —</option>${opts}<option value="__new">+ Nowe ćwiczenie…</option></select>
    <button class="btn" data-add-item>Dodaj</button></div>
    <div id="new-ex" hidden class="line-edit">
      <input id="new-ex-name" class="inp" placeholder="Nazwa ćwiczenia">
      <select id="new-ex-part" class="inp">${PARTS.map((p) => `<option>${p}</option>`).join("")}</select></div>
  </div>`;
}

function reelForm(owner) {
  return `<form class="reel-form" data-reel-form="${esc(owner)}">
    <input class="inp" name="url" type="url" inputmode="url" placeholder="Wklej link do rolki (instagram.com/reel/…)" aria-label="Link do rolki">
    <button type="button" class="btn" data-paste>Wklej</button><button class="btn primary">Dodaj</button></form>`;
}

function welcomeCard() {
  if (Object.keys(S.days).length) return "";
  return `<section class="card share"><h3 class="first">Witaj!</h3>
    <p class="small">Masz plik z zapisanymi treningami (kopia <code>.json</code>)? Wczytaj go – uzupełni kalendarz, ćwiczenia, szablony i plan.</p>
    <div class="row-btns"><label class="btn primary">Wczytaj plik z treningami<input type="file" accept="application/json,.json" hidden data-import></label></div>
    <p class="muted tiny-txt" id="backup-msg">Możesz też zacząć od zera: wybierz dzień i dodaj trening.</p></section>`;
}

function viewCalendar() {
  return welcomeCard() + calendar() + nextTrainingCard() + dayView(ui.sel);
}

function exHistory(id) {
  return daysSorted().filter((d) => d.status === "done").map((d) => ({ d, it: d.items.find((x) => x.ex === id) })).filter((x) => x.it);
}

function chart(points) {
  const pts = points.filter((p) => p.v != null);
  if (pts.length < 2) return "";
  const W = 320, H = 120, P = 26;
  const vs = pts.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const x = (i) => P + (i / (pts.length - 1)) * (W - P * 2), y = (v) => 12 + (1 - (v - lo) / span) * (H - 40);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Najwyższy ciężar na treningu">
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="4" fill="var(--accent)"/>
      <text x="${x(i)}" y="${y(p.v) - 9}" text-anchor="middle" font-size="11" fill="var(--ink)">${kgFmt(p.v)}</text>
      <text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="var(--muted)">${shortDate(p.date)}</text>`).join("")}
  </svg>`;
}

function viewExercises() {
  if (ui.ex && S.exercises[ui.ex]) return viewExercise(ui.ex);
  const by = {};
  for (const e of Object.values(S.exercises)) (by[e.part] ||= []).push(e);
  return `<section class="card"><h2>Ćwiczenia</h2>
    <p class="muted small">Dotknij ćwiczenia, aby zobaczyć historię ciężarów i dodać rolkę z techniką.</p></section>
    ${PARTS.filter((p) => by[p]).map((p) => `<section class="card"><h3 class="first">${esc(p)}</h3><ul class="ex-list">
      ${by[p].sort((a, b) => a.name.localeCompare(b.name, "pl")).map((e) => {
        const h = exHistory(e.id), last = h.at(-1);
        const max = last ? Math.max(...last.it.sets.map((s) => s.kg ?? -1)) : -1;
        return `<li><button data-open-ex="${esc(e.id)}"><span>${esc(e.name)}${e.reels.length ? ` <span class="reel-dot">▶ ${e.reels.length}</span>` : ""}</span>
          <span class="muted small">${last ? `${max >= 0 ? kgFmt(max) + " kg · " : ""}${shortDate(last.d.date)}` : "jeszcze nie robione"}</span></button></li>`;
      }).join("")}</ul></section>`).join("")}`;
}

function viewExercise(id) {
  const e = S.exercises[id];
  const h = exHistory(id);
  const upcoming = daysSorted().filter((d) => d.status === "planned" && d.date >= today() && d.items.some((x) => x.ex === id)).slice(0, 4);
  const pts = h.map(({ d, it }) => ({ date: d.date, v: it.sets.some((s) => s.kg != null) ? Math.max(...it.sets.map((s) => s.kg ?? 0)) : null }));
  return `<section class="card">
    <button class="btn tiny ghost" data-back-ex>‹ Wszystkie ćwiczenia</button>
    <h2 style="margin-top:10px">${esc(e.name)}</h2>
    <div class="edit-meta">
      <label>Nazwa<input class="inp" data-ex-field="name" value="${esc(e.name)}"></label>
      <label>Partia ciała<select class="inp" data-ex-field="part">${PARTS.map((p) => `<option ${p === e.part ? "selected" : ""}>${p}</option>`).join("")}</select></label>
    </div>
  </section>
  <section class="card"><h3 class="first">Rolki z techniką</h3>
    ${e.reels.map((r, i) => reelEmbed(r, i, "ex:" + id)).join("") || `<p class="muted small">Wklej link do rolki z Instagrama albo udostępnij rolkę z Instagrama do tej aplikacji.</p>`}
    ${reelForm("ex:" + id)}</section>
  <section class="card"><h3 class="first">Postęp ciężaru</h3>
    ${chart(pts) || `<p class="muted small">Wykres pojawi się po co najmniej dwóch treningach z ciężarem.</p>`}
    <ul class="hist">${h.slice().reverse().map(({ d, it }) => `<li><button data-day="${d.date}">${esc(longDate(d.date))}</button><div class="sets">${setsSummary(it)}</div>${it.note ? `<p class="note">${esc(it.note)}</p>` : ""}</li>`).join("") || `<li class="muted">Brak wykonanych treningów.</li>`}</ul>
    ${upcoming.length ? `<h3>Zaplanowane</h3><ul class="hist">${upcoming.map((d) => { const it = d.items.find((x) => x.ex === id); return `<li><button data-day="${d.date}">${esc(longDate(d.date))}</button><div class="sets">${setsSummary(it)}${it.prog ? ` <span class="prog">▲ +${kgFmt(it.prog)}%</span>` : ""}</div></li>`; }).join("")}</ul>` : ""}
  </section>
  <section class="card"><h3 class="first">Notatki o technice</h3>
    <textarea class="inp area" data-ex-field="notes" placeholder="np. ustawienie siedziska, na co uważać">${esc(e.notes || "")}</textarea></section>`;
}

function viewMore() {
  const planned = Object.values(S.days).filter((d) => d.status === "planned" && d.date > today());
  const lastPlan = planned.map((d) => d.date).sort().at(-1);
  return `<section class="card"><h2>Plan i progresja</h2>
    <p>Plan powstaje z szablonów. Ciężary bierze z ostatniego <b>wykonanego</b> treningu danego ćwiczenia i co <b>6 treningów danej partii ciała</b> podnosi je o <b>5%</b> (zaokrąglone do 0,5 kg).</p>
    <p class="muted small">Przy małych ciężarach, np. hantlach 2–3 kg, 5% to mniej niż 0,5 kg, więc ciężar rośnie co kilka cykli. Ćwiczenia bez ciężaru w kg (guma, pusta sztanga) zostają bez zmian.</p>
    <p class="small">${planned.length ? `Zaplanowane treningi: <b>${planned.length}</b>, do ${esc(longDate(lastPlan))}.` : "Brak zaplanowanych treningów."}</p>
    <div class="row-btns"><button class="btn primary" data-replan>Zaplanuj 12 tygodni od jutra</button></div>
    <p class="muted tiny-txt">Treningi, które ręcznie zmieniono, zostają bez zmian.</p></section>
  <section class="card"><h3 class="first">Szablony</h3>
    <ul class="hist">${S.templates.map((t, i) => `<li><div class="sec-head"><span><b>${esc(t.name)}</b> · ${DNI[t.weekday]}</span>
      <span class="mini-btns"><select class="inp" data-tpl-wd="${i}" aria-label="Dzień tygodnia">${DNI.map((d, k) => `<option value="${k}" ${k === t.weekday ? "selected" : ""}>${d}</option>`).join("")}<option value="-1" ${t.weekday === -1 ? "selected" : ""}>bez planowania</option></select>
      <button class="btn tiny ghost" data-del-tpl="${i}">${ui.armed === "tpl" + i ? "Na pewno?" : "Usuń"}</button></span></div>
      <p class="muted small">${t.items.map((x) => esc(S.exercises[x.ex]?.name || x.ex)).join(", ")}</p></li>`).join("") || `<li class="muted">Brak szablonów. Otwórz trening i wybierz „Edytuj → Zapisz jako szablon”.</li>`}</ul></section>
  <section class="card"><h3 class="first">Instalacja na telefonie</h3>
    <p class="small"><b>Android:</b> zainstaluj plik <a href="https://github.com/fearmichu/gielda-bot/releases/download/apk/Trening.apk">Trening.apk</a> albo w Chrome wybierz ⋮ → „Zainstaluj aplikację”. Wtedy w Instagramie zadziała <b>Udostępnij → Trening</b>.</p>
    <p class="small"><b>iPhone:</b> otwórz tę stronę w Safari, dotknij <b>Udostępnij</b> (kwadrat ze strzałką) → <b>Do ekranu początkowego</b>. Rolki dodajesz przez „Kopiuj link” w Instagramie i przycisk „Wklej” w aplikacji.</p>
    <p class="muted tiny-txt">Dane w wersji z Safari, z Chrome i z APK są zapisywane osobno. Żeby je przenieść, użyj kopii zapasowej.</p></section>
  <section class="card"><h3 class="first">Kopia zapasowa</h3>
    <p class="small">Dane są zapisane tylko w tym telefonie. Rób co jakiś czas kopię, np. przed zmianą telefonu albo czyszczeniem danych przeglądarki.</p>
    <div class="row-btns"><button class="btn" data-export>Zapisz kopię (plik)</button>
      <label class="btn">Wczytaj kopię<input type="file" accept="application/json,.json" hidden data-import></label></div>
    <p class="muted tiny-txt" id="backup-msg"></p></section>`;
}

function render() {
  document.querySelectorAll(".tabs a").forEach((a) => a.setAttribute("aria-current", a.dataset.tab === ui.tab ? "page" : "false"));
  const v = $("#view");
  if (!S) { v.innerHTML = `<section class="card"><p class="muted">Ładuję…</p></section>`; return; }
  let html = "";
  if (!storageOk) html += `<section class="card warn">Nie udało się zapisać danych w pamięci telefonu. Zmiany mogą zniknąć po zamknięciu aplikacji.</section>`;
  if (ui.share) html += shareCard();
  html += { kalendarz: viewCalendar, cwiczenia: viewExercises, wiecej: viewMore }[ui.tab]();
  v.innerHTML = html;
  hydratePhotos();
  if (ui.lightbox) openLightbox(ui.lightbox);
}

function shareCard() {
  const opts = Object.values(S.exercises).sort((a, b) => a.name.localeCompare(b.name, "pl")).map((e) => `<option value="ex:${esc(e.id)}">Ćwiczenie: ${esc(e.name)}</option>`).join("");
  return `<section class="card share"><h3 class="first">Nowa rolka z Instagrama</h3>
    <p class="small muted" style="word-break:break-all">${esc(ui.share)}</p>
    <label class="small" for="share-target">Dodaj do</label>
    <select id="share-target" class="inp"><option value="day:${ui.sel}">Trening: ${esc(longDate(ui.sel))}</option>${opts}</select>
    <div class="row-btns"><button class="btn primary" data-share-save>Dodaj</button><button class="btn" data-share-cancel>Anuluj</button></div></section>`;
}

// ------------------------------------------------------------------ akcje
function owner(o) {
  const [kind, id] = [o.slice(0, o.indexOf(":")), o.slice(o.indexOf(":") + 1)];
  return kind === "day" ? S.days[id] : S.exercises[id];
}
function afterHistoryChange() { planFuture(12); }

function selectDay(date) {
  ui.sel = date; ui.month = date.slice(0, 7); ui.edit = false; ui.armed = null;
  if (ui.tab !== "kalendarz") { ui.tab = "kalendarz"; location.hash = "kalendarz"; }
  render();
  requestAnimationFrame(() => $("#day")?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

function openLightbox(id) {
  ui.lightbox = id;
  let lb = $("#lightbox");
  if (!lb) { lb = document.createElement("div"); lb.id = "lightbox"; document.body.appendChild(lb); }
  lb.innerHTML = `<div class="lb-in"><img alt="Zdjęcie z treningu"><div class="row-btns">
    <button class="btn danger" data-photo-del="${esc(id)}">${ui.armed === "ph" ? "Na pewno usunąć?" : "Usuń zdjęcie"}</button>
    <button class="btn primary" data-lb-close>Zamknij</button></div></div>`;
  photoUrl(id).then((u) => { if (u) lb.querySelector("img").src = u; });
  lb.hidden = false;
}
function closeLightbox() { ui.lightbox = null; const lb = $("#lightbox"); if (lb) lb.hidden = true; }

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button, [data-day]");
  if (!t) return;
  const ds = t.dataset;
  const d = S?.days[ui.sel];
  if (!t.matches("[data-del-day], [data-del-tpl], [data-photo-del]")) ui.armed = null;

  if ("paste" in ds) {
    const inp = t.closest("form").url;
    try { const txt = await navigator.clipboard.readText(); inp.value = firstUrl(txt) || txt.trim(); }
    catch { inp.focus(); inp.placeholder = "Przytrzymaj pole i wybierz „Wklej”"; }
    return;
  }
  if (ds.day) return selectDay(ds.day);
  if (ds.month) { const [y, m] = ui.month.split("-").map(Number); const dt = new Date(y, m - 1 + Number(ds.month), 1); ui.month = iso(dt).slice(0, 7); return render(); }
  if ("gotoToday" in ds) return selectDay(today());
  if ("newDay" in ds) {
    const tpl = S.templates.find((x) => x.id === ds.newDay);
    S.days[ui.sel] = { date: ui.sel, title: tpl ? tpl.name : "Trening", place: "", status: ui.sel <= today() ? "done" : "planned", custom: true,
      items: tpl ? tpl.items.map((x) => { const b = lastDone(x.ex, ui.sel); return { ex: x.ex, sets: Array.from({ length: x.sets }, (_, i) => ({ reps: x.reps, kg: b ? b.item.sets[Math.min(i, b.item.sets.length - 1)].kg : null })), note: "", ...(b?.item.load ? { load: b.item.load } : {}), ...(b?.item.perHand ? { perHand: true } : {}) }; }) : [],
      cardio: tpl ? [...(tpl.cardio || [])] : [], extras: [], notes: "", photos: [], reels: [] };
    ui.edit = true; save(); return render();
  }
  if ("status" in ds && d) { d.status = ds.status; d.custom = true; afterHistoryChange(); save(); return render(); }
  if ("edit" in ds) { ui.edit = !ui.edit; if (!ui.edit && d?.status === "done") { afterHistoryChange(); save(); } return render(); }
  if ("delDay" in ds) {
    if (ui.armed !== "del-day") { ui.armed = "del-day"; return render(); }
    for (const p of d.photos) DB.del("photos", p).catch(() => {});
    delete S.days[ui.sel]; ui.armed = null; ui.edit = false; afterHistoryChange(); save(); return render();
  }
  if ("saveTpl" in ds && d) {
    const id = uid();
    S.templates.push({ id, name: d.title || "Trening", weekday: parse(ui.sel).getDay(), items: d.items.map((x) => ({ ex: x.ex, sets: x.sets.length || 3, reps: x.sets[0]?.reps || 10 })), cardio: [...d.cardio] });
    save(); t.textContent = "Zapisano ✓"; return;
  }
  if (ds.addSet !== undefined && d) { const it = d.items[ds.addSet]; it.sets.push({ ...(it.sets.at(-1) || { reps: 10, kg: null }), warm: false }); d.custom = true; save(); return render(); }
  if (ds.delSet !== undefined && d) { d.items[ds.delSet].sets.splice(ds.si, 1); d.custom = true; save(); return render(); }
  if (ds.delItem !== undefined && d) { d.items.splice(ds.delItem, 1); d.custom = true; save(); return render(); }
  if (ds.move !== undefined && d) {
    const i = Number(ds.move), j = i + Number(ds.dir);
    if (j >= 0 && j < d.items.length) { [d.items[i], d.items[j]] = [d.items[j], d.items[i]]; d.custom = true; save(); }
    return render();
  }
  if ("addItem" in ds && d) {
    let id = $("#add-ex-sel").value;
    if (id === "__new") {
      const name = $("#new-ex-name").value.trim();
      if (!name) return $("#new-ex-name").focus();
      id = uid(); S.exercises[id] = { id, name, part: $("#new-ex-part").value, reels: [], notes: "" };
    }
    if (!id) return;
    const b = lastDone(id, ui.sel);
    d.items.push({ ex: id, sets: b ? b.item.sets.map((s) => ({ ...s })) : [{ reps: 10, kg: null }, { reps: 10, kg: null }, { reps: 10, kg: null }], note: "", ...(b?.item.perHand ? { perHand: true } : {}) });
    d.custom = true; save(); return render();
  }
  if (ds.addLine && d) { d[ds.addLine].push(""); d.custom = true; save(); render(); return document.querySelector(`[data-line="${ds.addLine}"][data-i="${d[ds.addLine].length - 1}"]`)?.focus(); }
  if (ds.delLine && d) { d[ds.delLine].splice(ds.i, 1); d.custom = true; save(); return render(); }
  if (ds.openEx) { ui.tab = "cwiczenia"; ui.ex = ds.openEx; location.hash = "cwiczenia"; render(); return window.scrollTo(0, 0); }
  if ("backEx" in ds) { ui.ex = null; return render(); }
  if (ds.delReel !== undefined) { owner(ds.owner).reels.splice(ds.delReel, 1); save(); return render(); }
  if (ds.photoOpen) return openLightbox(ds.photoOpen);
  if ("lbClose" in ds) return closeLightbox();
  if (ds.photoDel) {
    if (ui.armed !== "ph") { ui.armed = "ph"; return openLightbox(ds.photoDel); }
    for (const day of Object.values(S.days)) day.photos = day.photos.filter((p) => p !== ds.photoDel);
    await DB.del("photos", ds.photoDel).catch(() => {});
    ui.armed = null; closeLightbox(); save(); return render();
  }
  if ("replan" in ds) { planFuture(12); save(); render(); return; }
  if (ds.delTpl !== undefined) {
    if (ui.armed !== "tpl" + ds.delTpl) { ui.armed = "tpl" + ds.delTpl; return render(); }
    S.templates.splice(ds.delTpl, 1); ui.armed = null; planFuture(12); save(); return render();
  }
  if ("export" in ds) return exportBackup();
  if ("shareSave" in ds) {
    const o = owner($("#share-target").value);
    if (o) { (o.reels ||= []).push(ui.share); save(); }
    ui.share = null; history.replaceState(null, "", location.pathname + location.hash); return render();
  }
  if ("shareCancel" in ds) { ui.share = null; history.replaceState(null, "", location.pathname + location.hash); return render(); }
});

document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-reel-form]");
  if (!f) return;
  e.preventDefault();
  const url = firstUrl(f.url.value.trim()) || f.url.value.trim();
  if (!url) return;
  owner(f.dataset.reelForm).reels.push(url);
  save(); render();
});

document.addEventListener("input", (e) => {
  const el = e.target, ds = el.dataset, d = S?.days[ui.sel];
  if (ds.field && d) { d[ds.field] = el.value; if (ds.field !== "notes") d.custom = true; return saveSoon(); }
  if (ds.line && d) { d[ds.line][ds.i] = el.value; d.custom = true; return saveSoon(); }
  if (ds.set !== undefined && d) {
    const raw = el.value.replace(",", ".").trim();
    const v = raw === "" ? null : Number(raw);
    if (raw !== "" && Number.isNaN(v)) return;
    d.items[ds.set].sets[ds.si][ds.k] = v; d.custom = true; return saveSoon();
  }
  if (ds.item !== undefined && d) { d.items[ds.item][ds.k] = el.value; d.custom = true; return saveSoon(); }
  if (ds.exField && ui.ex) { S.exercises[ui.ex][ds.exField] = el.value; return saveSoon(); }
});

document.addEventListener("change", async (e) => {
  const el = e.target, ds = el.dataset;
  if (el.id === "add-ex-sel") { $("#new-ex").hidden = el.value !== "__new"; return; }
  if (ds.exField === "part") { S.exercises[ui.ex].part = el.value; planFuture(12); save(); return; }
  if (ds.tplWd !== undefined) { S.templates[ds.tplWd].weekday = Number(el.value); planFuture(12); save(); return render(); }
  if ("addPhoto" in ds) {
    const d = S.days[ui.sel];
    for (const f of el.files) {
      const id = uid();
      const blob = await shrink(f);
      try { await DB.put("photos", id, { blob, date: ui.sel }); d.photos.push(id); } catch { storageOk = false; }
    }
    save(); return render();
  }
  if ("import" in ds && el.files[0]) return importBackup(el.files[0]);
});

// ------------------------------------------------------------------ kopia zapasowa
const blobToData = (b) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function exportBackup() {
  const msg = $("#backup-msg");
  msg.textContent = "Przygotowuję plik…";
  const photos = {};
  for (const k of await DB.keys("photos")) { const rec = await DB.get("photos", k); if (rec) photos[k] = { date: rec.date, data: await blobToData(rec.blob) }; }
  const text = JSON.stringify({ app: "dziennik-treningow", exported: new Date().toISOString(), state: S, photos });
  const name = `trening-kopia-${today()}.json`;
  if (window.AndroidBridge?.saveFile) { // aplikacja APK: systemowe okno „Zapisz jako”
    window.AndroidBridge.saveFile(name, text);
    msg.textContent = "Wybierz, gdzie zapisać plik kopii.";
    return;
  }
  const blob = new Blob([text], { type: "application/json" });
  const file = new File([blob], name, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); msg.textContent = "Kopia gotowa."; return; } catch { /* użytkownik anulował – spróbuj pobrać */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  msg.textContent = `Zapisano plik ${name} (folder Pobrane).`;
}
async function importBackup(file) {
  const msg = $("#backup-msg");
  try {
    const data = JSON.parse(await file.text());
    if (!data.state?.days) throw new Error("to nie jest kopia tej aplikacji");
    await DB.clear("photos");
    for (const [k, p] of Object.entries(data.photos || {})) await DB.put("photos", k, { date: p.date, blob: await (await fetch(p.data)).blob() });
    S = data.state; photoUrls.clear(); planFuture(12); await save(); render();
    const m = $("#backup-msg"); if (m) m.textContent = "Wczytano kopię.";
  } catch (err) { msg.textContent = `Nie udało się wczytać kopii: ${err.message}`; }
}

// ------------------------------------------------------------------ start
function route() {
  const h = location.hash.slice(1);
  ui.tab = ["kalendarz", "cwiczenia", "wiecej"].includes(h) ? h : "kalendarz";
  if (ui.tab !== "cwiczenia") ui.ex = null;
  closeLightbox();
  render();
}
window.addEventListener("hashchange", route);

async function start() {
  const q = new URLSearchParams(location.search);
  const shared = firstUrl([q.get("url"), q.get("text"), q.get("title")].filter(Boolean).join(" "));
  if (shared) ui.share = shared;
  try { await DB.open(); S = await DB.get("kv", "state"); } catch { storageOk = false; }
  if (!S) {
    try { S = fromSeed(await (await fetch("seed.json", { cache: "no-store" })).json()); }
    catch { S = fromSeed({ exercises: [], days: [], templates: [] }); }
    planFuture(12);
    await save();
  }
  navigator.storage?.persist?.().catch(() => {});
  route();
}
start();

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
