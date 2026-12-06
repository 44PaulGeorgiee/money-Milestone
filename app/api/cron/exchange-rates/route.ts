import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  ExchangeRateRefreshError,
  refreshExchangeRates,
} from "../../../../lib/exchange-rate-refresh";

export const runtime = "nodejs";

function isAuthorized(request: Request, secret: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { error: "Cron authorization is not configured." },
      { status: 503 },
    );
  }
  if (!isAuthorized(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    await refreshExchangeRates();
    return NextResponse.json({ refreshed: true });
  } catch (error) {
    if (error instanceof ExchangeRateRefreshError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: "Currency rates could not be refreshed." },
      { status: 502 },
    );
  }
}
