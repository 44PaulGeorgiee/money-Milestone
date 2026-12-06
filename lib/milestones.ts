import type {
  AccountItem,
  BudgetTargets,
  BudgetSettings,
  CumulativeRunwayFunding,
  CumulativeSavingsProgress,
  CurrencyCode,
  FiForecast,
  MilestoneEvaluation,
  MilestoneKey,
  MilestoneProgress,
  MonthlyCashflowBreakdown,
  MonthlySnapshot,
  MonthlyTransactionTotals,
  ProfileSettings,
  Transaction,
  TransactionCategory,
} from "../types/milestones";

export const DEFAULT_USD_TO_PHP = 56;
export const RUNWAY_TARGET_MONTHS = 6;
export const RUNWAY_STRETCH_MONTHS = 12;
export const NET_ASSETS_TARGET_PHP = 1_000_000;
export const EQUITY_RICH_TARGET_PHP = 10_000_000;

export const TRANSACTION_CATEGORIES: TransactionCategory[] = [
  "Food & Dining",
  "Housing & Utilities",
  "Transport/Mototaxi",
  "Subscriptions",
  "Debt Payoff",
  "Client Retainer",
  "Salary",
  "Dividends",
  "Business",
  "Digital Product/Passive",
  "Investment",
  "Account Transfer",
];

export const PASSIVE_INCOME_CATEGORIES: TransactionCategory[] = [
  "Dividends",
  "Digital Product/Passive",
  "Investment",
];

export function amountInUsd(
  amount: number,
  currency: CurrencyCode,
  usdToCurrencyRate?: number,
): number {
  if (currency === "USD") return amount;
  const rate = usdToCurrencyRate ?? (currency === "PHP" ? DEFAULT_USD_TO_PHP : 0);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`A valid ${currency} exchange rate is required.`);
  }
  return amount / rate;
}

export function amountInDisplayCurrency(
  amountInUsdValue: number,
  currency: CurrencyCode,
  usdToCurrencyRate?: number,
): number {
  if (currency === "USD") return Math.round(amountInUsdValue * 100) / 100;
  const rate = usdToCurrencyRate ?? (currency === "PHP" ? DEFAULT_USD_TO_PHP : 0);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`A valid ${currency} exchange rate is required.`);
  }
  const amount = amountInUsdValue * rate;
  return Math.round(amount * 100) / 100;
}

function transactionAmountInUsd(transaction: Transaction): number {
  return amountInUsd(
    transaction.amount,
    transaction.currency,
    transaction.appliedFxRate,
  );
}

/**
 * Current calculations use live accounts and settings; stored snapshots remain
 * immutable historical records and must not be used as current account state.
 */
export function withCanonicalCurrentState(
  snapshot: MonthlySnapshot,
  accounts: AccountItem[],
  settings: BudgetSettings,
): MonthlySnapshot {
  return {
    ...snapshot,
    accounts,
    liabilities: settings.liabilities,
    lifestyleCap: settings.lifestyleCap,
  };
}

export function calculateMonthlyTransactionTotals(
  transactions: Transaction[],
  month: string,
): MonthlyTransactionTotals {
  const monthTransactions = transactions.filter(
    (transaction) =>
      transaction.date.slice(0, 7) === month && transaction.type !== "transfer",
  );
  return monthTransactions.reduce<MonthlyTransactionTotals>(
    (totals, transaction) => {
      const amount = transactionAmountInUsd(transaction);
      if (transaction.type === "expense") {
        totals.expenses += amount;
      } else if (PASSIVE_INCOME_CATEGORIES.includes(transaction.category)) {
        totals.passiveIncome += amount;
        if (
          transaction.incomeStreamId &&
          !totals.passiveIncomeStreamIds.includes(transaction.incomeStreamId)
        ) {
          totals.passiveIncomeStreamIds.push(transaction.incomeStreamId);
        }
      } else {
        totals.activeIncome += amount;
      }
      return totals;
    },
    {
      activeIncome: 0,
      passiveIncome: 0,
      expenses: 0,
      hasTransactions: monthTransactions.length > 0,
      passiveIncomeStreamIds: [],
    },
  );
}

export function calculateMonthlyCashflowBreakdown(
  transactions: Transaction[],
  accounts: AccountItem[],
  month: string,
  fallbackIncome: number,
  fallbackExpenses: number,
  activeIncomeBaseline?: number,
): MonthlyCashflowBreakdown {
  const monthTransactions = transactions.filter(
    (transaction) => transaction.date.slice(0, 7) === month,
  );
  const totals = calculateMonthlyTransactionTotals(transactions, month);
  const hasTransactions = monthTransactions.length > 0;
  const income = hasTransactions
    ? (activeIncomeBaseline ?? totals.activeIncome) + totals.passiveIncome
    : fallbackIncome;
  const investmentExpenses = monthTransactions.reduce((total, transaction) => {
    if (transaction.type !== "expense" || transaction.category !== "Investment") {
      return total;
    }
    return total + transactionAmountInUsd(transaction);
  }, 0);
  const spent = hasTransactions
    ? Math.max(0, totals.expenses - investmentExpenses)
    : fallbackExpenses;
  const investmentAccountIds = new Set(
    accounts
      .filter(
        (account) =>
          account.kind === "investment" || account.kind === "retirement",
      )
      .map((account) => account.id),
  );
  const investedTransfers = monthTransactions.reduce((total, transaction) => {
    if (
      transaction.type !== "transfer" ||
      !transaction.destinationAccountId ||
      !investmentAccountIds.has(transaction.destinationAccountId)
    ) {
      return total;
    }
    return total + transactionAmountInUsd(transaction);
  }, 0);
  const invested = investmentExpenses + investedTransfers;
  const netSavings = income - spent;

  return {
    income,
    spent,
    invested,
    saved: Math.max(0, netSavings - invested),
    netSavings,
    hasTransactions,
  };
}

export function calculateMilestoneAmountRemaining(
  milestone: MilestoneProgress,
  snapshot: MonthlySnapshot,
  evaluation: MilestoneEvaluation,
  monthlyNeeds?: number,
  usdToPhpRate = DEFAULT_USD_TO_PHP,
): number {
  switch (milestone.key) {
    case "M":
      return Math.max(0, 0.01 - evaluation.margin);
    case "O":
      return Math.max(
        0,
        (monthlyNeeds ?? snapshot.monthlyExpenses) * RUNWAY_TARGET_MONTHS -
          (monthlyNeeds === undefined
            ? calculateRunwayCash(snapshot)
            : calculateOptionalityResources(snapshot)),
      );
    case "N":
      return Math.max(
        0,
        amountInUsd(NET_ASSETS_TARGET_PHP, "PHP", usdToPhpRate) -
          evaluation.investedAssets,
      );
    case "E":
      return Math.max(
        0,
        amountInUsd(EQUITY_RICH_TARGET_PHP, "PHP", usdToPhpRate) -
          evaluation.investedAssets,
      );
    case "Y":
      return Math.max(
        0,
        snapshot.monthlyExpenses - evaluation.prefundedPassiveIncome,
      );
  }
}

export function calculateMonthsToReachTarget(
  currentValue: number,
  targetValue: number,
  monthlyContribution: number,
  expectedAnnualReturnPct: number,
  interestBearingCapital = currentValue,
): number | null {
  if (currentValue >= targetValue) return 0;
  if (
    !Number.isFinite(currentValue) ||
    !Number.isFinite(targetValue) ||
    !Number.isFinite(monthlyContribution) ||
    !Number.isFinite(expectedAnnualReturnPct) ||
    monthlyContribution <= 0 ||
    expectedAnnualReturnPct < 0
  ) {
    return null;
  }

  const monthlyRate = expectedAnnualReturnPct / 100 / 12;
  if (monthlyRate === 0) {
    const months = Math.ceil((targetValue - currentValue) / monthlyContribution);
    return Number.isFinite(months) && months >= 0 ? months : null;
  }

  const investedCapital = Math.max(0, interestBearingCapital);
  const nonInvestedValue = currentValue - investedCapital;
  const targetInvestedValue = targetValue - nonInvestedValue;
  const contributionBase = monthlyContribution / monthlyRate;
  const denominator = investedCapital + contributionBase;
  const growthFactor = (targetInvestedValue + contributionBase) / denominator;
  if (
    denominator <= 0 ||
    !Number.isFinite(growthFactor) ||
    growthFactor <= 1
  ) {
    return null;
  }

  const months = Math.ceil(Math.log(growthFactor) / Math.log1p(monthlyRate));
  return Number.isFinite(months) && months >= 0 ? months : null;
}

export function applyTransactionToAccounts(
  accounts: AccountItem[],
  transaction: Transaction,
): AccountItem[] {
  if (!Number.isFinite(transaction.amount) || transaction.amount <= 0) {
    throw new Error("Transaction amount must be greater than zero.");
  }
  const amount = transactionAmountInUsd(transaction);
  const accountIdsToChange =
    transaction.type === "transfer"
      ? [transaction.accountId, transaction.destinationAccountId].filter(
          (id): id is string => Boolean(id),
        )
      : [transaction.accountId];
  for (const id of accountIdsToChange) {
    if (!accounts.some((account) => account.id === id)) {
      throw new Error(`Transaction references an unknown account: ${id}`);
    }
  }
  if (
    transaction.type === "transfer" &&
    (!transaction.destinationAccountId ||
      transaction.accountId === transaction.destinationAccountId)
  ) {
    throw new Error("Choose two different accounts for a transfer.");
  }

  return accounts.map((account) => {
    if (transaction.type === "transfer") {
      if (account.id === transaction.accountId) {
        return { ...account, balance: account.balance - amount };
      }
      if (account.id === transaction.destinationAccountId) {
        return { ...account, balance: account.balance + amount };
      }
      return account;
    }
    if (account.id !== transaction.accountId) return account;
    return {
      ...account,
      balance:
        account.balance + (transaction.type === "income" ? amount : -amount),
    };
  });
}

export function applyTransactionToSnapshot(
  snapshot: MonthlySnapshot,
  transaction: Transaction,
): MonthlySnapshot {
  if (
    transaction.type === "expense" &&
    transaction.category === "Debt Payoff"
  ) {
    const principal = transaction.liabilityPrincipal ?? 0;
    if (
      !Number.isFinite(principal) ||
      principal < 0 ||
      principal > transaction.amount
    ) {
      throw new Error("Debt principal must be between zero and the payment amount.");
    }
    return {
      ...snapshot,
      accounts: applyTransactionToAccounts(snapshot.accounts, transaction),
      liabilities: Math.max(
        0,
        snapshot.liabilities -
          amountInUsd(
            principal,
            transaction.currency,
            transaction.appliedFxRate,
          ),
      ),
    };
  }
  return {
    ...snapshot,
    accounts: applyTransactionToAccounts(snapshot.accounts, transaction),
  };
}

export function reverseTransactionFromSnapshot(
  snapshot: MonthlySnapshot,
  transaction: Transaction,
): MonthlySnapshot {
  if (!Number.isFinite(transaction.amount) || transaction.amount <= 0) {
    throw new Error("Transaction amount must be greater than zero.");
  }
  let affectedAccountIds = [transaction.accountId];
  if (transaction.type === "transfer") {
    const destinationAccountId = transaction.destinationAccountId;
    if (
      !destinationAccountId ||
      transaction.accountId === destinationAccountId
    ) {
      throw new Error("The transfer must reference two different accounts.");
    }
    affectedAccountIds = [transaction.accountId, destinationAccountId];
  }
  for (const id of affectedAccountIds) {
    if (!snapshot.accounts.some((account) => account.id === id)) {
      throw new Error(`Transaction references an unknown account: ${id}`);
    }
  }

  const amount = transactionAmountInUsd(transaction);
  const accounts = snapshot.accounts.map((account) => {
    if (transaction.type === "transfer") {
      if (account.id === transaction.accountId) {
        return { ...account, balance: account.balance + amount };
      }
      if (account.id === transaction.destinationAccountId) {
        return { ...account, balance: account.balance - amount };
      }
      return account;
    }
    if (account.id !== transaction.accountId) return account;
    return {
      ...account,
      balance:
        account.balance + (transaction.type === "income" ? -amount : amount),
    };
  });

  let liabilities = snapshot.liabilities;
  if (
    transaction.type === "expense" &&
    transaction.category === "Debt Payoff"
  ) {
    const principal = transaction.liabilityPrincipal ?? 0;
    if (
      !Number.isFinite(principal) ||
      principal < 0 ||
      principal > transaction.amount
    ) {
      throw new Error("Debt principal must be between zero and the payment amount.");
    }
    liabilities += amountInUsd(
      principal,
      transaction.currency,
      transaction.appliedFxRate,
    );
  }

  return { ...snapshot, accounts, liabilities };
}

export function snapshotWithTransactionTotals(
  snapshot: MonthlySnapshot,
  transactions: Transaction[],
  month: string,
): MonthlySnapshot {
  const totals = calculateMonthlyTransactionTotals(transactions, month);
  const isSameMonth = snapshot.month === month;
  return {
    ...snapshot,
    month,
    monthlyActiveIncome:
      (isSameMonth ? snapshot.monthlyActiveIncomeOverride : undefined) ??
      totals.activeIncome,
    monthlyExpenses:
      (isSameMonth ? snapshot.monthlyExpensesOverride : undefined) ??
      totals.expenses,
    monthlyPassiveIncome:
      (isSameMonth ? snapshot.monthlyPassiveIncomeOverride : undefined) ??
      totals.passiveIncome,
    monthlyPassiveIncomeStreamIds: totals.passiveIncomeStreamIds,
  };
}

export function calculateBudgetTargets(
  profile: ProfileSettings,
): BudgetTargets {
  const totalPercent =
    profile.needsPct + profile.wantsPct + profile.savingsPct;
  const isValid =
    [profile.needsPct, profile.wantsPct, profile.savingsPct].every(
      (percent) => Number.isFinite(percent) && percent >= 0 && percent <= 100,
    ) && Math.abs(totalPercent - 100) < 0.01;
  return {
    needs: (profile.monthlyActiveIncome * profile.needsPct) / 100,
    wants: (profile.monthlyActiveIncome * profile.wantsPct) / 100,
    savings: (profile.monthlyActiveIncome * profile.savingsPct) / 100,
    totalPercent,
    isValid,
  };
}

export function calculateTargetMonthlyExpenses(
  snapshot: MonthlySnapshot,
  profile: ProfileSettings,
): number {
  if (profile.monthlyExpensesOverride !== undefined) {
    return Math.max(0, profile.monthlyExpensesOverride);
  }
  if (snapshot.monthlyExpenses > 0) return snapshot.monthlyExpenses;
  const targets = calculateBudgetTargets(profile);
  return targets.needs + targets.wants;
}

export function calculateCumulativeSavings(
  transactions: Transaction[],
  accounts: AccountItem[],
  snapshots: MonthlySnapshot[] = [],
): CumulativeSavingsProgress {
  const monthlyFlow = new Map<string, { income: number; expenses: number }>();
  const monthlyInvestmentTransfers = new Map<string, number>();
  const monthlyInvestmentExpenses = new Map<string, number>();
  const investmentAccountIds = new Set(
    accounts
      .filter(
        (account) =>
          account.kind === "investment" || account.kind === "retirement",
      )
      .map((account) => account.id),
  );
  let investmentTransferMonths = 0;

  for (const transaction of transactions) {
    const month = transaction.date.slice(0, 7);
    if (transaction.type === "transfer") {
      if (transaction.destinationAccountId &&
          investmentAccountIds.has(transaction.destinationAccountId)) {
        monthlyInvestmentTransfers.set(
          month,
          (monthlyInvestmentTransfers.get(month) ?? 0) +
            transactionAmountInUsd(transaction),
        );
      }
      continue;
    }

    const totals = monthlyFlow.get(month) ?? { income: 0, expenses: 0 };
    const amount = transactionAmountInUsd(transaction);
    if (transaction.type === "expense") {
      totals.expenses += amount;
      if (transaction.category === "Investment") {
        monthlyInvestmentExpenses.set(
          month,
          (monthlyInvestmentExpenses.get(month) ?? 0) + amount,
        );
      }
    } else {
      totals.income += amount;
    }
    monthlyFlow.set(month, totals);
  }

  for (const snapshot of snapshots) {
    if (!monthlyFlow.has(snapshot.month)) {
      monthlyFlow.set(snapshot.month, {
        income:
          snapshot.monthlyActiveIncome +
          (snapshot.monthlyPassiveIncome ?? 0),
        expenses: snapshot.monthlyExpenses,
      });
    }
  }

  investmentTransferMonths = [...monthlyInvestmentTransfers.values()].filter(
    (amount) => amount > 0,
  ).length;
  const months = new Set([
    ...monthlyFlow.keys(),
    ...monthlyInvestmentTransfers.keys(),
  ]);
  let amount = 0;
  let qualifyingMonths = 0;
  let positiveMarginMonths = 0;

  for (const month of months) {
    const flow = monthlyFlow.get(month);
    const positiveMargin = Math.max(
      0,
      (flow?.income ?? 0) - (flow?.expenses ?? 0),
    );
    const investmentTransfer = monthlyInvestmentTransfers.get(month) ?? 0;
    const investmentExpense = monthlyInvestmentExpenses.get(month) ?? 0;
    if (positiveMargin > 0) positiveMarginMonths += 1;
    if (
      positiveMargin > 0 ||
      investmentTransfer > 0 ||
      investmentExpense > 0
    ) {
      qualifyingMonths += 1;
    }
    amount += Math.max(positiveMargin, investmentTransfer);
  }

  return {
    amount,
    qualifyingMonths,
    positiveMarginMonths,
    investmentTransferMonths,
  };
}

export function calculateCumulativeRunwayFunding(
  transactions: Transaction[],
  accounts: AccountItem[],
): CumulativeRunwayFunding {
  const designatedFunds = accounts.filter((account) => account.isRunwayFund);
  const hasRunwayPreference = accounts.some(
    (account) => account.isRunwayFund !== undefined,
  );
  const runwayAccounts =
    designatedFunds.length > 0
      ? designatedFunds
      : hasRunwayPreference
        ? []
        : [
            accounts.find(
              (account) =>
                account.kind === "cash" &&
                /emergency|reserve|transition|runway/i.test(account.name),
            ) ?? accounts.find((account) => account.kind === "cash"),
          ].filter((account): account is AccountItem => Boolean(account));
  const runwayAccountIds = new Set(runwayAccounts.map((account) => account.id));
  let amount = 0;
  let fundingActions = 0;

  for (const transaction of transactions) {
    const transactionAmount = transactionAmountInUsd(transaction);
    if (
      transaction.type === "income" &&
      runwayAccountIds.has(transaction.accountId)
    ) {
      amount += transactionAmount;
      fundingActions += 1;
    } else if (
      transaction.type === "expense" &&
      runwayAccountIds.has(transaction.accountId)
    ) {
      amount -= transactionAmount;
    } else if (transaction.type === "transfer") {
      if (runwayAccountIds.has(transaction.destinationAccountId ?? "")) {
        amount += transactionAmount;
        fundingActions += 1;
      }
      if (runwayAccountIds.has(transaction.accountId)) {
        amount -= transactionAmount;
      }
    }
  }

  return { amount: Math.max(0, amount), fundingActions };
}

export function calculateFiForecast(
  snapshot: MonthlySnapshot,
  profile: ProfileSettings,
  asOfDate: Date,
): FiForecast {
  const targetMonthlyExpenses = calculateTargetMonthlyExpenses(snapshot, profile);
  const annualPassiveIncomeNeeded = targetMonthlyExpenses * 12;
  const annualRate = profile.expectedAnnualReturnPct / 100;
  const targetInvestedCorpus =
    annualRate > 0 ? annualPassiveIncomeNeeded / annualRate : 0;
  const currentInvestedCapital = snapshot.accounts
    .filter(
      (account) =>
        account.kind === "investment" || account.kind === "retirement",
    )
    .reduce((total, account) => total + Math.max(0, account.balance), 0);
  const monthlyContribution = Math.max(
    0,
    profile.monthlyActiveIncome +
      calculatePrefundedPassiveIncome(snapshot) -
      snapshot.monthlyExpenses,
  );
  let monthsToFi: number | null = null;

  if (targetMonthlyExpenses <= 0) {
    monthsToFi = 0;
  } else if (annualRate > 0 && targetInvestedCorpus <= currentInvestedCapital) {
    monthsToFi = 0;
  } else if (annualRate > 0) {
    const monthlyRate = annualRate / 12;
    if (currentInvestedCapital > 0 || monthlyContribution > 0) {
      const contributionBase = monthlyContribution / monthlyRate;
      const months =
        Math.log(
          (targetInvestedCorpus + contributionBase) /
            (currentInvestedCapital + contributionBase),
        ) / Math.log(1 + monthlyRate);
      if (Number.isFinite(months) && months >= 0) {
        monthsToFi = Math.ceil(months);
      }
    }
  }

  let estimatedCompletionDate: string | null = null;
  if (monthsToFi !== null) {
    const completionDate = new Date(asOfDate);
    completionDate.setDate(1);
    completionDate.setMonth(completionDate.getMonth() + monthsToFi);
    estimatedCompletionDate = completionDate.toISOString();
  }

  return {
    targetMonthlyExpenses,
    annualPassiveIncomeNeeded,
    targetInvestedCorpus,
    currentInvestedCapital,
    monthlyContribution,
    monthsToFi,
    estimatedCompletionDate,
  };
}

const clampProgress = (value: number): number =>
  Math.min(100, Math.max(0, value));

export function calculateMargin(snapshot: MonthlySnapshot): number {
  return snapshot.monthlyActiveIncome - snapshot.monthlyExpenses;
}

export function calculateRunwayCash(snapshot: MonthlySnapshot): number {
  const designatedFunds = snapshot.accounts.filter(
    (account) => account.isRunwayFund,
  );
  const hasRunwayPreference = snapshot.accounts.some(
    (account) => account.isRunwayFund !== undefined,
  );
  const runwayAccounts =
    designatedFunds.length > 0
      ? designatedFunds
      : hasRunwayPreference
        ? []
        : [
          snapshot.accounts.find(
            (account) =>
              account.kind === "cash" &&
              /emergency|reserve|transition|runway/i.test(account.name),
          ) ?? snapshot.accounts.find((account) => account.kind === "cash"),
        ].filter((account): account is AccountItem => Boolean(account));
  return runwayAccounts.reduce((total, account) => total + account.balance, 0);
}

/** Designated reserve accounts are isolated from general cash and investments. */
export function calculateRunwayMonths(snapshot: MonthlySnapshot): number {
  const liquidCash = calculateRunwayCash(snapshot);
  return snapshot.monthlyExpenses > 0
    ? liquidCash / snapshot.monthlyExpenses
    : 0;
}

export function calculateOptionalityResources(snapshot: MonthlySnapshot): number {
  return snapshot.accounts
    .filter(
      (account) =>
        account.kind === "cash" ||
        account.kind === "investment" ||
        account.kind === "retirement",
    )
    .reduce((total, account) => total + Math.max(0, account.balance), 0);
}

export function calculateOptionalityRunwayMonths(
  snapshot: MonthlySnapshot,
  monthlyNeeds: number,
): number {
  return monthlyNeeds > 0
    ? calculateOptionalityResources(snapshot) / monthlyNeeds
    : 0;
}

export function calculateLiquidNetFinancialAssets(
  snapshot: MonthlySnapshot,
): number {
  return (
    snapshot.accounts
      .filter((account) => account.isLiquid)
      .reduce((total, account) => total + account.balance, 0) -
    snapshot.liabilities
  );
}

export function calculateEquityRichNetWorth(
  snapshot: MonthlySnapshot,
): number {
  return (
    snapshot.accounts
      .filter((account) => !account.isPrimaryResidence)
      .reduce((total, account) => total + account.balance, 0) -
    snapshot.liabilities
  );
}

export function calculateInvestedAssets(snapshot: MonthlySnapshot): number {
  return snapshot.accounts
    .filter(
      (account) =>
        account.kind === "investment" || account.kind === "retirement",
    )
    .reduce((total, account) => total + Math.max(0, account.balance), 0);
}

export function calculatePrefundedPassiveIncome(
  snapshot: MonthlySnapshot,
): number {
  const transactionLinkedStreams = new Set(
    snapshot.monthlyPassiveIncomeStreamIds ?? [],
  );
  const unlinkedStreamIncome = snapshot.incomeStreams
    .filter(
      (stream) =>
        stream.isActive && !transactionLinkedStreams.has(stream.id),
    )
    .reduce((total, stream) => total + stream.monthlyAmount, 0);
  return (snapshot.monthlyPassiveIncome ?? 0) + unlinkedStreamIncome;
}

export function calculatePassiveIncomeCoverage(
  snapshot: MonthlySnapshot,
): number {
  return snapshot.monthlyExpenses > 0
    ? calculatePrefundedPassiveIncome(snapshot) / snapshot.monthlyExpenses
    : 0;
}

export function hasLifestyleCreep(snapshot: MonthlySnapshot): boolean {
  return snapshot.lifestyleCap > 0 &&
    snapshot.monthlyExpenses > snapshot.lifestyleCap;
}

export function evaluateMilestones(
  snapshot: MonthlySnapshot,
  monthlyNeeds?: number,
  usdToPhpRate = DEFAULT_USD_TO_PHP,
): MilestoneEvaluation {
  const margin = calculateMargin(snapshot);
  const runwayMonths =
    monthlyNeeds === undefined
      ? calculateRunwayMonths(snapshot)
      : calculateOptionalityRunwayMonths(snapshot, monthlyNeeds);
  const liquidNetFinancialAssets = calculateLiquidNetFinancialAssets(snapshot);
  const equityRichNetWorth = calculateEquityRichNetWorth(snapshot);
  const investedAssets = calculateInvestedAssets(snapshot);
  const netAssetsTarget = amountInUsd(
    NET_ASSETS_TARGET_PHP,
    "PHP",
    usdToPhpRate,
  );
  const equityRichTarget = amountInUsd(
    EQUITY_RICH_TARGET_PHP,
    "PHP",
    usdToPhpRate,
  );
  const prefundedPassiveIncome = calculatePrefundedPassiveIncome(snapshot);
  const passiveIncomeCoverage = calculatePassiveIncomeCoverage(snapshot);

  const reached: Record<MilestoneKey, boolean> = {
    M: margin > 0,
    O: runwayMonths >= RUNWAY_TARGET_MONTHS,
    N: investedAssets >= netAssetsTarget,
    E: investedAssets >= equityRichTarget,
    Y: passiveIncomeCoverage >= 1,
  };
  const definitions: Array<
    Pick<MilestoneProgress, "key" | "name" | "title" | "currentValue" | "targetValue" | "progress">
  > = [
    {
      key: "M",
      name: "Margin",
      title: "Keep more than you spend",
      currentValue: margin,
      targetValue: 0,
      progress: margin > 0 ? 100 : 0,
    },
    {
      key: "O",
      name: "Optionality",
      title: "Build your transition fund",
      currentValue: runwayMonths,
      targetValue: RUNWAY_TARGET_MONTHS,
      progress: clampProgress((runwayMonths / RUNWAY_TARGET_MONTHS) * 100),
    },
    {
      key: "N",
      name: "Net Assets",
      title: "Grow your investment portfolio",
      currentValue: investedAssets,
      targetValue: netAssetsTarget,
      progress: clampProgress((investedAssets / netAssetsTarget) * 100),
    },
    {
      key: "E",
      name: "Equity Rich",
      title: "Grow your investments further",
      currentValue: investedAssets,
      targetValue: equityRichTarget,
      progress: clampProgress((investedAssets / equityRichTarget) * 100),
    },
    {
      key: "Y",
      name: "Your Terms",
      title: "Let passive income cover life",
      currentValue: passiveIncomeCoverage * 100,
      targetValue: 100,
      progress: clampProgress(passiveIncomeCoverage * 100),
    },
  ];

  const firstUnreachedIndex = definitions.findIndex(({ key }) => !reached[key]);
  const activeIndex =
    firstUnreachedIndex === -1 ? definitions.length - 1 : firstUnreachedIndex;
  const activeStage =
    definitions[activeIndex].key;
  const milestones = definitions.map((milestone, index) => ({
    ...milestone,
    status: index < activeIndex
      ? "unlocked"
      : index === activeIndex
        ? "active"
        : "locked",
  })) as MilestoneProgress[];

  return {
    margin,
    hasPositiveMargin: margin > 0,
    lifestyleCreep: hasLifestyleCreep(snapshot),
    runwayMonths,
    liquidNetFinancialAssets,
    equityRichNetWorth,
    investedAssets,
    prefundedPassiveIncome,
    passiveIncomeCoverage,
    activeStage,
    milestones,
  };
}

export function formatCurrency(
  amountInUsd: number,
  currency: CurrencyCode = "USD",
  usdToCurrencyRate?: number,
): string {
  const amount = amountInDisplayCurrency(amountInUsd, currency, usdToCurrencyRate);
  return new Intl.NumberFormat(currency === "PHP" ? "en-PH" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCurrencyPrecise(
  amountInUsd: number,
  currency: CurrencyCode = "USD",
  usdToCurrencyRate?: number,
): string {
  const amount = amountInDisplayCurrency(amountInUsd, currency, usdToCurrencyRate);
  return new Intl.NumberFormat(currency === "PHP" ? "en-PH" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatCompactCurrency(
  amountInUsd: number,
  currency: CurrencyCode = "USD",
  usdToCurrencyRate?: number,
): string {
  const amount = amountInDisplayCurrency(amountInUsd, currency, usdToCurrencyRate);
  return new Intl.NumberFormat(currency === "PHP" ? "en-PH" : "en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
