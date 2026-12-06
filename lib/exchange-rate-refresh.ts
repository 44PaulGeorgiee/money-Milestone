import type { ExchangeRateSnapshot } from "./exchange-rates";

export class ExchangeRateRefreshError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ExchangeRateRefreshError";
  }
}

let refreshInProgress: Promise<ExchangeRateSnapshot> | null = null;

function isRateMap(value: unknown): value is Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const rates = value as Record<string, unknown>;
  return (
    rates.USD === 1 &&
    typeof rates.PHP === "number" &&
    Number.isFinite(rates.PHP) &&
    rates.PHP > 0 &&
    Object.entries(rates).every(
      ([code, rate]) =>
        /^[A-Z]{3}$/.test(code) &&
        typeof rate === "number" &&
        Number.isFinite(rate) &&
        rate > 0,
    )
  );
}

async function fetchAndStoreRates(): Promise<ExchangeRateSnapshot> {
  const apiKey = process.env.EXCHANGERATE_API_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!apiKey || !supabaseUrl || !serviceRoleKey) {
    throw new ExchangeRateRefreshError(
      "Currency rate refresh is not configured.",
      503,
    );
  }

  const providerResponse = await fetch(
    `https://v6.exchangerate-api.com/v6/${encodeURIComponent(apiKey)}/latest/USD`,
    { cache: "no-store", signal: AbortSignal.timeout(12000) },
  );
  if (!providerResponse.ok) {
    throw new ExchangeRateRefreshError(
      "The currency-rate provider request failed.",
      502,
    );
  }
  const providerData: unknown = await providerResponse.json();
  if (
    typeof providerData !== "object" ||
    providerData === null ||
    !("result" in providerData) ||
    providerData.result !== "success" ||
    !("base_code" in providerData) ||
    providerData.base_code !== "USD" ||
    !("conversion_rates" in providerData) ||
    !isRateMap(providerData.conversion_rates)
  ) {
    throw new ExchangeRateRefreshError(
      "The currency-rate provider returned invalid data.",
      502,
    );
  }

  const sourceUpdatedAt =
    "time_last_update_unix" in providerData &&
    typeof providerData.time_last_update_unix === "number" &&
    Number.isFinite(providerData.time_last_update_unix)
      ? new Date(providerData.time_last_update_unix * 1000).toISOString()
      : null;
  const updatedAt = new Date().toISOString();
  const databaseResponse = await fetch(
    `${supabaseUrl}/rest/v1/exchange_rate_snapshots?on_conflict=id`,
    {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        id: true,
        base_code: "USD",
        conversion_rates: providerData.conversion_rates,
        updated_at: updatedAt,
        source_updated_at: sourceUpdatedAt,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!databaseResponse.ok) {
    throw new ExchangeRateRefreshError(
      "Could not store refreshed currency rates.",
      502,
    );
  }

  return {
    baseCode: "USD",
    rates: providerData.conversion_rates,
    updatedAt,
    ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
  };
}

export function refreshExchangeRates(): Promise<ExchangeRateSnapshot> {
  if (!refreshInProgress) {
    refreshInProgress = fetchAndStoreRates().finally(() => {
      refreshInProgress = null;
    });
  }
  return refreshInProgress;
}
