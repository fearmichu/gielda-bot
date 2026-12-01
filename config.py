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

# Spółki do wyboru w aplikacji: ticker -> (nazwa, [aliasy do wyszukiwania w newsach])
# Dopisz tu dowolną spółkę z giełdy USA, a pojawi się w aplikacji po następnym raporcie.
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
    "ABBV": ("AbbVie", ["AbbVie"]),
    "MRK": ("Merck", ["Merck"]),
    "PFE": ("Pfizer", ["Pfizer"]),
    "TMO": ("Thermo Fisher", ["Thermo Fisher"]),
    "ABT": ("Abbott", ["Abbott"]),
    "ISRG": ("Intuitive Surgical", ["Intuitive Surgical"]),
    "AMGN": ("Amgen", ["Amgen"]),
    "GILD": ("Gilead", ["Gilead"]),
    "CVS": ("CVS Health", ["CVS"]),
    "PEP": ("PepsiCo", ["PepsiCo", "Pepsi"]),
    "MCD": ("McDonald's", ["McDonald's"]),
    "SBUX": ("Starbucks", ["Starbucks"]),
    "NKE": ("Nike", ["Nike"]),
    "LOW": ("Lowe's", ["Lowe's"]),
    "TGT": ("Target", ["Target Corp"]),
    "CMCSA": ("Comcast", ["Comcast"]),
    "T": ("AT&T", ["AT&T"]),
    "VZ": ("Verizon", ["Verizon"]),
    "TMUS": ("T-Mobile US", ["T-Mobile"]),
    "CSCO": ("Cisco", ["Cisco"]),
    "IBM": ("IBM", ["IBM"]),
    "TXN": ("Texas Instruments", ["Texas Instruments"]),
    "AMAT": ("Applied Materials", ["Applied Materials"]),
    "LRCX": ("Lam Research", ["Lam Research"]),
    "KLAC": ("KLA", ["KLA Corp"]),
    "ARM": ("Arm Holdings", ["Arm Holdings"]),
    "TSM": ("TSMC", ["TSMC", "Taiwan Semiconductor"]),
    "ASML": ("ASML", ["ASML"]),
    "SMCI": ("Super Micro Computer", ["Super Micro", "Supermicro"]),
    "DELL": ("Dell", ["Dell"]),
    "NOW": ("ServiceNow", ["ServiceNow"]),
    "INTU": ("Intuit", ["Intuit"]),
    "PANW": ("Palo Alto Networks", ["Palo Alto Networks"]),
    "CRWD": ("CrowdStrike", ["CrowdStrike"]),
    "SNOW": ("Snowflake", ["Snowflake"]),
    "SHOP": ("Shopify", ["Shopify"]),
    "UBER": ("Uber", ["Uber"]),
    "ABNB": ("Airbnb", ["Airbnb"]),
    "SPOT": ("Spotify", ["Spotify"]),
    "RDDT": ("Reddit", ["Reddit"]),
    "PYPL": ("PayPal", ["PayPal"]),
    "XYZ": ("Block", ["Block Inc", "Cash App"]),
    "COIN": ("Coinbase", ["Coinbase"]),
    "HOOD": ("Robinhood", ["Robinhood"]),
    "MSTR": ("Strategy (MicroStrategy)", ["MicroStrategy", "Saylor"]),
    "WFC": ("Wells Fargo", ["Wells Fargo"]),
    "C": ("Citigroup", ["Citigroup", "Citi"]),
    "MS": ("Morgan Stanley", ["Morgan Stanley"]),
    "BLK": ("BlackRock", ["BlackRock"]),
    "SCHW": ("Charles Schwab", ["Schwab"]),
    "AXP": ("American Express", ["American Express", "Amex"]),
    "CAT": ("Caterpillar", ["Caterpillar"]),
    "DE": ("Deere", ["Deere"]),
    "GE": ("GE Aerospace", ["GE Aerospace", "General Electric"]),
    "HON": ("Honeywell", ["Honeywell"]),
    "LMT": ("Lockheed Martin", ["Lockheed"]),
    "RTX": ("RTX (Raytheon)", ["RTX", "Raytheon"]),
    "UNP": ("Union Pacific", ["Union Pacific"]),
    "UPS": ("UPS", ["UPS"]),
    "F": ("Ford", ["Ford Motor", "Ford"]),
    "GM": ("General Motors", ["General Motors", "GM"]),
    "RIVN": ("Rivian", ["Rivian"]),
    "LCID": ("Lucid", ["Lucid"]),
    "NEE": ("NextEra Energy", ["NextEra"]),
    "COP": ("ConocoPhillips", ["ConocoPhillips"]),
    "OXY": ("Occidental", ["Occidental"]),
    "BABA": ("Alibaba", ["Alibaba"]),
}

# Spółki widoczne w aplikacji na start (każdy może zmienić swoją listę w zakładce „Spółki”)
DEFAULT_WATCHLIST = ["AAPL", "MSFT", "NVDA", "AMZN", "TSLA", "META", "GOOGL"]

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
COMPANY_NEWS_PER_STOCK = 4      # newsy dla każdej spółki (Google News)
TRANSLATE_NEWS_TO = "pl"        # język tłumaczenia nagłówków; "" wyłącza tłumaczenie
HISTORY_PERIOD = "10y"          # historia S&P 500 do trenowania modelu
CLAUDE_MODEL = "claude-opus-5-5"
REPORTS_DIR = "raporty"
