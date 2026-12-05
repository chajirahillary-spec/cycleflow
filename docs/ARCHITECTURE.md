# CycleFlow — Technical Architecture

This document describes the verified software architecture of **CycleFlow**, a multi-tenant SaaS platform for bicycle rental operations, fleet maintenance, customer portals, and integrated M-Pesa & prepaid wallet payments built with **Next.js 16 (App Router)**, **React 19**, **TypeScript 5**, and **Firebase / Google Cloud**.

---

## 1. High-Level System Overview

CycleFlow consolidates all multi-organization web pages, administrative portals, customer booking portals, REST APIs, and webhook receivers into a single Next.js App Router runtime deployed to **Firebase App Hosting** (`apphosting.yaml`).

```mermaid
flowchart TB
    subgraph Clients["Browser & PWA Clients"]
        Public["Public Marketing & SEO Pages\n(/features, /pricing, /blog, /bike-*)"]
        TenantSite["Tenant CMS Website\n(/egerton/**)"]
        CustomerPortal["Customer Self-Service Portal\n(/portal/[slug]/**)"]
        OperatorPortal["Org Admin & Staff Workspace\n(/dashboard, /bookings, /fleet, /staff, ...)"]
        SuperAdminUI["Super Admin Console\n(/platform, /platform/diagnostics)"]
    end

    subgraph EdgeGate["Next.js Request Proxy & Routing"]
        Proxy["src/proxy.ts\nScanner block • Cookie UX Gate • Security Headers"]
        NextConfig["next.config.ts\nHost canonicalization • Legacy /admin redirects"]
    end

    subgraph ServerRuntime["Next.js Server & API Routes (src/app/api/**)"]
        AuthServer["Auth & RBAC Layer\nverifyApiAuth() • checkMemberPermission()\nevaluateOrgOperationAccess()"]
        DomainEngines["Core Transactional Engines\nPricing • Conflict Engine • Split Checkout\nDouble-Entry Wallet • Loyalty • Intelligence"]
        Diagnostics["Diagnostics & Error Capture\ninstrumentation.ts • ingestEvent() • redact.ts"]
    end

    subgraph CloudServices["External Services & Persistence"]
        Firestore[("Cloud Firestore\n(europe-west4)")]
        Storage[("Firebase Storage\n(Media & Inspections)")]
        FirebaseAuth["Firebase Authentication"]
        Daraja["Safaricom Daraja API\nOAuth • STK Push • Query • Tx Status"]
        Gemini["Google Gemini API\ngemini-2.5-flash Diagnosis"]
        Vision["Google Cloud Vision API\nBike Photo Recognition"]
    end

    Clients --> EdgeGate --> ServerRuntime
    Clients <-->|"Real-time Read Listeners\n(Protected by Firestore Rules)"| Firestore
    Clients <-->|"Auth Session & ID Tokens"| FirebaseAuth

    ServerRuntime -->|"Admin SDK Transactions"| Firestore
    ServerRuntime -->|"Admin Upload / Signed Download URLs"| Storage
    ServerRuntime -->|"Token Verification"| FirebaseAuth
    ServerRuntime <-->|"STK Push & Signed Callbacks"| Daraja
    Daraja -->|"POST /api/payments/stk-callback/[token]\n/api/payments/tx-status-callback/[token]"| ServerRuntime
    Diagnostics -->|"Issue Analysis"| Gemini
    ServerRuntime -->|"POST /api/analyze-bike"| Vision
```

> **Note on `functions/`:** The repository contains a scaffolded `functions/` directory (`functions/src/index.ts`) with only commented boilerplate. It is excluded from root `tsconfig.json` and ignored by `apphosting.yaml`; all server-side API endpoints and crons live inside `src/app/api/`.

---

## 2. Application Layers & Runtime Boundaries

### 2.1 Client Layer & Context Stack

`src/app/layout.tsx` wraps the application in a deterministic provider hierarchy:

1. **`PlatformBrandingContext`**: Hydrates platform logo, favicon, and branding from `localStorage`, `/api/platform/branding`, and a live `systemSettings/platformBranding` listener.
2. **`ToastContext`**: Centralized user feedback and UI error breadcrumbs forwarded to `clientReporter.ts`.
3. **`FinancialPrivacyContext`**: Client-side visibility toggle (`mask()`) for sensitive financial totals.
4. **`AuthContext`**:
   - Subscribes to Firebase `onAuthStateChanged`, loads `users/{uid}` and active `businessMembers` memberships in real time, and hydrates a fast-boot `localStorage` snapshot (`cycleflow_auth_snapshot_v1`).
   - Resolves Super-Admin status (`isPlatformAdmin` claim, `admins/{uid}`, `users/{uid}.isPlatformAdmin`, or verified `SUPER_ADMIN_EMAILS`).
   - Sets non-HttpOnly routing cookies (`cf_admin_session`, `cf_platform_admin`) consumed exclusively by `src/proxy.ts` for fast UX redirects.
5. **`TenantContext`** (nested inside `AuthProvider`): Subscribes to `businesses/{activeBusinessId}`, resolves user permissions via `resolveEffectivePermissions()`, and exposes `hasPerm()`, `formatCurrency()`, and org timezone utilities (`orgTime.ts`).
6. **`OperationalDataContext`** (nested inside `TenantProvider`): Shared real-time Firestore subscriptions for active organization `bikes`, recent `bookings` (capped at 200), unread `notifications`, and—for Super-Admins—the `businesses` registry, backed by `sessionStorage` caches and optimistic mutation helpers.
7. **`EgertonCmsContext`** (scoped to `/egerton` and `/admin/website*`): Manages published website blocks, editable drafts, revision history, and media uploads.

### 2.2 Edge Request Gate (`src/proxy.ts`)

Instead of legacy `middleware.ts`, CycleFlow implements Next.js 16's `proxy.ts` convention:
- Rejects vulnerability probes (`wp-login.php`, `.env`, `.git`, scanner user-agents) via `isScannerRequest()`.
- Redirects legacy `/admin/*` bookmarks to canonical workspace routes (`/dashboard`, `/bookings`, `/fleet`, etc., excluding `/admin/website`).
- Passes `/api/*` and `/portal/*` through to route-level authentication.
- Redirects unauthenticated visitors away from `/platform/*` (requires `cf_platform_admin=true`) and operator workspaces (requires `cf_admin_session`).
- Injects security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Strict-Transport-Security`, `Permissions-Policy`).

### 2.3 Server API & Transaction Layer (`src/app/api/**`)

Because `firestore.rules` locks down financial, operational, and sensitive collections with `allow write: if false;`, **all authoritative state transitions happen on the server**:
- Every authenticated API endpoint calls `verifyApiAuth()` (`src/lib/firebase/authServer.ts`), verifying the Firebase ID Token via Firebase Admin SDK (`adminAuth.verifyIdToken`).
- Tenant scoping resolves from `requiredBusinessId` -> `x-business-id` header -> `businessId` query parameter -> user's active `businessMembers` record.
- `evaluateOrgOperationAccess()` (`src/lib/governancePure.ts`) blocks mutations if the target organization is `PENDING_APPROVAL`, `REJECTED`, `SUSPENDED`, or `DEACTIVATED`.
- Multi-document updates (booking creation, bike assignment, returns, split checkout, wallet ledger entries, loyalty awards, maintenance part consumption, M-Pesa callbacks) execute inside Firestore `adminDb.runTransaction()` transactions to guarantee atomicity.

---

## 3. Multi-Tenancy, Governance & RBAC

### 3.1 Multi-Organization Isolation

- **Tenants**: Stored in `businesses/{businessId}` (with human-readable `slug` for customer portals at `/portal/[slug]`).
- **Lifecycle State Machine** (`src/lib/governancePure.ts`):
  - Organizations progress through `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `SUSPENDED`, and `DEACTIVATED`.
  - Feature entitlements (`portalEnabled`, `cmsApproved`, `mpesaEnabled`, `groupCheckoutEnabled`, and `walletEntitlement.status`) are controlled by Platform Super-Admins via `/platform` (`POST /api/platform/governance`), with immutable entries written to `businesses/{id}/governanceHistory`.
- **Data Segregation**:
  - Top-level collections (`bikes`, `bookings`, `customers`, `payments`, `receipts`, `mpesaTransactions`, `maintenance`, `loyaltyTransactions`, `auditLogs`, etc.) carry a mandatory `businessId` field enforced by both server queries/transactions and `firestore.rules` (`hasMembership(resource.data.businessId)`).
  - Wallet, POS, inventory, expenses, M-Pesa gateway configs (`paymentGatewayConfigs/{businessId}`), and org counters live directly in tenant-keyed subcollections or tenant-keyed document IDs.

### 3.2 Role-Based Access Control (RBAC)

- **Roles**:
  - **Platform Super-Admin**: Cross-organization governance, M-Pesa credential vaulting, platform wallet oversight, diagnostics, SEO, and global settings.
  - **Organization `owner`**: Full operational & administrative control within their organization.
  - **Organization `staff`**: Scoped by 70+ fine-grained `Permission` keys across 8 categories (`Overview & Insights`, `Bookings & Fleet Ops`, `Customers & Safety`, `Group Check-Out & Collateral`, `Financials, POS & Digital Wallet`, `Maintenance & Inventory`, `Loyalty & Marketing`, `Organization Administration`).
  - **Customer**: Authenticated or public portal access strictly scoped to self-owned holds, bookings, wallet, rewards, and community rides.
- **Permission Inheritance & Anti-Escalation (`src/lib/permissions.ts`)**:
  - Staff members either inherit the organization's `settings.rolePermissions.staff` template (`useCustomPermissions: false`) or use a custom subset (`useCustomPermissions: true`), optionally seeded from 9 `STAFF_ROLE_TEMPLATES`.
  - `validateDelegatedPermissions()` prevents non-owners from assigning `owner`, editing their own permissions, or granting sensitive permissions (`MANAGE_ACCESS_CONTROL`, `MANAGE_PLATFORM`, or any permission they do not hold).
  - `resolveDefaultOperatorRoute()` routes authenticated non-dashboard staff directly to their first authorized workspace (`/bookings`, `/fleet`, `/pos`, etc.) instead of assuming `/dashboard`.

---

## 4. Core Functional Subsystems

### 4.1 Rental, Conflict Detection & Pricing Engine

- **Availability & Anti-Conflict (`src/lib/conflictEngine.ts`)**: Checks bike physical status, scheduled booking dates, active/confirmed/scheduled bookings (with EAT day and hourly time-window overlap checks), expired holds (`reservationExpiresAt`), and active `groupRideMembers` bike selections. Rejections emit `bikeDemandEvents` (`CONFLICT_REJECTED`).
- **Portal Holds & Walk-Ins**: Customers reserve via `/api/portal/[slug]/reserve` (4-digit `reservationPin`, configurable expiration); staff activate or create walk-ins via `POST /api/bookings`. Customers cannot self-activate (`claim` returns `403` for activation).
- **Tiered Fare Calculation (`src/lib/pricing.ts`)**:
  - **Daily Rental**: Flat KES 300.
  - **Hourly Rental**: Full-minute floor calculation with KES 50 per full hour (and KES 1/min for remainder minutes within an uncompleted hour), capped at KES 300 maximum (`FULL_DAY_CAP_KES`).
  - Staff with `OVERRIDE_FARE` can specify custom/final fares at return.

### 4.2 Group Check-Outs vs. Community Group Rides

- **Counter Group Check-Out (`src/lib/groupCheckout.ts`, `src/lib/payments/groupObligations.ts`)**:
  - Supports multi-bike checkouts (`DEFAULT_GROUP_MAX_BIKES = 10`, `HARD_MAX_GROUP_BIKES = 30`) under a liable group leader with structured collateral tracking and leader-present return enforcement (`LEADER_PRESENT_WINDOW_MINUTES = 30`).
  - Payment obligations (`paymentObligations`) support `LEADER_PAYS_ALL`, `INDIVIDUAL_PAYS_OWN`, or custom per-rider splits, each issuing itemized receipts.
- **Community Group Rides (`/api/portal/[slug]/group-rides/**`)**:
  - Public/rider discovery, creation, safety acknowledgments, bike reservation linking, live ride start/end timers, and group ride chat (`groupRides`, `groupRideMembers`, `groupRideMessages`).

### 4.3 Multi-Method Settlement, Split Checkout & Receipts

```mermaid
flowchart LR
    Checkout["Checkout Entry\n(Return / Booking / POS / Portal)"]
    Checkout -->|"Wallet Only"| WalletPay["settleBookingWithWallet()\nwalletLedger + financialJournals\nReceipt: WLT-..."]
    Checkout -->|"M-Pesa STK Push"| StkInit["initiateStkPush()\nmpesaTransactions (PENDING)"]
    Checkout -->|"Cash / Points Only"| DirectSettle["commitBookingSettlementInTx()\nReceipt: RCP-..."]
    Checkout -->|"Split Payment\n(splitCheckout.ts)"| SplitPhaseA["Phase A (Firestore Tx)\nDebit Wallet + Redeem Points + Record Cash\nReceipt #1: WLT/RCP-..."]

    SplitPhaseA -->|"mpesaKes > 0"| StkInit
    StkInit -->|"Daraja Webhook\nstk-callback/[token]"| Settlement["applyStkResult() -> writeBookingContribution()\nReceipt #2: RCP-... + MpesaReceiptNumber"]
    StkInit -->|"Poller Fallback (>20s)"| StkQuery["queryStkStatus()\nSettles + Triggers TransactionStatusQuery"]
    StkQuery -->|"tx-status-callback/[token]"| Backfill["writeReceiptBackfill()\nSyncs bookings, payments & receipts"]

    WalletPay --> BookingState["booking.paymentContributions[] & receiptIds[]"]
    DirectSettle --> BookingState
    Settlement --> BookingState
    Backfill --> BookingState
```

- **Strict Purpose Separation (`src/lib/mpesa/paymentSeparationPure.ts`)**:
  - `WALLET_DEPOSIT` STK transactions are routed exclusively to `handleWalletDepositStkOutcome()` and blocked from booking/POS settlement at both API and Firestore transaction levels.
  - Non-wallet STK transactions (`BOOKING_PAYMENT`, `RENTAL_PAYMENT`, `GROUP_RIDE_PAYMENT`, `POS_PAYMENT`) settle via `applyStkResult()`.
- **Multi-Tenant Daraja Credential Vault (`src/lib/mpesa/secretVault.ts`, `config.ts`)**:
  - Each organization's Consumer Key, Consumer Secret, Passkey, and Webhook Callback Token are encrypted in `paymentGatewayConfigs/{businessId}` using **AES-256-GCM** with tenant-and-field Additional Authenticated Data (`mpesa:${businessId}:${fieldName}`), supporting master-key rotation via `MPESA_VAULT_PREVIOUS_KEYS`.
  - Inbound callbacks (`/api/payments/stk-callback/[token]`, `/api/payments/tx-status-callback/[token]`) verify the token using constant-time comparison (`crypto.timingSafeEqual`) scoped strictly to the owning transaction's organization.
- **Sequential Receipts (`src/lib/receipts/issueReceipt.ts`, `src/lib/mpesa/receipt.ts`)**:
  - Monthly counters (`businesses/{id}/settings/receiptCounters_{YYYYMM}`) mint sequential `RCP-{PREFIX}-{YYYYMM}-{SEQ:06d}` (or `WLT-...` for pure wallet) documents in `receipts/{rcp_{paymentId}}`.
  - Split checkouts retain every receipt ID in `booking.receiptIds[]` and per-leg entries in `booking.paymentContributions[]`, rendered together by `BookingReceiptBadge`, `SplitCheckoutPanel`, and `ReceiptModal`.

### 4.4 Prepaid Digital Wallet & Double-Entry Accounting

Documented in detail alongside risk mitigations in [CYCLEFLOW_DIGITAL_WALLET_IMPLEMENTATION.md](./architecture/CYCLEFLOW_DIGITAL_WALLET_IMPLEMENTATION.md) and [CYCLEFLOW_WALLET_RISK_REGISTER.md](./architecture/CYCLEFLOW_WALLET_RISK_REGISTER.md):
- **Integer Minor-Unit Accounting (`src/lib/wallet/money.ts`, `ledger.ts`)**: All KES ledger amounts execute in exact integer minor units (`KES * 100`).
- **Double-Entry Journals**: Every wallet transaction posts both an immutable `walletLedger` entry and a balanced `financialJournals` entry (`totalDebitMinor === totalCreditMinor`) across tenant chart-of-accounts (`ORG_MPESA_COLLECTION`, `CUSTOMER_PREPAID_LIABILITY`, `RENTAL_SERVICE_REVENUE`, `WALLET_ADJUSTMENT_EXPENSE`, `ORG_REFUND_CLEARING`).
- **Maker-Checker Adjustments (`adjustments.ts`)**: Manual wallet credits/debits create `walletAdjustments` (`PENDING_APPROVAL`) requiring secondary approval when independent review is enabled.
- **Reconciliation (`reconciliation.ts`, `/api/cron/wallet-reconcile`)**: Recomputes wallet balances directly from `walletLedger` sums and records anomalies in `walletExceptions`.

### 4.5 Loyalty, Fleet Intelligence & Self-Diagnostics

- **PedalPoints Loyalty (`src/lib/loyaltyEngine.ts`, `loyaltyMeter.ts`)**: Configurable org earn rules, rewards, penalties, and proportional point-to-KES conversion rates (`DEFAULT_KES_PER_POINT = 0.5`). Points are awarded deterministically only once a booking reaches full payment.
- **Fleet Intelligence (`src/lib/intelligence/*`, `analytics/bikeMetrics.ts`)**:
  - Combines post-ride inspections (`bikeInspections`), categorized damage attribution (`damageIncidents`), and customer reliability scores (`customerReliabilityProfiles`) to gate high-value/premium bike allocations (`evaluateCustomerBikeAllocation`) and aggregate per-bike daily utilization metrics (`bikeDailyMetrics`).
- **Self-Diagnostics (`src/lib/diagnostics/*`)**:
  - `instrumentation.ts` and `instrumentation-client.ts` capture unhandled Next.js server/client errors and slow external Daraja/AI calls via `/api/telemetry/error`.
  - `redact.ts` scrubs secrets, tokens, emails, and Kenyan phone numbers before persisting fingerprinted issues (`errorIssues`) and TTL-expiring events (`errorEvents`).
  - Super-Admins inspect issues at `/platform/diagnostics`, run **Gemini 2.5 Flash** root-cause analysis (`ai/diagnose.ts` with deterministic fallback), and approve allow-listed Class A/B remediation playbooks.

---

## 5. Related Architecture Documents

- [Digital Wallet Implementation Architecture](./architecture/CYCLEFLOW_DIGITAL_WALLET_IMPLEMENTATION.md)
- [Digital Wallet Risk Register](./architecture/CYCLEFLOW_WALLET_RISK_REGISTER.md)
- [Repository & GitHub Readiness Audit](./REPOSITORY_AUDIT.md)
