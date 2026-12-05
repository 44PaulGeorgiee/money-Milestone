"use client";

import { useState } from "react";
import { TRANSACTION_CATEGORIES } from "../lib/milestones";
import { createId } from "../lib/ids";
import type {
  AccountItem,
  CurrencyCode,
  IncomeStream,
  Transaction,
  TransactionCategory,
  TransactionType,
} from "../types/milestones";

function todayAsInputValue(): string {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${today.getFullYear()}-${month}-${day}`;
}

function categoriesFor(type: TransactionType): TransactionCategory[] {
  if (type === "income") {
    return TRANSACTION_CATEGORIES.filter(
      (category) =>
        category === "Client Retainer" ||
        category === "Salary" ||
        category === "Digital Product/Passive" ||
        category === "Investment",
    );
  }
  if (type === "transfer") return ["Account Transfer"];
  return TRANSACTION_CATEGORIES.filter(
    (category) =>
      category === "Food & Dining" ||
      category === "Housing & Utilities" ||
      category === "Transport/Mototaxi" ||
      category === "Subscriptions" ||
      category === "Debt Payoff",
  );
}

export default function QuickTransactionDrawer({
  accounts,
  incomeStreams,
  preferredCurrency,
  usdToPhpRate,
  onClose,
  onSave,
}: {
  accounts: AccountItem[];
  incomeStreams: IncomeStream[];
  preferredCurrency: CurrencyCode;
  usdToPhpRate: number;
  onClose: () => void;
  onSave: (transaction: Transaction) => Promise<void>;
}) {
  const [type, setType] = useState<TransactionType>("expense");
  const [transactionId] = useState(createId);
  const [createdAt] = useState(() => new Date().toISOString());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] =
    useState<Transaction["currency"]>(preferredCurrency);
  const [category, setCategory] =
    useState<TransactionCategory>("Food & Dining");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [destinationAccountId, setDestinationAccountId] = useState(
    accounts.find((account) => account.id !== accounts[0]?.id)?.id ?? "",
  );
  const [incomeStreamId, setIncomeStreamId] = useState("");
  const [liabilityPrincipal, setLiabilityPrincipal] = useState("");
  const [date, setDate] = useState(todayAsInputValue);
  const [note, setNote] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [pendingTransaction, setPendingTransaction] = useState<Transaction | null>(null);

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    setCategory(categoriesFor(nextType)[0]);
    setIncomeStreamId("");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accounts.some((account) => account.id === accountId)) {
      setError("Choose an account for this transaction.");
      return;
    }
    if (type === "transfer" && accountId === destinationAccountId) {
      setError("Choose two different accounts for a transfer.");
      return;
    }

    const transaction = pendingTransaction ?? {
      id: transactionId,
      date,
      createdAt,
      appliedFxRate: usdToPhpRate,
      type,
      amount: Number(amount),
      currency,
      category,
      accountId,
      destinationAccountId:
        type === "transfer" ? destinationAccountId : undefined,
      incomeStreamId:
        type === "income" &&
        (category === "Digital Product/Passive" || category === "Investment") &&
        incomeStreamId
          ? incomeStreamId
          : undefined,
      liabilityPrincipal:
        type === "expense" &&
        category === "Debt Payoff" &&
        liabilityPrincipal !== ""
          ? Number(liabilityPrincipal)
          : undefined,
      note: note.trim(),
      isRecurring,
    };

    setSaving(true);
    setError("");
    setPendingTransaction(transaction);
    try {
      await onSave(transaction);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save this transaction.",
      );
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop transaction-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="quick-modal transaction-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="transaction-title"
      >
        <div className="modal-handle" />
        <div className="modal-heading">
          <div>
            <p className="eyebrow">KEEP YOUR BUDGET IN THE LOOP</p>
            <h2 id="transaction-title">New transaction</h2>
          </div>
          <button
            className="icon-button"
            aria-label="Close transaction form"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <fieldset
            className="transaction-fields"
            disabled={Boolean(pendingTransaction)}
          >
          <div className="transaction-type-switch" role="group" aria-label="Transaction type">
            {(["expense", "income", "transfer"] as TransactionType[]).map(
              (option) => (
                <button
                  type="button"
                  className={type === option ? `selected type-${option}` : ""}
                  key={option}
                  onClick={() => handleTypeChange(option)}
                >
                  {option[0].toUpperCase() + option.slice(1)}
                </button>
              ),
            )}
          </div>

          <div className="transaction-amount-row">
            <label className="transaction-amount-label" htmlFor="transaction-amount">
              Amount
              <span className="transaction-amount-input">
                <span>{currency === "PHP" ? "₱" : "$"}</span>
                <input
                  autoFocus
                  id="transaction-amount"
                  inputMode="decimal"
                  min="0.01"
                  placeholder="0"
                  required
                  step="0.01"
                  type="number"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </span>
            </label>
            <label className="transaction-currency-label" htmlFor="transaction-currency">
              Currency
              <select
                id="transaction-currency"
                value={currency}
                onChange={(event) =>
                  setCurrency(event.target.value as Transaction["currency"])
                }
              >
                <option value="PHP">PHP ₱</option>
                <option value="USD">USD $</option>
              </select>
            </label>
          </div>

          <div className="transaction-field-label">Category</div>
          <div className="category-pills">
            {categoriesFor(type).map((option) => (
              <button
                className={category === option ? "selected" : ""}
                key={option}
                onClick={() => setCategory(option)}
                type="button"
              >
                {option}
              </button>
            ))}
          </div>

          {type === "income" &&
            (category === "Digital Product/Passive" ||
              category === "Investment") &&
            incomeStreams.length > 0 && (
              <label className="transaction-field-label income-stream-field">
                Link income stream
                <select
                  value={incomeStreamId}
                  onChange={(event) => setIncomeStreamId(event.target.value)}
                >
                  <option value="">Separate passive income</option>
                  {incomeStreams.map((stream) => (
                    <option key={stream.id} value={stream.id}>
                      {stream.name} · {stream.funding.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            )}

          <div className="transaction-form-grid">
            <label className="transaction-field-label">
              {type === "transfer" ? "From account" : "Account"}
              <select
                required
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            {type === "transfer" && (
              <label className="transaction-field-label">
                To account
                <select
                  required
                  value={destinationAccountId}
                  onChange={(event) =>
                    setDestinationAccountId(event.target.value)
                  }
                >
                  {accounts
                    .filter((account) => account.id !== accountId)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label className="transaction-field-label">
              Date
              <input
                required
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
          </div>

          {type === "expense" && category === "Debt Payoff" && (
            <label className="transaction-field-label note-field">
              Principal portion <span>Optional</span>
              <input
                inputMode="decimal"
                min="0"
                max={amount || undefined}
                placeholder="Defaults to 0 principal"
                step="0.01"
                type="number"
                value={liabilityPrincipal}
                onChange={(event) => setLiabilityPrincipal(event.target.value)}
              />
            </label>
          )}

          <label className="transaction-field-label note-field">
            Note <span>Optional</span>
            <input
              maxLength={120}
              placeholder="What was this for?"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          {type !== "transfer" && (
            <label className="recurring-switch">
              <span><strong>Recurring transaction</strong><small>Use for regular income or bills</small></span>
              <input
                checked={isRecurring}
                onChange={(event) => setIsRecurring(event.target.checked)}
                type="checkbox"
              />
              <i />
            </label>
          )}
          </fieldset>

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="modal-submit" disabled={saving} type="submit">
            {saving ? "Saving…" : pendingTransaction ? "Retry save" : `Save ${type}`}
            <span aria-hidden="true">→</span>
          </button>
          <p className="modal-footnote">
            Account balances and this month’s milestones update when you save.
          </p>
        </form>
      </section>
    </div>
  );
}
