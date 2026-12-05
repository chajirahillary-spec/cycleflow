# Cycleflow — Complete Digital Wallet System: Implementation Architecture

**Version:** 1.0.0  
**Status:** Approved for Mode B Controlled Implementation  
**Currency Scope:** KES (Integer minor units: `100` minor units = `KES 1.00`)  
**Multi-Tenant Root:** `businesses/{businessId}`

---

## 1. Product & Financial Distinction

Cycleflow Digital Wallet is an **organization-specific prepaid bicycle rental credit system**.
- **Direct Merchant Collection:** M-Pesa STK Push deposits route directly to the rental organization's configured Safaricom Daraja Till/Paybill (`partyB` / `shortCode` resolved via `src/lib/mpesa/config.ts`). Cycleflow never pools or custodies customer funds.
- **Liability vs. Earned Revenue:**
  - Verified M-Pesa deposit (`KES 2,000`) -> **M-Pesa Collection** (`ORG_MPESA_COLLECTION`) & **Customer Prepaid Rental Credit Liability** (`CUSTOMER_PREPAID_LIABILITY`). **Not** earned revenue.
  - Completed rental settled via Wallet (`KES 350`) -> reduces `CUSTOMER_PREPAID_LIABILITY` and recognizes **Earned Rental Service Revenue** (`RENTAL_SERVICE_REVENUE`).
- **v1 Product Constraints:**
  - Strict 1:1 `(customerId, businessId)` wallet isolation; no cross-org sharing or P2P transfers.
  - No customer self-service withdrawals; exceptional compensating credits/debits only via audited `walletAdjustments`.
  - Deposits via M-Pesa STK Push only (whole KES multiples of `100` minor units).
  - Individual bicycle rentals only in v1 (`GroupRide` / `groupCheckouts` excluded until v2).
  - All-or-nothing wallet settlement (no partial wallet split; optional PedalPoints discount applied first, then 100% of remaining `netCollectibleAmount` settled from Wallet).
  - Authoritative fare calculation remains exclusively `calculateFare()` in `src/lib/pricing.ts`.

---

## 2. System Architecture & State Machines

### 2.1 Deposit Lifecycle
`CREATED` -> `INITIATING` -> `PENDING` -> `VERIFYING` -> `SUCCEEDED` -> `POSTED`
- Failure branches: `FAILED`, `CANCELLED`, `EXPIRED`, `EXCEPTION`.
- Separated statuses:
  - `paymentStatus`: `CREATED | INITIATING | PENDING | SUCCEEDED | FAILED | CANCELLED | EXPIRED`
  - `verificationStatus`: `UNVERIFIED | VERIFIED | MISMATCH | DUPLICATE_RECEIPT`
  - `postingStatus`: `NOT_POSTED | POSTING_PENDING | POSTED | POSTING_FAILED | EXCEPTION`
- If Daraja confirms payment (`SUCCEEDED` + `VERIFIED`) but Firestore ledger posting transiently fails, `paymentStatus` remains `SUCCEEDED`, `postingStatus` becomes `POSTING_FAILED`, and durable retry (`/api/cron/wallet-reconcile` / recovery playbooks) retries `deposit:{depositId}:credit` idempotently without re-charging the customer.

### 2.2 Rental Wallet Payment Lifecycle
`INITIATED` -> `VALIDATING` -> `PROCESSING` -> `POSTED` (or `FAILED` / `CANCELLED` / `REVERSED` / `EXCEPTION`).
- Final settlement is atomic in a single Firestore `runTransaction`:
  - Creates `walletPayments/{paymentId}`
  - Appends immutable `walletLedger/{entryId}` (`RENTAL_DEBIT`)
  - Appends balanced `financialJournals/{journalId}` (`DEBIT CUSTOMER_PREPAID_LIABILITY`, `CREDIT RENTAL_SERVICE_REVENUE`)
  - Updates `wallets/{walletId}` projection + `customers/{customerId}` (`walletBalance`, `totalSpent`, `totalRentals`, `loyaltyPoints`)
  - Writes `payments/{payId}` (`method: 'wallet'` or `'mixed'`), `receipts/{rcpId}` (`RCP-...`), and `bookings/{bookingId}` (`paymentStatus: 'PAID'`, `bookingStatus: 'COMPLETED'`).

---

## 3. Firestore Data Model

All collections are **Server Admin SDK write-only** (`allow write: if false` in `firestore.rules`):
- `systemSettings/walletPlatformConfig` — Global `platformEnabled` kill-switch & ceiling deposit limits.
- `businesses/{businessId}/walletSettings/configuration` — Org `enabled`, `depositsEnabled`, `spendingEnabled`, min/max/daily/monthly limits, `singleApprovalLimitMinor`, `requireCustomerPinForStaffCheckout`, `termsVersion`.
- `businesses/{businessId}/wallets/{walletId}` — Materialized projection (`walletId = customerId`), integer minor units (`availableBalanceMinor`, `totalDepositedMinor`, `totalSpentMinor`, `totalAdjustedNetMinor`), `status` (`ACTIVE | DEPOSITS_SUSPENDED | SPENDING_SUSPENDED | SUSPENDED`), `version`, `lastLedgerEntryId`.
- `businesses/{businessId}/walletDeposits/{depositId}` — Deposit requests, non-secret `merchantConfigSnapshot` (`environment`, `shortCode`, `partyB`, `transactionType`, `configSource`, `configVersion`), Daraja IDs, `mpesaReceiptNumber`, separated lifecycle statuses.
- `businesses/{businessId}/walletPayments/{paymentId}` — Wallet-funded rental payment records linked to `bookingId`, `ledgerEntryId`, `journalId`, `paymentRecordId`, `receiptId`.
- `businesses/{businessId}/walletLedger/{entryId}` — **Immutable** financial ledger entries (`balanceBeforeMinor`, `balanceAfterMinor`, deterministic `postingReference`).
- `businesses/{businessId}/financialJournals/{journalId}` — **Immutable** balanced double-entry journals (`totalDebitMinor === totalCreditMinor`).
- `businesses/{businessId}/walletAdjustments/{adjustmentId}` — Auditable adjustment workflow (`PENDING_APPROVAL -> APPROVED/REJECTED -> POSTED`) with separation of duties (`approvedByUid !== requestedByUid` when dual-control applies).
- `businesses/{businessId}/walletReconciliations/{runId}` & `.../walletExceptions/{exceptionId}` — Reconciliation runs and traceable discrepancy records.
- `walletReceiptClaims/{shortCode}_{receiptNumber}` — Global merchant-scoped M-Pesa receipt uniqueness guard.
- `walletIdempotencyLocks/{scope}_{keyHash}` — Deterministic idempotency locks.
- `walletPaymentEvents/{eventId}` — Durable callback/event persistence for retries and replay.

---

## 4. Legal, Regulatory & Accounting Review Checklist (Pre-Production Gate)

Before production rollout beyond sandbox/pilot validation, qualified Kenyan legal counsel and a CPA must formally sign off on:
1. **National Payment System Act & CBK Regulations:** Confirm closed-loop, merchant-direct Till prepayment structure does not trigger PSP/e-money licensing under CBK rules.
2. **Consumer Protection Act (Kenya):** Define unused-credit refund policy, dispute SLA, and prohibited expiry clauses.
3. **Organization Offboarding / Closure:** Contractual & operational procedure requiring organizations leaving Cycleflow to settle or refund unused customer wallet credit held in their Till.
4. **Data Protection Act (2019):** Retention policy for immutable financial ledgers vs customer account closure/anonymization requests, and explicit customer consent (`termsVersion`) before deposit.
5. **Accounting & Tax (IFRS 15 / KRA):** Revenue recognition timing (deposit liability vs rental revenue), VAT point of supply, and accounting treatment of promotional/compensating adjustments.
