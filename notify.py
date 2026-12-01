"""Wysyłka raportu na Telegram (opcjonalnie).

Ustaw TELEGRAM_BOT_TOKEN (od @BotFather) i TELEGRAM_CHAT_ID.
"""
from __future__ import annotations

import os

import requests


def send_telegram(text: str) -> bool:
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    if not token or not chat:
        print("  [telegram] brak TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID – pomijam")
        return False
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    chunks, buf = [], ""
    for line in text.splitlines(keepends=True):  # limit Telegrama: 4096 znaków
        if len(buf) + len(line) > 3900:
            chunks.append(buf)
            buf = ""
        buf += line
    chunks.append(buf)
    ok = True
    for ch in filter(str.strip, chunks):
        r = requests.post(url, json={"chat_id": chat, "text": ch, "disable_web_page_preview": True}, timeout=20)
        ok &= r.ok
        if not r.ok:
            print(f"  [telegram] błąd {r.status_code}: {r.text[:200]}")
    return ok
