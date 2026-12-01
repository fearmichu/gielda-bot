"""Konfiguracja: lista instrumentów, źródła newsów, parametry."""

INDICES = {
    "^GSPC": "S&P 500",
    "^IXIC": "Nasdaq Composite",
    "^DJI": "Dow Jones",
    "^RUT": "Russell 2000",
    "^VIX": "VIX (indeks strachu)",
}

MACRO = {
    "ES=F": "Kontrakty S&P 500",
    "NQ=F": "Kontrakty Nasdaq 100",
    "^TNX": "Rentowność 10Y USA",
    "DX-Y.NYB": "Indeks dolara (DXY)",
    "CL=F": "Ropa WTI",
    "GC=F": "Złoto",
    "BTC-USD": "Bitcoin",
}

SECTORS = {
    "XLK": "Technologia",
    "XLF": "Finanse",
    "XLV": "Ochrona zdrowia",
    "XLE": "Energia",
    "XLY": "Dobra cykliczne",
    "XLP": "Dobra podstawowe",
    "XLI": "Przemysł",
    "XLU": "Użyteczność publiczna",
    "XLB": "Materiały",
    "XLRE": "Nieruchomości",
    "XLC": "Komunikacja",
}

# Obserwowane spółki: ticker -> (nazwa, [aliasy do wyszukiwania w newsach])
STOCKS = {
    "AAPL": ("Apple", ["Apple", "iPhone"]),
    "MSFT": ("Microsoft", ["Microsoft"]),
    "NVDA": ("Nvidia", ["Nvidia"]),
    "AMZN": ("Amazon", ["Amazon"]),
    "GOOGL": ("Alphabet", ["Alphabet", "Google"]),
    "META": ("Meta", ["Meta Platforms", "Facebook", "Meta"]),
    "TSLA": ("Tesla", ["Tesla"]),
    "AVGO": ("Broadcom", ["Broadcom"]),
    "BRK-B": ("Berkshire Hathaway", ["Berkshire"]),
    "JPM": ("JPMorgan", ["JPMorgan", "JP Morgan"]),
    "V": ("Visa", ["Visa"]),
    "MA": ("Mastercard", ["Mastercard"]),
    "LLY": ("Eli Lilly", ["Eli Lilly", "Lilly"]),
    "UNH": ("UnitedHealth", ["UnitedHealth"]),
    "XOM": ("Exxon Mobil", ["Exxon"]),
    "CVX": ("Chevron", ["Chevron"]),
    "COST": ("Costco", ["Costco"]),
    "WMT": ("Walmart", ["Walmart"]),
    "HD": ("Home Depot", ["Home Depot"]),
    "PG": ("Procter & Gamble", ["Procter"]),
    "JNJ": ("Johnson & Johnson", ["Johnson & Johnson"]),
    "KO": ("Coca-Cola", ["Coca-Cola"]),
    "NFLX": ("Netflix", ["Netflix"]),
    "DIS": ("Disney", ["Disney"]),
    "AMD": ("AMD", ["AMD", "Advanced Micro Devices"]),
    "INTC": ("Intel", ["Intel"]),
    "MU": ("Micron", ["Micron"]),
    "QCOM": ("Qualcomm", ["Qualcomm"]),
    "ORCL": ("Oracle", ["Oracle"]),
    "CRM": ("Salesforce", ["Salesforce"]),
    "ADBE": ("Adobe", ["Adobe"]),
    "PLTR": ("Palantir", ["Palantir"]),
    "BAC": ("Bank of America", ["Bank of America"]),
    "GS": ("Goldman Sachs", ["Goldman"]),
    "BA": ("Boeing", ["Boeing"]),
}

NEWS_FEEDS = {
    "CNBC Top News": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114",
    "CNBC Finance": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664",
    "CNBC Economy": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258",
    "MarketWatch": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    "MarketWatch Pulse": "https://feeds.content.dowjones.io/public/rss/mw_marketpulse",
    "Yahoo Finance": "https://finance.yahoo.com/news/rssindex",
    "Google News – Wall Street": (
        "https://news.google.com/rss/search?q=%22stock+market%22+OR+%22Wall+Street%22+OR+%22S%26P+500%22"
        "+when:1d&hl=en-US&gl=US&ceid=US:en"
    ),
    "Google News – Fed/makro": (
        "https://news.google.com/rss/search?q=Fed+OR+inflation+OR+%22jobs+report%22+OR+treasury+yields"
        "+when:1d&hl=en-US&gl=US&ceid=US:en"
    ),
}

NEWS_MAX_AGE_HOURS = 30
HISTORY_PERIOD = "10y"          # historia S&P 500 do trenowania modelu
CLAUDE_MODEL = "claude-opus-5-5"
REPORTS_DIR = "raporty"
