#!/usr/bin/env python3
"""Bot giełdowy USA: podsumowanie dnia, newsy i prognoza na kolejną sesję.

Przykłady:
    python bot.py                    # pełny raport (dane na żywo)
    python bot.py --demo             # test na danych syntetycznych (bez internetu)
    python bot.py --telegram         # dodatkowo wyślij na Telegram
    python bot.py --no-ai            # bez komentarza Claude
    python bot.py --daily 22:30      # działaj w pętli, raport w każdy dzień roboczy o 22:30
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import sys
import time
from pathlib import Path

import config as C
from data import fetch_history, futures_move_since_close, market_session_state, synthetic_history
from model import forecast_next_day, stock_signals
from news import demo_news, fetch_news, news_stats, top_headlines
from report import build_report, plday, summarize

if hasattr(sys.stdout, "reconfigure"):  # polskie znaki i emoji w konsoli Windows
    sys.stdout.reconfigure(encoding="utf-8")


def run(args) -> Path:
    all_names = {**C.INDICES, **C.MACRO, **C.SECTORS, **C.STOCKS}
    tickers = list(all_names)

    print("▶ Pobieram notowania…")
    if args.demo:
        hist = synthetic_history(tickers)
    else:
        hist = fetch_history(["^GSPC", "^VIX", "^IXIC", "^RUT", "^TNX"], C.HISTORY_PERIOD)
        rest = [t for t in tickers if t not in hist]
        hist.update(fetch_history(rest, "2y"))
    if "^GSPC" not in hist:
        sys.exit("Nie udało się pobrać danych S&P 500 – sprawdź połączenie z internetem.")
    print(f"  pobrano {len(hist)}/{len(tickers)} instrumentów")

    idx_rows = summarize(hist, C.INDICES)
    macro_rows = summarize(hist, C.MACRO)
    sector_rows = summarize(hist, C.SECTORS)
    stock_rows = summarize(hist, C.STOCKS)
    signals = stock_signals(hist, C.STOCKS)

    news = []
    if not args.no_news:
        print("▶ Pobieram newsy…")
        news = demo_news(C.STOCKS) if args.demo else fetch_news(C.NEWS_FEEDS, C.NEWS_MAX_AGE_HOURS, C.STOCKS)
        print(f"  {len(news)} unikalnych nagłówków")
    nstats = news_stats(news)
    top = top_headlines(news)

    last_bar = hist["^GSPC"].index[-1]
    futures = None if args.demo else futures_move_since_close(last_bar)

    print("▶ Trenuję model i liczę prognozę…")
    fc = forecast_next_day(hist, nstats["avg_sentiment"] if nstats["count"] else None, futures)

    ai_text = None
    use_ai = not args.no_ai and (os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"))
    if use_ai:
        from ai_summary import ai_commentary
        from report import next_session

        print("▶ Claude pisze komentarz…")
        payload = {
            "sesja": str(last_bar.date()), "tryb_demo": args.demo,
            "indeksy": idx_rows, "makro": macro_rows, "sektory": sector_rows,
            "spolki": sorted(stock_rows, key=lambda r: r["chg"]),
            "prognoza_modelu": {k: v for k, v in fc.__dict__.items()},
            "kontrakty_po_sesji_pct": futures,
            "newsy_statystyki": nstats,
            "naglowki": [{"tytul": n.title, "zrodlo": n.source, "sentyment": round(n.sentiment, 2),
                          "spolki": n.tickers} for n in news[:60]],
            "sygnaly_spolek": [s for s in signals if s["signals"]],
        }
        ai_text = ai_commentary(payload, plday(next_session(last_bar.date())), C.CLAUDE_MODEL,
                                use_web=not args.no_web and not args.demo)
    elif not args.no_ai:
        print("  (brak ANTHROPIC_API_KEY – raport bez komentarza AI)")

    state = market_session_state(last_bar)
    md, day, nxt = build_report(
        hist=hist, idx_rows=idx_rows, macro_rows=macro_rows, sector_rows=sector_rows,
        stock_rows=stock_rows, signals=signals, news=news, top_news=top, nstats=nstats,
        fc=fc, futures_move=futures, session_state=state,
        ai_text=ai_text, demo=args.demo,
    )
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"raport_{day:%Y-%m-%d}{'_demo' if args.demo else ''}.md"
    path.write_text(md, encoding="utf-8")
    print("\n" + md + "\n")
    print(f"✔ Zapisano: {path}")

    if args.web:
        from report import session_narrative
        from news import DEMO_TRANSLATIONS
        from translate import translate_titles
        from webexport import build_payload, export

        company_news = {}
        if not args.no_news:
            print("▶ Pobieram newsy dla poszczególnych spółek…")
            if args.demo:
                company_news = {t: [n for n in news if t in n.tickers] for t in C.STOCKS}
            else:
                from news import fetch_company_news
                company_news = fetch_company_news(C.STOCKS, C.COMPANY_NEWS_PER_STOCK)
            print(f"  {sum(map(len, company_news.values()))} nagłówków o spółkach")

        translations = {}
        if C.TRANSLATE_NEWS_TO and not args.no_translate:
            titles = [n.title for n in news[:60]] + [n.title for v in company_news.values() for n in v]
            print(f"▶ Tłumaczę {len(set(titles))} nagłówków ({C.TRANSLATE_NEWS_TO})…")
            translations = DEMO_TRANSLATIONS if args.demo else translate_titles(titles, C.TRANSLATE_NEWS_TO, C.CLAUDE_MODEL)
            print(f"  przetłumaczono {len(translations)}")
            from translate import LAST_INFO

        payload = build_payload(
            hist=hist, idx_rows=idx_rows, macro_rows=macro_rows, sector_rows=sector_rows,
            stock_rows=stock_rows, signals=signals, news=news, nstats=nstats, fc=fc, futures=futures,
            session_state=state, narrative=session_narrative(idx_rows, sector_rows, stock_rows),
            ai_text=ai_text, demo=args.demo, session_day=day, next_day=nxt, markdown=md,
            company_news=company_news, translations=translations, stocks_cfg=C.STOCKS,
            default_watchlist=C.DEFAULT_WATCHLIST, lang=C.TRANSLATE_NEWS_TO,
        )
        if C.TRANSLATE_NEWS_TO and not args.no_translate and not args.demo:
            payload["translation_info"] = dict(LAST_INFO)
        print(f"✔ Dane dla aplikacji: {export(args.web, payload, hist)}")

    if args.telegram:
        from notify import send_telegram

        if send_telegram(md):
            print("✔ Wysłano na Telegram")
    return path


def daily_loop(args):
    hh, mm = map(int, args.daily.split(":"))
    print(f"Tryb ciągły: raport w dni robocze (pn–pt) o {args.daily}. Ctrl+C kończy.")
    while True:
        now = dt.datetime.now()
        target = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
        if target <= now:
            target += dt.timedelta(days=1)
        while target.weekday() >= 5:  # sobota/niedziela – brak sesji
            target += dt.timedelta(days=1)
        print(f"Następny raport: {target:%Y-%m-%d %H:%M}")
        time.sleep((target - dt.datetime.now()).total_seconds())
        try:
            run(args)
        except Exception as e:  # pętla ma przeżyć pojedynczy błąd
            print(f"Błąd podczas generowania raportu: {e}")


def main():
    p = argparse.ArgumentParser(description="Bot giełdowy USA – podsumowanie dnia i prognoza")
    p.add_argument("--demo", action="store_true", help="dane syntetyczne (test bez internetu)")
    p.add_argument("--no-ai", action="store_true", help="bez komentarza Claude")
    p.add_argument("--no-web", action="store_true", help="Claude bez wyszukiwania w sieci")
    p.add_argument("--no-news", action="store_true", help="pomiń newsy")
    p.add_argument("--telegram", action="store_true", help="wyślij raport na Telegram")
    p.add_argument("--web", metavar="KATALOG", help="zapisz dane dla aplikacji mobilnej (np. docs)")
    p.add_argument("--no-translate", action="store_true", help="nie tłumacz nagłówków")
    p.add_argument("--out", default=C.REPORTS_DIR, help="katalog na raporty")
    p.add_argument("--daily", metavar="GG:MM", help="działaj w pętli i generuj raport codziennie o tej godzinie")
    args = p.parse_args()
    daily_loop(args) if args.daily else run(args)


if __name__ == "__main__":
    main()
