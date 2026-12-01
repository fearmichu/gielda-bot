"""Newsy rynkowe z kanałów RSS + analiza nastrojów (VADER ze słownikiem finansowym)."""
from __future__ import annotations

import calendar
import urllib.parse
import datetime as dt
import re
from collections import Counter
from dataclasses import dataclass, field

import requests

FINANCE_LEXICON = {
    "rally": 2.0, "rallies": 2.0, "surge": 2.2, "surges": 2.2, "soar": 2.5, "soars": 2.5,
    "jump": 1.6, "jumps": 1.6, "gain": 1.3, "gains": 1.3, "rebound": 1.6, "rebounds": 1.6,
    "record": 1.2, "bullish": 2.0, "upgrade": 1.6, "upgraded": 1.6, "beat": 1.5, "beats": 1.5,
    "outperform": 1.5, "boom": 1.8, "cut": 0.3, "cuts": 0.3, "easing": 1.0, "dovish": 1.0,
    "plunge": -2.8, "plunges": -2.8, "tumble": -2.5, "tumbles": -2.5, "slump": -2.2, "slumps": -2.2,
    "selloff": -2.5, "sell-off": -2.5, "crash": -3.0, "sink": -1.8, "sinks": -1.8, "slide": -1.6,
    "slides": -1.6, "fall": -1.3, "falls": -1.3, "drop": -1.4, "drops": -1.4, "bearish": -2.0,
    "downgrade": -1.6, "downgraded": -1.6, "miss": -1.5, "misses": -1.5, "recession": -2.5,
    "layoffs": -1.5, "tariff": -0.8, "tariffs": -0.8, "inflation": -0.6, "hawkish": -1.2,
    "default": -2.0, "bankruptcy": -2.8, "probe": -1.0, "lawsuit": -1.0, "warns": -1.5,
    "resilient": 1.5, "volatility": -0.6, "fears": -1.6, "shutdown": -1.5,
}

THEMES = {
    "Fed i stopy procentowe": r"\bfed\b|federal reserve|powell|rate cut|rate hike|interest rate|fomc",
    "Inflacja (CPI/PCE)": r"inflation|\bcpi\b|\bpce\b|\bppi\b|prices",
    "Rynek pracy": r"jobs|payroll|unemployment|jobless|labor market",
    "Wyniki spółek": r"earnings|revenue|profit|quarter|guidance|outlook",
    "AI i półprzewodniki": r"\bai\b|artificial intelligence|chip|semiconductor|nvidia",
    "Cła i handel": r"tariff|trade war|trade deal|export",
    "Chiny": r"china|chinese|beijing",
    "Ropa i energia": r"\boil\b|crude|opec|energy",
    "Obligacje i rentowności": r"treasur|yield|bond",
    "Kryptowaluty": r"bitcoin|crypto|ether",
    "Geopolityka": r"war|ukraine|russia|israel|iran|sanction",
}


@dataclass
class NewsItem:
    title: str
    source: str
    link: str
    published: dt.datetime
    summary: str = ""
    sentiment: float = 0.0
    themes: list[str] = field(default_factory=list)
    tickers: list[str] = field(default_factory=list)


def _analyzer():
    from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

    a = SentimentIntensityAnalyzer()
    a.lexicon.update(FINANCE_LEXICON)
    return a


def _norm(title: str) -> str:
    return re.sub(r"[^a-z0-9]", "", title.lower())[:70]


def fetch_news(feeds: dict[str, str], max_age_hours: int, stocks: dict, quiet: bool = False) -> list[NewsItem]:
    import feedparser

    now = dt.datetime.now(dt.timezone.utc)
    seen, items = set(), []
    headers = {"User-Agent": "Mozilla/5.0 (market-report-bot)"}
    for source, url in feeds.items():
        try:
            resp = requests.get(url, headers=headers, timeout=15)
            resp.raise_for_status()
            parsed = feedparser.parse(resp.content)
        except Exception as e:  # jeden padnięty kanał nie psuje raportu
            if not quiet:
                print(f"  [news] pominięto {source}: {e.__class__.__name__}")
            continue
        for e in parsed.entries:
            title = (e.get("title") or "").strip()
            t = e.get("published_parsed") or e.get("updated_parsed")
            if not title or not t:
                continue
            published = dt.datetime.fromtimestamp(calendar.timegm(t), dt.timezone.utc)
            if now - published > dt.timedelta(hours=max_age_hours):
                continue
            src = source
            if source.startswith("Google News") and " - " in title:  # "Tytuł - Reuters"
                title, src = title.rsplit(" - ", 1)
            key = _norm(title)
            if key in seen:
                continue
            seen.add(key)
            summary = re.sub(r"<[^>]+>", "", e.get("summary", ""))[:300]
            items.append(NewsItem(title, src, e.get("link", ""), published, summary))
    return enrich(items, stocks)


def enrich(items: list[NewsItem], stocks: dict) -> list[NewsItem]:
    an = _analyzer()
    patterns = {
        t: re.compile(r"\b(" + "|".join(re.escape(a) for a in aliases) + r")\b")
        for t, (_, aliases) in stocks.items()
    }
    for it in items:
        text = f"{it.title}. {it.summary}"
        it.sentiment = an.polarity_scores(it.title)["compound"] * 0.7 + an.polarity_scores(text)["compound"] * 0.3
        low = text.lower()
        it.themes = [name for name, rx in THEMES.items() if re.search(rx, low)]
        it.tickers = [t for t, rx in patterns.items() if rx.search(text)]
    items.sort(key=lambda i: i.published, reverse=True)
    return items


def fetch_company_news(stocks: dict, per_company: int = 4, max_age_hours: int = 48,
                       workers: int = 8) -> dict[str, list[NewsItem]]:
    """Najświeższe newsy osobno dla każdej spółki (Google News, wyszukiwanie po nazwie)."""
    from concurrent.futures import ThreadPoolExecutor

    def one(item):
        ticker, (name, aliases) = item
        q = urllib.parse.quote(f'"{aliases[0]}" stock when:2d')
        url = f"https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en"
        try:
            found = fetch_news({"Google News": url}, max_age_hours, {ticker: (name, aliases)}, quiet=True)
        except Exception:
            found = []
        for n in found:
            if ticker not in n.tickers:
                n.tickers.append(ticker)
        return ticker, found[:per_company]

    with ThreadPoolExecutor(max_workers=workers) as ex:
        return dict(ex.map(one, stocks.items()))


def news_stats(items: list[NewsItem]) -> dict:
    if not items:
        return {"count": 0, "avg_sentiment": 0.0, "themes": [], "positive": 0, "negative": 0, "companies": []}
    themes = Counter(th for i in items for th in i.themes)
    companies = Counter(t for i in items for t in i.tickers)
    return {
        "count": len(items),
        "avg_sentiment": sum(i.sentiment for i in items) / len(items),
        "positive": sum(i.sentiment > 0.2 for i in items),
        "negative": sum(i.sentiment < -0.2 for i in items),
        "themes": themes.most_common(6),
        "companies": companies.most_common(8),
    }


def top_headlines(items: list[NewsItem], n: int = 12) -> list[NewsItem]:
    """Najważniejsze: najmocniejsze nastroje + tematy rynkowe, z preferencją świeżych."""
    now = dt.datetime.now(dt.timezone.utc)

    def score(i: NewsItem) -> float:
        age_h = (now - i.published).total_seconds() / 3600
        return abs(i.sentiment) + 0.35 * len(i.themes) + 0.3 * bool(i.tickers) - 0.015 * age_h

    return sorted(items, key=score, reverse=True)[:n]


DEMO_TRANSLATIONS = {
    "Stocks rally as Nvidia earnings beat expectations, lifting chip sector": "Akcje rosną po lepszych od oczekiwań wynikach Nvidii, sektor chipów w górę",
    "Treasury yields climb after hotter-than-expected inflation data": "Rentowności obligacji rosną po wyższej od oczekiwań inflacji",
    "Fed's Powell signals patience on rate cuts amid sticky inflation": "Powell z Fed sygnalizuje cierpliwość w sprawie obniżek stóp przy uporczywej inflacji",
    "Tesla shares slump after delivery miss and analyst downgrade": "Akcje Tesli tracą po słabszych dostawach i obniżce rekomendacji",
    "Oil prices tumble as OPEC output rises": "Ceny ropy spadają, bo OPEC zwiększa wydobycie",
    "Apple unveils new AI features, stock gains": "Apple prezentuje nowe funkcje AI, kurs rośnie",
    "Jobless claims fall to lowest level in months, labor market resilient": "Wnioski o zasiłek najniżej od miesięcy, rynek pracy odporny",
    "China tariffs fears weigh on industrial stocks": "Obawy o cła na Chiny ciążą spółkom przemysłowym",
}


def demo_news(stocks: dict) -> list[NewsItem]:
    now = dt.datetime.now(dt.timezone.utc)
    heads = [
        ("Stocks rally as Nvidia earnings beat expectations, lifting chip sector", "CNBC"),
        ("Treasury yields climb after hotter-than-expected inflation data", "MarketWatch"),
        ("Fed's Powell signals patience on rate cuts amid sticky inflation", "Reuters"),
        ("Tesla shares slump after delivery miss and analyst downgrade", "Yahoo Finance"),
        ("Oil prices tumble as OPEC output rises", "CNBC"),
        ("Apple unveils new AI features, stock gains", "Bloomberg"),
        ("Jobless claims fall to lowest level in months, labor market resilient", "Reuters"),
        ("China tariffs fears weigh on industrial stocks", "MarketWatch"),
    ]
    items = [NewsItem(t, s, "https://example.com", now - dt.timedelta(hours=k * 2)) for k, (t, s) in enumerate(heads)]
    return enrich(items, stocks)
