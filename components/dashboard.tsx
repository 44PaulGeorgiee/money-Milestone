"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AuthScreen from "./auth-screen";
import {
  DEFAULT_USD_TO_PHP,
  amountInDisplayCurrency,
  amountInUsd,
  applyTransactionToSnapshot,
  calculateBudgetTargets,
  calculateCumulativeSavings,
  calculateCumulativeRunwayFunding,
  calculateFiForecast,
  calculateRunwayCash,
  evaluateMilestones,
  formatCompactCurrency as formatCompactCurrencyAtRate,
  formatCurrency as formatCurrencyAtRate,
  formatPercent,
  snapshotWithTransactionTotals,
  withCanonicalCurrentState,
} from "../lib/milestones";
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
  MilestoneProgress,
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

const stageLetters: MilestoneKey[] = ["M", "O", "N", "E", "Y"];

function StageStrip({
  milestones,
  selectedStage,
  onSelect,
}: {
  milestones: MilestoneProgress[];
  selectedStage: MilestoneKey;
  onSelect: (stage: MilestoneKey) => void;
}) {
  return (
    <div className="stage-strip" aria-label="MONEY milestone progress">
      {stageLetters.map((letter) => {
        const milestone = milestones.find((item) => item.key === letter)!;
        return (
          <button
            aria-pressed={selectedStage === letter}
            className={`stage-pill stage-pill-${milestone.status} ${selectedStage === letter ? "stage-pill-selected" : ""}`}
            key={letter}
            title={`${letter} · ${milestone.name} — ${milestone.status}`}
            onClick={() => onSelect(letter)}
          >
            <span className="stage-letter">{letter}</span>
            <span className="stage-state">
              {milestone.status === "unlocked" ? "Done" : milestone.status}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ProgressBar({
  value,
  className = "",
}: {
  value: number;
  className?: string;
}) {
  return (
    <div className={`progress-track ${className}`}>
      <div className="progress-fill" style={{ width: `${Math.min(value, 100)}%` }} />
    </div>
  );
}

function MilestoneDetail({
  stage,
  snapshot,
  transactions,
  snapshots,
  profile,
  currency,
  forecast,
}: {
  stage: MilestoneKey;
  snapshot: MonthlySnapshot;
  transactions: Transaction[];
  snapshots: MonthlySnapshot[];
  profile: ProfileSettings;
  currency: CurrencyCode;
  forecast: ReturnType<typeof calculateFiForecast>;
}) {
  const configuredFxRate = profile.usdToPhpRate ?? DEFAULT_USD_TO_PHP;
  const fxRate =
    Number.isFinite(configuredFxRate) &&
    configuredFxRate > 0 &&
    configuredFxRate <= 1_000_000
      ? configuredFxRate
      : DEFAULT_USD_TO_PHP;
  const formatCurrency = (amount: number, displayCurrency = currency) =>
    formatCurrencyAtRate(amount, displayCurrency, fxRate);
  const evaluation = evaluateMilestones(snapshot);
  const milestone = evaluation.milestones.find((item) => item.key === stage)!;
  const budgetTargets = calculateBudgetTargets(profile);
  const cumulativeSavings = calculateCumulativeSavings(
    transactions,
    snapshot.accounts,
    snapshots,
  );
  const runwayFunding = calculateCumulativeRunwayFunding(
    transactions,
    snapshot.accounts,
  );
  const stageStatus =
    milestone.status === "active"
      ? "Active focus"
      : milestone.status === "unlocked"
        ? "Unlocked"
        : "Future stage";
  const progressValue = Math.min(100, Math.max(0, milestone.progress));
  const completionLabel = forecast.estimatedCompletionDate
    ? new Date(forecast.estimatedCompletionDate).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      })
    : "Not currently on track";

  const description: Record<MilestoneKey, { formula: string; target: string }> = {
    M: {
      formula: "Active income − monthly expenses",
      target: "A positive monthly margin",
    },
    O: {
      formula: "Dedicated runway cash ÷ monthly expenses",
      target: "6 months first · 12 months stretch",
    },
    N: {
      formula: "Liquid financial assets − liabilities",
      target: formatCurrency(milestone.targetValue, currency),
    },
    E: {
      formula: "Non-residence assets − liabilities",
      target: formatCurrency(milestone.targetValue, currency),
    },
    Y: {
      formula: "Pre-funded monthly income ÷ monthly expenses",
      target: "Passive income covers 100% of spending",
    },
  };

  return (
    <section className="milestone-detail" aria-live="polite">
      <div className="milestone-detail-heading">
        <div>
          <p className="eyebrow">{stageStatus.toUpperCase()} · MILESTONE {stage}</p>
          <h3>{milestone.name}</h3>
        </div>
        <span className={`milestone-status milestone-status-${milestone.status}`}>
          {stageStatus}
        </span>
      </div>
      <p className="milestone-formula"><span>Formula</span>{description[stage].formula}</p>
      <div className="milestone-detail-progress">
        <ProgressBar value={progressValue} />
        <span>{Math.round(progressValue)}% of current target</span>
      </div>

      {stage === "M" && (
        <>
          <div className="milestone-detail-values">
            <span><small>Monthly margin</small><strong>{formatCurrency(evaluation.margin, currency)}</strong></span>
            <span><small>Target</small><strong>{description.M.target}</strong></span>
            <span><small>Saved / invested so far</small><strong>{formatCurrency(cumulativeSavings.amount, currency)}</strong></span>
          </div>
          <div className="milestone-detail-note">
            Positive cash-flow months: <b>{cumulativeSavings.positiveMarginMonths}</b>
            {" · "}investment-transfer months: <b>{cumulativeSavings.investmentTransferMonths}</b>
          </div>
          <div className="milestone-detail-values allocation-summary">
            <span><small>Needs target</small><strong>{formatCurrency(budgetTargets.needs, currency)}</strong></span>
            <span><small>Wants target</small><strong>{formatCurrency(budgetTargets.wants, currency)}</strong></span>
            <span><small>Savings target</small><strong>{formatCurrency(budgetTargets.savings, currency)}</strong></span>
          </div>
        </>
      )}

      {stage === "O" && (
        <>
          <div className="milestone-detail-values">
            <span><small>Runway fund</small><strong>{formatCurrency(calculateRunwayCash(snapshot), currency)}</strong></span>
            <span><small>Coverage</small><strong>{evaluation.runwayMonths.toFixed(1)} months</strong></span>
            <span><small>6-month target gap</small><strong>{formatCurrency(Math.max(0, snapshot.monthlyExpenses * 6 - calculateRunwayCash(snapshot)), currency)}</strong></span>
          </div>
          <div className="milestone-detail-note">
            Cumulative runway funding logged: <b>{formatCurrency(runwayFunding.amount, currency)}</b>
            {" · "}{runwayFunding.fundingActions} funding actions.
            <br />
            12-month stretch gap: <b>{formatCurrency(Math.max(0, snapshot.monthlyExpenses * 12 - calculateRunwayCash(snapshot)), currency)}</b>
            {" · "}first target: <b>{RUNWAY_TARGET_LABEL}</b>
          </div>
        </>
      )}

      {stage === "N" && (
        <div className="milestone-detail-values">
          <span><small>Liquid net assets</small><strong>{formatCurrency(evaluation.liquidNetFinancialAssets, currency)}</strong></span>
          <span><small>Target</small><strong>{description.N.target}</strong></span>
          <span><small>Remaining</small><strong>{formatCurrency(Math.max(0, milestone.targetValue - evaluation.liquidNetFinancialAssets), currency)}</strong></span>
        </div>
      )}

      {stage === "E" && (
        <div className="milestone-detail-values">
          <span><small>Net worth, home excluded</small><strong>{formatCurrency(evaluation.equityRichNetWorth, currency)}</strong></span>
          <span><small>Target</small><strong>{description.E.target}</strong></span>
          <span><small>Remaining</small><strong>{formatCurrency(Math.max(0, milestone.targetValue - evaluation.equityRichNetWorth), currency)}</strong></span>
        </div>
      )}

      {stage === "Y" && (
        <>
          <div className="milestone-detail-values">
            <span><small>Prefunded passive income</small><strong>{formatCurrency(evaluation.prefundedPassiveIncome, currency)}</strong></span>
            <span><small>Monthly expenses</small><strong>{formatCurrency(forecast.targetMonthlyExpenses, currency)}</strong></span>
            <span><small>Expense coverage</small><strong>{formatPercent(evaluation.passiveIncomeCoverage)}</strong></span>
          </div>
          <div className="fi-summary">
            <div><small>FI corpus at {profile.expectedAnnualReturnPct}% return</small><strong>{formatCurrency(forecast.targetInvestedCorpus, currency)}</strong></div>
            <div><small>Annual passive-income target</small><strong>{formatCurrency(forecast.annualPassiveIncomeNeeded, currency)}</strong></div>
            <div><small>Estimated time to FI</small><strong>{forecast.monthsToFi === null ? "Not currently on track" : `${forecast.monthsToFi} months`}</strong></div>
            <div><small>Approximate target date</small><strong>{completionLabel}</strong></div>
            <p>
              {profile.expectedAnnualReturnPct === 0
                ? "A positive expected return is needed to estimate a finite FI corpus and completion date."
                : <>Based on {formatCurrency(forecast.currentInvestedCapital, currency)} invested today and{" "}
                  {formatCurrency(forecast.monthlyContribution, currency)} monthly contribution.</>}
            </p>
          </div>
        </>
      )}
    </section>
  );
}

const RUNWAY_TARGET_LABEL = "6 months of expenses";

function MetricCard({
  label,
  value,
  detail,
  icon,
  tint = "mint",
}: {
  label: string;
  value: string;
  detail: string;
  icon: IconName;
  tint?: "mint" | "sand";
}) {
  return (
    <div className={`metric-card metric-${tint}`}>
      <div className="metric-top">
        <span className="metric-icon"><Icon name={icon} size={17} /></span>
        <span className="metric-label">{label}</span>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-detail">{detail}</div>
    </div>
  );
}

function DashboardHome({
  snapshot,
  currency,
  transactions,
  snapshots,
  profile,
  selectedStage,
  onSelectStage,
  onEditProfile,
  onQuickEntry,
  onViewTransactions,
}: {
  snapshot: MonthlySnapshot;
  currency: CurrencyCode;
  transactions: Transaction[];
  snapshots: MonthlySnapshot[];
  profile: ProfileSettings;
  selectedStage: MilestoneKey;
  onSelectStage: (stage: MilestoneKey) => void;
  onEditProfile: () => void;
  onQuickEntry: () => void;
  onViewTransactions: () => void;
}) {
  const configuredFxRate = profile.usdToPhpRate ?? DEFAULT_USD_TO_PHP;
  const fxRate =
    Number.isFinite(configuredFxRate) &&
    configuredFxRate > 0 &&
    configuredFxRate <= 1_000_000
      ? configuredFxRate
      : DEFAULT_USD_TO_PHP;
  const formatCurrency = (amount: number, displayCurrency = currency) =>
    formatCurrencyAtRate(amount, displayCurrency, fxRate);
  const formatCompactCurrency = (amount: number, displayCurrency = currency) =>
    formatCompactCurrencyAtRate(amount, displayCurrency, fxRate);
  const evaluation = evaluateMilestones(snapshot);
  const active = evaluation.milestones.find(
    (milestone) => milestone.key === evaluation.activeStage,
  )!;
  const runwayProgress = Math.min((evaluation.runwayMonths / 12) * 100, 100);
  const runwayLabel =
    evaluation.runwayMonths < 10
      ? evaluation.runwayMonths.toFixed(1)
      : Math.round(evaluation.runwayMonths).toString();
  const forecast = calculateFiForecast(snapshot, profile, new Date());
  const budgetTargets = calculateBudgetTargets(profile);
  const fiDate = forecast.estimatedCompletionDate
    ? new Date(forecast.estimatedCompletionDate).toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
      })
    : "Not currently on track";

  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">YOUR MONEY, IN MOTION</p>
          <h1>Dashboard<span className="heading-period">.</span></h1>
        </div>
        <button className="date-chip" onClick={onQuickEntry} aria-label="Add a monthly snapshot">
          <span className="live-dot" /> This month
          <span className="chip-chevron">⌄</span>
        </button>
      </div>

      <StageStrip
        milestones={evaluation.milestones}
        selectedStage={selectedStage}
        onSelect={onSelectStage}
      />

      <section className="hero-card">
        <div className="hero-topline">
          <span className="hero-kicker"><span className="hero-spark"><Icon name="spark" size={13} /></span> ACTIVE STAGE</span>
          <span className="hero-stage-count">
            {stageLetters.indexOf(active.key) + 1}<span> / 5</span>
          </span>
        </div>
        <div className="hero-title-line">
          <span className="hero-letter">{active.key}</span>
          <div>
            <p className="hero-stage-name">{active.name}</p>
            <h2>{active.title}</h2>
          </div>
        </div>
        <div className="hero-value-row">
          <div>
            <div className="hero-value">
              {active.key === "O"
                ? `${runwayLabel} mo`
                : active.key === "Y"
                  ? formatPercent(evaluation.passiveIncomeCoverage)
                  : formatCompactCurrency(active.currentValue, currency)}
            </div>
            <div className="hero-target">
              {active.key === "O"
                ? `of ${active.targetValue} months to your first target`
                : active.key === "Y"
                  ? "of monthly expenses covered"
                  : `of ${formatCompactCurrency(active.targetValue, currency)} milestone`}
            </div>
          </div>
          <div className="hero-progress-ring" style={{ "--progress": `${active.progress}%` } as React.CSSProperties}>
            <span>{Math.round(active.progress)}<small>%</small></span>
          </div>
        </div>
        <ProgressBar value={active.progress} className="hero-progress-bar" />
        <div className="hero-footer">
          <span>Small steps. Real freedom.</span>
          <span className="hero-footer-mark">M.O.N.E.Y.</span>
        </div>
      </section>

      <MilestoneDetail
        stage={selectedStage}
        snapshot={snapshot}
        transactions={transactions}
        snapshots={snapshots}
        profile={profile}
        currency={currency}
        forecast={forecast}
      />

      <section className="metric-grid" aria-label="Monthly financial metrics">
        <MetricCard
          label="Monthly margin"
          value={formatCurrency(evaluation.margin, currency)}
          detail={evaluation.hasPositiveMargin ? "You’re spending less than you earn" : "Income is below expenses"}
          icon="arrow"
          tint="mint"
        />
        <MetricCard
          label="Runway"
          value={`${runwayLabel} months`}
          detail={`Runway reserve · ${formatCurrency(calculateRunwayCash(snapshot), currency)}`}
          icon="clock"
          tint="sand"
        />
      </section>

      <section className="profile-overview-card" aria-label="Profile budget and FI plan">
        <div className="profile-overview-heading">
          <div><p className="eyebrow">YOUR PROFILE PLAN</p><h3>Budget & FI outlook</h3></div>
          <button className="text-button" onClick={onEditProfile}>Edit profile <Icon name="arrow" size={14} /></button>
        </div>
        <div className="profile-overview-budgets">
          <span><small>Needs</small><strong>{formatCurrency(budgetTargets.needs, currency)}</strong></span>
          <span><small>Wants</small><strong>{formatCurrency(budgetTargets.wants, currency)}</strong></span>
          <span><small>Savings</small><strong>{formatCurrency(budgetTargets.savings, currency)}</strong></span>
        </div>
        <div className="profile-overview-fi">
          <span><small>Return assumption</small><strong>{profile.expectedAnnualReturnPct}% / year</strong></span>
          <span><small>Monthly spend target</small><strong>{formatCurrency(forecast.targetMonthlyExpenses, currency)}</strong></span>
          <span><small>FI corpus target</small><strong>{formatCurrency(forecast.targetInvestedCorpus, currency)}</strong></span>
          <span><small>Estimated FI date</small><strong>{forecast.monthsToFi === null ? fiDate : `${forecast.monthsToFi} mo · ${fiDate}`}</strong></span>
        </div>
        <p className="profile-overview-note">
          Income for Margin: {profile.useIncomeBaseline ? "profile baseline" : "logged transactions"}.
          {" "}Allocation total: {budgetTargets.totalPercent.toFixed(1)}%.
        </p>
      </section>

      <button className="ledger-summary" onClick={onViewTransactions}>
        <div className="ledger-summary-heading">
          <span><span className="ledger-summary-dot" /> LIVE BUDGET</span>
          <b>{transactions.filter((transaction) => transaction.date.slice(0, 7) === snapshot.month).length} entries <span>→</span></b>
        </div>
        <div className="ledger-summary-values">
          <span><small>Active income</small><strong>{formatCurrency(snapshot.monthlyActiveIncome, currency)}</strong></span>
          <span><small>Passive income</small><strong>{formatCurrency(snapshot.monthlyPassiveIncome ?? 0, currency)}</strong></span>
          <span><small>Spent</small><strong>{formatCurrency(snapshot.monthlyExpenses, currency)}</strong></span>
        </div>
      </button>

      {evaluation.lifestyleCreep && (
        <div className="warning-note" role="status">
          <span className="warning-symbol">!</span>
          <span><strong>Lifestyle creep alert</strong><small>Spending is above your {formatCurrency(snapshot.lifestyleCap, currency)} lifestyle cap.</small></span>
          <span className="warning-arrow">↗</span>
        </div>
      )}

      <section className="runway-card">
        <div className="runway-heading">
          <div>
            <p className="eyebrow">YOUR SAFETY NET</p>
            <h3>Transition fund</h3>
          </div>
          <button className="text-button" onClick={onQuickEntry}>Update <Icon name="arrow" size={14} /></button>
        </div>
        <div className="runway-bar-wrap">
          <ProgressBar value={runwayProgress} className="runway-progress" />
          <div className="runway-marker marker-six" />
          <div className="runway-marker marker-twelve" />
        </div>
        <div className="runway-labels">
          <span><i className="marker-dot" /> {runwayLabel} months saved</span>
          <span>6 mo <b>·</b> 12 mo</span>
        </div>
        <div className="runway-targets">
          <span><b>6 months</b><small>first milestone</small></span>
          <span className={`target-status ${evaluation.runwayMonths >= 6 ? "target-reached" : ""}`}>
            {evaluation.runwayMonths >= 6 ? "Reached" : `${Math.min(Math.round((evaluation.runwayMonths / 6) * 100), 99)}% there`}
          </span>
          <span className="stretch-target"><b>12 months</b><small>stretch goal</small></span>
        </div>
      </section>

      <div className="next-step-card">
        <span className="next-icon"><Icon name="spark" size={17} /></span>
        <div><strong>Your next milestone</strong><p>{active.name} · {active.title}</p></div>
        <button aria-label="Update your progress" onClick={onQuickEntry}><Icon name="arrow" size={17} /></button>
      </div>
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
}: {
  snapshots: MonthlySnapshot[];
  currency: CurrencyCode;
  fxRate: number;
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
            const evaluation = evaluateMilestones(snapshot);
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
                    <span className="balance-input-wrap"><i>{currency === "PHP" ? "₱" : "$"}</i><input aria-label={`${account.name} balance`} type="number" step="any" value={amountInDisplayCurrency(account.balance, currency, fxRate)} onChange={(event) => setAccountBalance(account.id, event.target.value)} /></span>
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
  const [selectedStage, setSelectedStage] = useState<MilestoneKey | null>(null);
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
  const [pendingSyncTransactions, setPendingSyncTransactions] = useState<Transaction[]>([]);
  const [pendingSyncSaving, setPendingSyncSaving] = useState(false);
  const currency = profile.preferredCurrency ?? "PHP";
  const configuredFxRate = profile.usdToPhpRate ?? DEFAULT_USD_TO_PHP;
  const fxRate =
    Number.isFinite(configuredFxRate) &&
    configuredFxRate > 0 &&
    configuredFxRate <= 1_000_000
      ? configuredFxRate
      : DEFAULT_USD_TO_PHP;
  const configState = getSupabaseConfigState();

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
    () => evaluateMilestones(dashboardSnapshot),
    [dashboardSnapshot],
  );
  const activeStage = currentEvaluation.activeStage;
  const selectedMilestone = selectedStage ?? activeStage;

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

  const handleSaveTransaction = async (transaction: Transaction) => {
    const nextTransactions = [
      transaction,
      ...transactions.filter((item) => item.id !== transaction.id),
    ];
    const nextSnapshot = applyTransactionToSnapshot(snapshot, transaction);
    const nextBudgetSettings: BudgetSettings = {
      liabilities: nextSnapshot.liabilities,
      lifestyleCap: nextSnapshot.lifestyleCap,
      profile,
    };
    let saved: { accounts: AccountItem[]; settings: BudgetSettings };
    try {
      saved = await saveTransactionData(
        transaction,
        nextTransactions,
        snapshot.accounts,
        nextSnapshot.accounts,
        budgetSettings,
        nextBudgetSettings,
        authUserId ?? undefined,
      );
    } catch (error) {
      if (isSupabaseConfigured) {
        setPendingSyncTransactions(
          loadPendingTransactionOutbox(authUserId ?? ""),
        );
      }
      throw error;
    }
    setTransactions(nextTransactions);
    setPendingSyncTransactions(
      isSupabaseConfigured
        ? loadPendingTransactionOutbox(authUserId ?? "")
        : [],
    );
    setSnapshot({
      ...nextSnapshot,
      accounts: saved.accounts,
      liabilities: saved.settings.liabilities,
      lifestyleCap: saved.settings.lifestyleCap,
    });
    setBudgetSettings(saved.settings);
    setProfile(saved.settings.profile ?? profile);
    setTransactionDrawerOpen(false);
    setView("Dashboard");
    setErrorMessage("");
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
      setSelectedStage(null);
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
            profile={profile}
            selectedStage={selectedMilestone}
            onSelectStage={setSelectedStage}
            onEditProfile={() => setView("Profile")}
            onQuickEntry={() => setQuickEntryOpen(true)}
            onViewTransactions={() => setView("Transactions")}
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
          />
        )}
        {view === "Log" && <SnapshotLog snapshots={snapshots} currency={currency} fxRate={fxRate} />}
        {view === "Profile" && (
          <ProfileView
            profile={profile}
            currency={currency}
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
          usdToPhpRate={fxRate}
          onClose={() => setTransactionDrawerOpen(false)}
          onSave={handleSaveTransaction}
        />
      )}
      <span className="sr-only" aria-live="polite">Active milestone: {currentEvaluation.activeStage}</span>
    </main>
  );
}
