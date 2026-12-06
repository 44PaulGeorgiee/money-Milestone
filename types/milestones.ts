export type AccountKind =
  | "cash"
  | "investment"
  | "retirement"
  | "property"
  | "vehicle"
  | "other";

export type IncomeFunding = "money_funded" | "effort_funded";

export type MilestoneKey = "M" | "O" | "N" | "E" | "Y";
export type MilestoneStatus = "unlocked" | "active" | "locked";
export type CurrencyCode = "USD" | "PHP";
export type TransactionType = "income" | "expense" | "transfer";
export type ThemeMode = "light" | "dark" | "system";
export type TransactionCategory =
  | "Food & Dining"
  | "Housing & Utilities"
  | "Transport/Mototaxi"
  | "Subscriptions"
  | "Debt Payoff"
  | "Client Retainer"
  | "Salary"
  | "Dividends"
  | "Business"
  | "Digital Product/Passive"
  | "Investment"
  | "Account Transfer";

export interface AccountItem {
  id: string;
  name: string;
  kind: AccountKind;
  balance: number;
  isLiquid: boolean;
  isPrimaryResidence: boolean;
  isRunwayFund?: boolean;
}

export interface Transaction {
  id: string;
  date: string;
  /** FX rate captured when this transaction was entered; absent only on legacy rows. */
  appliedFxRate?: number;
  /** Client creation time used to preserve the exact payload across retries. */
  createdAt?: string;
  type: TransactionType;
  amount: number;
  currency: CurrencyCode;
  category: TransactionCategory;
  accountId: string;
  destinationAccountId?: string;
  incomeStreamId?: string;
  liabilityPrincipal?: number;
  note: string;
  isRecurring: boolean;
}

export interface PersistedTransaction extends Transaction {
  appliedFxRate: number;
  createdAt: string;
}

export interface MonthlyTransactionTotals {
  activeIncome: number;
  passiveIncome: number;
  expenses: number;
  hasTransactions: boolean;
  passiveIncomeStreamIds: string[];
}

export interface MonthlyCashflowBreakdown {
  income: number;
  spent: number;
  invested: number;
  saved: number;
  netSavings: number;
  hasTransactions: boolean;
}

export interface ProfileSettings {
  monthlyActiveIncome: number;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
  expectedAnnualReturnPct: number;
  usdToPhpRate?: number;
  preferredCurrency?: CurrencyCode;
  useIncomeBaseline: boolean;
  lifestyleCap?: number | null;
  monthlyExpensesOverride?: number;
}

export interface BudgetSettings {
  liabilities: number;
  lifestyleCap: number;
  profile?: ProfileSettings;
}

export interface BudgetTargets {
  needs: number;
  wants: number;
  savings: number;
  totalPercent: number;
  isValid: boolean;
}

export interface CumulativeSavingsProgress {
  amount: number;
  qualifyingMonths: number;
  positiveMarginMonths: number;
  investmentTransferMonths: number;
}

export interface CumulativeRunwayFunding {
  amount: number;
  fundingActions: number;
}

export interface FiForecast {
  targetMonthlyExpenses: number;
  annualPassiveIncomeNeeded: number;
  targetInvestedCorpus: number;
  currentInvestedCapital: number;
  monthlyContribution: number;
  monthsToFi: number | null;
  estimatedCompletionDate: string | null;
}

export interface IncomeStream {
  id: string;
  name: string;
  monthlyAmount: number;
  funding: IncomeFunding;
  isActive: boolean;
}

export interface MonthlySnapshot {
  id: string;
  month: string;
  monthlyActiveIncome: number;
  monthlyExpenses: number;
  lifestyleCap: number;
  accounts: AccountItem[];
  liabilities: number;
  incomeStreams: IncomeStream[];
  createdAt: string;
  monthlyPassiveIncome?: number;
  monthlyPassiveIncomeStreamIds?: string[];
  monthlyActiveIncomeOverride?: number;
  monthlyExpensesOverride?: number;
  monthlyPassiveIncomeOverride?: number;
}

export interface MilestoneProgress {
  key: MilestoneKey;
  name: string;
  title: string;
  status: MilestoneStatus;
  progress: number;
  currentValue: number;
  targetValue: number;
}

export interface MilestoneEvaluation {
  margin: number;
  hasPositiveMargin: boolean;
  lifestyleCreep: boolean;
  runwayMonths: number;
  liquidNetFinancialAssets: number;
  equityRichNetWorth: number;
  investedAssets: number;
  prefundedPassiveIncome: number;
  passiveIncomeCoverage: number;
  activeStage: MilestoneKey;
  milestones: MilestoneProgress[];
}
