"use client";

import { useMemo, useState } from "react";
import { amountInUsd, formatCurrency } from "../lib/milestones";
import { currencySymbol } from "../lib/exchange-rates";
import type {
  AccountItem,
  CurrencyCode,
  Transaction,
  TransactionCategory,
} from "../types/milestones";

const ALL_CATEGORIES = "All";

function monthLabel(month: string): string {
  const date = new Date(`${month}-02T12:00:00`);
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export default function TransactionsList({
  transactions,
  accounts,
  currency,
  fxRate,
  month,
  onMonthChange,
  onAdd,
  onDelete,
}: {
  transactions: Transaction[];
  accounts: AccountItem[];
  currency: CurrencyCode;
  fxRate: number;
  month: string;
  onMonthChange: (month: string) => void;
  onAdd: () => void;
  onDelete: (transaction: Transaction) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>(ALL_CATEGORIES);
  const [transactionToDelete, setTransactionToDelete] =
    useState<Transaction | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const accountNames = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts],
  );

  const monthTransactions = transactions.filter(
    (transaction) => transaction.date.slice(0, 7) === month,
  );
  const categories = [
    ALL_CATEGORIES,
    ...Array.from(
      new Set(
        monthTransactions
          .filter((transaction) => transaction.type !== "transfer")
          .map((transaction) => transaction.category),
      ),
    ),
  ];
  const normalizedSearch = search.trim().toLowerCase();
  const filtered = monthTransactions
    .filter((transaction) =>
      category === ALL_CATEGORIES || transaction.category === category,
    )
    .filter((transaction) => {
      if (!normalizedSearch) return true;
      return `${transaction.category} ${transaction.note}`.toLowerCase().includes(normalizedSearch);
    })
    .sort((left, right) =>
      right.date.localeCompare(left.date) || right.id.localeCompare(left.id),
    );

  const breakdown = monthTransactions
    .filter((transaction) => transaction.type === "expense")
    .reduce<Map<TransactionCategory, number>>((totals, transaction) => {
      totals.set(
        transaction.category,
        (totals.get(transaction.category) ?? 0) +
          amountInUsd(
            transaction.amount,
            transaction.currency,
            transaction.appliedFxRate ?? fxRate,
          ),
      );
      return totals;
    }, new Map());
  const breakdownRows = [...breakdown.entries()].sort(
    (left, right) => right[1] - left[1],
  );
  const maxSpend = breakdownRows[0]?.[1] ?? 0;
  const grouped = filtered.reduce<Map<string, Transaction[]>>(
    (groups, transaction) => {
      const current = groups.get(transaction.date) ?? [];
      current.push(transaction);
      groups.set(transaction.date, current);
      return groups;
    },
    new Map(),
  );

  const confirmDelete = async () => {
    if (!transactionToDelete || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDelete(transactionToDelete);
      setTransactionToDelete(null);
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Could not delete the transaction. Please try again.",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div className="section-heading transaction-page-heading">
        <div>
          <p className="eyebrow">EVERY PESO, WITH PURPOSE</p>
          <h1>Transactions<span className="heading-period">.</span></h1>
        </div>
        <button className="add-account-button" onClick={onAdd}>
          <span aria-hidden="true">＋</span> Add
        </button>
      </div>

      <section className="ledger-month-card">
        <div>
          <p className="eyebrow">BUDGET LEDGER</p>
          <h2>{monthLabel(month)}</h2>
          <span>{monthTransactions.length} transactions logged</span>
        </div>
        <input
          aria-label="Filter transactions by month"
          type="month"
          value={month}
          onChange={(event) => onMonthChange(event.target.value)}
        />
      </section>

      <div className="transaction-search">
        <span aria-hidden="true">⌕</span>
        <input
          aria-label="Search transactions"
          placeholder="Search transactions"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {search && (
          <button aria-label="Clear search" onClick={() => setSearch("")}>×</button>
        )}
      </div>
      <div className="transaction-filter-pills" aria-label="Filter by category">
        {categories.map((item) => (
          <button
            aria-pressed={category === item}
            className={category === item ? "selected" : ""}
            key={item}
            onClick={() => setCategory(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <section className="spend-breakdown">
        <div className="spend-title-row">
          <div><p className="eyebrow">WHERE IT GOES</p><h2>Spending by category</h2></div>
          <span>{breakdownRows.length} categories</span>
        </div>
        {breakdownRows.length === 0 ? (
          <p className="breakdown-empty">Log an expense to see your category breakdown.</p>
        ) : (
          <div className="spend-bars">
            {breakdownRows.slice(0, 5).map(([name, value]) => (
              <div className="spend-bar-row" key={name}>
                <div className="spend-bar-label"><span>{name}</span><b>{formatCurrency(value, currency, fxRate)}</b></div>
                <div className="spend-bar-track"><div style={{ width: `${Math.max(4, (value / maxSpend) * 100)}%` }} /></div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="transaction-list-heading">
        <h2>Activity</h2><span>{filtered.length} shown</span>
      </div>
      {grouped.size === 0 ? (
        <div className="empty-state transaction-empty">
          <span className="empty-icon">{currencySymbol(currency)}</span>
          <h2>No transactions found.</h2>
          <p>Try a different month or filter, or add your first transaction.</p>
          <button className="wide-primary-button" onClick={onAdd}>Add transaction</button>
        </div>
      ) : (
        <div className="daily-transaction-groups">
          {[...grouped.entries()].map(([date, dayTransactions]) => (
            <section className="daily-group" key={date}>
              <div className="daily-group-heading">
                <h3>{new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</h3>
                <span>{dayTransactions.length} {dayTransactions.length === 1 ? "entry" : "entries"}</span>
              </div>
              <div className="daily-transaction-card">
                {dayTransactions.map((transaction) => {
                  const amount = formatCurrency(
                    amountInUsd(
                      transaction.amount,
                      transaction.currency,
                      transaction.appliedFxRate ?? fxRate,
                    ),
                    currency,
                    fxRate,
                  );
                  const amountPrefix = transaction.type === "expense" ? "−" : transaction.type === "income" ? "+" : "";
                  return (
                    <article className={`transaction-row transaction-${transaction.type}`} key={transaction.id}>
                      <span className={`transaction-category-icon transaction-icon-${transaction.type}`}>
                        {transaction.type === "transfer" ? "↔" : transaction.category.slice(0, 1)}
                      </span>
                      <div className="transaction-row-main">
                        <strong>{transaction.category}</strong>
                        <small>
                          {transaction.note || (transaction.type === "transfer" ? "Account transfer" : transaction.category)}
                          {" · "}{accountNames.get(transaction.accountId) ?? "Account"}
                          {transaction.type === "transfer" && transaction.destinationAccountId
                            ? ` → ${accountNames.get(transaction.destinationAccountId) ?? "Account"}`
                            : ""}
                          {transaction.isRecurring && <span className="recurring-tag"> · Recurring</span>}
                        </small>
                      </div>
                      <b className="transaction-row-amount">{amountPrefix}{amount}</b>
                      <button
                        type="button"
                        className="transaction-delete-button"
                        aria-label={`Delete ${transaction.category} transaction`}
                        title="Delete transaction"
                        onClick={() => {
                          setDeleteError("");
                          setTransactionToDelete(transaction);
                        }}
                      >
                        Delete
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      <div className="ledger-footnote">All totals use the selected display currency and current exchange rates.</div>
      {transactionToDelete && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (
              !deleting &&
              event.target === event.currentTarget
            ) {
              setTransactionToDelete(null);
              setDeleteError("");
            }
          }}
        >
          <section
            className="quick-modal delete-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-transaction-title"
            aria-describedby="delete-transaction-message"
          >
            <div className="modal-handle" />
            <div className="modal-heading">
              <div>
                <p className="eyebrow">TRANSACTION</p>
                <h2 id="delete-transaction-title">Delete transaction?</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close dialog"
                disabled={deleting}
                onClick={() => {
                  setTransactionToDelete(null);
                  setDeleteError("");
                }}
              >
                ×
              </button>
            </div>
            <p className="delete-confirm-message" id="delete-transaction-message">
              Are you sure you want to delete this transaction?
            </p>
            {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
            <div className="delete-confirm-actions">
              <button
                type="button"
                className="delete-confirm-cancel"
                disabled={deleting}
                onClick={() => {
                  setTransactionToDelete(null);
                  setDeleteError("");
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="delete-confirm-submit"
                disabled={deleting}
                onClick={() => void confirmDelete()}
              >
                {deleting ? "Deleting…" : "Delete transaction"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
