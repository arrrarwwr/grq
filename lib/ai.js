
import { cleanFilters } from "./scanner";

const GROQ_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

export function hasOpenAI() {
  return Boolean(GROQ_KEY);
}

export function hasGroq() {
  return Boolean(GROQ_KEY);
}

function numAfter(q, regexes) {
  for (const re of regexes) {
    const m = q.match(re);
    if (m) return Number(m[1]);
  }
  return null;
}

function tickerFrom(q) {
  const known = ["PLTR", "AAPL", "TSLA", "NVDA", "MSTR", "MSTU", "SPY", "QQQ", "AMD", "META", "GOOGL", "AMZN", "MSFT", "COIN", "HOOD", "AVGO", "NFLX"];
  for (const t of known) {
    if (q.includes(t.toLowerCase())) return [t];
  }
  return null;
}

export function localParse(query, tickers = []) {
  const q = String(query || "").toLowerCase();
  const parsedTicker = tickerFrom(q);

  const filters = {
    tickers: tickers.length ? tickers : (parsedTicker || ["AAPL"]),
    strikeLimit: 100,
    limit: 50,
    relevantLimit: 25
  };

  if (q.includes("call")) filters.optionType = "call";
  if (q.includes("put")) filters.optionType = "put";
  if (q.includes("in the money") || q.includes("itm")) filters.itmOnly = true;

  let premium = numAfter(q, [
    /(?:premium|price|cost)\s*(?:of|around|near|at)?\s*\$?(\d+(?:\.\d+)?)/,
    /(?:under|below|less than|max|maximum)\s*\$?(\d+(?:\.\d+)?)/,
    /around\s*\$?(\d+(?:\.\d+)?)/,
    /\$?(\d+(?:\.\d+)?)\s*(?:premium|contract)/
  ]);

  if (q.includes("12 cent")) premium = 0.12;
  if (q.includes("20 cent")) premium = 0.20;

  if (premium != null) {
    filters.targetPremium = premium;
    filters.premiumTolerance = Math.max(0.03, premium * 0.50);
  }

  let delta = numAfter(q, [
    /delta\s*(?:above|over|greater than|min|minimum)?\s*(\d+(?:\.\d+)?)/,
    /(\d+(?:\.\d+)?)\s*delta/
  ]);
  if (delta != null) filters.minDelta = delta > 1 ? delta / 100 : delta;

  let oi = numAfter(q, [
    /(?:oi|open interest)\s*(?:above|over|greater than|min|minimum)?\s*(\d+)/,
    /(\d+)\s*(?:oi|open interest)/
  ]);
  if (oi != null) filters.minOpenInterest = oi;

  let days = numAfter(q, [
    /(?:dte|days?)\s*(?:under|below|less than|max|within)?\s*(\d+)/,
    /(?:next|within)\s*(\d+)\s*days?/
  ]);
  if (days != null) filters.maxDays = days;

  return {
    filters: cleanFilters(filters),
    source: "local fallback",
    explanation: "Groq was not available, so I used the local scanner parser."
  };
}

function extractJson(text) {
  const direct = text.trim();
  try { return JSON.parse(direct); } catch {}
  const match = direct.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch {}
  }
  return null;
}

export async function aiParse(query, tickers = []) {
  if (!GROQ_KEY) return localParse(query, tickers);

  const prompt = `
You are the AI brain for an options trading scanner app called Options Edge.

Convert this user request into strict JSON filters for a scanner.

User request:
${query}

Fallback tickers:
${(tickers || []).join(",")}

Return ONLY JSON. No markdown.

Schema:
{
  "tickers": ["PLTR"],
  "optionType": "call" | "put" | null,
  "targetPremium": number | null,
  "maxPremium": number | null,
  "minPremium": number | null,
  "premiumTolerance": number | null,
  "minDelta": number | null,
  "maxDelta": number | null,
  "minOpenInterest": number | null,
  "minVolume": number | null,
  "maxSpreadPct": number | null,
  "maxDays": number | null,
  "itmOnly": boolean,
  "strikeLimit": 100,
  "limit": 50,
  "relevantLimit": 25,
  "explanation": "short explanation"
}

Rules:
- If user says "at", "around", "near", or "premium of", use targetPremium and premiumTolerance.
- If user says "under", "below", or "less than", use maxPremium.
- Do not over-filter.
- If user says "any strike any premium", leave premium/strike constraints null.
- Always use strikeLimit 100, limit 50, relevantLimit 25.
- If ticker appears in request, use it.
`;

  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GROQ_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: "system", content: "You output only valid JSON for an options scanner." },
          { role: "user", content: prompt }
        ],
        temperature: 0.1
      })
    });

    const txt = await r.text();
    if (!r.ok) throw new Error(txt.slice(0, 500));
    const data = JSON.parse(txt);
    const content = data.choices?.[0]?.message?.content || "{}";
    const parsed = extractJson(content);
    if (!parsed) throw new Error("Groq returned non-JSON.");

    const explanation = parsed.explanation || "";
    delete parsed.explanation;

    parsed.tickers = parsed.tickers?.length ? parsed.tickers : (tickers.length ? tickers : ["AAPL"]);

    return {
      filters: cleanFilters(parsed),
      source: "groq",
      explanation
    };
  } catch (e) {
    const fallback = localParse(query, tickers);
    return {
      ...fallback,
      source: "local fallback after Groq error",
      error: e.message
    };
  }
}

export function buildAiAnswer({ query, parsed, scan }) {
  const exact = scan.exactMatches || [];
  const relevant = scan.relevantContracts || [];
  const best = exact[0] || relevant[0];

  if (!best) {
    return `I scanned the chain but didn’t find a strong match yet.

What happened:
- Raw contracts pulled: ${scan.rawCount}
- Contracts checked: ${scan.limitedCount}
- Exact matches: ${scan.exactCount}
- Relevant contracts: ${scan.relevantCount}

I’d loosen one filter: premium, delta, OI, or DTE.`;
  }

  const category = exact[0] ? "best exact match" : "best relevant alternative";

  return `I found something that matches your idea.

Best pick: ${best.ticker} ${best.expiration} ${String(best.type).toUpperCase()} $${best.strike}

Why I like it:
- Premium/mid: $${best.mid}
- Delta: ${best.delta}
- Open interest: ${best.openInterest}
- Volume: ${best.volume}
- Spread: ${best.spreadPct}%
- DTE: ${best.days}
- Rating: ${best.dealScore}/100

My take:
This is the ${category}. ${best.relevanceReason ? `It is relevant because ${best.relevanceReason}.` : ""}

Warning check: ${best.warnings}

I also pulled exact matches and relevant alternatives so you can compare nearby contracts instead of only seeing one result.`;
}
