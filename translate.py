"""Tłumaczenie nagłówków newsów (domyślnie na polski).

1. Jeśli jest ANTHROPIC_API_KEY – tłumaczy Claude (najlepsza jakość, rozumie żargon giełdowy).
2. W przeciwnym razie – darmowy Google Translate przez bibliotekę deep-translator.
Brak tłumaczenia nie psuje raportu: aplikacja pokaże wtedy oryginał.
"""
from __future__ import annotations

import json
import os

SCHEMA = {
    "type": "object",
    "properties": {"t": {"type": "array", "items": {"type": "string"}}},
    "required": ["t"],
    "additionalProperties": False,
}


def _chunks(items: list[str], max_chars: int):
    buf, size = [], 0
    for it in items:
        if buf and size + len(it) + 1 > max_chars:
            yield buf
            buf, size = [], 0
        buf.append(it)
        size += len(it) + 1
    if buf:
        yield buf


def _claude(titles: list[str], target: str, model: str) -> dict[str, str]:
    import anthropic

    client = anthropic.Anthropic()
    out: dict[str, str] = {}
    lang = {"pl": "polski", "en": "angielski", "de": "niemiecki"}.get(target, target)
    for chunk in _chunks(titles, 9000):
        prompt = (
            f"Przetłumacz poniższe nagłówki wiadomości giełdowych na język {lang}. "
            "Tłumacz naturalnie, jak polski serwis finansowy. Zachowaj nazwy spółek, tickery, "
            "liczby i skróty (Fed, CPI, S&P 500). Zwróć JSON {\"t\": [...]} z tłumaczeniami "
            f"w tej samej kolejności – dokładnie {len(chunk)} elementów.\n\n"
            + json.dumps(chunk, ensure_ascii=False)
        )
        resp = client.beta.messages.create(
            model=model, max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[{"role": "user", "content": prompt}],
        )
        if resp.stop_reason in ("refusal", "max_tokens"):
            continue
        text = "".join(b.text for b in resp.content if b.type == "text")
        res = json.loads(text)["t"]
        if len(res) == len(chunk):
            out.update({src: dst.strip() for src, dst in zip(chunk, res) if dst.strip()})
    return out


def _google(titles: list[str], target: str) -> dict[str, str]:
    from deep_translator import GoogleTranslator

    tr = GoogleTranslator(source="auto", target=target)
    out: dict[str, str] = {}
    for chunk in _chunks(titles, 4500):
        try:  # cała paczka w jednym zapytaniu, nagłówek = linia
            res = tr.translate("\n".join(chunk))
            parts = [p.strip() for p in (res or "").split("\n")]
            if len(parts) == len(chunk):
                out.update({s: d for s, d in zip(chunk, parts) if d})
                continue
        except Exception:
            pass
        for t in chunk:  # awaryjnie pojedynczo
            try:
                d = tr.translate(t)
                if d:
                    out[t] = d.strip()
            except Exception:
                pass
    return out


def _gtx(titles: list[str], target: str) -> dict[str, str]:
    """Publiczne API Google Translate (to samo, z którego korzysta tłumacz w przeglądarce)."""
    import requests

    url = "https://translate.googleapis.com/translate_a/single"
    out: dict[str, str] = {}
    for chunk in _chunks(titles, 3500):
        r = requests.post(url, params={"client": "gtx", "sl": "auto", "tl": target, "dt": "t"},
                          data={"q": "\n".join(chunk)}, timeout=30,
                          headers={"User-Agent": "Mozilla/5.0"})
        r.raise_for_status()
        text = "".join(seg[0] for seg in r.json()[0] if seg and seg[0])
        parts = [p.strip() for p in text.split("\n")]
        if len(parts) == len(chunk):
            out.update({s: d for s, d in zip(chunk, parts) if d})
    return out


LAST_INFO: dict = {}


def translate_titles(titles: list[str], target: str = "pl", model: str = "claude-opus-5-5") -> dict[str, str]:
    """Zwraca słownik {oryginał: tłumaczenie}. Brakujące pozycje = brak tłumaczenia."""
    titles = list(dict.fromkeys(t for t in titles if t and t.strip()))
    if not titles or not target:
        return {}
    out: dict[str, str] = {}
    if os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"):
        try:
            out = _claude(titles, target, model)
        except Exception as e:
            print(f"  [tłumaczenie] Claude niedostępny ({e.__class__.__name__}) – używam Google Translate")
    LAST_INFO.clear()
    LAST_INFO["claude"] = len(out)
    for name, fn in (("google_api", _gtx), ("deep_translator", _google)):
        missing = [t for t in titles if t not in out]
        if not missing:
            break
        try:
            got = fn(missing, target)
            out.update(got)
            LAST_INFO[name] = len(got)
        except Exception as e:
            LAST_INFO[name] = f"{e.__class__.__name__}: {str(e)[:120]}"
            print(f"  [tłumaczenie] {name} niedostępny ({e.__class__.__name__}: {str(e)[:80]})")
    LAST_INFO["total"] = f"{len(out)}/{len(titles)}"
    return out
