"""Budowa raportu (Markdown) po polsku."""
from __future__ import annotations

import datetime as dt

import pandas as pd

from model import Forecast
from news import NewsItem

DNI = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"]
MIESIACE = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca",
            "sierpnia", "września", "października", "listopada", "grudnia"]


def plday(d: dt.date) -> str:
    return f"{DNI[d.weekday()]}, {d.day} {MIESIACE[d.month - 1]} {d.year}"


def next_session(d: dt.date) -> dt.date:
    n = d + dt.timedelta(days=1)
    while n.weekday() >= 5:
        n += dt.timedelta(days=1)
    return n


def num(x: float, d: int = 2) -> str:
    return f"{x:,.{d}f}".replace(",", " ").replace(".", ",")


def pct(x: float, d: int = 2) -> str:
    return ("+" if x > 0 else "") + num(x, d) + "%"


def arrow(x: float) -> str:
    return "🟢" if x > 0.05 else "🔴" if x < -0.05 else "⚪"


# ------------------------------------------------------------------ dane
def summarize(hist: dict[str, pd.DataFrame], names: dict) -> list[dict]:
    rows = []
    for t, name in names.items():
        name = name[0] if isinstance(name, tuple) else name
        df = hist.get(t)
        if df is None or len(df) < 2:
            continue
        c = df["Close"].dropna()
        last, prev = float(c.iloc[-1]), float(c.iloc[-2])

        def back(n):
            return (last / float(c.iloc[-n - 1]) - 1) * 100 if len(c) > n else float("nan")

        y = c[c.index.year == c.index[-1].year]
        rows.append({
            "ticker": t, "name": name, "close": last,
            "chg": (last / prev - 1) * 100, "chg_bp": (last - prev) * 100,
            "w": back(5), "m": back(21),
            "ytd": (last / float(y.iloc[0]) - 1) * 100 if len(y) else float("nan"),
            "date": c.index[-1],
        })
    return rows


def _table(rows: list[dict], bp_tickers=("^TNX",)) -> str:
    out = ["| Instrument | Kurs | Dzień | Tydzień | Miesiąc | YTD |", "|---|---:|---:|---:|---:|---:|"]
    for r in rows:
        day = f"{arrow(r['chg'])} {pct(r['chg'])}"
        if r["ticker"] in bp_tickers:
            day = f"{arrow(r['chg_bp'])} {'+' if r['chg_bp'] > 0 else ''}{num(r['chg_bp'], 1)} pb"
        out.append(f"| {r['name']} | {num(r['close'])} | {day} | {pct(r['w'])} | {pct(r['m'])} | {pct(r['ytd'])} |")
    return "\n".join(out)


def session_narrative(idx_rows, sector_rows, stock_rows) -> str:
    by = {r["ticker"]: r for r in idx_rows}
    s = []
    spx = by.get("^GSPC")
    if spx:
        verb = "wzrósł" if spx["chg"] > 0 else "spadł" if spx["chg"] < 0 else "zakończył dzień bez zmian"
        s.append(f"S&P 500 {verb} o {num(abs(spx['chg']))}% do {num(spx['close'])} pkt.")
    parts = [f"{by[t]['name']} {pct(by[t]['chg'])}" for t in ("^IXIC", "^DJI", "^RUT") if t in by]
    if parts:
        s.append("Pozostałe indeksy: " + ", ".join(parts) + ".")
    if "^VIX" in by:
        v = by["^VIX"]
        mood = "podwyższona nerwowość" if v["close"] > 25 else "umiarkowany niepokój" if v["close"] > 18 else "spokój na rynku"
        s.append(f"VIX: {num(v['close'])} ({pct(v['chg'])}) – {mood}.")
    if spx and "^IXIC" in by and "^RUT" in by:
        if by["^IXIC"]["chg"] - spx["chg"] > 0.3:
            s.append("Liderem były spółki technologiczne (Nasdaq lepszy od S&P 500).")
        elif by["^RUT"]["chg"] - spx["chg"] > 0.5:
            s.append("Lepiej zachowywały się małe spółki (Russell 2000) – sygnał szerokiego apetytu na ryzyko.")
        elif spx["chg"] - by["^IXIC"]["chg"] > 0.3:
            s.append("Technologia odstawała od szerokiego rynku – rotacja w stronę wartości/defensywy.")
    if sector_rows:
        srt = sorted(sector_rows, key=lambda r: r["chg"], reverse=True)
        s.append(f"Najlepszy sektor: {srt[0]['name']} ({pct(srt[0]['chg'])}), najsłabszy: "
                 f"{srt[-1]['name']} ({pct(srt[-1]['chg'])}).")
        defensive = {"XLU", "XLP", "XLV"}
        top3 = {r["ticker"] for r in srt[:3]}
        if len(top3 & defensive) >= 2:
            s.append("Na czele sektory defensywne – inwestorzy grali ostrożnie.")
    if stock_rows:
        up = sum(r["chg"] > 0 for r in stock_rows)
        s.append(f"Szerokość rynku (obserwowane spółki): {up} rośnie / {len(stock_rows) - up} spada.")
    return " ".join(s)


# ------------------------------------------------------------------ raport
def build_report(*, hist, idx_rows, macro_rows, sector_rows, stock_rows, signals,
                 news: list[NewsItem], top_news: list[NewsItem], nstats: dict,
                 fc: Forecast, futures_move, session_state, ai_text, demo) -> tuple[str, dt.date, dt.date]:
    session_day = hist["^GSPC"].index[-1].date()
    nxt = next_session(session_day)
    L = []
    L.append(f"# 🇺🇸 Raport giełdowy USA – {plday(session_day)}")
    L.append(f"_Wygenerowano: {dt.datetime.now():%Y-%m-%d %H:%M}_")
    if demo:
        L.append("\n> ⚠️ **TRYB DEMO** – dane syntetyczne, wyłącznie do testów działania programu.")
    if session_state == "intraday":
        L.append("\n> ⏱️ Sesja w USA jeszcze trwa – kursy są śródsesyjne, nie zamknięcia.")

    L.append("\n## 1. Podsumowanie dnia\n")
    L.append(session_narrative(idx_rows, sector_rows, stock_rows))
    L.append("\n### Indeksy\n" + _table(idx_rows))
    if macro_rows:
        L.append("\n### Kontrakty, obligacje, surowce, waluty\n" + _table(macro_rows))
    if sector_rows:
        L.append("\n### Sektory S&P 500 (ETF SPDR)\n")
        L.append("| Sektor | Dzień | Tydzień | Miesiąc |\n|---|---:|---:|---:|")
        for r in sorted(sector_rows, key=lambda r: r["chg"], reverse=True):
            L.append(f"| {r['name']} ({r['ticker']}) | {arrow(r['chg'])} {pct(r['chg'])} | {pct(r['w'])} | {pct(r['m'])} |")
    if stock_rows:
        srt = sorted(stock_rows, key=lambda r: r["chg"], reverse=True)
        L.append("\n### Najwięksi wygrani i przegrani (obserwowane spółki)\n")
        L.append("| 🟢 Wygrani | Zmiana | 🔴 Przegrani | Zmiana |\n|---|---:|---|---:|")
        for a, b in zip(srt[:5], srt[::-1][:5]):
            L.append(f"| {a['name']} ({a['ticker']}) | {pct(a['chg'])} | {b['name']} ({b['ticker']}) | {pct(b['chg'])} |")

    L.append("\n## 2. Wiadomości i nastroje\n")
    if nstats["count"]:
        mood = nstats["avg_sentiment"]
        word = "pozytywne" if mood > 0.05 else "negatywne" if mood < -0.05 else "neutralne"
        L.append(f"Przeanalizowano **{nstats['count']}** nagłówków z ostatniej doby. "
                 f"Ogólny wydźwięk: **{word}** ({num(mood, 2)} w skali −1…+1; "
                 f"{nstats['positive']} pozytywnych, {nstats['negative']} negatywnych).")
        if nstats["themes"]:
            L.append("\n**Główne tematy:** " + ", ".join(f"{t} ({n})" for t, n in nstats["themes"]))
        if nstats["companies"]:
            L.append("\n**Najczęściej wspominane spółki:** " + ", ".join(f"{t} ({n})" for t, n in nstats["companies"]))
        L.append("\n### Najważniejsze nagłówki\n")
        for i in top_news:
            e = "🟢" if i.sentiment > 0.2 else "🔴" if i.sentiment < -0.2 else "⚪"
            tag = f" `{', '.join(i.tickers)}`" if i.tickers else ""
            L.append(f"- {e} [{i.title}]({i.link}) — _{i.source}, {i.published.astimezone():%d.%m %H:%M}_{tag}")
    else:
        L.append("Nie udało się pobrać newsów (brak połączenia z kanałami RSS).")

    L.append(f"\n## 3. Prognoza na {plday(nxt)}\n")
    L.append(f"### S&P 500: **{fc.direction}** – prawdopodobieństwo wzrostu **{num(fc.final_prob * 100, 0)}%**\n")
    L.append("| Składnik | Wpływ na prawdopodobieństwo |\n|---|---:|")
    for k, v in fc.components.items():
        L.append(f"| {k} | {'+' if v >= 0 else ''}{num(v * 100, 1)} pp |")
    if futures_move is not None:
        L.append(f"\nKontrakty na S&P 500 od zamknięcia sesji: **{pct(futures_move)}**.")
    L.append(f"\n**Oczekiwany zakres (±1σ ≈ {num(fc.sigma_pct)}%):** {num(fc.range_low)} – {num(fc.range_high)} pkt "
             f"(ok. 2/3 sesji kończy się w takim przedziale).")
    p = fc.pivots
    L.append(f"\n**Poziomy techniczne (pivot):** opór R2 {num(p['R2'])} · R1 {num(p['R1'])} · "
             f"pivot {num(p['Pivot'])} · wsparcie S1 {num(p['S1'])} · S2 {num(p['S2'])}")
    t = fc.technicals
    rsi_txt = "wykupienie" if t["RSI(14)"] >= 70 else "wyprzedanie" if t["RSI(14)"] <= 30 else "strefa neutralna"
    st = t["Seria sesji"]
    n = abs(st)
    word = "sesja" if n == 1 else "sesje" if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14 else "sesji"
    streak = f"seria {'wzrostowa' if st > 0 else 'spadkowa'}: {n} {word} z rzędu" if st else "brak serii"
    L.append(f"\n**Technika S&P 500:** RSI(14) {num(t['RSI(14)'], 1)} ({rsi_txt}); kurs {pct(t['Kurs vs SMA50'])} "
             f"względem SMA50 i {pct(t['Kurs vs SMA200'])} względem SMA200 "
             f"({'trend długoterminowy wzrostowy' if t['Kurs vs SMA200'] > 0 else 'poniżej SMA200 – trend słaby'}); {streak}.")
    L.append(f"\n**Wiarygodność modelu** (test walk-forward, {fc.n_test} sesji): trafność kierunku "
             f"**{num(fc.accuracy * 100, 1)}%** vs {num(fc.baseline * 100, 1)}% dla strategii „zawsze wzrost”. "
             f"Przy wyraźniejszych sygnałach ({num(fc.confident_share * 100, 0)}% dni): {num(fc.confident_accuracy * 100, 1)}%. "
             "Krótkoterminowy kierunek rynku jest w dużej mierze losowy – traktuj to jako lekką przewagę, nie pewność.")

    flagged = [s for s in signals if s["signals"]]
    if flagged:
        L.append("\n### Sygnały techniczne – spółki\n")
        L.append("| Spółka | RSI | Trend | Sygnały |\n|---|---:|---|---|")
        for s in sorted(flagged, key=lambda s: -abs(s["rsi"] - 50))[:12]:
            L.append(f"| {s['name']} ({s['ticker']}) | {num(s['rsi'], 0)} | {s['trend']} | {'; '.join(s['signals'])} |")

    if ai_text:
        L.append("\n## 4. Komentarz analityka AI\n")
        L.append(ai_text)

    L.append("\n---\n_Raport ma charakter wyłącznie informacyjno-edukacyjny i nie stanowi rekomendacji "
             "inwestycyjnej. Prognozy są probabilistyczne i mogą się nie sprawdzić. Dane: Yahoo Finance, RSS. "
             "Nie uwzględniono świąt giełdowych NYSE przy wyznaczaniu kolejnej sesji._")
    return "\n".join(L), session_day, nxt
