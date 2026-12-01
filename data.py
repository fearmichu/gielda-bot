"""Pobieranie notowań (Yahoo Finance przez yfinance) oraz dane syntetyczne do trybu demo."""
from __future__ import annotations

import datetime as dt

import numpy as np
import pandas as pd

NY_TZ = "America/New_York"


def fetch_history(tickers: list[str], period: str = "1y") -> dict[str, pd.DataFrame]:
    """Zwraca {ticker: DataFrame[Open, High, Low, Close, Volume]} z dziennymi świecami."""
    import yfinance as yf

    raw = yf.download(
        tickers, period=period, interval="1d", auto_adjust=True,
        progress=False, group_by="ticker", threads=True,
    )
    out: dict[str, pd.DataFrame] = {}
    for t in tickers:
        try:
            df = raw[t] if isinstance(raw.columns, pd.MultiIndex) else raw
        except KeyError:
            continue
        df = df.dropna(subset=["Close"])
        if len(df) >= 2:
            df.index = pd.to_datetime(df.index).tz_localize(None)
            out[t] = df
    return out


def futures_move_since_close(spx_last_date: pd.Timestamp, ticker: str = "ES=F") -> float | None:
    """Zmiana (%) kontraktów od zamknięcia sesji kasowej (16:00 NY) do teraz.

    Mówi, jak rynek terminowy reaguje po sesji – najlepsza wskazówka na otwarcie.
    """
    import yfinance as yf

    try:
        df = yf.download(ticker, period="5d", interval="15m", auto_adjust=True, progress=False)
        if df.empty:
            return None
        close = df["Close"]
        if isinstance(close, pd.DataFrame):
            close = close.iloc[:, 0]
        close = close.dropna()
        idx = close.index.tz_convert(NY_TZ) if close.index.tz else close.index.tz_localize("UTC").tz_convert(NY_TZ)
        close.index = idx
        cutoff = pd.Timestamp(spx_last_date.date(), tz=NY_TZ) + pd.Timedelta(hours=16)
        before = close[close.index <= cutoff]
        if before.empty or close.index[-1] <= cutoff:
            return 0.0
        return float(close.iloc[-1] / before.iloc[-1] - 1) * 100
    except Exception:
        return None


def market_session_state(last_bar: pd.Timestamp) -> str:
    now = pd.Timestamp.now(tz=NY_TZ)
    if last_bar.date() == now.date() and (now.hour, now.minute) < (16, 0) and now.weekday() < 5:
        return "intraday"
    return "closed"


# ---------------------------------------------------------------- tryb demo
def synthetic_history(tickers: list[str], days: int = 2600, seed: int = 7) -> dict[str, pd.DataFrame]:
    """Losowe, ale realistycznie wyglądające notowania – do testów bez internetu."""
    rng = np.random.default_rng(seed)
    end = pd.Timestamp(dt.date.today())
    idx = pd.bdate_range(end=end, periods=days)
    market = rng.normal(0.0004, 0.011, days)
    out = {}
    for t in tickers:
        if t == "^VIX":
            level = 18 + np.cumsum(rng.normal(0, 0.6, days))
            level = np.clip(level - (level - 18) * 0.05, 10, 60)
            close = pd.Series(level, index=idx) - pd.Series(market * 300, index=idx).rolling(3, 1).mean()
            close = close.clip(9, 80)
        elif t == "^TNX":
            close = pd.Series(np.clip(4.2 + np.cumsum(rng.normal(0, 0.03, days)), 0.5, 7), index=idx)
        else:
            beta = rng.uniform(0.6, 1.6)
            r = beta * market + rng.normal(0, 0.012, days)
            start = {"^GSPC": 2700, "^IXIC": 7500, "^DJI": 26000, "^RUT": 1500}.get(t, rng.uniform(30, 600))
            close = pd.Series(start * np.exp(np.cumsum(r)), index=idx)
        spread = close * rng.uniform(0.004, 0.015, days)
        out[t] = pd.DataFrame({
            "Open": close.shift(1).fillna(close) * (1 + rng.normal(0, 0.002, days)),
            "High": close + spread,
            "Low": close - spread,
            "Close": close,
            "Volume": rng.integers(1_000_000, 50_000_000, days).astype(float),
        })
    return out
