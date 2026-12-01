/* Wall Street Dziś – aplikacja (PWA) wyświetlająca raporty generowane przez bota. */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const DNI = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const MIES = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia",
  "września", "października", "listopada", "grudnia"];
const TABS = ["dzis", "spolki", "prognoza", "newsy", "historia"];

const state = { latest: null, report: null, index: [], tab: "dzis", newsFilter: "all", error: null, picker: false };

// ------------------------------------------------------------ ustawienia użytkownika (zapamiętane na telefonie)
const PREFS_KEY = "wsd.prefs";
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } })();
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* brak pamięci – trudno */ } };
prefs.lang = prefs.lang || "pl";

function watchList(r) {
  const avail = new Set((r?.stocks || []).map((s) => s.ticker));
  return (prefs.watch ?? r?.default_watchlist ?? []).filter((t) => avail.has(t));
}
const hasTr = (r) => (r?.news || []).some((n) => n.title_tr) || (r?.stocks || []).some((s) => s.news.some((n) => n.title_tr));
const newsTitle = (n) => (prefs.lang !== "en" && n.title_tr ? n.title_tr : n.title);

// ------------------------------------------------------------ formatowanie
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d = 2) => (x == null || Number.isNaN(x) ? "–" : x.toLocaleString("pl-PL", { minimumFractionDigits: d, maximumFractionDigits: d }));
const pct = (x, d = 2) => (x == null ? "–" : (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x), d) + "%");
const pp = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x * 100), 1) + " pp";
const cls = (x, t = 0.05) => (x == null ? "flat" : x > t ? "up" : x < -t ? "down" : "flat");
const pill = (x, txt) => `<span class="pill ${cls(x)}">${txt ?? pct(x)}</span>`;
const parseDay = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const longDay = (s) => { const d = parseDay(s); return `${DNI[d.getDay()]}, ${d.getDate()} ${MIES[d.getMonth()]}`; };
const shortDay = (s) => { const d = parseDay(s); return `${d.getDate()} ${MIES[d.getMonth()].slice(0, 3)}`; };
const timeAgo = (iso) => {
  const h = (Date.now() - new Date(iso).getTime()) / 36e5;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min temu`;
  if (h < 24) return `${Math.round(h)} godz. temu`;
  return new Date(iso).toLocaleDateString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const DIR = { up: "Wzrost", down: "Spadek", flat: "Bez przewagi" };

// ------------------------------------------------------------ mini-Markdown (komentarz AI)
function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])[_*]([^_*\n]+)[_*](?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function md(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  let out = "", list = null, para = [], table = [];
  const flushP = () => { if (para.length) { out += `<p>${inline(para.join(" "))}</p>`; para = []; } };
  const flushL = () => { if (list) { out += `</${list}>`; list = null; } };
  const flushT = () => {
    if (!table.length) return;
    const rows = table.filter((r) => !/^\|?\s*:?-{2,}/.test(r)).map((r) => r.replace(/^\||\|$/g, "").split("|"));
    out += `<div class="tbl"><table>${rows.map((r, i) => `<tr>${r.map((c) => i ? `<td>${inline(c.trim())}</td>` : `<th>${inline(c.trim())}</th>`).join("")}</tr>`).join("")}</table></div>`;
    table = [];
  };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (/^\s*\|/.test(l)) { flushP(); flushL(); table.push(l.trim()); continue; }
    flushT();
    let m;
    if (!l.trim()) { flushP(); flushL(); continue; }
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { flushP(); flushL(); const n = Math.max(2, m[1].length + 1); out += `<h${n}>${inline(m[2])}</h${n}>`; continue; }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flushP(); flushL(); continue; }
    if ((m = l.match(/^\s*[-*•]\s+(.*)/)) || (m = l.match(/^\s*\d+[.)]\s+(.*)/))) {
      flushP();
      const t = /^\s*\d/.test(l) ? "ol" : "ul";
      if (list !== t) { flushL(); out += `<${t}>`; list = t; }
      out += `<li>${inline(m[1])}</li>`;
      continue;
    }
    flushL(); para.push(l.trim());
  }
  flushP(); flushL(); flushT();
  return out;
}

// ------------------------------------------------------------ wykresy
function sparkline(points, gid = "sg", unit = "pkt") {
  if (!points?.length) return "";
  const W = 300, H = 84, vals = points.map((p) => p.c);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const x = (i) => (i / (vals.length - 1)) * W, y = (v) => 6 + (1 - (v - lo) / span) * (H - 12);
  const d = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const up = vals.at(-1) >= vals[0];
  const color = up ? "var(--up)" : "var(--down)";
  const lx = x(vals.length - 1), ly = y(vals.at(-1));
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="S&P 500 – ostatnie ${vals.length} sesji">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <line x1="0" x2="${W}" y1="${y(vals[0]).toFixed(1)}" y2="${y(vals[0]).toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
    <path d="${d}L${W},${H}L0,${H}Z" fill="url(#${gid})"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    <circle cx="${lx}" cy="${ly}" r="3.5" fill="${color}"/>
  </svg>
  <div class="spark-axis"><span>${shortDay(points[0].d)}</span><span>${fmt(lo, 0)} – ${fmt(hi, 0)} ${unit}</span><span>${shortDay(points.at(-1).d)}</span></div>`;
}

function gauge(p, dir) {
  const color = dir === "up" ? "var(--up)" : dir === "down" ? "var(--down)" : "var(--accent)";
  return `<svg class="gauge" viewBox="0 0 200 132" role="img" aria-label="Prawdopodobieństwo wzrostu ${Math.round(p * 100)}%">
    <path d="M20 104 A80 80 0 0 1 180 104" fill="none" stroke="var(--surface-2)" stroke-width="16" stroke-linecap="round" pathLength="100"/>
    <path d="M20 104 A80 80 0 0 1 180 104" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="round" pathLength="100" stroke-dasharray="${(p * 100).toFixed(1)} 100"/>
    <line x1="100" y1="18" x2="100" y2="30" stroke="var(--muted)" stroke-width="2"/>
    <text x="20" y="128" font-size="10" fill="var(--muted)" text-anchor="middle">0%</text>
    <text x="180" y="128" font-size="10" fill="var(--muted)" text-anchor="middle">100%</text>
  </svg>`;
}

function divBars(items, scale, valueFmt = pct) {
  return `<div class="bars">${items.map((it) => {
    const w = Math.min(50, (Math.abs(it.v) / scale) * 50);
    return `<div class="bar"><span class="lbl" title="${esc(it.label)}">${esc(it.label)}</span>
      <span class="track"><span class="fill ${it.v >= 0 ? "up" : "down"}" style="width:${w.toFixed(1)}%"></span></span>
      <span class="v ${cls(it.v, 0)}">${valueFmt(it.v)}</span></div>`;
  }).join("")}</div>`;
}

const rowsList = (rows, bp = ["^TNX"]) => `<div class="rows">${rows.map((r) => {
  const isBp = bp.includes(r.ticker);
  const day = isBp ? pill(r.chg_bp, `${r.chg_bp > 0 ? "+" : ""}${fmt(r.chg_bp, 1)} pb`) : pill(r.chg);
  return `<div class="row"><span class="name">${esc(r.name)}<small>tydzień ${pct(r.w)} · YTD ${pct(r.ytd, 1)}</small></span>
    <span class="val">${fmt(r.close)}</span>${day}</div>`;
}).join("")}</div>`;

// ------------------------------------------------------------ widoki
function viewToday(r) {
  const spx = r.indices.find((x) => x.ticker === "^GSPC");
  const others = r.indices.filter((x) => x.ticker !== "^GSPC");
  const scale = Math.max(1, ...r.sectors.map((s) => Math.abs(s.chg)));
  const mover = (x) => `<div class="row"><span class="name">${esc(x.name)}<small>${esc(x.ticker)}</small></span><span class="val">${fmt(x.close)}</span>${pill(x.chg)}</div>`;
  return `
  <section class="card hero">
    <div class="hero-row">
      <div><div class="label">S&P 500 · zamknięcie ${esc(shortDay(r.session))}</div>
        <div class="big num">${fmt(spx?.close)}</div>
        <div class="chg ${cls(spx?.chg)}">${pct(spx?.chg)} <span class="muted small">· miesiąc ${pct(spx?.m)}</span></div></div>
      <div class="small muted" style="text-align:right">Rosło ${r.breadth.up} z ${r.breadth.total}<br>obserwowanych spółek</div>
    </div>
    ${sparkline(r.spx_chart)}
    <p class="narr">${esc(r.narrative)}</p>
  </section>
  ${(() => {
    const by = Object.fromEntries((r.stocks || []).map((s) => [s.ticker, s]));
    const sel = watchList(r).map((t) => by[t]);
    if (!sel.length) return "";
    return `<section class="card"><h2 class="sec-title"><span>Moje spółki</span><a href="#spolki" class="small" style="color:var(--accent)">wszystkie →</a></h2>
      <div class="rows">${sel.map((x) => `<a class="mini-row" href="#spolki"><span class="name">${esc(x.name)} <span class="tick">${esc(x.ticker)}</span></span><span class="val num">${fmt(x.close)}</span>${pill(x.chg)}</a>`).join("")}</div></section>`;
  })()}
  <section class="card"><h2 class="sec-title"><span>Indeksy</span><span>dzień</span></h2>${rowsList(others)}</section>
  <section class="card"><h2 class="sec-title"><span>Sektory S&P 500</span><span>dzień</span></h2>
    ${divBars(r.sectors.map((s) => ({ label: s.name, v: s.chg })), scale)}</section>
  <div class="two">
    <section class="card"><h2 class="sec-title"><span>Najwięcej zyskały</span></h2><div class="rows">${r.gainers.map(mover).join("")}</div></section>
    <section class="card"><h2 class="sec-title"><span>Najwięcej straciły</span></h2><div class="rows">${r.losers.map(mover).join("")}</div></section>
  </div>
  <section class="card"><h2 class="sec-title"><span>Kontrakty, obligacje, surowce</span><span>dzień</span></h2>${rowsList(r.macro)}</section>`;
}

function viewForecast(r) {
  const f = r.forecast, t = f.technicals || {};
  const comps = Object.entries(f.components || {}).map(([k, v]) => ({ label: k, v }));
  const piv = f.pivots || {};
  const rungs = [["R2", piv.R2, "res"], ["R1", piv.R1, "res"], ["Pivot", piv.Pivot, ""], ["S1", piv.S1, "sup"], ["S2", piv.S2, "sup"]];
  const ladder = [];
  let placed = false;
  for (const [k, v, c] of rungs) {
    if (!placed && f.last_close >= v) { ladder.push(`<div class="rung now"><span class="tag">Kurs</span><span>ostatnie zamknięcie</span><span class="val">${fmt(f.last_close)}</span></div>`); placed = true; }
    ladder.push(`<div class="rung ${c}"><span class="tag">${k}</span><span class="muted small">${c === "res" ? "opór" : c === "sup" ? "wsparcie" : "punkt odniesienia"}</span><span class="val">${fmt(v)}</span></div>`);
  }
  if (!placed) ladder.push(`<div class="rung now"><span class="tag">Kurs</span><span>ostatnie zamknięcie</span><span class="val">${fmt(f.last_close)}</span></div>`);
  const rsi = t["RSI(14)"];
  const streak = t["Seria sesji"] || 0;
  return `
  <section class="card gauge-wrap">
    <h2 class="sec-title" style="justify-content:center"><span>S&P 500 · ${esc(longDay(r.next_session))}</span></h2>
    ${gauge(f.prob, f.direction)}
    <div class="gauge-val num">${Math.round(f.prob * 100)}%</div>
    <div class="gauge-cap">szansa na wzrost indeksu</div>
    <div class="dir ${f.direction}">${DIR[f.direction]}</div>
  </section>
  <section class="card"><h2 class="sec-title"><span>Z czego wynika prognoza</span><span>wpływ</span></h2>
    <div class="comp">${divBars(comps, 0.1, pp)}</div>
    ${f.futures_move != null ? `<p class="small muted" style="margin-top:10px">Kontrakty na S&P 500 od zamknięcia sesji: <b class="${cls(f.futures_move)}">${pct(f.futures_move)}</b></p>` : ""}
  </section>
  <section class="card"><h2 class="sec-title"><span>Oczekiwany zakres</span><span>±1σ = ${fmt(f.sigma_pct)}%</span></h2>
    <div class="kv"><div><span>Dół zakresu</span><b>${fmt(f.range_low)}</b></div><div><span>Góra zakresu</span><b>${fmt(f.range_high)}</b></div></div>
    <p class="small muted" style="margin-top:10px">Około 2 na 3 sesje kończą się w tym przedziale.</p>
  </section>
  <section class="card"><h2 class="sec-title"><span>Poziomy techniczne</span><span>pivot klasyczny</span></h2><div class="ladder">${ladder.join("")}</div></section>
  <section class="card"><h2 class="sec-title"><span>Technika S&P 500</span></h2>
    <div class="kv">
      <div><span>RSI (14)</span><b>${fmt(rsi, 1)}</b><span>${rsi >= 70 ? "wykupienie" : rsi <= 30 ? "wyprzedanie" : "strefa neutralna"}</span></div>
      <div><span>Seria sesji</span><b class="${cls(streak)}">${streak > 0 ? "+" : ""}${streak}</b><span>${streak > 0 ? "wzrostowych z rzędu" : streak < 0 ? "spadkowych z rzędu" : "brak serii"}</span></div>
      <div><span>Kurs vs SMA50</span><b class="${cls(t["Kurs vs SMA50"])}">${pct(t["Kurs vs SMA50"])}</b></div>
      <div><span>Kurs vs SMA200</span><b class="${cls(t["Kurs vs SMA200"])}">${pct(t["Kurs vs SMA200"])}</b></div>
    </div>
  </section>
  <section class="card"><h2 class="sec-title"><span>Skuteczność modelu</span><span>${f.n_test} sesji testowych</span></h2>
    <div class="kv">
      <div><span>Trafność kierunku</span><b>${fmt(f.accuracy * 100, 1)}%</b></div>
      <div><span>„Zawsze wzrost”</span><b>${fmt(f.baseline * 100, 1)}%</b></div>
    </div>
    <p class="small muted" style="margin-top:10px">Przy wyraźniejszych sygnałach (${fmt(f.confident_share * 100, 0)}% dni) trafność ${fmt(f.confident_accuracy * 100, 1)}%. Kierunek jednej sesji jest w dużej mierze losowy, więc traktuj prognozę jako lekką przewagę, nie pewność.</p>
  </section>
  ${r.signals?.length ? `<section class="card"><h2 class="sec-title"><span>Sygnały na spółkach</span></h2>${r.signals.map((s) => `
    <div class="sig"><div class="sig-head"><span>${esc(s.name)} <span class="tick">${esc(s.ticker)}</span></span><span class="small muted">RSI ${fmt(s.rsi, 0)} · trend ${esc(s.trend)}</span></div>
    <div class="chips">${s.signals.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}</div></div>`).join("")}</section>` : ""}
  ${r.ai_text ? `<section class="card"><h2 class="sec-title"><span>Komentarz analityka AI</span><span>Claude</span></h2><div class="md">${md(r.ai_text)}</div></section>` : ""}
  <p class="note">Informacja edukacyjna, nie rekomendacja inwestycyjna.</p>`;
}

function newsList(items, empty = "Brak nagłówków.") {
  return `<div class="news">${items.map((n) => `
      <a href="${esc(n.link)}" target="_blank" rel="noopener"><span class="dot ${cls(n.sentiment, 0.2)}"></span>
        <span><span class="t">${esc(newsTitle(n))}</span>
        <div class="m">${esc(n.source)} · ${timeAgo(n.published)}${n.tickers.map((t) => `<span class="tick">${esc(t)}</span>`).join("")}</div></span></a>`).join("") || `<p class="muted">${esc(empty)}</p>`}</div>`;
}

const langSwitch = (r) => hasTr(r) ? `<div class="seg" role="group" aria-label="Język nagłówków">
  <button data-lang="pl" aria-pressed="${prefs.lang !== "en"}">PL</button><button data-lang="en" aria-pressed="${prefs.lang === "en"}">EN</button></div>` : "";

function viewStocks(r) {
  if (!r.stocks?.length) return `<section class="card empty"><h2>Brak danych o spółkach</h2><p class="muted">Ten raport powstał przed dodaniem wyboru spółek. Dane pojawią się po następnym raporcie.</p></section>`;
  if (state.picker) return viewPicker(r);
  const by = Object.fromEntries(r.stocks.map((s) => [s.ticker, s]));
  const sel = watchList(r).map((t) => by[t]);
  const head = `<section class="card"><div class="head-row"><div><h2>Moje spółki</h2>
      <p class="small muted">${sel.length ? `${sel.length} z ${r.stocks.length} dostępnych` : "Nie wybrałeś jeszcze żadnej spółki."}</p></div>
      <div style="display:flex;gap:8px;align-items:center">${langSwitch(r)}<button class="btn primary" data-picker="open">Wybierz spółki</button></div></div></section>`;
  return head + sel.map((s) => `
  <section class="card stock">
    <div class="stock-head">
      <div><div class="sname">${esc(s.name)} <span class="tick">${esc(s.ticker)}</span></div><div class="big2">${fmt(s.close)}</div></div>
      <div style="text-align:right">${pill(s.chg)}<div class="small muted" style="margin-top:4px">tydzień ${pct(s.w)}</div></div>
    </div>
    ${sparkline(s.spark, "g" + s.ticker.replace(/[^A-Za-z0-9]/g, ""), "USD")}
    <div class="kv kv4">
      <div><span>Miesiąc</span><b class="${cls(s.m)}">${pct(s.m, 1)}</b></div>
      <div><span>Od początku roku</span><b class="${cls(s.ytd)}">${pct(s.ytd, 1)}</b></div>
      <div><span>RSI (14)</span><b>${fmt(s.rsi, 0)}</b></div>
      <div><span>Trend</span><b style="font-family:var(--f-body)">${esc(s.trend || "–")}</b></div>
    </div>
    ${s.signals?.length ? `<div class="chips">${s.signals.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}</div>` : ""}
    ${s.news.length ? newsList(s.news) : `<div class="news"><p class="small muted">Brak świeżych newsów o tej spółce.</p></div>`}
  </section>`).join("");
}

function viewPicker(r) {
  const chosen = new Set(watchList(r));
  const all = [...r.stocks].sort((a, b) => (chosen.has(b.ticker) - chosen.has(a.ticker)) || a.name.localeCompare(b.name, "pl"));
  return `<section class="card">
    <div class="head-row"><h2>Wybierz spółki</h2><button class="btn primary" data-picker="close">Gotowe</button></div>
    <label for="stock-search" class="small muted" style="display:block;margin-top:10px">Szukaj po nazwie lub tickerze</label>
    <input id="stock-search" class="search" type="search" placeholder="np. Apple albo NVDA" autocomplete="off">
    <p class="small muted" id="pick-count">Wybrano: ${chosen.size}</p>
    <div class="pick-list">${all.map((s) => `
      <label class="pick" data-q="${esc((s.name + " " + s.ticker).toLowerCase())}">
        <input type="checkbox" value="${esc(s.ticker)}" ${chosen.has(s.ticker) ? "checked" : ""}>
        <span class="name">${esc(s.name)}<small>${esc(s.ticker)}</small></span>${pill(s.chg)}
      </label>`).join("")}</div>
    <p class="small muted" style="margin-top:12px">Brakuje spółki? Dopisz ją w pliku <code>config.py</code> w repozytorium – pojawi się po następnym raporcie.</p>
  </section>`;
}

function viewNews(r) {
  const s = r.news_stats || {};
  if (!s.count) return `<section class="card empty"><h2>Brak newsów</h2><p class="muted">Bot nie pobrał nagłówków przy tym raporcie.</p></section>`;
  const mood = s.avg_sentiment;
  const word = mood > 0.05 ? "pozytywne" : mood < -0.05 ? "negatywne" : "neutralne";
  const f = state.newsFilter;
  const mine = new Set(watchList(r));
  let items;
  if (f === "mine") {
    const seen = new Set();
    items = [...r.news.filter((n) => n.tickers.some((t) => mine.has(t))), ...(r.stocks || []).filter((s) => mine.has(s.ticker)).flatMap((s) => s.news)]
      .filter((n) => !seen.has(n.title) && seen.add(n.title))
      .sort((a, b) => new Date(b.published) - new Date(a.published));
  } else {
    items = r.news.filter((n) => f === "all" || (f === "pos" ? n.sentiment > 0.2 : f === "neg" ? n.sentiment < -0.2 : n.themes.includes(f)));
  }
  const btn = (k, l) => `<button class="chip" data-filter="${esc(k)}" aria-pressed="${f === k}">${esc(l)}</button>`;
  return `
  <section class="card"><h2 class="sec-title"><span>Nastroje w newsach</span><span>${s.count} nagłówków</span></h2>
    <h2>${word[0].toUpperCase() + word.slice(1)}</h2>
    <div class="meter" role="img" aria-label="Wydźwięk ${fmt(mood, 2)} w skali od −1 do +1"><i style="left:${((mood + 1) / 2 * 100).toFixed(1)}%"></i></div>
    <div class="meter-axis"><span>negatywne</span><span class="num">${fmt(mood, 2)}</span><span>pozytywne</span></div>
    <p class="small muted" style="margin-top:8px">${s.positive} pozytywnych · ${s.negative} negatywnych · ocena automatyczna na podstawie słów w tytule</p>
    ${s.companies?.length ? `<div class="chips">${s.companies.map(([t, n]) => `<span class="chip"><b>${esc(t)}</b> ${n}×</span>`).join("")}</div>` : ""}
  </section>
  <section class="card">
    <div class="list-tools"><span class="small muted">${hasTr(r) ? (prefs.lang === "en" ? "Oryginalne nagłówki" : "Nagłówki przetłumaczone automatycznie") : ""}</span>${langSwitch(r)}</div>
    <div class="chips" style="margin:0 0 12px">${btn("all", "Wszystkie")}${r.stocks?.length ? btn("mine", "Moje spółki") : ""}${btn("pos", "Pozytywne")}${btn("neg", "Negatywne")}${(s.themes || []).map(([t]) => btn(t, t)).join("")}</div>
    ${newsList(items, "Brak nagłówków dla tego filtra.")}
  </section>`;
}

function viewHistory() {
  const e = state.index;
  if (!e.length) return `<section class="card empty"><h2>Historia jest pusta</h2><p class="muted">Pojawi się po kolejnych raportach.</p></section>`;
  const settled = e.filter((x) => x.hit != null);
  const hits = settled.filter((x) => x.hit).length;
  return `
  <section class="card"><h2 class="sec-title"><span>Jak sprawdzały się prognozy</span><span>${e.length} raportów</span></h2>
    ${settled.length ? `<div class="stat-big">${fmt((hits / settled.length) * 100, 0)}%</div>
      <p class="small muted">trafionych kierunków: ${hits} z ${settled.length} rozliczonych prognoz (bez dni „bez przewagi”).</p>`
      : `<p class="muted">Prognozy rozliczają się po kolejnej sesji. Wynik pojawi się tutaj.</p>`}
  </section>
  <section class="card"><h2 class="sec-title"><span>Raporty</span><span>dotknij, aby otworzyć</span></h2>
    <div class="hist">${e.map((x) => `
      <button data-date="${esc(x.date)}" aria-label="Otwórz raport z ${esc(longDay(x.date))}">
        <span class="d">${esc(longDay(x.date))}<small>prognoza: ${DIR[x.direction]} · ${Math.round(x.prob * 100)}%${x.demo ? " · demo" : ""}</small></span>
        <span class="pill ${x.direction}">${x.direction === "up" ? "▲" : x.direction === "down" ? "▼" : "◆"}</span>
        <span class="val num ${cls(x.actual, 0)}" style="min-width:4.5em;text-align:right">${x.actual == null ? "…" : pct(x.actual)}</span>
        <span class="res-mark ${x.hit === true ? "ok" : x.hit === false ? "bad" : ""}">${x.hit === true ? "✓" : x.hit === false ? "✗" : "–"}</span>
      </button>`).join("")}</div>
  </section>`;
}

function viewEmpty() {
  const offline = state.error && !navigator.onLine;
  return `<section class="card empty">
    <h2>${offline ? "Brak połączenia" : "Nie ma jeszcze raportu"}</h2>
    ${offline ? `<p class="muted">Połącz się z internetem i odśwież.</p>` : `
    <p class="muted">Aplikacja pokazuje raporty, które bot zapisuje w folderze <code>docs/data</code>.</p>
    <ol class="small"><li>Na GitHubie otwórz zakładkę <b>Actions</b>.</li><li>Wybierz <b>Raport giełdowy</b> → <b>Run workflow</b>.</li><li>Po kilku minutach odśwież tę stronę.</li></ol>`}
  </section>`;
}

// ------------------------------------------------------------ sterowanie
function render() {
  const r = state.report;
  document.querySelectorAll(".tabs a").forEach((a) => a.setAttribute("aria-current", a.dataset.tab === state.tab ? "page" : "false"));
  const sub = $("#subtitle"), banner = $("#banner");
  if (!r) {
    sub.textContent = state.error ? "Brak danych" : "Ładuję raport…";
    banner.hidden = true;
    $("#view").innerHTML = state.error || state.tab !== "historia" ? viewEmpty() : viewHistory();
    return;
  }
  sub.textContent = `Sesja: ${longDay(r.session)}${r.session_state === "intraday" ? " · w trakcie" : ""}`;
  const archived = state.latest && r.session !== state.latest.session;
  const notes = [];
  if (r.demo) notes.push("Tryb demo – dane przykładowe, nie prawdziwe notowania.");
  if (archived) notes.push(`Archiwum z ${longDay(r.session)}.`);
  banner.hidden = !notes.length;
  banner.className = "banner" + (r.demo ? " demo" : "");
  banner.innerHTML = notes.length ? `<span>${esc(notes.join(" "))}</span>${archived ? `<button class="btn" id="back-latest">Wróć do najnowszego</button>` : ""}` : "";
  const v = { dzis: viewToday, spolki: viewStocks, prognoza: viewForecast, newsy: viewNews, historia: viewHistory }[state.tab];
  $("#view").innerHTML = v(r);
}

async function getJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function load() {
  const btn = $("#refresh");
  btn.classList.add("spin");
  try {
    const [latest, idx] = await Promise.all([getJSON("data/latest.json"), getJSON("data/index.json").catch(() => ({ entries: [] }))]);
    const showingArchive = state.report && state.latest && state.report.session !== state.latest.session;
    state.latest = latest;
    state.index = idx.entries || [];
    if (!showingArchive) state.report = latest;
    state.error = null;
  } catch (err) {
    state.error = err;
  } finally {
    btn.classList.remove("spin");
    render();
  }
}

async function openReport(date) {
  try {
    state.report = date === state.latest?.session ? state.latest : await getJSON(`data/reports/${date}.json`);
    location.hash = "dzis";
    window.scrollTo(0, 0);
    render();
  } catch {
    $("#banner").hidden = false;
    $("#banner").textContent = "Brak zapisanego raportu z tego dnia.";
  }
}

function route() {
  const h = location.hash.slice(1);
  state.tab = TABS.includes(h) ? h : "dzis";
  state.picker = false;
  render();
  window.scrollTo(0, 0);
}

document.addEventListener("click", (e) => {
  const lg = e.target.closest("[data-lang]");
  if (lg) { prefs.lang = lg.dataset.lang; savePrefs(); render(); return; }
  const pk = e.target.closest("[data-picker]");
  if (pk) { state.picker = pk.dataset.picker === "open"; render(); window.scrollTo(0, 0); return; }
  const f = e.target.closest("[data-filter]");
  if (f) { state.newsFilter = f.dataset.filter; render(); return; }
  const d = e.target.closest("[data-date]");
  if (d) { openReport(d.dataset.date); return; }
  if (e.target.closest("#back-latest")) { state.report = state.latest; render(); }
});
$("#refresh").addEventListener("click", load);
document.addEventListener("change", (e) => {
  const box = e.target.closest(".pick input");
  if (!box) return;
  const cur = watchList(state.report).filter((t) => t !== box.value);
  if (box.checked) cur.push(box.value);
  prefs.watch = cur;
  savePrefs();
  $("#pick-count").textContent = `Wybrano: ${cur.length}`;
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "stock-search") return;
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll(".pick").forEach((el) => { el.hidden = q && !el.dataset.q.includes(q); });
});
window.addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.latest) load(); });

// instalacja na ekranie głównym (Android / Chrome)
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; $("#install").hidden = false; });
$("#install").addEventListener("click", async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice.catch(() => null);
  installEvt = null;
  $("#install").hidden = true;
});
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

route();
load();
