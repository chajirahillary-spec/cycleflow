export type WalletCurrency = 'KES';

export type WalletStatus =
  | 'ACTIVE'
  | 'DEPOSITS_SUSPENDED'
  | 'SPENDING_SUSPENDED'
  | 'SUSPENDED';

export type DepositPaymentStatus =
  | 'CREATED'
  | 'INITIATING'
  | 'PENDING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED';

export type DepositVerificationStatus =
  | 'UNVERIFIED'
  | 'VERIFIED'
  | 'MISMATCH'
  | 'DUPLICATE_RECEIPT';

export type DepositPostingStatus =
  | 'NOT_POSTED'
  | 'POSTING_PENDING'
  | 'POSTED'
  | 'POSTING_FAILED'
  | 'EXCEPTION';

export type WalletPaymentStatus =
  | 'INITIATED'
  | 'VALIDATING'
  | 'PROCESSING'
  | 'POSTED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REVERSED'
  | 'EXCEPTION';

export type WalletLedgerEntryType =
  | 'DEPOSIT_CREDIT'
  | 'RENTAL_DEBIT'
  | 'ADJUSTMENT_CREDIT'
  | 'ADJUSTMENT_DEBIT'
  | 'REVERSAL_CREDIT'
  | 'REVERSAL_DEBIT';

export type LedgerDirection = 'CREDIT' | 'DEBIT';

export type JournalAccountType =
  | 'ORG_MPESA_COLLECTION'
  | 'CUSTOMER_PREPAID_LIABILITY'
  | 'RENTAL_SERVICE_REVENUE'
  | 'WALLET_ADJUSTMENT_EXPENSE'
  | 'ORG_REFUND_CLEARING';

export interface JournalLine {
  accountType: JournalAccountType;
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amountMinor: number;
}

export interface WalletPlatformConfig {
  platformEnabled: boolean;
  defaultMinDepositMinor: number;
  defaultMaxDepositMinor: number;
  defaultDailyDepositLimitMinor: number;
  defaultMonthlyDepositLimitMinor: number;
  hardMaxDepositMinor: number;
  hardMaxDailyLimitMinor: number;
  hardMaxMonthlyLimitMinor: number;
  currentTermsVersion: string;
  updatedAt?: unknown;
  updatedBy?: string | null;
}

export interface WalletOrgSettings {
  businessId: string;
  enabled: boolean;
  depositsEnabled: boolean;
  spendingEnabled: boolean;
  currency: WalletCurrency;
  minimumDepositMinor: number;
  maximumDepositMinor: number;
  dailyDepositLimitMinor: number;
  monthlyDepositLimitMinor: number;
  singleApprovalLimitMinor: number;
  requireIndependentApprovalForAllAdjustments: boolean;
  requireCustomerPinForStaffCheckout: boolean;
  termsVersion: string;
  updatedAt?: unknown;
  updatedBy?: string | null;
}

export interface WalletAccount {
  walletId: string;
  businessId: string;
  customerId: string;
  userId: string | null;
  customerName: string;
  customerPhone: string;
  canonicalPhone: string;
  currency: WalletCurrency;
  availableBalanceMinor: number;
  totalDepositedMinor: number;
  totalSpentMinor: number;
  totalAdjustedNetMinor: number;
  status: WalletStatus;
  suspensionReason?: string | null;
  suspendedAt?: unknown;
  suspendedBy?: string | null;
  version: number;
  lastLedgerEntryId: string | null;
  lastReconciledAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MerchantConfigSnapshot {
  environment: 'sandbox' | 'production';
  shortCode: string;
  partyB: string;
  transactionType: 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';
  configSource: 'firestore' | 'env';
  configVersion: string;
  configHash: string;
}

export interface WalletDeposit {
  depositId: string;
  paymentPurpose?: 'WALLET_DEPOSIT';
  businessId: string;
  walletId: string;
  customerId: string;
  userId: string | null;
  customerName?: string | null;
  customerRegistrationNumber?: string | null;
  customerResolutionStatus?: 'RESOLVED' | 'UNRESOLVED';
  customerPhone: string;
  phoneNumber: string;
  amountMinor: number;
  paidAmountMinor?: number | null;
  currency: WalletCurrency;
  merchantAccountId: string;
  merchantConfigurationVersion: string;
  merchantConfigSnapshot: MerchantConfigSnapshot;
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  mpesaReceiptNumber: string | null;
  paymentStatus: DepositPaymentStatus;
  verificationStatus: DepositVerificationStatus;
  postingStatus: DepositPostingStatus;
  idempotencyKey: string;
  termsVersion: string;
  ledgerEntryId: string | null;
  journalId: string | null;
  failureCategory?: string | null;
  customerMessage?: string | null;
  resultCode?: number | null;
  resultDesc?: string | null;
  exceptionReason?: string | null;
  postingAttempts: number;
  lastPostingError?: string | null;
  expiresAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  verifiedAt?: unknown;
  postedAt?: unknown;
}

export interface WalletPayment {
  paymentId: string;
  businessId: string;
  walletId: string;
  customerId: string;
  userId: string | null;
  bookingId: string;
  bookingCode: string;
  amountMinor: number;
  loyaltyDiscountMinor: number;
  currency: WalletCurrency;
  paymentMethod: 'wallet' | 'mixed';
  status: WalletPaymentStatus;
  idempotencyKey: string;
  ledgerEntryId: string;
  journalId: string;
  paymentRecordId: string;
  receiptId: string;
  receiptNumber: string;
  initiatedBy: string;
  createdAt?: unknown;
  postedAt?: unknown;
}

export interface WalletLedgerEntry {
  entryId: string;
  walletId: string;
  customerId: string;
  userId: string | null;
  businessId: string;
  type: WalletLedgerEntryType;
  direction: LedgerDirection;
  amountMinor: number;
  currency: WalletCurrency;
  balanceBeforeMinor: number;
  balanceAfterMinor: number;
  status: 'POSTED';
  sourceType: 'DEPOSIT' | 'RENTAL_PAYMENT' | 'ADJUSTMENT' | 'REVERSAL';
  sourceId: string;
  postingReference: string;
  journalId: string;
  relatedBookingId?: string | null;
  relatedBookingCode?: string | null;
  mpesaReceiptNumber?: string | null;
  description: string;
  actorUid: string;
  actorType: 'customer' | 'staff' | 'system';
  createdAt?: unknown;
  postedAt?: unknown;
}

export interface FinancialJournal {
  journalId: string;
  businessId: string;
  currency: WalletCurrency;
  sourceType: 'DEPOSIT' | 'RENTAL_PAYMENT' | 'ADJUSTMENT' | 'REVERSAL';
  sourceId: string;
  postingReference: string;
  originalJournalId?: string | null;
  status: 'POSTED';
  lines: JournalLine[];
  totalDebitMinor: number;
  totalCreditMinor: number;
  description: string;
  createdBy: string;
  createdAt?: unknown;
  postedAt?: unknown;
}

export type AdjustmentStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'POSTED'
  | 'FAILED';

export interface WalletAdjustment {
  adjustmentId: string;
  businessId: string;
  walletId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  direction: LedgerDirection;
  amountMinor: number;
  currency: WalletCurrency;
  reason: string;
  evidenceRef: string;
  requestedByUid: string;
  requestedByEmail: string;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  requiresIndependentApproval: boolean;
  status: AdjustmentStatus;
  decisionNote?: string | null;
  postingReference: string;
  ledgerEntryId: string | null;
  journalId: string | null;
  idempotencyKey: string;
  createdAt?: unknown;
  decidedAt?: unknown;
  postedAt?: unknown;
}

export type WalletExceptionSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type WalletExceptionStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED';

export interface WalletException {
  exceptionId: string;
  businessId: string;
  category:
    | 'MPESA_PAID_NOT_CREDITED'
    | 'CREDIT_WITHOUT_VERIFIED_PAYMENT'
    | 'DUPLICATE_MPESA_RECEIPT'
    | 'DUPLICATE_CREDIT'
    | 'DUPLICATE_DEBIT'
    | 'DEBIT_WITHOUT_ELIGIBLE_RENTAL'
    | 'RENTAL_PAID_WITHOUT_POSTING'
    | 'AMOUNT_MISMATCH'
    | 'MERCHANT_MISMATCH'
    | 'LONG_PENDING_DEPOSIT'
    | 'MISSING_JOURNAL'
    | 'UNBALANCED_JOURNAL'
    | 'PROJECTION_MISMATCH'
    | 'UNAUTHORIZED_ADJUSTMENT'
    | 'INVALID_REVERSAL_REFERENCE'
    | 'DOUBLE_PAYMENT_EXTERNAL_MPESA'
    | 'CALLBACK_BINDING_MISMATCH'
    | 'CROSS_PURPOSE_ROUTING_BLOCKED'
    | 'CROSS_PURPOSE_RECEIPT_REUSE';
  relatedDepositId?: string | null;
  relatedPaymentId?: string | null;
  relatedBookingId?: string | null;
  relatedWalletId?: string | null;
  relatedJournalId?: string | null;
  checkoutRequestId?: string | null;
  mpesaReceiptNumber?: string | null;
  expectedValue: unknown;
  observedValue: unknown;
  differenceMinor?: number | null;
  severity: WalletExceptionSeverity;
  status: WalletExceptionStatus;
  summary: string;
  evidence?: Record<string, unknown>;
  resolutionNotes?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: unknown;
  detectedAt?: unknown;
  createdAt?: unknown;
}
