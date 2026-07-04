export const dynamic = 'force-dynamic';

import { NextResponse } from "next/server";
import { hasMarketData } from "../../../lib/marketdata";
import { hasGroq } from "../../../lib/ai";

export async function GET() {
  return NextResponse.json({
    ok: true,
    marketData: hasMarketData(),
    groq: hasGroq(),
    openAI: hasGroq(),
    version: "v11-groq"
  });
}
