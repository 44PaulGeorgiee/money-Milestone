import type { CurrencyCode } from "../types/milestones";
import { DEFAULT_USD_TO_PHP } from "./milestones";

export const EXCHANGE_RATE_CACHE_KEY = "money-milestones-exchange-rates-v1";
export const FALLBACK_EXCHANGE_RATES: Record<string, number> = {
  USD: 1,
  PHP: DEFAULT_USD_TO_PHP,
};

export interface ExchangeRateSnapshot {
  baseCode: "USD";
  rates: Record<CurrencyCode, number>;
  updatedAt: string;
  sourceUpdatedAt?: string;
  stale?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isExchangeRateSnapshot(
  value: unknown,
): value is ExchangeRateSnapshot {
  if (
    !isRecord(value) ||
    value.baseCode !== "USD" ||
    typeof value.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    !isRecord(value.rates)
  ) {
    return false;
  }
  return Object.entries(value.rates).every(
    ([code, rate]) =>
      /^[A-Z]{3}$/.test(code) &&
      typeof rate === "number" &&
      Number.isFinite(rate) &&
      rate > 0,
  ) && value.rates.USD === 1 &&
    typeof value.rates.PHP === "number" &&
    Number.isFinite(value.rates.PHP) &&
    value.rates.PHP > 0;
}

export function readCachedExchangeRates(): ExchangeRateSnapshot | null {
  if (typeof window === "undefined") return null;
  const cached = window.localStorage.getItem(EXCHANGE_RATE_CACHE_KEY);
  if (!cached) return null;
  try {
    const parsed: unknown = JSON.parse(cached);
    return isExchangeRateSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function cacheExchangeRates(snapshot: ExchangeRateSnapshot): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(EXCHANGE_RATE_CACHE_KEY, JSON.stringify(snapshot));
}

export function currencyDisplayName(code: CurrencyCode): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function currencySymbol(code: CurrencyCode): string {
  try {
    const part = new Intl.NumberFormat("en", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((item) => item.type === "currency");
    return part?.value ?? code;
  } catch {
    return code;
  }
}

export function supportedCurrencies(
  rates: Record<string, number>,
): CurrencyCode[] {
  return Object.keys(rates)
    .filter((code) => /^[A-Z]{3}$/.test(code))
    .sort((left, right) => {
      if (left === "PHP") return -1;
      if (right === "PHP") return 1;
      if (left === "USD") return -1;
      if (right === "USD") return 1;
      return currencyDisplayName(left).localeCompare(currencyDisplayName(right));
    });
}
