"""Prognoza kierunku S&P 500 na kolejną sesję.

Model: zespół (regresja logistyczna + gradient boosting) na cechach technicznych
S&P 500, Nasdaq, VIX i rentowności 10Y. Skuteczność mierzona uczciwie metodą
walk-forward (trenujemy tylko na przeszłości, testujemy na przyszłości).
Wynik modelu jest korygowany o nastroje newsów i ruch kontraktów po sesji.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd


def rsi(s: pd.Series, n: int = 14) -> pd.Series:
    d = s.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def macd_hist(s: pd.Series) -> pd.Series:
    macd = s.ewm(span=12, adjust=False).mean() - s.ewm(span=26, adjust=False).mean()
    return (macd - macd.ewm(span=9, adjust=False).mean()) / s


def build_features(hist: dict[str, pd.DataFrame]) -> tuple[pd.DataFrame, pd.Series]:
    spx = hist["^GSPC"]
    c = spx["Close"]
    idx = c.index
    ret = c.pct_change()
    f = pd.DataFrame(index=idx)
    for n in (1, 2, 5, 10, 20):
        f[f"ret_{n}"] = c.pct_change(n)
    f["rsi14"] = rsi(c)
    f["macd_h"] = macd_hist(c)
    for n in (20, 50, 200):
        f[f"dist_sma{n}"] = c / c.rolling(n).mean() - 1
    f["vol20"] = ret.rolling(20).std()
    f["vol_ratio"] = f["vol20"] / ret.rolling(100).std()
    f["range"] = (spx["High"] - spx["Low"]) / c
    f["gap"] = spx["Open"] / c.shift(1) - 1
    f["close_pos"] = (c - spx["Low"]) / (spx["High"] - spx["Low"]).replace(0, np.nan)
    f["dow"] = idx.dayofweek
    if "^VIX" in hist:
        v = hist["^VIX"]["Close"].reindex(idx).ffill()
        f["vix"] = v
        f["vix_chg"] = v.pct_change()
        f["vix_z"] = (v - v.rolling(60).mean()) / v.rolling(60).std()
    if "^IXIC" in hist:
        n = hist["^IXIC"]["Close"].reindex(idx).ffill()
        f["ndx_rel5"] = n.pct_change(5) - c.pct_change(5)
    if "^RUT" in hist:
        r = hist["^RUT"]["Close"].reindex(idx).ffill()
        f["rut_rel5"] = r.pct_change(5) - c.pct_change(5)
    if "^TNX" in hist:
        t = hist["^TNX"]["Close"].reindex(idx).ffill()
        f["tnx_chg5"] = t.diff(5)
    target = (c.shift(-1) > c).astype(float)
    target[c.shift(-1).isna()] = np.nan
    return f.replace([np.inf, -np.inf], np.nan), target


def _models():
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    return [
        make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=2000)),
        HistGradientBoostingClassifier(max_depth=3, learning_rate=0.03, max_iter=150,
                                       l2_regularization=1.0, min_samples_leaf=60),
    ]


def _fit_predict(X_tr, y_tr, X_te) -> np.ndarray:
    probs = [m.fit(X_tr, y_tr).predict_proba(X_te)[:, 1] for m in _models()]
    return np.mean(probs, axis=0)


@dataclass
class Forecast:
    model_prob: float
    final_prob: float
    direction: str
    components: dict = field(default_factory=dict)
    accuracy: float = float("nan")
    baseline: float = float("nan")
    confident_accuracy: float = float("nan")
    confident_share: float = float("nan")
    n_test: int = 0
    sigma_pct: float = 0.0
    last_close: float = 0.0
    range_low: float = 0.0
    range_high: float = 0.0
    pivots: dict = field(default_factory=dict)
    technicals: dict = field(default_factory=dict)


def forecast_next_day(hist: dict[str, pd.DataFrame], news_sentiment: float | None,
                      futures_move: float | None) -> Forecast:
    from sklearn.model_selection import TimeSeriesSplit

    X, y = build_features(hist)
    X = X.iloc[200:]  # rozgrzewka średnich
    y = y.loc[X.index]
    X_last = X.iloc[[-1]].ffill(axis=0)
    train = X.index[y.notna() & X.notna().all(axis=1)]
    Xt, yt = X.loc[train], y.loc[train]

    # --- walk-forward: ostatnie ~5 lat podzielone na 5 okresów testowych
    preds, truth = [], []
    for tr, te in TimeSeriesSplit(n_splits=5, test_size=min(250, len(Xt) // 7)).split(Xt):
        preds.append(_fit_predict(Xt.iloc[tr], yt.iloc[tr], Xt.iloc[te]))
        truth.append(yt.iloc[te].values)
    p, t = np.concatenate(preds), np.concatenate(truth)
    acc = float(((p > 0.5) == t).mean())
    conf = np.abs(p - 0.5) > 0.04
    conf_acc = float(((p[conf] > 0.5) == t[conf]).mean()) if conf.any() else float("nan")

    # --- model końcowy na całej historii
    model_prob = float(_fit_predict(Xt, yt, X_last.fillna(Xt.median()))[0])

    comps = {"Model techniczny (ML)": model_prob - 0.5}
    if news_sentiment is not None:
        comps["Nastroje w newsach"] = float(np.clip(news_sentiment * 0.12, -0.04, 0.04))
    if futures_move is not None:
        comps["Kontrakty po sesji"] = float(np.clip(futures_move * 0.08, -0.08, 0.08))
    final = float(np.clip(0.5 + sum(comps.values()), 0.05, 0.95))
    r = round(final, 2)  # próg zgodny z tym, co widać w raporcie (zaokrąglone %)
    direction = "WZROSTOWY 📈" if r >= 0.55 else "SPADKOWY 📉" if r <= 0.45 else "NEUTRALNY ↔️"

    spx = hist["^GSPC"]
    c = spx["Close"]
    last = float(c.iloc[-1])
    sigma = float(c.pct_change().iloc[-20:].std())
    if "^VIX" in hist:  # VIX = oczekiwana zmienność roczna -> dzienna
        sigma = 0.5 * sigma + 0.5 * float(hist["^VIX"]["Close"].iloc[-1]) / 100 / np.sqrt(252)
    H, L = float(spx["High"].iloc[-1]), float(spx["Low"].iloc[-1])
    P = (H + L + last) / 3
    pivots = {"R2": P + (H - L), "R1": 2 * P - L, "Pivot": P, "S1": 2 * P - H, "S2": P - (H - L)}
    tech = {
        "RSI(14)": float(rsi(c).iloc[-1]),
        "Kurs vs SMA50": float(c.iloc[-1] / c.rolling(50).mean().iloc[-1] - 1) * 100,
        "Kurs vs SMA200": float(c.iloc[-1] / c.rolling(200).mean().iloc[-1] - 1) * 100,
        "Seria sesji": _streak(c),
    }
    return Forecast(
        model_prob=model_prob, final_prob=final, direction=direction, components=comps,
        accuracy=acc, baseline=float(t.mean()), confident_accuracy=conf_acc,
        confident_share=float(conf.mean()), n_test=len(t), sigma_pct=sigma * 100,
        last_close=last, range_low=last * (1 - sigma), range_high=last * (1 + sigma),
        pivots=pivots, technicals=tech,
    )


def _streak(c: pd.Series) -> int:
    """Liczba kolejnych sesji wzrostowych (+) lub spadkowych (-)."""
    s = np.sign(c.diff().dropna().values[::-1])
    n = 0
    for v in s:
        if v == 0 or (n and np.sign(n) != v):
            break
        n += int(v)
    return n


def stock_signals(hist: dict[str, pd.DataFrame], stocks: dict) -> list[dict]:
    """Proste sygnały techniczne dla obserwowanych spółek."""
    out = []
    for t, (name, _) in stocks.items():
        df = hist.get(t)
        if df is None or len(df) < 60:
            continue
        c = df["Close"]
        r = float(rsi(c).iloc[-1])
        sma50 = c.rolling(50).mean().iloc[-1]
        sma200 = c.rolling(200).mean().iloc[-1] if len(c) >= 200 else np.nan
        hi52 = c.iloc[-252:].max()
        sig = []
        if r >= 70:
            sig.append("wykupienie (RSI≥70) – ryzyko korekty")
        elif r <= 30:
            sig.append("wyprzedanie (RSI≤30) – możliwe odbicie")
        if len(c) > 200:
            prev50, prev200 = c.rolling(50).mean().iloc[-2], c.rolling(200).mean().iloc[-2]
            if prev50 <= prev200 and sma50 > sma200:
                sig.append("złoty krzyż (SMA50 przecięła SMA200 w górę)")
            if prev50 >= prev200 and sma50 < sma200:
                sig.append("krzyż śmierci (SMA50 przecięła SMA200 w dół)")
        if c.iloc[-1] >= hi52 * 0.995:
            sig.append("blisko szczytu 52-tyg.")
        vol = df["Volume"]
        if vol.iloc[-1] > 2 * vol.iloc[-21:-1].mean():
            sig.append("wolumen >2× średniej")
        trend = "wzrostowy" if c.iloc[-1] > sma50 > (sma200 if not np.isnan(sma200) else 0) else \
                "spadkowy" if c.iloc[-1] < sma50 and (np.isnan(sma200) or sma50 < sma200) else "boczny"
        out.append({"ticker": t, "name": name, "rsi": r, "trend": trend, "signals": sig})
    return out
