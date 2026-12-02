# 🇺🇸 Bot giełdowy USA – podsumowanie dnia i prognoza na jutro

Program w Pythonie, który po sesji na Wall Street:

1. **Podsumowuje dzień:** S&P 500, Nasdaq, Dow Jones, Russell 2000, VIX, kontrakty, rentowności 10Y, dolar, ropa, złoto, bitcoin, 11 sektorów oraz ~35 największych spółek (wygrani/przegrani, szerokość rynku).
2. **Zbiera newsy** z CNBC, MarketWatch, Yahoo Finance i Google News (ostatnie 30 h), ocenia ich wydźwięk, wyciąga główne tematy (Fed, inflacja, wyniki, AI, cła…) i spółki, o których się mówi.
3. **Przewiduje kolejną sesję S&P 500:** model uczenia maszynowego (regresja logistyczna + gradient boosting) na 10 latach danych, korygowany o nastroje newsów i ruch kontraktów po zamknięciu. Podaje prawdopodobieństwo wzrostu, oczekiwany zakres, poziomy pivot, technikę i **uczciwie mierzoną skuteczność** (test walk-forward).
4. **Sygnały techniczne spółek:** wykupienie/wyprzedanie (RSI), złoty krzyż / krzyż śmierci, szczyty 52-tyg., skoki wolumenu.
5. *(opcjonalnie)* **Komentarz analityka AI po polsku** (Claude): tłumaczy newsy, sprawdza w sieci kalendarz na jutro (dane makro, Fed, wyniki spółek) i rozpisuje scenariusze.
6. *(opcjonalnie)* **Wysyła raport na Telegram.**

Raport trafia do konsoli i do pliku `raporty/raport_RRRR-MM-DD.md`.

## Instalacja

Potrzebny Python 3.10+.

```bash
cd gielda_bot
python -m venv .venv
# Windows:  .venv\Scripts\activate
# Linux/Mac: source .venv/bin/activate
pip install -r requirements.txt
```

## Uruchomienie

```bash
python bot.py            # pełny raport na żywo
python bot.py --demo     # test na danych syntetycznych (bez internetu)
python bot.py --no-ai    # bez komentarza AI
python bot.py --no-web   # komentarz AI bez wyszukiwania w sieci (taniej)
python bot.py --telegram # dodatkowo wyślij na Telegram
python bot.py --daily 22:30   # działa w tle i robi raport w każdy dzień roboczy o 22:30
```

**Kiedy uruchamiać?** Sesja w Nowym Jorku kończy się o 22:00 czasu polskiego (przez ok. 2 tygodnie w marcu i na przełomie października/listopada – o 21:00). Najlepiej ok. 22:30 albo rano przed otwarciem – wtedy prognoza uwzględnia nocny ruch kontraktów.
Jeśli uruchomisz w trakcie sesji, raport oznaczy kursy jako śródsesyjne.

## Komentarz AI (Claude) – opcjonalnie

1. Załóż konto na <https://console.anthropic.com> i wygeneruj klucz API.
2. Ustaw zmienną środowiskową:
   - Windows (PowerShell): `setx ANTHROPIC_API_KEY "sk-ant-..."` (potem nowe okno terminala)
   - Linux/Mac: `export ANTHROPIC_API_KEY="sk-ant-..."`

Bez klucza bot działa normalnie, tylko bez sekcji „Komentarz analityka AI”. Model ustawisz w `config.py` (`CLAUDE_MODEL`). Jeden raport to zwykle kilka–kilkanaście centów (więcej z wyszukiwaniem w sieci).

## Telegram – opcjonalnie

1. Napisz do **@BotFather** → `/newbot` → dostaniesz token.
2. Napisz cokolwiek do swojego bota, potem otwórz `https://api.telegram.org/bot<TOKEN>/getUpdates` i odczytaj `chat.id`.
3. Ustaw `TELEGRAM_BOT_TOKEN` i `TELEGRAM_CHAT_ID`, uruchom z `--telegram`.

## Automatyczne uruchamianie

**Linux/Mac (cron)** – pn–pt o 22:30:
```
30 22 * * 1-5 cd /ścieżka/gielda_bot && .venv/bin/python bot.py --telegram >> bot.log 2>&1
```

**Windows (Harmonogram zadań):** Utwórz zadanie → wyzwalacz: co tydzień pn–pt 22:30 → akcja: program `C:\ścieżka\gielda_bot\.venv\Scripts\python.exe`, argumenty `bot.py --telegram`, katalog startowy `C:\ścieżka\gielda_bot`.

Albo po prostu zostaw włączone `python bot.py --daily 22:30`.

## Aplikacja na telefon (Android) – „Wall Street Dziś”

W folderze `docs/` jest aplikacja mobilna (PWA). Instalujesz ją z Chrome i działa jak zwykła aplikacja: ma ikonę na ekranie głównym, otwiera się na pełnym ekranie i działa offline. Raporty generuje bot na GitHubie, a aplikacja je wyświetla.

Ma 5 zakładek: **Dziś** (S&P 500 z wykresem, indeksy, sektory, wygrani i przegrani, makro), **Spółki** (wybierasz własną listę spośród ok. 100 spółek: kurs, wykres z 30 sesji, RSI, trend, sygnały i newsy o każdej spółce; lista zapamiętuje się na telefonie), **Prognoza** (szansa na wzrost, z czego wynika, zakres, poziomy pivot, technika, skuteczność modelu, sygnały na spółkach, komentarz AI), **Newsy** (nastroje, filtry tematów i „Moje spółki”, nagłówki przetłumaczone na polski z przełącznikiem PL/EN) i **Historia** (które prognozy się sprawdziły, archiwum raportów).

### Uruchomienie (raz, ok. 10 minut)

1. Załóż konto na github.com i utwórz **publiczne** repozytorium, np. `gielda-bot`. Darmowe strony GitHub Pages działają tylko z publicznych repozytoriów. Klucze z punktu 3 i tak pozostają tajne.
2. Wgraj do niego wszystkie pliki z folderu `gielda_bot` przez *Add file → Upload files*, **razem z folderami `.github` i `docs`**.
3. *(opcjonalnie)* Dodaj klucze w *Settings → Secrets and variables → Actions → New repository secret*: `TELEGRAM_BOT_TOKEN` i `TELEGRAM_CHAT_ID` (powiadomienia), `ANTHROPIC_API_KEY` (komentarz AI).
4. *Settings → Pages*: w **Source** wybierz *Deploy from a branch*, branch **main**, folder **/docs** i kliknij Save.
5. *Actions → Raport giełdowy → Run workflow*. Po 2–3 minutach pojawi się pierwszy raport.
6. Na telefonie otwórz w Chrome adres `https://<twoja-nazwa>.github.io/gielda-bot/`. Wybierz menu ⋮ → **Dodaj do ekranu głównego / Zainstaluj aplikację** albo przycisk „Zainstaluj” w aplikacji.

Potem nowy raport pojawia się w aplikacji sam w każdy dzień roboczy ok. 22:35 (latem ok. 23:35, bo GitHub liczy czas w UTC; godzinę zmienisz w `.github/workflows/raport.yml`). Jeśli dodasz klucze Telegrama, dostaniesz też powiadomienie.

Lokalnie: `python bot.py --web docs`, a potem `python -m http.server -d docs` i otwórz http://localhost:8000.

### Plik APK (prawdziwa aplikacja na Androida)

W folderze `android/` jest natywna aplikacja, którą GitHub sam kompiluje do pliku APK. Aplikacja otwiera Twoją stronę z raportami (z punktu 6 wyżej). Ma własną ikonę i pełny ekran, działa offline, a linki do newsów otwiera w przeglądarce.

1. Najpierw wykonaj kroki 1–5 wyżej, żeby strona z raportami działała.
2. Wejdź w *Actions → Aplikacja Android (APK) → Run workflow* i poczekaj ok. 5 minut.
3. Na telefonie otwórz `https://github.com/<twoja-nazwa>/gielda-bot/releases/download/apk/WallStreetDzis.apk` (albo zakładkę **Releases** w repozytorium) i pobierz plik.
4. Otwórz pobrany plik. Android zapyta o zgodę na instalację z tego źródła: zezwól. Play Protect może ostrzec o nieznanej aplikacji: wybierz „Zainstaluj mimo to”.

APK buduje się od nowa po każdej zmianie w folderze `android/`, a kolejne wersje instalują się jako aktualizacja. Same raporty aktualizują się bez reinstalacji. Jeśli strona ma inny adres (np. własna domena), dodaj w *Settings → Secrets and variables → Actions → Variables* zmienną `APP_URL`.

Klucz podpisu (`android/wallstreet.keystore`) leży w repozytorium, żeby aktualizacje działały bez dodatkowej konfiguracji. Do prywatnego użytku to wystarczy. Gdybyś chciał publikować aplikację w Google Play, wygeneruj własny klucz i trzymaj go w sekretach.

### Tłumaczenie newsów

Nagłówki są tłumaczone na polski automatycznie. Jeśli ustawisz `ANTHROPIC_API_KEY`, tłumaczy Claude, który lepiej radzi sobie z żargonem giełdowym. Bez klucza tłumaczy darmowy Google Translate. Język zmienisz w `config.py` (`TRANSLATE_NEWS_TO`, np. `"de"`; pusty tekst wyłącza tłumaczenie). W aplikacji przełącznik PL/EN pokazuje oryginał.

## Radar SanDisk (osobna aplikacja)

Monitoring akcji SanDisk (SNDK): kurs z Yahoo Finance odświeżany co minutę, prognoza na 5 sesji (symulacja 5000 ścieżek ze zmiennością liczoną z ostatnich 20 sesji), historia wzrostów i spadków z wyjaśnieniami oraz analiza powrotu do 2000 USD sprzed splitu 8:1. To narzędzie edukacyjne, nie porada inwestycyjna.

- **Android:** plik APK `https://github.com/fearmichu/gielda-bot/releases/download/apk/RadarSanDisk.apk`. Buduje go automat *Actions → Radar SanDisk (APK)*.
- Strona jest wbudowana w aplikację (`android/app/src/sandisk/assets/index.html`), więc nie potrzebuje GitHub Pages. Wyjaśnienia wydarzeń i czynniki prognozy to stan analizy z dnia podanego w aplikacji. Żeby je odświeżyć, podmień ten plik.

## Dziennik treningów (osobna aplikacja)

Adres: `https://fearmichu.github.io/gielda-bot/trening/`.

- **Android:** plik APK `https://github.com/fearmichu/gielda-bot/releases/download/apk/Trening.apk` albo w Chrome ⋮ → **Zainstaluj aplikację**.
- **iPhone:** otwórz adres w Safari → **Udostępnij** → **Do ekranu początkowego**. Plik do zainstalowania na iOS wymaga płatnego konta Apple Developer, dlatego na iPhonie aplikacja działa z ekranu początkowego, co daje pełny ekran i działa offline.

- Kalendarz miesiąca: wykonane i zaplanowane treningi. Dotknięcie dnia pokazuje trening.
- Każdy dzień ma ćwiczenia z seriami, powtórzeniami i ciężarem, cardio, notatki i odczucia, zdjęcia oraz rolki z Instagrama.
- Rolki: wklej link albo w Instagramie wybierz **Udostępnij → Trening**. Rolkę można przypiąć do dnia albo do ćwiczenia (wtedy pokazuje się przy każdym treningu z tym ćwiczeniem).
- Plan na 12 tygodni z szablonów (niedziela: nogi i pośladki, poniedziałek: góra i brzuch). Ciężary pochodzą z ostatniego wykonanego treningu, a co 6 treningów danej partii ciała rosną o 5% (zaokrąglone do 0,5 kg).
- Dane są zapisane tylko w telefonie. W zakładce **Plan i kopia** zapiszesz kopię do pliku albo ją wczytasz.

## Dostosowanie

W `config.py` zmienisz listę spółek (`STOCKS`), sektory, kanały RSS (`NEWS_FEEDS`), okno newsów i długość historii.

## Jak rozumieć prognozę – ważne

- Kierunek rynku na jeden dzień jest w dużej mierze losowy. Dobre modele osiągają **51–55% trafności**, a S&P 500 historycznie rośnie w ok. 53% sesji, więc liczy się porównanie z wierszem „zawsze wzrost” w raporcie.
- Raport pokazuje, z czego składa się wynik (model, newsy, kontrakty), żebyś widział, skąd bierze się sygnał.
- Ocena nastrojów newsów to analiza słownikowa (VADER + słownik finansowy). Czasem się myli, np. „jobless claims fall” uzna za negatywne. Komentarz AI ocenia to dużo lepiej.
- Program nie zna świąt giełdowych NYSE przy wyznaczaniu „jutrzejszej” sesji.
- **To nie jest rekomendacja inwestycyjna.**

## Struktura

| Plik | Rola |
|---|---|
| `bot.py` | uruchomienie, parametry, harmonogram |
| `config.py` | instrumenty, kanały newsów, ustawienia |
| `data.py` | notowania z Yahoo Finance, kontrakty po sesji, dane demo |
| `news.py` | pobieranie RSS, nastroje, tematy, spółki |
| `model.py` | cechy, model ML, walidacja walk-forward, sygnały spółek |
| `report.py` | składanie raportu po polsku |
| `ai_summary.py` | komentarz Claude (opcjonalny) |
| `notify.py` | Telegram |
| `webexport.py` | dane JSON dla aplikacji |
| `docs/` | aplikacja mobilna (PWA) |
| `android/` | natywna aplikacja Android (APK) |
| `.github/workflows/android.yml` | automat: budowa APK |
| `.github/workflows/raport.yml` | automat: codzienny raport na GitHubie |
