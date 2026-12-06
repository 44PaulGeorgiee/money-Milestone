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
}: {
  transactions: Transaction[];
  accounts: AccountItem[];
  currency: CurrencyCode;
  fxRate: number;
  month: string;
  onMonthChange: (month: string) => void;
  onAdd: () => void;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>(ALL_CATEGORIES);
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
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      <div className="ledger-footnote">All totals use the selected display currency and current exchange rates.</div>
    </>
  );
}
