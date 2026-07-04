# Options Edge Pro v11 — Groq AI Build

This is the next foundation version:
- App-style UI
- Groq AI chat assistant
- MarketData options chain scanner
- Exact matches + relevant contracts
- Contract rating 1–100
- Options P/L calculator

## Vercel Environment Variables

Required:
MARKETDATA_TOKEN = your MarketData.app token
GROQ_API_KEY = your Groq API key

Optional:
GROQ_MODEL = llama-3.3-70b-versatile

## Deploy

Upload this repo to GitHub, import it to Vercel, add the env variables, then deploy.

## Notes

Groq is used as the AI brain. MarketData scans contracts. The AI should guide the scan and explain the best contracts instead of trying to directly search the market itself.
