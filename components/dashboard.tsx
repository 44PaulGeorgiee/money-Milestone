"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AuthScreen from "./auth-screen";
import {
  DEFAULT_USD_TO_PHP,
  calculateMilestoneAmountRemaining,
  calculateMonthsToReachTarget,
  calculateMonthlyCashflowBreakdown,
  calculateBudgetTargets,
  calculateCumulativeSavings,
  amountInDisplayCurrency,
  amountInUsd,
  applyTransactionToSnapshot,
  reverseTransactionFromSnapshot,
  calculateFiForecast,
  calculateOptionalityResources,
  calculatePrefundedPassiveIncome,
  EQUITY_RICH_TARGET_PHP,
  evaluateMilestones,
  formatCompactCurrency as formatCompactCurrencyAtRate,
  formatCurrency as formatCurrencyAtRate,
  formatCurrencyPrecise,
  NET_ASSETS_TARGET_PHP,
  RUNWAY_TARGET_MONTHS,
  snapshotWithTransactionTotals,
  withCanonicalCurrentState,
} from "../lib/milestones";
import {
  cacheExchangeRates,
  currencySymbol,
  FALLBACK_EXCHANGE_RATES,
  isExchangeRateSnapshot,
  readCachedExchangeRates,
  supportedCurrencies,
} from "../lib/exchange-rates";
import {
  newUserProfile,
  newUserSnapshot,
  starterProfile,
  starterSnapshot,
  starterTransactions,
} from "../lib/mockData";
import { createId } from "../lib/ids";
import { getSupabaseClient } from "../lib/supabase-client";
import {
  getSupabaseConfigState,
  isSupabaseConfigured,
  loadAccounts,
  loadPendingTransactionOutbox,
  loadBudgetSettings,
  loadSnapshots,
  loadTransactions,
  deleteTransactionData,
  saveBudgetSettings,
  saveSnapshot,
  saveTransactionData,
} from "../lib/supabase";
import QuickTransactionDrawer from "./quick-transaction-drawer";
import ProfileView from "./profile-view";
import ThemeToggle from "./theme-toggle";
import TransactionsList from "./transactions-list";
import type {
  AccountItem,
  BudgetSettings,
  CurrencyCode,
  MilestoneKey,
  MonthlySnapshot,
  ProfileSettings,
  Transaction,
} from "../types/milestones";

type ViewName = "Dashboard" | "Accounts" | "Transactions" | "Log" | "Profile";
type IconName =
  | "home"
  | "wallet"
  | "clock"
  | "receipt"
  | "profile"
  | "plus"
  | "arrow"
  | "spark"
  | "close";

function Icon({
  name,
  size = 20,
}: {
  name: IconName;
  size?: number;
}) {
  const paths: Record<IconName, React.ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    wallet: <><rect x="3" y="5" width="18" height="15" rx="3" /><path d="M3 9h18M16 14h2" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    receipt: <><path d="M5 3h14v18l-3-2-4 2-4-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
    profile: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  };
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function ProgressBar({ value, className = "" }: { value: number; className?: string }) {
  const progress = Math.min(100, Math.max(0, value));
  return (
    <div
      className={`progress-track ${className}`}
      role="progressbar"
      aria-label="Milestone progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
    >
      <div className="progress-fill" style={{ width: `${progress}%` }} />
    </div>
  );
}

function monthlyNeedsFor(
  profile: ProfileSettings,
  snapshot: MonthlySnapshot,
): number {
  return profile.monthlyActiveIncome > 0
    ? calculateBudgetTargets(profile).needs
    : Math.max(0, snapshot.monthlyExpenses);
}

function DashboardHome({
  snapshot,
  transactions,
  snapshots,
  profile,
  currency,
  fxRate,
  phpFxRate,
  activePeriod,
  onQuickEntry,
}: {
  snapshot: MonthlySnapshot;
  transactions: Transaction[];
  snapshots: MonthlySnapshot[];
  profile: ProfileSettings;
  currency: CurrencyCode;
  fxRate: number;
  phpFxRate: number;
  activePeriod: string;
  onQuickEntry: () => void;
}) {
  const [selectedStageKey, setSelectedStageKey] =
    useState<MilestoneKey | null>(null);
  const formatCurrency = (amount: number) =>
    formatCurrencyAtRate(amount, currency, fxRate);
  const formatPreciseCurrency = (amount: number) =>
    formatCurrencyPrecise(amount, currency, fxRate);
  const formatPhpCurrency = (amount: number) =>
    formatCurrencyAtRate(amount, "PHP", phpFxRate);
  const formatPhpTarget = (amount: number) =>
    new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
      maximumFractionDigits: 0,
    }).format(amount);
  const monthlyNeeds = monthlyNeedsFor(profile, snapshot);
  const evaluation = evaluateMilestones(snapshot, monthlyNeeds, phpFxRate);
  const active = evaluation.milestones.find(
    (milestone) => milestone.key === evaluation.activeStage,
  )!;
  const selectedStage =
    evaluation.milestones.find(
      (milestone) => milestone.key === (selectedStageKey ?? active.key),
    ) ?? active;
  const selectedStageNumber =
    evaluation.milestones.findIndex(
      (milestone) => milestone.key === selectedStage.key,
    ) + 1;
  const stageNumber = evaluation.milestones.findIndex(
    (milestone) => milestone.key === active.key,
  ) + 1;
  const allStagesCompleted = evaluation.milestones.every(
    (milestone) => milestone.progress >= 100,
  );
  const currentPeriodSnapshot =
    (activePeriod === snapshot.month
      ? snapshot
      : snapshots.find((item) => item.month === activePeriod)) ?? snapshot;
  const fallbackActiveIncome =
    profile.useIncomeBaseline || currentPeriodSnapshot.monthlyActiveIncome <= 0
      ? profile.monthlyActiveIncome
      : currentPeriodSnapshot.monthlyActiveIncome;
  const fallbackExpenses =
    activePeriod === new Date().toISOString().slice(0, 7) &&
    profile.monthlyExpensesOverride !== undefined
      ? profile.monthlyExpensesOverride
      : currentPeriodSnapshot.monthlyExpenses;
  const cashflow = calculateMonthlyCashflowBreakdown(
    transactions,
    snapshot.accounts,
    activePeriod,
    fallbackActiveIncome + (currentPeriodSnapshot.monthlyPassiveIncome ?? 0),
    fallbackExpenses,
    profile.useIncomeBaseline ? profile.monthlyActiveIncome : undefined,
  );
  const cumulativeSavings = calculateCumulativeSavings(
    transactions,
    snapshot.accounts,
    snapshots,
  );
  const investmentAccounts = snapshot.accounts.filter(
    (account) =>
      account.kind === "investment" || account.kind === "retirement",
  );
  const investmentBalance = investmentAccounts.reduce(
    (total, account) => total + Math.max(0, account.balance),
    0,
  );
  const cashBalance = snapshot.accounts
    .filter((account) => account.kind === "cash")
    .reduce((total, account) => total + Math.max(0, account.balance), 0);
  const runwayMonthsByNeeds = evaluation.runwayMonths;
  const monthlyPassiveIncome = calculatePrefundedPassiveIncome(snapshot);
  const activeIncomeStreams = snapshot.incomeStreams.filter(
    (stream) => stream.isActive,
  );
  const investmentStreamIncome = activeIncomeStreams
    .filter((stream) => stream.funding === "money_funded")
    .reduce((total, stream) => total + Math.max(0, stream.monthlyAmount), 0);
  const businessStreamIncome = activeIncomeStreams
    .filter((stream) => stream.funding === "effort_funded")
    .reduce((total, stream) => total + Math.max(0, stream.monthlyAmount), 0);
  const savingsBreakdownTotal =
    Math.max(0, cashflow.invested) + Math.max(0, cashflow.saved);
  const investedShare = savingsBreakdownTotal
    ? (Math.max(0, cashflow.invested) / savingsBreakdownTotal) * 100
    : 0;
  const savedShare = savingsBreakdownTotal
    ? 100 - investedShare
    : 0;
  const selectedStageValue = (() => {
    switch (selectedStage.key) {
      case "M":
        return formatCurrency(evaluation.margin);
      case "O":
        return `${evaluation.runwayMonths.toFixed(1)} months`;
      case "N":
        return formatPhpCurrency(evaluation.investedAssets);
      case "E":
        return formatPhpCurrency(evaluation.investedAssets);
      case "Y":
        return `${Math.round(evaluation.passiveIncomeCoverage * 100)}%`;
    }
  })();
  const stageStatusLabel =
    selectedStage.key === evaluation.activeStage
      ? "Active level"
      : selectedStage.status === "unlocked"
        ? "Completed"
        : "Locked";
  const selectedStageProgress = selectedStage.progress.toFixed(1);
  const forecastIncome =
    profile.monthlyActiveIncome > 0
      ? profile.monthlyActiveIncome
      : cashflow.income;
  const plannedMonthlySavings =
    Math.max(0, forecastIncome) * Math.max(0, profile.savingsPct) / 100;
  const monthlyContribution = Math.min(
    plannedMonthlySavings,
    Math.max(0, cashflow.netSavings),
  );
  const fiForecast = calculateFiForecast(snapshot, profile, new Date());
  const investedCapital = snapshot.accounts
    .filter(
      (account) =>
        account.kind === "investment" || account.kind === "retirement",
    )
    .reduce((total, account) => total + Math.max(0, account.balance), 0);
  const amountRemaining = allStagesCompleted
    ? 0
    : calculateMilestoneAmountRemaining(
        active,
        snapshot,
        evaluation,
        monthlyNeeds,
        phpFxRate,
      );
  const targetValue = (() => {
    switch (active.key) {
      case "M":
        return 0.01;
      case "O":
        return monthlyNeeds * RUNWAY_TARGET_MONTHS;
      case "N":
        return amountInUsd(NET_ASSETS_TARGET_PHP, "PHP", phpFxRate);
      case "E":
        return amountInUsd(EQUITY_RICH_TARGET_PHP, "PHP", phpFxRate);
      case "Y":
        return fiForecast.targetInvestedCorpus;
    }
  })();
  const currentValue = (() => {
    switch (active.key) {
      case "M":
        return evaluation.margin;
      case "O":
        return calculateOptionalityResources(snapshot);
      case "N":
        return evaluation.investedAssets;
      case "E":
        return evaluation.investedAssets;
      case "Y":
        return fiForecast.currentInvestedCapital;
    }
  })();
  const monthsRemaining = allStagesCompleted
    ? 0
    : active.key === "Y" && profile.expectedAnnualReturnPct <= 0
      ? null
      : calculateMonthsToReachTarget(
          currentValue,
          targetValue,
          monthlyContribution,
          active.key === "O" || active.key === "M"
            ? 0
            : profile.expectedAnnualReturnPct,
          active.key === "N" || active.key === "E"
            ? investedCapital
            : active.key === "Y"
              ? fiForecast.currentInvestedCapital
              : 0,
        );
  const periodLabel = new Date(`${activePeriod}-02T12:00:00`).toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric" },
  );
  const activeValue = (() => {
    switch (active.key) {
      case "M":
        return formatCurrency(evaluation.margin);
      case "O":
        return `${evaluation.runwayMonths.toFixed(1)} months`;
      case "N":
        return formatPhpCurrency(evaluation.investedAssets);
      case "E":
        return formatPhpCurrency(evaluation.investedAssets);
      case "Y":
        return `${Math.round(evaluation.passiveIncomeCoverage * 100)}%`;
    }
  })();
  const activeTarget = (() => {
    switch (active.key) {
      case "M":
        return "Positive monthly margin";
      case "O":
        return `${RUNWAY_TARGET_MONTHS} months - ${formatCurrency(monthlyNeeds * RUNWAY_TARGET_MONTHS)}`;
      case "N":
        return `Investments worth ${formatPhpTarget(NET_ASSETS_TARGET_PHP)} PHP benchmark`;
      case "E":
        return `Investments worth ${formatPhpTarget(EQUITY_RICH_TARGET_PHP)} PHP benchmark`;
      case "Y":
        return `Passive income covering ${formatCurrency(snapshot.monthlyExpenses)} / month`;
    }
  })();
  const runwayEstimate = allStagesCompleted
    ? "Completed"
    : monthlyContribution <= 0
      ? "Paused / Adjust allocation"
      : active.key === "Y" && profile.expectedAnnualReturnPct <= 0
        ? "Set a positive return assumption"
        : monthsRemaining === null
          ? "Not currently on track"
          : monthsRemaining === 0
            ? "Ready now"
            : `About ${monthsRemaining} months`;

  return (
    <>
      <section className="level-overview" aria-label="MONEY milestone levels">
        <div className="level-overview-heading">
          <div>
            <p className="dashboard-kpi-label">YOUR M.O.N.E.Y. PATH</p>
            <h2>
              Active level: {active.key} · {active.name}
            </h2>
          </div>
          <span className="level-active-badge">ACTIVE</span>
        </div>
        <div className="level-selector" role="group" aria-label="Choose a milestone level">
          {evaluation.milestones.map((milestone, index) => {
            const isSelected = selectedStage.key === milestone.key;
            const status =
              milestone.key === evaluation.activeStage
                ? "Active"
                : milestone.status === "unlocked"
                  ? "Complete"
                  : "Locked";
            return (
              <button
                key={milestone.key}
                type="button"
                className={`level-selector-button${isSelected ? " level-selector-button-selected" : ""}${milestone.key === evaluation.activeStage ? " level-selector-button-active" : ""}`}
                aria-pressed={isSelected}
                aria-label={`${milestone.key}, ${milestone.name}, ${status}, stage ${index + 1} of 5`}
                onClick={() => setSelectedStageKey(milestone.key)}
              >
                <span className="level-selector-letter">{milestone.key}</span>
                <span className="level-selector-meta">
                  <strong>{milestone.name}</strong>
                  <small>{status} · {milestone.progress.toFixed(1)}%</small>
                  <span className="level-selector-progress" aria-hidden="true">
                    <i style={{ width: `${milestone.progress}%` }} />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <article className="level-detail-card" aria-live="polite">
          <div className="level-detail-heading">
            <div>
              <p className="dashboard-kpi-label">
                LEVEL {selectedStageNumber} OF 5 · {stageStatusLabel.toUpperCase()}
              </p>
              <h3>{selectedStage.name}</h3>
              <p>{selectedStage.title}</p>
            </div>
            <strong className="level-detail-value">{selectedStageValue}</strong>
          </div>
          <div
            className="runway-kpi-progress-label level-progress-label"
            aria-label={`${selectedStageProgress} percent progress`}
          >
            <span>Level progress</span>
            <strong>{selectedStageProgress}%</strong>
          </div>
          <ProgressBar value={selectedStage.progress} className="level-progress-bar" />
          {(selectedStage.key === "N" || selectedStage.key === "E") && (
            <p className="level-investment-goal">
              {formatPhpCurrency(selectedStage.currentValue)} of{" "}
              {formatPhpCurrency(selectedStage.targetValue)} PHP invested
              <span>
                {formatPhpCurrency(
                  Math.max(
                    0,
                    selectedStage.targetValue - selectedStage.currentValue,
                  ),
                )}{" "}
                PHP to go
              </span>
            </p>
          )}

          <div className="level-specific-metric">
            {selectedStage.key === "M" && (
              <>
                <div>
                  <span>Consistent margin / investing months</span>
                  <strong>{cumulativeSavings.qualifyingMonths} months</strong>
                </div>
                <p>
                  Counts each month with a positive margin or an investment contribution.
                </p>
              </>
            )}
            {selectedStage.key === "O" && (
              <>
                <div>
                  <span>Estimated runway at your monthly needs</span>
                  <strong>
                    {monthlyNeeds > 0 ? `${runwayMonthsByNeeds.toFixed(1)} months` : "Set your needs"}
                  </strong>
                </div>
                <p>
                  Monthly needs: {formatCurrency(monthlyNeeds)} · cash available: {formatCurrency(cashBalance)} · invested: {formatCurrency(investmentBalance)}
                </p>
                <p>
                  Formula: estimated {RUNWAY_TARGET_MONTHS}-month target ={" "}
                  {RUNWAY_TARGET_MONTHS} × your budgeted monthly needs
                  ({formatCurrency(monthlyNeeds)} per month). If no income
                  baseline is set, reported monthly expenses are used as the
                  needs estimate. This is an estimate, not guaranteed survival
                  time.
                </p>
              </>
            )}
            {selectedStage.key === "N" && (
              <>
                <div>
                  <span>Passive income toward monthly needs</span>
                  <strong>{formatCurrency(monthlyPassiveIncome)} / {formatCurrency(monthlyNeeds)}</strong>
                </div>
                <p>
                  {monthlyNeeds > monthlyPassiveIncome
                    ? `${formatCurrency(monthlyNeeds - monthlyPassiveIncome)} more per month to cover your needs.`
                    : "Your current passive income covers your monthly needs."}
                </p>
                <p>
                  Fixed PHP benchmark: {formatPhpTarget(NET_ASSETS_TARGET_PHP)}.
                  This is an arbitrary preset threshold, not a figure derived
                  from your income or expenses.
                </p>
              </>
            )}
            {selectedStage.key === "E" && (
              <>
                <div>
                  <span>Investment portfolio</span>
                  <strong>{formatPhpCurrency(evaluation.investedAssets)}</strong>
                </div>
                <p>
                  Fixed PHP benchmark: {formatPhpTarget(EQUITY_RICH_TARGET_PHP)}.
                  This is an arbitrary preset threshold, not a figure derived
                  from your income or expenses.
                </p>
              </>
            )}
            {selectedStage.key === "Y" && (
              <>
                <div>
                  <span>Estimated monthly income from investments and business</span>
                  <strong>{formatCurrency(monthlyPassiveIncome)}</strong>
                </div>
                <p>
                  Configured monthly streams — investments: {formatCurrency(investmentStreamIncome)} · business: {formatCurrency(businessStreamIncome)}
                </p>
              </>
            )}
          </div>

          <div className="level-monthly-summary">
            <p className="dashboard-kpi-label">
              {periodLabel} · MONTHLY SUMMARY
            </p>
            <div className="level-cashflow-values">
              <div><span>Earned</span><strong>{formatCurrency(cashflow.income)}</strong></div>
              <div><span>Spent</span><strong>{formatCurrency(cashflow.spent)}</strong></div>
              <div><span>Saved</span><strong>{formatCurrency(cashflow.saved)}</strong></div>
            </div>
            <div className="level-savings-detail">
              <div className="level-savings-chart-wrap">
                <div
                  className={`level-savings-chart${savingsBreakdownTotal === 0 ? " level-savings-chart-empty" : ""}`}
                  style={{
                    background: savingsBreakdownTotal > 0
                      ? `conic-gradient(#aabd65 0% ${investedShare}%, #527c68 ${investedShare}% 100%)`
                      : undefined,
                  }}
                  role="img"
                  aria-label={`Savings allocation: ${Math.round(investedShare)} percent invested, ${Math.round(savedShare)} percent saved`}
                >
                  <span>{Math.round(investedShare)}%</span>
                </div>
                <div className="level-savings-legend">
                  <span><i className="level-legend-invested" />Invested this month <strong>{formatCurrency(cashflow.invested)} · {Math.round(investedShare)}%</strong></span>
                  <span><i className="level-legend-saved" />Saved this month <strong>{formatCurrency(cashflow.saved)} · {Math.round(savedShare)}%</strong></span>
                  <span className="level-investment-total">Current invested balance <strong>{formatCurrency(investmentBalance)}</strong></span>
                </div>
              </div>
              <div className="level-investment-holdings">
                <span>Investment accounts</span>
                {investmentAccounts.length > 0 ? investmentAccounts.map((account) => (
                  <div key={account.id}>
                    <span>{account.name}</span>
                    <strong>{formatCurrency(account.balance)}</strong>
                  </div>
                )) : <p>No investment accounts yet.</p>}
              </div>
            </div>
          </div>
        </article>
      </section>

      <div className="section-heading dashboard-heading">
        <div>
          <p className="eyebrow">YOUR MONEY, IN MOTION</p>
          <h1>Dashboard<span className="heading-period">.</span></h1>
        </div>
        <button
          className="date-chip"
          onClick={onQuickEntry}
          aria-label="Add a monthly snapshot"
        >
          Log snapshot <span className="chip-chevron">+</span>
        </button>
      </div>

      <section className="dashboard-kpi-grid" aria-label="Financial overview">
        <article className="dashboard-kpi-card active-stage-kpi">
          <p className="dashboard-kpi-label">ACTIVE STAGE</p>
          <div className="kpi-stage-heading">
            <span className="kpi-stage-letter">{active.key}</span>
            <div>
              <h2>{active.name}</h2>
              <p>Stage {stageNumber} of 5 - {active.title}</p>
            </div>
          </div>
          <div className="kpi-detail-row">
            <span>Current progress</span>
            <strong>{activeValue}</strong>
          </div>
          <div className="kpi-detail-row">
            <span>Target threshold</span>
            <strong>{activeTarget}</strong>
          </div>
        </article>

        <article className="dashboard-kpi-card cashflow-kpi">
          <div className="cashflow-kpi-heading">
            <div>
              <p className="dashboard-kpi-label">CASHFLOW BREAKDOWN</p>
              <h2>{periodLabel}</h2>
            </div>
          </div>
          <div className="cashflow-kpi-grid">
            <div>
              <span>Spent</span>
              <strong>{formatCurrency(cashflow.spent)}</strong>
            </div>
            <div>
              <span>Invested</span>
              <strong>{formatCurrency(cashflow.invested)}</strong>
            </div>
            <div>
              <span>Saved</span>
              <strong>{formatCurrency(cashflow.saved)}</strong>
            </div>
          </div>
        </article>

        <article className="dashboard-kpi-card runway-kpi">
          <p className="dashboard-kpi-label">
            {allStagesCompleted ? "MILESTONES" : "NEXT STAGE - " + active.name.toUpperCase()}
          </p>
          <h2>{allStagesCompleted ? "Your plan is complete" : active.title}</h2>
          {allStagesCompleted ? (
            <p className="runway-kpi-completed">Completed</p>
          ) : (
            <>
              <div
                className="runway-kpi-progress-label"
                aria-label={`${active.progress.toFixed(1)} percent progress`}
              >
                <span>Progress</span>
                <strong>{active.progress.toFixed(1)}%</strong>
              </div>
              <ProgressBar value={active.progress} className="runway-kpi-progress" />
              <div className="kpi-detail-row runway-kpi-remaining">
                <span>Amount remaining</span>
                <strong>
                  {active.key === "N" || active.key === "E"
                    ? formatPhpCurrency(amountRemaining)
                    : formatPreciseCurrency(amountRemaining)}
                </strong>
              </div>
              <div className="kpi-detail-row runway-kpi-months">
                <span>Estimated time</span>
                <strong>{runwayEstimate}</strong>
              </div>
              <p className="runway-kpi-assumptions">
                Based on {profile.savingsPct}% savings allocation and {profile.expectedAnnualReturnPct}% expected annual return.
              </p>
            </>
          )}
        </article>
      </section>
    </>
  );
}

function AccountList({
  snapshot,
  currency,
  fxRate,
  onQuickEntry,
}: {
  snapshot: MonthlySnapshot;
  currency: CurrencyCode;
  fxRate: number;
  onQuickEntry: () => void;
}) {
  const formatCurrency = (amount: number, displayCurrency = currency) =>
    formatCurrencyAtRate(amount, displayCurrency, fxRate);
  const liquidTotal = snapshot.accounts
    .filter((account) => account.isLiquid)
    .reduce((sum, account) => sum + account.balance, 0);
  const totalAssets = snapshot.accounts.reduce((sum, account) => sum + account.balance, 0);

  return (
    <>
      <div className="section-heading">
        <div><p className="eyebrow">YOUR FINANCIAL PICTURE</p><h1>Accounts<span className="heading-period">.</span></h1></div>
        <button className="add-account-button" onClick={onQuickEntry}><Icon name="plus" size={18} /> Update</button>
      </div>
      <section className="account-summary">
        <p className="eyebrow">TOTAL ASSETS</p>
        <div className="account-total">{formatCurrency(totalAssets, currency)}</div>
        <div className="account-summary-meta"><span>{snapshot.accounts.length} accounts</span><span>{formatCurrency(liquidTotal, currency)} liquid</span></div>
      </section>
      <div className="list-section-header"><h2>All accounts</h2><span>Balance</span></div>
      <div className="account-list">
        {snapshot.accounts.map((account) => <AccountRow account={account} currency={currency} fxRate={fxRate} key={account.id} />)}
      </div>
      <div className="liability-card">
        <div className="liability-icon">−</div>
        <div><strong>Liabilities</strong><small>Loans and outstanding balances</small></div>
        <b>{formatCurrency(snapshot.liabilities, currency)}</b>
      </div>
      <button className="wide-primary-button" onClick={onQuickEntry}><Icon name="plus" size={18} /> Update balances</button>
      <p className="account-footnote">Account balances are stored on this device until you connect Supabase.</p>
    </>
  );
}

function AccountRow({ account, currency, fxRate }: { account: AccountItem; currency: CurrencyCode; fxRate: number }) {
  const formatCurrency = (amount: number, displayCurrency = currency) =>
    formatCurrencyAtRate(amount, displayCurrency, fxRate);
  const glyph = account.kind === "cash" ? "$" : account.kind === "property" ? "⌂" : account.kind === "vehicle" ? "↗" : "◈";
  return (
    <div className="account-row">
      <span className={`account-glyph account-glyph-${account.kind}`}>{glyph}</span>
      <div className="account-name"><strong>{account.name}</strong><small>{account.isRunwayFund ? "Dedicated runway reserve" : account.isPrimaryResidence ? "Primary residence" : account.isLiquid ? "Liquid asset" : account.kind}</small></div>
      <strong className="account-balance">{formatCurrency(account.balance, currency)}</strong>
    </div>
  );
}

function SnapshotLog({
  snapshots,
  currency,
  fxRate,
  phpFxRate,
}: {
  snapshots: MonthlySnapshot[];
  currency: CurrencyCode;
  fxRate: number;
  phpFxRate: number;
}) {
  const formatCurrency = (amount: number, displayCurrency = currency) =>
    formatCurrencyAtRate(amount, displayCurrency, fxRate);
  const formatCompactCurrency = (amount: number, displayCurrency = currency) =>
    formatCompactCurrencyAtRate(amount, displayCurrency, fxRate);
  return (
    <>
      <div className="section-heading">
        <div><p className="eyebrow">YOUR FINANCIAL JOURNAL</p><h1>Snapshot log<span className="heading-period">.</span></h1></div>
        <span className="log-count">{snapshots.length} {snapshots.length === 1 ? "entry" : "entries"}</span>
      </div>
      {snapshots.length === 0 ? (
        <div className="empty-state"><span className="empty-icon"><Icon name="clock" size={24} /></span><h2>Your story starts here.</h2><p>Log a monthly snapshot to track your milestones over time.</p></div>
      ) : (
        <div className="snapshot-list">
          {snapshots.map((snapshot) => {
            const evaluation = evaluateMilestones(snapshot, undefined, phpFxRate);
            const date = new Date(`${snapshot.month}-02T12:00:00`);
            return (
              <article className="snapshot-card" key={snapshot.id}>
                <div className="snapshot-card-top">
                  <div className="snapshot-date-icon"><Icon name="clock" size={17} /></div>
                  <div className="snapshot-date"><strong>{date.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</strong><small>Monthly snapshot</small></div>
                  <span className="snapshot-stage">{evaluation.activeStage} <span>stage</span></span>
                </div>
                <div className="snapshot-stats">
                  <span><small>Margin</small><b>{formatCurrency(evaluation.margin, currency)}</b></span>
                  <span><small>Runway</small><b>{evaluation.runwayMonths.toFixed(1)} mo</b></span>
                  <span><small>Liquid net</small><b>{formatCompactCurrency(evaluation.liquidNetFinancialAssets, currency)}</b></span>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <div className="journal-note"><span>✦</span> Wealth is built one month at a time.</div>
    </>
  );
}

function QuickEntryModal({
  snapshot,
  currency,
  fxRate,
  onClose,
  onSave,
}: {
  snapshot: MonthlySnapshot;
  currency: CurrencyCode;
  fxRate: number;
  onClose: () => void;
  onSave: (snapshot: MonthlySnapshot) => Promise<void>;
}) {
  const [draft, setDraft] = useState(snapshot);
  const [snapshotId] = useState(createId);
  const [formView, setFormView] = useState<"monthly" | "accounts">("monthly");
  const [useManualBaseline, setUseManualBaseline] = useState(
    snapshot.monthlyActiveIncomeOverride !== undefined ||
      snapshot.monthlyExpensesOverride !== undefined,
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const setNumber = (field: "monthlyActiveIncome" | "monthlyExpenses" | "lifestyleCap" | "liabilities", value: string) => {
    setDraft((current) => ({
      ...current,
      [field]: amountInUsd(Number(value) || 0, currency, fxRate),
    }));
  };

  const setRunwayAccount = (id: string, isRunwayFund: boolean) => {
    setDraft((current) => ({
      ...current,
      accounts: current.accounts.map((account) =>
        account.id === id ? { ...account, isRunwayFund } : account,
      ),
    }));
  };

  const setAccountBalance = (id: string, value: string) => {
    setDraft((current) => ({
      ...current,
      accounts: current.accounts.map((account) =>
        account.id === id
          ? {
              ...account,
              balance: amountInUsd(Number(value) || 0, currency, fxRate),
            }
          : account,
      ),
    }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      await onSave({
        ...draft,
        monthlyActiveIncomeOverride: useManualBaseline
          ? draft.monthlyActiveIncome
          : undefined,
        monthlyExpensesOverride: useManualBaseline
          ? draft.monthlyExpenses
          : undefined,
        id: snapshotId,
        month: draft.month || new Date().toISOString().slice(0, 7),
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save your snapshot.");
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="quick-modal" role="dialog" aria-modal="true" aria-labelledby="quick-title">
        <div className="modal-handle" />
        <div className="modal-heading">
          <div><p className="eyebrow">A LITTLE PROGRESS GOES A LONG WAY</p><h2 id="quick-title">Monthly snapshot</h2></div>
          <button className="icon-button" aria-label="Close dialog" onClick={onClose}><Icon name="close" size={19} /></button>
        </div>
        <div className="form-tabs">
          <button className={formView === "monthly" ? "selected" : ""} onClick={() => setFormView("monthly")} type="button">Monthly numbers</button>
          <button className={formView === "accounts" ? "selected" : ""} onClick={() => setFormView("accounts")} type="button">Account balances</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-fields">
            {formView === "monthly" ? (
              <>
                <label className="field-label">Snapshot month
                  <input type="month" value={draft.month} onChange={(event) => setDraft((current) => ({ ...current, month: event.target.value }))} />
                </label>
                <label className="manual-baseline-toggle">
                  <input
                    checked={useManualBaseline}
                    onChange={(event) => setUseManualBaseline(event.target.checked)}
                    type="checkbox"
                  />
                  <span><strong>Use manual monthly baselines</strong><small>Bypass transaction totals for income and spending</small></span>
                </label>
                {useManualBaseline && (
                  <>
                    <label className="field-label">Monthly active income <span>{currency}</span>
                      <input type="number" min="0" step="any" value={amountInDisplayCurrency(draft.monthlyActiveIncome, currency, fxRate)} onChange={(event) => setNumber("monthlyActiveIncome", event.target.value)} />
                    </label>
                    <label className="field-label">Monthly expenses <span>{currency}</span>
                      <input type="number" min="0" step="any" value={amountInDisplayCurrency(draft.monthlyExpenses, currency, fxRate)} onChange={(event) => setNumber("monthlyExpenses", event.target.value)} />
                    </label>
                  </>
                )}
                <label className="field-label">Lifestyle cap <span>{currency}</span>
                  <input type="number" min="0" step="any" value={amountInDisplayCurrency(draft.lifestyleCap, currency, fxRate)} onChange={(event) => setNumber("lifestyleCap", event.target.value)} />
                </label>
                <label className="field-label">Total liabilities <span>{currency}</span>
                  <input type="number" min="0" step="any" value={amountInDisplayCurrency(draft.liabilities, currency, fxRate)} onChange={(event) => setNumber("liabilities", event.target.value)} />
                </label>
              </>
            ) : (
              <div className="balance-fields">
                {draft.accounts.map((account) => (
                  <div className="balance-field" key={account.id}>
                    <span><strong>{account.name}</strong><small>{account.isPrimaryResidence ? "Primary residence" : account.isLiquid ? "Liquid asset" : account.kind}</small></span>
                    <span className="balance-input-wrap"><i>{currencySymbol(currency)}</i><input aria-label={`${account.name} balance`} type="number" step="any" value={amountInDisplayCurrency(account.balance, currency, fxRate)} onChange={(event) => setAccountBalance(account.id, event.target.value)} /></span>
                    {account.kind === "cash" && (
                      <label className="runway-account-toggle">
                        <input
                          checked={Boolean(account.isRunwayFund)}
                          onChange={(event) => setRunwayAccount(account.id, event.target.checked)}
                          type="checkbox"
                        />
                        Reserve
                      </label>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <button className="modal-submit" type="submit" disabled={saving}>{saving ? "Saving snapshot…" : "Save monthly snapshot"} <Icon name="arrow" size={17} /></button>
          <p className="modal-footnote">{isSupabaseConfigured ? "Snapshot will sync to your Supabase project." : "Saved privately on this device. Connect Supabase to sync."}</p>
        </form>
      </section>
    </div>
  );
}

export default function Dashboard() {
  const [view, setView] = useState<ViewName>("Dashboard");
  const [snapshots, setSnapshots] = useState<MonthlySnapshot[]>([starterSnapshot]);
  const [snapshot, setSnapshot] = useState<MonthlySnapshot>(starterSnapshot);
  const [transactions, setTransactions] = useState<Transaction[]>(starterTransactions);
  const [profile, setProfile] = useState<ProfileSettings>(starterProfile);
  const [budgetSettings, setBudgetSettings] = useState<BudgetSettings>({
    liabilities: starterSnapshot.liabilities,
    lifestyleCap: starterSnapshot.lifestyleCap,
    profile: starterProfile,
  });
  const [selectedMonth, setSelectedMonth] = useState(
    new Date().toISOString().slice(0, 7),
  );
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [transactionDrawerOpen, setTransactionDrawerOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [toastMessage, setToastMessage] = useState("");
  const [pendingSyncTransactions, setPendingSyncTransactions] = useState<Transaction[]>([]);
  const [pendingSyncSaving, setPendingSyncSaving] = useState(false);
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>(
    FALLBACK_EXCHANGE_RATES,
  );
  const [rateStatus, setRateStatus] = useState<
    "loading" | "fresh" | "stale" | "unavailable"
  >("loading");
  const [rateUpdatedAt, setRateUpdatedAt] = useState<string | null>(null);
  const preferredCurrency = profile.preferredCurrency ?? "PHP";
  const preferredCurrencyAvailable = Object.hasOwn(
    exchangeRates,
    preferredCurrency,
  );
  const currency = preferredCurrencyAvailable ? preferredCurrency : "PHP";
  const fxRate = exchangeRates[currency] ?? DEFAULT_USD_TO_PHP;
  const phpFxRate = exchangeRates.PHP ?? DEFAULT_USD_TO_PHP;
  const configState = getSupabaseConfigState();

  useEffect(() => {
    let active = true;
    let refreshTimer: number | undefined;
    let lastSnapshot = readCachedExchangeRates();

    const applySnapshot = (snapshot: unknown, fromCache = false) => {
      if (!isExchangeRateSnapshot(snapshot)) {
        throw new Error("The currency-rate response was invalid.");
      }
      if (!active) return;
      lastSnapshot = snapshot;
      setExchangeRates(snapshot.rates);
      setRateUpdatedAt(snapshot.updatedAt);
      const age = Date.now() - Date.parse(snapshot.updatedAt);
      setRateStatus(
        snapshot.stale || age > 36 * 60 * 60 * 1000
          ? "stale"
          : "fresh",
      );
      if (!fromCache) cacheExchangeRates(snapshot);
    };

    if (lastSnapshot) applySnapshot(lastSnapshot, true);

    const loadLatestRates = async () => {
      try {
        const response = await fetch("/api/exchange-rates", {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("The latest exchange rates could not be loaded.");
        }
        applySnapshot(await response.json());
      } catch {
        if (!active) return;
        if (lastSnapshot) {
          setRateStatus("stale");
        } else {
          setRateStatus("unavailable");
        }
      }
    };

    const scheduleRefresh = () => {
      if (!active) return;
      const manilaNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const nextRefresh = new Date(
        Date.UTC(
          manilaNow.getUTCFullYear(),
          manilaNow.getUTCMonth(),
          manilaNow.getUTCDate(),
          23,
          10,
        ),
      );
      if (nextRefresh <= manilaNow) {
        nextRefresh.setUTCDate(nextRefresh.getUTCDate() + 1);
      }
      refreshTimer = window.setTimeout(() => {
        void loadLatestRates();
        scheduleRefresh();
      }, nextRefresh.getTime() - manilaNow.getTime());
    };

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadLatestRates();
    };
    void loadLatestRates();
    scheduleRefresh();
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let currentUserId: string | null = null;
    const client = getSupabaseClient();

    const failLoad = (error: unknown) => {
      if (!active) return;
      setLoadError(error instanceof Error ? error.message : "Could not load saved budget data.");
      setLoadState("error");
    };

    if (configState === "misconfigured") {
      failLoad(new Error(
        "Supabase configuration is incomplete. Set both NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, or remove both to use local mode.",
      ));
      return () => { active = false; };
    }

    const loadUserData = async (userId?: string) => {
      const requestGeneration = ++generation;
      setLoadState("loading");
      setLoadError("");
      setErrorMessage("");
      try {
        const [savedSnapshots, savedTransactions] = await Promise.all([
          loadSnapshots(userId),
          loadTransactions(userId),
        ]);
        if (!active || requestGeneration !== generation) return;
        const ordered = [...savedSnapshots].sort((a, b) => b.month.localeCompare(a.month));
        const defaultSnapshot = isSupabaseConfigured ? newUserSnapshot : starterSnapshot;
        const defaultProfile = isSupabaseConfigured ? newUserProfile : starterProfile;
        const latestSnapshot = ordered[0] ?? defaultSnapshot;
        const [accounts, loadedSettings] = await Promise.all([
          loadAccounts(latestSnapshot.accounts, userId),
          loadBudgetSettings({
            liabilities: latestSnapshot.liabilities,
            lifestyleCap: latestSnapshot.lifestyleCap,
            profile: defaultProfile,
          }, userId),
        ]);
        if (!active || requestGeneration !== generation) return;
        setSnapshots(ordered);
        setTransactions(savedTransactions);
        setBudgetSettings(loadedSettings);
        setProfile(loadedSettings.profile ?? defaultProfile);
        setPendingSyncTransactions(
          isSupabaseConfigured
            ? loadPendingTransactionOutbox(userId ?? "")
            : [],
        );
        setSnapshot({
          ...latestSnapshot,
          liabilities: loadedSettings.liabilities,
          lifestyleCap: loadedSettings.lifestyleCap,
          accounts,
        });
        setLoadState("ready");
      } catch (error) {
        if (active && requestGeneration === generation) failLoad(error);
      }
    };

    if (!isSupabaseConfigured) {
      void loadUserData();
    } else if (!client) {
      failLoad(new Error("Supabase is configured but the client could not be created."));
    } else {
      const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          generation += 1;
          currentUserId = null;
          setAuthUserId(null);
          setSnapshots([]);
          setSnapshot(newUserSnapshot);
          setTransactions([]);
          setPendingSyncTransactions([]);
          setBudgetSettings({
            liabilities: newUserSnapshot.liabilities,
            lifestyleCap: newUserSnapshot.lifestyleCap,
            profile: newUserProfile,
          });
          setProfile(newUserProfile);
          setLoadError("");
          setLoadState("ready");
          return;
        }
        if (
          (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") &&
          session &&
          currentUserId !== session.user.id
        ) {
          currentUserId = session.user.id;
          setAuthUserId(session.user.id);
          queueMicrotask(() => {
            if (active && currentUserId === session.user.id) {
              void loadUserData(session.user.id);
            }
          });
        }
      });

      void client.auth.getSession().then(({ data, error }) => {
        if (!active) return;
        if (error) throw error;
        const userId = data.session?.user.id;
        if (!userId) {
          currentUserId = null;
          setAuthUserId(null);
          setLoadState("ready");
          return;
        }
        currentUserId = userId;
        setAuthUserId(userId);
        void loadUserData(userId);
      }).catch(failLoad);

      return () => {
        active = false;
        subscription.unsubscribe();
      };
    }

    return () => { active = false; };
  }, [configState, loadAttempt]);

  useEffect(() => {
    const handleSnapshotSyncFailure = () => {
      setSuccessMessage(
        "Snapshot saved. Optional Make.com sync did not complete; your saved snapshot is unchanged.",
      );
    };
    window.addEventListener("money:snapshot-sync", handleSnapshotSyncFailure);
    return () =>
      window.removeEventListener("money:snapshot-sync", handleSnapshotSyncFailure);
  }, []);

  const dashboardSnapshot = useMemo(() => {
    const canonicalSnapshot = withCanonicalCurrentState(
      snapshot,
      snapshot.accounts,
      budgetSettings,
    );
    const ledgerSnapshot = snapshotWithTransactionTotals(
        canonicalSnapshot,
        transactions,
        new Date().toISOString().slice(0, 7),
      );
    return {
      ...ledgerSnapshot,
      monthlyActiveIncome: profile.useIncomeBaseline
        ? profile.monthlyActiveIncome
        : ledgerSnapshot.monthlyActiveIncome,
      monthlyExpenses:
        profile.monthlyExpensesOverride ?? ledgerSnapshot.monthlyExpenses,
      lifestyleCap:
        profile.lifestyleCap === null
          ? 0
          : profile.lifestyleCap ??
            budgetSettings.lifestyleCap ??
            ledgerSnapshot.lifestyleCap,
    };
  }, [snapshot, transactions, profile, budgetSettings]);
  const currentEvaluation = useMemo(
    () => evaluateMilestones(
      dashboardSnapshot,
      monthlyNeedsFor(profile, dashboardSnapshot),
      phpFxRate,
    ),
    [dashboardSnapshot, profile, phpFxRate],
  );

  const handleSave = async (nextSnapshot: MonthlySnapshot) => {
    const nextSnapshots = [
      nextSnapshot,
      ...snapshots.filter((item) => item.id !== nextSnapshot.id),
    ];
    const nextBudgetSettings: BudgetSettings = {
      liabilities: nextSnapshot.liabilities,
      lifestyleCap: nextSnapshot.lifestyleCap,
      profile,
    };
    await saveSnapshot(
      nextSnapshot,
      snapshots,
      nextBudgetSettings,
      authUserId ?? undefined,
    );
    setSnapshots(nextSnapshots);
    setSnapshot(nextSnapshot);
    setBudgetSettings(nextBudgetSettings);
    setSelectedMonth(nextSnapshot.month);
    setQuickEntryOpen(false);
    setView("Dashboard");
    setErrorMessage("");
  };

  const handleSaveTransactions = async (newTransactions: Transaction[]) => {
    let currentAccounts = snapshot.accounts;
    let currentSettings = budgetSettings;
    let currentTransactions = transactions;
    let currentSnapshot = snapshot;
    try {
      for (const transaction of newTransactions) {
        if (currentTransactions.some((item) => item.id === transaction.id)) {
          continue;
        }
        const baseSnapshot = {
          ...currentSnapshot,
          accounts: currentAccounts,
          liabilities: currentSettings.liabilities,
        };
        const nextSnapshot = applyTransactionToSnapshot(
          baseSnapshot,
          transaction,
        );
        const nextSettings: BudgetSettings = {
          ...currentSettings,
          liabilities: nextSnapshot.liabilities,
          lifestyleCap: nextSnapshot.lifestyleCap,
          profile,
        };
        const nextTransactions = [
          transaction,
          ...currentTransactions.filter((item) => item.id !== transaction.id),
        ];
        const saved = await saveTransactionData(
          transaction,
          nextTransactions,
          currentAccounts,
          nextSnapshot.accounts,
          currentSettings,
          nextSettings,
          authUserId ?? undefined,
        );
        currentAccounts = saved.accounts;
        currentSettings = saved.settings;
        currentTransactions = nextTransactions;
        currentSnapshot = {
          ...nextSnapshot,
          accounts: saved.accounts,
          liabilities: saved.settings.liabilities,
          lifestyleCap: saved.settings.lifestyleCap,
        };
        setTransactions(currentTransactions);
        setSnapshot(currentSnapshot);
        setBudgetSettings(currentSettings);
        setProfile(currentSettings.profile ?? profile);
        setPendingSyncTransactions(
          isSupabaseConfigured
            ? loadPendingTransactionOutbox(authUserId ?? "")
            : [],
        );
      }
    } catch (error) {
      if (isSupabaseConfigured) {
        setPendingSyncTransactions(
          loadPendingTransactionOutbox(authUserId ?? ""),
        );
      }
      throw error;
    }
    setPendingSyncTransactions(
      isSupabaseConfigured
        ? loadPendingTransactionOutbox(authUserId ?? "")
        : [],
    );
    setTransactionDrawerOpen(false);
    setView("Dashboard");
    setErrorMessage("");
  };

  const handleDeleteTransaction = async (transaction: Transaction) => {
    const previousTransactions = transactions;
    const previousSnapshot = snapshot;
    const previousSettings = budgetSettings;
    const nextTransactions = previousTransactions.filter(
      (item) => item.id !== transaction.id,
    );
    if (nextTransactions.length === previousTransactions.length) {
      throw new Error("This transaction is no longer in your activity.");
    }

    const nextSnapshot = reverseTransactionFromSnapshot(
      previousSnapshot,
      transaction,
    );
    const nextSettings: BudgetSettings = {
      ...previousSettings,
      liabilities: nextSnapshot.liabilities,
    };

    setErrorMessage("");
    setSuccessMessage("");
    setTransactions(nextTransactions);
    setSnapshot(nextSnapshot);
    setBudgetSettings(nextSettings);

    try {
      const saved = await deleteTransactionData(
        transaction,
        previousTransactions,
        previousSnapshot,
        previousSettings,
        authUserId ?? undefined,
      );
      setSnapshot({
        ...nextSnapshot,
        accounts: saved.accounts,
        liabilities: saved.settings.liabilities,
        lifestyleCap: saved.settings.lifestyleCap,
      });
      setBudgetSettings(saved.settings);
      setProfile(saved.settings.profile ?? profile);

      const message = "Transaction deleted successfully.";
      setToastMessage(message);
      window.setTimeout(() => {
        setToastMessage((current) => current === message ? "" : current);
      }, 4000);
    } catch (error) {
      setTransactions(previousTransactions);
      setSnapshot(previousSnapshot);
      setBudgetSettings(previousSettings);
      throw error;
    }
  };

  const handleRetryPendingSync = async () => {
    if (!authUserId || pendingSyncSaving) return;
    setPendingSyncSaving(true);
    setErrorMessage("");
    let currentAccounts = snapshot.accounts;
    let currentSettings = budgetSettings;
    let currentTransactions = transactions;
    try {
      for (const transaction of loadPendingTransactionOutbox(authUserId)) {
        const currentSnapshot: MonthlySnapshot = {
          ...snapshot,
          accounts: currentAccounts,
          liabilities: currentSettings.liabilities,
          lifestyleCap: currentSettings.lifestyleCap,
        };
        const nextSnapshot = applyTransactionToSnapshot(
          currentSnapshot,
          transaction,
        );
        const nextSettings: BudgetSettings = {
          ...currentSettings,
          liabilities: nextSnapshot.liabilities,
        };
        const nextTransactions = [
          transaction,
          ...currentTransactions.filter((item) => item.id !== transaction.id),
        ];
        const saved = await saveTransactionData(
          transaction,
          nextTransactions,
          currentAccounts,
          nextSnapshot.accounts,
          currentSettings,
          nextSettings,
          authUserId,
        );
        currentAccounts = saved.accounts;
        currentSettings = saved.settings;
        currentTransactions = nextTransactions;
        setPendingSyncTransactions(loadPendingTransactionOutbox(authUserId));
      }
      setTransactions(currentTransactions);
      setSnapshot((current) => ({
        ...current,
        accounts: currentAccounts,
        liabilities: currentSettings.liabilities,
        lifestyleCap: currentSettings.lifestyleCap,
      }));
      setBudgetSettings(currentSettings);
      setProfile(currentSettings.profile ?? profile);
      setSuccessMessage("Pending transactions synced.");
    } catch (error) {
      setPendingSyncTransactions(loadPendingTransactionOutbox(authUserId));
      setErrorMessage(
        error instanceof Error ? error.message : "Could not retry pending sync.",
      );
    } finally {
      setPendingSyncSaving(false);
    }
  };

  const handleProfileChange = (nextProfile: ProfileSettings) => {
    setProfile(nextProfile);
  };

  const handleSaveProfile = async () => {
    setProfileSaving(true);
    setErrorMessage("");
    setSuccessMessage("");
    const nextSettings: BudgetSettings = {
      ...budgetSettings,
      profile,
      lifestyleCap:
        profile.lifestyleCap === null
          ? 0
          : profile.lifestyleCap ?? budgetSettings.lifestyleCap,
    };
    try {
      await saveBudgetSettings(nextSettings, authUserId ?? undefined);
      setBudgetSettings(nextSettings);
      setView("Dashboard");
      setSuccessMessage("Profile saved. Dashboard updated with your latest assumptions.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Could not save your profile.",
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) setErrorMessage(`Could not sign out: ${error.message}`);
  };

  if (loadState === "loading") {
    return (
      <main className="app-shell min-h-screen app-load-state">
        <div className="loading-line" aria-label="Loading saved financial data" />
        <p>Loading your financial plan…</p>
      </main>
    );
  }

  if (loadState === "error") {
    return (
      <main className="app-shell min-h-screen app-load-state">
        <div className="app-error" role="alert">{loadError}</div>
        {configState !== "misconfigured" && <button
          className="profile-save-button"
          onClick={() => {
            setLoadState("loading");
            setLoadAttempt((attempt) => attempt + 1);
          }}
          type="button"
        >
          Retry loading data
        </button>}
      </main>
    );
  }

  if (isSupabaseConfigured && !authUserId) return <AuthScreen />;

  return (
    <main className="app-shell min-h-screen">
      <div className="app-topbar">
        <Link className="brand-lockup" href="/" aria-label="MONEY Milestones home">
          <span className="brand-mark">M<span>.</span></span>
          <span className="brand-name">M.O.N.E.Y.<small>MILESTONES</small></span>
        </Link>
        <div className="topbar-actions">
          <button
            className="currency-preference"
            aria-label={`Preferred display currency ${currency}. Edit in profile`}
            onClick={() => setView("Profile")}
          >
            {currency}<span>⌄</span>
          </button>
          <ThemeToggle />
          {isSupabaseConfigured && authUserId && view === "Profile" && (
            <button className="sign-out-button" onClick={() => void handleSignOut()}>
              Sign out
            </button>
          )}
          <button
            className="profile-dot"
            aria-label="Open profile"
            aria-pressed={view === "Profile"}
            onClick={() => setView("Profile")}
          >
            P
          </button>
        </div>
      </div>

      {errorMessage && <div className="app-error" role="alert"><span>{errorMessage}</span><button onClick={() => setErrorMessage("")} aria-label="Dismiss error"><Icon name="close" size={14} /></button></div>}
      {successMessage && <div className="app-success" role="status">{successMessage}</div>}
      {toastMessage && <div className="transaction-toast" role="status" aria-live="polite">{toastMessage}</div>}
      {rateStatus === "stale" && (
        <div className="app-error" role="status">
          Exchange rates may be out of date
          {rateUpdatedAt
            ? ` (last updated ${new Date(rateUpdatedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })} Manila time).`
            : ". Refreshing daily at 11:00 PM Manila time."}
        </div>
      )}
      {rateStatus === "unavailable" && (
        <div className="app-error" role="alert">
          Exchange rates are unavailable. PHP conversion is using the saved or default rate; set up the daily rate service for current values.
        </div>
      )}
      {!preferredCurrencyAvailable && rateStatus !== "loading" && (
        <div className="app-error" role="status">
          The rate for {preferredCurrency} is unavailable. Showing PHP until that currency rate is available.
        </div>
      )}
      {pendingSyncTransactions.length > 0 && (
        <div className="pending-sync-banner" role="status">
          <span>Pending Sync ({pendingSyncTransactions.length})</span>
          <button
            type="button"
            disabled={pendingSyncSaving}
            onClick={() => void handleRetryPendingSync()}
          >
            {pendingSyncSaving ? "Syncing…" : "Retry Pending Sync"}
          </button>
        </div>
      )}

      <div className="page-content" key={view}>
        {view === "Dashboard" && (
          <DashboardHome
            snapshot={dashboardSnapshot}
            transactions={transactions}
            snapshots={snapshots}
            currency={currency}
            fxRate={fxRate}
            phpFxRate={phpFxRate}
            profile={profile}
            activePeriod={selectedMonth}
            onQuickEntry={() => setQuickEntryOpen(true)}
          />
        )}
        {view === "Accounts" && <AccountList snapshot={dashboardSnapshot} currency={currency} fxRate={fxRate} onQuickEntry={() => setQuickEntryOpen(true)} />}
        {view === "Transactions" && (
          <TransactionsList
            transactions={transactions}
            accounts={snapshot.accounts}
            currency={currency}
            fxRate={fxRate}
            month={selectedMonth}
            onMonthChange={setSelectedMonth}
            onAdd={() => setTransactionDrawerOpen(true)}
            onDelete={handleDeleteTransaction}
          />
        )}
        {view === "Log" && <SnapshotLog snapshots={snapshots} currency={currency} fxRate={fxRate} phpFxRate={phpFxRate} />}
        {view === "Profile" && (
          <ProfileView
            profile={profile}
            currency={currency}
            currencies={supportedCurrencies(exchangeRates)}
            fxRate={fxRate}
            isSupabaseConfigured={isSupabaseConfigured}
            saving={profileSaving}
            onChange={handleProfileChange}
            onSave={handleSaveProfile}
          />
        )}
      </div>

      <button
        className="floating-add"
        onClick={() => setTransactionDrawerOpen(true)}
        aria-label="Add transaction"
      >
        <Icon name="plus" size={22} />
      </button>

      <nav className="bottom-nav" aria-label="Main navigation">
        {([
          ["Dashboard", "home"],
          ["Accounts", "wallet"],
          ["Transactions", "receipt"],
          ["Log", "clock"],
          ["Profile", "profile"],
        ] as Array<[ViewName, IconName]>).map(([name, icon]) => (
          <button key={name} className={`nav-item ${view === name ? "nav-active" : ""}`} onClick={() => setView(name)} aria-current={view === name ? "page" : undefined}>
            <Icon name={icon} size={20} /><span>{name}</span>
            {view === name && <i className="nav-active-dot" />}
          </button>
        ))}
      </nav>

      <div className="bottom-caption"><span>BUILT FOR YOUR NEXT CHAPTER</span><span>✳</span></div>

      {quickEntryOpen && <QuickEntryModal snapshot={dashboardSnapshot} currency={currency} fxRate={fxRate} onClose={() => setQuickEntryOpen(false)} onSave={handleSave} />}
      {transactionDrawerOpen && (
        <QuickTransactionDrawer
          accounts={snapshot.accounts}
          incomeStreams={snapshot.incomeStreams}
          preferredCurrency={currency}
          currencies={supportedCurrencies(exchangeRates)}
          exchangeRates={exchangeRates}
          onClose={() => setTransactionDrawerOpen(false)}
          onSave={handleSaveTransactions}
        />
      )}
      <span className="sr-only" aria-live="polite">Active milestone: {currentEvaluation.activeStage}</span>
    </main>
  );
}
