# M.O.N.E.Y. Milestones

A mobile-first Next.js App Router PWA starter for tracking the five M.O.N.E.Y. wealth milestones. It runs with local starter data before any backend is configured.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Update income, expenses, liabilities, or account balances from the quick-entry button; each save creates a dated snapshot. Without Supabase credentials, snapshots persist in this browser's `localStorage`.

## Optional Supabase Auth and sync

Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The browser uses Supabase Auth email/password sign-in; user data is not loaded until a session exists. Configure email confirmation and password policies in the Supabase project before inviting users.

Apply every SQL migration in `supabase/migrations/` in order before enabling these variables. The first migration creates user-scoped tables with RLS and transaction/snapshot RPCs; the following migration adds the explicit transaction FX-rate argument. The app uses the `money_transactions`, `money_accounts`, `money_budget_settings`, and `money_monthly_snapshots` tables. The first migration revokes client access to prior unscoped table names; their records are not imported because they have no owner. Assign legacy data to verified users before importing it. Do not expose a service-role key in a `NEXT_PUBLIC_` variable.

Transaction writes use the transaction UUID as an idempotency key and update the ledger entry, account balances, and debt principal in a single database transaction. A retry of the same submitted form reuses the same immutable transaction payload; a reused ID with different content is rejected. Before cloud writes, the transaction is persisted in the versioned `money_pending_outbox_v1` localStorage queue. If a response is ambiguous or the browser reloads, the Dashboard offers **Retry Pending Sync** using the original ID, timestamp, FX rate, and payload.

To forward saved snapshots to Make.com, set the server-only `MAKE_WEBHOOK_URL`. Successful Supabase snapshot saves trigger a non-blocking authenticated request to `/api/sync-snapshot`; webhook failure does not roll back or fail the snapshot save. The route verifies the Supabase bearer token, validates the snapshot, enforces a 32 KB body limit and basic per-user/IP rate limits, and times out the outbound request after eight seconds. Its rate limiter is process-local; use a shared store if deploying multiple server instances.

## Milestone calculation notes

Amounts are stored as USD-equivalent values. `DEFAULT_USD_TO_PHP` in `lib/milestones.ts` provides the default rate; Profile can override it. Each new transaction records its `appliedFxRate`, and both client calculations and the database RPC use that same value. Historical transactions retain their original rate. Live account balances and `BudgetSettings` are canonical for current milestone calculations; monthly snapshots are frozen historical records. Optionality runway uses cash, investment, and retirement balances against the configured monthly needs. Net Assets progress targets USD-equivalent 1,000,000 in investment and retirement balances; Equity Rich targets USD-equivalent 10,000,000 in those same account types. Cash, property, and liabilities do not affect either investment milestone. Liquid net financial assets remain a separate metric that includes liquid accounts and subtracts total liabilities.

## Transactions and themes

The Transactions tab logs PHP or USD income, expenses, and transfers. Transaction amounts are converted to USD for budget and account calculations using the FX rate captured on each transaction; the selected display currency only changes formatting. Current-month income is split into active income and passive income (`Digital Product/Passive` and `Investment` categories), while transfers are excluded from budget totals. Passive transactions can link to an `IncomeStream` so a stream and its deposited transaction are not counted twice. A manual baseline can be enabled from the monthly snapshot editor.

Recurring transactions are marked and stored for future scheduling; this MVP does not create future transactions automatically. Account balances are stored as USD-equivalent amounts. Transfers update both the source and destination account. Debt payoff expenses reduce cash and reduce liabilities only by the explicitly entered principal portion (default `$0` when unknown); the full payment remains in cash-flow expenses. Theme selection (`light`, `dark`, or `system`) is saved in `localStorage` and applied before page hydration to avoid a theme flash. Tailwind v4 dark variant configuration lives in `app/globals.css` through `@custom-variant dark` and the `html.dark` styles.

The Profile tab stores a preferred display currency, monthly active-income assumptions, a Needs/Wants/Savings allocation, expected annual return, and optional expense/lifestyle-cap overrides in the existing budget settings payload. PHP is suggested for local budgeting; the preference formats all app totals and is the default currency for new transactions. Values remain normalized to USD internally, and transaction records retain their own PHP/USD currency. Allocation targets update live and the split must total 100% before it can be saved. Actual transaction totals remain the Margin baseline unless “Use profile income as the active-income baseline” is enabled. The FI forecast uses the profile income, current pre-funded passive income, actual or overridden monthly expenses, invested/retirement account balances, and monthly compounding at the configured annual return divided by 12. A zero return reports no finite FI forecast; the required corpus follows the requested zero-rate result of `$0`.

The milestone strip is selectable and each detail panel shows its formula, status, target, and progress. Cumulative savings uses positive monthly net cash flow from ledger months, or a monthly snapshot for months without transactions. Transfers into investment/retirement accounts count as investment actions; the monthly amount uses the greater of positive cash flow or those transfers to avoid double-counting cash later invested.

`income_streams` remain embedded in each snapshot. Local-only mode stores data in browser `localStorage`; it is not encrypted or synced, so avoid shared browser profiles for sensitive records. Supabase mode requires an authenticated user and the migration above. A failed initial load blocks editing and offers a retry rather than allowing changes against starter data.
