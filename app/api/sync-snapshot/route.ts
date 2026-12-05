import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type {
  AccountItem,
  IncomeStream,
  MonthlySnapshot,
} from "../../../types/milestones";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 32 * 1024;
const RATE_WINDOW_MS = 60_000;
const USER_REQUEST_LIMIT = 20;
const IP_REQUEST_LIMIT = 40;
const MAX_RATE_BUCKETS = 10_000;
const rateBuckets = new Map<string, { startedAt: number; count: number }>();

class PayloadTooLargeError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function isFiniteNumber(value: unknown, min = -1e15, max = 1e15): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

function isAccountItem(value: unknown): value is AccountItem {
  if (!isRecord(value) ||
      !hasOnlyKeys(value, [
        "id",
        "name",
        "kind",
        "balance",
        "isLiquid",
        "isPrimaryResidence",
        "isRunwayFund",
      ])) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof value.name === "string" &&
    value.name.length <= 120 &&
    ["cash", "investment", "retirement", "property", "vehicle", "other"].includes(
      String(value.kind),
    ) &&
    isFiniteNumber(value.balance) &&
    typeof value.isLiquid === "boolean" &&
    typeof value.isPrimaryResidence === "boolean" &&
    (value.isRunwayFund === undefined || typeof value.isRunwayFund === "boolean")
  );
}

function isIncomeStream(value: unknown): value is IncomeStream {
  if (!isRecord(value) ||
      !hasOnlyKeys(value, ["id", "name", "monthlyAmount", "funding", "isActive"])) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof value.name === "string" &&
    value.name.length <= 120 &&
    isFiniteNumber(value.monthlyAmount, 0) &&
    (value.funding === "money_funded" || value.funding === "effort_funded") &&
    typeof value.isActive === "boolean"
  );
}

function isMonthlySnapshot(value: unknown): value is MonthlySnapshot {
  if (!isRecord(value) ||
      !hasOnlyKeys(value, [
        "id",
        "month",
        "monthlyActiveIncome",
        "monthlyExpenses",
        "lifestyleCap",
        "accounts",
        "liabilities",
        "incomeStreams",
        "createdAt",
        "monthlyPassiveIncome",
        "monthlyPassiveIncomeStreamIds",
        "monthlyActiveIncomeOverride",
        "monthlyExpensesOverride",
        "monthlyPassiveIncomeOverride",
      ])) {
    return false;
  }
  const validOptionalAmount = (key: string) =>
    value[key] === undefined || isFiniteNumber(value[key], 0);
  const month = value.month;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof month === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
    isFiniteNumber(value.monthlyActiveIncome, 0) &&
    isFiniteNumber(value.monthlyExpenses, 0) &&
    isFiniteNumber(value.lifestyleCap, 0) &&
    isFiniteNumber(value.liabilities, 0) &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    Array.isArray(value.accounts) &&
    value.accounts.length <= 100 &&
    value.accounts.every(isAccountItem) &&
    new Set(
      value.accounts.map((account) =>
        isRecord(account) ? account.id : null,
      ),
    ).size === value.accounts.length &&
    Array.isArray(value.incomeStreams) &&
    value.incomeStreams.length <= 100 &&
    value.incomeStreams.every(isIncomeStream) &&
    new Set(
      value.incomeStreams.map((stream) =>
        isRecord(stream) ? stream.id : null,
      ),
    ).size === value.incomeStreams.length &&
    validOptionalAmount("monthlyPassiveIncome") &&
    validOptionalAmount("monthlyActiveIncomeOverride") &&
    validOptionalAmount("monthlyExpensesOverride") &&
    validOptionalAmount("monthlyPassiveIncomeOverride") &&
    (value.monthlyPassiveIncomeStreamIds === undefined ||
      (Array.isArray(value.monthlyPassiveIncomeStreamIds) &&
        value.monthlyPassiveIncomeStreamIds.length <= 100 &&
        value.monthlyPassiveIncomeStreamIds.every(
          (id) => typeof id === "string" && id.length <= 128,
        )))
  );
}

function consumeRateLimit(key: string, limit: number, now: number): boolean {
  const current = rateBuckets.get(key);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    rateBuckets.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

function pruneRateBuckets(now: number): void {
  if (rateBuckets.size < MAX_RATE_BUCKETS) return;
  for (const [key, bucket] of rateBuckets) {
    if (now - bucket.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(key);
  }
  while (rateBuckets.size >= MAX_RATE_BUCKETS) {
    const oldestKey = rateBuckets.keys().next().value;
    if (!oldestKey) break;
    rateBuckets.delete(oldestKey);
  }
}

function requestIp(request: Request): string {
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = request.headers.get("x-real-ip")?.trim() || forwardedIp || "unknown";
  return ip.slice(0, 100);
}

async function readLimitedBody(request: Request): Promise<string> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw new PayloadTooLargeError();
  }
  if (!request.body) throw new Error("Missing body");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const bearerMatch = authorization?.match(/^Bearer\s+([^\s]+)$/i);
  if (!bearerMatch) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const now = Date.now();
  pruneRateBuckets(now);
  if (!consumeRateLimit(`ip:${requestIp(request)}`, IP_REQUEST_LIMIT, now)) {
    return NextResponse.json(
      { error: "Too many sync requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: "Snapshot sync is unavailable." },
      { status: 503 },
    );
  }

  let userId: string;
  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(bearerMatch[1]);
    if (error || !data.user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    userId = data.user.id;
  } catch {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const contentType = request.headers.get("content-type")?.split(";")[0].trim();
  if (contentType !== "application/json") {
    return NextResponse.json(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  if (!consumeRateLimit(`user:${userId}`, USER_REQUEST_LIMIT, now)) {
    return NextResponse.json(
      { error: "Too many sync requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: string;
  try {
    body = await readLimitedBody(request);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: "Payload exceeds 32 KB." }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!isMonthlySnapshot(payload)) {
    return NextResponse.json(
      { error: "Invalid monthly snapshot payload." },
      { status: 400 },
    );
  }

  const webhookUrl = process.env.MAKE_WEBHOOK_URL;
  if (!webhookUrl) {
    return NextResponse.json(
      { synced: false, reason: "not_configured" },
      { status: 503 },
    );
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return NextResponse.json({ synced: false }, { status: 502 });
    }
    return NextResponse.json({ synced: true });
  } catch {
    return NextResponse.json({ synced: false }, { status: 502 });
  }
}
