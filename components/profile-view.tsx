"use client";

import {
  DEFAULT_USD_TO_PHP,
  amountInUsd,
  amountInDisplayCurrency,
  calculateBudgetTargets,
  formatCurrency,
} from "../lib/milestones";
import type { CurrencyCode, ProfileSettings } from "../types/milestones";

interface ProfileViewProps {
  profile: ProfileSettings;
  currency: CurrencyCode;
  isSupabaseConfigured: boolean;
  saving: boolean;
  onChange: (profile: ProfileSettings) => void;
  onSave: () => Promise<void>;
}

export default function ProfileView({
  profile,
  currency,
  isSupabaseConfigured,
  saving,
  onChange,
  onSave,
}: ProfileViewProps) {
  const targets = calculateBudgetTargets(profile);
  const usdToPhpRate = profile.usdToPhpRate ?? DEFAULT_USD_TO_PHP;
  const isFxRateValid =
    Number.isFinite(usdToPhpRate) && usdToPhpRate > 0 && usdToPhpRate <= 1_000_000;
  const updatePercent = (
    field: "needsPct" | "wantsPct" | "savingsPct",
    value: string,
  ) => onChange({ ...profile, [field]: Number(value) || 0 });
  const updateAmount = (
    field: "monthlyActiveIncome" | "lifestyleCap" | "monthlyExpensesOverride",
    value: string,
  ) => {
    if (field === "lifestyleCap" && value === "") {
      onChange({ ...profile, lifestyleCap: null });
      return;
    }
    const amount =
      value === ""
        ? undefined
        : amountInUsd(Number(value), currency, usdToPhpRate);
    if (field === "monthlyActiveIncome") {
      onChange({ ...profile, monthlyActiveIncome: amount ?? 0 });
    } else {
      onChange({ ...profile, [field]: amount });
    }
  };
  const currencyLabel = currency;

  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">YOUR BASELINE, YOUR RULES</p>
          <h1>Profile<span className="heading-period">.</span></h1>
        </div>
      </div>

      <form className="profile-form" onSubmit={(event) => {
        event.preventDefault();
        void onSave();
      }}>
        <section className="profile-card">
          <div className="profile-section-heading">
            <div><p className="eyebrow">INCOME & ALLOCATION</p><h2>Plan your month</h2></div>
          </div>
          <label className="profile-field">
            <span>Preferred display currency</span>
            <select
              value={profile.preferredCurrency ?? "PHP"}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "USD" || value === "PHP") {
                  onChange({ ...profile, preferredCurrency: value });
                }
              }}
            >
              <option value="PHP">PHP ₱ · Suggested</option>
              <option value="USD">USD $</option>
            </select>
            <small>Suggested: PHP for local budgeting. This choice formats amounts throughout the app.</small>
          </label>
          <label className="profile-field">
            <span>PHP per USD <i>FX rate</i></span>
            <input
              type="number"
              min="0.0001"
              max="1000000"
              step="any"
              value={usdToPhpRate}
              onChange={(event) => onChange({
                ...profile,
                usdToPhpRate: Number(event.target.value),
              })}
            />
            <small>Applied to new transactions; historical transactions retain their recorded rate.</small>
          </label>
          <label className="profile-field">
            <span>Monthly active income <i>{currencyLabel}</i></span>
            <input
              type="number"
              min="0"
              step="any"
              value={amountInDisplayCurrency(profile.monthlyActiveIncome, currency, usdToPhpRate)}
              onChange={(event) => updateAmount("monthlyActiveIncome", event.target.value)}
            />
            <small>Used for budget targets and your FI savings contribution.</small>
          </label>

          <div className="profile-allocation-heading">
            <strong>Monthly allocation</strong>
            <span className={targets.isValid ? "split-valid" : "split-invalid"} role="status">
              {targets.totalPercent.toFixed(1)}% / 100%
            </span>
          </div>
          <div className="profile-split-fields">
            {([
              ["needsPct", "Needs"],
              ["wantsPct", "Wants"],
              ["savingsPct", "Savings"],
            ] as const).map(([field, label]) => (
              <label className="profile-field" key={field}>
                <span>{label} <i>%</i></span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={profile[field]}
                  onChange={(event) => updatePercent(field, event.target.value)}
                />
              </label>
            ))}
          </div>
          <p className={`profile-validation ${targets.isValid ? "valid" : "invalid"}`}>
            {targets.isValid
              ? "Your allocation adds up to 100%."
              : "Adjust the percentages so they total exactly 100%."}
          </p>
          <div className="profile-budget-targets">
            <span><small>Needs target</small><strong>{formatCurrency(targets.needs, currency, usdToPhpRate)}</strong></span>
            <span><small>Wants target</small><strong>{formatCurrency(targets.wants, currency, usdToPhpRate)}</strong></span>
            <span><small>Savings target</small><strong>{formatCurrency(targets.savings, currency, usdToPhpRate)}</strong></span>
          </div>
        </section>

        <section className="profile-card">
          <div className="profile-section-heading">
            <div><p className="eyebrow">FINANCIAL INDEPENDENCE</p><h2>Set your assumptions</h2></div>
          </div>
          <label className="profile-field">
            <span>Expected annual return <i>%</i></span>
            <input
              type="number"
              min="0"
              max="30"
              step="0.1"
              value={profile.expectedAnnualReturnPct}
              onChange={(event) => onChange({
                ...profile,
                expectedAnnualReturnPct: Number(event.target.value) || 0,
              })}
            />
            <small>Used to estimate your passive-income corpus and compound-growth timeline.</small>
          </label>
          <label className="profile-field">
            <span>Monthly expense baseline <i>{currencyLabel}</i></span>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="Use actual spending (or needs + wants)"
              value={profile.monthlyExpensesOverride === undefined
                ? ""
                : amountInDisplayCurrency(profile.monthlyExpensesOverride, currency, usdToPhpRate)}
              onChange={(event) => updateAmount("monthlyExpensesOverride", event.target.value)}
            />
            <small>Optional override for the FI target; otherwise logged monthly expenses are used.</small>
          </label>
          <label className="profile-field">
            <span>Lifestyle cap <i>{currencyLabel}</i></span>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="Disable lifestyle cap"
              value={profile.lifestyleCap === undefined
                ? ""
                : profile.lifestyleCap === null
                  ? ""
                  : amountInDisplayCurrency(profile.lifestyleCap, currency, usdToPhpRate)}
              onChange={(event) => updateAmount("lifestyleCap", event.target.value)}
            />
            <small>Triggers a lifestyle alert when monthly spending exceeds this amount.</small>
          </label>
          <label className="manual-baseline-toggle profile-baseline-toggle">
            <input
              checked={profile.useIncomeBaseline}
              onChange={(event) => onChange({
                ...profile,
                useIncomeBaseline: event.target.checked,
              })}
              type="checkbox"
            />
            <span>
              <strong>Use profile income as the active-income baseline</strong>
              <small>When off, Margin uses actual income transactions.</small>
            </span>
          </label>
        </section>

        <button className="profile-save-button" type="submit" disabled={!targets.isValid || !isFxRateValid || saving}>
          {saving ? "Saving profile…" : "Save profile"} <span aria-hidden="true">→</span>
        </button>
        <p className="profile-storage-note">
          {isSupabaseConfigured
            ? "Select Save profile to sync these settings to Supabase."
            : "Select Save profile to store these settings in browser localStorage."}
        </p>
      </form>
    </>
  );
}
