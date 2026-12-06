"use client";

import {
  amountInUsd,
  amountInDisplayCurrency,
  calculateBudgetTargets,
  formatCurrency,
} from "../lib/milestones";
import {
  currencyDisplayName,
} from "../lib/exchange-rates";
import type { CurrencyCode, ProfileSettings } from "../types/milestones";

interface ProfileViewProps {
  profile: ProfileSettings;
  currency: CurrencyCode;
  currencies: CurrencyCode[];
  fxRate: number;
  isSupabaseConfigured: boolean;
  saving: boolean;
  onChange: (profile: ProfileSettings) => void;
  onSave: () => Promise<void>;
}

export default function ProfileView({
  profile,
  currency,
  currencies,
  fxRate,
  isSupabaseConfigured,
  saving,
  onChange,
  onSave,
}: ProfileViewProps) {
  const targets = calculateBudgetTargets(profile);
  const isFxRateValid =
    Number.isFinite(fxRate) && fxRate > 0 && fxRate <= 1_000_000;
  const preferredCurrency = profile.preferredCurrency ?? "PHP";
  const isPreferredCurrencyAvailable = currencies.includes(preferredCurrency);
  const updatePercent = (
    field: "needsPct" | "wantsPct" | "savingsPct",
    value: string,
  ) => onChange({ ...profile, [field]: Number(value) || 0 });
  const updateMonthlyIncome = (value: string) => {
    onChange({
      ...profile,
      monthlyActiveIncome:
        value === "" ? 0 : amountInUsd(Number(value), currency, fxRate),
    });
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
              value={preferredCurrency}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (currencies.includes(value)) {
                  onChange({ ...profile, preferredCurrency: value });
                }
              }}
            >
              {!isPreferredCurrencyAvailable && (
                <option value={preferredCurrency} disabled>
                  {preferredCurrency} · Rate unavailable
                </option>
              )}
              {currencies.map((code) => (
                <option key={code} value={code}>
                  {code} · {currencyDisplayName(code)}
                  {code === "PHP" ? " · Suggested" : ""}
                </option>
              ))}
            </select>
            <small>
              PHP is the default. Exchange rates refresh daily at 11:00 PM Manila time.
            </small>
          </label>
          <label className="profile-field">
            <span>Monthly income <i>{currencyLabel}</i></span>
            <input
              type="number"
              min="0"
              step="any"
              value={amountInDisplayCurrency(profile.monthlyActiveIncome, currency, fxRate)}
              onChange={(event) => updateMonthlyIncome(event.target.value)}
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
            <span><small>Needs target</small><strong>{formatCurrency(targets.needs, currency, fxRate)}</strong></span>
            <span><small>Wants target</small><strong>{formatCurrency(targets.wants, currency, fxRate)}</strong></span>
            <span><small>Savings target</small><strong>{formatCurrency(targets.savings, currency, fxRate)}</strong></span>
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
        </section>

        <button className="profile-save-button" type="submit" disabled={!targets.isValid || !isFxRateValid || !isPreferredCurrencyAvailable || saving}>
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
