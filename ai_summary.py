"""Opcjonalny komentarz analityka AI (Claude) po polsku.

Działa, gdy ustawiona jest zmienna ANTHROPIC_API_KEY. Claude dostaje wszystkie
policzone dane + nagłówki newsów i (opcjonalnie) przeszukuje sieć, żeby sprawdzić
kalendarz na jutro: dane makro, wystąpienia Fed, wyniki spółek.
"""
from __future__ import annotations

import json

SYSTEM = """Jesteś doświadczonym analitykiem rynku akcji USA piszącym codzienny raport po polsku
dla inwestora indywidualnego. Piszesz konkretnie, bez lania wody, z liczbami.
Opierasz się na danych dostarczonych w wiadomości; nie wymyślaj kursów ani wydarzeń.
Jeśli korzystasz z wyszukiwarki, używaj jej tylko do sprawdzenia kalendarza wydarzeń
na najbliższą sesję (dane makro, Fed, wyniki spółek) i ważnych newsów, których brakuje w danych.
Prognozy przedstawiaj jako prawdopodobieństwa i scenariusze, nigdy jako pewność."""

PROMPT = """Dane z dzisiejszej sesji i wyniki modelu (JSON):

{data}

Napisz raport w Markdown z sekcjami:
1. **Podsumowanie sesji** – 4-6 zdań: co się działo, co ciągnęło rynek, które sektory/spółki się wyróżniły.
2. **Najważniejsze wiadomości** – 5-8 punktów, przetłumacz i krótko wyjaśnij znaczenie dla rynku.
3. **Kalendarz na {next_day}** – publikacje makro, Fed, wyniki spółek (jeśli możesz sprawdzić; jeśli nie – napisz to wprost).
4. **Prognoza na następną sesję** – odnieś się do prawdopodobieństwa z modelu i jego historycznej skuteczności,
   podaj scenariusz bazowy, byczy i niedźwiedzi z poziomami (pivoty, zakres zmienności).
5. **Na co uważać** – 3-4 ryzyka.
Bez wstępu i bez zastrzeżeń prawnych na końcu (są dodawane automatycznie)."""


def ai_commentary(payload: dict, next_day: str, model: str, use_web: bool = True) -> str | None:
    try:
        import anthropic
    except ImportError:
        print("  [AI] brak pakietu 'anthropic' – pomijam komentarz AI")
        return None

    client = anthropic.Anthropic()
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 5}] if use_web else []
    messages = [{"role": "user", "content": PROMPT.format(
        data=json.dumps(payload, ensure_ascii=False, indent=1, default=str), next_day=next_day)}]
    try:
        for _ in range(4):  # pause_turn: serwer może przerwać długą turę z wyszukiwaniem
            kwargs = dict(
                model=model, max_tokens=16000, system=SYSTEM, messages=messages,
                output_config={"effort": "medium"},
                betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            )
            if tools:
                kwargs["tools"] = tools
            resp = client.beta.messages.create(**kwargs)
            if resp.stop_reason == "pause_turn":
                messages = messages[:1] + [{"role": "assistant", "content": resp.content}]
                continue
            break
        if resp.stop_reason == "refusal":
            print("  [AI] model odmówił odpowiedzi – pomijam komentarz AI")
            return None
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        return text or None
    except anthropic.AuthenticationError:
        print("  [AI] nieprawidłowy klucz ANTHROPIC_API_KEY")
    except anthropic.RateLimitError:
        print("  [AI] limit zapytań – spróbuj później")
    except anthropic.APIStatusError as e:
        print(f"  [AI] błąd API ({e.status_code}): {e.message}")
    except anthropic.APIConnectionError:
        print("  [AI] brak połączenia z API Anthropic")
    return None
