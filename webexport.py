"""Eksport raportu do JSON dla aplikacji mobilnej (PWA w katalogu docs/)."""
from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd


def clean(o):
    """NaN/Inf -> None, typy numpy/pandas -> zwykłe typy Pythona (JSON zgodny z przeglądarką)."""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (pd.Timestamp, dt.datetime, dt.date)):
        return o.isoformat()
    if isinstance(o, np.generic):
        o = o.item()
    if isinstance(o, float) and not math.isfinite(o):
        return None
    return o


def direction_key(prob: float) -> str:
    prob = round(prob, 2)
    return "up" if prob >= 0.55 else "down" if prob <= 0.45 else "flat"


def build_payload(*, hist, idx_rows, macro_rows, sector_rows, stock_rows, signals, news, nstats,
                  fc, futures, session_state, narrative, ai_text, demo, session_day, next_day, markdown,
                  company_news=None, translations=None, stocks_cfg=None, default_watchlist=None, lang="pl"):
    spx = hist["^GSPC"]["Close"].iloc[-90:]
    movers = sorted(stock_rows, key=lambda r: r["chg"], reverse=True)
    tr = translations or {}

    def news_item(n):
        return {
            "title": n.title, "title_tr": tr.get(n.title), "source": n.source, "link": n.link,
            "published": n.published, "sentiment": round(n.sentiment, 3), "themes": n.themes,
            "tickers": n.tickers,
        }

    sig_by = {s["ticker"]: s for s in signals}
    stocks = []
    for r in sorted(stock_rows, key=lambda r: r["name"].lower()):
        t = r["ticker"]
        c = hist[t]["Close"].dropna().iloc[-30:]
        sg = sig_by.get(t, {})
        stocks.append({
            **r, "rsi": sg.get("rsi"), "trend": sg.get("trend"), "signals": sg.get("signals", []),
            "spark": [{"d": d.date().isoformat(), "c": round(float(v), 2)} for d, v in c.items()],
            "news": [news_item(n) for n in (company_news or {}).get(t, [])],
        })
    return clean({
        "version": 2,
        "generated": dt.datetime.now(dt.timezone.utc),
        "session": session_day,
        "next_session": next_day,
        "demo": demo,
        "session_state": session_state,
        "narrative": narrative,
        "spx_chart": [{"d": d.date().isoformat(), "c": round(float(c), 2)} for d, c in spx.items()],
        "indices": idx_rows,
        "macro": macro_rows,
        "sectors": sorted(sector_rows, key=lambda r: r["chg"], reverse=True),
        "gainers": movers[:5],
        "losers": movers[::-1][:5],
        "breadth": {"up": sum(r["chg"] > 0 for r in stock_rows), "total": len(stock_rows)},
        "news_stats": nstats,
        "news": [news_item(n) for n in news[:60]],
        "news_lang": lang,
        "stocks": stocks,
        "default_watchlist": [t for t in (default_watchlist or []) if t in hist],
        "forecast": {
            "prob": fc.final_prob, "model_prob": fc.model_prob, "direction": direction_key(fc.final_prob),
            "components": fc.components, "futures_move": futures,
            "sigma_pct": fc.sigma_pct, "last_close": fc.last_close,
            "range_low": fc.range_low, "range_high": fc.range_high,
            "pivots": fc.pivots, "technicals": fc.technicals,
            "accuracy": fc.accuracy, "baseline": fc.baseline,
            "confident_accuracy": fc.confident_accuracy, "confident_share": fc.confident_share,
            "n_test": fc.n_test,
        },
        "signals": [s for s in signals if s["signals"]],
        "ai_text": ai_text,
        "markdown": markdown,
    })


def export(web_dir: str | Path, payload: dict, hist: dict) -> Path:
    """Zapisuje data/latest.json, data/reports/<data>.json i aktualizuje data/index.json
    (historia prognoz z rozliczeniem: czy się sprawdziły)."""
    data = Path(web_dir) / "data"
    (data / "reports").mkdir(parents=True, exist_ok=True)
    day = payload["session"]
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (data / "latest.json").write_text(text, encoding="utf-8")
    (data / "reports" / f"{day}.json").write_text(text, encoding="utf-8")

    idx_path = data / "index.json"
    try:
        entries = json.loads(idx_path.read_text(encoding="utf-8"))["entries"]
    except (FileNotFoundError, KeyError, ValueError):
        entries = []
    entries = [e for e in entries if e["date"] != day]
    f = payload["forecast"]
    entries.append({
        "date": day, "next": payload["next_session"], "prob": round(f["prob"], 4),
        "direction": f["direction"], "close": round(f["last_close"], 2),
        "actual": None, "hit": None, "demo": payload["demo"],
    })
    # rozliczenie wcześniejszych prognoz na podstawie rzeczywistych zamknięć S&P 500
    closes = hist["^GSPC"]["Close"]
    closes.index = pd.to_datetime(closes.index).normalize()
    for e in entries:
        if e.get("actual") is not None:
            continue
        d0 = pd.Timestamp(e["date"])
        later = closes[closes.index > d0]
        if d0 in closes.index and len(later):
            chg = float(later.iloc[0] / closes.loc[d0] - 1) * 100
            e["actual"] = round(chg, 3)
            e["hit"] = None if e["direction"] == "flat" else (chg > 0) == (e["direction"] == "up")
    entries.sort(key=lambda e: e["date"], reverse=True)
    idx_path.write_text(json.dumps({"entries": entries[:400]}, ensure_ascii=False, indent=1), encoding="utf-8")
    return data / "latest.json"
