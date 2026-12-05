# CycleFlow — Repository & GitHub Readiness Audit

Audit Date: **2026-12-06**  
Scope: Full static & structural audit of root configs, `src/`, `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `scripts/`, `tests/`, `functions/`, `public/`, and Git history (non-destructive).

---

## 1. Technology Stack Verification

### Active Core Technologies
| Layer | Verified Technology | Evidence |
|---|---|---|
| Framework | Next.js `16.3.3` (App Router, Webpack build/dev + `src/proxy.ts`) | `package.json`, `next.config.ts`, `src/proxy.ts` |
| UI Runtime | React `19.2.8` & React DOM `19.2.8` | `package.json`, `src/app/**`, `src/components/**` |
| Language | TypeScript `5.9.3` (`strict: true`, `noEmit: true`) | `tsconfig.json`, `npx tsc --version` |
| Styling | Tailwind CSS `4.3.3` (`@tailwindcss/postcss`, CSS-first `@theme`) | `postcss.config.mjs`, `src/app/globals.css` |
| Typography | `next/font/local` (Space Grotesk, IBM Plex Sans, IBM Plex Mono WOFF2) | `src/app/layout.tsx`, `src/app/fonts/` |
| Auth & Database | Firebase Client SDK `^12.18.0` & Admin SDK `^12.0.0` (Firestore + Storage) | `src/lib/firebase/client.ts`, `admin.ts` |
| Charts & Icons | `recharts` `^3.10.1`, `lucide-react` `^1.35.0`, `date-fns` `^4.4.0` | Direct imports across `src/app/**` & `src/components/**` |
| QR Code Tooling | `html5-qrcode` `^2.3.8`, `qrcode` `^1.5.4` | `QRScannerModal.tsx`, `PrintableQRModal.tsx` |
| External AI / Vision | Google Gemini REST API (`gemini-2.5-flash`), `@google-cloud/vision` `^6.0.0` | `src/lib/diagnostics/ai/diagnose.ts`, `src/app/api/analyze-bike/route.ts` |
| Payments | Safaricom M-Pesa Daraja (OAuth, STK Push, STK Query, Transaction Status API) | `src/lib/mpesa/*`, `src/app/api/payments/*` |
| Testing | Node.js built-in test runner (`node:test` + `node:assert/strict`) | `tests/unit/*.test.mjs` (11 suites, 98 tests) |
| Deployment Target | Firebase App Hosting (`backendId: "swiftpedals"`, `europe-west4` Firestore) | `apphosting.yaml`, `firebase.json`, `.firebaserc` |

### Dependency Hygiene Observations
- **`dotenv` (`^18.0.4`)**: Used only in CLI maintenance scripts under `scripts/`, not in `src/`.
- **`@types/dotenv` (`^6.1.1`)**: Unused devDependency (0 TypeScript files import `dotenv`).
- **`reselect` (`^5.3.0`), `immer` (`^11.1.18`), `react-redux` (`^9.3.0`)**: No direct imports in `src/`; present in `dependencies`/`optionalDependencies` and webpack-aliased in `next.config.ts` to resolve `recharts@3.10.1` peer/transitive bundling.
- **`functions/`**: Separate package (`firebase-functions`, `firebase-admin: ^13.6.0`, `typescript: ^6.0.0`) containing only a commented-out `helloWorld` scaffold (`functions/src/index.ts`), excluded from `apphosting.yaml` and root `tsconfig.json`.

---

## 2. Feature Completeness Inventory

### Fully Implemented & Verified Modules
- **Multi-Tenant Organization Governance**: Registration/onboarding, lifecycle status transitions (`PENDING_APPROVAL` -> `APPROVED` / `SUSPENDED` / `DEACTIVATED`), per-org feature entitlements (`portalEnabled`, `cmsApproved`, `mpesaEnabled`, `groupCheckoutEnabled`, `walletEntitlement`), and immutable `governanceHistory`.
- **Role-Based Access Control**: 2 canonical org roles (`owner`, `staff`), 70+ fine-grained permissions, 9 staff role templates, prerequisite-cascading toggles, anti-escalation server checks (`validateDelegatedPermissions`), and dynamic staff workspace landing routes.
- **Fleet & Rental Operations**: Bike registry, QR scanner/print, walk-in checkout, customer portal holds (with 4-digit PIN and auto-expiration), double-booking conflict prevention (`conflictEngine.ts`), tiered hourly/daily pricing (`pricing.ts`), bike swap, post-ride refreshments, returns, and maintenance inventory deductions.
- **Counter Group Check-Outs**: Multi-bike leader-liable checkouts, collateral tracking, individual/leader/split `paymentObligations`, and leader presence checks on return.
- **Community Group Rides**: Rider discovery, ride creation, Haversine station/ride queries, safety guidelines acknowledgment, bike reservation linking, live ride start/end tracking, and group chat.
- **M-Pesa Daraja Multi-Tenant Integration**: Per-tenant AES-256-GCM encrypted credentials (`paymentGatewayConfigs`), scoped webhook verification (`stk-callback/[token]`, `tx-status-callback/[token]`), active STK polling + callback-log/Daraja recovery (`reconcile.ts`), and strict wallet vs. booking purpose isolation.
- **Prepaid Digital Wallet & Double-Entry Accounting**: Minor-unit `walletLedger` + balanced `financialJournals`, Daraja M-Pesa wallet deposits with ToS acceptance checks, wallet booking checkout, maker-checker adjustments, and ledger-based balance reconciliation.
- **Split-Payment Checkout & Sequential Receipts**: Combined Wallet + Loyalty Points + Cash + asynchronous M-Pesa STK Push settlement (`splitCheckout.ts`), atomic sequential receipt counters (`RCP-...` / `WLT-...`), and multi-receipt audit visibility across modals and badges.
- **PedalPoints Loyalty Engine**: Configurable org rules, rewards, proportional KES conversion (`kesPerPoint`), penalties, vouchers, and redemption audit reporting.
- **POS, Inventory & Expenses**: Counter retail/service/gaming sales, spare-parts stock logs, outside repair expense tracking, and shift reconciliation.
- **Fleet Intelligence & Reliability**: Post-ride inspections, structured damage attribution (`damageIncidents`), customer reliability scoring (`customerReliabilityProfiles`), and allocation restriction gates.
- **Website CMS (`/egerton/**`, `/admin/website*`)**: Block editor, draft/publish revisions, audit logs, blog editor, and Firebase Storage image uploads.
- **Diagnostics & Data Reconciliation**: Privacy-redacted telemetry ingest, cron detectors, Gemini 2.5 Flash AI root-cause diagnosis, approval-gated Class A/B playbooks, and dry-run/apply platform data reconciliation.

### Partial, Human-Gated, or Informational Features
1. **SaaS Subscriptions, Billing & 14-Day Trial Enforcement (`PARTIAL / INFORMATIONAL`)**:
   - Organizations carry `subscriptionPlan` (`starter` | `business` | `pro` | `enterprise`), Super-Admins can change a plan in `/platform`, and marketing routes mention plans and a 14-day trial.
   - However, there is **no automated SaaS subscription payment gateway, invoice/billing cycle engine, trial countdown enforcement, or runtime quota gating** by plan tier. Access and capabilities are instead gated by Super-Admin lifecycle approvals and feature flags (`status`, `mpesaEnabled`, `walletEntitlement`, etc.).
2. **Refunds (`POST /api/payments/[id]/refund`) (`INTERNAL REVERSAL ONLY`)**:
   - Atomically reverses booking, payment, receipt, and loyalty states in Firestore and refunds wallet-paid amounts back to the customer's internal Digital Wallet.
   - Does **not** integrate with Safaricom Daraja B2C or Reversal APIs to return external M-Pesa funds directly to a customer's mobile wallet.
3. **Diagnostics Remediation (`HUMAN-GATED BY DESIGN`)**:
   - Detection and telemetry ingestion are automated, while AI diagnosis and Class A/B playbook execution require explicit Super-Admin approval in `/platform/diagnostics`. Class C/D proposals emit recommendations only (no automated code modification/PRs).
4. **Vision AI Bike Analyzer (`POST /api/analyze-bike`)**:
   - Calls Google Cloud Vision + Wikipedia when service account credentials exist; gracefully falls back to static sample specifications when Vision credentials are unavailable.

---

## 3. Security & Privacy Observations (Internal Remediation Guide)

> Sensitive implementation details, credentials, and raw customer records are intentionally omitted from public documentation. Below is a checklist of verified findings recommended for private remediation.

### Positive Security Controls Verified
- `firestore.rules` strictly blocks client writes (`allow write: if false;`) on all financial, operational, diagnostic, rate-limit, idempotency, and M-Pesa vault collections (`paymentGatewayConfigs` has zero client read/write access).
- Server-side `verifyApiAuth()` validates Firebase ID tokens and enforces tenant membership + lifecycle governance before executing Firestore transactions.
- M-Pesa per-tenant credentials are encrypted at rest with AES-256-GCM + tenant-bound AAD (`mpesa:${businessId}:${field}`) and verified on callbacks via constant-time scoped token matching (`crypto.timingSafeEqual`).
- Diagnostics ingestion (`redact.ts`) automatically masks secrets, PEM blocks, emails, and Kenyan phone numbers before saving events.
- Production guards reject Daraja sandbox passkeys, sandbox shortcodes (`174379`), and wildcard `MPESA_BUSINESS_IDS=*`.

### Items Flagged for Private Remediation
1. **Historical CSV Data in Git History (`HIGH — Git History`)**:
   - Operational CSV files (`Bike_Rentals.csv`, `Dashboard.csv`, `Drinks.csv`, `Expenses.csv`, `Inventory.csv`, `PlayStation_Zone.csv`, `Repairs_and_Spare_Parts_Sales.csv`, `Stock_In_Log.csv`) are untracked and `.gitignore`d in the current working tree, **but exist in an earlier commit (`30d023c232516e8395c7a5b9d31c8cd27116107c`)**.
   - **Action**: If the Git history contains real business/customer operational records and will be published publicly, rewrite Git history (e.g., `git filter-repo`) to purge historical `.csv` blobs before making the repository public.
2. **CMS Super-Admin Email Verification Gap (`MEDIUM`)**:
   - `verifyCmsRequestAuth()` (`src/lib/cms/serverCmsService.ts`) checks `isSuperAdminEmail(email)` without checking `decoded.email_verified === true` (unlike `verifyApiAuth()`), and `EgertonCmsContext.tsx` checks `user.email?.endsWith('@cycleflow.com')` for client UI state.
   - **Action**: Require `decoded.email_verified === true` in `verifyCmsRequestAuth()` and align client UI checks with server `SUPER_ADMIN_EMAILS`/claims.
3. **Unauthenticated Customer Search & Public `groupRides` PII Exposure (`HIGH`)**:
   - `firestore.rules` permits unauthenticated public reads (`allow read: if true`) on `groupRides` and `groupRideMembers` documents containing raw `organizerPhone` / `customerPhone` fields.
   - `GET /api/portal/[slug]/customers/search` returns unmasked phone numbers without staff auth, and several `/api/portal/[slug]/group-rides/**` mutation routes rely on phone-number input rather than Firebase ID token verification.
   - **Action**: Require Firebase Auth or mask phone fields on public projections/search, and authenticate rider group-ride mutations with Firebase Auth.
4. **Public Telemetry Header Bypass (`MEDIUM`)**:
   - `POST /api/telemetry/error` skips distributed rate limiting when `x-internal-telemetry: server-uncaught` is present in request headers.
   - **Action**: Validate a shared server secret (`CRON_SECRET` or dedicated internal header secret) before bypassing rate limits or tagging events as `source: 'server'`.
5. **Storage Rules Over-Broad Authenticated Write Fallback (`MEDIUM`)**:
   - `storage.rules` restricts CMS paths cleanly (`allow write: if false`) and validates raster MIME types + `< 5MB`, but allows any authenticated Firebase user to write under `businesses/{businessId}/{allPaths=**}` and `bikes/{allPaths=**}` without verifying `hasMembership(businessId)`. Note also `image/svg+xml` is permitted as an upload content type.
   - **Action**: Enforce business membership checks in `storage.rules` (or proxy uploads through authenticated API routes) and restrict SVG uploads to Admin SDK endpoints.
6. **Hardcoded Seed Script Passwords & Temporary Staff Password PRNG (`LOW`)**:
   - `scripts/seed-tenant.js` and `scripts/import-campuscruisers-sheets.js` contain hardcoded setup passwords for initial tenant seeding, and `POST /api/staff` uses `Math.random()` for generated temporary passwords.
   - **Action**: Replace `Math.random()` with `crypto.randomInt()` / `crypto.randomBytes()`, read seed passwords from env/CLI prompts, and configure HTTP referrer restrictions on the Firebase Web API key (client fallback config in `src/lib/firebase/client.ts`).
7. **Missing Rate Limiting on Public Form & Hold Endpoints (`LOW-MEDIUM`)**:
   - `POST /api/contact`, `POST /api/newsletter`, `POST /api/portal/[slug]/reserve`, and `group-rides` mutations do not apply `rateLimit()` / `checkDistributedRateLimit()`.
8. **Legacy Redirect Duplication & Dead Code (`LOW`)**:
   - `/admin/*` redirects exist simultaneously in `src/proxy.ts`, `next.config.ts`, and `src/app/admin/page.tsx`.
   - `src/app/api/portal/[slug]/return/route.ts` contains unreachable legacy fallback branches after lines 63–85.

---

## 4. Repository & GitHub Readiness Findings

- **`README.md` (Resolved)**: Previously contained the boilerplate `create-next-app` README with malformed UTF-16LE bytes; replaced with a comprehensive, repository-accurate `README.md`.
- **`.env.example` (Resolved)**: Created at repository root covering all verified client/server variables with safe placeholders (replacing/complementing the outdated `.env.local.example` that contained `MPESA_BUSINESS_IDS=*` and missed 14 newer env vars).
- **`LICENSE` (Open)**: No `LICENSE` file exists in the repository; all documentation explicitly states that no open-source license has been assigned.
- **Unreferenced Template Assets (Informational)**: `public/file.svg`, `public/next.svg`, `public/vercel.svg`, `public/window.svg`, root `AGENTS.md`/`CLAUDE.md`, `scripts/cycleflow.test.ts`, and `functions/` scaffold exist in the repo.
- **No `test` script in `package.json` (Informational)**: Unit tests run via `node --test tests/unit/*.test.mjs`.

---

## 5. GitHub Publishing Checklist

| Item | Status | Notes |
|---|---|---|
| Accurate `README.md` created at repository root | Completed | Documents verified modules, architecture, env vars, commands, and limitations |
| Safe `.env.example` created with placeholder values | Completed | All 30+ verified env vars documented without real credentials |
| `docs/ARCHITECTURE.md` & `docs/REPOSITORY_AUDIT.md` created | Completed | Linked cleanly from `README.md` |
| No `.env.local` or service-account JSONs tracked in current HEAD | Verified | Protected by `.gitignore` and verified via `git ls-files` |
| Historical Git commits checked for `.csv` / secret files | Flagged | Commit `30d023c` contains `.csv` files; purge history via `git filter-repo` if publicizing history |
| License status verified | Verified | No `LICENSE` file present; documented as proprietary/unspecified until owner adds one |
| Automated unit tests & build verified | Verified | `node --test tests/unit/*.test.mjs` (98/98 pass), `npx tsc --noEmit` (0 errors), `npm run build` (0 errors, 91/91 routes) |
| Changes kept uncommitted for owner review | Verified | No automatic commit/push performed |
