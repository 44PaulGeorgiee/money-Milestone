import { NextResponse } from "next/server";
import {
  isExchangeRateSnapshot,
  type ExchangeRateSnapshot,
} from "../../../lib/exchange-rates";
import {
  ExchangeRateRefreshError,
  refreshExchangeRates,
} from "../../../lib/exchange-rate-refresh";

export const runtime = "nodejs";

const STALE_AFTER_MS = 36 * 60 * 60 * 1000;

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: "Currency rates are not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/exchange_rate_snapshots?select=base_code,conversion_rates,updated_at,source_updated_at&id=eq.true&limit=1`,
      {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) {
      return NextResponse.json(
        { error: "Could not load the latest currency rates." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rows: unknown = await response.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      const snapshot = await refreshExchangeRates();
      return NextResponse.json(
        { ...snapshot, stale: false },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const row = rows[0];
    if (
      typeof row !== "object" ||
      row === null ||
      !("base_code" in row) ||
      !("conversion_rates" in row) ||
      !("updated_at" in row) ||
      typeof row.base_code !== "string" ||
      typeof row.updated_at !== "string"
    ) {
      return NextResponse.json(
        { error: "Stored currency rates are invalid." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    const snapshot: ExchangeRateSnapshot = {
      baseCode: row.base_code as "USD",
      rates: row.conversion_rates as Record<string, number>,
      updatedAt: row.updated_at,
      ...(typeof row.source_updated_at === "string"
        ? { sourceUpdatedAt: row.source_updated_at }
        : {}),
    };
    if (!isExchangeRateSnapshot(snapshot)) {
      return NextResponse.json(
        { error: "Stored currency rates are invalid." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        ...snapshot,
        stale: Date.now() - Date.parse(snapshot.updatedAt) > STALE_AFTER_MS,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ExchangeRateRefreshError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { error: "Could not load the latest currency rates." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
