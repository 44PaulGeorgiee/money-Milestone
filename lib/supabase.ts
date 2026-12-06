import { starterSnapshot, starterTransactions } from "./mockData";
import { getSupabaseClient } from "./supabase-client";
import type {
  AccountItem,
  BudgetSettings,
  IncomeStream,
  MonthlySnapshot,
  PersistedTransaction,
  ProfileSettings,
  Transaction,
  TransactionCategory,
} from "../types/milestones";
import {
  DEFAULT_USD_TO_PHP,
  reverseTransactionFromSnapshot,
  TRANSACTION_CATEGORIES,
} from "./milestones";

const STORAGE_KEY = "money-milestones-snapshots";
const TRANSACTIONS_KEY = "money-milestones-transactions";
const ACCOUNTS_KEY = "money-milestones-accounts";
const BUDGET_SETTINGS_KEY = "money-milestones-budget-settings";
const PENDING_OUTBOX_KEY = "money_pending_outbox_v1";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export type SupabaseConfigState = "configured" | "local" | "misconfigured";

export function getSupabaseConfigState(): SupabaseConfigState {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) return "configured";
  if (!SUPABASE_URL && !SUPABASE_ANON_KEY) return "local";
  return "misconfigured";
}

export const isSupabaseConfigured =
  getSupabaseConfigState() === "configured";

function getStorageMode(): Exclude<SupabaseConfigState, "misconfigured"> {
  const state = getSupabaseConfigState();
  if (state === "misconfigured") {
    throw new Error(
      "Supabase configuration is incomplete. Set both NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, or remove both to use local mode.",
    );
  }
  return state;
}

interface PendingOutboxV1 {
  version: 1;
  transactionsByUser: Record<string, PersistedTransaction[]>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAccountItem(value: unknown): value is AccountItem {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    (value.kind === "cash" ||
      value.kind === "investment" ||
      value.kind === "retirement" ||
      value.kind === "property" ||
      value.kind === "vehicle" ||
      value.kind === "other") &&
    typeof value.balance === "number" &&
    Number.isFinite(value.balance) &&
    typeof value.isLiquid === "boolean" &&
    typeof value.isPrimaryResidence === "boolean" &&
    (value.isRunwayFund === undefined ||
      typeof value.isRunwayFund === "boolean")
  );
}

function isIncomeStream(value: unknown): value is IncomeStream {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.monthlyAmount === "number" &&
    Number.isFinite(value.monthlyAmount) &&
    (value.funding === "money_funded" || value.funding === "effort_funded") &&
    typeof value.isActive === "boolean"
  );
}

function isBudgetSettings(value: unknown): value is BudgetSettings {
  if (!isRecord(value)) return false;
  return (
    typeof value.liabilities === "number" &&
    Number.isFinite(value.liabilities) &&
    typeof value.lifestyleCap === "number" &&
    Number.isFinite(value.lifestyleCap) &&
    (value.profile === undefined || isProfileSettings(value.profile))
  );
}

function isProfileSettings(value: unknown): value is ProfileSettings {
  if (!isRecord(value)) return false;
  return (
    typeof value.monthlyActiveIncome === "number" &&
    Number.isFinite(value.monthlyActiveIncome) &&
    typeof value.needsPct === "number" &&
    Number.isFinite(value.needsPct) &&
    typeof value.wantsPct === "number" &&
    Number.isFinite(value.wantsPct) &&
    typeof value.savingsPct === "number" &&
    Number.isFinite(value.savingsPct) &&
    typeof value.expectedAnnualReturnPct === "number" &&
    Number.isFinite(value.expectedAnnualReturnPct) &&
    (value.usdToPhpRate === undefined ||
      (typeof value.usdToPhpRate === "number" &&
        Number.isFinite(value.usdToPhpRate) &&
        value.usdToPhpRate > 0 &&
        value.usdToPhpRate <= 1_000_000)) &&
    (value.preferredCurrency === undefined ||
      (typeof value.preferredCurrency === "string" &&
        /^[A-Z]{3}$/.test(value.preferredCurrency))) &&
    typeof value.useIncomeBaseline === "boolean" &&
    (value.lifestyleCap === undefined ||
      value.lifestyleCap === null ||
      (typeof value.lifestyleCap === "number" &&
        Number.isFinite(value.lifestyleCap))) &&
    (value.monthlyExpensesOverride === undefined ||
      (typeof value.monthlyExpensesOverride === "number" &&
        Number.isFinite(value.monthlyExpensesOverride)))
  );
}

function mergeBudgetSettings(
  saved: BudgetSettings,
  fallback: BudgetSettings,
): BudgetSettings {
  const savedProfile = saved.profile;
  return {
    ...fallback,
    ...saved,
    profile: savedProfile
      ? {
          ...fallback.profile,
          ...savedProfile,
          preferredCurrency:
            savedProfile.preferredCurrency ??
            fallback.profile?.preferredCurrency ??
            "PHP",
        }
      : fallback.profile,
  };
}

function isTransactionCategory(value: unknown): value is TransactionCategory {
  return (
    typeof value === "string" &&
    TRANSACTION_CATEGORIES.some((category) => category === value)
  );
}

function isMonthlySnapshot(value: unknown): value is MonthlySnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.month === "string" &&
    typeof value.monthlyActiveIncome === "number" &&
    Number.isFinite(value.monthlyActiveIncome) &&
    typeof value.monthlyExpenses === "number" &&
    Number.isFinite(value.monthlyExpenses) &&
    typeof value.lifestyleCap === "number" &&
    Number.isFinite(value.lifestyleCap) &&
    typeof value.liabilities === "number" &&
    Number.isFinite(value.liabilities) &&
    typeof value.createdAt === "string" &&
    (value.monthlyPassiveIncome === undefined ||
      (typeof value.monthlyPassiveIncome === "number" &&
        Number.isFinite(value.monthlyPassiveIncome))) &&
      (value.monthlyPassiveIncomeStreamIds === undefined ||
        (Array.isArray(value.monthlyPassiveIncomeStreamIds) &&
          value.monthlyPassiveIncomeStreamIds.every(
            (id) => typeof id === "string",
          ))) &&
    (value.monthlyActiveIncomeOverride === undefined ||
      (typeof value.monthlyActiveIncomeOverride === "number" &&
        Number.isFinite(value.monthlyActiveIncomeOverride))) &&
    (value.monthlyExpensesOverride === undefined ||
      (typeof value.monthlyExpensesOverride === "number" &&
        Number.isFinite(value.monthlyExpensesOverride))) &&
    (value.monthlyPassiveIncomeOverride === undefined ||
      (typeof value.monthlyPassiveIncomeOverride === "number" &&
        Number.isFinite(value.monthlyPassiveIncomeOverride))) &&
    Array.isArray(value.accounts) &&
    value.accounts.every(isAccountItem) &&
    Array.isArray(value.incomeStreams) &&
    value.incomeStreams.every(isIncomeStream)
  );
}

function isTransaction(value: unknown): value is Transaction {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.date === "string" &&
    (value.createdAt === undefined ||
      (typeof value.createdAt === "string" &&
        Number.isFinite(Date.parse(value.createdAt)))) &&
    (value.appliedFxRate === undefined ||
      (typeof value.appliedFxRate === "number" &&
        Number.isFinite(value.appliedFxRate) &&
        value.appliedFxRate > 0 &&
        value.appliedFxRate <= 1_000_000)) &&
    (value.type === "income" ||
      value.type === "expense" ||
      value.type === "transfer") &&
    typeof value.amount === "number" &&
    Number.isFinite(value.amount) &&
    value.amount > 0 &&
    typeof value.currency === "string" &&
    /^[A-Z]{3}$/.test(value.currency) &&
    isTransactionCategory(value.category) &&
    typeof value.accountId === "string" &&
    (value.destinationAccountId === undefined ||
      typeof value.destinationAccountId === "string") &&
    (value.incomeStreamId === undefined ||
      typeof value.incomeStreamId === "string") &&
    (value.liabilityPrincipal === undefined ||
      (typeof value.liabilityPrincipal === "number" &&
        Number.isFinite(value.liabilityPrincipal) &&
        value.liabilityPrincipal >= 0 &&
        value.liabilityPrincipal <= value.amount)) &&
    typeof value.note === "string" &&
    typeof value.isRecurring === "boolean"
  );
}

function isPersistedTransaction(
  value: unknown,
): value is PersistedTransaction {
  return (
    isTransaction(value) &&
    typeof value.createdAt === "string" &&
    typeof value.appliedFxRate === "number"
  );
}

function readPendingOutbox(): PendingOutboxV1 {
  if (typeof window === "undefined") {
    return { version: 1, transactionsByUser: {} };
  }
  const stored = window.localStorage.getItem(PENDING_OUTBOX_KEY);
  if (!stored) return { version: 1, transactionsByUser: {} };

  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    throw new Error("Pending transaction sync data is invalid.");
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.transactionsByUser)) {
    throw new Error("Pending transaction sync data is invalid.");
  }
  const transactionsByUser: Record<string, PersistedTransaction[]> = {};
  for (const [userId, value] of Object.entries(parsed.transactionsByUser)) {
    if (!Array.isArray(value) || value.length > 100) {
      throw new Error("Pending transaction sync data is invalid.");
    }
    const transactions: PersistedTransaction[] = [];
    for (const transaction of value) {
      if (!isPersistedTransaction(transaction)) {
        throw new Error("Pending transaction sync data is invalid.");
      }
      transactions.push(transaction);
    }
    transactionsByUser[userId] = transactions;
  }
  return { version: 1, transactionsByUser };
}

function writePendingOutbox(outbox: PendingOutboxV1): void {
  window.localStorage.setItem(
    PENDING_OUTBOX_KEY,
    JSON.stringify(outbox),
  );
}

function addPendingTransaction(
  userId: string,
  transaction: PersistedTransaction,
): void {
  const outbox = readPendingOutbox();
  const transactions = outbox.transactionsByUser[userId] ?? [];
  const existing = transactions.find((item) => item.id === transaction.id);
  if (existing && JSON.stringify(existing) !== JSON.stringify(transaction)) {
    throw new Error("This transaction ID is already queued with different details.");
  }
  if (!existing) {
    if (transactions.length >= 100) {
      throw new Error("Pending transaction queue is full. Sync pending items first.");
    }
    writePendingOutbox({
      version: 1,
      transactionsByUser: {
        ...outbox.transactionsByUser,
        [userId]: [...transactions, transaction],
      },
    });
  }
}

function removePendingTransaction(userId: string, transactionId: string): void {
  const outbox = readPendingOutbox();
  const transactions = (outbox.transactionsByUser[userId] ?? []).filter(
    (transaction) => transaction.id !== transactionId,
  );
  const transactionsByUser = { ...outbox.transactionsByUser };
  if (transactions.length) transactionsByUser[userId] = transactions;
  else delete transactionsByUser[userId];
  writePendingOutbox({ version: 1, transactionsByUser });
}

export function loadPendingTransactionOutbox(
  userId: string,
): PersistedTransaction[] {
  return readPendingOutbox().transactionsByUser[userId] ?? [];
}

function isTransactionPayloadRow(
  value: unknown,
): value is { payload: Transaction } {
  return isRecord(value) && isTransaction(value.payload);
}

function readLocalSnapshots(): MonthlySnapshot[] {
  if (typeof window === "undefined") return [starterSnapshot];
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (!saved) return [starterSnapshot];

  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed) || !parsed.every(isMonthlySnapshot)) {
    throw new Error("Saved snapshot data is invalid. Clear it and try again.");
  }
  return parsed;
}

function readLocalTransactions(): Transaction[] {
  if (typeof window === "undefined") return starterTransactions;
  const saved = window.localStorage.getItem(TRANSACTIONS_KEY);
  if (!saved) return starterTransactions;
  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed) || !parsed.every(isTransaction)) {
    throw new Error("Saved transaction data is invalid. Clear it and try again.");
  }
  return parsed;
}

function readLocalAccounts(fallback: AccountItem[]): AccountItem[] {
  if (typeof window === "undefined") return fallback;
  const saved = window.localStorage.getItem(ACCOUNTS_KEY);
  if (!saved) return fallback;
  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed) || !parsed.every(isAccountItem)) {
    throw new Error("Saved account data is invalid. Clear it and try again.");
  }
  return parsed;
}

function writeLocalSnapshots(snapshots: MonthlySnapshot[]): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshots));
}

function requireUserId(userId: string | undefined): string {
  if (!userId) throw new Error("Sign in is required to access financial data.");
  return userId;
}

export async function loadTransactions(userId?: string): Promise<Transaction[]> {
  if (getStorageMode() === "local") return readLocalTransactions();
  const ownerId = requireUserId(userId);
  const response = await supabaseRequest(
    `money_transactions?select=payload&user_id=eq.${encodeURIComponent(ownerId)}&order=date.desc`,
    ownerId,
  );
  if (!response.ok) {
    throw new Error(`Could not load transactions from Supabase (${response.status}).`);
  }
  const rows: unknown = await response.json();
  if (
    !Array.isArray(rows) ||
    !rows.every(isTransactionPayloadRow)
  ) {
    throw new Error("Supabase returned transactions in an unexpected format.");
  }
  return rows.map((row) => row.payload);
}

export async function loadAccounts(
  fallback: AccountItem[],
  userId?: string,
): Promise<AccountItem[]> {
  if (getStorageMode() === "local") return readLocalAccounts(fallback);
  const ownerId = requireUserId(userId);
  const response = await supabaseRequest(
    `money_accounts?select=payload&user_id=eq.${encodeURIComponent(ownerId)}`,
    ownerId,
  );
  if (!response.ok) {
    throw new Error(`Could not load accounts from Supabase (${response.status}).`);
  }
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error("Supabase returned accounts in an unexpected format.");
  }
  if (rows.length === 0) return fallback;
  return rows.map((row) => {
    if (!isRecord(row) || !isAccountItem(row.payload)) {
      throw new Error("Supabase returned accounts in an unexpected format.");
    }
    return row.payload;
  });
}

export async function loadBudgetSettings(
  fallback: BudgetSettings,
  userId?: string,
): Promise<BudgetSettings> {
  if (getStorageMode() === "local") {
    const saved = window.localStorage.getItem(BUDGET_SETTINGS_KEY);
    if (!saved) return fallback;
    const parsed: unknown = JSON.parse(saved);
    if (!isBudgetSettings(parsed)) {
      throw new Error("Saved budget settings are invalid. Clear them and try again.");
    }
    return mergeBudgetSettings(parsed, fallback);
  }
  const ownerId = requireUserId(userId);
  const response = await supabaseRequest(
    `money_budget_settings?select=payload&user_id=eq.${encodeURIComponent(ownerId)}`,
    ownerId,
  );
  if (!response.ok) {
    throw new Error(`Could not load budget settings (${response.status}).`);
  }
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error("Supabase returned budget settings in an unexpected format.");
  }
  if (rows.length === 0) return fallback;
  const first = rows[0];
  if (!isRecord(first) || !isBudgetSettings(first.payload)) {
    throw new Error("Supabase returned invalid budget settings.");
  }
  return mergeBudgetSettings(first.payload, fallback);
}

export async function saveTransactionData(
  transaction: Transaction,
  transactions: Transaction[],
  currentAccounts: AccountItem[],
  nextAccounts: AccountItem[],
  currentSettings: BudgetSettings,
  nextSettings: BudgetSettings,
  userId?: string,
): Promise<{ accounts: AccountItem[]; settings: BudgetSettings }> {
  const storageMode = getStorageMode();
  const legacyFxRate =
    transaction.currency === "USD"
      ? 1
      : transaction.currency === "PHP"
        ? currentSettings.profile?.usdToPhpRate ?? DEFAULT_USD_TO_PHP
        : undefined;
  const appliedFxRate = transaction.appliedFxRate ?? legacyFxRate;
  if (appliedFxRate === undefined) {
    throw new Error(
      `An exchange rate is required for ${transaction.currency} transactions.`,
    );
  }
  const savedTransaction: PersistedTransaction = {
    ...transaction,
    createdAt: transaction.createdAt ?? new Date().toISOString(),
    appliedFxRate,
  };
  if (!isTransaction(savedTransaction)) {
    throw new Error("Transaction details are invalid.");
  }
  const savedTransactions = [
    savedTransaction,
    ...transactions.filter((item) => item.id !== savedTransaction.id),
  ];

  if (storageMode === "local") {
    window.localStorage.setItem(
      TRANSACTIONS_KEY,
      JSON.stringify(savedTransactions),
    );
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(nextAccounts));
    window.localStorage.setItem(BUDGET_SETTINGS_KEY, JSON.stringify(nextSettings));
    return { accounts: nextAccounts, settings: nextSettings };
  }
  const ownerId = requireUserId(userId);
  addPendingTransaction(ownerId, savedTransaction);
  const transactionResponse = await supabaseRequest(
    "rpc/save_money_transaction_bundle",
    ownerId,
    {
      method: "POST",
      body: JSON.stringify({
        p_transaction: savedTransaction,
        p_fx_rate:
          savedTransaction.appliedFxRate ??
          currentSettings.profile?.usdToPhpRate ??
          DEFAULT_USD_TO_PHP,
        p_accounts: currentAccounts,
        p_settings: currentSettings,
      }),
    },
  );
  if (!transactionResponse.ok) {
    throw new Error(
      `Could not save transaction to Supabase (${transactionResponse.status}).`,
    );
  }
  const saved: unknown = await transactionResponse.json();
  if (
    !isRecord(saved) ||
    !Array.isArray(saved.accounts) ||
    !saved.accounts.every(isAccountItem) ||
    !isBudgetSettings(saved.settings)
  ) {
    throw new Error("Supabase returned an invalid transaction result.");
  }
  removePendingTransaction(ownerId, savedTransaction.id);
  return {
    accounts: saved.accounts,
    settings: saved.settings,
  };
}

export async function deleteTransactionData(
  transaction: Transaction,
  transactions: Transaction[],
  currentSnapshot: MonthlySnapshot,
  currentSettings: BudgetSettings,
  userId?: string,
): Promise<{ accounts: AccountItem[]; settings: BudgetSettings }> {
  const nextTransactions = transactions.filter(
    (item) => item.id !== transaction.id,
  );
  if (nextTransactions.length === transactions.length) {
    throw new Error("This transaction is no longer in your activity.");
  }
  const nextSnapshot = reverseTransactionFromSnapshot(
    currentSnapshot,
    transaction,
  );
  const nextSettings: BudgetSettings = {
    ...currentSettings,
    liabilities: nextSnapshot.liabilities,
  };
  const storageMode = getStorageMode();

  if (storageMode === "local") {
    window.localStorage.setItem(
      TRANSACTIONS_KEY,
      JSON.stringify(nextTransactions),
    );
    window.localStorage.setItem(
      ACCOUNTS_KEY,
      JSON.stringify(nextSnapshot.accounts),
    );
    window.localStorage.setItem(
      BUDGET_SETTINGS_KEY,
      JSON.stringify(nextSettings),
    );
    return { accounts: nextSnapshot.accounts, settings: nextSettings };
  }

  const ownerId = requireUserId(userId);
  const response = await supabaseRequest(
    "rpc/delete_money_transaction_bundle",
    ownerId,
    {
      method: "POST",
      body: JSON.stringify({ p_transaction_id: transaction.id }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Could not delete transaction from Supabase (${response.status}).`,
    );
  }
  const deleted: unknown = await response.json();
  if (
    !isRecord(deleted) ||
    typeof deleted.deleted !== "boolean" ||
    !Array.isArray(deleted.accounts) ||
    !deleted.accounts.every(isAccountItem) ||
    !isBudgetSettings(deleted.settings)
  ) {
    throw new Error("Supabase returned an invalid transaction deletion result.");
  }
  return {
    accounts: deleted.accounts,
    settings: deleted.settings,
  };
}

export async function saveBudgetSettings(
  settings: BudgetSettings,
  userId?: string,
): Promise<void> {
  if (getStorageMode() === "local") {
    window.localStorage.setItem(BUDGET_SETTINGS_KEY, JSON.stringify(settings));
    return;
  }
  const ownerId = requireUserId(userId);
  const response = await supabaseRequest("money_budget_settings?on_conflict=user_id", ownerId, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ user_id: ownerId, payload: settings }),
  });
  if (!response.ok) {
    throw new Error(
      `Could not save budget settings to Supabase (${response.status}).`,
    );
  }
}

async function supabaseRequest(
  path: string,
  userId: string,
  init?: RequestInit,
): Promise<Response> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("Supabase environment variables are not configured.");
  }
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase client is unavailable.");
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(`Could not read the auth session: ${error.message}`);
  if (!data.session || data.session.user.id !== userId) {
    throw new Error("Your session expired. Sign in again to continue.");
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function loadSnapshots(userId?: string): Promise<MonthlySnapshot[]> {
  if (getStorageMode() === "local") return readLocalSnapshots();

  const ownerId = requireUserId(userId);
  const response = await supabaseRequest(
    `money_monthly_snapshots?select=payload&user_id=eq.${encodeURIComponent(ownerId)}&order=month.desc`,
    ownerId,
  );
  if (!response.ok) {
    throw new Error(`Could not load snapshots from Supabase (${response.status}).`);
  }
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error("Supabase returned snapshots in an unexpected format.");
  }
  return rows.map((row) => {
    if (!isRecord(row) || !isMonthlySnapshot(row.payload)) {
      throw new Error("Supabase returned snapshots in an unexpected format.");
    }
    return row.payload;
  });
}

export async function saveSnapshot(
  snapshot: MonthlySnapshot,
  existingSnapshots: MonthlySnapshot[],
  settings: BudgetSettings,
  userId?: string,
): Promise<void> {
  const storageMode = getStorageMode();
  const nextSnapshots = [
    snapshot,
    ...existingSnapshots.filter((item) => item.id !== snapshot.id),
  ];

  if (storageMode === "local") {
    writeLocalSnapshots(nextSnapshots);
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(snapshot.accounts));
    window.localStorage.setItem(BUDGET_SETTINGS_KEY, JSON.stringify(settings));
    return;
  }

  const ownerId = requireUserId(userId);
  const response = await supabaseRequest(
    "rpc/save_money_snapshot_bundle",
    ownerId,
    {
      method: "POST",
      body: JSON.stringify({
        p_snapshot: snapshot,
        p_accounts: snapshot.accounts,
        p_settings: settings,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`Could not save snapshot to Supabase (${response.status}).`);
  }
  void syncSnapshotToMake(snapshot, ownerId).then((status) => {
    if (status === "failed") {
      window.dispatchEvent(
        new CustomEvent("money:snapshot-sync", { detail: { status } }),
      );
    }
  });
}

export type SnapshotWebhookSyncStatus =
  | "synced"
  | "not_configured"
  | "failed";

async function syncSnapshotToMake(
  snapshot: MonthlySnapshot,
  userId: string,
): Promise<SnapshotWebhookSyncStatus> {
  try {
    const client = getSupabaseClient();
    if (!client) return "failed";
    const { data, error } = await client.auth.getSession();
    if (error || !data.session || data.session.user.id !== userId) {
      return "failed";
    }
    const response = await fetch("/api/sync-snapshot", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(snapshot),
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (response.status === 503) return "not_configured";
    return response.ok ? "synced" : "failed";
  } catch {
    return "failed";
  }
}
